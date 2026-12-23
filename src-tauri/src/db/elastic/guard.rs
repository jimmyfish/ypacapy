//! Elasticsearch's and OpenSearch's write guard: what each console request does, read from its method and path. GET
//! and HEAD read; so does a POST to a search endpoint. Any other POST, PUT or DELETE that is in none of the lists is
//! "other", which asks too.

use crate::db::kinds::{write_kinds, Class, OpGuard, Row};
use crate::db::rest::req::Req;
use crate::guard::Target;

write_kinds! {
    /// What the guard asks about, in Requests to ask about's order (the engine's guard Vocab). Final: what deletes or
    /// overwrites. The tree is stale after a drop, a create, a settings change or a reindex.
    pub enum EsKind {
        Index => Row::of("index"),
        Update => Row::of("update").final_(),
        Delete => Row::of("delete").final_(),
        Bulk => Row::of("_bulk").final_(),
        Reindex => Row::of("_reindex").final_().ddl(),
        Drop => Row::of("drop").final_().ddl(),
        Create => Row::of("create").ddl(),
        Settings => Row::of("settings").ddl(),
        Security => Row::of("security"),
        Snapshot => Row::of("_snapshot"),
        Other => Row::of("other"),
    }
}

/// POST endpoints that only read. With another method they can write: `PUT _plugins/_query/settings` changes a setting.
const READ_POST: &[&str] = &[
    "_search",
    "_msearch",
    "_count",
    "_explain",
    "_field_caps",
    "_mget",
    "_termvectors",
    "_mtermvectors",
    "_rank_eval",
    "_analyze",
    "_validate",
    "_render",
    "_eql",
    "_sql",
    "_query",
    "_async_search",
    "_pit",
    "_search_shards",
    "_knn_search",
    "_terms_enum",
    "_semantic_search",
    "_ppl",
    "_plugins/_sql",
    "_plugins/_ppl",
];

/// What one request does
fn kind(r: &Req) -> Class<EsKind> {
    let m = r.method.as_str();
    if m == "GET" || m == "HEAD" {
        return Class::Read;
    }
    let segs = r.segs();
    let has = |s: &str| segs.contains(&s);
    let first = segs.first().copied().unwrap_or("");
    let w = Class::Write;
    // the cluster's own APIs, by their first segment
    if first == "_security" || (first == "_plugins" && segs.get(1) == Some(&"_security")) || (first == "_opendistro" && segs.get(1) == Some(&"_security")) {
        return w(EsKind::Security);
    }
    if first == "_snapshot" || first == "_slm" || (first == "_plugins" && segs.get(1) == Some(&"_sm")) {
        return w(EsKind::Snapshot);
    }
    // reads sent with POST; a POST to _plugins/_query/_datasources creates a data source
    if m == "POST" && !has("_datasources") && READ_POST.iter().any(|e| has(e) || segs.windows(2).any(|p| format!("{}/{}", p[0], p[1]) == *e)) {
        return Class::Read;
    }
    // clearing a scroll, a point in time or a stored async search's result
    if m == "DELETE"
        && matches!(
            segs.as_slice(),
            ["_search", "scroll" | "point_in_time", ..]
                | ["_pit"]
                | ["_async_search", _]
                | ["_eql", "search", _]
                | ["_query", "async", _]
                | ["_sql", "async", "delete", _]
        )
    {
        return Class::Read;
    }
    if has("_bulk") {
        return w(EsKind::Bulk);
    }
    if has("_reindex") {
        return w(EsKind::Reindex);
    }
    if has("_delete_by_query") {
        return w(EsKind::Delete);
    }
    if has("_update_by_query") || has("_update") {
        return w(EsKind::Update);
    }
    if has("_doc") || has("_create") {
        return if m == "DELETE" { w(EsKind::Delete) } else { w(EsKind::Index) };
    }
    if ["_mapping", "_mappings", "_settings", "_aliases", "_alias", "_close", "_open", "_forcemerge", "_refresh", "_flush", "_cache", "_block"]
        .iter()
        .any(|e| has(e))
        || (first == "_cluster" && has("settings"))
    {
        return w(EsKind::Settings);
    }
    if m == "DELETE"
        && (first == "_data_stream"
            || first == "_index_template"
            || first == "_component_template"
            || first == "_template"
            || (first == "_ingest" && has("pipeline"))
            || !first.starts_with('_'))
    {
        return w(EsKind::Drop);
    }
    if m == "PUT"
        && (!first.starts_with('_') && segs.len() == 1
            || ["_index_template", "_component_template", "_template", "_data_stream"].contains(&first)
            || (first == "_ingest" && has("pipeline")))
    {
        return w(EsKind::Create);
    }
    if ["_rollover", "_shrink", "_split", "_clone"].iter().any(|e| has(e)) {
        return w(EsKind::Create);
    }
    w(EsKind::Other)
}

/// Elasticsearch's guard: a request's kind, and how the ask names it
pub struct EsGuard;

impl OpGuard for EsGuard {
    type Item = Req;
    type Kind = EsKind;
    fn classify(r: &Req) -> Class<EsKind> {
        kind(r)
    }
    /// The endpoint when it has one (`_delete_by_query`); else the method and the path (`DELETE customers`)
    fn label(r: &Req, k: EsKind) -> String {
        let segs = r.segs();
        let ep = segs.iter().rev().find(|s| s.starts_with('_') && !matches!(**s, "_doc" | "_create" | "_update"));
        match (k, ep) {
            (EsKind::Drop | EsKind::Create | EsKind::Other | EsKind::Security | EsKind::Snapshot, _) | (_, None) => format!("{} {}", r.method, r.bare()),
            (_, Some(e)) => e.to_string(),
        }
    }
    fn name(r: &Req) -> String {
        r.head()
    }
    /// A DELETE that drops an index (`DELETE customers`) or a data stream (`DELETE _data_stream/logs`)
    fn target(r: &Req, k: EsKind) -> Option<Target> {
        if k != EsKind::Drop || r.method != "DELETE" {
            return None;
        }
        match r.segs().as_slice() {
            [name] if !name.starts_with('_') => Some(Target::Index { name: name.to_string() }),
            ["_data_stream", name] if !name.starts_with('_') => Some(Target::DataStream { name: name.to_string() }),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::kinds::{self, WriteKind};
    use crate::db::rest::req::parse;

    fn one(src: &str) -> Req {
        parse(src).unwrap().remove(0)
    }

    #[test]
    fn a_drop_names_its_index_or_data_stream() {
        let t = |src: &str| {
            let r = one(src);
            match kind(&r) {
                Class::Write(k) => EsGuard::target(&r, k),
                _ => None,
            }
        };
        assert_eq!(t("DELETE customers"), Some(Target::Index { name: "customers".into() }));
        assert_eq!(t("DELETE /customers/"), Some(Target::Index { name: "customers".into() }));
        assert_eq!(t("DELETE _data_stream/logs-app"), Some(Target::DataStream { name: "logs-app".into() }));
        assert_eq!(t("DELETE _index_template/x"), None);
        assert_eq!(t("DELETE customers/_doc/1"), None);
        assert_eq!(t("POST customers/_delete_by_query\n{}"), None);
    }

    #[test]
    fn the_tree_is_stale_after_these() {
        let ddl: Vec<&str> = EsKind::ROWS.iter().filter(|r| r.ddl).map(|r| r.name).collect();
        assert_eq!(ddl, ["_reindex", "drop", "create", "settings"]);
    }

    #[test]
    fn kinds_by_method_and_path() {
        let k = |s: &str| kind(&one(s));
        assert_eq!(k("GET orders/_search"), Class::Read);
        assert_eq!(k("POST orders/_search"), Class::Read);
        assert_eq!(k("POST orders/_count"), Class::Read);
        assert_eq!(k("POST _search/scroll"), Class::Read);
        assert_eq!(k("DELETE _search/scroll"), Class::Read);
        assert_eq!(k("POST _sql?format=txt"), Class::Read);
        assert_eq!(k("POST orders/_doc"), Class::Write(EsKind::Index));
        assert_eq!(k("PUT orders/_doc/1"), Class::Write(EsKind::Index));
        assert_eq!(k("PUT orders/_create/1"), Class::Write(EsKind::Index));
        assert_eq!(k("DELETE orders/_doc/1"), Class::Write(EsKind::Delete));
        assert_eq!(k("POST orders/_update/1"), Class::Write(EsKind::Update));
        assert_eq!(k("POST orders/_update_by_query"), Class::Write(EsKind::Update));
        assert_eq!(k("POST orders/_delete_by_query"), Class::Write(EsKind::Delete));
        assert_eq!(k("POST _bulk"), Class::Write(EsKind::Bulk));
        assert_eq!(k("POST _reindex"), Class::Write(EsKind::Reindex));
        assert_eq!(k("DELETE customers"), Class::Write(EsKind::Drop));
        assert_eq!(k("DELETE _data_stream/logs-app-default"), Class::Write(EsKind::Drop));
        assert_eq!(k("PUT customers"), Class::Write(EsKind::Create));
        assert_eq!(k("PUT _index_template/logs"), Class::Write(EsKind::Create));
        assert_eq!(k("PUT _ingest/pipeline/p"), Class::Write(EsKind::Create));
        assert_eq!(k("PUT orders/_mapping"), Class::Write(EsKind::Settings));
        assert_eq!(k("POST orders/_close"), Class::Write(EsKind::Settings));
        assert_eq!(k("POST _aliases"), Class::Write(EsKind::Settings));
        assert_eq!(k("PUT _cluster/settings"), Class::Write(EsKind::Settings));
        assert_eq!(k("POST _security/api_key"), Class::Write(EsKind::Security));
        assert_eq!(k("PUT _plugins/_security/api/internalusers/u"), Class::Write(EsKind::Security));
        assert_eq!(k("PUT _snapshot/repo/snap"), Class::Write(EsKind::Snapshot));
        assert_eq!(k("POST _transform/orders_daily/_reset"), Class::Write(EsKind::Other));
        // under _plugins/_query, OpenSearch's settings and data sources are writes, not queries
        for s in ["PUT _plugins/_query/settings", "DELETE _plugins/_query/_datasources/x", "POST _plugins/_query/_datasources"] {
            assert!(matches!(k(s), Class::Write(_)), "{s}");
        }
        assert_eq!(k("POST _query"), Class::Read);
        // clearing what a read left on the server
        for s in ["_async_search/abc", "_search/scroll/abc", "_search/point_in_time", "_eql/search/abc", "_query/async/abc", "_sql/async/delete/abc"] {
            assert_eq!(k(&format!("DELETE {s}")), Class::Read, "{s}");
        }
        assert!(matches!(k("DELETE _search/pipeline/mine"), Class::Write(_)));
    }

    #[test]
    fn ops_name_the_endpoint_or_the_request() {
        let reqs = parse("POST orders/_delete_by_query\n{}\nDELETE customers\nPOST _transform/x/_reset").unwrap();
        let (ops, unknown) = kinds::ops_of::<EsGuard>(&reqs);
        assert_eq!(
            ops,
            vec![
                (EsKind::Delete, "_delete_by_query".to_string()),
                (EsKind::Drop, "DELETE customers".to_string()),
                (EsKind::Other, "POST _transform/x/_reset".to_string())
            ]
        );
        assert!(!unknown);
        assert!(EsKind::any_final(&[EsKind::Delete], &[]));
        assert!(!EsKind::any_final(&[EsKind::Index, EsKind::Other], &[]));
    }
}

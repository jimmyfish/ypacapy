//! The Qdrant console's write guard. The text is read as Elasticsearch's is (rest::req::parse_with: a method line, then
//! a JSON body), and each request goes to Qdrant's REST API as written.
//!
//! Qdrant reads with POST as often as with GET (points/query, search, scroll, count, recommend, discover, facet), so
//! the guard reads the endpoint, not the method. GET and HEAD always read. A POST, PUT, PATCH or DELETE that none
//! of the lists below knows is "other", which asks too: a new endpoint is never let through as a read.

use crate::db::kinds::{self, Class, OpGuard, Row, WriteKind};
use crate::db::rest::req::{Examples, Req};
use crate::guard::{Target, Vocab};

/// The examples a parse error gives
pub const EXAMPLES: Examples = Examples { request: "GET collections", first: "GET collections" };

/// What the guard asks about, in Requests to ask about's order
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum QdKind {
    Upsert,
    Payload,
    Delete,
    Drop,
    Create,
    Settings,
    Snapshots,
    Cluster,
    Other,
}

/// Final: an upsert replaces a point with the same id, a payload PUT replaces the whole payload, recovering a snapshot
/// replaces the collection. After a drop, create or settings change the tree is stale.
impl WriteKind for QdKind {
    const ROWS: &'static [Row<Self>] = &[
        Row::of(QdKind::Upsert, "upsert").final_(),
        Row::of(QdKind::Payload, "payload").final_(),
        Row::of(QdKind::Delete, "delete").final_(),
        Row::of(QdKind::Drop, "drop").final_().ddl(),
        Row::of(QdKind::Create, "create").ddl(),
        Row::of(QdKind::Settings, "settings").ddl(),
        Row::of(QdKind::Snapshots, "snapshots").final_(),
        Row::of(QdKind::Cluster, "cluster"),
        Row::of(QdKind::Other, "other"),
    ];
    fn at(self) -> usize {
        self as usize
    }
}

/// Every kind's name, in Requests to ask about's order
pub const KINDS: [&str; 9] = kinds::names(QdKind::ROWS);

/// points/<this>: endpoints that only read (and their /batch and /groups kin)
const READ_POINTS: &[&str] = &["query", "search", "scroll", "count", "recommend", "discover"];

/// What one request does
fn kind(r: &Req) -> Class<QdKind> {
    let m = r.method.as_str();
    if m == "GET" || m == "HEAD" {
        return Class::Read;
    }
    let segs = r.segs();
    let w = Class::Write;
    let first = segs.first().copied().unwrap_or("");
    if segs.contains(&"snapshots") {
        return w(QdKind::Snapshots);
    }
    if first == "cluster" || (first == "collections" && matches!(segs.get(2), Some(&"cluster") | Some(&"shards"))) {
        return w(QdKind::Cluster);
    }
    if first != "collections" {
        return w(QdKind::Other);
    }
    match (segs.get(1).copied(), segs.get(2).copied()) {
        // POST collections/aliases: create, rename or delete aliases
        (Some("aliases"), None) => w(QdKind::Settings),
        (Some(_), None) => match m {
            "DELETE" => w(QdKind::Drop),
            "PUT" => w(QdKind::Create),
            "PATCH" => w(QdKind::Settings),
            _ => w(QdKind::Other),
        },
        (Some(_), Some("index")) => match m {
            "PUT" => w(QdKind::Create),
            "DELETE" => w(QdKind::Settings),
            _ => w(QdKind::Other),
        },
        (Some(_), Some("facet")) if m == "POST" => Class::Read,
        (Some(_), Some("points")) => {
            let rest = &segs[3..];
            match rest.first().copied() {
                // POST collections/<name>/points with ids reads those points; PUT upserts
                None if m == "POST" => Class::Read,
                None if m == "PUT" => w(QdKind::Upsert),
                Some(e) if READ_POINTS.contains(&e) && m == "POST" => Class::Read,
                Some("batch") => w(QdKind::Upsert),
                Some("delete") => w(QdKind::Delete),
                Some("payload" | "vectors") if matches!(rest.get(1), Some(&"delete") | Some(&"clear")) => w(QdKind::Delete),
                Some("payload" | "vectors") => w(QdKind::Payload),
                _ => w(QdKind::Other),
            }
        }
        _ => w(QdKind::Other),
    }
}

/// Requests to ask about, for the guard: final and stale by the rows above
pub static VOCAB: Vocab = Vocab { kinds: &KINDS, is_final: |asked, _| kinds::any_final(QdKind::ROWS, asked) };

/// Qdrant's guard: a request's kind, and how the ask names it
pub struct QdGuard;

impl OpGuard for QdGuard {
    type Item = Req;
    type Kind = QdKind;
    fn classify(r: &Req) -> Class<QdKind> {
        kind(r)
    }
    /// A points endpoint names itself (`points/delete`); the rest are the method and the path
    /// (`DELETE collections/support_kb`)
    fn label(r: &Req, k: QdKind) -> String {
        let segs = r.segs();
        match segs.get(2) {
            Some(&"points") if segs.len() > 3 && k != QdKind::Other => segs[2..].join("/"),
            Some(&"points") if k == QdKind::Upsert => "PUT points".to_string(),
            _ => format!("{} {}", r.method, r.bare()),
        }
    }
    fn name(r: &Req) -> String {
        r.head()
    }
    /// A DELETE that drops a collection (`DELETE collections/support_kb`), or a PUT that adds a payload index
    fn target(r: &Req, _: QdKind) -> Option<Target> {
        match (r.method.as_str(), r.segs().as_slice()) {
            ("DELETE", ["collections", name]) => Some(Target::Collection { name: name.to_string() }),
            ("PUT", ["collections", _, "index", ..]) => Some(Target::PayloadIndex),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::rest::req::parse;

    fn one(src: &str) -> Req {
        parse(src).unwrap().remove(0)
    }

    #[test]
    fn a_collection_drop_and_a_payload_index_name_their_target() {
        let t = |src: &str| {
            let r = one(src);
            match kind(&r) {
                Class::Write(k) => QdGuard::target(&r, k),
                _ => None,
            }
        };
        assert_eq!(t("DELETE collections/support_kb"), Some(Target::Collection { name: "support_kb".into() }));
        assert_eq!(t("PUT collections/support_kb/index?wait=true\n{\"field_name\": \"a\", \"field_schema\": \"float\"}"), Some(Target::PayloadIndex));
        assert_eq!(t("POST collections/support_kb/points/delete\n{\"points\": [1]}"), None);
        assert_eq!(t("DELETE collections/support_kb/index/a"), None);
    }

    #[test]
    fn rows_make_the_vocab() {
        kinds::rows_in_order::<QdKind>();
        kinds::vocab_matches::<QdKind>(&VOCAB);
    }

    #[test]
    fn kinds_by_endpoint() {
        let k = |s: &str| kind(&one(s));
        assert_eq!(k("GET collections/products"), Class::Read);
        assert_eq!(k("POST collections/products/points/query"), Class::Read);
        assert_eq!(k("POST collections/products/points/query/batch"), Class::Read);
        assert_eq!(k("POST collections/products/points/search/matrix/pairs"), Class::Read);
        assert_eq!(k("POST collections/products/points/scroll"), Class::Read);
        assert_eq!(k("POST collections/products/points/count"), Class::Read);
        assert_eq!(k("POST collections/products/points/recommend/groups"), Class::Read);
        assert_eq!(k("POST collections/products/points"), Class::Read);
        assert_eq!(k("POST collections/products/facet"), Class::Read);
        assert_eq!(k("PUT collections/products/points?wait=true"), Class::Write(QdKind::Upsert));
        assert_eq!(k("POST collections/products/points/batch"), Class::Write(QdKind::Upsert));
        assert_eq!(k("POST collections/products/points/payload"), Class::Write(QdKind::Payload));
        assert_eq!(k("PUT collections/products/points/payload"), Class::Write(QdKind::Payload));
        assert_eq!(k("PUT collections/products/points/vectors"), Class::Write(QdKind::Payload));
        assert_eq!(k("POST collections/products/points/delete?wait=true"), Class::Write(QdKind::Delete));
        assert_eq!(k("POST collections/products/points/payload/delete"), Class::Write(QdKind::Delete));
        assert_eq!(k("POST collections/products/points/payload/clear"), Class::Write(QdKind::Delete));
        assert_eq!(k("POST collections/products/points/vectors/delete"), Class::Write(QdKind::Delete));
        assert_eq!(k("DELETE collections/support_kb"), Class::Write(QdKind::Drop));
        assert_eq!(k("PUT collections/songs"), Class::Write(QdKind::Create));
        assert_eq!(k("PUT collections/products/index"), Class::Write(QdKind::Create));
        assert_eq!(k("DELETE collections/products/index/price"), Class::Write(QdKind::Settings));
        assert_eq!(k("PATCH collections/products"), Class::Write(QdKind::Settings));
        assert_eq!(k("POST collections/aliases"), Class::Write(QdKind::Settings));
        assert_eq!(k("POST collections/products/snapshots"), Class::Write(QdKind::Snapshots));
        assert_eq!(k("PUT collections/products/snapshots/recover"), Class::Write(QdKind::Snapshots));
        assert_eq!(k("DELETE snapshots/full.snapshot"), Class::Write(QdKind::Snapshots));
        assert_eq!(k("POST collections/products/cluster"), Class::Write(QdKind::Cluster));
        assert_eq!(k("PUT collections/products/shards"), Class::Write(QdKind::Cluster));
        assert_eq!(k("DELETE cluster/peer/3"), Class::Write(QdKind::Cluster));
        assert_eq!(k("POST collections/songs/points/migrate"), Class::Write(QdKind::Other));
        assert_eq!(k("POST locks"), Class::Write(QdKind::Other));
    }

    #[test]
    fn ops_name_the_endpoint_or_the_request() {
        let reqs = parse("POST collections/p/points/delete?wait=true\n{}\nDELETE collections/kb\nPUT collections/p/points\n{}\nPOST collections/p/points/migrate").unwrap();
        let (ops, unknown) = kinds::ops_of::<QdGuard>(&reqs);
        assert!(!unknown);
        assert_eq!(
            ops,
            vec![(QdKind::Delete, "points/delete".to_string()), (QdKind::Drop, "DELETE collections/kb".to_string()), (QdKind::Upsert, "PUT points".to_string()), (QdKind::Other, "POST collections/p/points/migrate".to_string())]
        );
        assert!((VOCAB.is_final)(&["delete"], &[]));
        assert!(!(VOCAB.is_final)(&["create", "settings", "other"], &[]));
    }
}

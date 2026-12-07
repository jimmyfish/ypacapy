//! The Elasticsearch and OpenSearch console's text, read the way Kibana Dev Tools reads it: a request is a method
//! line (`GET orders/_search`), then its body up to the next method line. `#` and `//` lines are comments. A body
//! is JSON, or one JSON object per line for _bulk and _msearch. `"""` strings (Dev Tools' triple quotes) become JSON
//! strings. Nothing is evaluated: each request goes to the server as its method, path and body.
//!
//! The write guard reads the method and the path against the kinds below. GET and HEAD read; so does a POST to a
//! search endpoint. Any other POST, PUT or DELETE that is in none of the lists is "other", which asks too.

use crate::guard::Vocab;

/// One request of the console text
#[derive(Debug, Clone, PartialEq)]
pub struct Req {
    /// GET, POST, PUT, DELETE, HEAD, PATCH
    pub method: String,
    /// without the leading slash, query string included: orders/_search?size=5
    pub path: String,
    /// the body as sent: JSON, or NDJSON lines ending in a newline
    pub body: Option<String>,
    /// 0-based line of the method line
    pub line: usize,
}

impl Req {
    /// The path without its query string
    pub fn bare(&self) -> &str {
        self.path.split('?').next().unwrap_or("")
    }
    /// The path's segments, without empty ones
    pub fn segs(&self) -> Vec<&str> {
        self.bare().split('/').filter(|s| !s.is_empty()).collect()
    }
    /// The request line only: GET orders/_search
    pub fn head(&self) -> String {
        format!("{} {}", self.method, self.path)
    }
    /// _bulk, _msearch and their kin take one JSON object per line
    pub fn ndjson(&self) -> bool {
        self.segs().iter().any(|s| matches!(*s, "_bulk" | "_msearch")) || self.bare().ends_with("_msearch/template")
    }
}

#[derive(Debug, PartialEq)]
pub struct ParseError {
    pub message: String,
    pub line: usize,
}

/// PATCH for Qdrant (PATCH collections/<name>), which reads its console text the same way
const METHODS: [&str; 6] = ["GET", "POST", "PUT", "DELETE", "HEAD", "PATCH"];

/// A method line: the method (any case), spaces, the path, nothing after it but spaces
fn method_line(line: &str) -> Option<(String, String)> {
    let t = line.trim();
    let (m, rest) = t.split_once(char::is_whitespace).unwrap_or((t, ""));
    let m = m.to_ascii_uppercase();
    if !METHODS.contains(&m.as_str()) {
        return None;
    }
    let path = rest.trim();
    if path.contains(char::is_whitespace) {
        return None;
    }
    Some((m, path.trim_start_matches('/').to_string()))
}

fn comment(line: &str) -> bool {
    let t = line.trim_start();
    t.starts_with('#') || t.starts_with("//")
}

/// Dev Tools' """triple quoted""" strings as JSON strings
fn triple_quotes(body: &str, line: usize) -> Result<String, ParseError> {
    if !body.contains("\"\"\"") {
        return Ok(body.to_string());
    }
    let mut out = String::new();
    let mut rest = body;
    while let Some(i) = rest.find("\"\"\"") {
        out.push_str(&rest[..i]);
        let after = &rest[i + 3..];
        let Some(j) = after.find("\"\"\"") else {
            return Err(ParseError { message: "A \"\"\" string is not closed".into(), line });
        };
        out.push_str(&serde_json::to_string(&after[..j]).unwrap_or_default());
        rest = &after[j + 3..];
    }
    out.push_str(rest);
    Ok(out)
}

/// The examples a parse error gives: for a stray line before the first request, and for text with no request
pub struct Examples {
    pub request: &'static str,
    pub first: &'static str,
}

/// Elasticsearch's examples. Other engines on this text (Qdrant) give their own.
pub const ES_EXAMPLES: Examples = Examples { request: "GET orders/_search", first: "GET _cat/indices?v" };

/// The text into its requests, with Elasticsearch's examples in its errors (the tests' way in; a run gives its
/// engine's examples)
#[cfg(test)]
pub fn parse(src: &str) -> Result<Vec<Req>, ParseError> {
    parse_with(src, &ES_EXAMPLES)
}

/// The text into its requests. Text before the first method line that isn't blank or a comment is an error.
pub fn parse_with(src: &str, ex: &Examples) -> Result<Vec<Req>, ParseError> {
    let mut out: Vec<Req> = vec![];
    let mut body: Vec<&str> = vec![];
    let finish = |out: &mut Vec<Req>, body: &mut Vec<&str>| -> Result<(), ParseError> {
        let Some(r) = out.last_mut() else { return Ok(()) };
        let lines: Vec<&str> = body.drain(..).filter(|l| !comment(l)).collect();
        let text = lines.join("\n");
        if text.trim().is_empty() {
            return Ok(());
        }
        let text = triple_quotes(&text, r.line + 1)?;
        if r.ndjson() {
            // one object per line: each JSON value on one line, whatever the typing spread over several
            let mut parts = vec![];
            for v in serde_json::Deserializer::from_str(&text).into_iter::<serde_json::Value>() {
                let v = v.map_err(|e| ParseError { message: format!("The body isn't JSON: {e}"), line: r.line + e.line() })?;
                parts.push(v.to_string());
            }
            r.body = Some(parts.join("\n") + "\n");
        } else {
            let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| ParseError { message: format!("The body isn't JSON: {e}"), line: r.line + e.line() })?;
            r.body = Some(serde_json::to_string_pretty(&v).unwrap_or(text));
        }
        Ok(())
    };
    for (n, line) in src.lines().enumerate() {
        if let Some((method, path)) = method_line(line) {
            finish(&mut out, &mut body)?;
            out.push(Req { method, path, body: None, line: n });
            continue;
        }
        if out.is_empty() {
            if line.trim().is_empty() || comment(line) {
                continue;
            }
            return Err(ParseError { message: format!("A request starts with a method and a path, such as {}", ex.request), line: n });
        }
        body.push(line);
    }
    finish(&mut out, &mut body)?;
    if out.is_empty() {
        return Err(ParseError { message: format!("There is no request to send. Start with a method and a path, such as {}", ex.first), line: 0 });
    }
    Ok(out)
}

/// What the guard asks about, in Requests to ask about's order
pub const KINDS: [&str; 11] = ["index", "update", "delete", "_bulk", "_reindex", "drop", "create", "settings", "security", "_snapshot", "other"];

/// POST endpoints that only read
const READ_POST: &[&str] = &[
    "_search", "_msearch", "_count", "_explain", "_field_caps", "_mget", "_termvectors", "_mtermvectors", "_rank_eval", "_analyze", "_validate", "_render", "_eql", "_sql", "_query", "_async_search",
    "_pit", "_search_shards", "_knn_search", "_terms_enum", "_semantic_search", "_ppl", "_plugins/_sql", "_plugins/_ppl",
];

#[derive(Debug, PartialEq, Clone, Copy)]
pub enum Kind {
    Read,
    Write(&'static str),
}

/// What one request does
pub fn kind(r: &Req) -> Kind {
    let m = r.method.as_str();
    if m == "GET" || m == "HEAD" {
        return Kind::Read;
    }
    let segs = r.segs();
    let has = |s: &str| segs.contains(&s);
    let first = segs.first().copied().unwrap_or("");
    let w = Kind::Write;
    // the cluster's own APIs, by their first segment
    if first == "_security" || (first == "_plugins" && segs.get(1) == Some(&"_security")) || (first == "_opendistro" && segs.get(1) == Some(&"_security")) {
        return w("security");
    }
    if first == "_snapshot" || first == "_slm" || (first == "_plugins" && segs.get(1) == Some(&"_sm")) {
        return w("_snapshot");
    }
    // reads sent with POST, and clearing a scroll or a point in time
    if READ_POST.iter().any(|e| has(e) || segs.windows(2).any(|p| format!("{}/{}", p[0], p[1]) == *e)) {
        return Kind::Read;
    }
    if m == "DELETE" && (segs.as_slice() == ["_search", "scroll"] || segs.as_slice() == ["_pit"]) {
        return Kind::Read;
    }
    if has("_bulk") {
        return w("_bulk");
    }
    if has("_reindex") {
        return w("_reindex");
    }
    if has("_delete_by_query") {
        return w("delete");
    }
    if has("_update_by_query") || has("_update") {
        return w("update");
    }
    if has("_doc") || has("_create") {
        return if m == "DELETE" { w("delete") } else { w("index") };
    }
    if ["_mapping", "_mappings", "_settings", "_aliases", "_alias", "_close", "_open", "_forcemerge", "_refresh", "_flush", "_cache", "_block"].iter().any(|e| has(e)) || (first == "_cluster" && has("settings")) {
        return w("settings");
    }
    if m == "DELETE" && (first == "_data_stream" || first == "_index_template" || first == "_component_template" || first == "_template" || (first == "_ingest" && has("pipeline")) || !first.starts_with('_')) {
        return w("drop");
    }
    if m == "PUT" && (!first.starts_with('_') && segs.len() == 1 || ["_index_template", "_component_template", "_template", "_data_stream"].contains(&first) || (first == "_ingest" && has("pipeline"))) {
        return w("create");
    }
    if ["_rollover", "_shrink", "_split", "_clone"].iter().any(|e| has(e)) {
        return w("create");
    }
    w("other")
}

/// The run's guard kinds, each with the requests behind it as the ask shows them: `_delete_by_query`, `DELETE customers`
pub type Ops = Vec<(&'static str, String)>;

pub fn kinds(reqs: &[Req]) -> Ops {
    ops_by(reqs, kind, |r, k| {
        // the endpoint names it when it has one; else the method and the path
        let segs = r.segs();
        let ep = segs.iter().rev().find(|s| s.starts_with('_') && !matches!(**s, "_doc" | "_create" | "_update"));
        match (k, ep) {
            ("drop" | "create" | "other" | "security" | "_snapshot", _) | (_, None) => format!("{} {}", r.method, r.bare()),
            (_, Some(e)) => e.to_string(),
        }
    })
}

/// Each write's kind and its op as `label` words it, each op once, in the order they come
pub fn ops_by(reqs: &[Req], kind: fn(&Req) -> Kind, label: impl Fn(&Req, &'static str) -> String) -> Ops {
    let mut ops: Ops = vec![];
    for r in reqs {
        if let Kind::Write(k) = kind(r) {
            let op = label(r, k);
            if !ops.iter().any(|(_, o)| *o == op) {
                ops.push((k, op));
            }
        }
    }
    ops
}

/// Requests to ask about, for the guard: the kinds that delete or overwrite, and the ones after which the tree is stale
pub static VOCAB: Vocab = Vocab {
    kinds: &KINDS,
    is_final: |asked, _| asked.iter().any(|k| matches!(*k, "update" | "delete" | "_bulk" | "_reindex" | "drop")),
    ddl: &["drop", "create", "settings", "_reindex"],
};

#[cfg(test)]
mod tests {
    use super::*;

    fn one(src: &str) -> Req {
        parse(src).unwrap().remove(0)
    }

    #[test]
    fn reads_requests_and_bodies() {
        let r = parse("# big orders\nGET orders/_search\n{\n  \"size\": 2\n}\n\nget /_cat/indices?v\n").unwrap();
        assert_eq!(r.len(), 2);
        assert_eq!((r[0].method.as_str(), r[0].path.as_str(), r[0].line), ("GET", "orders/_search", 1));
        assert_eq!(serde_json::from_str::<serde_json::Value>(r[0].body.as_deref().unwrap()).unwrap()["size"], 2);
        assert_eq!((r[1].method.as_str(), r[1].path.as_str(), r[1].body.as_deref()), ("GET", "_cat/indices?v", None));
    }

    #[test]
    fn bulk_bodies_are_one_object_per_line() {
        let r = one("POST _bulk\n{ \"index\": { \"_index\": \"t\" } }\n{\n  \"a\": 1\n}\n");
        assert_eq!(r.body.as_deref(), Some("{\"index\":{\"_index\":\"t\"}}\n{\"a\":1}\n"));
    }

    #[test]
    fn triple_quotes_become_strings() {
        let r = one("POST _sql\n{ \"query\": \"\"\"select \"a\" from t\"\"\" }");
        assert_eq!(serde_json::from_str::<serde_json::Value>(r.body.as_deref().unwrap()).unwrap()["query"], "select \"a\" from t");
    }

    #[test]
    fn bad_json_and_stray_text_are_errors() {
        assert_eq!(parse("GET x/_search\n{ \"a\" 1 }").unwrap_err().line, 1);
        assert!(parse("orders/_search").is_err());
        assert!(parse("  \n# nothing").is_err());
    }

    #[test]
    fn kinds_by_method_and_path() {
        let k = |s: &str| kind(&one(s));
        assert_eq!(k("GET orders/_search"), Kind::Read);
        assert_eq!(k("POST orders/_search"), Kind::Read);
        assert_eq!(k("POST orders/_count"), Kind::Read);
        assert_eq!(k("POST _search/scroll"), Kind::Read);
        assert_eq!(k("DELETE _search/scroll"), Kind::Read);
        assert_eq!(k("POST _sql?format=txt"), Kind::Read);
        assert_eq!(k("POST orders/_doc"), Kind::Write("index"));
        assert_eq!(k("PUT orders/_doc/1"), Kind::Write("index"));
        assert_eq!(k("PUT orders/_create/1"), Kind::Write("index"));
        assert_eq!(k("DELETE orders/_doc/1"), Kind::Write("delete"));
        assert_eq!(k("POST orders/_update/1"), Kind::Write("update"));
        assert_eq!(k("POST orders/_update_by_query"), Kind::Write("update"));
        assert_eq!(k("POST orders/_delete_by_query"), Kind::Write("delete"));
        assert_eq!(k("POST _bulk"), Kind::Write("_bulk"));
        assert_eq!(k("POST _reindex"), Kind::Write("_reindex"));
        assert_eq!(k("DELETE customers"), Kind::Write("drop"));
        assert_eq!(k("DELETE _data_stream/logs-app-default"), Kind::Write("drop"));
        assert_eq!(k("PUT customers"), Kind::Write("create"));
        assert_eq!(k("PUT _index_template/logs"), Kind::Write("create"));
        assert_eq!(k("PUT _ingest/pipeline/p"), Kind::Write("create"));
        assert_eq!(k("PUT orders/_mapping"), Kind::Write("settings"));
        assert_eq!(k("POST orders/_close"), Kind::Write("settings"));
        assert_eq!(k("POST _aliases"), Kind::Write("settings"));
        assert_eq!(k("PUT _cluster/settings"), Kind::Write("settings"));
        assert_eq!(k("POST _security/api_key"), Kind::Write("security"));
        assert_eq!(k("PUT _plugins/_security/api/internalusers/u"), Kind::Write("security"));
        assert_eq!(k("PUT _snapshot/repo/snap"), Kind::Write("_snapshot"));
        assert_eq!(k("POST _transform/orders_daily/_reset"), Kind::Write("other"));
    }

    #[test]
    fn ops_name_the_endpoint_or_the_request() {
        let reqs = parse("POST orders/_delete_by_query\n{}\nDELETE customers\nPOST _transform/x/_reset").unwrap();
        let ops = kinds(&reqs);
        assert_eq!(ops, vec![("delete", "_delete_by_query".to_string()), ("drop", "DELETE customers".to_string()), ("other", "POST _transform/x/_reset".to_string())]);
        assert!((VOCAB.is_final)(&["delete"], &[]));
        assert!(!(VOCAB.is_final)(&["index", "other"], &[]));
    }
}

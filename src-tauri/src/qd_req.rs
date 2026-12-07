//! The Qdrant console's write guard. The text is read as Elasticsearch's is (es_req::parse_with: a method line, then a
//! JSON body), and each request goes to Qdrant's REST API as written.
//!
//! Qdrant reads with POST as often as with GET (points/query, search, scroll, count, recommend, discover, facet), so
//! the guard reads the endpoint, not the method. GET and HEAD always read. A POST, PUT, PATCH or DELETE that none
//! of the lists below knows is "other", which asks too: a new endpoint is never let through as a read.

use crate::es_req::{self, Examples, Kind, Ops, Req};
use crate::guard::Vocab;

/// The examples a parse error gives
pub const EXAMPLES: Examples = Examples { request: "GET collections", first: "GET collections" };

/// What the guard asks about, in Requests to ask about's order
pub const KINDS: [&str; 9] = ["upsert", "payload", "delete", "drop", "create", "settings", "snapshots", "cluster", "other"];

/// points/<this>: endpoints that only read (and their /batch and /groups kin)
const READ_POINTS: &[&str] = &["query", "search", "scroll", "count", "recommend", "discover"];

/// What one request does
pub fn kind(r: &Req) -> Kind {
    let m = r.method.as_str();
    if m == "GET" || m == "HEAD" {
        return Kind::Read;
    }
    let segs = r.segs();
    let w = Kind::Write;
    let first = segs.first().copied().unwrap_or("");
    if segs.contains(&"snapshots") {
        return w("snapshots");
    }
    if first == "cluster" || (first == "collections" && matches!(segs.get(2), Some(&"cluster") | Some(&"shards"))) {
        return w("cluster");
    }
    if first != "collections" {
        return w("other");
    }
    match (segs.get(1).copied(), segs.get(2).copied()) {
        // POST collections/aliases: create, rename or delete aliases
        (Some("aliases"), None) => w("settings"),
        (Some(_), None) => match m {
            "DELETE" => w("drop"),
            "PUT" => w("create"),
            "PATCH" => w("settings"),
            _ => w("other"),
        },
        (Some(_), Some("index")) => match m {
            "PUT" => w("create"),
            "DELETE" => w("settings"),
            _ => w("other"),
        },
        (Some(_), Some("facet")) if m == "POST" => Kind::Read,
        (Some(_), Some("points")) => {
            let rest = &segs[3..];
            match rest.first().copied() {
                // POST collections/<name>/points with ids reads those points; PUT upserts
                None if m == "POST" => Kind::Read,
                None if m == "PUT" => w("upsert"),
                Some(e) if READ_POINTS.contains(&e) && m == "POST" => Kind::Read,
                Some("batch") => w("upsert"),
                Some("delete") => w("delete"),
                Some("payload" | "vectors") if matches!(rest.get(1), Some(&"delete") | Some(&"clear")) => w("delete"),
                Some("payload" | "vectors") => w("payload"),
                _ => w("other"),
            }
        }
        _ => w("other"),
    }
}

/// The run's guard kinds, each with the requests behind it as the ask shows them: `points/delete`,
/// `DELETE collections/support_kb`
pub fn kinds(reqs: &[Req]) -> Ops {
    es_req::ops_by(reqs, kind, |r, k| {
        let segs = r.segs();
        // a points endpoint names itself (points/delete); the rest are the method and the path
        match segs.get(2) {
            Some(&"points") if segs.len() > 3 && k != "other" => segs[2..].join("/"),
            Some(&"points") if k == "upsert" => "PUT points".to_string(),
            _ => format!("{} {}", r.method, r.bare()),
        }
    })
}

/// Requests to ask about, for the guard. Final: an upsert replaces a point with the same id, a payload PUT replaces the
/// whole payload, recovering a snapshot replaces the collection. After a drop, create or settings change the tree is stale.
pub static VOCAB: Vocab = Vocab {
    kinds: &KINDS,
    is_final: |asked, _| asked.iter().any(|k| matches!(*k, "upsert" | "payload" | "delete" | "drop" | "snapshots")),
    ddl: &["drop", "create", "settings"],
};

#[cfg(test)]
mod tests {
    use super::*;
    use crate::es_req::parse;

    fn one(src: &str) -> Req {
        parse(src).unwrap().remove(0)
    }

    #[test]
    fn kinds_by_endpoint() {
        let k = |s: &str| kind(&one(s));
        assert_eq!(k("GET collections/products"), Kind::Read);
        assert_eq!(k("POST collections/products/points/query"), Kind::Read);
        assert_eq!(k("POST collections/products/points/query/batch"), Kind::Read);
        assert_eq!(k("POST collections/products/points/search/matrix/pairs"), Kind::Read);
        assert_eq!(k("POST collections/products/points/scroll"), Kind::Read);
        assert_eq!(k("POST collections/products/points/count"), Kind::Read);
        assert_eq!(k("POST collections/products/points/recommend/groups"), Kind::Read);
        assert_eq!(k("POST collections/products/points"), Kind::Read);
        assert_eq!(k("POST collections/products/facet"), Kind::Read);
        assert_eq!(k("PUT collections/products/points?wait=true"), Kind::Write("upsert"));
        assert_eq!(k("POST collections/products/points/batch"), Kind::Write("upsert"));
        assert_eq!(k("POST collections/products/points/payload"), Kind::Write("payload"));
        assert_eq!(k("PUT collections/products/points/payload"), Kind::Write("payload"));
        assert_eq!(k("PUT collections/products/points/vectors"), Kind::Write("payload"));
        assert_eq!(k("POST collections/products/points/delete?wait=true"), Kind::Write("delete"));
        assert_eq!(k("POST collections/products/points/payload/delete"), Kind::Write("delete"));
        assert_eq!(k("POST collections/products/points/payload/clear"), Kind::Write("delete"));
        assert_eq!(k("POST collections/products/points/vectors/delete"), Kind::Write("delete"));
        assert_eq!(k("DELETE collections/support_kb"), Kind::Write("drop"));
        assert_eq!(k("PUT collections/songs"), Kind::Write("create"));
        assert_eq!(k("PUT collections/products/index"), Kind::Write("create"));
        assert_eq!(k("DELETE collections/products/index/price"), Kind::Write("settings"));
        assert_eq!(k("PATCH collections/products"), Kind::Write("settings"));
        assert_eq!(k("POST collections/aliases"), Kind::Write("settings"));
        assert_eq!(k("POST collections/products/snapshots"), Kind::Write("snapshots"));
        assert_eq!(k("PUT collections/products/snapshots/recover"), Kind::Write("snapshots"));
        assert_eq!(k("DELETE snapshots/full.snapshot"), Kind::Write("snapshots"));
        assert_eq!(k("POST collections/products/cluster"), Kind::Write("cluster"));
        assert_eq!(k("PUT collections/products/shards"), Kind::Write("cluster"));
        assert_eq!(k("DELETE cluster/peer/3"), Kind::Write("cluster"));
        assert_eq!(k("POST collections/songs/points/migrate"), Kind::Write("other"));
        assert_eq!(k("POST locks"), Kind::Write("other"));
    }

    #[test]
    fn ops_name_the_endpoint_or_the_request() {
        let reqs = parse("POST collections/p/points/delete?wait=true\n{}\nDELETE collections/kb\nPUT collections/p/points\n{}\nPOST collections/p/points/migrate").unwrap();
        assert_eq!(
            kinds(&reqs),
            vec![("delete", "points/delete".to_string()), ("drop", "DELETE collections/kb".to_string()), ("upsert", "PUT points".to_string()), ("other", "POST collections/p/points/migrate".to_string())]
        );
        assert!((VOCAB.is_final)(&["delete"], &[]));
        assert!(!(VOCAB.is_final)(&["create", "settings", "other"], &[]));
    }
}

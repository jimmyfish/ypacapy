//! Elasticsearch's write guard as the shared console run (step_run) reads it, pinned before each request is
//! classified once: the ops in the order the requests come (not sorted, unlike Redis's), which requests count as a
//! write and which leave the tree stale. Every expected value is what the run gave when es_req::kind was asked again
//! per use.
//!
//! The adapters at the top are the only place that names the guard's API: rename there if the shape moves.

use super::guard::EsGuard;
use crate::db::kinds::{self, Class, OpGuard, WriteKind};
use crate::db::rest::req::{parse, Req};

// ---------- adapters ----------

fn reqs(sql: &str) -> Vec<Req> {
    parse(sql).unwrap_or_else(|e| panic!("{sql}: {}", e.message))
}

/// The guard's ops by name, and whether a request is unknown, each request classified once
fn ops(sql: &str) -> (Vec<(&'static str, String)>, bool) {
    let (ops, unknown) = kinds::ops_of::<EsGuard>(&reqs(sql));
    (kinds::named(ops), unknown)
}

/// The one request's flags from its class: (wrote, ddl)
fn flags(sql: &str) -> (bool, bool) {
    match EsGuard::classify(&reqs(sql)[0]) {
        Class::Write(k) => (true, k.is_ddl()),
        _ => (false, false),
    }
}

fn op(k: &'static str, o: &str) -> (&'static str, String) {
    (k, o.to_string())
}

// ---------- ops ----------

#[test]
fn ops_come_in_the_order_written() {
    let sql = "DELETE customers\nPOST orders/_doc\n{}\nPOST _bulk\n{\"index\":{}}\n{\"a\":1}\nPUT orders/_mapping\n{}\nPOST orders/_update/1\n{}";
    let (o, unknown) = ops(sql);
    // not in Requests to ask about's order (index, update, _bulk, …, drop, …, settings): as they come
    assert_eq!(
        o,
        vec![
            op("drop", "DELETE customers"),
            op("index", "POST orders/_doc"),
            op("_bulk", "_bulk"),
            op("settings", "_mapping"),
            op("update", "POST orders/_update/1")
        ]
    );
    assert!(!unknown, "every request has a kind: Elasticsearch never asks as unreadable");
}

#[test]
fn each_op_once_reads_never() {
    let (o, _) = ops("POST orders/_doc\n{}\nGET orders/_search\nPOST orders/_doc\n{}\nPOST orders/_delete_by_query\n{}\nPOST _transform/x/_reset");
    assert_eq!(o, vec![op("index", "POST orders/_doc"), op("delete", "_delete_by_query"), op("other", "POST _transform/x/_reset")]);
    assert_eq!(ops("GET orders/_search\nPOST orders/_count\n{}\nDELETE _search/scroll"), (vec![], false));
}

#[test]
fn the_label_drops_the_query_string() {
    assert_eq!(ops("DELETE logs-2026?ignore_unavailable=true").0, vec![op("drop", "DELETE logs-2026")]);
}

// ---------- wrote and ddl, per request ----------

#[test]
fn wrote_and_ddl_per_request() {
    // (request, wrote, ddl): ddl is a write of a kind in VOCAB.ddl: drop, create, settings, _reindex
    let table: &[(&str, bool, bool)] = &[
        ("GET orders/_search", false, false),
        ("POST orders/_search", false, false),
        ("DELETE _search/scroll", false, false),
        ("POST orders/_doc", true, false),
        ("DELETE orders/_doc/1", true, false),
        ("POST orders/_update_by_query", true, false),
        ("POST _bulk", true, false),
        ("POST _reindex", true, true),
        ("DELETE customers", true, true),
        ("PUT customers", true, true),
        ("PUT orders/_mapping", true, true),
        ("POST _aliases", true, true),
        ("POST orders/_rollover", true, true),
        ("POST _security/api_key", true, false),
        ("PUT _snapshot/repo/snap", true, false),
        ("POST _transform/x/_reset", true, false),
    ];
    for (req, wrote, ddl) in table {
        assert_eq!(flags(req), (*wrote, *ddl), "{req}");
    }
}

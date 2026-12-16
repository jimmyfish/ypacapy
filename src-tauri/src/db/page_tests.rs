//! PageErr moved from rest.rs to db/page.rs: the tabs (Elasticsearch, Qdrant, MongoDB) read its JSON, so its
//! serialized shape is pinned here as rest.rs gave it before the move: tagged by `kind` (camelCase), the fields as
//! named. Also what a PageErr becomes where only words go (String) and while connecting (OpenErr: lost only when
//! Lost).

use serde_json::json;

use super::PageErr;
use crate::db::kept::OpenErr;

fn wire(e: &PageErr) -> serde_json::Value {
    serde_json::to_value(e).unwrap()
}

#[test]
fn every_variant_serializes_as_before() {
    assert_eq!(
        wire(&PageErr::Box { field: "query", title: "The query isn't JSON".into(), message: "The query isn't JSON: expected value".into() }),
        json!({ "kind": "box", "field": "query", "title": "The query isn't JSON", "message": "The query isn't JSON: expected value" })
    );
    assert_eq!(
        wire(&PageErr::Rejected { field: "vector", title: "Wrong vector size".into(), message: "expected dim: 768, got 4".into() }),
        json!({ "kind": "rejected", "field": "vector", "title": "Wrong vector size", "message": "expected dim: 768, got 4" })
    );
    assert_eq!(wire(&PageErr::Lost { message: "Connection refused".into() }), json!({ "kind": "lost", "message": "Connection refused" }));
    assert_eq!(
        wire(&PageErr::NeedsIndex {
            field: "weight_kg".into(),
            title: "Order needs an index".into(),
            hint: "Make a range index on weight_kg".into(),
            message: "No range index".into()
        }),
        json!({ "kind": "needsIndex", "field": "weight_kg", "title": "Order needs an index", "hint": "Make a range index on weight_kg", "message": "No range index" })
    );
    assert_eq!(
        wire(&PageErr::Server { message: "404 index_not_found_exception".into() }),
        json!({ "kind": "server", "message": "404 index_not_found_exception" })
    );
}

#[test]
fn the_constructors_build_the_same_json() {
    // a box's text with more to say: "Title: more"; without: "Title."
    assert_eq!(
        wire(&PageErr::bad("filter", "The filter isn't JSON", Some("expected `:` at line 1".into()))),
        json!({ "kind": "box", "field": "filter", "title": "The filter isn't JSON", "message": "The filter isn't JSON: expected `:` at line 1" })
    );
    assert_eq!(
        wire(&PageErr::bad("sort", "The sort isn't an array", None)),
        json!({ "kind": "box", "field": "sort", "title": "The sort isn't an array", "message": "The sort isn't an array." })
    );
    assert_eq!(wire(&PageErr::server("orders isn't an index")), json!({ "kind": "server", "message": "orders isn't an index" }));
}

#[test]
fn words_and_connecting() {
    let lost = PageErr::Lost { message: "timed out".into() };
    assert_eq!(lost.message(), "timed out");
    let o = OpenErr::from(lost);
    assert!(o.lost, "a read that got no answer while connecting offers Reconnect");
    assert_eq!(o.message, "timed out");
    let o = OpenErr::from(PageErr::server("401 Unauthorized"));
    assert!(!o.lost, "the server answered: reconnecting wouldn't change it");
    assert_eq!(String::from(PageErr::bad("query", "The query isn't JSON", None)), "The query isn't JSON.");
}

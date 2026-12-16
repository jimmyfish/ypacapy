use super::answers::*;
use super::points::*;
use super::tree::*;
use super::*;
use crate::db::rest::resp;

#[test]
fn parse_errors_give_qdrant_examples() {
    for text in ["", "{}"] {
        let m = rest::req::parse_with(text, QOpen::EXAMPLES).unwrap_err().message;
        assert!(m.contains("GET collections") && !m.contains("orders") && !m.contains("_cat"), "{m}");
    }
}

#[test]
fn errors_and_titles() {
    let r = resp(400, r#"{"status":{"error":"Wrong input: Vector dimension error: expected dim: 768, got 4"},"time":0.0}"#);
    assert_eq!(QOpen::says(&r).text, "400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4");
    assert_eq!(QOpen::says(&r).reason, "Wrong input: Vector dimension error: expected dim: 768, got 4");
    let (t, h) = titled("Wrong input: Vector dimension error: expected dim: 768, got 4");
    assert_eq!(t, "The vector has 4 numbers. This collection's vector takes 768");
    assert!(h.is_some());
    assert_eq!(titled("Not found: Collection `x` doesn't exist!").0, "Not found: Collection `x` doesn't exist!");
    assert_eq!(QOpen::says(&resp(401, "Invalid api-key")).text, "401 Unauthorized: Invalid api-key");
    assert_eq!(size_title(1536, 1, Some("text")), "The vector has 1 number. text takes 1,536");
}

#[test]
fn points_become_a_table() {
    let r = resp(
        200,
        r#"{"result":{"points":[{"id":"a1","score":0.97,"payload":{"name":"tee","price":24,"dims":{"w":1}},"vector":{"text":[0.1,0.2,0.3]}},{"id":"a2","payload":{"name":"mug"}}],"next_page_offset":null},"status":"ok","time":0.004}"#,
    );
    let s = shown(&r);
    let names: Vec<&str> = s.columns.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["id", "score", "name", "price", "dims.w", "vector.text"]);
    assert_eq!(s.rows[0][5].as_deref(), Some("[3 × f32]"));
    assert_eq!(s.docs.as_ref().map(Vec::len), Some(2));
    assert!(s.note.unwrap().contains("last page"));
    assert_eq!(QOpen::short(&r), "2 points");
    let s = shown(&resp(200, r#"{"result":{"collections":[{"name":"a"},{"name":"b"}]},"status":"ok"}"#));
    assert_eq!(s.rows.len(), 2);
    assert_eq!(QOpen::short(&resp(200, r#"{"result":{"operation_id":4,"status":"completed"},"status":"ok"}"#)), "completed");
}

#[test]
fn pages_are_read_before_sending() {
    let req = |mode: Mode, point: Option<&str>, vector: Option<&str>, filter: Option<&str>| PointsRequest {
        id: "t".into(),
        collection: "products".into(),
        mode,
        filter: filter.map(String::from),
        payload: None,
        order: None,
        point: point.map(String::from),
        vector: vector.map(String::from),
        using: Some("text".into()),
        threshold: None,
        vectors: false,
        limit: 20,
        offset: 20,
        cursor: Some(json!(42)),
    };
    let (p, b) = points_request(&req(Mode::Browse, None, None, None)).unwrap();
    assert_eq!(p, "collections/products/points/scroll");
    assert_eq!(qd_points_request(req(Mode::Browse, None, None, None)).unwrap().path, "collections/products/points/scroll");
    assert_eq!(b["offset"], 42);
    assert!(b.get("using").is_none());
    let (p, b) = points_request(&req(Mode::Similar, Some("7"), None, None)).unwrap();
    assert_eq!(p, "collections/products/points/query");
    assert_eq!((b["query"].clone(), b["using"].clone(), b["offset"].clone()), (json!(7), json!("text"), json!(20)));
    assert_eq!(
        points_request(&req(Mode::Similar, Some("0b6f5d2e-1c3a-4e8b-9f0a-2d4c6e8f0a1b"), None, None)).unwrap().1["query"],
        "0b6f5d2e-1c3a-4e8b-9f0a-2d4c6e8f0a1b"
    );
    assert!(matches!(points_request(&req(Mode::Similar, Some("tee"), None, None)), Err(PageErr::Box { field: "point", .. })));
    assert_eq!(points_request(&req(Mode::Vector, None, Some("0.1, -0.2"), None)).unwrap().1["query"], json!([0.1, -0.2]));
    assert!(matches!(points_request(&req(Mode::Vector, None, Some("[\"a\"]"), None)), Err(PageErr::Box { field: "vector", .. })));
    assert!(
        matches!(points_request(&req(Mode::Browse, None, None, Some("{ \"must\" [] }"))), Err(PageErr::Box { field: "filter", title, message }) if title == "The filter isn't JSON" && message.starts_with("The filter isn't JSON: "))
    );
    assert_eq!(dim_of("400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4"), Some((768, 4)));
    assert_eq!(no_range_index("Bad request: No range index for `order_by` key: `weight_kg`. Please create one"), Some("weight_kg".into()));
}

#[test]
fn vectors_from_info() {
    let named = json!({ "config": { "params": { "vectors": { "text": { "size": 768, "distance": "Cosine", "on_disk": true } }, "sparse_vectors": { "kw": { "modifier": "idf" } } }, "quantization_config": { "scalar": {} } }, "payload_schema": { "age": { "data_type": "integer", "points": 12 } } });
    let v = vectors_of(&named);
    assert_eq!((v[0].name.as_str(), v[0].size, v[1].sparse), ("text", Some(768), true));
    assert_eq!((v[0].note.as_str(), v[1].note.as_str()), ("on disk, scalar quantization", "IDF modifier"));
    let i = info_of(&named, vec![]);
    assert_eq!((i.payload_index[0].field.as_str(), i.payload_index[0].kind.as_str(), i.payload_index[0].points), ("age", "integer", Some(12)));
    let one = json!({ "config": { "params": { "vectors": { "size": 4, "distance": "Dot" } } } });
    assert_eq!(vectors_of(&one)[0].name, "");
}

/// Needs a local Qdrant on localhost:6333 without an API key, seeded with dev/seed/qdrant.sh:
/// `cargo test --lib -- --ignored qdrant_live`. Reads only.
#[tokio::test]
#[ignore]
async fn qdrant_live() {
    let conn: Conn =
        serde_json::from_value(json!({ "id": "t", "name": "local", "engine": "qdrant", "host": "localhost", "port": 6333, "auth": "none" })).unwrap();
    let t = rest::test::<QOpen>(&conn, None).await.expect("test");
    assert!(t.server.starts_with("Qdrant ") && t.note.as_deref().is_some_and(|n| n.contains("collection")), "{}", t.server);
    let o = <QOpen as RestClient>::connect(&conn, None).await.expect("connect");

    let page = |coll: &str, mode: Mode| PointsRequest {
        id: "t".into(),
        collection: coll.into(),
        mode,
        filter: None,
        payload: None,
        order: None,
        point: None,
        vector: None,
        using: None,
        threshold: None,
        vectors: false,
        limit: 1000,
        offset: 0,
        cursor: None,
    };
    let send = |path: String, body: Value| {
        let o = &o;
        async move {
            let r = o.http.send(Method::POST, &path, Some(&body.to_string()), JSON, false).await.expect("answers");
            (r.status, r.value().cloned().unwrap_or_default())
        }
    };

    // Browse: 1,500 points, 1,000 a page; next_page_offset carries on
    let (path, body) = points_request(&page("capy_sounds", Mode::Browse)).unwrap();
    let (status, v) = send(path, body).await;
    assert_eq!(status, 200);
    assert_eq!(v.pointer("/result/points").and_then(Value::as_array).map(Vec::len), Some(1000));
    let next = v.pointer("/result/next_page_offset").cloned().expect("a next page");
    let (path, body) = points_request(&PointsRequest { cursor: Some(next), ..page("capy_sounds", Mode::Browse) }).unwrap();
    let (_, v) = send(path, body).await;
    assert_eq!(v.pointer("/result/points").and_then(Value::as_array).map(Vec::len), Some(500));
    assert!(v.pointer("/result/next_page_offset").is_some_and(Value::is_null));

    // Similar to: a point's own vector, by name; Qdrant leaves the point itself out
    let first = o.http.read(Method::POST, "collections/capy_capybaras/points/scroll", Some(json!({ "limit": 1 }))).await.unwrap();
    let id = first.pointer("/points/0/id").and_then(Value::as_str).unwrap().to_string();
    let (path, body) =
        points_request(&PointsRequest { point: Some(id.clone()), using: Some("text".into()), limit: 5, ..page("capy_capybaras", Mode::Similar) }).unwrap();
    let (status, v) = send(path, body).await;
    assert_eq!(status, 200, "{v}");
    let pts = v.pointer("/result/points").and_then(Value::as_array).unwrap();
    assert_eq!(pts.len(), 5);
    assert!(pts.iter().all(|p| p.get("score").is_some() && p.get("id").and_then(Value::as_str) != Some(&id)));

    // Vector: the wrong size is Qdrant's 400, and its title says both sizes
    let (path, body) =
        points_request(&PointsRequest { vector: Some("0.1, 0.2".into()), using: Some("text".into()), ..page("capy_capybaras", Mode::Vector) }).unwrap();
    let r = o.http.send(Method::POST, &path, Some(&body.to_string()), JSON, false).await.unwrap();
    assert_eq!(r.status, 400);
    let s = QOpen::says(&r);
    let (title, hint) = titled(&s.reason);
    assert!(title.starts_with("The vector has 2 numbers"), "{}", s.text);
    assert!(hint.is_some());
    assert!(
        matches!(refused_page(&r, "capy_capybaras", Some("text")), PageErr::Rejected { field: "vector", title, .. } if title == "The vector has 2 numbers. text takes 8")
    );

    // order_by on a field with no range index: Qdrant says which
    let (path, body) = points_request(&PointsRequest { order: Some("weight_kg".into()), ..page("capy_capybaras", Mode::Browse) }).unwrap();
    let r = o.http.send(Method::POST, &path, Some(&body.to_string()), JSON, false).await.unwrap();
    assert_eq!(r.status, 400);
    assert!(
        matches!(refused_page(&r, "capy_capybaras", None), PageErr::NeedsIndex { field, hint, .. } if field == "weight_kg" && hint.contains("capy_capybaras")),
        "{}",
        QOpen::says(&r).text
    );

    // a filter, and its estimated count; an alias reads as its collection
    let filter = json!({ "must": [{ "key": "habitat.name", "match": { "value": "river" } }] });
    let c = o.http.read(Method::POST, "collections/capy_live/points/count", Some(json!({ "filter": filter, "exact": false }))).await.unwrap();
    assert_eq!(c.get("count").and_then(Value::as_u64), Some(4));

    // a point with its vectors, and the collection's vectors from its info
    let p = o.http.read(Method::GET, &format!("collections/capy_capybaras/points/{id}"), None).await.unwrap();
    assert_eq!(p.pointer("/vector/text").and_then(Value::as_array).map(Vec::len), Some(8));
    let info = o.http.read(Method::GET, "collections/capy_capybaras", None).await.unwrap();
    let vs = vectors_of(&info);
    assert_eq!(vs.iter().map(|v| (v.name.as_str(), v.sparse)).collect::<Vec<_>>(), [("photo", false), ("text", false), ("tags", true)]);

    // the console's view of a scroll: a table with the payload flattened
    let r =
        o.http.send(Method::POST, "collections/capy_capybaras/points/scroll", Some(r#"{ "limit": 3, "with_vector": ["text"] }"#), JSON, false).await.unwrap();
    let set = shown(&r);
    let names: Vec<&str> = set.columns.iter().map(|c| c.name.as_str()).collect();
    assert!(names.contains(&"habitat.name") && names.contains(&"vector.text"), "{names:?}");
    assert_eq!(set.rows[0][names.iter().position(|n| *n == "vector.text").unwrap()].as_deref(), Some("[8 × f32]"));
}

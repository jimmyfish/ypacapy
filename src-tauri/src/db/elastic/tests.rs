use super::answers::*;
use super::search::*;
use super::*;
use crate::db::rest::{resp, Call};

#[test]
fn cloud_ids_point_at_the_cluster() {
    use base64::Engine as _;
    let enc = base64::engine::general_purpose::STANDARD.encode("ap-southeast-1.aws.found.io:9243$abc123$kb456");
    assert_eq!(cloud_url(&format!("logs-prod:{enc}")).unwrap(), "https://abc123.ap-southeast-1.aws.found.io:9243");
    let enc = base64::engine::general_purpose::STANDARD.encode("us-east-1.aws.found.io$es1$kb1");
    assert_eq!(cloud_url(&format!("x:{enc}")).unwrap(), "https://es1.us-east-1.aws.found.io");
    assert!(cloud_url("nope").is_err());
}

#[test]
fn errors_read_like_dev_tools() {
    let r = resp(
        400,
        r#"{"error":{"root_cause":[{"type":"parsing_exception","reason":"unknown query [match_phrse] did you mean [match_phrase]?"}],"type":"parsing_exception","reason":"x"},"status":400}"#,
    );
    assert_eq!(EOpen::says(&r).text, "400 parsing_exception: unknown query [match_phrse] did you mean [match_phrase]?");
    assert_eq!(EOpen::says(&r).reason, "unknown query [match_phrse] did you mean [match_phrase]?");
    let src = "GET customers/_search\n{ \"query\": { \"match_phrse\": { \"a\": \"b\" } } }";
    assert_eq!(
        suggested(src, "unknown query [match_phrse] did you mean [match_phrase]?").unwrap(),
        (src.replace("match_phrse", "match_phrase"), "match_phrase".into())
    );
    assert_eq!(
        titled("unknown query [match_phrse] did you mean any of [match_phrase, match_none]?", "OpenSearch"),
        "OpenSearch doesn't know the query match_phrse"
    );
    assert_eq!(titled("index [nope] missing", "Elasticsearch"), "Index [nope] missing");
    assert_eq!(EOpen::says(&resp(404, "")).text, "404");
}

#[test]
fn hits_buckets_and_cat_become_tables() {
    let req = |p: &str| rest::req::parse(&format!("GET {p}")).unwrap().remove(0);
    let (s, note) = shown(
        &req("orders/_search"),
        &resp(200, r#"{"took":3,"hits":{"hits":[{"_id":"1","_source":{"status":"paid","customer":{"email":"a@x"}}},{"_id":"2","_source":{"total":5}}]}}"#),
    );
    let names: Vec<&str> = s.columns.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["_id", "status", "customer.email", "total"]);
    assert_eq!(s.rows[1], vec![Some("2".into()), None, None, Some("5".into())]);
    assert!(note.is_none());
    let (s, note) = shown(
        &req("orders/_search"),
        &resp(
            200,
            r#"{"hits":{"total":{"value":0},"hits":[]},"aggregations":{"by_day":{"buckets":[{"key_as_string":"2026-11-07","key":1,"doc_count":412,"revenue":{"value":48210.5}}]}}}"#,
        ),
    );
    let names: Vec<&str> = s.columns.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["key_as_string", "key", "doc_count", "revenue"]);
    assert_eq!(s.rows[0][3].as_deref(), Some("48210.5"));
    assert!(note.unwrap().starts_with("Buckets of aggregations.by_day."));
    let (s, _) = shown(&req("_cat/indices?v"), &resp(200, "health index docs.count\ngreen  orders 48213\n"));
    assert_eq!(s.columns.len(), 3);
    assert_eq!(s.rows[0][1].as_deref(), Some("orders"));
}

#[test]
fn short_words_for_the_history() {
    assert_eq!(EOpen::short(&resp(200, r#"{"took":1,"hits":{"hits":[{},{}]}}"#)), "2 hits");
    assert_eq!(EOpen::short(&resp(200, r#"{"took":842,"total":3120,"deleted":3120}"#)), "3,120 deleted");
    assert_eq!(EOpen::short(&resp(200, r#"{"status":"green"}"#)), "green");
    assert_eq!(EOpen::short(&resp(404, "")), "404 Not Found");
}

async fn one(o: &EOpen, src: &str) -> (Req, Resp) {
    let c = Call::of(rest::req::parse(src).expect("parses").remove(0)).expect("a method");
    let resp = o.send_req(&c, false).await.expect("answers");
    (c.req, resp)
}

/// Needs a local Elasticsearch or OpenSearch on localhost:9200 without sign-in, seeded with dev/seed/elastic.sh:
/// `cargo test --lib -- --ignored elastic_live`. Reads only.
#[tokio::test]
#[ignore]
async fn elastic_live() {
    let conn: Conn =
        serde_json::from_value(json!({ "id": "t", "name": "local", "engine": "elasticsearch", "host": "localhost", "port": 9200, "auth": "none" })).unwrap();
    let t = rest::test::<EOpen>(&conn, None).await.expect("test");
    assert!(t.server.contains(", cluster "), "{}", t.server);
    let o = <EOpen as RestClient>::connect(&conn, None).await.expect("connect");
    assert!(o.server.starts_with("Elasticsearch") || o.server.starts_with("OpenSearch"), "{}", o.server);

    // TLS on, to a cluster that speaks plain HTTP: the error says so
    let tls: Conn = serde_json::from_value(
        json!({ "id": "t2", "name": "local", "engine": "elasticsearch", "host": "localhost", "port": 9200, "auth": "none", "tls": "on" }),
    )
    .unwrap();
    let e = <EOpen as RestClient>::connect(&tls, None).await.err().expect("TLS to plain HTTP fails");
    assert!(e.message.contains("plain HTTP"), "{}", e.message);

    // hits: _id, then _source flattened; docs are the hits as sent
    let (r, resp) = one(&o, "GET capy_capybaras/_search\n{ \"size\": 3, \"sort\": [{ \"born_on\": \"asc\" }] }").await;
    assert!(resp.ok(), "{}", resp.body);
    let (set, note) = shown(&r, &resp);
    assert_eq!(set.rows.len(), 3);
    assert_eq!(set.columns[0].name, "_id");
    assert!(set.columns.iter().any(|c| c.name == "habitat.name"));
    assert_eq!(set.docs.as_ref().map(Vec::len), Some(3));
    assert!(note.is_none());

    // an aggregation with size 0: its buckets, and a note saying so
    let (r, resp) = one(&o, "GET capy_feedings/_search\n{ \"size\": 0, \"aggs\": { \"by_food\": { \"terms\": { \"field\": \"food\" } } } }").await;
    let (set, note) = shown(&r, &resp);
    assert_eq!(set.rows.len(), 5, "{:?}", set.columns);
    assert!(note.unwrap().contains("aggregations.by_food"));

    // _cat with ?v: a table with its own header row, no documents
    let (r, resp) = one(&o, "GET _cat/indices/capy_*?v&s=index").await;
    let (set, _) = shown(&r, &resp);
    assert!(set.docs.is_none());
    assert!(set.columns.iter().any(|c| c.name == "index"), "{:?}", set.columns);

    // a typo the server knows the fix for
    let src = "GET capy_capybaras/_search\n{ \"query\": { \"match_phrse\": { \"name\": \"capy 1\" } } }";
    let (_, resp) = one(&o, src).await;
    assert_eq!(resp.status, 400);
    let s = EOpen::says(&resp);
    assert!(suggested(src, &s.reason).unwrap().0.contains("\"match_phrase\""), "{}", s.text);

    // paging past 10,000: from and size refuse; search_after from the last hit's sort goes on
    let page = |from: u64, after: Option<Value>| SearchRequest {
        id: "t".into(),
        index: "capy_events".into(),
        query: None,
        sort: Some(r#"[{ "seq": "asc" }]"#.into()),
        source: None,
        size: 1000,
        from,
        after,
        label: None,
    };
    assert!(search_body(&page(9500, None)).is_err());
    let v = o.http.read(Method::POST, "capy_events/_search", Some(search_body(&page(9000, None)).unwrap())).await.unwrap();
    let hits = v.pointer("/hits/hits").and_then(Value::as_array).unwrap();
    assert_eq!(hits.len(), 1000);
    let after = hits.last().unwrap().get("sort").cloned();
    let v = o.http.read(Method::POST, "capy_events/_search", Some(search_body(&page(10_000, after)).unwrap())).await.unwrap();
    let first = v.pointer("/hits/hits/0/_source/seq").and_then(Value::as_u64);
    assert_eq!(first, Some(10_001));
}

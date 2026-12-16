use super::*;

#[test]
fn errors_read_as_clickhouse_writes_them() {
    let t = "Code: 60. DB::Exception: Unknown table expression identifier 'evnts' in scope SELECT * FROM evnts. (UNKNOWN_TABLE) (version 25.8.33.6 (official build))";
    assert_eq!(code_of(t), Some(60));
    assert_eq!(bare(t), "Unknown table expression identifier 'evnts' in scope SELECT * FROM evnts");
    let m = "Code: 241. DB::Exception: Memory limit (for query) exceeded: would use 9.32 GiB, maximum: 9.31 GiB.: While executing AggregatingTransform. (MEMORY_LIMIT_EXCEEDED) (version 25.8.9.20 (official build))";
    assert_eq!(title_of(m), "Memory limit (for query) exceeded");
    assert!(matches!(server_err(r#"{"exception":"Code: 47. DB::Exception: nope. (UNKNOWN_IDENTIFIER)"}"#), ChErr::Server(ChServer { code: 47, .. })));
    // the native port answers HTTP with a pointer to 8123
    assert!(matches!(server_err("Port 9000 is for clickhouse-client program\nYou must use port 8123 for HTTP.\n"), ChErr::Other(m) if m == NATIVE_PORT));
}

#[test]
fn lines_become_columns_rows_and_progress() {
    let mut a = Answer::default();
    let mut set = None;
    let mut seen = vec![];
    let mut p = |r, t, b| seen.push((r, t, b));
    for (i, l) in [
        r#"{"progress":{"read_rows":"5","read_bytes":"40","total_rows_to_read":"10","elapsed_ns":"1"}}"#,
        r#"{"meta":[{"name":"id","type":"UInt64"},{"name":"tags","type":"Array(String)"},{"name":"m","type":"Map(String, String)"},{"name":"f","type":"Float64"},{"name":"n","type":"Nullable(String)"}]}"#,
        r#"{"row":["18446744073709551615", ["a","b"], {"k":"v"}, 0.30000000000000004, null]}"#,
        r#"{"row":["1", [], {}, 1.5, "x"]}"#,
    ]
    .into_iter()
    .enumerate()
    {
        // the cap is one row: the second row stops the read
        assert_eq!(take_line(l.as_bytes(), &mut a, &mut set, 1, &mut p).unwrap(), i == 3);
    }
    let s = set.unwrap();
    assert_eq!(s.columns.iter().map(|c| c.ty.as_str()).collect::<Vec<_>>(), ["UInt64", "Array(String)", "Map(String, String)", "Float64", "Nullable(String)"]);
    assert_eq!(
        s.rows,
        vec![vec![Some("18446744073709551615".into()), Some(r#"["a","b"]"#.into()), Some(r#"{"k":"v"}"#.into()), Some("0.30000000000000004".into()), None]]
    );
    assert!(s.truncated);
    assert_eq!(a.read, Some(ReadStats { rows: 5, bytes: 40 }));
    assert_eq!(seen, [(5, 10, 40)]);
    let e = take_line(br#"{"exception":"Code: 395. DB::Exception: boom"}"#, &mut a, &mut None, 10, &mut |_, _, _| {}).unwrap_err();
    assert!(matches!(e, ChErr::Server(ChServer { code: 395, .. })));
}

#[test]
fn an_error_after_the_rows_of_a_format_of_ones_own() {
    let body = "1\tCode: 7 is a row\nCode: 241. DB::Exception: Memory limit exceeded.\nwhile reading. (MEMORY_LIMIT_EXCEEDED)\n";
    assert_eq!(trailing_exception(body), Some("Code: 241. DB::Exception: Memory limit exceeded.\nwhile reading. (MEMORY_LIMIT_EXCEEDED)\n"));
    assert_eq!(trailing_exception("Code: 60. DB::Exception: nope\n"), Some("Code: 60. DB::Exception: nope\n"));
    // a row that only starts with "Code: " is a row
    assert_eq!(trailing_exception("a\nCode: 7 is a row\n"), None);
    assert_eq!(console::with_params("select 1 where d = {db:String}", &[("db", "it's")]), "select 1 where d = {db:String}  -- db = 'it''s'");
}

#[test]
fn the_row_limit_is_a_setting() {
    use crate::db::sql_run::plan_limit;
    let c = guard::classify("select * from events", Engine::Clickhouse);
    assert!(plan_limit(&c, true, 0, 100, "limit", None).0);
    assert!(plan_limit(&c, true, 200, 100, "limit", None).0);
    assert!(!plan_limit(&c, false, 0, 100, "limit", None).0);
    let own = guard::classify("select * from events limit 5", Engine::Clickhouse);
    let (adds, notes) = plan_limit(&own, true, 0, 100, "limit", None);
    assert!(!adds);
    assert!(notes[0].text.contains("limit of its own"));
    assert_eq!(size(2_310_000_000), "2.2 GB");
    assert_eq!(size(512), "512 B");
    assert_eq!(size(1_000_000), "977 KB");
    assert_eq!(size(500 * 1024 * 1024), "500 MB");
}

/// A connection to the local ClickHouse of `docker run -p 8123:8123 -e CLICKHOUSE_PASSWORD=capy
/// clickhouse/clickhouse-server` (YPACAPY_TEST_CH=host:port, default localhost:8123; YPACAPY_TEST_CH_PASSWORD,
/// default capy), as default
fn ch_conn() -> (Conn, Option<String>) {
    let c = super::super::tests::live_conn(Engine::Clickhouse, "YPACAPY_TEST_CH", "localhost:8123", "default");
    (c, Some(std::env::var("YPACAPY_TEST_CH_PASSWORD").unwrap_or_else(|_| "capy".into())))
}

async fn ch() -> CHOpen {
    let (c, pw) = ch_conn();
    <CHOpen as RestClient>::connect(&c, pw).await.unwrap()
}

async fn test(c: &Conn, pw: Option<String>) -> Result<TestResult, String> {
    rest::test::<CHOpen>(c, pw).await
}

async fn one(o: &CHOpen, sql: &str) -> Answer {
    o.send(sql, &Opts { database: "ypacapy_test", timeout_s: 30, ..Default::default() }, 1000, |_, _, _| {})
        .await
        .unwrap_or_else(|e| panic!("{sql}: {}", e.text()))
}

/// Needs a local ClickHouse (see ch_conn()): `cargo test clickhouse -- --ignored`
#[tokio::test]
#[ignore]
async fn clickhouse_runs() {
    let o = ch().await;
    assert!(o.server.starts_with("ClickHouse 2"), "{}", o.server);
    let (c, pw) = ch_conn();
    let t = test(&c, pw).await.unwrap();
    assert_eq!(t.server, o.server);
    let bad = test(&c, Some("wrong".into())).await.unwrap_err();
    assert!(bad.contains("Authentication failed"), "{bad}");
    // the native port says what it is
    let mut native = c.clone();
    native.port = Some(9000);
    assert_eq!(test(&native, None).await.unwrap_err(), NATIVE_PORT);

    o.send("create database if not exists ypacapy_test", &Opts::default(), 10, |_, _, _| {}).await.unwrap();
    one(&o, "drop table if exists capy_events").await;
    one(&o, "create table capy_events (id UInt64, at DateTime64(3, 'Asia/Jakarta'), kind LowCardinality(String), tags Array(String), props Map(String, String), amount Decimal(18, 2), note Nullable(String)) engine = MergeTree order by (kind, id)").await;
    let w = one(&o, "insert into capy_events select number, now64(3), ['sleep','eat','swim'][number % 3 + 1], ['a'], map('k', toString(number)), number / 4, if(number % 2 = 0, null, 'x') from numbers(1000)").await;
    assert_eq!(w.written, 1000);
    assert!(w.set.is_none());

    // UInt64 past 2^53 and decimals keep every digit; arrays and maps as JSON
    let a = one(
        &o,
        "select toUInt64(18446744073709551615) u, toDecimal128('12345678901234567890.12', 2) d, [1, 2] a, map('k', 'v') m, cast(null as Nullable(String)) n",
    )
    .await;
    let s = a.set.unwrap();
    assert_eq!(
        s.rows[0],
        vec![Some("18446744073709551615".into()), Some("12345678901234567890.12".into()), Some("[1,2]".into()), Some(r#"{"k":"v"}"#.into()), None]
    );
    assert_eq!(s.columns[1].ty, "Decimal(38, 2)");

    // the limit setting caps the result only; offset pages
    let lim = Opts { database: "ypacapy_test", limit: Some((10, 20)), ..Default::default() };
    let a = o.send("select id from capy_events order by id", &lim, 1000, |_, _, _| {}).await.unwrap();
    let ids: Vec<_> = a.set.unwrap().rows.into_iter().map(|r| r[0].clone().unwrap()).collect();
    assert_eq!(ids.first().map(String::as_str), Some("20"));
    assert_eq!(ids.len(), 10);
    let a = o.send("select count() from (select id from capy_events)", &Opts { limit: Some((10, 0)), ..lim.clone() }, 1000, |_, _, _| {}).await.unwrap();
    assert_eq!(a.set.unwrap().rows[0][0].as_deref(), Some("1000"));

    // progress: rows read of the rows expected, and the read total for Messages
    let mut seen = 0;
    let a = o
        .send("select count() from numbers_mt(2000000000)", &Opts { timeout_s: 60, ..Default::default() }, 10, |r, t, _| {
            assert!(r <= t);
            seen += 1;
        })
        .await
        .unwrap();
    assert!(seen >= 1);
    assert_eq!(a.read.map(|r| r.rows), Some(2_000_000_000));

    // the row cap stops reading
    let a = one(&o, "select number from numbers(5000)").await;
    assert_eq!(a.set.as_ref().unwrap().rows.len(), 1000);
    assert!(a.set.unwrap().truncated);

    // the person's own FORMAT: its lines as text
    let a = one(&o, "select 1 as x, 'a' as y format CSV").await;
    assert_eq!(a.own_format.as_deref(), Some("CSV"));
    assert_eq!(a.set.unwrap().rows, vec![vec![Some("1,\"a\"".into())]]);

    // errors in ClickHouse's words, before and in the middle of the rows
    let e = o.send("select nope from capy_events", &Opts { database: "ypacapy_test", ..Default::default() }, 10, |_, _, _| {}).await.unwrap_err();
    assert!(matches!(&e, ChErr::Server(ChServer { code: 47, .. })), "{e:?}");
    let e = o.send("select throwIf(number = 3, 'boom') from numbers(10) settings max_block_size = 1", &Opts::default(), 100, |_, _, _| {}).await.unwrap_err();
    assert!(matches!(&e, ChErr::Server(ChServer { code: 395, .. })), "{e:?}");
    let e = o
        .send("select sleepEachRow(1) from numbers(10) settings max_block_size = 1", &Opts { timeout_s: 1, ..Default::default() }, 100, |_, _, _| {})
        .await
        .unwrap_err();
    let re = sql_run::error_of(&e, &c, 1, &[], |s| words(s, 1));
    assert_eq!(re.title, "Stopped at the 1 s statement timeout", "{e:?}");

    // a session carries SET from one statement to the next
    let s = fresh_id();
    let so = Opts { session: Some(&s), ..Default::default() };
    o.send("set max_threads = 3", &so, 10, |_, _, _| {}).await.unwrap();
    let a = o.send("select getSetting('max_threads')", &so, 10, |_, _, _| {}).await.unwrap();
    assert_eq!(a.set.unwrap().rows[0][0].as_deref(), Some("3"));

    // KILL QUERY stops a run's query by its id
    let qid = fresh_id();
    let slow = Opts { query_id: Some(&qid), timeout_s: 60, ..Default::default() };
    let started = Instant::now();
    let (r, killed) = tokio::join!(o.send("select sleepEachRow(1) from numbers(30) settings max_block_size = 1", &slow, 100, |_, _, _| {}), async {
        tokio::time::sleep(Duration::from_millis(1500)).await;
        o.kill(&qid).await
    });
    assert!(killed);
    assert!(r.is_err(), "{r:?}");
    assert!(started.elapsed() < Duration::from_secs(10));
    assert!(!o.kill("x'; drop table t; --").await);

    // the catalog: the tree, columns and keys
    let state = DbState::default();
    state.keep(PerConn(c.id.clone()), Arc::new(ch().await));
    let objs = schema_objects(&state, &c, "ypacapy_test").await.unwrap();
    let ev = objs.tables.iter().find(|t| t.name == "capy_events").unwrap();
    assert_eq!((ev.kind.as_str(), ev.estimate), ("table", Some(1000)));
    let info = table_info(&state, &c, "ypacapy_test", "capy_events").await.unwrap();
    assert_eq!(info.columns.iter().filter(|c| c.primary).map(|c| c.name.as_str()).collect::<Vec<_>>(), ["id", "kind"]);
    assert!(info.columns.iter().any(|c| c.name == "note" && c.nullable));
    assert_eq!(info.indexes[0].columns, ["kind", "id"]);
    let brief = table_columns(&state, &c, "ypacapy_test", "capy_events").await.unwrap();
    assert_eq!(brief.len(), 7);
    let oi = open_info(&state, &c, "").await.unwrap();
    assert!(oi.schemas.contains(&"ypacapy_test".to_string()));
    assert_eq!(oi.schemas.last().map(String::as_str), Some("system"));
    assert_eq!(oi.database, "default");
    // the database picked in the query line is the one the session gets
    let picked = open_info(&state, &c, "ypacapy_test").await.unwrap();
    assert_eq!((picked.database.as_str(), picked.default_schema.as_str()), ("ypacapy_test", "ypacapy_test"));

    one(&o, "drop table capy_events").await;
}

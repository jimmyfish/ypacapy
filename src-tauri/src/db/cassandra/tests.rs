use scylla::errors::DbError;
use scylla::statement::Statement;
use scylla::value::CqlValue;

use super::errors::{says, CDb};
use super::net::nodes_of;
use super::run::{page, read_page, use_of, with_allow_filtering, words};
use super::values::{big_int, cell, date, decimal, duration, rows_of, time, timestamp};
use super::*;
use crate::guard::GuardState;
use crate::settings::SettingsState;
use crate::store::LocalStore;

#[test]
fn big_numbers_keep_every_digit() {
    assert_eq!(big_int(&[]), "0");
    assert_eq!(big_int(&[0x00]), "0");
    assert_eq!(big_int(&[0x7f]), "127");
    assert_eq!(big_int(&[0x80]), "-128");
    assert_eq!(big_int(&[0xff]), "-1");
    assert_eq!(big_int(&[0x00, 0xff]), "255");
    // 2^64
    assert_eq!(big_int(&[0x01, 0, 0, 0, 0, 0, 0, 0, 0]), "18446744073709551616");
    assert_eq!(big_int(&[0xfe, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff]), "-18446744073709551617");
    // 2490 = 0x09ba
    assert_eq!(decimal(&[0x09, 0xba], 2), "24.90");
    assert_eq!(decimal(&[0x05], 3), "0.005");
    assert_eq!(decimal(&[0xfb], 1), "-0.5");
    assert_eq!(decimal(&[0x0c], -2), "1200");
    assert_eq!(decimal(&[0x00], 2), "0.00");
}

#[test]
fn times_read_as_cqlsh_writes_them() {
    assert_eq!(timestamp(1_796_454_511_204), "2026-12-05 07:08:31.204Z");
    assert_eq!(date(1 << 31), "1970-01-01");
    assert_eq!(date((1u32 << 31) + 20_792), "2026-12-05");
    assert_eq!(time(25_711_204_000_000), "07:08:31.204000000");
    assert_eq!(duration(14, 3, 3_600_000_000_000 + 5_000_000), "1y2mo3d1h5ms");
    assert_eq!(duration(0, 0, 0), "0s");
    assert_eq!(duration(0, -2, 0), "-2d");
}

#[test]
fn collections_are_json() {
    let m = CqlValue::Map(vec![(CqlValue::Text("CAPY-MUG".into()), CqlValue::Int(2)), (CqlValue::Text("CAPY-SOCKS".into()), CqlValue::Int(1))]);
    assert_eq!(cell(&m), r#"{"CAPY-MUG":2,"CAPY-SOCKS":1}"#);
    let by_list = CqlValue::Map(vec![(CqlValue::List(vec![CqlValue::Int(1)]), CqlValue::Boolean(true))]);
    assert_eq!(cell(&by_list), "[[[1],true]]");
    let udt = CqlValue::UserDefinedType {
        keyspace: "shop".into(),
        name: "address".into(),
        fields: vec![("city".into(), Some(CqlValue::Text("Bandung".into()))), ("postcode".into(), None)],
    };
    assert_eq!(cell(&udt), r#"{"city":"Bandung","postcode":null}"#);
    assert_eq!(cell(&CqlValue::Set(vec![CqlValue::Text("gift".into())])), r#"["gift"]"#);
    assert_eq!(cell(&CqlValue::Blob(vec![0xca, 0xfe])), "0xcafe");
    assert_eq!(cell(&CqlValue::Text("plain".into())), "plain");
}

#[test]
fn hosts_get_the_port() {
    let mut c = super::super::tests::conn(Engine::Cassandra);
    c.host = Some("10.0.0.5, 10.0.0.6:9043,cass.local".into());
    assert_eq!(nodes_of(&c), ["10.0.0.5:9042", "10.0.0.6:9043", "cass.local:9042"]);
    c.host = Some("::1".into());
    c.port = Some(19042);
    assert_eq!(nodes_of(&c), ["[::1]:19042"]);
    c.host = None;
    c.port = None;
    assert_eq!(nodes_of(&c), ["localhost:9042"]);
}

#[test]
fn use_and_allow_filtering() {
    assert_eq!(use_of("use shop").as_deref(), Some("shop"));
    assert_eq!(use_of("  USE Shop ;").as_deref(), Some("shop"));
    assert_eq!(use_of(r#"use "MyShop""#).as_deref(), Some("MyShop"));
    assert_eq!(use_of("select * from used"), None);
    assert_eq!(use_of("use"), None);
    // a comment after the name isn't part of it
    assert_eq!(use_of("use ks /* x */").as_deref(), Some("ks"));
    assert_eq!(use_of("use ks -- x").as_deref(), Some("ks"));
    assert_eq!(use_of(r#"use "My Ks" // x"#).as_deref(), Some("My Ks"));
    assert_eq!(use_of("use ks extra"), None);
    // the run hands it the statement from its first word on, past the comments above it
    let sql = "-- switch\nuse other; select 1";
    let c = crate::guard::classify(sql, Engine::Cassandra);
    let first = &sql[c.cuts[0].first..c.cuts[0].text.end];
    assert_eq!(first, "use other");
    assert_eq!(use_of(first).as_deref(), Some("other"));
    assert_eq!(with_allow_filtering("select * from orders where status = 'unpaid';\n"), "select * from orders where status = 'unpaid' allow filtering;");
    assert_eq!(
        with_allow_filtering("select * from orders where status = 'unpaid' limit 5"),
        "select * from orders where status = 'unpaid' limit 5 allow filtering"
    );
}

#[test]
fn errors_read_as_cqlsh_prints_them() {
    assert_eq!(
        says(&DbError::Invalid, "Undefined column name nope"),
        "InvalidRequest: Error from server: code=2200 [Invalid query] message=\"Undefined column name nope\""
    );
    let c = super::super::tests::conn(Engine::Cassandra);
    let e = CErr::Server(CDb { e: DbError::Invalid, msg: "Cannot execute this query as it might involve data filtering and thus may have unpredictable performance. If you want to execute this query despite the performance unpredictability, use ALLOW FILTERING".into() });
    let re = sql_run::error_of(&e, &c, 4, &[], |d| words(d, "select * from orders where status = 'unpaid'", true));
    assert_eq!(
        re.recover,
        Some(Recover::Fix { command: "select * from orders where status = 'unpaid' allow filtering".into(), label: "Add allow filtering and run".into() })
    );
    let e = CErr::Server(CDb {
        e: DbError::Unavailable { consistency: Consistency::LocalQuorum, required: 2, alive: 1 },
        msg: "Cannot achieve consistency level LOCAL_QUORUM".into(),
    });
    let re = sql_run::error_of(&e, &c, 3, &[], |d| words(d, "select 1", true));
    assert_eq!(re.title, "Not enough replicas up for LOCAL_QUORUM");
    assert!(re.says.unwrap().contains("code=1000"));
}

/// A connection to the local Cassandra of `docker run -d --name capy-cass -p 9042:9042 -e
/// JVM_OPTS=-Dcassandra.skip_wait_for_gossip_to_settle=0 cassandra:5.0` with PasswordAuthenticator on
/// (YPACAPY_TEST_CASS=host:port, default localhost:9042; user and password cassandra)
fn cass_conn() -> (Conn, Option<String>) {
    let c = super::super::tests::live_conn(Engine::Cassandra, "YPACAPY_TEST_CASS", "localhost:9042", "cassandra");
    (c, Some(std::env::var("YPACAPY_TEST_CASS_PASSWORD").unwrap_or_else(|_| "cassandra".into())))
}

async fn exec(s: &Session, sql: &str) {
    s.query_unpaged(sql, ()).await.unwrap_or_else(|e| panic!("{sql}: {e}"));
}

/// Needs a local Cassandra (see cass_conn()): `cargo test cassandra -- --ignored`
#[tokio::test]
#[ignore]
async fn cassandra_runs() {
    let (c, pw) = cass_conn();
    let t = client::test::<COpen>(&c, pw.clone()).await.unwrap();
    assert!(t.server.starts_with("Cassandra 5"), "{}", t.server);
    assert!(t.note.as_deref().unwrap().contains("datacenter datacenter1 (1 node)"), "{:?}", t.note);
    let bad = client::test::<COpen>(&c, Some("wrong".into())).await.unwrap_err();
    assert!(bad.contains("Check the user and password"), "{bad}");
    let mut nodc = c.clone();
    nodc.datacenter = Some("mars".into());
    let e = client::test::<COpen>(&nodc, pw.clone()).await.unwrap_err();
    assert!(e.starts_with("There's no datacenter mars in ") && e.ends_with("It has datacenter1."), "{e}");
    let mut closed = c.clone();
    closed.port = Some(9);
    closed.connect_timeout = Some(3);
    assert!(client::test::<COpen>(&closed, pw.clone()).await.unwrap_err().contains("Nothing answers CQL"));

    let state = DbState::default();
    let open = connect(&c, pw.clone()).await.unwrap();
    state.keep(PerConn(c.id.clone()), Arc::new(open));
    let o = state.open::<COpen>(&c, "").await.unwrap();
    assert_eq!(o.dc, "datacenter1");
    let s = o.any().await.unwrap();
    exec(&s, "create keyspace if not exists ypacapy_test with replication = {'class': 'SimpleStrategy', 'replication_factor': 1}").await;
    exec(&s, "create type if not exists ypacapy_test.address (street text, city text, postcode text, country text)").await;
    exec(&s, "drop table if exists ypacapy_test.orders_by_customer").await;
    exec(
        &s,
        "create table ypacapy_test.orders_by_customer (customer_id uuid, order_id timeuuid, placed_at timestamp, status text, total decimal, \
         items map<text, int>, tags set<text>, ship_to frozen<address>, big varint, d date, t time, took duration, note text static, \
         primary key ((customer_id), order_id)) with clustering order by (order_id desc)",
    )
    .await;
    exec(&s, "create index if not exists orders_status on ypacapy_test.orders_by_customer (status)").await;
    for i in 0..29 {
        exec(
            &s,
            &format!(
                "insert into ypacapy_test.orders_by_customer (customer_id, order_id, placed_at, status, total, items, tags, ship_to, big, d, t, took) values \
                 (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, now(), '2026-12-05 07:08:31.204+0000', '{}', 24.90, {{'CAPY-MUG': 2}}, {{'gift'}}, \
                 {{street: '3 Jalan Braga', city: 'Bandung', postcode: '40111', country: 'ID'}}, 18446744073709551616, '2026-12-04', '07:08:31.204', 1h5ms)",
                if i == 0 { "unpaid" } else { "paid" }
            ),
        )
        .await;
    }

    // the session in a keyspace reads its tables unqualified; values as the grid shows them
    let ks = o.session("ypacapy_test").await.unwrap();
    let (r, _) = page(&ks, "select total, items, tags, ship_to, big, d, t, took, placed_at, note from orders_by_customer limit 1", 10, PagingState::start())
        .await
        .unwrap();
    let (cols, rows) = rows_of(r).unwrap().unwrap();
    assert_eq!(
        cols.iter().map(|c| c.ty.as_str()).collect::<Vec<_>>(),
        ["decimal", "map<text, int>", "set<text>", "address", "varint", "date", "time", "duration", "timestamp", "text"]
    );
    assert_eq!(
        rows[0],
        vec![
            Some("24.90".into()),
            Some(r#"{"CAPY-MUG":2}"#.into()),
            Some(r#"["gift"]"#.into()),
            Some(r#"{"street":"3 Jalan Braga","city":"Bandung","postcode":"40111","country":"ID"}"#.into()),
            Some("18446744073709551616".into()),
            Some("2026-12-04".into()),
            Some("07:08:31.204000000".into()),
            Some("1h5ms".into()),
            Some("2026-12-05 07:08:31.204Z".into()),
            None,
        ]
    );

    // paging: the state of page 1 reaches page 2; a page whose state wasn't kept is walked to
    let sql = "select order_id, status from orders_by_customer where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21";
    let (r, more, _) = read_page(&o, &ks, "ypacapy_test", sql, 20, 0).await.unwrap();
    let first = rows_of(r).unwrap().unwrap().1;
    assert!(more);
    assert_eq!(first.len(), 20);
    assert_eq!(first[0][1].as_deref(), Some("paid"), "newest first: the unpaid one went in first");
    let (r, more, note) = read_page(&o, &ks, "ypacapy_test", sql, 20, 20).await.unwrap();
    assert_eq!(rows_of(r).unwrap().unwrap().1.len(), 9);
    assert!(!more);
    assert!(note.text.starts_with("Page 2, from the paging state of page 1."));
    o.pages.clear();
    let (r, _, note) = read_page(&o, &ks, "ypacapy_test", sql, 10, 20).await.unwrap();
    assert_eq!(rows_of(r).unwrap().unwrap().1.len(), 9);
    assert!(note.text.contains("read pages 1 to 2 again"));

    // a lightweight transaction answers [applied]
    let (r, _) = page(&ks, "insert into orders_by_customer (customer_id, order_id, status) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, 50554d6e-29bb-11e5-b345-feff819cdc9f, 'x') if not exists", 10, PagingState::start()).await.unwrap();
    assert_eq!(rows_of(r).unwrap().unwrap().0[0].name, "[applied]");
    // a write answers with no rows
    let (r, _) = page(&ks, "update orders_by_customer set status = 'shipped' where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21 and order_id = 50554d6e-29bb-11e5-b345-feff819cdc9f", 10, PagingState::start()).await.unwrap();
    assert!(rows_of(r).unwrap().is_none());

    // a filter off the partition key wants allow filtering, which Fix adds
    let e = page(&ks, "select * from orders_by_customer where total > 1", 10, PagingState::start()).await.unwrap_err();
    let re = sql_run::error_of(&e, &c, 1, &[], |d| words(d, "select * from orders_by_customer where total > 1", true));
    assert_eq!(re.title, "Cassandra won't filter this without allow filtering", "{e:?}");
    let Some(Recover::Fix { command, .. }) = re.recover else { panic!() };
    assert!(page(&ks, &command, 10, PagingState::start()).await.is_ok());
    let e = page(&ks, "select nope from orders_by_customer", 10, PagingState::start()).await.unwrap_err();
    assert!(e.text().starts_with("InvalidRequest: Error from server: code=2200 [Invalid query]"), "{}", e.text());
    let e = page(&ks, "selec 1", 10, PagingState::start()).await.unwrap_err();
    assert!(matches!(e, CErr::Server(CDb { e: DbError::SyntaxError, .. })), "{e:?}");

    // three replicas wanted on one node: QUORUM is unavailable
    exec(&s, "create keyspace if not exists ypacapy_rf3 with replication = {'class': 'SimpleStrategy', 'replication_factor': 3}").await;
    exec(&s, "create table if not exists ypacapy_rf3.t (k int primary key)").await;
    let mut st = Statement::new("select * from ypacapy_rf3.t where k = 1");
    st.set_consistency(Consistency::Quorum);
    let e: CErr = s.query_unpaged(st, ()).await.unwrap_err().into();
    let re = sql_run::error_of(&e, &c, 1, &[], |d| words(d, "", true));
    assert_eq!(re.title, "Not enough replicas up for QUORUM", "{e:?}");

    // the catalog: keyspaces by name (the tree puts Cassandra's own last), starting in one of the person's, the tree,
    // columns and keys
    let oi = open_info(&state, &c, "").await.unwrap();
    assert!(oi.schemas.contains(&"ypacapy_test".to_string()));
    assert!(oi.schemas.is_sorted(), "{:?}", oi.schemas);
    assert!(!is_system(&oi.database), "{}", oi.database);
    assert!(oi.schemas.contains(&"system_views".to_string()));
    assert_eq!(open_info(&state, &c, "ypacapy_test").await.unwrap().database, "ypacapy_test");
    let objs = schema_objects(&state, &c, "ypacapy_test").await.unwrap();
    let t = objs.tables.iter().find(|t| t.name == "orders_by_customer").unwrap();
    assert_eq!((t.kind.as_str(), t.estimate), ("table", None));
    assert!(!schema_objects(&state, &c, "system_views").await.unwrap().tables.is_empty());
    let info = table_info(&state, &c, "ypacapy_test", "orders_by_customer").await.unwrap();
    assert_eq!(info.columns.iter().take(2).map(|c| (c.name.as_str(), c.primary)).collect::<Vec<_>>(), [("customer_id", true), ("order_id", true)]);
    assert_eq!(info.columns[2].ty, "text static");
    assert_eq!(info.indexes[0].columns, ["(customer_id, order_id DESC)"]);
    assert!(
        info.indexes.iter().any(|i| i.name == "orders_status" && i.columns == ["status"]),
        "{:?}",
        info.indexes.iter().map(|i| (&i.name, &i.columns)).collect::<Vec<_>>()
    );
    assert_eq!(table_columns(&state, &c, "ypacapy_test", "orders_by_customer").await.unwrap().len(), 13);

    // the console's whole run: guard, pages by paging state, USE, a write, an error with its fix
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let req = |sql: &str, offset: u64| RunRequest {
        run_id: "cass-run".into(),
        conn_id: c.id.clone(),
        database: Some("ypacapy_test".into()),
        schema: None,
        sql: sql.into(),
        rows: Rows::Page { offset, size: 20 },
        approval: None,
        history: false,
        label: None,
        strong: None,
        rowids: false,
    };
    let go = |r: RunRequest| run(r, c.clone(), Ctx { db: &state, settings: &settings, guard: &guard, store: &store });
    let RunOutcome::Done(d) = go(req(sql, 0)).await.unwrap() else { panic!() };
    assert_eq!((d.sets[0].rows.len(), d.limit, d.sets[0].truncated), (20, Some(20), true));
    let RunOutcome::Done(d) = go(req(sql, 20)).await.unwrap() else { panic!() };
    assert_eq!(d.sets[0].rows.len(), 10, "29 from before plus the LWT's row");
    assert!(!d.sets[0].truncated, "no paging state for a page 3, so no Next");
    let RunOutcome::Done(d) = go(req("use system;\nselect release_version from local", 0)).await.unwrap() else { panic!() };
    assert_eq!(d.sets.len(), 1);
    assert!(d.messages.iter().any(|m| m.text.starts_with("Now in keyspace system")), "{:?}", d.messages);
    let RunOutcome::Done(d) = go(req("update orders_by_customer set status = 'paid' where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21 and order_id = 50554d6e-29bb-11e5-b345-feff819cdc9f", 0)).await.unwrap() else { panic!() };
    assert_eq!((d.affected, d.last_is_query), (None, false));
    assert_eq!(d.messages.last().map(|m| m.text.as_str()), Some("Done."));
    let RunOutcome::Error(e) = go(req("select * from orders_by_customer where total > 1;", 0)).await.unwrap() else { panic!() };
    assert_eq!(
        e.recover,
        Some(Recover::Fix { command: "select * from orders_by_customer where total > 1 allow filtering;".into(), label: "Add allow filtering and run".into() })
    );
    let RunOutcome::Done(d) = go(req("begin batch\n  update orders_by_customer set status = 'x' where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21 and order_id = 50554d6e-29bb-11e5-b345-feff819cdc9f;\n  delete tags from orders_by_customer where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21 and order_id = 50554d6e-29bb-11e5-b345-feff819cdc9f;\napply batch;", 0)).await.unwrap() else { panic!() };
    assert!(d.messages.iter().any(|m| m.text.starts_with("A logged batch")), "{:?}", d.messages);

    // the connection's own keyspace: a missing one says so
    let mut lost = c.clone();
    lost.database = Some("no_such_ks".into());
    let e = client::test::<COpen>(&lost, pw.clone()).await.unwrap_err();
    assert!(e.contains("There's no keyspace no_such_ks"), "{e}");
}

/// A float inside a collection reads as the float it is, not its widened double's digits; NaN has no JSON number and
/// stays a string
#[test]
fn floats_in_a_collection_keep_their_own_digits() {
    assert_eq!(cell(&CqlValue::List(vec![CqlValue::Float(0.1f32)])), "[0.1]");
    assert_eq!(cell(&CqlValue::List(vec![CqlValue::Float(1.5f32), CqlValue::Float(-2.25f32)])), "[1.5,-2.25]");
    assert_eq!(cell(&CqlValue::List(vec![CqlValue::Float(f32::NAN)])), r#"["NaN"]"#);
    // a double keeps its own digits as before
    assert_eq!(cell(&CqlValue::List(vec![CqlValue::Double(0.1)])), "[0.1]");
}

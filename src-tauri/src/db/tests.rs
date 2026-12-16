//! db.rs's tests: the shared outcome shapes, and live runs on the sqlx engines (ignored without a server)

use super::pools::edits::apply;
use super::*;
use crate::conns::SslMode;

/// A failed save keeps the outcome's own shape (kind and fields at the top) and adds the statement's index.
#[test]
fn edit_outcome_names_the_statement() {
    let e = RunOutcome::Error(RunError { title: "t".into(), message: "m".into(), ms: 1, ..Default::default() });
    let v = serde_json::to_value(EditOutcome { outcome: e, statement: Some(2), after_error: None }).unwrap();
    assert_eq!(v["kind"], "error");
    assert_eq!(v["title"], "t");
    assert_eq!(v["statement"], 2);
    let v = serde_json::to_value(EditOutcome { outcome: RunOutcome::cancelled(1, Stop::new(Why::Timeout)), statement: None, after_error: None }).unwrap();
    assert_eq!(v["kind"], "cancelled");
    assert!(v.get("statement").is_none());
}

/// A stop goes to the app as Cancelled with what stopped it: Cancel or the timeout, and whether the engine closed the
/// connection to stop it
#[test]
fn a_stop_says_why_and_whether_it_closed() {
    let v = serde_json::to_value(RunOutcome::cancelled(1, Stop::new(Why::Cancel).closing())).unwrap();
    assert_eq!(v["kind"], "cancelled");
    assert_eq!(v["closed"], true);
    assert_eq!(v["timeout"], false);
    let v = serde_json::to_value(RunOutcome::cancelled(1, Stop::new(Why::Timeout))).unwrap();
    // closed goes out only when it's true
    assert!(v.get("closed").is_none());
    assert_eq!(v["timeout"], true);
    // the race hands a stop over open; closing keeps why
    let s = Stop::new(Why::Timeout);
    assert!(!s.closed() && s.timed_out());
    let s = s.closing();
    assert!(s.closed() && s.timed_out() && s.why == Why::Timeout);
    assert!(!Stop::new(Why::Cancel).timed_out());
}

/// Where it ran and how the limit reads go to the app in camelCase, and only when the engine says
#[test]
fn run_done_says_where_and_how_only_when_set() {
    let v = serde_json::to_value(RunOutcome::Done(RunDone {
        finish: Finish { at: Some("service ERPPDB1, schema FINANCE".into()), limit_says: Some("fetch first 20".into()), ..Default::default() },
        ..Default::default()
    }))
    .unwrap();
    assert_eq!(v["at"], "service ERPPDB1, schema FINANCE");
    assert_eq!(v["limitSays"], "fetch first 20");
    let v = serde_json::to_value(RunOutcome::Done(RunDone::default())).unwrap();
    assert!(v.get("at").is_none() && v.get("limitSays").is_none());
    let v = serde_json::to_value(TableInfo { columns: vec![], indexes: vec![], foreign_keys: vec![], kind: None, no_rollback: false }).unwrap();
    assert!(v.get("kind").is_none());
}

/// A request without rowids reads none
#[test]
fn run_request_rowids_default_off() {
    let r: RunRequest = serde_json::from_value(serde_json::json!({ "runId": "r", "connId": "c", "sql": "select 1", "history": false })).unwrap();
    assert!(!r.rowids);
    let r: RunRequest =
        serde_json::from_value(serde_json::json!({ "runId": "r", "connId": "c", "sql": "select 1", "history": false, "rowids": true })).unwrap();
    assert!(r.rowids);
}

#[test]
fn mysql_defaults_read_as_sql() {
    let d = |v: Option<&str>, ty: &str, extra: &str, maria: bool| mysql_default(v.map(str::to_string), ty, extra, maria);
    assert_eq!(d(Some("pending"), "varchar", "", false).as_deref(), Some("'pending'"));
    assert_eq!(d(Some("it's"), "text", "", false).as_deref(), Some("'it''s'"));
    assert_eq!(d(Some("0"), "int", "", false).as_deref(), Some("0"));
    assert_eq!(d(Some("CURRENT_TIMESTAMP"), "datetime", "DEFAULT_GENERATED on update CURRENT_TIMESTAMP", false).as_deref(), Some("CURRENT_TIMESTAMP"));
    assert_eq!(d(Some("rand()"), "double", "DEFAULT_GENERATED", false).as_deref(), Some("(rand())"));
    assert_eq!(d(None, "int", "", false), None);
    assert_eq!(d(Some("'pending'"), "varchar", "", true).as_deref(), Some("'pending'"));
    assert_eq!(d(Some("NULL"), "varchar", "", true), None);
}

pub(super) fn conn(engine: Engine) -> Conn {
    Conn {
        id: String::new(),
        name: "test".into(),
        engine,
        host: Some("localhost".into()),
        port: None,
        database: Some("postgres".into()),
        user: std::env::var("USER").ok(),
        file: std::env::var("YPACAPY_TEST_SQLITE").ok(),
        color: 1,
        group: None,
        pinned: false,
        level: Default::default(),
        guard: None,
        pass_protect: false,
        touch_id: false,
        unlock_window: None,
        protect: None,
        row_limit: None,
        statement_timeout: None,
        ssl_mode: None,
        ssl_ca: None,
        app_name: None,
        connect_timeout: None,
        heartbeat: None,
        keep_history: None,
        warn_big_limit: None,
        warn_update_all: None,
        auth_source: None,
        srv: false,
        tls: None,
        tls_cert: None,
        tls_key: None,
        replica_set: None,
        read_pref: None,
        direct: false,
        server_check: None,
        key_sep: None,
        scan_count: None,
        cloud_id: None,
        auth: None,
        path_prefix: None,
        instance: None,
        read_intent: false,
        datacenter: None,
        consistency: None,
        read_only: false,
        extensions: false,
        oracle_sid: false,
        descriptor: None,
        privilege: None,
        aws_auth: None,
        aws_profile: None,
        region: None,
        endpoint: None,
        strong_reads: None,
        session_token: None,
        ssh: None,
        last_opened: None,
        created_at: None,
    }
}

/// A live test's connection: conn(engine) pointed at the host:port in env var `at` (default `default`, whose port
/// also stands in when the variable has none), signed in as `user`, with no database picked.
pub(super) fn live_conn(engine: Engine, at: &str, default: &str, user: &str) -> Conn {
    let at = std::env::var(at).unwrap_or_else(|_| default.into());
    conn_at(engine, &at, default, user)
}

/// conn(engine) at `at`, "host:port" (the port of `default` when it has none), signed in as `user`, with no database
/// picked
fn conn_at(engine: Engine, at: &str, default: &str, user: &str) -> Conn {
    let mut c = conn(engine);
    let fallback = default.split_once(':').map_or("", |(_, p)| p);
    let (h, p) = at.split_once(':').unwrap_or((at, fallback));
    c.host = Some(h.into());
    c.port = p.parse().ok();
    c.user = Some(user.into());
    c.database = None;
    c
}

/// A live test's connection from env var `var`, written `user/password@host:port/database` (the port of `default` when
/// it has none), and its password. None when the variable isn't set: the live tests then pass without doing anything.
pub(super) fn live_login(engine: Engine, var: &str, default: &str) -> Option<(Conn, String)> {
    login_of(engine, &std::env::var(var).ok()?, default)
}

/// `user/password@host:port/database` as a connection and its password; None when it doesn't read that way
fn login_of(engine: Engine, v: &str, default: &str) -> Option<(Conn, String)> {
    let (cred, at) = v.trim().rsplit_once('@')?;
    let (user, pw) = cred.split_once('/')?;
    let (host_port, database) = at.split_once('/')?;
    let mut c = conn_at(engine, host_port, default, user);
    c.database = Some(database.into());
    Some((c, pw.into()))
}

/// A DbState holding `c`'s open K, connected with the test's secret (no keychain in tests)
pub(super) async fn opened<K: Kept>(c: &Conn, secret: Option<String>) -> Result<DbState, OpenErr> {
    let state = DbState::default();
    let key = K::key(c, "").map_err(OpenErr::refused)?;
    let open = K::connect(c, &key, secret).await?;
    state.keep(key, Arc::new(open));
    Ok(state)
}

#[test]
fn live_conn_reads_host_and_port() {
    let c = live_conn(Engine::Clickhouse, "YPACAPY_TEST_NO_SUCH_VAR", "localhost:8123", "default");
    assert_eq!((c.host.as_deref(), c.port, c.user.as_deref(), c.database), (Some("localhost"), Some(8123), Some("default"), None));
    assert_eq!(c.engine, Engine::Clickhouse);
}

#[test]
fn a_login_reads_user_password_host_port_and_database() {
    let (c, pw) = login_of(Engine::Oracle, "finance/capy@localhost:1522/FREEPDB1", "localhost:1521").unwrap();
    assert_eq!(
        (c.host.as_deref(), c.port, c.user.as_deref(), c.database.as_deref(), pw.as_str()),
        (Some("localhost"), Some(1522), Some("finance"), Some("FREEPDB1"), "capy")
    );
    // no port: the default's; a password with an @ in it
    let (c, pw) = login_of(Engine::Oracle, "ops/p@ss@db.internal/ERP", "localhost:1521").unwrap();
    assert_eq!((c.host.as_deref(), c.port, c.user.as_deref(), pw.as_str()), (Some("db.internal"), Some(1521), Some("ops"), "p@ss"));
    assert!(login_of(Engine::Oracle, "no-at-sign", "localhost:1521").is_none());
}

async fn open(engine: Engine) -> Open {
    let c = conn(engine);
    let pool = connect(&c, "", None, false, 2).await.expect("connect");
    Open::new(&c, pool).await.unwrap()
}

pub(super) fn done(e: Exec) -> Collected {
    match e {
        Exec::Done(c) => c,
        Exec::Cancelled { .. } => panic!("cancelled"),
    }
}

/// Needs a local PostgreSQL on localhost:5432 that lets $USER in: `cargo test -- --ignored`.
/// Only selects and session-scoped temp tables.
#[tokio::test]
#[ignore]
async fn postgres_runs() {
    let o = open(Engine::Postgres).await;
    assert!(o.server.starts_with("PostgreSQL"), "{}", o.server);
    let sql = "select 1::int8 as id, 't'::bool as ok, null::text as nothing, now() as at, '{\"a\":1}'::jsonb as j; select 2";
    let c = done(execute(&o, None, sql, 100, CancellationToken::new(), 10).await.unwrap());
    assert_eq!(c.sets.len(), 2);
    let s = &c.sets[0];
    let types: Vec<&str> = s.columns.iter().map(|c| c.ty.as_str()).collect();
    assert_eq!(types, ["int8", "bool", "text", "timestamptz", "jsonb"]);
    assert_eq!(s.rows[0][0].as_deref(), Some("1"));
    assert_eq!(s.rows[0][1].as_deref(), Some("t"));
    assert_eq!(s.rows[0][2], None);
    assert_eq!(s.rows[0][4].as_deref(), Some("{\"a\": 1}"));

    // writes in a temp table report rows affected
    let c =
        done(execute(&o, None, "create temp table t (a int); insert into t select generate_series(1, 5)", 100, CancellationToken::new(), 10).await.unwrap());
    assert_eq!(c.affected(), Some(5));

    // cut at the cap
    let c = done(execute(&o, None, "select generate_series(1, 50)", 10, CancellationToken::new(), 10).await.unwrap());
    assert!(c.sets[0].truncated);
    assert_eq!(c.sets[0].rows.len(), 10);

    // an enum sqlx does not know: named from pg_type, with its labels in order
    let sql = "create type pg_temp.mood as enum ('sleepy', 'hungry', 'zoomies'); select 'hungry'::pg_temp.mood as m, 1 as n";
    let c = done(execute(&o, None, sql, 10, CancellationToken::new(), 10).await.unwrap());
    let m = &c.sets[0].columns[0];
    assert!(m.ty.ends_with(".mood"), "{}", m.ty);
    assert_eq!(m.enum_values.as_deref(), Some(&["sleepy".to_string(), "hungry".into(), "zoomies".into()][..]));
    assert_eq!(c.sets[0].columns[1].enum_values, None);

    // the database's own error, with psql's caret
    let sql = "select totl from pg_class";
    let e = execute(&o, None, sql, 10, CancellationToken::new(), 10).await.err().unwrap();
    let RunOutcome::Error(RunError { says, title, recover, .. }) = run_error(&e, sql, o.dialect, &conn(Engine::Postgres), 1) else { panic!() };
    assert_eq!(recover, None);
    assert!(title.starts_with("Column \"totl\" does not exist"), "{title}");
    assert!(says.unwrap().contains("LINE 1: select totl from pg_class\n               ^"));

    // the statement timeout stops a long statement
    let t = Instant::now();
    let r = execute(&o, None, "select pg_sleep(30)", 10, CancellationToken::new(), 1).await.unwrap();
    assert!(matches!(r, Exec::Cancelled { timeout: true }));
    assert!(t.elapsed() < Duration::from_secs(5));
    // and a save: the transaction is dropped, nothing kept
    let t = Instant::now();
    assert!(matches!(apply(&o, &req(&["select pg_sleep(30)".to_string()], true), 1).await.unwrap(), Applied::Stopped(_)));
    assert!(t.elapsed() < Duration::from_secs(5));

    // catalog
    let rows = catalog(&o.pool, "select n.nspname::text from pg_namespace n where n.nspname::text = $1", &["public"]).await.unwrap();
    assert_eq!(first(&rows), "public");
}

/// The catalog queries against session temp tables (one pooled connection, so they see them).
#[tokio::test]
#[ignore]
async fn postgres_catalog() {
    let c = conn(Engine::Postgres);
    let pool = connect(&c, "", None, false, 1).await.expect("connect");
    raw_rows(
        &pool,
        "create temp table cust (id int8 primary key, email text not null); \
         create temp table ord (id int8 primary key, customer_id int8 not null references cust (id) on delete restrict, status text default 'pending', at timestamptz); \
         create index ord_status_at on ord (status, at desc); analyze ord",
    )
    .await
    .unwrap();
    let schema = first(&raw_rows(&pool, "select nspname::text from pg_namespace where oid = pg_my_temp_schema()").await.unwrap());
    let o = Open::new(&c, pool).await.unwrap();
    let objs = schema_objects(&o, &schema).await.unwrap();
    let names: Vec<&str> = objs.tables.iter().map(|t| t.name.as_str()).collect();
    assert_eq!(names, ["cust", "ord"]);
    assert_eq!(objs.tables[1].estimate, Some(0));
    let info = table_catalog(&o, &schema, "ord").await.unwrap();
    let cols: Vec<(&str, &str, bool)> = info.columns.iter().map(|c| (c.name.as_str(), c.ty.as_str(), c.nullable)).collect();
    assert_eq!(cols[0], ("id", "bigint", false));
    assert!(info.columns[0].primary);
    assert_eq!(info.columns[1].references.as_deref(), Some("cust.id"));
    assert_eq!(info.columns[2].default.as_deref(), Some("'pending'::text"));
    assert_eq!(
        info.indexes.iter().map(|i| (i.name.as_str(), i.columns.join(", "))).collect::<Vec<_>>(),
        [("ord_pkey", "id".into()), ("ord_status_at", "status, at desc".into())]
    );
    assert_eq!(info.foreign_keys[0].on_delete, "restrict");
    assert_eq!(info.foreign_keys[0].column, ["customer_id"]);
}

/// The ER diagram's catalog reads against session temp tables: a composite key, a one-to-one key, a view left out, a pick.
#[tokio::test]
#[ignore]
async fn postgres_diagram() {
    let c = conn(Engine::Postgres);
    let pool = connect(&c, "", None, false, 1).await.expect("connect");
    raw_rows(
        &pool,
        "create temp table cust (id int8 primary key, email text); \
         create temp table prof (cust_id int8 not null unique references cust (id), bio text); \
         create temp table ord (id int8, n int, cust_id int8 references cust (id), primary key (id, n)); \
         create temp table line (ord_id int8, ord_n int, sku text, foreign key (ord_id, ord_n) references ord (id, n)); \
         create temp view v as select 1 as one",
    )
    .await
    .unwrap();
    let schema = first(&raw_rows(&pool, "select nspname::text from pg_namespace where oid = pg_my_temp_schema()").await.unwrap());
    let o = Open::new(&c, pool).await.unwrap();
    let d = serde_json::to_value(erd::diagram(&o, &schema, None, true).await.unwrap()).unwrap();
    // views are left out
    let names: Vec<&str> = d["tables"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["cust", "line", "ord", "prof"]);
    let line = d["keys"].as_array().unwrap().iter().find(|k| k["table"] == "line").unwrap();
    assert_eq!(line["columns"], serde_json::json!(["ord_id", "ord_n"]));
    assert_eq!(line["refColumns"], serde_json::json!(["id", "n"]));
    let prof = d["tables"].as_array().unwrap().iter().find(|t| t["name"] == "prof").unwrap();
    assert_eq!(prof["uniques"], serde_json::json!([["cust_id"]]));
    assert_eq!(d["tables"][2]["columns"][1]["primary"], true);
    assert_eq!(d["keys"].as_array().unwrap().len(), 3);
    // picked tables only: line and ord, the composite key between them, nothing of cust or prof
    let picked = ["line".to_string(), "ord".to_string()];
    let d = serde_json::to_value(erd::diagram(&o, &schema, Some(&picked), true).await.unwrap()).unwrap();
    let names: Vec<&str> = d["tables"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["line", "ord"]);
    let mut l = erd::links(&o, &schema).await.unwrap();
    l.sort();
    assert_eq!(l, [["line", "ord"], ["ord", "cust"], ["prof", "cust"]].map(|p| p.map(String::from)));
}

#[tokio::test]
async fn sqlite_runs() {
    let dir = std::env::temp_dir().join(format!("ypacapy-test-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let file = dir.join("t.sqlite");
    let _ = std::fs::remove_file(&file);
    {
        let o = SqliteConnectOptions::new().filename(&file).create_if_missing(true);
        let p = SqlitePool::connect_with(o).await.unwrap();
        sqlx::raw_sql("create table t (id integer primary key, name text, price real, blob blob, ok boolean); insert into t values (1, 'a', 1.5, x'00ff', 1), (2, null, 2, null, 0)")
            .execute(&p)
            .await
            .unwrap();
        p.close().await;
    }
    let mut c = conn(Engine::Sqlite);
    c.file = Some(file.to_string_lossy().into_owned());
    let pool = connect(&c, "", None, false, 1).await.unwrap();
    let o = Open::new(&c, pool).await.unwrap();
    let r = done(execute(&o, None, "select id, name, price, blob, ok, 1 + 1 as two from t", 100, CancellationToken::new(), 10).await.unwrap());
    let s = &r.sets[0];
    assert_eq!(s.rows.len(), 2);
    assert_eq!(s.rows[0][0].as_deref(), Some("1"));
    assert_eq!(s.rows[0][2].as_deref(), Some("1.5"));
    assert_eq!(s.rows[0][3].as_deref(), Some("0x00ff"));
    assert_eq!(s.rows[1][1], None);
    assert_eq!(s.columns[5].ty, "integer");
    let r = done(execute(&o, None, "update t set name = 'b' where id = 2", 100, CancellationToken::new(), 10).await.unwrap());
    assert_eq!(r.affected(), Some(1));
    // grid edits: one transaction, each statement exactly one row, else nothing is kept
    let stmts = |v: &[&str]| v.iter().map(|s| s.to_string()).collect::<Vec<_>>();
    assert!(matches!(
        apply(&o, &req(&stmts(&["update \"t\" set \"name\" = 'x' where \"id\" = '1'", "delete from \"t\" where \"id\" = '2'"]), false), 10).await.unwrap(),
        Applied::Done(2, None)
    ));
    assert_eq!(raw_rows(&o.pool, "select name, (select count(*) from t) from t").await.unwrap(), vec![vec![Some("x".into()), Some("1".into())]]);
    assert!(matches!(
        apply(&o, &req(&stmts(&["update t set name = 'y' where id = 1", "update t set name = 'z' where id = 9"]), false), 10).await.unwrap(),
        Applied::Miss { index: 1, n: 0 }
    ));
    assert!(matches!(
        apply(&o, &req(&stmts(&["update t set name = 'y' where id = 1", "update t set nope = 1 where id = 1"]), false), 10).await.unwrap(),
        Applied::Failed { index: 1, .. }
    ));
    assert_eq!(first(&raw_rows(&o.pool, "select name from t").await.unwrap()), "x");
    raw_rows(&o.pool, "insert into t (id, name) values (2, 'b')").await.unwrap();
    raw_rows(&o.pool, "create table c (id integer primary key); create table o (id integer primary key, c_id integer references c (id) on delete cascade, s text); create index o_s on o (s desc)").await.unwrap();
    let objs = schema_objects(&o, "main").await.unwrap();
    assert_eq!(objs.tables.iter().map(|t| t.name.as_str()).collect::<Vec<_>>(), ["c", "o", "t"]);
    let info = table_catalog(&o, "main", "o").await.unwrap();
    assert!(info.columns[0].primary);
    assert_eq!(info.columns[1].references.as_deref(), Some("c.id"));
    assert_eq!(info.foreign_keys[0].on_delete, "cascade");
    assert!(info.indexes.iter().any(|i| i.name == "o_s" && i.columns == ["s"]));
    // the column editor: DDL changes no rows; one that fails rolls the ones before it back
    let ddl =
        stmts(&["ALTER TABLE t RENAME COLUMN name TO label", "ALTER TABLE t ADD COLUMN region TEXT NOT NULL DEFAULT 'eu'", "ALTER TABLE t DROP COLUMN blob"]);
    assert!(matches!(apply(&o, &req(&ddl, true), 10).await.unwrap(), Applied::Done(3, None)));
    let cols = |info: TableInfo| info.columns.into_iter().map(|c| c.name).collect::<Vec<_>>();
    assert_eq!(cols(table_catalog(&o, "main", "t").await.unwrap()), ["id", "label", "price", "ok", "region"]);
    let bad = stmts(&["ALTER TABLE t RENAME COLUMN label TO title", "ALTER TABLE t DROP COLUMN nope"]);
    assert!(matches!(apply(&o, &req(&bad, true), 10).await.unwrap(), Applied::Failed { index: 1, .. }));
    assert_eq!(cols(table_catalog(&o, "main", "t").await.unwrap()), ["id", "label", "price", "ok", "region"]);
    let _ = std::fs::remove_dir_all(&dir);
}

/// Needs a local MariaDB: `docker run -d --name capy-maria -e MARIADB_ROOT_PASSWORD=capy -p 3307:3306 mariadb:11.8`
/// (YPACAPY_TEST_MARIA=host:port, default localhost:3307), as root with password capy, in the database ypacapy_test.
/// `cargo test mariadb -- --ignored`
#[tokio::test]
#[ignore]
async fn mariadb_runs() {
    let mut c = conn(Engine::Mariadb);
    let at = std::env::var("YPACAPY_TEST_MARIA").unwrap_or_else(|_| "localhost:3307".into());
    let (h, p) = at.split_once(':').unwrap_or((&at, "3307"));
    c.host = Some(h.into());
    c.port = p.parse().ok();
    c.user = Some("root".into());
    c.ssl_mode = Some(SslMode::Disable);
    c.database = None;
    let pw = || Some("capy".to_string());
    // the MySQL driver, and the server says which of the two it is
    let setup = connect(&c, "", pw(), false, 1).await.expect("connect");
    assert!(matches!(setup, Pool::My(_)));
    fetch_raw(&setup, "create database if not exists ypacapy_test").await.unwrap();
    c.database = Some("ypacapy_test".into());
    let pool = connect(&c, "", pw(), false, 3).await.expect("connect");
    let o = Open::new(&c, pool).await.unwrap();
    assert!(o.server.starts_with("MariaDB 11."), "{}", o.server);

    // a database is the schema, and a connection limited to one reads no other
    assert!(check_schema(&c, "ypacapy_test").is_ok());
    assert!(check_schema(&c, "mysql").is_err());
    assert_eq!(quote_ident(Engine::Mariadb, "a`b"), "`a``b`");

    let ddl = "drop table if exists capy_items, capy_orders; \
               create table capy_orders (id int primary key auto_increment, note varchar(20) not null default 'pending', at datetime default current_timestamp()); \
               create table capy_items (order_id int, sku varchar(10), primary key (order_id, sku), foreign key (order_id) references capy_orders(id)); \
               insert into capy_orders (note) values ('a'), ('b')";
    done(execute(&o, None, ddl, 10, CancellationToken::new(), 30).await.unwrap());
    let r = done(execute(&o, None, "select id, note from capy_orders order by id", 10, CancellationToken::new(), 10).await.unwrap());
    assert_eq!(r.sets[0].rows.len(), 2);
    assert_eq!(r.sets[0].rows[1][1].as_deref(), Some("b"));

    // the tree and the column editor: MariaDB's defaults are SQL already
    let objs = schema_objects(&o, "ypacapy_test").await.unwrap();
    assert!(objs.tables.iter().any(|t| t.name == "capy_orders"));
    let info = table_catalog(&o, "ypacapy_test", "capy_orders").await.unwrap();
    let note = info.columns.iter().find(|c| c.name == "note").unwrap();
    assert_eq!(note.default.as_deref(), Some("'pending'"));
    assert!(note.mysql.is_some());

    // the diagram
    let d = erd::diagram(&o, "ypacapy_test", None, false).await.unwrap();
    assert_eq!(serde_json::to_value(&d).unwrap()["keys"].as_array().map(Vec::len), Some(1));

    // Cancel: KILL QUERY from another connection
    let token = CancellationToken::new();
    let t2 = token.clone();
    tokio::spawn(async move {
        tokio::time::sleep(Duration::from_millis(800)).await;
        t2.cancel();
    });
    let t = Instant::now();
    assert!(matches!(execute(&o, None, "select sleep(30)", 10, token, 60).await.unwrap(), Exec::Cancelled { timeout: false }));
    assert!(t.elapsed() < Duration::from_secs(5));

    // read only: a write fails at the server
    let ro = Open::new(&c, connect(&c, "", pw(), true, 1).await.unwrap()).await.unwrap();
    assert!(execute(&ro, None, "insert into capy_orders (note) values ('c')", 10, CancellationToken::new(), 10).await.is_err());

    done(execute(&o, None, "drop table capy_items, capy_orders", 10, CancellationToken::new(), 30).await.unwrap());
}

// ---------- a grid save's row rule, the REST editors' examples, the engine groups ----------

/// edits::missed with the error type pinned (it's generic over the driver's error)
fn miss_of(index: usize, ddl: bool, n: u64) -> Option<super::edits::Applied<String>> {
    super::edits::missed(index, super::edits::expected(None, ddl, index), n)
}

/// A grid save's request for pools::edits::apply: these statements, DDL or not
fn req(stmts: &[String], ddl: bool) -> super::edits::EditRequest {
    super::edits::EditRequest { statements: stmts.to_vec(), ddl, ..Default::default() }
}

/// A row statement must change exactly one row; DDL only has to run.
#[test]
fn a_save_misses_when_a_row_statement_changes_other_than_one_row() {
    assert!(miss_of(0, false, 1).is_none());
    assert!(miss_of(4, true, 1).is_none());
    // DDL: whatever the count, it counts as applied
    assert!(miss_of(3, true, 0).is_none());
    assert!(miss_of(3, true, 7).is_none());
    assert!(matches!(miss_of(2, false, 0), Some(super::edits::Applied::Miss { index: 2, n: 0 })));
    assert!(matches!(miss_of(5, false, 2), Some(super::edits::Applied::Miss { index: 5, n: 2 })));
}

/// Qdrant's console parses with rest::req's parser but gives its own examples, never Elasticsearch's.
#[test]
fn qdrant_parse_errors_give_qdrant_examples() {
    let qd = |src: &str| crate::db::rest::req::parse_with(src, &crate::db::qdrant::guard::EXAMPLES).expect_err("an error").message;
    for src in ["", "   \n\n", "collections/products\n{}", "hello"] {
        let m = qd(src);
        assert!(m.contains("GET collections"), "{src:?}: {m}");
        assert!(!m.contains("orders/_search"), "{src:?}: {m}");
        assert!(!m.contains("_cat/indices"), "{src:?}: {m}");
    }
    // a good request still parses
    assert!(crate::db::rest::req::parse_with("GET collections", &crate::db::qdrant::guard::EXAMPLES).is_ok());
}

#[test]
fn elasticsearch_parse_errors_keep_its_examples() {
    let es = |src: &str| crate::db::rest::req::parse(src).expect_err("an error").message;
    assert!(es("").contains("GET _cat/indices?v"));
    assert!(es("hello").contains("GET orders/_search"));
    assert!(!es("hello").contains("GET collections"));
}

const ENGINES: [Engine; 17] = [
    Engine::Postgres,
    Engine::Mysql,
    Engine::Mariadb,
    Engine::Sqlite,
    Engine::Mongo,
    Engine::Redis,
    Engine::Elasticsearch,
    Engine::Opensearch,
    Engine::Mssql,
    Engine::Qdrant,
    Engine::Cockroach,
    Engine::Clickhouse,
    Engine::Cassandra,
    Engine::Duckdb,
    Engine::Dynamodb,
    Engine::Supabase,
    Engine::Oracle,
];

#[test]
fn file_based_engines_are_sqlite_and_duckdb() {
    for e in ENGINES {
        assert_eq!(e.file_based(), matches!(e, Engine::Sqlite | Engine::Duckdb), "{}", e.label());
    }
}

/// The engines that run SQL (CQL too), which the write guard classifies by statement (guard::spec)
#[test]
fn sql_engines() {
    let is_sql = |e: Engine| guard::spec(e).reads_sql();
    let sql = [
        Engine::Postgres,
        Engine::Mysql,
        Engine::Mariadb,
        Engine::Sqlite,
        Engine::Mssql,
        Engine::Cockroach,
        Engine::Clickhouse,
        Engine::Cassandra,
        Engine::Duckdb,
        Engine::Dynamodb,
        Engine::Supabase,
        Engine::Oracle,
    ];
    for e in ENGINES {
        assert_eq!(is_sql(e), sql.contains(&e), "{}", e.label());
    }
    for e in [Engine::Mongo, Engine::Redis, Engine::Elasticsearch, Engine::Opensearch, Engine::Qdrant] {
        assert!(!is_sql(e), "{}", e.label());
    }
}

/// A later page's note: the page number comes from the offset, the rest says how the engine ran it again.
#[test]
fn page_notes_count_pages_from_one() {
    let note = super::sql_run::page_note;
    assert_eq!(note(0, 20, "offset 0, limit 20"), "Page 1: ypacapy ran it again with offset 0, limit 20.");
    assert_eq!(note(20, 20, "offset 20, limit 20"), "Page 2: ypacapy ran it again with offset 20, limit 20.");
    assert_eq!(note(40, 20, "offset 40, limit 20"), "Page 3: ypacapy ran it again with offset 40, limit 20.");
    // an offset between pages counts as the page it falls in
    assert!(note(45, 20, "x").starts_with("Page 3: "));
    assert_eq!(
        note(200, 100, "offset 200 rows fetch next 100 rows only, after your order by"),
        "Page 3: ypacapy ran it again with offset 200 rows fetch next 100 rows only, after your order by."
    );
}

// ---------- a table's info, every engine's driver, the run errors ----------

/// A column row as the catalog reads it: an int, not null, no default
fn col_row(name: &str) -> ColRow {
    (name.into(), "int".into(), false, None, None)
}

/// A composite key marks each of its columns: (a, b) referencing other(x, y) gives both a and b that reference, and
/// a primary key over (a, b) makes both primary. A single-column key still works.
#[test]
fn table_info_marks_every_column_of_a_composite_key() {
    let cols = vec![col_row("a"), col_row("b"), col_row("c"), col_row("d")];
    let idx = vec![TableIndex::new("t_pkey", names(&["a", "b"]), "btree", true, true), TableIndex::new("t_d", names(&["d"]), "btree", false, false)];
    let fks = vec![
        TableKey::new(
            "fk",
            names(&["a", "b"]),
            "other(x, y)",
            "NO ACTION",
            FkTarget { schema: "public".into(), table: "other".into(), columns: names(&["x", "y"]) },
        ),
        TableKey::new("fk_c", names(&["c"]), "users(id)", "CASCADE", FkTarget { schema: "public".into(), table: "users".into(), columns: names(&["id"]) }),
    ];
    let info = build_info(cols, idx, fks);
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert_eq!(col("a").references.as_deref(), Some("other(x, y)"));
    assert_eq!(col("b").references.as_deref(), Some("other(x, y)"));
    assert_eq!(col("c").references.as_deref(), Some("users(id)"));
    assert_eq!(col("d").references, None);
    assert!(col("a").primary);
    assert!(col("b").primary);
    assert!(!col("c").primary);
    assert!(!col("d").primary);
    // the columns keep their order; the indexes and keys stay as read, one row each
    assert_eq!(info.columns.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["a", "b", "c", "d"]);
    assert_eq!(info.indexes.len(), 2);
    assert_eq!(
        info.foreign_keys.iter().map(|k| (k.column.join(", "), k.references.as_str())).collect::<Vec<_>>(),
        [("a, b".into(), "other(x, y)"), ("c".into(), "users(id)")]
    );
    // the app reads an index's or key's columns as one string
    let json = serde_json::to_value(&info).unwrap();
    assert_eq!(json["indexes"][0]["columns"], "a, b");
    assert_eq!(json["foreignKeys"][0]["column"], "a, b");
}

fn names(n: &[&str]) -> Vec<String> {
    n.iter().map(|s| s.to_string()).collect()
}

#[test]
fn table_info_single_column_key() {
    let info = build_info(
        vec![col_row("id"), col_row("user_id")],
        vec![TableIndex::new("pk", names(&["id"]), "btree", true, true)],
        vec![TableKey::new(
            "fk_user",
            names(&["user_id"]),
            "users(id)",
            "NO ACTION",
            FkTarget { schema: "public".into(), table: "users".into(), columns: names(&["id"]) },
        )],
    );
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert!(col("id").primary);
    assert_eq!(col("id").references, None);
    assert!(!col("user_id").primary);
    assert_eq!(col("user_id").references.as_deref(), Some("users(id)"));
}

/// Each Engine variant's slot in ENGINES. The match has no wildcard: a new variant fails to compile here until it's
/// given a slot, and `engines_lists_every_variant_once` fails until ENGINES holds it.
fn engine_slot(e: Engine) -> usize {
    match e {
        Engine::Postgres => 0,
        Engine::Mysql => 1,
        Engine::Mariadb => 2,
        Engine::Sqlite => 3,
        Engine::Mongo => 4,
        Engine::Redis => 5,
        Engine::Elasticsearch => 6,
        Engine::Opensearch => 7,
        Engine::Mssql => 8,
        Engine::Qdrant => 9,
        Engine::Cockroach => 10,
        Engine::Clickhouse => 11,
        Engine::Cassandra => 12,
        Engine::Duckdb => 13,
        Engine::Dynamodb => 14,
        Engine::Supabase => 15,
        Engine::Oracle => 16,
    }
}

#[test]
fn engines_lists_every_variant_once() {
    for (i, e) in ENGINES.iter().enumerate() {
        assert_eq!(engine_slot(*e), i, "{}", e.label());
    }
}

/// "Couldn't connect to {name}" offers Reconnect; text that couldn't be read says nothing was sent
#[test]
fn no_connect_and_unread_errors() {
    let mut c = conn(Engine::Postgres);
    c.name = "orders-db".into();
    let e = RunError::couldnt_connect(&c, "m".into(), 5, true);
    assert_eq!(e.title, "Couldn't connect to orders-db");
    assert_eq!(e.message, "m");
    assert_eq!(e.ms, 5);
    assert_eq!(e.recover, Some(Recover::Reconnect));
    assert!(e.lost());

    let u = RunError::unread(&c, "T", Some("s".into()), "m".into(), 5);
    assert_eq!(u.title, "T");
    assert_eq!(u.says.as_deref(), Some("s"));
    assert_eq!(u.message, "m");
    assert_eq!(u.hint.as_deref(), Some("Capy reads it before sending, so nothing was sent to orders-db."));
    assert_eq!(u.ms, 5);
    // nothing was sent: the connection is fine, no Reconnect
    assert_eq!(u.recover, None);
    assert!(!u.lost());
}

/// An enum column's labels from its type text: MySQL/MariaDB COLUMN_TYPE `enum('draft','published')`
#[test]
fn enum_labels_reads_mysql_column_type() {
    assert_eq!(super::pools::enum_labels("enum('draft','published')"), Some(vec!["draft".to_string(), "published".to_string()]));
}

/// DuckDB writes `ENUM('a', 'b')`: upper case, a space after the comma
#[test]
fn enum_labels_reads_duckdb_any_case_and_spaces() {
    assert_eq!(super::pools::enum_labels("ENUM('a', 'b')"), Some(vec!["a".to_string(), "b".to_string()]));
    assert_eq!(super::pools::enum_labels("Enum('a','b')"), Some(vec!["a".to_string(), "b".to_string()]));
}

/// A doubled quote inside a label is one quote
#[test]
fn enum_labels_undoubles_quotes() {
    assert_eq!(super::pools::enum_labels("enum('it''s','x')"), Some(vec!["it's".to_string(), "x".to_string()]));
}

/// Types that aren't an enum have no labels; set('a') neither (it holds several at once)
#[test]
fn enum_labels_none_for_other_types() {
    assert_eq!(super::pools::enum_labels("varchar(10)"), None);
    assert_eq!(super::pools::enum_labels("int"), None);
    assert_eq!(super::pools::enum_labels("set('a')"), None);
}

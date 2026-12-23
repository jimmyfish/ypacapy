//! Unit tests for the Hazardous Quality Review fixes: Redis guard finality on two-word server/script labels,
//! ClickHouse error-formatting helpers, DynamoDB session token lookup & SSH tunnel eligibility, and SQL guard
//! statement classification/splitting, and which connections a lost run leaves to the heartbeat.
//!
//! Note: `crate::db::clickhouse::take_line` is private to `db::clickhouse` (unit-tested in `db/clickhouse/tests.rs`),
//! and `crate::db::mongo::exec` is private to `db::mongo`, so only `pub` / `pub(crate)` / `pub(in crate::db)` symbols
//! are exercised here.

use super::clickhouse;
use super::kinds::{ops_of, Class, OpGuard, WriteKind};
use super::redis::cli::{is_final, parse, RedisGuard, RedisKind};
use super::tests::conn;
use super::DbState;
use crate::conns::{session_token_for, Conn, Engine, SecurityLevel, SshAuth, SshTunnel};
use crate::guard::{self, check_ops, GuardState};

// ---------- Redis: ONLY_ADDS / RedisGuard finality ----------

#[test]
fn redis_guard_labels_and_finality() {
    let label = |line: &str, k: RedisKind| {
        let cmd = parse(line).unwrap().into_iter().next().unwrap();
        RedisGuard::label(&cmd, k)
    };

    // Reversible / non-destructive server commands keep their two-word labels and are not final
    let config_set = label("CONFIG SET maxmemory 1gb", RedisKind::Server);
    let client_pause = label("CLIENT PAUSE 1000", RedisKind::Server);
    let client_unpause = label("CLIENT UNPAUSE", RedisKind::Server);
    assert_eq!(config_set, "CONFIG SET");
    assert_eq!(client_pause, "CLIENT PAUSE");
    assert_eq!(client_unpause, "CLIENT UNPAUSE");
    assert!(!is_final(std::slice::from_ref(&config_set)));
    assert!(!is_final(std::slice::from_ref(&client_pause)));
    assert!(!is_final(std::slice::from_ref(&client_unpause)));
    assert!(!is_final(&[config_set.clone(), client_pause.clone(), client_unpause]));

    // SCRIPT LOAD is classified as a Read (never asked)
    let script_load_cmd = parse(r#"SCRIPT LOAD "return 1""#).unwrap().into_iter().next().unwrap();
    assert!(matches!(RedisGuard::classify(&script_load_cmd), Class::Read));

    // Destructive commands are final
    let script_flush = label("SCRIPT FLUSH", RedisKind::Server);
    let del = label("DEL k", RedisKind::Keys);
    let flushdb = label("FLUSHDB", RedisKind::Flush);
    assert_eq!(script_flush, "SCRIPT FLUSH");
    assert_eq!(del, "DEL");
    assert_eq!(flushdb, "FLUSHDB");
    assert!(is_final(std::slice::from_ref(&script_flush)));
    assert!(is_final(&[del]));
    assert!(is_final(&[flushdb]));
    assert!(is_final(&[config_set, script_flush]));

    // Through ops_of + WriteKind::any_final (the path step_run / check_ops uses)
    let (ops, unknown) = ops_of::<RedisGuard>(&parse("CONFIG SET maxmemory 1gb\nCLIENT PAUSE 1000").unwrap());
    assert!(!unknown);
    assert_eq!(ops, vec![(RedisKind::Server, "CONFIG SET".into()), (RedisKind::Server, "CLIENT PAUSE".into())]);
    let names: Vec<String> = ops.iter().map(|(_, o)| o.clone()).collect();
    assert!(!RedisKind::any_final(&[RedisKind::Server], &names));

    let (ops, unknown) = ops_of::<RedisGuard>(&parse("SCRIPT FLUSH").unwrap());
    assert!(!unknown);
    assert_eq!(ops, vec![(RedisKind::Server, "SCRIPT FLUSH".into())]);
    let names: Vec<String> = ops.iter().map(|(_, o)| o.clone()).collect();
    assert!(RedisKind::any_final(&[RedisKind::Server], &names));

    assert_eq!(RedisGuard::classify(&parse("CONFIG SET maxmemory 1gb").unwrap()[0]), Class::Write(RedisKind::Server));
    assert_eq!(RedisGuard::classify(&parse("SCRIPT FLUSH").unwrap()[0]), Class::Write(RedisKind::Server));
}

#[tokio::test]
async fn redis_check_ops_sets_final_flag_from_labels() {
    let mut c = conn(Engine::Redis);
    c.level = SecurityLevel::Low;
    let guard = GuardState::default();

    let (ops, unknown) = ops_of::<RedisGuard>(&parse("CONFIG SET maxmemory 1gb").unwrap());
    let ask = check_ops(ops, &[], unknown, &c, None, &guard).await.unwrap().expect("Low asks on server write");
    assert_eq!(ask.ops.as_deref(), Some(&["CONFIG SET".to_string()][..]));
    assert!(!ask.final_);

    let (ops, unknown) = ops_of::<RedisGuard>(&parse("SCRIPT FLUSH").unwrap());
    let ask = check_ops(ops, &[], unknown, &c, None, &guard).await.unwrap().expect("Low asks on SCRIPT FLUSH");
    assert_eq!(ask.ops.as_deref(), Some(&["SCRIPT FLUSH".to_string()][..]));
    assert!(ask.final_);

    let (ops, unknown) = ops_of::<RedisGuard>(&parse("DEL k").unwrap());
    let ask = check_ops(ops, &[], unknown, &c, None, &guard).await.unwrap().expect("Low asks on DEL");
    assert_eq!(ask.ops.as_deref(), Some(&["DEL".to_string()][..]));
    assert!(ask.final_);
}

// ---------- ClickHouse: crate/db-visible helpers ----------

#[test]
fn clickhouse_error_helpers_strip_code_and_version() {
    let msg = "Code: 60. DB::Exception: Table default.missing does not exist. (UNKNOWN_TABLE) (version 25.8.33.6 (official build))";
    assert_eq!(clickhouse::bare(msg), "Table default.missing does not exist");
    assert_eq!(clickhouse::title_of(msg), "Table default.missing does not exist");
    assert!(clickhouse::NATIVE_PORT.contains("8123"));

    let empty = clickhouse::Answer::default();
    assert!(empty.set.is_none());
    assert_eq!(empty.written, 0);
}

// ---------- Connections: session_token_for and SSH tunnel eligibility ----------

#[tokio::test]
async fn session_token_for_prefers_scoped_token_and_handles_empty_id() {
    let mut c = conn(Engine::Dynamodb);
    c.id = String::new();
    let got = crate::conns::session_token_scope(Some("scoped-session-token".into()), session_token_for(&c)).await.unwrap();
    assert_eq!(got.as_deref(), Some("scoped-session-token"));

    let empty = crate::conns::session_token_scope(Some(String::new()), session_token_for(&c)).await.unwrap();
    assert_eq!(empty, None);

    let none = crate::conns::session_token_scope(None, session_token_for(&c)).await.unwrap();
    assert_eq!(none, None);
}

#[test]
fn conn_tunnels_rejects_file_aws_and_mongo_srv() {
    let ssh = Some(SshTunnel {
        enabled: true,
        host: "bastion.example.com".into(),
        port: None,
        user: "ops".into(),
        auth: SshAuth::Key,
        key_file: None,
        config_host: None,
    });
    let with_ssh = |engine, srv| Conn { ssh: ssh.clone(), srv, ..conn(engine) };

    assert!(!with_ssh(Engine::Sqlite, false).tunnels());
    assert!(!with_ssh(Engine::Duckdb, false).tunnels());
    assert!(!with_ssh(Engine::Dynamodb, false).tunnels());
    assert!(!with_ssh(Engine::Mongo, true).tunnels());

    assert!(with_ssh(Engine::Mongo, false).tunnels());
    assert!(with_ssh(Engine::Postgres, false).tunnels());
    assert!(with_ssh(Engine::Mysql, false).tunnels());
    assert!(with_ssh(Engine::Redis, false).tunnels());
}

// ---------- Guard: classify + Classified::parts ----------

#[test]
fn guard_classify_parts_and_row_texts_track_writes_and_queries() {
    let sql = "INSERT INTO orders (id) VALUES (1); SELECT id FROM orders; DELETE FROM orders WHERE id = 1";
    let c = guard::classify(sql, Engine::Postgres);
    assert_eq!(c.count, 3);
    assert!(!c.ddl());
    assert!(!c.last_is_query);

    let parts = c.parts(sql);
    assert_eq!(parts.len(), 3);
    assert!((parts[0].writes, parts[0].query) == (true, false));
    assert!((parts[1].writes, parts[1].query) == (false, true));
    assert!((parts[2].writes, parts[2].query) == (true, false));
    assert_eq!(c.row_texts(sql), vec!["SELECT id FROM orders"]);

    let ddl = guard::classify("CREATE TABLE items (id int)", Engine::Postgres);
    assert!(ddl.ddl());
}

// ---------- DbState: a run that loses a connection already closed ----------

#[tokio::test]
async fn lose_leaves_a_closed_connection_closed() {
    let db = DbState::default();
    let c = Conn { id: "c1".into(), ..conn(Engine::Postgres) };
    let lost = || db.lost.lock().unwrap().conns.contains_key("c1");

    db.drop_conn("c1");
    db.lose(&c);
    assert!(!lost(), "the heartbeat must not open a closed connection again");

    db.begin_open("c1");
    db.lose(&c);
    assert!(lost(), "one opened since is the heartbeat's to open again");
}

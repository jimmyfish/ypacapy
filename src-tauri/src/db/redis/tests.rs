use super::cli::{self, Cmd};
use super::keys::read_key;
use super::values::{quoted, table};
use super::*;

fn c(s: &str) -> Cmd {
    cli::parse(s).unwrap().remove(0)
}
fn b(s: &str) -> Value {
    Value::BulkString(s.as_bytes().to_vec())
}

#[test]
fn console_history_masks_passwords() {
    let l = |s: &str| line_text(&c(s).args);
    assert_eq!(l("AUTH hunter2"), "AUTH ••••••••");
    assert_eq!(l("auth admin hunter2"), "auth admin ••••••••");
    assert_eq!(l("HELLO 3 AUTH admin hunter2 SETNAME x"), "HELLO 3 AUTH admin •••••••• SETNAME x");
    assert_eq!(l("MIGRATE h 6379 k 0 5000 AUTH2 u pw KEYS a"), "MIGRATE h 6379 k 0 5000 AUTH2 u •••••••• KEYS a");
    assert_eq!(l("MIGRATE h 6379 k 0 5000 AUTH pw"), "MIGRATE h 6379 k 0 5000 AUTH ••••••••");
    assert_eq!(l("CONFIG SET requirepass s3cret maxmemory 1gb"), "CONFIG SET requirepass •••••••• maxmemory 1gb");
    assert_eq!(l("ACL SETUSER bob on >pw ~* +@all"), "ACL SETUSER bob on >•••••••• ~* +@all");
    assert_eq!(l("SET \"a key\" v"), "SET \"a key\" v");
    assert_eq!(l("SCAN 0 MATCH * COUNT 500"), "SCAN 0 MATCH * COUNT 500");
}

#[test]
fn prints_like_redis_cli() {
    assert_eq!(raw(&Value::Nil), "(nil)");
    assert_eq!(raw(&Value::Int(3)), "(integer) 3");
    assert_eq!(raw(&b("a\"b\n")), r#""a\"b\n""#);
    assert_eq!(raw(&Value::Array(vec![])), "(empty array)");
    let nested = Value::Array(vec![b("x"), Value::Array(vec![b("a"), b("b")])]);
    assert_eq!(raw(&nested), "1) \"x\"\n2) 1) \"a\"\n   2) \"b\"");
    let ten = Value::Array((0..10).map(|i| b(&i.to_string())).collect());
    assert!(raw(&ten).starts_with(" 1) \"0\"\n"));
    assert_eq!(quoted(&[0xff, b'a']), "\"\\xffa\"");
}

#[test]
fn shapes_replies_into_tables() {
    let (cols, rows, _) = table(&c("ZRANGE lb 0 1 REV WITHSCORES"), &Value::Array(vec![b("mei"), b("4820"), b("ana"), b("4415")]));
    assert_eq!((cols[0].name.as_str(), cols[1].ty.as_str(), rows.len()), ("member", "double", 2));
    let (cols, rows, _) = table(&c("HGETALL user:1"), &Value::Array(vec![b("email"), b("a@b"), b("city"), b("Osaka")]));
    assert_eq!((cols[0].name.as_str(), rows[1][1].as_deref()), ("field", Some("Osaka")));
    let (cols, rows, note) = table(&c("SCAN 0 MATCH s:*"), &Value::Array(vec![b("17"), Value::Array(vec![b("s:1"), b("s:2")])]));
    assert_eq!((cols[0].name.as_str(), rows.len()), ("key", 2));
    assert!(note.unwrap().contains("17"));
    let entry = |id: &str, kv: &[&str]| Value::Array(vec![b(id), Value::Array(kv.iter().map(|s| b(s)).collect())]);
    let (cols, rows, _) = table(&c("XRANGE ev - +"), &Value::Array(vec![entry("1-0", &["a", "1"]), entry("2-0", &["b", "2"])]));
    assert_eq!(cols.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["id", "a", "b"]);
    assert_eq!(rows[1], vec![Some("2-0".into()), None, Some("2".into())]);
    let (cols, _, _) = table(&c("DEL a"), &Value::Int(1));
    assert_eq!(cols[0].name, "integer");
}

#[test]
fn reads_the_database_number() {
    let mut conn: Conn = toml::from_str("id = \"\"\nname = \"t\"\nengine = \"redis\"\n").unwrap();
    assert_eq!(db_of(&conn), Ok(0));
    conn.database = Some("3".into());
    assert_eq!(db_of(&conn), Ok(3));
    conn.database = Some("main".into());
    assert!(db_of(&conn).is_err());
}

/// A Redis to run against, with nothing in it worth keeping: it uses database 15 and flushes it.
/// YPACAPY_TEST_REDIS=localhost:6379 cargo test --lib redis -- --ignored
#[tokio::test]
#[ignore]
async fn against_a_server() {
    let host = std::env::var("YPACAPY_TEST_REDIS").unwrap_or_else(|_| "localhost:6379".into());
    let (h, p) = host.split_once(':').unwrap_or((&host, "6379"));
    let conn: Conn =
        toml::from_str(&format!("id = \"\"\nname = \"test\"\nengine = \"redis\"\nhost = \"{h}\"\nport = {p}\ndatabase = \"15\"\nconnectTimeout = 5\n"))
            .unwrap();
    let open = connect(&conn, None).await.expect("a Redis at YPACAPY_TEST_REDIS");
    assert!(open.server.starts_with("Redis ") || open.server.starts_with("Valkey "));
    let mut con = open.browse();
    let _: () = ::redis::cmd("FLUSHDB").query_async(&mut con).await.unwrap();
    let _: () = ::redis::pipe()
        .cmd("HSET")
        .arg("user:1")
        .arg("email")
        .arg("a@b")
        .arg("city")
        .arg("Osaka")
        .ignore()
        .cmd("SET")
        .arg("s:1")
        .arg("{\"a\":1}")
        .arg("EX")
        .arg(600)
        .ignore()
        .cmd("RPUSH")
        .arg("q")
        .arg("x")
        .arg("y")
        .ignore()
        .query_async(&mut con)
        .await
        .unwrap();
    let req = |key: &str| KeyRequest {
        run_id: String::new(),
        conn_id: String::new(),
        key: key.into(),
        cursor: None,
        offset: None,
        after: None,
        pattern: None,
        ascending: false,
    };
    let h = read_key(&mut con, &req("user:1"), 20).await.unwrap();
    assert_eq!((h.kind.as_str(), h.len, h.rows.len(), h.ttl_ms), ("hash", Some(2), 2, -1));
    let s = read_key(&mut con, &req("s:1"), 20).await.unwrap();
    assert!(s.ttl_ms > 0 && s.value.as_deref() == Some("{\"a\":1}"));
    let l = read_key(&mut con, &req("q"), 1).await.unwrap();
    assert_eq!((l.rows.len(), l.next.as_deref()), (1, Some("1")));
    let gone = read_key(&mut con, &req("nope"), 20).await.unwrap();
    assert_eq!(gone.kind, "none");
    let _: () = ::redis::cmd("FLUSHDB").query_async(&mut con).await.unwrap();
}

/// Redis before 6.2 has no ZRANGE … REV and no exclusive `(id` in XREVRANGE: a sorted set read descending and a
/// stream's second page work there. Database 15, flushed.
/// docker run -d --name capy-redis6 -p 6380:6379 redis:6.0-alpine; YPACAPY_TEST_REDIS6=host:port (default localhost:6380)
/// cargo test --lib redis_six -- --ignored
#[tokio::test]
#[ignore]
async fn redis_six_reads_zsets_and_stream_pages() {
    let host = std::env::var("YPACAPY_TEST_REDIS6").unwrap_or_else(|_| "localhost:6380".into());
    let (h, p) = host.split_once(':').unwrap_or((&host, "6380"));
    let conn: Conn =
        toml::from_str(&format!("id = \"\"\nname = \"test\"\nengine = \"redis\"\nhost = \"{h}\"\nport = {p}\ndatabase = \"15\"\nconnectTimeout = 5\n"))
            .unwrap();
    let open = connect(&conn, None).await.expect("a Redis at YPACAPY_TEST_REDIS6");
    let mut con = open.browse();
    let _: () = ::redis::cmd("FLUSHDB").query_async(&mut con).await.unwrap();
    let _: () = ::redis::cmd("ZADD").arg("z").arg(1).arg("a").arg(2).arg("b").arg(3).arg("c").query_async(&mut con).await.unwrap();
    for i in 1..=5 {
        let _: String = ::redis::cmd("XADD").arg("s").arg(format!("{i}-0")).arg("n").arg(i).query_async(&mut con).await.unwrap();
    }
    let req = |key: &str, ascending: bool, after: Option<String>| KeyRequest {
        run_id: String::new(),
        conn_id: String::new(),
        key: key.into(),
        cursor: None,
        offset: None,
        after,
        pattern: None,
        ascending,
    };
    let members = |p: &KeyPage| p.rows.iter().map(|r| r[1].clone().unwrap_or_default()).collect::<Vec<_>>();
    let down = read_key(&mut con, &req("z", false, None), 20).await.expect("a zset read descending on Redis 6.0");
    assert_eq!(members(&down), ["c", "b", "a"]);
    let up = read_key(&mut con, &req("z", true, None), 20).await.unwrap();
    assert_eq!(members(&up), ["a", "b", "c"]);

    // newest first, two a page: 5 4 | 3 2 | 1
    let ids = |p: &KeyPage| p.rows.iter().map(|r| r[0].clone().unwrap_or_default()).collect::<Vec<_>>();
    let one = read_key(&mut con, &req("s", false, None), 2).await.unwrap();
    assert_eq!(ids(&one), ["5-0", "4-0"]);
    let two = read_key(&mut con, &req("s", false, one.next.clone()), 2).await.expect("a stream's second page on Redis 6.0");
    assert_eq!(ids(&two), ["3-0", "2-0"]);
    let three = read_key(&mut con, &req("s", false, two.next.clone()), 2).await.unwrap();
    assert_eq!(ids(&three), ["1-0"]);
    assert_eq!(three.next, None);
    let _: () = ::redis::cmd("FLUSHDB").query_async(&mut con).await.unwrap();
}

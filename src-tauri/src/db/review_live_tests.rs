//! Live runs for the run path on the sqlx engines: a transaction a run leaves open, the row cap with a write after it,
//! a full pool, Stop while waiting for a slot, and CockroachDB's OVERRIDING SYSTEM VALUE. Ignored without servers:
//!   docker run -d --name capy-pg -e POSTGRES_USER=$USER -e POSTGRES_HOST_AUTH_METHOD=trust -p 5433:5432 postgres:16-alpine
//!   docker run -d --name capy-my -e MYSQL_ROOT_PASSWORD=capy -p 3306:3306 mysql:8.4
//!   docker run -d --name capy-maria -e MARIADB_ROOT_PASSWORD=capy -p 3307:3306 mariadb:11.8
//!   docker run -d --name capy-crdb -p 26257:26257 cockroachdb/cockroach:latest start-single-node --insecure
//! (YPACAPY_TEST_PG / _MYSQL / _MARIA / _CRDB = host:port to point elsewhere), then `cargo test review_live -- --ignored`.
//! Each test works in its own tables in the database ypacapy_test and drops them first.

use super::sql_run::{Failed, Gathered};
use super::tests::conn;
use super::*;
use crate::conns::SslMode;

/// An Open on `engine` in the database ypacapy_test (created first), with a pool of `max` connections
async fn open_on(engine: Engine, max: u32) -> Open {
    let (var, default, user, pw) = match engine {
        Engine::Postgres => ("YPACAPY_TEST_PG", "localhost:5433", std::env::var("USER").unwrap_or_default(), None),
        Engine::Mysql => ("YPACAPY_TEST_MYSQL", "localhost:3306", "root".into(), Some("capy")),
        Engine::Mariadb => ("YPACAPY_TEST_MARIA", "localhost:3307", "root".into(), Some("capy")),
        Engine::Cockroach => ("YPACAPY_TEST_CRDB", "localhost:26257", "root".into(), None),
        e => panic!("no live server for {e:?}"),
    };
    let at = std::env::var(var).unwrap_or_else(|_| default.into());
    let (h, p) = at.split_once(':').unwrap_or((&at, "0"));
    let mut c = conn(engine);
    c.host = Some(h.into());
    c.port = p.parse().ok();
    c.user = Some(user);
    c.ssl_mode = Some(SslMode::Disable);
    c.connect_timeout = Some(3);
    c.database = Some(
        if engine == Engine::Postgres {
            "postgres"
        } else if engine == Engine::Cockroach {
            "defaultdb"
        } else {
            ""
        }
        .into(),
    );
    let pw = || pw.map(str::to_string);
    let setup = connect(&c, "", pw(), false, 1).await.expect("connect");
    let made = if engine == Engine::Postgres {
        // Postgres has no create database if not exists
        let have = fetch_raw(&setup, "select 1 from pg_database where datname = 'ypacapy_test'").await.unwrap();
        if have.is_empty() {
            fetch_raw(&setup, "create database ypacapy_test").await.map(|_| ())
        } else {
            Ok(())
        }
    } else {
        fetch_raw(&setup, "create database if not exists ypacapy_test").await.map(|_| ())
    };
    made.unwrap();
    c.database = Some("ypacapy_test".into());
    let pool = connect(&c, "", pw(), false, max).await.expect("connect");
    Open::new(&c, pool).await.unwrap()
}

/// A SQLite Open on a fresh file
async fn open_lite(dir: &std::path::Path, max: u32) -> Open {
    let mut c = conn(Engine::Sqlite);
    let f = dir.join("t.db");
    std::fs::File::create(&f).unwrap();
    c.file = Some(f.to_string_lossy().into_owned());
    let pool = connect(&c, "", None, false, max).await.expect("connect");
    Open::new(&c, pool).await.unwrap()
}

struct Ran {
    stop: Option<Stop>,
    g: Gathered<Option<super::supabase::TxSent>>,
}

async fn run(o: &Open, sql: &str, cap: usize, token: CancellationToken, timeout_s: u64) -> Result<Ran, sqlx::Error> {
    let mut g = Gathered::new(vec![]);
    let c = crate::guard::classify(sql, o.dialect.engine);
    let stop = execute_into(o, None, sql, cap, one_read(&c), token, timeout_s, &mut g).await?;
    Ok(Ran { stop, g })
}

async fn ok(o: &Open, sql: &str) -> Ran {
    let r = run(o, sql, 100, CancellationToken::new(), 30).await.unwrap_or_else(|e| panic!("{sql}: {e}"));
    assert!(r.stop.is_none(), "{sql}: stopped");
    r
}

fn left_open(r: &Ran) -> bool {
    r.g.notes.iter().any(|n| n.text == LEFT_OPEN)
}

async fn count(o: &Open, table: &str) -> i64 {
    let rows = fetch_raw(&o.pool, &format!("select count(*) from {table}")).await.unwrap();
    rows[0][0].as_deref().unwrap().parse().unwrap()
}

/// begin with no commit: the run says so and the row is gone; begin … commit and a plain select say nothing
async fn left_open_on(o: &Open, begin: &str) {
    ok(o, "drop table if exists rv_open").await;
    ok(o, "create table rv_open (a int)").await;

    let r = ok(o, &format!("{begin}; insert into rv_open values (1)")).await;
    assert!(left_open(&r), "{:?}: no note for an open transaction", o.dialect.engine);
    assert_eq!(count(o, "rv_open").await, 0, "{:?}: the open transaction wasn't rolled back", o.dialect.engine);

    let r = ok(o, &format!("{begin}; insert into rv_open values (2); commit")).await;
    assert!(!left_open(&r), "{:?}: a committed run got the note", o.dialect.engine);
    assert_eq!(count(o, "rv_open").await, 1);

    let r = ok(o, "select 1").await;
    assert!(!left_open(&r), "{:?}: a select got the note", o.dialect.engine);
    let r = ok(o, "insert into rv_open values (3)").await;
    assert!(!left_open(&r), "{:?}: an autocommit write got the note", o.dialect.engine);
    assert_eq!(count(o, "rv_open").await, 2);
    ok(o, "drop table rv_open").await;
}

#[tokio::test]
#[ignore]
async fn review_live_left_open_postgres() {
    left_open_on(&open_on(Engine::Postgres, 2).await, "begin").await;
}

/// The schema a run was sent with goes with it: the one connection's next use has the server's own search_path
#[tokio::test]
#[ignore]
async fn review_live_search_path_is_put_back_postgres() {
    let o = open_on(Engine::Postgres, 1).await;
    let path = async || catalog(&o.pool, "show search_path", &[]).await.unwrap()[0][0].clone();
    let own = path().await;
    let mut g = Gathered::new(vec![]);
    let ran = execute_into(&o, Some("pg_catalog"), "show search_path", 10, true, CancellationToken::new(), 10, &mut g).await.unwrap();
    assert!(ran.is_none());
    assert!(!g.notes.iter().any(|n| n.text == LEFT_OPEN));
    assert_eq!(g.col.sets[0].rows[0][0].as_deref(), Some("pg_catalog"), "the run has its tab's schema");
    assert_eq!(path().await, own);
}

#[tokio::test]
#[ignore]
async fn review_live_left_open_cockroach() {
    left_open_on(&open_on(Engine::Cockroach, 2).await, "begin").await;
}

#[tokio::test]
#[ignore]
async fn review_live_left_open_mysql() {
    left_open_on(&open_on(Engine::Mysql, 2).await, "start transaction").await;
}

#[tokio::test]
#[ignore]
async fn review_live_left_open_mariadb() {
    left_open_on(&open_on(Engine::Mariadb, 2).await, "start transaction").await;
}

#[tokio::test]
#[ignore]
async fn review_live_left_open_sqlite() {
    let dir = std::env::temp_dir().join(format!("ypacapy-rv-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    left_open_on(&open_lite(&dir, 2).await, "begin").await;
    let _ = std::fs::remove_dir_all(&dir);
}

#[tokio::test]
#[ignore]
async fn review_live_cap_then_write_postgres() {
    cap_then_write_with_cap(&open_on(Engine::Postgres, 2).await).await;
}

#[tokio::test]
#[ignore]
async fn review_live_cap_then_write_mysql() {
    cap_then_write_with_cap(&open_on(Engine::Mysql, 2).await).await;
}

/// Past a cap of 10: a write after the capped set still runs, one read alone still stops at the cap, and (Postgres)
/// a delete … returning past the cap still commits
async fn cap_then_write_with_cap(o: &Open) {
    ok(o, "drop table if exists rv_cap").await;
    ok(o, "drop table if exists rv_seen").await;
    ok(o, "create table rv_cap (id int primary key)").await;
    ok(o, "create table rv_seen (a int)").await;
    let values: Vec<String> = (1..=50).map(|i| format!("({i})")).collect();
    ok(o, &format!("insert into rv_cap values {}", values.join(", "))).await;

    let r = run(o, "select id from rv_cap order by id; insert into rv_seen values (9)", 10, CancellationToken::new(), 30).await.unwrap();
    assert!(r.stop.is_none());
    let set = &r.g.col.sets[0];
    assert!(set.truncated && set.rows.len() == 10, "{:?}: rows {}", o.dialect.engine, set.rows.len());
    assert_eq!(count(o, "rv_seen").await, 1, "{:?}: the insert after the capped select didn't run", o.dialect.engine);

    let r = run(o, "select id from rv_cap", 10, CancellationToken::new(), 30).await.unwrap();
    assert!(r.g.col.sets[0].truncated && r.g.col.sets[0].rows.len() == 10);

    if o.pool.pg() {
        let r = run(o, "delete from rv_cap returning id", 10, CancellationToken::new(), 30).await.unwrap();
        assert!(r.stop.is_none());
        assert!(r.g.col.sets[0].truncated && r.g.col.sets[0].rows.len() == 10);
        assert_eq!(count(o, "rv_cap").await, 0, "delete … returning past the cap didn't commit");
    }
    ok(o, "drop table rv_cap").await;
    ok(o, "drop table rv_seen").await;
}

/// A pool of one, held by a long run: a second run waits connect_wait (3 s here) and comes back busy, not lost;
/// Stop while it waits ends it at once
#[tokio::test]
#[ignore]
async fn review_live_full_pool_is_busy_and_stop_ends_the_wait() {
    let o = open_on(Engine::Postgres, 1).await;
    let long = async { run(&o, "select pg_sleep(6)", 10, CancellationToken::new(), 30).await };
    let second = async {
        tokio::time::sleep(Duration::from_millis(300)).await;
        let t = Instant::now();
        let e = run(&o, "select 1", 10, CancellationToken::new(), 30).await.err().expect("the second run should time out waiting");
        assert!(matches!(e, sqlx::Error::PoolTimedOut), "{e}");
        assert!(matches!(failed(&o.pool, e), Failed::Busy(_)), "a full pool read as lost");
        assert!(t.elapsed() < Duration::from_secs(5));

        // Stop while waiting for the slot
        let token = CancellationToken::new();
        let stopper = {
            let token = token.clone();
            async move {
                tokio::time::sleep(Duration::from_millis(300)).await;
                token.cancel();
            }
        };
        let t = Instant::now();
        let (r, _) = tokio::join!(run(&o, "select 1", 10, token, 30), stopper);
        assert!(r.expect("Stop is no error").stop.is_some(), "Stop didn't end the wait");
        assert!(t.elapsed() < Duration::from_millis(1500), "Stop took {:?}", t.elapsed());
    };
    let (l, _) = tokio::join!(long, second);
    assert!(l.unwrap().stop.is_none());
}

/// CockroachDB refuses an id for a GENERATED ALWAYS identity column, and takes it with OVERRIDING SYSTEM VALUE (which
/// CSV import sends there, as on Postgres)
#[tokio::test]
#[ignore]
async fn review_live_cockroach_overriding_system_value() {
    let o = open_on(Engine::Cockroach, 1).await;
    ok(&o, "drop table if exists rv_ident").await;
    ok(&o, "create table rv_ident (id int generated always as identity primary key, v int)").await;
    let plain = run(&o, "insert into rv_ident (id, v) values (5, 1)", 10, CancellationToken::new(), 30).await;
    let over = run(&o, "insert into rv_ident (id, v) overriding system value values (6, 1)", 10, CancellationToken::new(), 30).await;
    assert!(plain.is_err(), "CockroachDB took an id without OVERRIDING SYSTEM VALUE");
    assert!(over.is_ok(), "{:?}", over.err());
    ok(&o, "drop table rv_ident").await;
}

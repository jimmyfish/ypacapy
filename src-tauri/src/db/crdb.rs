//! CockroachDB on sqlx's PostgreSQL driver: what differs from PostgreSQL. The tree reads SHOW TABLES (pg_class has no
//! row estimates), Cancel sends CANCEL QUERIES (there's no pg_cancel_backend), and a 40001 offers Run again.

use super::{Recover, RunError};

/// The tree's tables, views and materialized views with their row estimates. pg_class has none in CockroachDB
/// (reltuples is null); SHOW TABLES has its table statistics' count, 0 until they are collected, so 0 reads as no
/// estimate. Sequences stay out of the tree, as in PostgreSQL.
pub(super) const TABLES: &str = "select table_name::text, type::text, nullif(estimated_row_count, 0)::text from [show tables] \
     where schema_name = $1 and type in ('table', 'view', 'materialized view') order by table_name";

/// The run's session, for cancel
pub(super) const SESSION_ID: &str = "show session_id";

/// The transaction retry error's SQLSTATE
pub(super) const RETRY: &str = "40001";

/// "CockroachDB CCL v26.4.2 (aarch64-unknown-linux-gnu, built …)": the name and the version, without the licence
pub(super) fn version(raw: &str) -> String {
    match raw.split_whitespace().find(|w| w.starts_with('v')) {
        Some(num) => format!("CockroachDB {num}"),
        None => "CockroachDB".into(),
    }
}

/// Stops the queries of the session `id` (hex, from SESSION_ID); a user may cancel their own without any privilege.
/// None when the id isn't hex, so nothing else is ever written into the SQL.
pub(super) fn cancel(id: &str) -> Option<String> {
    (!id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_hexdigit()))
        .then(|| format!("cancel queries if exists (select query_id from [show cluster queries] where session_id = '{id}')"))
}

/// The transaction retry error (RETRY): another transaction wrote the same rows first, and CockroachDB rolled this
/// one back. The server's own words stay; the title and hint say what happened, and the app offers Run again.
pub(super) fn retry(e: &mut RunError) {
    e.title = "Another transaction got to these rows first".into();
    e.hint = Some(
        "CockroachDB rolled this one back, so nothing from it was kept. Running it again usually goes through. ypacapy never re-runs a write on its own."
            .into(),
    );
    if let Some(says) = &mut e.says {
        says.push_str("\nSQLSTATE: 40001");
    }
    e.recover = Some(Recover::RunAgain);
}

#[cfg(test)]
mod tests {
    use std::time::{Duration, Instant};

    use tokio_util::sync::CancellationToken;

    use super::super::tests::{conn, done};
    use super::super::*;
    use crate::conns::{Engine, SslMode};

    #[test]
    fn version_drops_the_licence() {
        assert_eq!(super::version("CockroachDB CCL v26.4.2 (aarch64-unknown-linux-gnu, built 2026/11/20)"), "CockroachDB v26.4.2");
        assert_eq!(super::version("odd"), "CockroachDB");
    }

    #[test]
    fn retry_keeps_the_server_words() {
        let mut e =
            RunError { title: "Restart transaction".into(), says: Some("ERROR:  restart transaction".into()), hint: Some("x".into()), ..Default::default() };
        super::retry(&mut e);
        assert_eq!(e.says.as_deref(), Some("ERROR:  restart transaction\nSQLSTATE: 40001"));
        assert_eq!(e.recover, Some(Recover::RunAgain));
        assert!(e.hint.unwrap().starts_with("CockroachDB rolled"));
    }

    /// A connection to the local CockroachDB of `docker run cockroachdb/cockroach start-single-node --insecure`
    /// (YPACAPY_TEST_CRDB=host:port, default localhost:26257), as root, in the database ypacapy_test
    async fn crdb(read_only: bool) -> Open {
        let mut c = conn(Engine::Cockroach);
        let at = std::env::var("YPACAPY_TEST_CRDB").unwrap_or_else(|_| "localhost:26257".into());
        let (h, p) = at.split_once(':').unwrap_or((&at, "26257"));
        c.host = Some(h.into());
        c.port = p.parse().ok();
        c.user = Some("root".into());
        c.ssl_mode = Some(SslMode::Disable);
        c.database = Some("defaultdb".into());
        let setup = connect(&c, "", None, false, 1).await.expect("connect");
        fetch_raw(&setup, "create database if not exists ypacapy_test").await.unwrap();
        c.database = Some("ypacapy_test".into());
        let pool = connect(&c, "", None, read_only, 3).await.expect("connect");
        Open::new(&c, pool).await.unwrap()
    }

    #[test]
    fn cancel_takes_only_a_session_id() {
        let id = "18ee642c5b444df80000000000000001";
        assert_eq!(
            cancel_sql(Engine::Cockroach, id).as_deref(),
            Some("cancel queries if exists (select query_id from [show cluster queries] where session_id = '18ee642c5b444df80000000000000001')")
        );
        assert_eq!(cancel_sql(Engine::Cockroach, "x'; drop table t; --"), None);
        assert_eq!(cancel_sql(Engine::Cockroach, ""), None);
        assert_eq!(cancel_sql(Engine::Postgres, "42").as_deref(), Some("select pg_cancel_backend(42)"));
        assert_eq!(cancel_sql(Engine::Postgres, "abc"), None);
    }

    /// Needs a local CockroachDB (see crdb()): `cargo test cockroach -- --ignored`
    #[tokio::test]
    #[ignore]
    async fn cockroach_runs() {
        // the test connection opens read only, through the options startup parameter
        let ro = crdb(true).await;
        assert!(ro.server.starts_with("CockroachDB v"), "{}", ro.server);
        let e = done(execute(&ro, None, "show default_transaction_read_only", 10, CancellationToken::new(), 10).await.unwrap());
        assert_eq!(e.sets[0].rows[0][0].as_deref(), Some("on"));

        let o = crdb(false).await;
        let ddl = "drop table if exists capy_items, capy_orders, capy_loose; \
                   create table capy_orders (id int8 primary key default unique_rowid(), note string not null default 'x'); \
                   create table capy_items (order_id int8 references capy_orders(id) on delete cascade, sku string, primary key (order_id, sku)); \
                   create table capy_loose (a int8); \
                   insert into capy_orders (note) values ('a'), ('b')";
        done(execute(&o, None, ddl, 10, CancellationToken::new(), 60).await.unwrap());

        // unique_rowid() ids pass 2^53: they come back as text, every digit
        let c = done(execute(&o, None, "select id, id::string as s from capy_orders order by 1", 10, CancellationToken::new(), 10).await.unwrap());
        for r in &c.sets[0].rows {
            assert_eq!(r[0], r[1]);
            assert!(r[0].as_ref().unwrap().len() >= 18);
        }

        // the tree: tables and their kind from SHOW TABLES, no estimate before statistics
        let objs = schema_objects(&o, "public").await.unwrap();
        let names: Vec<&str> = objs.tables.iter().map(|t| t.name.as_str()).collect();
        assert!(names.contains(&"capy_orders") && names.contains(&"capy_loose"), "{names:?}");
        assert!(objs.tables.iter().all(|t| t.kind == "table"));

        // a table without a primary key shows its hidden rowid, as the catalog has it
        let info = table_catalog(&o, "public", "capy_loose").await.unwrap();
        assert_eq!(info.columns.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["a", "rowid"]);
        let info = table_catalog(&o, "public", "capy_items").await.unwrap();
        assert_eq!(info.foreign_keys.len(), 1);
        assert_eq!(info.indexes.iter().filter(|i| i.primary).count(), 1);

        // the diagram: relispartition is null in CockroachDB
        let d = erd::diagram(&o, "public", None, false).await.unwrap();
        assert_eq!(serde_json::to_value(&d).unwrap()["keys"].as_array().map(Vec::len), Some(1));
        assert!(erd::links(&o, "public").await.unwrap().contains(&["capy_items".to_string(), "capy_orders".to_string()]));

        // an enum sqlx doesn't know is named from pg_type
        done(
            execute(
                &o,
                None,
                "drop table if exists capy_moods; drop type if exists capy_mood; create type capy_mood as enum ('sleepy', 'hungry')",
                10,
                CancellationToken::new(),
                60,
            )
            .await
            .unwrap(),
        );
        let c = done(execute(&o, None, "select 'hungry'::capy_mood as m", 10, CancellationToken::new(), 10).await.unwrap());
        assert_eq!(c.sets[0].columns[0].ty, "capy_mood");

        // Cancel: CANCEL QUERIES for the run's session, from another connection
        let token = CancellationToken::new();
        let t2 = token.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(800)).await;
            t2.cancel();
        });
        let t = Instant::now();
        assert!(matches!(execute(&o, None, "select pg_sleep(30)", 10, token, 60).await.unwrap(), Exec::Cancelled { timeout: false }));
        assert!(t.elapsed() < Duration::from_secs(5));
        tokio::time::sleep(Duration::from_millis(300)).await;
        let left = raw_rows(&o.pool, "select count(*)::string from [show cluster queries] where query like 'SELECT pg_sleep%'").await.unwrap();
        assert_eq!(first(&left), "0");

        // 40001: a transaction CockroachDB can't retry on its own (rows already went back) asks to be run again
        let Pool::Pg(p) = &o.pool else { panic!() };
        let mut pc = p.acquire().await.unwrap();
        sqlx::raw_sql("set allow_unsafe_internals = true").execute(&mut *pc).await.unwrap();
        sqlx::raw_sql("begin").execute(&mut *pc).await.unwrap();
        sqlx::raw_sql("select 1").fetch_all(&mut *pc).await.unwrap();
        let e = sqlx::raw_sql("select crdb_internal.force_retry('10s')").fetch_all(&mut *pc).await.unwrap_err();
        pc.close_on_drop();
        let RunOutcome::Error(RunError { title, says, recover, .. }) = run_error(&e, "", o.dialect, &conn(Engine::Cockroach), 1) else { panic!() };
        assert_eq!(recover, Some(Recover::RunAgain), "{title}");
        assert!(says.unwrap().ends_with("SQLSTATE: 40001"));

        // a failed run doesn't hand its broken transaction to the next one
        let bad = "begin; insert into capy_orders (id) values (1); insert into capy_orders (id) values (1)";
        assert!(execute(&o, None, bad, 10, CancellationToken::new(), 10).await.is_err());
        for _ in 0..4 {
            done(execute(&o, None, "select 1", 10, CancellationToken::new(), 10).await.unwrap());
        }
        done(execute(&o, None, "drop table capy_items, capy_orders, capy_loose", 10, CancellationToken::new(), 60).await.unwrap());
    }
}

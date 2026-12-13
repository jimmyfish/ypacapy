//! explain.rs's tests: each engine's EXPLAIN text and the form its rows read in (plain and ANALYZE), what has no plan,
//! the BEGIN/ROLLBACK wrap of a write's ANALYZE, which MySQL table engines can roll back, and how the guard reads what
//! Explain sends (T30).

use super::*;
use crate::conns::Engine;
use crate::guard::classify;

/// The seven engines Explain plans on, and their form
const ENGINES: &[(Engine, PlanForm)] = &[
    (Engine::Postgres, PlanForm::PgJson),
    (Engine::Supabase, PlanForm::PgJson),
    (Engine::Cockroach, PlanForm::CrdbText),
    (Engine::Mysql, PlanForm::MysqlTree),
    (Engine::Mariadb, PlanForm::MariaJson),
    (Engine::Sqlite, PlanForm::SqliteEqp),
    (Engine::Duckdb, PlanForm::DuckJson),
];

/// The ones with Run with ANALYZE: all but SQLite
const ANALYZE: &[Engine] = &[Engine::Postgres, Engine::Supabase, Engine::Cockroach, Engine::Mysql, Engine::Mariadb, Engine::Duckdb];

fn ok(engine: Engine, stmt: &str, analyze: bool) -> (String, PlanForm) {
    explain_sql(engine, stmt, analyze).unwrap_or_else(|e| panic!("{engine:?} {stmt:?} analyze {analyze}: {e}"))
}

fn err(engine: Engine, stmt: &str, analyze: bool) -> String {
    match explain_sql(engine, stmt, analyze) {
        Ok((sql, _)) => panic!("{engine:?} {stmt:?} analyze {analyze} should have no plan, got {sql:?}"),
        Err(e) => e,
    }
}

// ---- explain_sql: each engine's text and form ----

#[test]
fn postgres_and_supabase_plan_as_json() {
    for e in [Engine::Postgres, Engine::Supabase] {
        assert_eq!(ok(e, "select * from orders", false), ("EXPLAIN (FORMAT JSON) select * from orders".into(), PlanForm::PgJson));
        assert_eq!(
            ok(e, "select * from orders", true),
            ("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) select * from orders".into(), PlanForm::PgJson)
        );
    }
}

#[test]
fn cockroach_plans_as_text() {
    let e = Engine::Cockroach;
    assert_eq!(ok(e, "select * from orders", false), ("EXPLAIN select * from orders".into(), PlanForm::CrdbText));
    assert_eq!(ok(e, "select * from orders", true), ("EXPLAIN ANALYZE select * from orders".into(), PlanForm::CrdbText));
}

#[test]
fn mysql_plans_as_a_tree() {
    let e = Engine::Mysql;
    assert_eq!(ok(e, "select * from orders", false), ("EXPLAIN FORMAT=TREE select * from orders".into(), PlanForm::MysqlTree));
    assert_eq!(ok(e, "select * from orders", true), ("EXPLAIN ANALYZE select * from orders".into(), PlanForm::MysqlTree));
}

#[test]
fn mariadb_plans_as_json() {
    let e = Engine::Mariadb;
    assert_eq!(ok(e, "select * from orders", false), ("EXPLAIN FORMAT=JSON select * from orders".into(), PlanForm::MariaJson));
    assert_eq!(ok(e, "select * from orders", true), ("ANALYZE FORMAT=JSON select * from orders".into(), PlanForm::MariaJson));
}

#[test]
fn sqlite_plans_as_query_plan_rows_and_has_no_analyze() {
    let e = Engine::Sqlite;
    assert_eq!(ok(e, "select * from orders", false), ("EXPLAIN QUERY PLAN select * from orders".into(), PlanForm::SqliteEqp));
    let why = err(e, "select * from orders", true);
    assert!(why.contains("SQLite") && why.contains("ANALYZE"), "{why}");
}

#[test]
fn duckdb_plans_as_json() {
    let e = Engine::Duckdb;
    assert_eq!(ok(e, "select * from orders", false), ("EXPLAIN (FORMAT JSON) select * from orders".into(), PlanForm::DuckJson));
    assert_eq!(ok(e, "select * from orders", true), ("EXPLAIN (ANALYZE, FORMAT JSON) select * from orders".into(), PlanForm::DuckJson));
}

#[test]
fn every_engine_ends_its_explain_with_the_statement_and_names_its_form() {
    for &(e, form) in ENGINES {
        let (sql, f) = ok(e, "select id from orders where id = 1", false);
        assert_eq!(f, form, "{e:?}");
        assert!(sql.ends_with(" select id from orders where id = 1"), "{e:?}: {sql}");
    }
    for &e in ANALYZE {
        let (sql, f) = ok(e, "select id from orders where id = 1", true);
        assert_eq!(f, ENGINES.iter().find(|(x, _)| *x == e).unwrap().1, "{e:?}");
        assert!(sql.contains("ANALYZE"), "{e:?}: {sql}");
        assert!(sql.ends_with(" select id from orders where id = 1"), "{e:?}: {sql}");
    }
}

// ---- explain_sql: the statement's trailing semicolons and whitespace ----

#[test]
fn trailing_semicolons_and_whitespace_are_dropped() {
    for stmt in ["select 1;", "select 1 ;\n", "select 1;;", "select 1;  \n\t", "select 1\n\n", "select 1 ; ; "] {
        assert_eq!(ok(Engine::Postgres, stmt, false).0, "EXPLAIN (FORMAT JSON) select 1", "{stmt:?}");
        assert_eq!(ok(Engine::Mysql, stmt, true).0, "EXPLAIN ANALYZE select 1", "{stmt:?}");
        assert_eq!(ok(Engine::Sqlite, stmt, false).0, "EXPLAIN QUERY PLAN select 1", "{stmt:?}");
    }
}

#[test]
fn a_semicolon_inside_the_statement_stays() {
    let (sql, _) = ok(Engine::Postgres, "select ';' as s;", false);
    assert_eq!(sql, "EXPLAIN (FORMAT JSON) select ';' as s");
}

// ---- explain_sql: nothing to plan ----

#[test]
fn engines_outside_the_seven_have_no_plan() {
    for e in [
        Engine::Mssql,
        Engine::Oracle,
        Engine::Clickhouse,
        Engine::Cassandra,
        Engine::Mongo,
        Engine::Redis,
        Engine::Elasticsearch,
        Engine::Opensearch,
        Engine::Qdrant,
        Engine::Dynamodb,
    ] {
        for analyze in [false, true] {
            assert!(explain_sql(e, "select 1", analyze).is_err(), "{e:?} analyze {analyze}");
        }
    }
}

#[test]
fn a_statement_already_an_explain_has_no_plan() {
    for &(e, _) in ENGINES {
        for stmt in ["explain select 1", "EXPLAIN select 1", "Explain analyze select 1", "  explain select 1"] {
            err(e, stmt, false);
        }
    }
    for stmt in ["explain (format json) select 1", "EXPLAIN (ANALYZE) delete from t"] {
        err(Engine::Postgres, stmt, true);
    }
    err(Engine::Sqlite, "explain query plan select 1", false);
    err(Engine::Mysql, "explain format=tree select 1", false);
}

#[test]
fn mariadb_analyze_is_already_an_explain() {
    for analyze in [false, true] {
        err(Engine::Mariadb, "analyze format=json select * from t", analyze);
        err(Engine::Mariadb, "ANALYZE select * from t", analyze);
    }
}

#[test]
fn statements_that_arent_queries_or_dml_have_no_plan_and_say_which() {
    let cases: &[(Engine, &str, &str)] = &[
        (Engine::Postgres, "create index orders_customer on orders (customer_id)", "CREATE"),
        (Engine::Postgres, "drop table orders", "DROP"),
        (Engine::Postgres, "begin", "BEGIN"),
        (Engine::Postgres, "truncate orders", "TRUNCATE"),
        (Engine::Postgres, "alter table orders add column note text", "ALTER"),
        (Engine::Supabase, "create index i on t (a)", "CREATE"),
        (Engine::Cockroach, "create index i on t (a)", "CREATE"),
        (Engine::Mysql, "CREATE INDEX i ON t (a)", "CREATE"),
        (Engine::Mysql, "drop table t", "DROP"),
        (Engine::Mariadb, "begin", "BEGIN"),
        (Engine::Sqlite, "create index i on t (a)", "CREATE"),
        (Engine::Sqlite, "drop table t", "DROP"),
        (Engine::Duckdb, "create index i on t (a)", "CREATE"),
        (Engine::Duckdb, "begin", "BEGIN"),
    ];
    for &(e, stmt, word) in cases {
        for analyze in [false, true] {
            if analyze && e == Engine::Sqlite {
                continue;
            }
            let why = err(e, stmt, analyze);
            assert!(why.starts_with("There's no plan for"), "{e:?} {stmt:?}: {why}");
            // the first keyword, upper case, whatever case it was written in
            assert!(why.contains(word), "{e:?} {stmt:?}: {why}");
        }
    }
}

#[test]
fn queries_and_dml_are_planned() {
    let plannable = [
        "select * from orders where id = 1",
        "with recent as (select * from orders where id > 10) select * from recent",
        "insert into orders (id) values (1)",
        "update orders set note = 'x' where id = 1",
        "delete from orders where id = 1",
    ];
    for &(e, _) in ENGINES {
        for stmt in plannable {
            ok(e, stmt, false);
            if e != Engine::Sqlite {
                ok(e, stmt, true);
            }
        }
    }
    ok(Engine::Postgres, "values (1), (2)", false);
    ok(Engine::Postgres, "values (1), (2)", true);
    ok(Engine::Duckdb, "values (1), (2)", false);
    // the engines' own DML, as the guard names it
    ok(Engine::Cockroach, "upsert into customers (id, email) values (1, 'a@b.c')", false);
    ok(Engine::Mysql, "replace into t values (1)", false);
    ok(Engine::Mariadb, "replace into t values (1)", true);
    ok(Engine::Postgres, "merge into t using s on t.id = s.id when matched then update set a = s.a", false);
}

// ---- wrap_rollback ----

/// The wrapped text's statements, trimmed, the semicolons between them left out
fn parts(sql: &str) -> Vec<String> {
    sql.split(';').map(|s| s.trim().to_string()).filter(|s| !s.is_empty()).collect()
}

#[test]
fn wrap_is_begin_explain_rollback() {
    for e in [Engine::Postgres, Engine::Supabase, Engine::Cockroach, Engine::Duckdb] {
        let (explain, _) = ok(e, "delete from orders where id = 1", true);
        let wrapped = wrap_rollback(e, &explain);
        assert_eq!(parts(&wrapped), vec!["BEGIN".to_string(), explain.clone(), "ROLLBACK".to_string()], "{e:?}: {wrapped}");
    }
}

#[test]
fn wrap_is_start_transaction_on_mysql_and_mariadb() {
    for e in [Engine::Mysql, Engine::Mariadb] {
        let (explain, _) = ok(e, "delete from orders where id = 1", true);
        let wrapped = wrap_rollback(e, &explain);
        assert_eq!(parts(&wrapped), vec!["START TRANSACTION".to_string(), explain.clone(), "ROLLBACK".to_string()], "{e:?}: {wrapped}");
    }
}

// ---- transactional ----

#[test]
fn table_engines_that_roll_back_any_case() {
    for t in ["InnoDB", "innodb", "INNODB", "NDB", "ndb", "NDBCLUSTER", "ndbcluster", "TokuDB", "tokudb", "RocksDB", "ROCKSDB"] {
        assert!(transactional(t), "{t}");
    }
}

#[test]
fn table_engines_that_dont_roll_back() {
    for t in ["MyISAM", "myisam", "Aria", "MEMORY", "memory", "CSV", "ARCHIVE", "BLACKHOLE", "MRG_MyISAM", "FEDERATED", ""] {
        assert!(!transactional(t), "{t}");
    }
}

// ---- what the guard makes of what Explain sends ----

#[test]
fn a_plain_explain_of_a_write_isnt_asked_about() {
    for &(e, _) in ENGINES {
        for stmt in ["delete from orders where id = 1", "update orders set note = 'x' where id = 1", "insert into orders (id) values (1)"] {
            let (sql, _) = ok(e, stmt, false);
            let c = classify(&sql, e);
            assert!(c.kinds.is_empty(), "{e:?} {sql:?} asks about {:?}", c.names());
            // an unreadable statement asks too: plain EXPLAIN has to be read as the plan it is
            assert!(!c.unreadable, "{e:?} {sql:?} isn't readable");
        }
    }
}

#[test]
fn analyze_of_a_delete_wrapped_in_a_rollback_is_asked_about_as_delete() {
    let e = Engine::Postgres;
    let (explain, _) = ok(e, "delete from t where id = 1", true);
    let sent = wrap_rollback(e, &explain);
    let c = classify(&sent, e);
    assert_eq!(c.names(), vec!["DELETE"], "{sent:?}");
    assert!(!c.unreadable, "{sent:?}");
}

#[test]
fn every_engines_analyze_of_a_delete_still_asks() {
    for &e in ANALYZE {
        let (explain, _) = ok(e, "delete from t where id = 1", true);
        // unwrapped, as sent on a MySQL/MariaDB table that can't roll back, and wrapped
        for sent in [explain.clone(), wrap_rollback(e, &explain)] {
            let c = classify(&sent, e);
            assert!(c.names().contains(&"DELETE"), "{e:?} {sent:?} asks about {:?}", c.names());
        }
    }
}

#[test]
fn analyze_of_a_select_isnt_asked_about() {
    for &e in ANALYZE {
        let (sql, _) = ok(e, "select * from orders where id = 1", true);
        let c = classify(&sql, e);
        assert!(c.kinds.is_empty(), "{e:?} {sql:?} asks about {:?}", c.names());
        assert!(!c.unreadable, "{e:?} {sql:?} isn't readable");
    }
}

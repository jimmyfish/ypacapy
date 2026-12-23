//! CALL and DO: a stored procedure call (CALL on the PostgreSQL family and MySQL's) and an anonymous code block (DO on
//! the PostgreSQL family) run code the guard can't see into, so they ask as EXEC, a stray kind on these engines: it
//! asks whatever their What to protect lists. DuckDB's CALL runs a table function and only reads.

use super::*;
use crate::conns::SecurityLevel;

/// A connection of `engine` at `level` whose What to protect is `protect` (None: never changed)
fn guarded(engine: &str, level: SecurityLevel, protect: Option<&[&str]>) -> Conn {
    let mut c = conn(engine, false, false);
    c.level = level;
    c.protect = protect.map(|l| l.iter().map(|s| s.to_string()).collect());
    c
}

/// What `c` asks about in `sql`, in What to protect's order
fn asks(sql: &str, c: &Conn) -> Vec<&'static str> {
    asked(classify(sql, c.engine).kinds, c).iter().map(|k| k.name()).collect()
}

const PG_FAMILY: [(&str, Engine); 3] = [("postgres", Engine::Postgres), ("supabase", Engine::Supabase), ("cockroach", Engine::Cockroach)];
const MY_FAMILY: [(&str, Engine); 2] = [("mysql", Engine::Mysql), ("mariadb", Engine::Mariadb)];

/// Every level that asks, with What to protect never changed and with a list that holds only UPDATE
fn levels(engine: &str) -> Vec<Conn> {
    let mut out = vec![];
    for level in [SecurityLevel::Low, SecurityLevel::Strict] {
        out.push(guarded(engine, level, None));
        out.push(guarded(engine, level, Some(&["UPDATE"])));
    }
    out
}

#[test]
fn call_asks_as_exec_on_the_postgres_and_mysql_families() {
    for (name, e) in PG_FAMILY.into_iter().chain(MY_FAMILY) {
        for sql in ["CALL purge_month()", "call purge_month()", "call shop.purge_month('2026-11')"] {
            assert!(kinds(sql, e).contains(&"EXEC"), "{sql} on {e:?}: {:?}", kinds(sql, e));
            for c in levels(name) {
                assert!(asks(sql, &c).contains(&"EXEC"), "{sql} on {e:?} at {:?} {:?}: {:?}", c.level, c.protect, asks(sql, &c));
            }
        }
    }
}

/// MySQL's and MariaDB's EXECUTE runs text the guard can't see; MariaDB also runs it in one go (EXECUTE IMMEDIATE) and
/// runs a block without a procedure (BEGIN NOT ATOMIC)
#[test]
fn prepared_text_and_blocks_ask_as_exec_on_mysql_and_mariadb() {
    for (name, e) in MY_FAMILY {
        let sql = "prepare s from 'delete from orders'; execute s";
        assert_eq!(kinds(sql, e), ["EXEC"], "{e:?}");
        for c in levels(name) {
            assert_eq!(asks(sql, &c), ["EXEC"], "{e:?} at {:?} {:?}", c.level, c.protect);
        }
        // PREPARE alone runs nothing, and BEGIN alone opens a transaction
        for sql in ["prepare s from 'select 1'", "begin"] {
            assert!(kinds(sql, e).is_empty(), "{sql} on {e:?}: {:?}", kinds(sql, e));
        }
    }
    let maria = Engine::Mariadb;
    assert_eq!(kinds("execute immediate 'delete from orders'", maria), ["EXEC"]);
    let block = classify("begin not atomic delete from orders; end", maria);
    assert!(block.names().contains(&"EXEC"), "{:?}", block.names());
    // the block's own ; cuts it: the END left over writes nothing and is readable
    assert_eq!(block.stmts.len(), 2);
    assert!(block.stmts[1].kinds.is_empty() && !block.unreadable, "{block:?}");
}

#[test]
fn do_blocks_ask_on_the_postgres_family() {
    let blocks = ["do $$ begin delete from orders; end $$", "DO LANGUAGE plpgsql $$ begin update orders set status = 'x'; end $$"];
    for (name, e) in PG_FAMILY {
        for sql in blocks {
            assert!(writes(sql, e), "{sql} on {e:?}: {:?}", kinds(sql, e));
            for c in levels(name) {
                assert!(!asks(sql, &c).is_empty(), "{sql} on {e:?} at {:?} {:?}", c.level, c.protect);
            }
        }
    }
}

#[test]
fn a_select_still_doesnt_ask() {
    for (name, e) in PG_FAMILY.into_iter().chain(MY_FAMILY) {
        assert!(kinds("select * from orders", e).is_empty());
        for c in levels(name) {
            assert!(asks("select * from orders", &c).is_empty(), "{e:?}");
        }
    }
}

#[test]
fn duckdb_call_of_a_table_function_reads() {
    let dk = Engine::Duckdb;
    for sql in ["CALL pragma_version()", "call pragma_version()", "call duckdb_tables()"] {
        assert!(!kinds(sql, dk).contains(&"EXEC"), "{sql}: {:?}", kinds(sql, dk));
        assert!(kinds(sql, dk).is_empty(), "{sql}: {:?}", kinds(sql, dk));
        for c in levels("duckdb") {
            assert!(asks(sql, &c).is_empty(), "{sql} at {:?}", c.level);
        }
    }
}

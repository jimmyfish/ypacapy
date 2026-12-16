//! DuckDB: its reads (FROM-first, SUMMARIZE …), what changes nothing, and FROM-first queries read as the shared scan
//! reads a query. Its kinds are in `cases`.

use super::*;

const DK: Engine = Engine::Duckdb;

#[test]
fn duckdb_statements() {
    // reads: FROM-first, SUMMARIZE, DESCRIBE, PIVOT, files queried in place
    for q in [
        "from t",
        "from t select id where id > 2",
        "summarize t",
        "describe t",
        "show tables",
        "pivot t on country using sum(n)",
        "select * from read_parquet('x/*.parquet')",
        "select * from 'events.csv'",
        "pragma table_info('t')",
        "call duckdb_tables()",
    ] {
        assert!(kinds(q, DK).is_empty(), "{q}: {:?}", kinds(q, DK));
        assert!(classify(q, DK).last_is_query, "{q}");
    }
    // what changes nothing the guard asks about
    for q in ["attach 'other.duckdb' as o", "detach o", "use o", "set threads = 2", "reset threads", "checkpoint"] {
        assert!(kinds(q, DK).is_empty(), "{q}: {:?}", kinds(q, DK));
        assert!(!classify(q, DK).last_is_query, "{q}");
    }
    assert!(classify("select * from t", DK).limitable);
    assert_eq!(split("install httpfs; load httpfs", DK), ["install httpfs", "load httpfs"]);
}

#[test]
fn duckdb_from_first_reads() {
    for q in ["FROM t SELECT *", "from t select * where id > 2", "FROM t"] {
        assert!(kinds(q, DK).is_empty(), "{q}: {:?}", kinds(q, DK));
        assert!(classify(q, DK).last_is_query, "{q}");
    }
    // unparsed (the scan's way): still a read
    let q = "from t select * where id > 2 some nonsense ((";
    assert!(kinds(q, DK).is_empty(), "{q}: {:?}", kinds(q, DK));
    assert!(classify(q, DK).last_is_query, "{q}");
}

/// FOR UPDATE locks rows, it changes none: not an UPDATE, parsed or not (the shared scan skips it too)
#[test]
fn duckdb_from_first_for_update_is_no_update() {
    for q in ["FROM t SELECT * FOR UPDATE", "from t select * for update some nonsense ((", "from t select * for no key update some nonsense (("] {
        assert!(!kinds(q, DK).contains(&"UPDATE"), "{q}: {:?}", kinds(q, DK));
    }
    // the shared scan reads the same text, starting with SELECT, the same way
    assert!(!kinds("select * from t for update some nonsense ((", Engine::Postgres).contains(&"UPDATE"));
}

/// A data-modifying INSERT, DELETE or UPDATE inside a FROM-first query counts, as the shared scan counts it in a query
#[test]
fn duckdb_from_first_writes_count() {
    assert!(kinds("from (insert into t values (1) returning *) select *", DK).contains(&"INSERT"));
    assert!(kinds("from (delete from t returning *) select *", DK).contains(&"DELETE"));
    // unparsed: the scan reads them
    assert_eq!(kinds("from (insert into t values (1) returning *) select * some nonsense ((", DK), ["INSERT"]);
    assert_eq!(kinds("from (delete from t returning *) select * some nonsense ((", DK), ["DELETE"]);
    assert_eq!(kinds("from (update t set x = 1 where id = 2 returning *) select * some nonsense ((", DK), ["UPDATE"]);
    // the shared scan, for the same words led by SELECT
    assert_eq!(kinds("select * from (delete from t returning *) d some nonsense ((", Engine::Postgres), ["DELETE"]);
    // an UPDATE without WHERE in it changes every row, as in the shared scan
    assert!(classify("from (update t set x = 1 returning *) select * some nonsense ((", DK).update_all);
}

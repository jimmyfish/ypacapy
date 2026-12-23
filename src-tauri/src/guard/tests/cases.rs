//! Every engine's statements and the kinds they ask about, as one table: each case is read through `classify`, and
//! every kind it gives must be one its engine's What to protect lists (`own`). The stray kinds (a word that lands
//! on a kind its engine doesn't list) are the last table, which skips that check.

use super::*;

const PG: Engine = Engine::Postgres;
const MY: Engine = Engine::Mysql;
const LITE: Engine = Engine::Sqlite;
const CR: Engine = Engine::Cockroach;
const MS: Engine = Engine::Mssql;
const CH: Engine = Engine::Clickhouse;
const DK: Engine = Engine::Duckdb;
const CS: Engine = Engine::Cassandra;
const DY: Engine = Engine::Dynamodb;
const OR: Engine = Engine::Oracle;

/// (engine, text, the kinds it asks about in What to protect's order)
const KINDS: &[(Engine, &str, &[&str])] = &[
    // ---------- the shared reading ----------
    (PG, "update orders set x = 1; delete from t", &["UPDATE", "DELETE"]),
    (MY, "replace into t values (1)", &["REPLACE"]),
    (LITE, "create index i on t (a); drop table x", &["DROP", "CREATE"]),
    (PG, "truncate orders", &["TRUNCATE"]),
    (PG, "grant select on t to bob", &["GRANT"]),
    (MY, "alter table t add column c int", &["ALTER"]),
    (PG, "explain analyze delete from t", &["DELETE"]),
    // PostgreSQL's options form: ANALYZE in the parentheses runs the statement too, unless it's set false
    (PG, "explain (analyze, buffers, format json) delete from t", &["DELETE"]),
    (PG, "explain (analyze true) update orders set x = 1 where id = 1", &["UPDATE"]),
    (PG, "explain (analyze false) delete from t", &[]),
    (PG, "explain (analyze off, format json) delete from t", &[]),
    (PG, "explain (format json) delete from t", &[]),
    (DK, "explain (analyze, format json) delete from t", &["DELETE"]),
    // MariaDB's ANALYZE <statement> runs it; ANALYZE TABLE only reads statistics
    (MY, "analyze format=json delete from t where id = 1", &["DELETE"]),
    (MY, "analyze update t set a = 1 where id = 1", &["UPDATE"]),
    (MY, "analyze format=json select * from t", &[]),
    (MY, "analyze table t", &[]),
    (MY, "analyze no_write_to_binlog table t", &[]),
    (MY, "analyze format=json replace into t values (1)", &["REPLACE"]),
    (MY, "analyze replace into t values (1)", &["REPLACE"]),
    // replace() is a function in a read
    (MY, "analyze format=json select replace(a, 'x', 'y') from t", &[]),
    (PG, "with d as (delete from t returning *) select * from d", &["DELETE"]),
    (PG, "select * into t2 from t", &["CREATE"]),
    // the kinds come in What to protect's order, whatever order the statements came in
    (PG, "drop table x; create table y (a int); insert into y values (1)", &["INSERT", "DROP", "CREATE"]),
    // reads never ask
    (PG, "select * from orders", &[]),
    (PG, "select * from orders for update", &[]),
    (PG, "explain update orders set x = 1", &[]),
    (MY, "show tables", &[]),
    // strings and comments don't count
    (PG, "select 'drop table x' -- delete from y", &[]),
    // EXEC is SQL Server's alone
    (PG, "execute p(1)", &[]),
    // ---------- CockroachDB ----------
    (CR, "upsert into customers (id, email) values (1, 'a@b.c')", &["INSERT"]),
    // EXPLAIN ANALYZE runs the UPSERT under it; plain EXPLAIN only plans it
    (CR, "explain analyze upsert into customers (id) values (1)", &["INSERT"]),
    (CR, "explain analyze (distsql) upsert into customers (id) values (1)", &["INSERT"]),
    (CR, "explain upsert into customers (id) values (1)", &[]),
    (CR, "set cluster setting sql.defaults.statement_timeout = '30s'", &["SET CLUSTER SETTING"]),
    (CR, "RESET CLUSTER SETTING sql.defaults.statement_timeout", &["SET CLUSTER SETTING"]),
    (CR, "import into t (a) csv data ('nodelocal://1/t.csv')", &["INSERT"]),
    // what PostgreSQL's dialect reads is read the same way
    (CR, "update orders set paid = true", &["UPDATE"]),
    (CR, "select * from orders", &[]),
    // SHOW, an index hint, and SHOW as a table: reads
    (CR, "show ranges from table orders", &[]),
    (CR, "select * from orders@orders_by_customer where customer_id = 1", &[]),
    (CR, "select job_id from [show jobs] where status = 'running'", &[]),
    // a session setting is no cluster setting
    (CR, "set statement_timeout = '5s'", &[]),
    // ---------- SQL Server ----------
    (MS, "exec dbo.close_month @month = '2026-11'", &["EXEC"]),
    (MS, "EXECUTE sp_who2", &["EXEC"]),
    // T-SQL without semicolons: every statement counts
    (MS, "declare @n int = 1\nselect @n\ndelete from dbo.t where id = @n", &["DELETE"]),
    (MS, "select 1\ngo\ntruncate table dbo.t", &["TRUNCATE"]),
    // #temp tables and @table variables are the session's own
    (MS, "create table #t (id int)\ninsert into #t values (1)\nupdate #t set id = 2\ndelete from #t", &["CREATE"]),
    (MS, "declare @t table (id int)\ninsert into @t values (1)", &[]),
    // a procedure's body doesn't run when it is created
    (MS, "create procedure dbo.p as begin delete from dbo.t end", &["CREATE"]),
    // unparsed text is scanned keyword by keyword
    (MS, "select 1 frm t\nupdate dbo.t set a = 1\nexec dbo.p", &["UPDATE", "EXEC"]),
    // a procedure needs no EXEC when it opens a batch (writes the guard once missed: each ran on a live server unasked)
    (MS, "dbo.purge_all", &["EXEC"]),
    (MS, "sp_rename 'dbo.t', 'u'", &["EXEC"]),
    (MS, "[dbo].[purge_all] 1", &["EXEC"]),
    (MS, "/* note */ purge_all", &["EXEC"]),
    (MS, "select 1\ngo\ndbo.purge_all", &["EXEC"]),
    (MS, "create procedure p as select 1\ngo\ndbo.purge_all", &["EXEC", "CREATE"]),
    // OUTPUT … INTO a real table writes to it, whatever the statement's own target
    (MS, "update #t set a = 1 output inserted.a into dbo.real", &["INSERT"]),
    (MS, "delete from #t output deleted.a into dbo.real", &["INSERT"]),
    (MS, "update dbo.a set x = 1 output inserted.x into dbo.b", &["INSERT", "UPDATE"]),
    // DENY changes permissions as GRANT does
    (MS, "deny select on dbo.t to public", &["GRANT"]),
    // statements that open a batch and run no procedure stay quiet
    (MS, "select 1", &[]),
    (MS, "print 'hi'", &[]),
    (MS, "waitfor delay '00:00:01'", &[]),
    (MS, "raiserror('x', 10, 1)", &[]),
    (MS, "throw 50000, 'x', 1", &[]),
    (MS, "declare @n int = 1", &[]),
    (MS, "set nocount on", &[]),
    (MS, "if 1 = 1 select 1", &[]),
    (MS, "begin tran\nrollback", &[]),
    (MS, "use capy", &[]),
    (MS, "with x as (select 1 a) select a from x", &[]),
    (MS, ";with x as (select 1 a) select a from x", &[]),
    (MS, "(select 1)", &[]),
    (MS, "update #t set a = 1 output inserted.a into #log", &[]),
    (MS, "delete from @t output deleted.a into @log", &[]),
    (MS, "update #t set a = 1 output inserted.a", &[]),
    // ---------- ClickHouse ----------
    (CH, "optimize table events final", &["OPTIMIZE"]),
    (CH, "system stop merges events", &["SYSTEM"]),
    (CH, "SYSTEM DROP MARK CACHE", &["SYSTEM"]),
    (CH, "alter table events delete where user_id = 1", &["DELETE", "ALTER"]),
    (CH, "alter table t delete in partition '2026-01' where id = 1", &["DELETE", "ALTER"]),
    (CH, "alter table events on cluster c update path = '/' where id = 3", &["UPDATE", "ALTER"]),
    (CH, "alter table events add column x UInt8", &["ALTER"]),
    (CH, "delete from events where id = 1", &["DELETE"]),
    (CH, "detach table events", &["DROP"]),
    (CH, "attach table events", &["CREATE"]),
    (CH, "exchange tables a and b", &["ALTER"]),
    (CH, "insert into events select * from staging", &["INSERT"]),
    (CH, "create table t (a UInt8) engine = MergeTree order by a", &["CREATE"]),
    (CH, "truncate table events", &["TRUNCATE"]),
    (CH, "select path, count() from events group by path", &[]),
    (CH, "select quantile(0.95)(load_ms) from events settings max_threads = 4", &[]),
    // ---------- DuckDB: files written on this Mac, extensions downloaded and run ----------
    (DK, "copy t to 'out.csv' (header)", &["COPY … TO"]),
    (DK, "COPY (select * from t where day >= '2026-12-01') TO '~/Desktop/dec.csv' (HEADER)", &["COPY … TO"]),
    (DK, "copy t from 'in.csv'", &["INSERT"]),
    (DK, "export database 'backup'", &["COPY … TO"]),
    (DK, "import database 'backup'", &["INSERT", "CREATE"]),
    (DK, "install httpfs", &["INSTALL"]),
    (DK, "force install spatial from core_nightly", &["INSTALL"]),
    (DK, "load httpfs", &["LOAD"]),
    (DK, "install httpfs;\nload httpfs;", &["INSTALL", "LOAD"]),
    // // divides whole numbers here: no comment, as it is on Cassandra
    (DK, "select 7 // 2; delete from t where id = 1", &["DELETE"]),
    // plain SQL reads as on PostgreSQL
    (DK, "update t set s = 'y' where id = 2", &["UPDATE"]),
    (DK, "create macro twice(x) as x * 2", &["CREATE"]),
    // ---------- Cassandra ----------
    (CS, "insert into orders (id, total) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, 24.90) if not exists", &["INSERT"]),
    (CS, "update orders using ttl 60 set status = 'paid' where id = 1", &["UPDATE"]),
    (CS, "delete from orders where id = 1", &["DELETE"]),
    (CS, "truncate cart_items", &["TRUNCATE"]),
    (CS, "drop keyspace shop", &["DROP"]),
    (CS, "create table t (id uuid primary key) with gc_grace_seconds = 0", &["CREATE"]),
    (CS, "alter role ops with password = 'x'", &["ALTER"]),
    (CS, "grant select on keyspace shop to reader", &["GRANT"]),
    (CS, "select * from orders where id = 1 allow filtering", &[]),
    (CS, "use shop", &[]),
    (CS, "describe tables", &[]),
    // CQL's // comment, a quote in it too
    (CS, "// remove old carts\ntruncate cart_items", &["TRUNCATE"]),
    (CS, "// don't\ndelete from t where id = 1", &["DELETE"]),
    (CS, "select * from t where url = 'http://x'", &[]),
    // a batch is read inside
    (CS, "begin batch\n  delete from orders where id = 1;\n  update customers set n = n - 1 where id = 2;\napply batch;", &["UPDATE", "DELETE"]),
    (CS, "begin unlogged batch using timestamp 1700000000 insert into a (k) values (1); insert into b (k) values (2); apply batch", &["INSERT"]),
    // ---------- DynamoDB's PartiQL, by each statement's first word ----------
    (DY, "insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O1', 'status': 'unpaid'}", &["INSERT"]),
    (DY, "update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", &["UPDATE"]),
    (DY, "update \"orders\" remove \"coupon\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", &["UPDATE"]),
    (DY, "delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", &["DELETE"]),
    // any case, and leading comments
    (DY, "INSERT INTO \"orders\" VALUE {'customer_id': 'C1', 'order_id': 'O1'}", &["INSERT"]),
    (DY, "Update \"orders\" Set \"status\" = 'paid' Where \"customer_id\" = 'C1' And \"order_id\" = 'O1'", &["UPDATE"]),
    (DY, "  \n\t-- tidy up the test order\n  DeLeTe FROM \"orders\" WHERE \"customer_id\" = 'C1' AND \"order_id\" = 'O1'", &["DELETE"]),
    (DY, "/* from the grid */ update \"orders\" set \"gift\" = true where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", &["UPDATE"]),
    // several statements each count, in What to protect's order; a read among writes adds nothing
    (
        DY,
        "insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O9'};\nupdate \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1';\ndelete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O2'",
        &["INSERT", "UPDATE", "DELETE"],
    ),
    (DY, "delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O2'; insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O9'}", &["INSERT", "DELETE"]),
    (DY, "select * from \"orders\"; update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", &["UPDATE"]),
    // reads never ask; words inside strings and quoted names are no statements
    (DY, "select * from \"orders\" where \"customer_id\" = 'C1'", &[]),
    (DY, "SELECT \"status\" FROM \"orders\".\"by_status\" WHERE \"status\" = 'unpaid'", &[]),
    (DY, "exists(select * from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1')", &[]),
    (DY, "EXISTS (SELECT * FROM \"orders\" WHERE \"customer_id\" = 'C1' AND \"order_id\" = 'O1')", &[]),
    (DY, "select * from \"orders\" where \"note\" = 'delete from orders; update it'", &[]),
    (DY, "select \"update\", \"delete\" from \"orders\"", &[]),
    (DY, "-- update \"orders\" set x = 1\nselect * from \"orders\"", &[]),
    // ---------- Oracle: PL/SQL runs as a block the guard can't see into ----------
    (OR, "begin pkg_month_end.preview_close(p_period => '2026-11'); end;", &["PL/SQL block"]),
    (OR, "BEGIN NULL; END;", &["PL/SQL block"]),
    (OR, "declare n number; begin n := 1; end;", &["PL/SQL block"]),
    (OR, "call pkg_month_end.preview_close('2026-11')", &["PL/SQL block"]),
    (OR, "exec rebuild_aging", &["PL/SQL block"]),
    (OR, "EXEC rebuild_aging;", &["PL/SQL block"]),
    (OR, "execute pkg_month_end.preview_close('2026-11')", &["PL/SQL block"]),
    (OR, "-- month end\nbegin rebuild_aging; end;", &["PL/SQL block"]),
    (OR, "exec p", &["PL/SQL block"]),
    (OR, "exec p(1)", &["PL/SQL block"]),
    (OR, "call p(1)", &["PL/SQL block"]),
    // Oracle's own kinds
    (OR, "purge table invoices", &["PURGE"]),
    (OR, "PURGE RECYCLEBIN", &["PURGE"]),
    (OR, "purge dba_recyclebin", &["PURGE"]),
    (OR, "flashback table invoices to before drop", &["FLASHBACK"]),
    (OR, "FLASHBACK TABLE finance.invoices TO BEFORE DROP RENAME TO invoices_old", &["FLASHBACK"]),
    // creating stored code runs none of its body
    (OR, "create procedure p as begin delete from t; end;", &["CREATE"]),
    (OR, "create or replace procedure rebuild_aging as begin delete from aging; end;", &["CREATE"]),
    (OR, "create or replace package body pkg_month_end as procedure p is begin delete from aging; end; end;", &["CREATE"]),
    (OR, "create or replace trigger invoices_bi before insert on invoices for each row begin :new.id := invoices_seq.nextval; end;", &["CREATE"]),
    // plain SQL reads as usual
    (OR, "insert into invoices (id, invoice_no) values (1, 'INV-1')", &["INSERT"]),
    (OR, "update invoices set status = 'PAID' where id = 1", &["UPDATE"]),
    (OR, "delete from invoices where id = 1", &["DELETE"]),
    (OR, "alter table invoices add (note varchar2(200))", &["ALTER"]),
    (OR, "drop table invoices purge", &["DROP"]),
    (OR, "truncate table gl_entries", &["TRUNCATE"]),
    (OR, "create table t (id number(10) primary key)", &["CREATE"]),
    (OR, "create sequence invoices_seq start with 1000", &["CREATE"]),
    (OR, "grant select on invoices to hr", &["GRANT"]),
    (OR, "revoke select on invoices from hr", &["REVOKE"]),
    // session settings, comments and statistics ask nothing; ALTER SYSTEM still is an ALTER
    (OR, "alter session set nls_date_format = 'YYYY'", &[]),
    (OR, "ALTER SESSION SET CURRENT_SCHEMA = finance", &[]),
    (OR, "comment on table t is 'x'", &[]),
    (OR, "comment on column invoices.status is 'OPEN, PAID or LATE'", &[]),
    (OR, "analyze table invoices compute statistics", &[]),
    (OR, "alter system set open_cursors = 500", &["ALTER"]),
    // beside a write, only the write asks
    (OR, "alter session set nls_date_format = 'YYYY';\ndelete from t where id = 1", &["DELETE"]),
];

#[test]
fn every_engine_asks_about_its_kinds() {
    for &(e, sql, want) in KINDS {
        let got = kinds(sql, e);
        assert_eq!(got, want, "{e:?}: {sql}");
        let list = own(e);
        assert!(got.iter().all(|k| list.contains(k)), "{e:?}: {sql} gave {got:?}, its What to protect lists {list:?}");
    }
}

/// Text that lands on a kind its engine doesn't list still asks as that kind
const STRAYS: &[(Engine, &str, &[&str])] = &[
    // DynamoDB's PartiQL has nothing but reads and item writes: any other word reads as the kind it names
    (DY, "drop table \"orders\"", &["DROP"]),
    (DY, "replace into \"orders\" value {'k': 1}", &["REPLACE"]),
];

#[test]
fn a_stray_kind_still_asks() {
    for &(e, sql, want) in STRAYS {
        assert_eq!(kinds(sql, e), want, "{e:?}: {sql}");
        assert!(!want.iter().all(|k| own(e).contains(k)), "{e:?}: {sql} isn't a stray");
    }
}

/// What each engine's What to protect lists, in its order, mirrors the window's (src/types/vocab.ts)
#[test]
fn each_engine_lists_its_kinds() {
    let names = own;
    assert_eq!(names(PG), ["INSERT", "UPDATE", "DELETE", "MERGE", "ALTER", "DROP", "TRUNCATE", "CREATE", "GRANT", "REVOKE"]);
    assert_eq!(names(Engine::Supabase), names(PG));
    assert_eq!(names(Engine::Mariadb), names(MY));
    assert!(names(MY).contains(&"REPLACE"));
    assert!(!names(LITE).contains(&"TRUNCATE") && !names(LITE).contains(&"GRANT"));
    assert!(names(CR).contains(&"SET CLUSTER SETTING"));
    assert!(names(MS).contains(&"EXEC"));
    assert!(names(CH).contains(&"OPTIMIZE") && names(CH).contains(&"SYSTEM"));
    assert!(names(DK).contains(&"COPY … TO") && names(DK).contains(&"INSTALL") && names(DK).contains(&"LOAD"));
    assert_eq!(names(DY), ["INSERT", "UPDATE", "DELETE"]);
    // MERGE only where the engine has it
    for e in [PG, MS, OR, DK] {
        assert!(names(e).contains(&"MERGE"), "{e:?}");
    }
    for e in [MY, Engine::Mariadb, LITE, CR, CH, CS, DY] {
        assert!(!names(e).contains(&"MERGE"), "{e:?}");
    }
    assert!(names(OR).contains(&"PL/SQL block") && names(OR).contains(&"PURGE") && names(OR).contains(&"FLASHBACK"));
    // in What to protect's order, whatever order the engine's list is written in
    assert_eq!(
        names(OR),
        ["INSERT", "UPDATE", "DELETE", "PL/SQL block", "MERGE", "PURGE", "FLASHBACK", "ALTER", "DROP", "TRUNCATE", "CREATE", "GRANT", "REVOKE"]
    );
    // the engines read as ops list their own kinds, and the guard never reads their text as SQL
    assert_eq!(names(Engine::Mongo)[..3], ["insert", "update", "delete"]);
    assert_eq!(names(Engine::Opensearch), names(Engine::Elasticsearch));
    for e in [Engine::Mongo, Engine::Redis, Engine::Elasticsearch, Engine::Opensearch, Engine::Qdrant] {
        assert!(!spec(e).reads_sql(), "{e:?}");
    }
    for e in shared::SQL_ENGINES {
        assert!(spec(e).reads_sql(), "{e:?}");
    }
}

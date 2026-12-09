use super::*;

fn kinds(sql: &str, e: Engine) -> Vec<&'static str> {
    classify(sql, e).names()
}

#[test]
fn cockroach_statements() {
    let cr = Engine::Cockroach;
    assert_eq!(kinds("upsert into customers (id, email) values (1, 'a@b.c')", cr), vec!["INSERT"]);
    assert_eq!(kinds("set cluster setting sql.defaults.statement_timeout = '30s'", cr), vec!["SET CLUSTER SETTING"]);
    assert_eq!(kinds("RESET CLUSTER SETTING sql.defaults.statement_timeout", cr), vec!["SET CLUSTER SETTING"]);
    assert_eq!(kinds("import into t (a) csv data ('nodelocal://1/t.csv')", cr), vec!["INSERT"]);
    // what PostgreSQL's dialect reads is read the same way
    assert_eq!(kinds("update orders set paid = true", cr), vec!["UPDATE"]);
    assert!(kinds("select * from orders", cr).is_empty());
    // SHOW, an index hint, and SHOW as a table: reads
    assert!(kinds("show ranges from table orders", cr).is_empty());
    assert!(classify("show ranges from table orders", cr).last_is_query);
    assert!(kinds("select * from orders@orders_by_customer where customer_id = 1", cr).is_empty());
    assert!(kinds("select job_id from [show jobs] where status = 'running'", cr).is_empty());
    // a session setting is no cluster setting
    assert!(kinds("set statement_timeout = '5s'", cr).is_empty());
    // the row limit goes on a plain select, as in PostgreSQL
    assert!(classify("select * from orders", cr).limitable);
    assert!(!classify("show tables", cr).limitable);
    // SHOW returns rows on every engine, parsed or not
    assert!(classify("show search_path", Engine::Postgres).last_is_query);
    assert!(classify("show tables", Engine::Mysql).last_is_query);
    assert!(classify("show jobs", cr).last_is_query);
}

#[test]
fn console_history_splits_statements() {
    let pg = Engine::Postgres;
    assert_eq!(split("select 1", pg), vec!["select 1"]);
    assert_eq!(split("select 'a;b';\n-- note\nupdate t set x = 1 where id = 2;\n", pg), vec!["select 'a;b'", "-- note\nupdate t set x = 1 where id = 2"]);
    assert_eq!(split("select 1;; -- only a comment", pg), vec!["select 1"]);
    assert_eq!(split("select 1; select 2", pg), vec!["select 1", "select 2"]);
    // a semicolon inside parentheses cuts nothing, as the guard reads it
    assert_eq!(split("select f(1; 2); select 3", pg), vec!["select f(1; 2)", "select 3"]);
    assert!(writes("update t set x = 1 where id = 2", pg));
    assert!(!writes("select 1", pg));
    assert!(is_query("select * from t", pg));
}

fn warned(sql: &str, e: Engine, skip_limit: bool, skip_update: bool) -> Vec<Warning> {
    let mut conn: Conn = toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n").unwrap();
    conn.warn_big_limit = skip_limit.then_some(false);
    conn.warn_update_all = skip_update.then_some(false);
    let c = classify(sql, e);
    // as run_query: the row limit (100) is added to one query without a limit of its own
    warnings(&c, &conn, &crate::settings::SettingsState::default(), true, c.limitable.then_some(100))
}

#[test]
fn big_limits_warn_above_100() {
    let big = |l: Option<u64>| vec![Warning::BigLimit { limit: l, added: false }];
    assert!(warned("select * from orders", Engine::Postgres, false, false).is_empty());
    assert!(warned("select * from orders limit 100", Engine::Postgres, false, false).is_empty());
    assert_eq!(warned("select * from orders limit 5000", Engine::Postgres, false, false), big(Some(5000)));
    assert_eq!(warned("select * from orders limit 10, 500", Engine::Mysql, false, false), big(Some(500)));
    assert_eq!(warned("select * from orders fetch first 1000 rows only", Engine::Postgres, false, false), big(Some(1000)));
    assert_eq!(warned("select * from orders offset 10", Engine::Postgres, false, false), big(None));
    assert_eq!(warned("select 1 limit 5; select * from orders limit 300", Engine::Postgres, false, false), big(Some(300)));
    // a subquery's LIMIT does not bound what comes back
    assert!(warned("select * from (select * from orders limit 5000) o limit 10", Engine::Postgres, false, false).is_empty());
    assert!(warned("select * from orders limit 5000", Engine::Postgres, true, false).is_empty());
    // a raised row limit still warns: 500 added is more than 100
    let conn: Conn = toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n").unwrap();
    let c = classify("select * from orders", Engine::Postgres);
    let app = crate::settings::SettingsState::default();
    assert_eq!(warnings(&c, &conn, &app, true, Some(500)), vec![Warning::BigLimit { limit: Some(500), added: true }]);
    // nothing added (two statements): nothing bounds the second
    assert_eq!(warned("select 1 limit 1; select * from orders", Engine::Postgres, false, false), big(None));
    // table tabs never warn about size
    assert!(warnings(&classify("select * from orders limit 500", Engine::Postgres), &conn, &app, false, None).is_empty());
    // Settings off: a connection that follows it does not warn, one set to On still does
    let off = crate::settings::SettingsState(std::sync::RwLock::new(serde_json::json!({ "warnBigLimit": false, "warnUpdateAll": false })));
    assert!(warnings(&c, &conn, &off, true, Some(500)).is_empty());
    let on = Conn { warn_big_limit: Some(true), ..toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n").unwrap() };
    assert_eq!(warnings(&c, &on, &off, true, Some(500)).len(), 1);
}

#[test]
fn update_without_where_warns() {
    let all = vec![Warning::UpdateAll];
    assert_eq!(warned("update orders set paid = true", Engine::Postgres, false, false), all);
    assert!(warned("update orders set paid = true where id = 1", Engine::Postgres, false, false).is_empty());
    assert_eq!(warned("with x as (update orders set paid = true returning id) select * from x", Engine::Postgres, false, false), all);
    // unparsed text: no WHERE token anywhere
    assert_eq!(warned("update orders set paid = true some nonsense ((", Engine::Postgres, false, false), all);
    assert!(warned("update orders set paid = true where id = 1 some nonsense ((", Engine::Postgres, false, false).is_empty());
    assert!(warned("update orders set paid = true", Engine::Postgres, false, true).is_empty());
    assert!(warned("delete from orders", Engine::Postgres, false, false).is_empty());
}

#[test]
fn reads_never_ask() {
    assert!(kinds("select * from orders", Engine::Postgres).is_empty());
    assert!(kinds("select * from orders for update", Engine::Postgres).is_empty());
    assert!(kinds("explain update orders set x = 1", Engine::Postgres).is_empty());
    assert!(kinds("show tables", Engine::Mysql).is_empty());
}

#[test]
fn writes_and_ddl() {
    assert_eq!(kinds("update orders set x = 1; delete from t", Engine::Postgres), vec!["UPDATE", "DELETE"]);
    assert_eq!(kinds("replace into t values (1)", Engine::Mysql), vec!["REPLACE"]);
    assert_eq!(kinds("create index i on t (a); drop table x", Engine::Sqlite), vec!["DROP", "CREATE"]);
    assert_eq!(kinds("truncate orders", Engine::Postgres), vec!["TRUNCATE"]);
    assert_eq!(kinds("grant select on t to bob", Engine::Postgres), vec!["GRANT"]);
    assert_eq!(kinds("alter table t add column c int", Engine::Mysql), vec!["ALTER"]);
    assert_eq!(kinds("explain analyze delete from t", Engine::Postgres), vec!["DELETE"]);
    assert_eq!(kinds("with d as (delete from t returning *) select * from d", Engine::Postgres), vec!["DELETE"]);
    assert_eq!(kinds("select * into t2 from t", Engine::Postgres), vec!["CREATE"]);
}

#[test]
fn strings_and_comments_do_not_count() {
    assert!(kinds("select 'drop table x' -- delete from y", Engine::Postgres).is_empty());
}

#[test]
fn fallback_tokenizer() {
    // not parseable by the dialect, still split and read by the tokenizer
    let c = classify("vacuum full; delete from t where frobnicate @@@ 1", Engine::Postgres);
    assert!(c.names().contains(&"DELETE"));
}

#[test]
fn row_limit_target() {
    let c = classify("select 1 -- note\n; -- trailing", Engine::Postgres);
    assert!(c.limitable);
    assert_eq!(&"select 1 -- note\n; -- trailing"[..c.end], "select 1");
    let c = classify("select * from t limit 5", Engine::Postgres);
    assert!(!c.limitable);
    let c = classify("select 1; select 2", Engine::Postgres);
    assert!(!c.limitable);
    let c = classify("select 'a;b' from t", Engine::Postgres);
    assert_eq!(&"select 'a;b' from t"[..c.end], "select 'a;b' from t");
}

#[test]
fn kinds_keep_their_names_and_order() {
    use Kind::*;
    let all = [Insert, Update, Delete, Replace, Exec, ClusterSetting, Optimize, System, CopyTo, Install, Load, Alter, Drop, Truncate, Create, Grant, Revoke];
    let names: Vec<&str> = all.iter().map(|k| k.name()).collect();
    assert_eq!(
        names,
        ["INSERT", "UPDATE", "DELETE", "REPLACE", "EXEC", "SET CLUSTER SETTING", "OPTIMIZE", "SYSTEM", "COPY … TO", "INSTALL", "LOAD", "ALTER", "DROP", "TRUNCATE", "CREATE", "GRANT", "REVOKE"]
    );
    // a classified run holds them in that order, whatever order the statements came in
    assert!(all.windows(2).all(|w| w[0] < w[1]));
    let c = classify("drop table x; create table y (a int); insert into y values (1)", Engine::Postgres);
    assert_eq!(c.kinds.iter().copied().collect::<Vec<_>>(), [Insert, Drop, Create]);
    assert_eq!(c.names(), ["INSERT", "DROP", "CREATE"]);
    assert!(classify("set cluster setting sql.defaults.statement_timeout = '30s'", Engine::Cockroach).kinds.contains(&ClusterSetting));
}

#[test]
fn writes_in_follows_the_kinds_order() {
    let ops = |v: &[&'static str]| v.iter().map(|k| (*k, format!("{k} …"))).collect::<Vec<(&'static str, String)>>();
    // duplicates collapse even when they are not next to each other
    assert_eq!(writes_in(&ops(&["set", "del", "set"]), &["set", "del"]), ["set", "del"]);
    // the order is the kinds list's, not the run's
    assert_eq!(writes_in(&ops(&["set", "del", "set"]), &["del", "set"]), ["del", "set"]);
    assert_eq!(writes_in(&ops(&["drop", "insert", "update", "insert"]), &MONGO_KINDS), ["insert", "update", "drop"]);
    // a kind the list doesn't have goes last, in the order the run has it
    assert_eq!(writes_in(&ops(&["zz", "set", "aa", "zz"]), &["del", "set"]), ["set", "zz", "aa"]);
    // reads only: nothing to ask about
    assert!(writes_in(&[], &["set", "del"]).is_empty());
}

// ---------- DuckDB's FROM-first queries read like the shared scan ----------

#[test]
fn duckdb_from_first_reads() {
    let dk = Engine::Duckdb;
    for q in ["FROM t SELECT *", "from t select * where id > 2", "FROM t"] {
        assert!(kinds(q, dk).is_empty(), "{q}: {:?}", kinds(q, dk));
        assert!(classify(q, dk).last_is_query, "{q}");
    }
    // unparsed (the scan's way): still a read
    let q = "from t select * where id > 2 some nonsense ((";
    assert!(kinds(q, dk).is_empty(), "{q}: {:?}", kinds(q, dk));
    assert!(classify(q, dk).last_is_query, "{q}");
}

/// FOR UPDATE locks rows, it changes none: not an UPDATE, parsed or not (the shared scan skips it too)
#[test]
fn duckdb_from_first_for_update_is_no_update() {
    let dk = Engine::Duckdb;
    for q in ["FROM t SELECT * FOR UPDATE", "from t select * for update some nonsense ((", "from t select * for no key update some nonsense (("] {
        assert!(!kinds(q, dk).contains(&"UPDATE"), "{q}: {:?}", kinds(q, dk));
    }
    // the shared scan reads the same text, starting with SELECT, the same way
    assert!(!kinds("select * from t for update some nonsense ((", Engine::Postgres).contains(&"UPDATE"));
}

/// A data-modifying INSERT, DELETE or UPDATE inside a FROM-first query counts, as the shared scan counts it in a query
#[test]
fn duckdb_from_first_writes_count() {
    let dk = Engine::Duckdb;
    assert!(kinds("from (insert into t values (1) returning *) select *", dk).contains(&"INSERT"));
    assert!(kinds("from (delete from t returning *) select *", dk).contains(&"DELETE"));
    // unparsed: the scan reads them
    assert_eq!(kinds("from (insert into t values (1) returning *) select * some nonsense ((", dk), ["INSERT"]);
    assert_eq!(kinds("from (delete from t returning *) select * some nonsense ((", dk), ["DELETE"]);
    assert_eq!(kinds("from (update t set x = 1 where id = 2 returning *) select * some nonsense ((", dk), ["UPDATE"]);
    // the shared scan, for the same words led by SELECT
    assert_eq!(kinds("select * from (delete from t returning *) d some nonsense ((", Engine::Postgres), ["DELETE"]);
    // an UPDATE without WHERE in it changes every row, as in the shared scan
    assert!(classify("from (update t set x = 1 returning *) select * some nonsense ((", dk).update_all);
}

/// A plain SELECT reads as it always has, on DuckDB and on the shared reading
#[test]
fn plain_select_classified_as_before() {
    for e in [Engine::Duckdb, Engine::Postgres] {
        let c = classify("select 1", e);
        assert!(c.kinds.is_empty(), "{e:?}");
        assert_eq!(c.count, 1, "{e:?}");
        assert!(!c.unreadable, "{e:?}");
        assert!(c.last_is_query, "{e:?}");
        assert!(c.limitable, "{e:?}");
        assert_eq!(c.end, "select 1".len(), "{e:?}");
        assert!(c.limits.is_empty(), "{e:?}");
        assert_eq!(c.unlimited, 1, "{e:?}");
        assert!(!c.update_all, "{e:?}");
        assert!(!c.ordered, "{e:?}");
        assert!(!c.ddl(), "{e:?}");
    }
}

// ---------- OFFSET … FETCH: the FETCH is the limit ----------

/// A FETCH after an OFFSET bounds the rows (it used to read as the OFFSET alone: unbounded); WITH TIES may return more
#[test]
fn offset_then_fetch_is_a_bounded_limit() {
    let pg = Engine::Postgres;
    let c = classify("select * from orders offset 10 rows fetch next 5 rows only", pg);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    let c = classify("select * from orders order by id fetch first 5 rows with ties", pg);
    assert!(!c.limitable);
    assert_eq!(c.limits, [None]);
    // OFFSET alone still bounds nothing
    assert_eq!(classify("select * from orders offset 10", pg).limits, [None]);
    // and 5 rows is no big limit
    assert!(warned("select * from orders offset 10 rows fetch next 5 rows only", pg, false, false).is_empty());

    let ms = Engine::Mssql;
    let c = classify("select * from orders order by id offset 10 rows fetch next 5 rows only", ms);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    let c = classify("select * from orders order by id offset 0 rows fetch first 1 row only", ms);
    assert_eq!(c.limits, [Some(1)]);
}

// ---------- statement_at: the statement ⌘↵ runs, in UTF-16 offsets ----------

#[test]
fn statement_at_on_postgres() {
    let u16 = |s: &str| s.encode_utf16().count();
    let text = "select 'Café 🦫';\nupdate t set x = 1 where id = 2;";
    let start = u16("select 'Café 🦫';\n");
    let at = start + u16("update t");
    assert_eq!(statement_at(text, at, Engine::Postgres), Some((start, start + u16("update t set x = 1 where id = 2"))));
    assert_eq!(statement_at(text, u16("sel"), Engine::Postgres), Some((0, u16("select 'Café 🦫'"))));
}

// ---------- statement_at: the space between two statements ----------
// Only the gap's own text on the cursor's line decides: past the end of a statement on its line, or on a line holding a
// `;` (`/`, GO), it's the one before; on a blank line, or in the spaces before the next one on its line, the one after.
// Text that belongs to the next statement never counts.

fn u16(s: &str) -> usize {
    s.encode_utf16().count()
}

/// The text `statement_at` picks
fn picked(text: &str, cursor: usize, e: Engine) -> Option<String> {
    statement_at(text, cursor, e).map(|(from, to)| String::from_utf16(&text.encode_utf16().collect::<Vec<_>>()[from..to]).unwrap())
}

#[test]
fn statement_at_in_the_gap_on_postgres() {
    let pg = Engine::Postgres;
    let text = "delete from t where id=1;\n  select 2 from dual";
    // column 0 of line 2, before the select's indent: the select, not the delete (the select's words on that line
    // aren't the gap's)
    assert_eq!(picked(text, u16("delete from t where id=1;\n"), pg).as_deref(), Some("select 2 from dual"));
    assert_eq!(picked(text, u16("delete from t where id=1;\n "), pg).as_deref(), Some("select 2 from dual"));
    // right after the ; on line 1: still the delete
    assert_eq!(picked(text, u16("delete from t where id=1;"), pg).as_deref(), Some("delete from t where id=1"));
    // a blank line between: the next one
    let text = "select 1;\n\nselect 2";
    assert_eq!(picked(text, u16("select 1;\n"), pg).as_deref(), Some("select 2"));
    // a line holding only the ; : the one it ends
    let text = "select 1\n;\nselect 2";
    assert_eq!(picked(text, u16("select 1\n"), pg).as_deref(), Some("select 1"));
    assert_eq!(picked(text, u16("select 1\n;"), pg).as_deref(), Some("select 1"));
}

#[test]
fn statement_at_on_sql_server_never_takes_go() {
    let ms = Engine::Mssql;
    let text = "select 1\nGO\nselect 2";
    assert_eq!(split(text, ms), ["select 1", "select 2"]);
    // line 3: select 2, GO left out
    for at in [u16("select 1\nGO\n"), u16("select 1\nGO\nsel"), u16(text)] {
        let got = picked(text, at, ms).unwrap();
        assert_eq!(got, "select 2", "{at}");
        assert!(!got.contains("GO"), "{got:?}");
    }
    // line 1: select 1, GO left out
    assert_eq!(picked(text, u16("sel"), ms).as_deref(), Some("select 1"));
    // GO in any case, with a count, and a statement indented after it
    let text = "update t set a = 1 where id = 2;\ngo 2\n  select * from t";
    assert_eq!(split(text, ms), ["update t set a = 1 where id = 2", "select * from t"]);
    assert_eq!(picked(text, u16("update t set a = 1 where id = 2;\ngo 2\n"), ms).as_deref(), Some("select * from t"));
    assert!(!picked(text, u16("upd"), ms).unwrap().to_lowercase().contains("go"));
}

#[test]
fn statement_at_keeps_a_cassandra_batch_whole() {
    let cs = Engine::Cassandra;
    let batch = "begin batch\n  delete from orders where id = 1;\n  update customers set n = n - 1 where id = 2;\napply batch";
    let text = format!("{batch};\nselect * from orders");
    // anywhere in the batch, its own lines included: the whole batch
    for at in [u16("begin"), u16("begin batch\n  delete"), u16("begin batch\n  delete from orders where id = 1;\n  upd"), u16("begin batch\n")] {
        assert_eq!(picked(&text, at, cs).as_deref(), Some(batch), "{at}");
    }
    assert_eq!(picked(&text, u16(&text), cs).as_deref(), Some("select * from orders"));
}

// ---------- MERGE: MERGE plus what its WHEN clauses do, on every engine ----------

fn kind_set(sql: &str, e: Engine) -> std::collections::BTreeSet<&'static str> {
    kinds(sql, e).into_iter().collect()
}

fn set(v: &[&'static str]) -> std::collections::BTreeSet<&'static str> {
    v.iter().copied().collect()
}

#[test]
fn merge_asks_as_merge_and_its_when_clauses() {
    let pg = Engine::Postgres;
    let all = "merge into orders o using incoming i on o.id = i.id \
               when matched and i.gone then delete \
               when matched then update set total = i.total \
               when not matched then insert (id, total) values (i.id, i.total)";
    assert_eq!(kind_set(all, pg), set(&["MERGE", "INSERT", "UPDATE", "DELETE"]));
    // only what its clauses do: whoever guards DELETE isn't asked about an update-only MERGE, but is about one that
    // deletes
    assert_eq!(kind_set("merge into orders o using incoming i on o.id = i.id when matched then update set total = i.total", pg), set(&["MERGE", "UPDATE"]));
    assert_eq!(kind_set("merge into orders o using incoming i on o.id = i.id when not matched then insert (id, total) values (i.id, i.total)", pg), set(&["MERGE", "INSERT"]));
    assert_eq!(kind_set("merge into orders o using incoming i on o.id = i.id when matched then delete", pg), set(&["MERGE", "DELETE"]));

    let ms = Engine::Mssql;
    let all = "merge into orders as o using incoming as i on o.id = i.id \
               when matched then update set total = i.total \
               when not matched by target then insert (id, total) values (i.id, i.total) \
               when not matched by source then delete;";
    assert_eq!(kind_set(all, ms), set(&["MERGE", "INSERT", "UPDATE", "DELETE"]));
    assert_eq!(kind_set("merge into orders as o using incoming as i on o.id = i.id when matched then update set total = i.total;", ms), set(&["MERGE", "UPDATE"]));
}

// ---------- a long one-line text: positions are O(n) ----------

/// A 20 000-value insert on one line reads well within a second (positions used to be found per token, from the
/// line's start)
#[test]
fn a_long_one_line_insert_classifies_fast() {
    let values: Vec<String> = (1..=20_000).map(|n| format!("({n})")).collect();
    let sql = format!("insert into t (a) values {}", values.join(", "));
    for e in [Engine::Postgres, Engine::Mssql, Engine::Oracle] {
        let started = std::time::Instant::now();
        let c = classify(&sql, e);
        let at = statement_at(&sql, u16(&sql) / 2, e);
        let took = started.elapsed();
        assert!(c.names().contains(&"INSERT"), "{e:?}: {:?}", c.names());
        assert_eq!(at, Some((0, u16(&sql))), "{e:?}");
        assert!(took < std::time::Duration::from_secs(1), "{e:?}: {took:?}");
    }
}

#[test]
fn a_comment_after_a_statement_belongs_to_its_line() {
    // the splitter gives the trailing note to the delete's range; on the select's line the cursor means the select
    let text = "select 1; -- note\ndelete from t where id = 1";
    let at = text.find("note").unwrap();
    assert_eq!(super::statement_at(text, at, Engine::Postgres), Some((0, 8)));
    let at = text.find("delete").unwrap();
    let (from, _) = super::statement_at(text, at, Engine::Postgres).unwrap();
    assert!(text[from..].trim_start_matches(|c: char| c != 'd').starts_with("delete"));
    // a block comment closed on the same line, too
    let text = "select 1; /* why */\ndelete from t";
    assert_eq!(super::statement_at(text, text.find("why").unwrap(), Engine::Postgres), Some((0, 8)));
}

// ---------- statement_at: a trailing comment in each engine's own comment syntax ----------

#[test]
fn a_hash_comment_after_a_statement_belongs_to_its_line_on_mysql() {
    let text = "select 1; # note\nselect 2";
    for e in [Engine::Mysql, Engine::Mariadb] {
        assert_eq!(picked(text, u16("select 1; # no"), e).as_deref(), Some("select 1"), "{e:?}");
        assert_eq!(picked(text, u16("select 1; # note"), e).as_deref(), Some("select 1"), "{e:?}");
        // the next statement's range starts where its leading comments do, as everywhere
        assert!(picked(text, u16(text), e).is_some_and(|p| p.ends_with("select 2") && !p.contains("select 1")), "{e:?}");
    }
}

#[test]
fn a_nested_block_comment_after_a_statement_belongs_to_its_line_on_postgres() {
    // PostgreSQL nests block comments: the note runs to the outer */, so " c " is still in it
    let text = "select 1; /* a /* b */ c */\nselect 2";
    for at in [u16("select 1; /* a"), u16("select 1; /* a /* b */ c"), u16("select 1; /* a /* b */ c */")] {
        assert_eq!(picked(text, at, Engine::Postgres).as_deref(), Some("select 1"), "{at}");
    }
    assert!(picked(text, u16(text), Engine::Postgres).is_some_and(|p| p.ends_with("select 2") && !p.contains("select 1")));
}

// ---------- SQL Server: a procedure's body is one statement ----------

#[test]
fn a_sql_server_procedure_is_one_statement() {
    let ms = Engine::Mssql;
    let text = "create procedure p as\n update t set a = 1;\n delete from u;";
    let pieces = split(text, ms);
    assert_eq!(pieces.len(), 1, "{pieces:?}");
    assert!(pieces[0].starts_with("create procedure p as") && pieces[0].contains("delete from u"), "{pieces:?}");
    // ⌘↵ on the delete's line runs the whole create, not the delete alone
    for at in [u16("create procedure p as\n update t set a = 1;\n del"), u16("create procedure p as\n up"), u16(text)] {
        let got = picked(text, at, ms).unwrap();
        assert!(got.starts_with("create procedure p as") && got.contains("delete from u"), "{at}: {got:?}");
    }
}

// ---------- nothing to run: comments only, GO lines only ----------

/// Every engine the guard reads as SQL
const SQL_ENGINES: [Engine; 12] = [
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

#[test]
fn a_comment_alone_is_nothing_to_run() {
    let text = "-- hi";
    for e in SQL_ENGINES {
        assert!(split(text, e).is_empty(), "{e:?}: {:?}", split(text, e));
        for at in [0, 2, u16(text)] {
            assert_eq!(statement_at(text, at, e), None, "{e:?} at {at}");
        }
    }
}

#[test]
fn go_lines_alone_are_nothing_to_run_on_sql_server() {
    let ms = Engine::Mssql;
    for text in ["go\ngo", "GO\n\nGO\n", "go\n-- hi\ngo"] {
        assert!(split(text, ms).is_empty(), "{text:?}: {:?}", split(text, ms));
        for at in [0, 3, u16(text)] {
            assert_eq!(statement_at(text, at, ms), None, "{text:?} at {at}");
        }
    }
}

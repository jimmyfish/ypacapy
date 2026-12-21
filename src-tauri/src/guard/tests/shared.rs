//! The shared reading every SQL engine starts from: the console history's statements, warnings, the row limit,
//! MERGE, and ⌘↵'s statement. Each rule that both readings apply (the AST's and the words') is checked both ways.

use super::*;

/// Every engine the guard reads as SQL
pub(super) const SQL_ENGINES: [Engine; 12] = [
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

/// SHOW returns rows on every engine, parsed or not
#[test]
fn show_answers_with_rows() {
    assert!(classify("show search_path", Engine::Postgres).last_is_query);
    assert!(classify("show tables", Engine::Mysql).last_is_query);
    assert!(classify("show jobs", Engine::Cockroach).last_is_query);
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
    // each statement as written, with what the guard read in it: what the console history shows
    let sql = "select 1; update t set x = 1 where id = 2";
    let c = classify(sql, pg);
    let parts: Vec<(&str, bool, bool)> = c.parts(sql).iter().map(|p| (p.text, p.writes, p.query)).collect();
    assert_eq!(parts, [("select 1", false, true), ("update t set x = 1 where id = 2", true, false)]);
}

#[test]
fn big_limits_warn_above_100() {
    let pg = Engine::Postgres;
    let big = |l: Option<u64>| vec![Warning::BigLimit { limit: l, added: false }];
    assert!(warned("select * from orders", pg, false, false).is_empty());
    assert!(warned("select * from orders limit 100", pg, false, false).is_empty());
    assert_eq!(warned("select * from orders limit 5000", pg, false, false), big(Some(5000)));
    assert_eq!(warned("select * from orders limit 10, 500", Engine::Mysql, false, false), big(Some(500)));
    assert_eq!(warned("select * from orders fetch first 1000 rows only", pg, false, false), big(Some(1000)));
    assert_eq!(warned("select * from orders offset 10", pg, false, false), big(None));
    assert_eq!(warned("select 1 limit 5; select * from orders limit 300", pg, false, false), big(Some(300)));
    // a subquery's LIMIT does not bound what comes back
    assert!(warned("select * from (select * from orders limit 5000) o limit 10", pg, false, false).is_empty());
    assert!(warned("select * from orders limit 5000", pg, true, false).is_empty());
    // a raised row limit still warns: 500 added is more than 100
    let conn = conn("sqlite", false, false);
    let c = classify("select * from orders", pg);
    let app = crate::settings::SettingsState::default();
    assert_eq!(warnings(&c, &conn, &app, true, Some(500)), vec![Warning::BigLimit { limit: Some(500), added: true }]);
    // nothing added (two statements): nothing bounds the second
    assert_eq!(warned("select 1 limit 1; select * from orders", pg, false, false), big(None));
    // table tabs never warn about size
    assert!(warnings(&classify("select * from orders limit 500", pg), &conn, &app, false, None).is_empty());
    // Settings off: a connection that follows it does not warn, one set to On still does
    let off = crate::settings::SettingsState::new(serde_json::json!({ "warnBigLimit": false, "warnUpdateAll": false }));
    assert!(warnings(&c, &conn, &off, true, Some(500)).is_empty());
    let on = Conn { warn_big_limit: Some(true), ..super::conn("sqlite", false, false) };
    assert_eq!(warnings(&c, &on, &off, true, Some(500)).len(), 1);
}

/// A query the dialect can't parse still counts its rows: its own limit by its words, and with none, nothing bounds it
/// (the row limit only goes into what the AST places). It used to count as no query at all, so nothing warned.
#[test]
fn big_limits_warn_on_text_that_doesnt_parse() {
    let big = |l: Option<u64>| vec![Warning::BigLimit { limit: l, added: false }];
    for e in [Engine::Postgres, Engine::Mysql, Engine::Sqlite] {
        assert_eq!(warned("select * from orders limit 5000 some nonsense ((", e, false, false), big(Some(5000)), "{e:?}");
        assert_eq!(warned("select * from orders some nonsense ((", e, false, false), big(None), "{e:?}");
        assert!(warned("select * from orders limit 50 some nonsense ((", e, false, false).is_empty(), "{e:?}");
        let c = classify("select * from orders some nonsense ((", e);
        assert!(c.last_is_query && !c.limitable, "{e:?}");
        assert_eq!(c.unlimited, 1, "{e:?}");
    }
}

#[test]
fn update_without_where_warns() {
    let pg = Engine::Postgres;
    let all = vec![Warning::UpdateAll];
    assert_eq!(warned("update orders set paid = true", pg, false, false), all);
    assert!(warned("update orders set paid = true where id = 1", pg, false, false).is_empty());
    assert_eq!(warned("with x as (update orders set paid = true returning id) select * from x", pg, false, false), all);
    // unparsed text: no WHERE token anywhere
    assert_eq!(warned("update orders set paid = true some nonsense ((", pg, false, false), all);
    assert!(warned("update orders set paid = true where id = 1 some nonsense ((", pg, false, false).is_empty());
    assert!(warned("update orders set paid = true", pg, false, true).is_empty());
    assert!(warned("delete from orders", pg, false, false).is_empty());
    // one rule, both readings
    both_paths("update orders set paid = true", pg, |c| assert!(c.update_all));
    both_paths("update orders set paid = true where id = 1", pg, |c| assert!(!c.update_all));
    // CQL and PartiQL name the row by its key: never every row
    for e in [Engine::Cassandra, Engine::Dynamodb] {
        both_paths("update orders set paid = true", e, |c| assert!(!c.update_all));
    }
}

/// FOR UPDATE locks rows, it changes none: no UPDATE, whichever way the query is read
#[test]
fn for_update_is_no_update() {
    for sql in ["select * from t for update", "select * from t for no key update", "select * from t where id = 1 for update"] {
        both_paths(sql, Engine::Postgres, |c| assert!(c.kinds.is_empty(), "{:?}", c.names()));
    }
    assert!(!kinds("select * from t for update some nonsense ((", Engine::Postgres).contains(&"UPDATE"));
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

/// A query's own limit, read the same from the AST and from its words. A FETCH after an OFFSET bounds the rows (it used
/// to read as the OFFSET alone: unbounded); WITH TIES may return more.
#[test]
fn a_querys_own_limit_both_ways() {
    let pg = Engine::Postgres;
    for (sql, want) in [
        ("select * from orders limit 5000", Some(5000)),
        ("select * from orders offset 10", None),
        ("select * from orders fetch first 1000 rows only", Some(1000)),
        ("select * from orders offset 10 rows fetch next 5 rows only", Some(5)),
        ("select * from orders order by id fetch first 5 rows with ties", None),
    ] {
        both_paths(sql, pg, |c| assert_eq!(c.limits, [want], "{sql}"));
    }
    both_paths("select * from orders limit 10, 500", Engine::Mysql, |c| assert_eq!(c.limits, [Some(500)]));
    assert!(!classify("select * from orders offset 10 rows fetch next 5 rows only", pg).limitable);
    // and 5 rows is no big limit
    assert!(warned("select * from orders offset 10 rows fetch next 5 rows only", pg, false, false).is_empty());
}

// ---------- MERGE: MERGE plus what its WHEN clauses do, on every engine ----------

#[test]
fn merge_asks_as_merge_and_its_when_clauses() {
    let pg = Engine::Postgres;
    let all = "merge into orders o using incoming i on o.id = i.id \
               when matched and i.gone then delete \
               when matched then update set total = i.total \
               when not matched then insert (id, total) values (i.id, i.total)";
    // only what its clauses do: whoever guards DELETE isn't asked about an update-only MERGE, but is about one that
    // deletes. The AST and the words read the same.
    for (sql, want) in [
        (all, &["MERGE", "INSERT", "UPDATE", "DELETE"][..]),
        ("merge into orders o using incoming i on o.id = i.id when matched then update set total = i.total", &["MERGE", "UPDATE"]),
        ("merge into orders o using incoming i on o.id = i.id when not matched then insert (id, total) values (i.id, i.total)", &["MERGE", "INSERT"]),
        ("merge into orders o using incoming i on o.id = i.id when matched then delete", &["MERGE", "DELETE"]),
    ] {
        both_paths(sql, pg, |c| assert_eq!(c.names().into_iter().collect::<BTreeSet<_>>(), set(want)));
    }
    // a MERGE whose words name none of them: all three
    assert_eq!(kind_set("merge into orders o using incoming i on o.id = i.id some nonsense ((", pg), set(&["MERGE", "INSERT", "UPDATE", "DELETE"]));

    let ms = Engine::Mssql;
    let all = "merge into orders as o using incoming as i on o.id = i.id \
               when matched then update set total = i.total \
               when not matched by target then insert (id, total) values (i.id, i.total) \
               when not matched by source then delete;";
    assert_eq!(kind_set(all, ms), set(&["MERGE", "INSERT", "UPDATE", "DELETE"]));
    assert_eq!(
        kind_set("merge into orders as o using incoming as i on o.id = i.id when matched then update set total = i.total;", ms),
        set(&["MERGE", "UPDATE"])
    );
}

// ---------- statement_at: the statement ⌘↵ runs, in UTF-16 offsets ----------

#[test]
fn statement_at_on_postgres() {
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
    assert_eq!(statement_at(text, at, Engine::Postgres), Some((0, 8)));
    let at = text.find("delete").unwrap();
    let (from, _) = statement_at(text, at, Engine::Postgres).unwrap();
    assert!(text[from..].trim_start_matches(|c: char| c != 'd').starts_with("delete"));
    // a block comment closed on the same line, too
    let text = "select 1; /* why */\ndelete from t";
    assert_eq!(statement_at(text, text.find("why").unwrap(), Engine::Postgres), Some((0, 8)));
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

// ---------- nothing to run: comments only ----------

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

/// An engine the guard reads as ops never reaches sqlparser: its text is one statement nobody can read
#[test]
fn an_ops_engine_reads_as_unreadable() {
    let c = classify("db.orders.find()", Engine::Mongo);
    assert!(c.unreadable && c.kinds.is_empty());
    assert_eq!(split("db.orders.find()", Engine::Mongo), ["db.orders.find()"]);
}

// ---------- statement_spans: every statement's span, for the editor's play buttons ----------

/// The text between UTF-16 units `from` and `to`
fn in_units(text: &str, from: usize, to: usize) -> String {
    String::from_utf16(&text.encode_utf16().collect::<Vec<_>>()[from..to]).unwrap()
}

/// The spans agree with ⌘↵ and the console's history: in order and apart, each first token inside its span, ⌘↵ there
/// picks exactly that span, and the spans' texts are `split`'s
pub(super) fn spans_agree(text: &str, e: Engine) {
    let spans = statement_spans(text, e);
    let texts: Vec<String> = spans.iter().map(|&(start, end, _)| in_units(text, start, end)).collect();
    assert_eq!(texts, split(text, e), "{e:?}: {text:?}");
    let mut last = 0;
    for &(start, end, first) in &spans {
        assert!(last <= start && start <= first && first < end && end <= u16(text), "{e:?}: {text:?} {spans:?}");
        assert_eq!(statement_at(text, first, e), Some((start, end)), "{e:?}: {text:?} at {first}");
        last = end;
    }
}

#[test]
fn statement_spans_on_postgres() {
    let pg = Engine::Postgres;
    // multi-line, a comment on its own line before the last: the span starts at the comment, the play at the select
    let text = "select 1;\nupdate t\n  set x = 1\n  where id = 2;\n-- the last\nselect * from t";
    let second = u16("select 1;\n");
    let third = u16("select 1;\nupdate t\n  set x = 1\n  where id = 2;\n");
    assert_eq!(
        statement_spans(text, pg),
        [(0, u16("select 1"), 0), (second, second + u16("update t\n  set x = 1\n  where id = 2"), second), (third, u16(text), third + u16("-- the last\n"))]
    );
    // a block comment before a statement on its line
    let text = "select 1;\n/* why */ select 2";
    let second = u16("select 1;\n");
    assert_eq!(statement_spans(text, pg), [(0, u16("select 1"), 0), (second, u16(text), second + u16("/* why */ "))]);
}

#[test]
fn statement_spans_count_utf16_units() {
    // 🦫 is 4 bytes and 2 UTF-16 units, é 2 bytes and 1 unit: byte offsets would land past each span
    let text = "select 'Café 🦫';\nselect '🦫🦫' as x;\nselect 3";
    let second = u16("select 'Café 🦫';\n");
    let third = u16("select 'Café 🦫';\nselect '🦫🦫' as x;\n");
    let spans = statement_spans(text, Engine::Postgres);
    assert_eq!(spans, [(0, u16("select 'Café 🦫'"), 0), (second, second + u16("select '🦫🦫' as x"), second), (third, u16(text), third)]);
    assert_eq!(spans[2].1, text.encode_utf16().count());
    assert_ne!(spans[2].1, text.len());
}

#[test]
fn statement_spans_two_on_one_line() {
    let text = "select 1; select 2";
    assert_eq!(statement_spans(text, Engine::Postgres), [(0, u16("select 1"), 0), (u16("select 1; "), u16(text), u16("select 1; "))]);
    // a note after the first one's ; goes to the next one's span, but the play still sits on the next one's word
    let text = "select 1; -- note\nselect 2";
    let spans = statement_spans(text, Engine::Postgres);
    assert_eq!(spans.len(), 2, "{spans:?}");
    assert_eq!(spans[0], (0, u16("select 1"), 0));
    assert_eq!((spans[1].1, spans[1].2), (u16(text), u16("select 1; -- note\n")));
}

#[test]
fn statement_spans_of_nothing_to_run_are_empty() {
    for text in ["", "   ", "\n\n\t\n", "-- hi", "-- a\n/* b */\n", ";", " ;\n; "] {
        for e in SQL_ENGINES {
            assert!(statement_spans(text, e).is_empty(), "{e:?}: {text:?}: {:?}", statement_spans(text, e));
        }
    }
}

/// ⌘↵ on each span's first token runs that span, and the spans are `split`'s statements, on every SQL engine
#[test]
fn statement_spans_agree_with_statement_at_and_split() {
    let texts = [
        "select 1",
        "select 1;\nupdate t\n  set x = 1\n  where id = 2;\n-- the last\nselect * from t",
        "select 'Café 🦫'; select '🦫🦫' as x;\n\n/* b */ select 2",
        "select 1; -- note\ndelete from t where id = 1",
        "  select 1;;\n;  select 2;\n\n",
        "select 'a;b' as s;\nselect \"x;y\" from t; -- c; d\n\nselect 3",
        "insert into t (a)\nvalues (1),\n       (2);\n\n\n  delete from t\n  where a = 1",
    ];
    for e in SQL_ENGINES {
        for text in texts {
            spans_agree(text, e);
        }
    }
}

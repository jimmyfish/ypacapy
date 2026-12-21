//! Oracle: a script cut at a / alone on its line and at ; outside PL/SQL, and the row limit read from fetch first,
//! offset … fetch next and rownum. All through the shared `split` and `classify` the console and the run call, and
//! `script::<OraUnit>` the run cuts with; then `statement_at`, the piece ⌘↵ runs, in the app's UTF-16 offsets. Its kinds
//! are in `cases`.

use super::*;

const OR: Engine = Engine::Oracle;

fn units(text: &str) -> Vec<OraUnit> {
    script::<OraUnit>(text).0
}

/// The guard's reading of unit `i` of the run (its last statement)
fn read_of(c: &Classified, i: usize) -> &Stmt {
    c.stmts.iter().rfind(|s| s.cut == i).expect("a statement")
}

/// It's a query that takes the row limit, as a run of its own would
fn takes_limit(s: &Stmt) -> bool {
    s.query.is_some_and(|q| q.own.is_none() && q.fits)
}

fn flavor(u: &OraUnit) -> &'static str {
    match u.flavor {
        OraFlavor::Sql => "sql",
        OraFlavor::Block => "block",
        OraFlavor::Module => "module",
        OraFlavor::WithPlsql => "with plsql",
        OraFlavor::Call => "call",
        OraFlavor::Exec { .. } => "exec",
        OraFlavor::Client => "client",
    }
}

/// EXEC's procedure call, as the text it covers
fn exec_call<'a>(text: &'a str, u: &OraUnit) -> Option<&'a str> {
    match &u.flavor {
        OraFlavor::Exec { call } => call.clone().map(|r| &text[r]),
        _ => None,
    }
}

// ---------- split ----------

#[test]
fn a_script_is_cut_as_sqlplus_cuts_it() {
    let block = "begin\n  dbms_output.put_line('Period 2026-11');\n  pkg_month_end.preview_close(p_period => '2026-11');\nend;";
    let declare = "DECLARE\n  n NUMBER := 0;\nBEGIN\n  SELECT count(*) INTO n FROM invoices;\n  dbms_output.put_line(n);\nEND;";
    let proc = "create or replace procedure rebuild_aging as\nbegin\n  delete from aging;\n  insert into aging select * from v_aging;\nend;";
    let body = "CREATE OR REPLACE PACKAGE BODY pkg_month_end AS\n  PROCEDURE preview_close(p_period VARCHAR2) IS\n  BEGIN\n    dbms_output.put_line(p_period);\n  END;\nEND pkg_month_end;";
    let func = "create function fn_net_amount(p_id number) return number is\n  v number;\nbegin\n  select amount into v from invoices where id = p_id;\n  return v;\nend;";
    let trig = "create or replace trigger invoices_bi before insert on invoices for each row\nbegin\n  :new.id := invoices_seq.nextval;\nend;";
    let spec = "create or replace package pkg_month_end as\n  procedure preview_close(p_period varchar2);\nend;";
    let tbody = "create or replace type body money_t as\n  member function total return number is begin return amount; end;\nend;";
    let quoted_block = "begin\n  dbms_output.put_line('a; b');\nend;";
    let stored = format!("{proc}\n/\n{body}\n/\n{func}\n/\n{trig}\n/\n{spec}\n/\n{tbody}\n/\nselect 1 from dual;");
    let cases: Vec<(String, Vec<&str>)> = vec![
        // a ; ends a SQL statement and is dropped
        ("select 1 from dual; select 2 from dual".into(), vec!["select 1 from dual", "select 2 from dual"]),
        ("select 1 from dual;\nselect 2 from dual;\n".into(), vec!["select 1 from dual", "select 2 from dual"]),
        ("update invoices set status = 'PAID' where id = 7;".into(), vec!["update invoices set status = 'PAID' where id = 7"]),
        // a / alone on its line (spaces around it too) ends one; after the last it leaves nothing
        ("select 1 from dual\n/\nselect 2 from dual".into(), vec!["select 1 from dual", "select 2 from dual"]),
        ("select 1 from dual\n   /   \nselect 2 from dual".into(), vec!["select 1 from dual", "select 2 from dual"]),
        ("select 1 from dual\n/\n".into(), vec!["select 1 from dual"]),
        // a block keeps its inner ; and its end;, and runs to the next / line or the text's end
        (
            format!("{block}\n/\nselect account, debit, credit from month_end_preview order by account"),
            vec![block, "select account, debit, credit from month_end_preview order by account"],
        ),
        (declare.into(), vec![declare]),
        ("begin null; end;\nselect 1 from dual".into(), vec!["begin null; end;\nselect 1 from dual"]),
        // stored units keep their body whole
        (stored, vec![proc, body, func, trig, spec, tbody, "select 1 from dual"]),
        // strings, quoted names and comments never cut
        ("select 'it''s; fine' from dual; select 2 from dual".into(), vec!["select 'it''s; fine' from dual", "select 2 from dual"]),
        ("select q'[a;b]' from dual; select 2 from dual".into(), vec!["select q'[a;b]' from dual", "select 2 from dual"]),
        ("select q'{it's; here}' as x from dual".into(), vec!["select q'{it's; here}' as x from dual"]),
        ("select \"a;b\" from t; select 2 from dual".into(), vec!["select \"a;b\" from t", "select 2 from dual"]),
        (
            "select 1 -- not; here\n from dual; select 2 /* nor; here */ from dual".into(),
            vec!["select 1 -- not; here\n from dual", "select 2 /* nor; here */ from dual"],
        ),
        (format!("{quoted_block}\n/\nselect 1 from dual"), vec![quoted_block, "select 1 from dual"]),
        // a / in an expression is division
        ("select 10 / 2 from dual".into(), vec!["select 10 / 2 from dual"]),
        ("select amount\n  / 100 as units from invoices".into(), vec!["select amount\n  / 100 as units from invoices"]),
        // empty pieces are dropped
        ("select 1 from dual;;\n/\n;  \n".into(), vec!["select 1 from dual"]),
        ("\n/\n/\nselect 1 from dual\n/\n/\n".into(), vec!["select 1 from dual"]),
        ("  \n/\n;".into(), vec![]),
        // SQL*Plus's line commands end at their line; SET ROLE and SET TRANSACTION are SQL
        ("set serveroutput on\nselect * from t;".into(), vec!["set serveroutput on", "select * from t"]),
        ("prompt hi\nselect 1 from dual;".into(), vec!["prompt hi", "select 1 from dual"]),
        ("set role all;\nselect 1 from dual".into(), vec!["set role all", "select 1 from dual"]),
        ("set transaction read only;\nselect 1 from dual".into(), vec!["set transaction read only", "select 1 from dual"]),
    ];
    for (text, want) in &cases {
        assert_eq!(split(text, OR), *want, "{text:?}");
        // the run's units are the same pieces
        let got: Vec<String> = units(text).iter().map(|u| text[u.range.clone()].to_string()).collect();
        assert_eq!(got, *want, "{text:?}");
    }
    // a / alone on a line inside a string or a block comment is part of it
    for text in ["select 'a\n/\nb' from dual", "select 1 /*\n/\n*/ from dual", "select a /\n b from t"] {
        assert_eq!(split(text, OR).len(), 1, "{text:?}");
    }
}

// ---------- kinds beyond the table ----------

#[test]
fn a_write_inside_a_block_asks_as_itself_too() {
    // the block runs whatever it holds, and what the guard can read in it asks as well: a connection guarding DELETE
    // is asked about a block that deletes
    assert_eq!(kind_set("begin delete from invoices where id = 1; end;", OR), set(&["PL/SQL block", "DELETE"]));
    assert_eq!(kind_set("BEGIN\n  DELETE FROM invoices WHERE id = 1;\nEND;", OR), set(&["PL/SQL block", "DELETE"]));
    // dynamic SQL stays unread, but a DROP written beside it is seen
    let k = kind_set("begin execute immediate 'x'; drop table t; end;", OR);
    assert!(k.contains("PL/SQL block") && k.contains("DROP"), "{k:?}");
    // the SQL Server EXEC never shows on Oracle
    assert!(!kinds("exec rebuild_aging", OR).contains(&"EXEC"));
    // MERGE plus what its WHEN clauses do: whoever guards INSERT or UPDATE is asked too
    let merge = "merge into invoices i using (select id, status from invoice_updates) s on (i.id = s.id)\n\
                 when matched then update set i.status = s.status\n\
                 when not matched then insert (id, status) values (s.id, s.status)";
    both_paths(merge, OR, |c| assert_eq!(c.names().into_iter().collect::<BTreeSet<_>>(), set(&["MERGE", "INSERT", "UPDATE"])));
    assert!(writes("delete from invoices where id = 1", OR));
    assert!(!writes("select * from invoices", OR));
}

#[test]
fn update_all_and_reads() {
    both_paths("update invoices set status = 'OPEN'", OR, |c| assert!(c.update_all));
    both_paths("update invoices set status = 'OPEN' where id = 3", OR, |c| assert!(!c.update_all));
    assert!(classify("select 1 from dual;\nupdate gl_entries set posted = 1;", OR).update_all);
    for q in [
        "select * from invoices",
        "SELECT sysdate FROM dual",
        "with o as (select * from invoices where status = 'OPEN') select count(*) from o",
        "select i.id, v.name from invoices i join vendors v on v.id = i.vendor_id where i.status = 'OPEN' order by i.issued_on desc;",
        "select level as n from dual connect by level <= 10",
        // a CTE named function is a plain query
        "with function (a, b) as (select 1, 2 from dual) select * from function",
        "with function as (select 1 as a from dual) select a from function",
    ] {
        let c = classify(q, OR);
        assert!(c.kinds.is_empty() && c.last_is_query && !c.unreadable, "{q}: {:?}", c.names());
        assert!(is_query(q, OR), "{q}");
    }
    assert!(!classify("update invoices set status = 'OPEN' where id = 3", OR).last_is_query);
    assert!(!classify("begin null; end;", OR).last_is_query);
    let text = "begin dbms_output.put_line('hi'); end;\n/\nselect 1 from dual";
    let c = classify(text, OR);
    assert_eq!((c.count, c.names(), c.last_is_query), (2, vec!["PL/SQL block"], true));
    // the select is the one piece with rows: it takes the row limit, at its own end in the whole text
    assert!(c.limitable);
    assert_eq!(c.end, text.len());
    let c = classify("insert into t values (1);\nmerge into t using dual on (1 = 1) when matched then update set a = 1;\npurge recyclebin", OR);
    assert_eq!(c.count, 3);
    assert_eq!(c.names().into_iter().collect::<BTreeSet<_>>(), set(&["INSERT", "UPDATE", "MERGE", "PURGE"]));
}

// ---------- the row limit ----------

/// (text, takes the row limit, its limits of their own); text ending in `((` doesn't parse, so it's read by its words
const LIMITS: &[(&str, bool, &[Option<u64>])] = &[
    ("select * from invoices", true, &[]),
    ("with o as (select * from invoices) select * from o", true, &[]),
    ("select * from vendor_notes order by id fetch first 5 rows only", false, &[Some(5)]),
    ("select * from invoices order by id offset 10 rows fetch next 5 rows only", false, &[Some(5)]),
    ("select * from invoices where rownum <= 10", false, &[Some(10)]),
    ("select * from gl_entries fetch first 10 percent rows only", false, &[None]),
    ("select * from invoices order by amount desc fetch first 5 rows with ties", false, &[None]),
    // FETCH FIRST: (1000) is its number, never one; an expression a limit of no known size; FIRST ROW is one row
    ("select * from invoices fetch first (1000) rows only", false, &[Some(1000)]),
    ("select * from invoices order by id offset 10 rows fetch next (5 * 2) rows only", false, &[None]),
    ("select * from invoices fetch first (1000) rows only some nonsense ((", false, &[Some(1000)]),
    ("select * from invoices order by id fetch first row only", false, &[Some(1)]),
    ("select * from invoices order by id offset 5 rows fetch next rows only", false, &[Some(1)]),
    ("select * from invoices fetch first row only some nonsense ((", false, &[Some(1)]),
    // locking goes as written
    ("select * from invoices where id = 1 for update", false, &[]),
    ("select * from invoices for update nowait", false, &[]),
    // ROWNUM under an OR bounds nothing; AND-ed, or an OR in brackets beside it, it does
    ("select * from invoices where rownum <= 5 or status = 'OPEN'", true, &[]),
    ("select * from invoices where status = 'OPEN' or rownum < 3", true, &[]),
    ("select * from invoices where rownum <= 5 and (status = 'OPEN' or status = 'LATE')", false, &[Some(5)]),
    ("select * from invoices where rownum <= 5 or status = 'OPEN' some nonsense ((", true, &[]),
    ("select * from invoices where rownum <= 5 and status = 'OPEN' some nonsense ((", false, &[Some(5)]),
    ("select * from t where rownum <= 10 and x = 1", false, &[Some(10)]),
    ("select * from t where (rownum <= 5)", false, &[Some(5)]),
    ("select * from t where rownum <= 5 or x = 1", true, &[]),
    // compared with a column it bounds nothing; a number on either side does
    ("select * from invoices where x = rownum", true, &[]),
    ("select * from invoices where 10 >= rownum", false, &[Some(10)]),
    // against an expression: a limit of its own, size unknown (10 * 1000 lets 10 000 rows through, never 10)
    ("select * from t where rownum <= 10 * 1000", false, &[None]),
];

#[test]
fn a_querys_own_limit() {
    for &(sql, limitable, limits) in LIMITS {
        let c = classify(sql, OR);
        assert_eq!((c.limitable, c.limits.as_slice()), (limitable, limits), "{sql}");
        // a query with no limit of its own counts as unlimited
        assert_eq!(c.unlimited, usize::from(limits.is_empty()), "{sql}");
    }
    // read by its words, an expression is never its first number
    assert!(!classify("select * from t where rownum <= 10 * 1000 some nonsense ((", OR).limits.contains(&Some(10)));
    // Oracle's own limit reads the same, parsed or not
    for sql in ["select * from invoices where rownum <= 10", "select * from t where rownum <= 5 or x = 1", "select * from invoices fetch first row only"] {
        let want = classify(sql, OR).limits;
        both_paths(sql, OR, |c| assert_eq!(c.limits, want, "{sql}"));
    }
    let c = classify("select * from invoices where status = 'OPEN' order by issued_on desc", OR);
    assert!(c.limitable && c.ordered);
    assert!(!classify("select * from invoices", OR).ordered);
}

#[test]
fn end_stops_before_the_semicolon_and_trailing_comments() {
    for (text, want) in [
        ("select * from invoices order by id;", "select * from invoices order by id"),
        ("select * from invoices -- open ones later\n", "select * from invoices"),
        ("select * from invoices; /* done */\n", "select * from invoices"),
        ("\n\nselect 1 from dual;  -- note\n", "\n\nselect 1 from dual"),
    ] {
        assert_eq!(&text[..classify(text, OR).end], want, "{text:?}");
    }
}

/// Across a script, the one unit that answers with rows takes the row limit, at its own end; two, a limited one, a
/// WITH FUNCTION or a locking one: none does
#[test]
fn the_one_select_in_a_script_takes_the_row_limit() {
    let block = "begin\n  pkg_month_end.preview_close(p_period => '2026-11');\nend;\n/\n";
    for (text, at, end, ordered) in [
        // the limit goes before the ;
        (format!("{block}select * from month_end_preview order by account;\n"), 1, "order by account", true),
        // a write after it doesn't return rows: the select still takes it, at the select's end, not the run's
        ("select * from invoices where status = 'OPEN';\nupdate invoices set status = 'LATE' where id = 7".to_string(), 0, "where status = 'OPEN'", false),
        ("insert into audit_log (note) values ('looked');\nselect * from invoices".to_string(), 1, "from invoices", false),
        ("begin null; end;\n/\nselect * from invoices order by id".to_string(), 1, "order by id", true),
        ("set serveroutput on\nselect * from t".to_string(), 1, "from t", false),
        ("select * from t".to_string(), 0, "from t", false),
    ] {
        let (units, c) = script::<OraUnit>(&text);
        assert!(c.limitable, "{text}");
        assert_eq!(c.limit_at, Some(at), "{text}");
        assert_eq!(c.ordered, ordered, "{text}");
        assert!(text[..c.end].ends_with(end), "{text}");
        // the run's end is the unit's own end, counted from the unit's start
        assert_eq!(c.end, units[at].range.start + units[at].end, "{text}");
    }
    for text in [
        "select 1 from dual;\nbegin null; end;\n/\nselect 2 from dual",
        "select 1 from dual; select 2 from dual",
        "begin null; end;\n/\nselect * from invoices fetch first 5 rows only",
        "begin null; end;\n/\nwith function twice(n number) return number is begin return n * 2; end;\nselect twice(id) from invoices",
        "begin null; end;\n/\nselect * from invoices where id = 1 for update",
    ] {
        let (_, c) = script::<OraUnit>(text);
        assert!(!c.limitable && c.limit_at.is_none(), "{text}");
    }
    assert_eq!(classify("begin null; end;\n/\nselect * from invoices fetch first 5 rows only", OR).limits, [Some(5)]);
    // the run's reading is classify's
    let text = "begin null; end;\n/\nselect * from invoices order by id";
    let (_, c) = script::<OraUnit>(text);
    let whole = classify(text, OR);
    assert_eq!((whole.limitable, whole.ordered, whole.end, whole.count, whole.names()), (c.limitable, c.ordered, c.end, c.count, c.names()));
    // nothing at all
    let (units, c) = script::<OraUnit>("");
    assert!(units.is_empty() && c.limit_at.is_none());
    assert_eq!(c.count, 0);
}

// ---------- OraUnit: the script's pieces, where they sit and what they are ----------

#[test]
fn units_of_a_mixed_script() {
    let sel = "select 'Café' as name from dual";
    let block = "begin\n  dbms_output.put_line('héllo; there');\nend;";
    let proc = "create or replace procedure rebuild_aging as\nbegin\n  delete from aging;\nend;";
    let exec = "exec rebuild_aging";
    let label = "<<outer>>\nbegin\n  null;\nend;";
    let with_fn = "with function twice(n number) return number is begin return n * 2; end;\nselect twice(id) from invoices";
    let text = format!("{sel};\n{block}\n/\n{proc}\n/\n{exec}\n{label}\n/\n{with_fn};\n");
    let (units, c) = script::<OraUnit>(&text);
    let texts: Vec<&str> = units.iter().map(|u| &text[u.range.clone()]).collect();
    assert_eq!(texts, [sel, block, proc, exec, label, with_fn]);
    assert_eq!(units.iter().map(flavor).collect::<Vec<_>>(), ["sql", "block", "module", "exec", "block", "with plsql"]);
    assert_eq!(units.iter().map(|u| u.by_slash).collect::<Vec<_>>(), [false, true, true, false, true, false]);
    // what can change the session: every PL/SQL flavor, not the plain select
    assert_eq!(units.iter().map(|u| u.state).collect::<Vec<_>>(), [false, true, true, true, true, true]);
    assert_eq!(exec_call(&text, &units[3]), Some("rebuild_aging"));
    assert_eq!(split(&text, OR), texts);
    // each unit's own reading
    let s = read_of(&c, 0);
    assert!(takes_limit(s) && s.rows && s.kinds.is_empty());
    assert_eq!(units[0].end, sel.len());
    let names = |i: usize| read_of(&c, i).kinds.iter().map(|k| k.name()).collect::<Vec<_>>();
    assert_eq!(names(1), ["PL/SQL block"]);
    assert!(!read_of(&c, 1).rows);
    assert_eq!(names(2), ["CREATE"]);
    assert_eq!(names(3), ["PL/SQL block"]);
    assert_eq!(names(4), ["PL/SQL block"]);
    assert!(read_of(&c, 5).rows && !takes_limit(read_of(&c, 5)));
    assert!(names(5).contains(&"PL/SQL block"));
}

#[test]
fn where_each_unit_ends() {
    // a SQL unit's ; isn't in its range, a CALL's neither (it's SQL to Oracle)
    let text = "select 1 from dual;\nupdate invoices set status = 'PAID' where id = 7 ;";
    let us = units(text);
    assert!(us.iter().all(|u| u.flavor == OraFlavor::Sql && !u.by_slash));
    assert_eq!(&text[us[0].range.end..us[0].range.end + 1], ";");
    assert_eq!(&text[us[1].range.clone()], "update invoices set status = 'PAID' where id = 7");
    let text = "call pkg_month_end.preview_close('2026-11');\nselect 1 from dual";
    let us = units(text);
    assert_eq!((us.len(), &us[0].flavor), (2, &OraFlavor::Call));
    assert_eq!(&text[us[0].range.clone()], "call pkg_month_end.preview_close('2026-11')");
    // a block keeps its end; ; a unit nothing closed ran to the end of the text
    let text = "declare\n  n number := 0;\nbegin\n  n := 1;\nend;\n/\ncreate or replace package pkg_month_end as\n  procedure preview_close(p_period varchar2);\nend pkg_month_end;";
    let us = units(text);
    assert_eq!(us.iter().map(|u| (flavor(u), u.by_slash)).collect::<Vec<_>>(), [("block", true), ("module", false)]);
    assert!(text[us[0].range.clone()].ends_with("end;") && text[us[1].range.clone()].ends_with("end pkg_month_end;"));
    // a / ended SQL unit keeps its comment in its range (trimmed of whitespace only); its own end is before it
    let text = "select 1 from dual -- the note\n/\n\n";
    let us = units(text);
    assert_eq!((us.len(), us[0].by_slash), (1, true));
    let piece = &text[us[0].range.clone()];
    assert_eq!(piece, "select 1 from dual -- the note");
    assert_eq!(&piece[..us[0].end], "select 1 from dual");
    // WITH FUNCTION is PL/SQL, the query's ; after it isn't sent
    let text = "with function f(x number) return number is begin return x; end; select f(1) from dual";
    let (us, c) = script::<OraUnit>(text);
    assert_eq!((us.len(), &us[0].flavor, us[0].state), (1, &OraFlavor::WithPlsql, true));
    assert_eq!(&text[us[0].range.clone()], text);
    assert!(c.last_is_query && !c.limitable);
    let text = "with function f(x number) return number is begin return x; end;\nselect f(1) from dual;";
    assert_eq!(&text[units(text)[0].range.clone()], text.trim_end_matches(';'));
    for text in ["with function (a, b) as (select 1, 2 from dual) select * from function", "with function as (select 1 as a from dual) select a from function"]
    {
        let us = units(text);
        assert_eq!((us.len(), &us[0].flavor, us[0].state), (1, &OraFlavor::Sql, false), "{text}");
    }
}

#[test]
fn every_units_range_round_trips() {
    for text in [
        "select 'naïve; ok' from dual; select q'[a;b]' from dual",
        "begin\n  dbms_output.put_line('Ünïcode');\nend;\n/\nselect '日本' from dual\n/\n",
        "EXECUTE pkg_month_end.preview_close('2026-11')\nselect 1 from dual;",
        "\n\n  select 1 from dual;;\n/\n;  \n",
    ] {
        let us = units(text);
        let pieces: Vec<&str> = us.iter().map(|u| &text[u.range.clone()]).collect();
        assert!(!pieces.is_empty() && pieces.iter().all(|p| *p == p.trim() && !p.is_empty()), "{text}");
        assert_eq!(split(text, OR), pieces, "{text}");
        // in order, never overlapping
        assert!(us.windows(2).all(|w| w[0].range.end <= w[1].range.start), "{text}");
    }
    assert!(units("  \n/\n;").is_empty());
}

#[test]
fn exec_call_and_what_can_change_the_session() {
    let text = "exec p(1)";
    assert_eq!(exec_call(text, &units(text)[0]), Some("p(1)"));
    // after another statement, as EXECUTE with a ; : the call's range is in the whole text, the ; not in it
    let text = "select 1 from dual;\nEXECUTE pkg_month_end.preview_close('2026-11');\nselect 2 from dual";
    let us = units(text);
    assert_eq!(us.len(), 3);
    assert_eq!(exec_call(text, &us[1]), Some("pkg_month_end.preview_close('2026-11')"));
    assert_eq!(units("call p(1)")[0].flavor, OraFlavor::Call);
    let text = "begin null; end;\n/\n\
                declare n number; begin n := 1; end;\n/\n\
                exec p(1)\n\
                alter session set nls_date_format = 'YYYY';\n\
                set role all;\n\
                select 1 from dual;\n\
                insert into t values (1);\n\
                update t set a = 2 where id = 1;\n\
                call p(2)";
    let got: Vec<(&str, bool)> = units(text).iter().map(|u| (&text[u.range.clone()], u.state)).collect();
    assert_eq!(
        got,
        [
            ("begin null; end;", true),
            ("declare n number; begin n := 1; end;", true),
            ("exec p(1)", true),
            ("alter session set nls_date_format = 'YYYY'", true),
            ("set role all", true),
            ("select 1 from dual", false),
            ("insert into t values (1)", false),
            ("update t set a = 2 where id = 1", false),
            ("call p(2)", true),
        ]
    );
}

// ---------- statement_at: the piece ⌘↵ runs ----------

#[test]
fn statement_at_picks_the_piece_under_the_cursor() {
    let first = "select 'Café ☕' as name from dual";
    let block = "begin\n  null;\nend;";
    let last = "select 2 from dual";
    let text = format!("{first};\n{block}\n/\n{last}");
    assert_eq!(statement_at(&text, u16("select 'Café ☕' as"), OR), Some((0, u16(first))));
    let start = u16(&format!("{first};\n"));
    assert_eq!(statement_at(&text, start + u16("begin\n  nu"), OR), Some((start, start + u16(block))));
    let start = u16(&format!("{first};\n{block}\n/\n"));
    assert_eq!(statement_at(&text, u16(&text), OR), Some((start, start + u16(last))));
    // 🦫 is 4 bytes and 2 UTF-16 units, é 2 bytes and 1 unit
    let text = "select '🦫 é' from dual; select 2 from dual";
    let start = u16("select '🦫 é' from dual; ");
    assert_eq!(statement_at(text, start + u16("select 2"), OR), Some((start, u16(text))));
    // nothing to run
    assert_eq!(statement_at("", 0, OR), None);
    assert_eq!(statement_at("  \n/\n", 1, OR), None);
    // on the line after a SQL*Plus command: the select
    for text in ["set serveroutput on\nselect * from t;", "prompt hi\nselect * from t;"] {
        let line2 = u16(&text[..text.find('\n').unwrap() + 1]);
        for at in [line2, line2 + u16("select *"), u16(text)] {
            assert_eq!(statement_at(text, at, OR), Some((line2, line2 + u16("select * from t"))), "{text} at {at}");
        }
    }
}

#[test]
fn statement_at_in_the_gap() {
    // column 0 of line 2, before the select's indent: the select; right after the ; on line 1: the delete
    let text = "delete from t where id=1;\n  select 2 from dual";
    assert_eq!(statement_at(text, u16("delete from t where id=1;\n"), OR), Some((u16("delete from t where id=1;\n  "), u16(text))));
    assert_eq!(statement_at(text, u16("delete from t where id=1;"), OR), Some((0, u16("delete from t where id=1"))));
    // a blank line between: the next
    let text = "select 1 from dual;\n\nselect 2 from dual";
    assert_eq!(statement_at(text, u16("select 1 from dual;\n"), OR), Some((u16("select 1 from dual;\n\n"), u16(text))));
    // on the / line: the one it ends; the blank line after it: the next
    let text = "select 1 from dual\n/\n\nselect 2 from dual";
    let first = Some((0, u16("select 1 from dual")));
    assert_eq!(statement_at(text, u16("select 1 from dual\n"), OR), first);
    assert_eq!(statement_at(text, u16("select 1 from dual\n/"), OR), first);
    assert_eq!(statement_at(text, u16("select 1 from dual\n/\n"), OR), Some((u16("select 1 from dual\n/\n\n"), u16(text))));
    // a block, its / line, then a select indented on the next line: from that line's start, the select
    let block = "begin\n  null;\nend;";
    let text = format!("{block}\n/\n    select 2 from dual");
    assert_eq!(statement_at(&text, u16(&format!("{block}\n/\n")), OR), Some((u16(&format!("{block}\n/\n    ")), u16(&text))));
    assert_eq!(statement_at(&text, u16(&format!("{block}\n/")), OR), Some((0, u16(block))));
}

/// Import's batch on Oracle: INSERT ALL … SELECT 1 FROM DUAL writes rows (INSERT), readable, no query's rows
#[test]
fn oracle_insert_all_reads_as_insert() {
    let c = classify("insert all into \"HR\".\"T\" (\"A\") values (1) into \"HR\".\"T\" (\"A\") values (2) select 1 from dual;", OR);
    assert_eq!(c.names(), ["INSERT"]);
    assert!(!c.unreadable);
}

// ---------- statement_spans: every piece's span, for the editor's play buttons ----------

#[test]
fn statement_spans_keep_a_plsql_block_whole() {
    let first = "select 'Café ☕' as name from dual";
    let block = "begin\n  update t set a = 1;\n  delete from u;\nend;";
    let last = "select 2 from dual";
    let text = format!("{first};\n{block}\n/\n{last}\n/\n");
    let b = u16(&format!("{first};\n"));
    let l = u16(&format!("{first};\n{block}\n/\n"));
    // the block's inner semicolons cut nothing: one span, its end; included
    assert_eq!(statement_spans(&text, OR), [(0, u16(first), 0), (b, b + u16(block), b), (l, l + u16(last), l)]);
    shared::spans_agree(&text, OR);
}

#[test]
fn statement_spans_cut_at_slash_lines() {
    let text = "select 1 from dual\n/\nselect 2 from dual\n/";
    let second = u16("select 1 from dual\n/\n");
    assert_eq!(statement_spans(text, OR), [(0, u16("select 1 from dual"), 0), (second, second + u16("select 2 from dual"), second)]);
    // a / inside a string or a block comment cuts nothing
    for text in ["select 'a\n/\nb' from dual", "select 1 /*\n/\n*/ from dual"] {
        assert_eq!(statement_spans(text, OR), [(0, u16(text), 0)], "{text:?}");
    }
    for text in [
        "select 1 from dual\n/\n/\n\nselect 2 from dual;",
        "set serveroutput on\nbegin\n  null;\nend;\n/\nselect * from t;",
        "create or replace procedure p as\nbegin\n  delete from t;\nend;\n/\n-- then\nexec p",
    ] {
        shared::spans_agree(text, OR);
    }
    // / lines alone: nothing to run
    for text in ["", "  \n/\n", "  \n/\n;", "\n/\n/\n"] {
        assert!(statement_spans(text, OR).is_empty(), "{text:?}: {:?}", statement_spans(text, OR));
    }
}

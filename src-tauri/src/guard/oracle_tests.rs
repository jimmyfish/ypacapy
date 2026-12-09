//! guard/oracle.rs's tests: a script cut at a / alone on its line and at ; outside PL/SQL, Oracle's own kinds (PL/SQL
//! block, MERGE, PURGE, FLASHBACK), and the row limit read from fetch first, offset … fetch next and rownum. All through
//! the shared `split` and `classify` the console and the run call, and the `oracle_units` both fold over
//! (`oracle_fold`); then `statement_at`, the piece ⌘↵ runs, in the app's UTF-16 offsets.

use std::collections::BTreeSet;

use super::oracle::oracle_fold;
use super::{classify, is_query, oracle_units, split, statement_at, writes, OraFlavor, OraUnit};
use crate::conns::Engine;

const OR: Engine = Engine::Oracle;

fn kinds(sql: &str) -> Vec<&'static str> {
    classify(sql, OR).names()
}

/// The kinds as a set, where their order isn't the point
fn kind_set(sql: &str) -> BTreeSet<&'static str> {
    kinds(sql).into_iter().collect()
}

fn set(v: &[&'static str]) -> BTreeSet<&'static str> {
    v.iter().copied().collect()
}

// ---------- split ----------

#[test]
fn a_semicolon_ends_a_sql_statement_and_is_dropped() {
    assert_eq!(split("select 1 from dual; select 2 from dual", OR), ["select 1 from dual", "select 2 from dual"]);
    assert_eq!(split("select 1 from dual;\nselect 2 from dual;\n", OR), ["select 1 from dual", "select 2 from dual"]);
    assert_eq!(split("update invoices set status = 'PAID' where id = 7;", OR), ["update invoices set status = 'PAID' where id = 7"]);
}

#[test]
fn a_slash_alone_on_its_line_ends_a_statement() {
    assert_eq!(split("select 1 from dual\n/\nselect 2 from dual", OR), ["select 1 from dual", "select 2 from dual"]);
    // spaces around it still leave it alone on its line
    assert_eq!(split("select 1 from dual\n   /   \nselect 2 from dual", OR), ["select 1 from dual", "select 2 from dual"]);
    // a / closing the last statement leaves nothing after it
    assert_eq!(split("select 1 from dual\n/\n", OR), ["select 1 from dual"]);
}

#[test]
fn a_plsql_block_keeps_its_inner_semicolons_and_its_end() {
    let block = "begin\n  dbms_output.put_line('Period 2026-11');\n  pkg_month_end.preview_close(p_period => '2026-11');\nend;";
    let script = format!("{block}\n/\nselect account, debit, credit from month_end_preview order by account");
    assert_eq!(split(&script, OR), [block, "select account, debit, credit from month_end_preview order by account"]);
    // declare … begin … end, upper case, no / after it: it runs to the end of the text
    let declare = "DECLARE\n  n NUMBER := 0;\nBEGIN\n  SELECT count(*) INTO n FROM invoices;\n  dbms_output.put_line(n);\nEND;";
    assert_eq!(split(declare, OR), [declare]);
    // a block is cut only by a / line, so a select right after its end; stays in the same piece
    let joined = "begin null; end;\nselect 1 from dual";
    assert_eq!(split(joined, OR), [joined]);
}

#[test]
fn stored_units_keep_their_body_whole() {
    let proc = "create or replace procedure rebuild_aging as\nbegin\n  delete from aging;\n  insert into aging select * from v_aging;\nend;";
    let body = "CREATE OR REPLACE PACKAGE BODY pkg_month_end AS\n  PROCEDURE preview_close(p_period VARCHAR2) IS\n  BEGIN\n    dbms_output.put_line(p_period);\n  END;\nEND pkg_month_end;";
    let func = "create function fn_net_amount(p_id number) return number is\n  v number;\nbegin\n  select amount into v from invoices where id = p_id;\n  return v;\nend;";
    let trig = "create or replace trigger invoices_bi before insert on invoices for each row\nbegin\n  :new.id := invoices_seq.nextval;\nend;";
    let spec = "create or replace package pkg_month_end as\n  procedure preview_close(p_period varchar2);\nend;";
    let tbody = "create or replace type body money_t as\n  member function total return number is begin return amount; end;\nend;";
    let script = format!("{proc}\n/\n{body}\n/\n{func}\n/\n{trig}\n/\n{spec}\n/\n{tbody}\n/\nselect 1 from dual;");
    assert_eq!(split(&script, OR), [proc, body, func, trig, spec, tbody, "select 1 from dual"]);
}

#[test]
fn strings_quoted_names_and_comments_never_split() {
    assert_eq!(split("select 'it''s; fine' from dual; select 2 from dual", OR), ["select 'it''s; fine' from dual", "select 2 from dual"]);
    assert_eq!(split("select q'[a;b]' from dual; select 2 from dual", OR), ["select q'[a;b]' from dual", "select 2 from dual"]);
    assert_eq!(split("select q'{it's; here}' as x from dual", OR), ["select q'{it's; here}' as x from dual"]);
    assert_eq!(split("select \"a;b\" from t; select 2 from dual", OR), ["select \"a;b\" from t", "select 2 from dual"]);
    assert_eq!(split("select 1 -- not; here\n from dual; select 2 /* nor; here */ from dual", OR), ["select 1 -- not; here\n from dual", "select 2 /* nor; here */ from dual"]);
    // a / alone on a line inside a string or a block comment is part of it
    assert_eq!(split("select 'a\n/\nb' from dual", OR).len(), 1);
    assert_eq!(split("select 1 /*\n/\n*/ from dual", OR).len(), 1);
    // a ; in a block's string doesn't end the block either
    let block = "begin\n  dbms_output.put_line('a; b');\nend;";
    assert_eq!(split(&format!("{block}\n/\nselect 1 from dual"), OR), [block, "select 1 from dual"]);
}

#[test]
fn a_slash_in_an_expression_is_division() {
    assert_eq!(split("select 10 / 2 from dual", OR), ["select 10 / 2 from dual"]);
    assert_eq!(split("select amount\n  / 100 as units from invoices", OR), ["select amount\n  / 100 as units from invoices"]);
    assert_eq!(split("select a /\n b from t", OR).len(), 1);
}

#[test]
fn empty_pieces_are_dropped() {
    assert_eq!(split("select 1 from dual;;\n/\n;  \n", OR), ["select 1 from dual"]);
    assert_eq!(split("\n/\n/\nselect 1 from dual\n/\n/\n", OR), ["select 1 from dual"]);
    assert!(split("  \n/\n;", OR).is_empty());
}

// ---------- kinds ----------

#[test]
fn plsql_runs_as_a_block_the_guard_cant_see_into() {
    for s in [
        "begin pkg_month_end.preview_close(p_period => '2026-11'); end;",
        "BEGIN NULL; END;",
        "declare n number; begin n := 1; end;",
        "call pkg_month_end.preview_close('2026-11')",
        "exec rebuild_aging",
        "EXEC rebuild_aging;",
        "execute pkg_month_end.preview_close('2026-11')",
        "-- month end\nbegin rebuild_aging; end;",
    ] {
        assert_eq!(kinds(s), ["PL/SQL block"], "{s}");
    }
    // the SQL Server EXEC never shows on Oracle
    assert!(!kinds("exec rebuild_aging").contains(&"EXEC"));
}

#[test]
fn a_write_inside_a_block_asks_as_itself_too() {
    // the block runs whatever it holds, and what the guard can read in it asks as well: a connection guarding DELETE
    // is asked about a block that deletes
    assert_eq!(kind_set("begin delete from invoices where id = 1; end;"), set(&["PL/SQL block", "DELETE"]));
    assert_eq!(kind_set("BEGIN\n  DELETE FROM invoices WHERE id = 1;\nEND;"), set(&["PL/SQL block", "DELETE"]));
    // dynamic SQL stays unread, but a DROP written beside it is seen
    let k = kind_set("begin execute immediate 'x'; drop table t; end;");
    assert!(k.contains("PL/SQL block"), "{k:?}");
    assert!(k.contains("DROP"), "{k:?}");
    // a bare procedure call holds nothing to read: the block only
    assert_eq!(kinds("exec p"), ["PL/SQL block"]);
    // stored code runs none of its body when it's created
    assert_eq!(kinds("create procedure p as begin delete from t; end;"), ["CREATE"]);
}

#[test]
fn oracle_statements_by_kind() {
    let merge = "merge into invoices i using (select id, status from invoice_updates) s on (i.id = s.id)\n\
                 when matched then update set i.status = s.status\n\
                 when not matched then insert (id, status) values (s.id, s.status)";
    // MERGE plus what its WHEN clauses do: whoever guards INSERT or UPDATE is asked too
    assert_eq!(kind_set(merge), set(&["MERGE", "INSERT", "UPDATE"]));
    assert_eq!(kinds("purge table invoices"), ["PURGE"]);
    assert_eq!(kinds("PURGE RECYCLEBIN"), ["PURGE"]);
    assert_eq!(kinds("purge dba_recyclebin"), ["PURGE"]);
    assert_eq!(kinds("flashback table invoices to before drop"), ["FLASHBACK"]);
    assert_eq!(kinds("FLASHBACK TABLE finance.invoices TO BEFORE DROP RENAME TO invoices_old"), ["FLASHBACK"]);
    // creating a stored unit doesn't run its body
    assert_eq!(kinds("create or replace procedure rebuild_aging as begin delete from aging; end;"), ["CREATE"]);
    assert_eq!(kinds("create or replace package body pkg_month_end as procedure p is begin delete from aging; end; end;"), ["CREATE"]);
    assert_eq!(kinds("create or replace trigger invoices_bi before insert on invoices for each row begin :new.id := invoices_seq.nextval; end;"), ["CREATE"]);
}

#[test]
fn plain_sql_reads_as_usual() {
    assert_eq!(kinds("insert into invoices (id, invoice_no) values (1, 'INV-1')"), ["INSERT"]);
    assert_eq!(kinds("update invoices set status = 'PAID' where id = 1"), ["UPDATE"]);
    assert_eq!(kinds("delete from invoices where id = 1"), ["DELETE"]);
    assert_eq!(kinds("alter table invoices add (note varchar2(200))"), ["ALTER"]);
    assert_eq!(kinds("drop table invoices purge"), ["DROP"]);
    assert_eq!(kinds("truncate table gl_entries"), ["TRUNCATE"]);
    assert_eq!(kinds("create table t (id number(10) primary key)"), ["CREATE"]);
    assert_eq!(kinds("create sequence invoices_seq start with 1000"), ["CREATE"]);
    assert_eq!(kinds("grant select on invoices to hr"), ["GRANT"]);
    assert_eq!(kinds("revoke select on invoices from hr"), ["REVOKE"]);
    assert!(writes("delete from invoices where id = 1", OR));
    assert!(!writes("select * from invoices", OR));
}

#[test]
fn update_without_where_changes_every_row() {
    assert!(classify("update invoices set status = 'OPEN'", OR).update_all);
    assert!(!classify("update invoices set status = 'OPEN' where id = 3", OR).update_all);
    assert!(classify("select 1 from dual;\nupdate gl_entries set posted = 1;", OR).update_all);
}

#[test]
fn reads_ask_nothing_and_answer_with_rows() {
    for q in [
        "select * from invoices",
        "SELECT sysdate FROM dual",
        "with o as (select * from invoices where status = 'OPEN') select count(*) from o",
        "select i.id, v.name from invoices i join vendors v on v.id = i.vendor_id where i.status = 'OPEN' order by i.issued_on desc;",
        "select level as n from dual connect by level <= 10",
    ] {
        let c = classify(q, OR);
        assert!(c.kinds.is_empty(), "{q}: {:?}", c.names());
        assert!(c.last_is_query, "{q}");
        assert!(is_query(q, OR), "{q}");
        assert!(!c.unreadable, "{q}");
    }
    assert!(!classify("update invoices set status = 'OPEN' where id = 3", OR).last_is_query);
    assert!(!classify("begin null; end;", OR).last_is_query);
}

#[test]
fn a_script_counts_each_statement() {
    let text = "begin dbms_output.put_line('hi'); end;\n/\nselect 1 from dual";
    let c = classify(text, OR);
    assert_eq!(c.count, 2);
    assert_eq!(c.names(), ["PL/SQL block"]);
    assert!(c.last_is_query);
    // the select is the one piece with rows: it takes the row limit, at its own end in the whole text
    assert!(c.limitable);
    assert_eq!(c.end, text.len());
    let c = classify("insert into t values (1);\nmerge into t using dual on (1 = 1) when matched then update set a = 1;\npurge recyclebin", OR);
    assert_eq!(c.count, 3);
    assert_eq!(c.names().into_iter().collect::<BTreeSet<_>>(), set(&["INSERT", "UPDATE", "MERGE", "PURGE"]));
}

// ---------- the row limit ----------

#[test]
fn one_plain_select_takes_the_row_limit() {
    let c = classify("select * from invoices", OR);
    assert!(c.limitable && !c.ordered);
    assert!(c.limits.is_empty());
    assert_eq!(c.unlimited, 1);
    let c = classify("select * from invoices where status = 'OPEN' order by issued_on desc", OR);
    assert!(c.limitable && c.ordered);
    let c = classify("with o as (select * from invoices) select * from o", OR);
    assert!(c.limitable);
}

#[test]
fn a_limit_of_its_own_is_kept() {
    let c = classify("select * from vendor_notes order by id fetch first 5 rows only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    let c = classify("select * from invoices order by id offset 10 rows fetch next 5 rows only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    let c = classify("select * from invoices where rownum <= 10", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(10)]);
    let c = classify("select * from gl_entries fetch first 10 percent rows only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [None]);
}

#[test]
fn locking_and_several_queries_go_as_written() {
    assert!(!classify("select * from invoices where id = 1 for update", OR).limitable);
    assert!(!classify("select * from invoices for update nowait", OR).limitable);
    let c = classify("select 1 from dual; select 2 from dual", OR);
    assert_eq!(c.count, 2);
    assert!(!c.limitable);
}

#[test]
fn end_stops_before_the_semicolon_and_trailing_comments() {
    let text = "select * from invoices order by id;";
    let c = classify(text, OR);
    assert_eq!(&text[..c.end], "select * from invoices order by id");
    let text = "select * from invoices -- open ones later\n";
    assert_eq!(&text[..classify(text, OR).end], "select * from invoices");
    let text = "select * from invoices; /* done */\n";
    assert_eq!(&text[..classify(text, OR).end], "select * from invoices");
    let text = "\n\nselect 1 from dual;  -- note\n";
    assert_eq!(&text[..classify(text, OR).end], "\n\nselect 1 from dual");
}

#[test]
fn a_with_ties_or_percent_fetch_bounds_nothing() {
    let c = classify("select * from invoices order by amount desc fetch first 5 rows with ties", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [None]);
}

// ---------- the row limit across a script ----------

#[test]
fn the_one_select_in_a_script_takes_the_row_limit() {
    // a block, then a select ended by its ; : the limit goes before the ;
    let text = "begin\n  pkg_month_end.preview_close(p_period => '2026-11');\nend;\n/\nselect * from month_end_preview order by account;\n";
    let c = classify(text, OR);
    assert!(c.limitable);
    assert!(c.ordered);
    assert_eq!(c.end, text.rfind(';').unwrap());
    assert!(text[..c.end].ends_with("order by account"));
    // a write after it doesn't return rows: the select still takes it, at the select's end, not the run's
    let text = "select * from invoices where status = 'OPEN';\nupdate invoices set status = 'LATE' where id = 7";
    let c = classify(text, OR);
    assert!(c.limitable);
    assert!(!c.ordered);
    assert_eq!(&text[..c.end], "select * from invoices where status = 'OPEN'");
    // a write before it
    let text = "insert into audit_log (note) values ('looked');\nselect * from invoices";
    let c = classify(text, OR);
    assert!(c.limitable);
    assert_eq!(c.end, text.len());
}

#[test]
fn a_script_with_two_selects_or_a_limited_one_goes_as_written() {
    // two pieces with rows: neither takes the limit
    let c = classify("select 1 from dual;\nbegin null; end;\n/\nselect 2 from dual", OR);
    assert!(!c.limitable);
    // the one select has a limit of its own
    let c = classify("begin null; end;\n/\nselect * from invoices fetch first 5 rows only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    // a WITH FUNCTION query never takes it
    let c = classify("begin null; end;\n/\nwith function twice(n number) return number is begin return n * 2; end;\nselect twice(id) from invoices", OR);
    assert!(!c.limitable);
    // a locking select doesn't either
    let c = classify("begin null; end;\n/\nselect * from invoices where id = 1 for update", OR);
    assert!(!c.limitable);
}

// ---------- ROWNUM that isn't a limit ----------

#[test]
fn rownum_under_an_or_is_no_limit() {
    // parsed: rownum <= 5 OR anything lets every OPEN row through
    let c = classify("select * from invoices where rownum <= 5 or status = 'OPEN'", OR);
    assert!(c.limitable);
    assert!(c.limits.is_empty(), "{:?}", c.limits);
    assert_eq!(c.unlimited, 1);
    let c = classify("select * from invoices where status = 'OPEN' or rownum < 3", OR);
    assert!(c.limitable);
    assert!(c.limits.is_empty(), "{:?}", c.limits);
    // an OR inside parentheses, AND-ed with rownum: rownum still bounds it
    let c = classify("select * from invoices where rownum <= 5 and (status = 'OPEN' or status = 'LATE')", OR);
    assert_eq!(c.limits, [Some(5)]);
    assert!(!c.limitable);
}

#[test]
fn rownum_under_an_or_is_no_limit_in_text_that_doesnt_parse() {
    // read by its words: the same rules
    let c = classify("select * from invoices where rownum <= 5 or status = 'OPEN' some nonsense ((", OR);
    assert!(c.limits.is_empty(), "{:?}", c.limits);
    assert_eq!(c.unlimited, 1);
    // an AND-ed rownum is read there too
    let c = classify("select * from invoices where rownum <= 5 and status = 'OPEN' some nonsense ((", OR);
    assert_eq!(c.limits, [Some(5)]);
}

#[test]
fn rownum_compared_with_a_column_is_no_limit() {
    let c = classify("select * from invoices where x = rownum", OR);
    assert!(c.limitable);
    assert!(c.limits.is_empty(), "{:?}", c.limits);
    // a number on either side still is
    assert_eq!(classify("select * from invoices where 10 >= rownum", OR).limits, [Some(10)]);
}

#[test]
fn rownum_against_an_expression_is_a_limit_of_no_known_size() {
    // rownum <= 10 * 1000 lets 10 000 rows through, never 10: a limit of its own, size unknown (as fetch first (5 * 2))
    let c = classify("select * from t where rownum <= 10 * 1000", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [None]);
    // read by its words, the same
    let c = classify("select * from t where rownum <= 10 * 1000 some nonsense ((", OR);
    assert!(!c.limits.contains(&Some(10)), "{:?}", c.limits);
}

#[test]
fn rownum_beside_an_and_or_in_brackets_still_bounds() {
    let c = classify("select * from t where rownum <= 10 and x = 1", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(10)]);
    let c = classify("select * from t where (rownum <= 5)", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    // under an OR it bounds nothing
    let c = classify("select * from t where rownum <= 5 or x = 1", OR);
    assert!(c.limitable);
    assert!(c.limits.is_empty(), "{:?}", c.limits);
    assert_eq!(c.unlimited, 1);
}

// ---------- oracle_units: the script's pieces, where they sit and what they are ----------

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

fn is_exec(u: &OraUnit) -> bool {
    matches!(u.flavor, OraFlavor::Exec { .. })
}

/// EXEC's procedure call, as the text it covers. The one place that knows where OraUnit keeps it.
fn exec_call<'a>(text: &'a str, u: &OraUnit) -> Option<&'a str> {
    match &u.flavor {
        OraFlavor::Exec { call } => call.clone().map(|r| &text[r]),
        _ => None,
    }
}

#[test]
fn units_of_a_mixed_script() {
    let sel = "select 'Café' as name from dual";
    let block = "begin\n  dbms_output.put_line('héllo; there');\nend;";
    let proc = "create or replace procedure rebuild_aging as\nbegin\n  delete from aging;\nend;";
    let exec = "exec rebuild_aging";
    let label = "<<outer>>\nbegin\n  null;\nend;";
    let with_fn = "with function twice(n number) return number is begin return n * 2; end;\nselect twice(id) from invoices";
    let text = format!("{sel};\n{block}\n/\n{proc}\n/\n{exec}\n{label}\n/\n{with_fn};\n");
    let units = oracle_units(&text);
    let texts: Vec<&str> = units.iter().map(|u| &text[u.range.clone()]).collect();
    assert_eq!(texts, [sel, block, proc, exec, label, with_fn]);
    assert_eq!(units.iter().map(flavor).collect::<Vec<_>>(), ["sql", "block", "module", "exec", "block", "with plsql"]);
    assert_eq!(units.iter().map(|u| u.by_slash).collect::<Vec<_>>(), [false, true, true, false, true, false]);
    // what can change the session: every PL/SQL flavor, not the plain select
    assert_eq!(units.iter().map(|u| u.state).collect::<Vec<_>>(), [false, true, true, true, true, true]);
    // EXEC's procedure call, where it sits in the whole text
    assert_eq!(exec_call(&text, &units[3]), Some("rebuild_aging"));
    // split is the same pieces
    assert_eq!(split(&text, OR), texts);
    // each piece's own reading
    let c = &units[0].classified;
    assert!(c.limitable && c.last_is_query && c.kinds.is_empty());
    assert_eq!(c.end, sel.len());
    assert_eq!(units[1].classified.names(), ["PL/SQL block"]);
    assert!(!units[1].classified.last_is_query);
    assert_eq!(units[2].classified.names(), ["CREATE"]);
    assert_eq!(units[3].classified.names(), ["PL/SQL block"]);
    assert_eq!(units[4].classified.names(), ["PL/SQL block"]);
    assert!(units[5].classified.last_is_query);
    assert!(!units[5].classified.limitable);
    assert!(units[5].classified.names().contains(&"PL/SQL block"));
}

#[test]
fn a_sql_units_semicolon_isnt_in_its_range() {
    let text = "select 1 from dual;\nupdate invoices set status = 'PAID' where id = 7 ;";
    let units = oracle_units(text);
    assert_eq!(units.len(), 2);
    for u in &units {
        assert!(matches!(u.flavor, OraFlavor::Sql));
        assert!(!text[u.range.clone()].ends_with(';'), "{:?}", &text[u.range.clone()]);
        assert!(!u.by_slash);
    }
    // the ; is right after the first one's range
    assert_eq!(&text[units[0].range.end..units[0].range.end + 1], ";");
    assert_eq!(&text[units[1].range.clone()], "update invoices set status = 'PAID' where id = 7");
    // a CALL is SQL to Oracle: its ; isn't sent either
    let text = "call pkg_month_end.preview_close('2026-11');\nselect 1 from dual";
    let units = oracle_units(text);
    assert_eq!(units.len(), 2);
    assert!(matches!(units[0].flavor, OraFlavor::Call));
    assert_eq!(&text[units[0].range.clone()], "call pkg_month_end.preview_close('2026-11')");
}

#[test]
fn a_blocks_end_semicolon_stays() {
    let text = "declare\n  n number := 0;\nbegin\n  n := 1;\nend;\n/\ncreate or replace package pkg_month_end as\n  procedure preview_close(p_period varchar2);\nend pkg_month_end;";
    let units = oracle_units(text);
    assert_eq!(units.len(), 2);
    assert!(matches!(units[0].flavor, OraFlavor::Block));
    assert!(text[units[0].range.clone()].ends_with("end;"));
    assert!(units[0].by_slash);
    assert!(matches!(units[1].flavor, OraFlavor::Module));
    assert!(text[units[1].range.clone()].ends_with("end pkg_month_end;"));
    // nothing after it: it ran to the end of the text, no / closed it
    assert!(!units[1].by_slash);
}

#[test]
fn a_slash_ended_sql_unit_and_its_own_end() {
    let text = "select 1 from dual -- the note\n/\n\n";
    let units = oracle_units(text);
    assert_eq!(units.len(), 1);
    let u = &units[0];
    assert!(matches!(u.flavor, OraFlavor::Sql));
    assert!(u.by_slash);
    // the range keeps the comment (it's trimmed of whitespace only); the unit's own end is before it
    let piece = &text[u.range.clone()];
    assert_eq!(piece, "select 1 from dual -- the note");
    assert_eq!(&piece[..u.classified.end], "select 1 from dual");
}

#[test]
fn every_units_range_round_trips() {
    for text in [
        "select 'naïve; ok' from dual; select q'[a;b]' from dual",
        "begin\n  dbms_output.put_line('Ünïcode');\nend;\n/\nselect '日本' from dual\n/\n",
        "EXECUTE pkg_month_end.preview_close('2026-11')\nselect 1 from dual;",
        "\n\n  select 1 from dual;;\n/\n;  \n",
    ] {
        let units = oracle_units(text);
        assert!(!units.is_empty(), "{text}");
        let pieces: Vec<&str> = units.iter().map(|u| &text[u.range.clone()]).collect();
        assert_eq!(split(text, OR), pieces, "{text}");
        for p in &pieces {
            assert_eq!(*p, p.trim(), "{text}");
            assert!(!p.is_empty(), "{text}");
        }
        // in order, never overlapping
        assert!(units.windows(2).all(|w| w[0].range.end <= w[1].range.start), "{text}");
    }
    assert!(oracle_units("  \n/\n;").is_empty());
}

// ---------- statement_at: the piece ⌘↵ runs ----------

/// UTF-16 code units, as JS counts a string
fn u16(s: &str) -> usize {
    s.encode_utf16().count()
}

#[test]
fn statement_at_picks_the_piece_under_the_cursor() {
    let first = "select 'Café ☕' as name from dual";
    let block = "begin\n  null;\nend;";
    let last = "select 2 from dual";
    let text = format!("{first};\n{block}\n/\n{last}");
    // in the first piece, past its é and ☕
    let at = u16("select 'Café ☕' as");
    assert_eq!(statement_at(&text, at, OR), Some((0, u16(first))));
    // in the block: its end; kept
    let start = u16(&format!("{first};\n"));
    let at = start + u16("begin\n  nu");
    assert_eq!(statement_at(&text, at, OR), Some((start, start + u16(block))));
    // the cursor at the end of the text: the last piece
    let start = u16(&format!("{first};\n{block}\n/\n"));
    assert_eq!(statement_at(&text, u16(&text), OR), Some((start, start + u16(last))));
}

#[test]
fn statement_at_counts_utf16_not_bytes() {
    // 🦫 is 4 bytes and 2 UTF-16 units, é 2 bytes and 1 unit
    let text = "select '🦫 é' from dual; select 2 from dual";
    let start = u16("select '🦫 é' from dual; ");
    let at = start + u16("select 2");
    assert_eq!(statement_at(text, at, OR), Some((start, u16(text))));
    // nothing to run
    assert_eq!(statement_at("", 0, OR), None);
    assert_eq!(statement_at("  \n/\n", 1, OR), None);
}

// ---------- SQL*Plus line commands: SET and PROMPT end at their line ----------

#[test]
fn a_sqlplus_line_command_ends_at_its_line() {
    // SET SERVEROUTPUT ON has no ; : the select on the next line is a statement of its own
    let text = "set serveroutput on\nselect * from t;";
    assert_eq!(oracle_units(text).len(), 2);
    assert_eq!(split(text, OR), ["set serveroutput on", "select * from t"]);
    let text = "prompt hi\nselect 1 from dual;";
    assert_eq!(oracle_units(text).len(), 2);
    assert_eq!(split(text, OR), ["prompt hi", "select 1 from dual"]);
    // the select after it still takes the row limit, at its own end
    let text = "set serveroutput on\nselect * from t";
    let c = classify(text, OR);
    assert!(c.limitable);
    assert_eq!(c.end, text.len());
}

#[test]
fn set_role_and_set_transaction_stay_sql() {
    for (text, first) in [("set role all;\nselect 1 from dual", "set role all"), ("set transaction read only;\nselect 1 from dual", "set transaction read only")] {
        let units = oracle_units(text);
        assert_eq!(units.len(), 2, "{text}");
        assert_eq!(units[0].flavor, OraFlavor::Sql, "{text}");
        assert_eq!(&text[units[0].range.clone()], first);
        assert_eq!(split(text, OR), [first, "select 1 from dual"]);
    }
}

#[test]
fn statement_at_on_the_line_after_a_sqlplus_command_is_the_select() {
    for text in ["set serveroutput on\nselect * from t;", "prompt hi\nselect * from t;"] {
        let line2 = u16(&text[..text.find('\n').unwrap() + 1]);
        let sel = Some((line2, line2 + u16("select * from t")));
        for at in [line2, line2 + u16("select *"), u16(text)] {
            assert_eq!(statement_at(text, at, OR), sel, "{text} at {at}");
        }
    }
}

// ---------- FETCH FIRST: the 1-row default only for FIRST ROW / FIRST ROWS ----------

#[test]
fn fetch_first_in_brackets_is_its_number_never_one() {
    // (1000) reads as 1000, never the 1 of FETCH FIRST ROW ONLY; an expression is a limit of no known size
    let c = classify("select * from invoices fetch first (1000) rows only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(1000)]);
    let c = classify("select * from invoices order by id offset 10 rows fetch next (5 * 2) rows only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [None]);
    // read by its words, the same
    let c = classify("select * from invoices fetch first (1000) rows only some nonsense ((", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(1000)]);
}

#[test]
fn fetch_first_row_only_is_one_row() {
    let c = classify("select * from invoices order by id fetch first row only", OR);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(1)]);
    let c = classify("select * from invoices order by id offset 5 rows fetch next rows only", OR);
    assert_eq!(c.limits, [Some(1)]);
    let c = classify("select * from invoices fetch first row only some nonsense ((", OR);
    assert_eq!(c.limits, [Some(1)]);
}

// ---------- lead rules replace what the AST says ----------

#[test]
fn session_settings_and_comments_ask_nothing() {
    for s in [
        "alter session set nls_date_format = 'YYYY'",
        "ALTER SESSION SET CURRENT_SCHEMA = finance",
        "comment on table t is 'x'",
        "comment on column invoices.status is 'OPEN, PAID or LATE'",
        "analyze table invoices compute statistics",
    ] {
        assert!(kinds(s).is_empty(), "{s}: {:?}", kinds(s));
    }
    // ALTER SYSTEM still is an ALTER
    assert_eq!(kinds("alter system set open_cursors = 500"), ["ALTER"]);
    // beside a write, only the write asks
    assert_eq!(kinds("alter session set nls_date_format = 'YYYY';\ndelete from t where id = 1"), ["DELETE"]);
}

// ---------- WITH FUNCTION: PL/SQL only when it declares one ----------

#[test]
fn a_cte_named_function_is_a_plain_query() {
    for text in ["with function (a, b) as (select 1, 2 from dual) select * from function", "with function as (select 1 as a from dual) select a from function"] {
        let units = oracle_units(text);
        assert_eq!(units.len(), 1, "{text}");
        assert_eq!(units[0].flavor, OraFlavor::Sql, "{text}");
        assert!(!units[0].state, "{text}");
        let c = classify(text, OR);
        assert!(c.kinds.is_empty(), "{text}: {:?}", c.names());
        assert!(c.last_is_query, "{text}");
    }
}

#[test]
fn a_real_with_function_is_plsql() {
    let text = "with function f(x number) return number is begin return x; end; select f(1) from dual";
    let units = oracle_units(text);
    assert_eq!(units.len(), 1);
    assert_eq!(units[0].flavor, OraFlavor::WithPlsql);
    assert_eq!(&text[units[0].range.clone()], text);
    assert!(units[0].state);
    assert!(units[0].classified.last_is_query);
    assert!(!units[0].classified.limitable);
    // the query's ; after it isn't sent
    let text = "with function f(x number) return number is begin return x; end;\nselect f(1) from dual;";
    let units = oracle_units(text);
    assert_eq!(units.len(), 1);
    assert_eq!(&text[units[0].range.clone()], text.trim_end_matches(';'));
}

// ---------- OraUnit: EXEC, CALL, and what can change the session ----------

#[test]
fn exec_names_its_call_and_call_is_its_own() {
    let text = "exec p(1)";
    let units = oracle_units(text);
    assert_eq!(units.len(), 1);
    assert!(is_exec(&units[0]));
    assert_eq!(exec_call(text, &units[0]), Some("p(1)"));
    assert!(units[0].state);
    // after another statement, as EXECUTE with a ; : the call's range is in the whole text, the ; not in it
    let text = "select 1 from dual;\nEXECUTE pkg_month_end.preview_close('2026-11');\nselect 2 from dual";
    let units = oracle_units(text);
    assert_eq!(units.len(), 3);
    assert!(is_exec(&units[1]));
    assert_eq!(exec_call(text, &units[1]), Some("pkg_month_end.preview_close('2026-11')"));
    // CALL is SQL to Oracle, not SQL*Plus's EXEC
    let text = "call p(1)";
    let units = oracle_units(text);
    assert_eq!(units.len(), 1);
    assert_eq!(units[0].flavor, OraFlavor::Call);
    assert!(units[0].state);
    assert_eq!(kinds(text), ["PL/SQL block"]);
    assert_eq!(kinds("exec p(1)"), ["PL/SQL block"]);
}

#[test]
fn what_can_change_the_session() {
    let text = "begin null; end;\n/\n\
                declare n number; begin n := 1; end;\n/\n\
                exec p(1)\n\
                alter session set nls_date_format = 'YYYY';\n\
                set role all;\n\
                select 1 from dual;\n\
                insert into t values (1);\n\
                update t set a = 2 where id = 1;\n\
                call p(2)";
    let units = oracle_units(text);
    let got: Vec<(&str, bool)> = units.iter().map(|u| (&text[u.range.clone()], u.state)).collect();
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

// ---------- oracle_fold: the whole run and the unit that takes the row limit ----------

#[test]
fn oracle_fold_names_the_limited_unit() {
    let text = "begin null; end;\n/\nselect * from invoices order by id";
    let units = oracle_units(text);
    let (c, at) = oracle_fold(&units);
    assert_eq!(at, Some(1));
    assert!(c.limitable && c.ordered);
    assert_eq!(c.count, 2);
    // the run's end is the unit's own end, counted from the unit's start
    assert_eq!(c.end, units[1].range.start + units[1].classified.end);
    assert_eq!(c.end, text.len());
    // classify reads the same
    let whole = classify(text, OR);
    assert_eq!((whole.limitable, whole.ordered, whole.end, whole.count, whole.names()), (c.limitable, c.ordered, c.end, c.count, c.names()));

    // a write before the select
    assert_eq!(oracle_fold(&oracle_units("insert into t values (1);\nselect * from t")).1, Some(1));
    // one select alone
    assert_eq!(oracle_fold(&oracle_units("select * from t")).1, Some(0));
}

#[test]
fn oracle_fold_limits_nothing_for_two_selects() {
    let (c, at) = oracle_fold(&oracle_units("select 1 from dual;\nselect 2 from dual"));
    assert_eq!(at, None);
    assert!(!c.limitable);
    assert_eq!(c.count, 2);
    // nor for one with a limit of its own, nor a locking one
    assert_eq!(oracle_fold(&oracle_units("begin null; end;\n/\nselect * from t fetch first 5 rows only")).1, None);
    assert_eq!(oracle_fold(&oracle_units("begin null; end;\n/\nselect * from t where id = 1 for update")).1, None);
    // nothing at all
    let (c, at) = oracle_fold(&[]);
    assert_eq!(at, None);
    assert_eq!(c.count, 0);
}

// ---------- statement_at: the space between two statements ----------

#[test]
fn statement_at_in_the_gap() {
    // column 0 of line 2, before the select's indent: the select (its words aren't the gap's)
    let text = "delete from t where id=1;\n  select 2 from dual";
    let sel = u16("delete from t where id=1;\n  ");
    assert_eq!(statement_at(text, u16("delete from t where id=1;\n"), OR), Some((sel, u16(text))));
    // right after the ; on line 1: the delete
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

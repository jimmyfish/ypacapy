//! SQL Server: GO batches, a procedure's body as one statement, where `top (n)` goes, and the row limit. Its kinds are
//! in `cases`.

use super::*;

const MS: Engine = Engine::Mssql;

#[test]
fn sql_server_splits_at_go() {
    let b = go_batches("select 1\nGO\n\nprint 'go'\n  go 3  -- three times\nselect 'x\ngo\ny'\n/* go */ select 2\ngo");
    let texts: Vec<_> = b.iter().map(|b| (b.text.as_str(), b.line, b.repeat)).collect();
    assert_eq!(texts, [("select 1", 1, 1), ("print 'go'", 4, 3), ("select 'x\ngo\ny'\n/* go */ select 2", 6, 1)]);
    assert_eq!(go_batches("select 1 as go").len(), 1);
    assert_eq!(go_batches("go\ngo").len(), 0);
    // an open string can't be tokenized: GO alone on a line still splits
    assert_eq!(go_batches("select 'oops\ngo\nselect 2").len(), 2);
    // read a line at a time then, by the same rule: a count and a comment after it, never a GO with more on its line
    let b = go_batches("select 'oops\n  go 2 -- twice\nselect 2\ngo; select 3");
    assert_eq!(b.iter().map(|b| b.repeat).collect::<Vec<_>>(), [2, 1]);
    // the batches the run sends and the guard's reading come from one cut
    let (batches, c) = script::<Batch>("select 1\ngo\nexec dbo.p");
    assert_eq!(batches.len(), 2);
    assert_eq!(c.names(), ["EXEC"]);
}

#[test]
fn sql_server_top_goes_after_select() {
    let at = |s: &str| top_at(s).map(|i| format!("{} top (20){}", &s[..i], &s[i..]));
    assert_eq!(at("select * from t").as_deref(), Some("select top (20) * from t"));
    assert_eq!(at("SELECT DISTINCT a from t").as_deref(), Some("SELECT DISTINCT top (20) a from t"));
    assert_eq!(at("with x as (select a from t) select * from x").as_deref(), Some("with x as (select a from t) select top (20) * from x"));
    assert_eq!(at("-- note\nselect a from t").as_deref(), Some("-- note\nselect top (20) a from t"));
}

#[test]
fn unparsed_t_sql_changes_every_row_without_where() {
    assert!(classify("select 1 frm t\nupdate dbo.t set a = 1", MS).update_all);
}

#[test]
fn sql_server_row_limit() {
    let c = classify("select * from dbo.invoices where paid = 0 order by due_at;", MS);
    assert!(c.limitable && c.ordered && c.last_is_query);
    assert_eq!(&"select * from dbo.invoices where paid = 0 order by due_at;"[..c.end], "select * from dbo.invoices where paid = 0 order by due_at");
    let c = classify("select * from t", MS);
    assert!(c.limitable && !c.ordered);
    // a top of its own: its count is the limit, the big-limit warning reads it
    let c = classify("select top (500) * from t", MS);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(500)]);
    assert_eq!(classify("select top 10 percent * from t", MS).limits, [None]);
    assert!(!classify("select a from t union select a from u", MS).limitable);
    assert!(!classify("select 1\ngo\nselect 2", MS).limitable);
    // the batch's offset is kept, so end points into the whole text
    let text = "\n\nselect a from t order by a\ngo";
    let c = classify(text, MS);
    assert_eq!(&text[..c.end], "\n\nselect a from t order by a");
}

/// OFFSET … FETCH is a query's own limit, as on the shared reading
#[test]
fn sql_server_offset_fetch_is_its_own_limit() {
    let c = classify("select * from orders order by id offset 10 rows fetch next 5 rows only", MS);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(5)]);
    let c = classify("select * from orders order by id offset 0 rows fetch first 1 row only", MS);
    assert_eq!(c.limits, [Some(1)]);
}

#[test]
fn statement_at_on_sql_server_never_takes_go() {
    let text = "select 1\nGO\nselect 2";
    assert_eq!(split(text, MS), ["select 1", "select 2"]);
    // line 3: select 2, GO left out
    for at in [u16("select 1\nGO\n"), u16("select 1\nGO\nsel"), u16(text)] {
        let got = picked(text, at, MS).unwrap();
        assert_eq!(got, "select 2", "{at}");
        assert!(!got.contains("GO"), "{got:?}");
    }
    // line 1: select 1, GO left out
    assert_eq!(picked(text, u16("sel"), MS).as_deref(), Some("select 1"));
    // GO in any case, with a count, and a statement indented after it
    let text = "update t set a = 1 where id = 2;\ngo 2\n  select * from t";
    assert_eq!(split(text, MS), ["update t set a = 1 where id = 2", "select * from t"]);
    assert_eq!(picked(text, u16("update t set a = 1 where id = 2;\ngo 2\n"), MS).as_deref(), Some("select * from t"));
    assert!(!picked(text, u16("upd"), MS).unwrap().to_lowercase().contains("go"));
}

/// A procedure's body is one statement, and none of it runs when it's created, read by the AST or by its words
#[test]
fn a_sql_server_procedure_is_one_statement() {
    let text = "create procedure p as\n update t set a = 1;\n delete from u;";
    let pieces = split(text, MS);
    assert_eq!(pieces.len(), 1, "{pieces:?}");
    assert!(pieces[0].starts_with("create procedure p as") && pieces[0].contains("delete from u"), "{pieces:?}");
    // ⌘↵ on the delete's line runs the whole create, not the delete alone
    for at in [u16("create procedure p as\n update t set a = 1;\n del"), u16("create procedure p as\n up"), u16(text)] {
        let got = picked(text, at, MS).unwrap();
        assert!(got.starts_with("create procedure p as") && got.contains("delete from u"), "{at}: {got:?}");
    }
    both_paths("create procedure dbo.p as begin delete from dbo.t end", MS, |c| assert_eq!(c.names(), ["CREATE"]));
    both_paths("create or alter procedure dbo.p as begin delete from dbo.t end", MS, |c| assert_eq!(c.names(), ["ALTER", "CREATE"]));
}

#[test]
fn go_lines_alone_are_nothing_to_run_on_sql_server() {
    for text in ["go\ngo", "GO\n\nGO\n", "go\n-- hi\ngo"] {
        assert!(split(text, MS).is_empty(), "{text:?}: {:?}", split(text, MS));
        for at in [0, 3, u16(text)] {
            assert_eq!(statement_at(text, at, MS), None, "{text:?} at {at}");
        }
    }
}

/// Import's batch on SQL Server: identity_insert on, the INSERT, identity_insert off, as one statement; only the
/// INSERT asks
#[test]
fn identity_insert_batch_reads_as_insert() {
    let c = classify("set identity_insert [dbo].[t] on; insert into [dbo].[t] ([id], [a]) values (1, N'x'), (2, N'y'); set identity_insert [dbo].[t] off;", MS);
    assert_eq!(c.names(), ["INSERT"]);
    assert!(!c.unreadable);
}

// ---------- statement_spans: every statement's span, for the editor's play buttons ----------

#[test]
fn statement_spans_on_sql_server_leave_go_out() {
    let text = "select 1\nGO\nupdate t set a = 1 where id = 2;\ngo 2\n  select * from t";
    let second = u16("select 1\nGO\n");
    let third = u16("select 1\nGO\nupdate t set a = 1 where id = 2;\ngo 2\n  ");
    assert_eq!(
        statement_spans(text, MS),
        [(0, u16("select 1"), 0), (second, second + u16("update t set a = 1 where id = 2"), second), (third, u16(text), third)]
    );
    for (start, end, _) in statement_spans(text, MS) {
        assert!(!picked(text, start, MS).unwrap().to_lowercase().contains("go"), "{start}..{end}");
    }
    shared::spans_agree(text, MS);
    // a procedure's body is one span, its inner semicolons and all
    let text = "create procedure p as\n update t set a = 1;\n delete from u;\nGO\nexec p";
    let spans = statement_spans(text, MS);
    assert_eq!(spans.len(), 2, "{spans:?}");
    assert_eq!((spans[0].0, spans[0].2), (0, 0));
    let exec = u16("create procedure p as\n update t set a = 1;\n delete from u;\nGO\n");
    assert_eq!(spans[1], (exec, u16(text), exec));
    shared::spans_agree(text, MS);
    // GO lines alone: nothing to run
    for text in ["go\ngo", "GO\n\nGO\n", "go\n-- hi\ngo"] {
        assert!(statement_spans(text, MS).is_empty(), "{text:?}: {:?}", statement_spans(text, MS));
    }
}

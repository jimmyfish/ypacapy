//! sql_run::plan_offset_page, the offset paging plan SQL Server and Oracle shared by copy (mssql/run.rs plan_page,
//! oracle/run.rs plan_page): the first page writes the engine's limit into the text (SQL Server `top (n)` after its
//! SELECT, Oracle `fetch first n rows only` at its end) and has no next page without an order by; a later page runs it
//! again with `offset … fetch next …` after the query's own order by, and without one there's no page (NoNextPage).
//! limit_says, what the run says about the limit, is set for both engines now (it was Oracle's only).
//!
//! Written before the code, against: `plan_offset_page(c, text: &mut String, end, add_limit, offset, row_limit,
//! how: &OffsetLimit) -> Result<Page, NoNextPage>`, `OffsetLimit::TOP` (SQL Server) and `OffsetLimit::FETCH_FIRST`
//! (Oracle), and `Page.limit_says: Option<String>`. The adapter below is the only place that names them. The
//! expected texts and notes are what the two plan_page copies gave.

use super::*;
use crate::guard;

const ROWS: usize = 20;

// ---------- adapter ----------

/// The plan for `sql` alone on `engine`: the text as it will be sent, and the page
fn plan(engine: Engine, sql: &str, add_limit: bool, offset: u64) -> Result<(String, Page), &'static str> {
    let c = guard::classify(sql, engine);
    let how = match engine {
        Engine::Mssql => &OffsetLimit::TOP,
        Engine::Oracle => &OffsetLimit::FETCH_FIRST,
        e => panic!("{e:?} doesn't page by offset"),
    };
    let mut text = sql.to_string();
    match plan_offset_page(&c, &mut text, c.end, add_limit, offset, ROWS, how) {
        Ok(page) => Ok((text, page)),
        Err(NoNextPage(why)) => Err(why),
    }
}

fn notes(p: &Page) -> Vec<String> {
    p.notes.iter().map(|n| n.text.clone()).collect()
}

const MSSQL_NO_ORDER: &str = "No order by, so there's no next page: SQL Server pages with offset, which needs one";
const ORACLE_NO_ORDER: &str = "No order by, so there's no next page: without one, Oracle can hand back the rows in a different order each time";

// ---------- SQL Server ----------

#[test]
fn sql_server_first_page_adds_top() {
    let (text, p) = plan(Engine::Mssql, "select * from t order by id", true, 0).unwrap();
    assert_eq!(text, "select top (20) * from t order by id");
    assert!(p.adds);
    assert_eq!(p.limit, Some(ROWS));
    assert_eq!(p.no_paging, None, "ordered: Next can page");
    assert_eq!(notes(&p), ["No top or offset of its own, so ypacapy added top (20)."]);
    let says = p.limit_says.expect("limit_says on SQL Server too");
    assert!(says.contains("top") && says.contains("20"), "{says}");
}

#[test]
fn sql_server_first_page_without_an_order_by_has_no_next_page() {
    let (text, p) = plan(Engine::Mssql, "select * from t", true, 0).unwrap();
    assert_eq!(text, "select top (20) * from t");
    assert_eq!(p.no_paging.as_deref(), Some(MSSQL_NO_ORDER));
    assert_eq!(notes(&p), ["No top or offset of its own, so ypacapy added top (20). There's no order by, so it can't page past these."]);
}

#[test]
fn sql_server_later_page_uses_offset_fetch_after_the_order_by() {
    let (text, p) = plan(Engine::Mssql, "select * from t order by id", true, 40).unwrap();
    assert_eq!(text, "select * from t order by id\noffset 40 rows fetch next 20 rows only");
    assert_eq!(p.limit, Some(ROWS));
    assert_eq!(notes(&p), ["Page 3: ypacapy ran it again with offset 40 rows fetch next 20 rows only, after your order by."]);
    assert!(p.limit_says.as_deref().is_some_and(|s| s.starts_with("offset 40")), "{:?}", p.limit_says);
    assert_eq!(plan(Engine::Mssql, "select * from t", true, 40).err(), Some(MSSQL_NO_ORDER));
}

#[test]
fn sql_server_as_written() {
    // a top of its own
    let (text, p) = plan(Engine::Mssql, "select top 5 * from t", true, 0).unwrap();
    assert_eq!(text, "select top 5 * from t");
    assert!(!p.adds);
    assert_eq!(p.limit, None);
    assert_eq!(p.limit_says, None);
    assert_eq!(notes(&p), ["It has a top of its own, so ypacapy sent it as written."]);
    // not a console or page run
    let (text, p) = plan(Engine::Mssql, "select * from t order by id", false, 0).unwrap();
    assert_eq!(text, "select * from t order by id");
    assert!(!p.adds && p.limit.is_none() && p.limit_says.is_none());
}

// ---------- Oracle ----------

#[test]
fn oracle_first_page_adds_fetch_first() {
    let (text, p) = plan(Engine::Oracle, "select * from t order by id", true, 0).unwrap();
    assert_eq!(text, "select * from t order by id fetch first 20 rows only");
    assert!(p.adds);
    assert_eq!(p.limit, Some(ROWS));
    assert_eq!(p.no_paging, None);
    assert_eq!(notes(&p), ["No fetch first or offset of its own, so ypacapy added fetch first 20 rows only."]);
    assert_eq!(p.limit_says.as_deref(), Some("fetch first 20"));
    let (_, p) = plan(Engine::Oracle, "select * from t", true, 0).unwrap();
    assert_eq!(p.no_paging.as_deref(), Some(ORACLE_NO_ORDER));
}

#[test]
fn oracle_later_page_uses_offset_fetch_after_the_order_by() {
    let (text, p) = plan(Engine::Oracle, "select * from t order by id", true, 20).unwrap();
    assert_eq!(text, "select * from t order by id\noffset 20 rows fetch next 20 rows only");
    assert_eq!(notes(&p), ["Page 2: ypacapy ran it again with offset 20 rows fetch next 20 rows only, after your order by."]);
    assert!(p.limit_says.as_deref().is_some_and(|s| s.starts_with("offset 20")), "{:?}", p.limit_says);
    assert_eq!(plan(Engine::Oracle, "select * from t", true, 20).err(), Some(ORACLE_NO_ORDER));
}

#[test]
fn oracle_as_written() {
    let (text, p) = plan(Engine::Oracle, "select * from t fetch first 5 rows only", true, 0).unwrap();
    assert_eq!(text, "select * from t fetch first 5 rows only");
    assert!(!p.adds);
    assert_eq!(p.limit_says, None);
}

// ---------- the NoNextPage box ----------

#[test]
fn no_next_page_reads_as_before() {
    let RunOutcome::Error(e) = RunOutcome::from(NoNextPage(MSSQL_NO_ORDER)) else { panic!("an error box") };
    assert_eq!(e.title, "No next page without an order by");
    assert_eq!(e.message, format!("{MSSQL_NO_ORDER}."));
    assert_eq!(e.hint.as_deref(), Some("Add an order by to page past the first rows."));
}

#[test]
fn each_set_gets_its_statement_when_they_line_up() {
    let sets = with_statements(vec![ResultSet::default(), ResultSet::default()], vec!["select * from a", "select * from b"]);
    assert_eq!(sets.iter().map(|s| s.statement.as_deref()).collect::<Vec<_>>(), [Some("select * from a"), Some("select * from b")]);
}

#[test]
fn sets_that_dont_line_up_get_no_statement_rather_than_a_guess() {
    let sets = with_statements(vec![ResultSet::default(), ResultSet::default()], vec!["select * from a"]);
    assert!(sets.iter().all(|s| s.statement.is_none()));
}

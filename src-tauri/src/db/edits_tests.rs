//! A save's per-statement rule (T32): how many rows each statement must change (`expected`: one for a grid edit,
//! none for DDL, the batch's own count for an import), and when what it changed rolls the save back (`missed`).

use super::*;

/// Whether `a` is a miss of statement `index` that changed `n` rows
fn is_miss(a: &Option<Applied<String>>, index: usize, n: u64) -> bool {
    matches!(a, Some(Applied::Miss { index: i, n: m }) if *i == index && *m == n)
}

// ---------- expected ----------

#[test]
fn no_counts_a_grid_edit_wants_one_row() {
    assert_eq!(expected(None, false, 0), Some(1));
    assert_eq!(expected(None, false, 7), Some(1));
}

#[test]
fn no_counts_ddl_wants_nothing() {
    assert_eq!(expected(None, true, 0), None);
    assert_eq!(expected(None, true, 3), None);
}

#[test]
fn counts_give_each_statement_its_own() {
    let counts = [Some(500), Some(500), Some(201)];
    assert_eq!(expected(Some(&counts), false, 0), Some(500));
    assert_eq!(expected(Some(&counts), false, 1), Some(500));
    assert_eq!(expected(Some(&counts), false, 2), Some(201));
}

#[test]
fn a_null_count_wants_nothing() {
    let counts = [None, Some(3), None];
    assert_eq!(expected(Some(&counts), false, 0), None);
    assert_eq!(expected(Some(&counts), false, 1), Some(3));
    assert_eq!(expected(Some(&counts), false, 2), None);
}

#[test]
fn counts_win_over_ddl() {
    let counts = [Some(2)];
    assert_eq!(expected(Some(&counts), true, 0), Some(2));
}

#[test]
fn past_the_counts_wants_nothing() {
    let counts = [Some(500)];
    assert_eq!(expected(Some(&counts), false, 1), None);
    assert_eq!(expected(Some(&[]), false, 0), None);
}

// ---------- missed ----------

#[test]
fn nothing_wanted_is_never_a_miss() {
    assert!(missed::<String>(0, None, 0).is_none());
    assert!(missed::<String>(4, None, 12).is_none());
}

#[test]
fn the_wanted_count_is_not_a_miss() {
    assert!(missed::<String>(0, Some(1), 1).is_none());
    assert!(missed::<String>(2, Some(201), 201).is_none());
}

#[test]
fn a_different_count_is_a_miss_with_index_and_n() {
    assert!(is_miss(&missed(0, Some(1), 0), 0, 0));
    assert!(is_miss(&missed(3, Some(1), 2), 3, 2));
    assert!(is_miss(&missed(1, Some(500), 499), 1, 499));
}

#[test]
fn a_miss_is_not_done_failed_or_stopped() {
    let a = missed::<String>(1, Some(500), 0);
    assert!(!matches!(a, Some(Applied::Done(..)) | Some(Applied::Failed { .. }) | Some(Applied::Stopped(_)) | None));
}

#[test]
fn expected_and_missed_together() {
    // an import's batches: the last one short of its count rolls back at index 2
    let counts = [Some(500), Some(500), Some(201)];
    let changed = [500u64, 500, 200];
    let first = (0..counts.len()).find_map(|i| missed::<String>(i, expected(Some(&counts), false, i), changed[i]));
    assert!(is_miss(&first, 2, 200));
    // a grid edit's DDL statement changed no rows: fine
    assert!(missed::<String>(0, expected(None, true, 0), 0).is_none());
}

#[test]
fn an_import_batch_is_shown_cut_but_a_grid_save_whole() {
    let long = format!("insert into t (a) values {}", "('x'), ".repeat(1000));
    assert_eq!(shown(&long, false), long);
    let cut = shown(&long, true);
    assert!(cut.len() < 2100 && cut.starts_with("insert into t (a) values") && cut.ends_with("more characters)"));
    assert_eq!(shown("insert into t (a) values ('x')", true), "insert into t (a) values ('x')");
}

#[test]
fn an_import_keeps_its_head_and_counts_in_history_not_its_values() {
    let req = EditRequest {
        statements: vec![
            "insert into \"public\".\"orders\" (\"id\") values ('1'), ('2')".into(),
            "insert into \"public\".\"orders\" (\"id\") values ('3')".into(),
        ],
        counts: Some(vec![Some(2), Some(1)]),
        after_commit: Some("select setval(s, m) from x".into()),
        ..Default::default()
    };
    let e = import_entry(&req);
    assert!(e.starts_with("insert into \"public\".\"orders\" (\"id\") values …;"));
    assert!(e.contains("3 rows in 2 statements"));
    assert!(e.ends_with("select setval(s, m) from x;"));
    assert!(!e.contains("'2'"));
}

// ---------- committed ----------

/// A server on which the statement `.1` never answers: Stop (`.0`) comes while it's out. Every other one changes a row.
fn stopped_on<'a>(c: &'a mut (CancellationToken, &'static str), sql: &'a str) -> BoxFuture<'a, Result<u64, String>> {
    Box::pin(async move {
        if sql == c.1 {
            c.0.cancel();
            std::future::pending::<()>().await;
        }
        Ok(1)
    })
}

/// `EditRequest::committed` after a save of two rows that Stop ended while `sql` was out
async fn committed_when_stopped_on(sql: &'static str) -> Option<u64> {
    let req = EditRequest { statements: vec!["update 1".into(), "update 2".into()], after_commit: Some("setval".into()), ..Default::default() };
    let mut c = (req.token.clone(), sql);
    let work = transaction(&mut c, &TX, &req, stopped_on, |e: &String| e.clone());
    let _ = timed(0, &req.token, work, || {}).await;
    req.committed.get().copied()
}

#[tokio::test]
async fn a_stop_after_the_commit_leaves_the_rows_it_kept() {
    assert_eq!(committed_when_stopped_on("setval").await, Some(2));
}

#[tokio::test]
async fn a_stop_before_the_commit_answers_leaves_none() {
    assert_eq!(committed_when_stopped_on("update 2").await, None);
    assert_eq!(committed_when_stopped_on("commit").await, None);
}

#[test]
fn a_stop_after_the_commit_is_done_with_the_stop_told() {
    for why in [Why::Cancel, Why::Timeout] {
        let a = stands::<String>(Applied::Stopped(Stop::new(why)), Some(1001));
        assert!(matches!(a, Applied::Done(1001, Some(_))));
        assert!(matches!(stands::<String>(Applied::Stopped(Stop::new(why)), None), Applied::Stopped(_)));
    }
    // everything else stays what it was
    assert!(matches!(stands::<String>(Applied::Done(3, None), Some(3)), Applied::Done(3, None)));
    assert!(is_miss(&Some(stands(Applied::Miss { index: 1, n: 0 }, None)), 1, 0));
}

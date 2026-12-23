//! Saving changes on any SQL engine: grid edits and the column editor's ALTERs. The request, the write guard, the
//! statement timeout, the outcome and History, around each driver's own `apply` (sqlx in pools/edits.rs, SQL Server
//! in mssql/edits.rs, DuckDB in duckdb/edits.rs).

use super::sql_run::{busy_error, conclude, Entry, Failed};
use super::*;

/// Changes made in the result grid: one UPDATE or DELETE per row, each keyed by the row's primary key.
#[derive(Deserialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, optional_fields))]
#[serde(rename_all = "camelCase")]
pub struct EditRequest {
    pub(in crate::db) conn_id: String,
    pub(in crate::db) database: Option<String>,
    pub(in crate::db) statements: Vec<String>,
    pub(in crate::db) approval: Option<Approval>,
    /// a table's structure (Columns › Review SQL): statements change no rows, and the schema tree is stale after
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<bool>", optional))]
    pub(in crate::db) ddl: bool,
    /// the console history's label: the table's name ("orders" gives "orders · Save")
    pub(in crate::db) table: String,
    /// Import's run id: Stop (cancel_query) finds the save under it, and each statement done is told as edit-progress
    #[serde(default)]
    pub(in crate::db) run_id: Option<String>,
    /// per statement, the rows it must change (None: not checked); absent, a grid save's rule (`expected`)
    #[serde(default)]
    pub(in crate::db) counts: Option<Vec<Option<u64>>>,
    /// one statement after the commit, outside the transaction (Import's setval on a PostgreSQL sequence): its error
    /// undoes nothing, and comes back as EditOutcome::after_error
    #[serde(default)]
    pub(in crate::db) after_commit: Option<String>,
    /// what Stop cancels: the run id's token once save() tracks it, else one nobody holds
    #[serde(skip)]
    pub(in crate::db) token: CancellationToken,
    /// set by `transaction` once the commit succeeded, to the number Applied::Done carries: a stop after that ends
    /// only after_commit, and the save stands (`stands`)
    #[serde(skip)]
    pub(in crate::db) committed: std::sync::OnceLock<u64>,
}

/// edit-progress: how many of an import's statements are done, 1-based
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    run_id: &'a str,
    done: u32,
}

/// The words a save's transaction goes by on an engine: what opens it, keeps it and drops it
pub(in crate::db) struct TxWords {
    pub begin: &'static str,
    pub commit: &'static str,
    pub rollback: &'static str,
}

/// begin, commit, rollback: PostgreSQL's, MySQL's, SQLite's and DuckDB's
pub(in crate::db) const TX: TxWords = TxWords { begin: "begin", commit: "commit", rollback: "rollback" };

/// A save's statements in one transaction on `c`, each through `exec` (which also sends the transaction's own
/// words). Console history: the begin, each statement (flag write; a count other than the one it must change, flag
/// err), then the commit, or the rollback after the one that missed; after the commit, `after_commit`. With a run id,
/// each statement done is told as edit-progress. Ok: `(applied, clean)` where `clean` is true only when commit or
/// rollback succeeded; Err: the begin or the commit failed.
pub(in crate::db) async fn transaction<C, E>(
    c: &mut C,
    words: &TxWords,
    req: &EditRequest,
    mut exec: impl for<'a> FnMut(&'a mut C, &'a str) -> BoxFuture<'a, Result<u64, E>>,
    err_text: impl Fn(&E) -> String,
) -> Result<(Applied<E>, bool), E> {
    console::sent(words.begin).run(exec(c, words.begin), console::ok, &err_text).await?;
    let mut changed = 0;
    for (index, s) in req.statements.iter().enumerate() {
        let want = expected(req.counts.as_deref(), req.ddl, index);
        let r = console::sent(shown(s, req.counts.is_some()))
            .run_with(exec(c, s), |l, r| match r {
                Ok(_) if want.is_none() && req.ddl => l.flag(Flag::Write),
                Ok(n) => l.result(format!("{n} affected")).flag(if want.is_none_or(|w| w == *n) { Flag::Write } else { Flag::Err }),
                Err(e) => l.err(err_text(e)),
            })
            .await;
        let missed = match r {
            Ok(n) => {
                changed += n;
                missed(index, want, n)
            }
            Err(err) => Some(Applied::Failed { index, err }),
        };
        if let Some(m) = missed {
            // nothing is kept: roll back now
            let clean = console::sent(words.rollback).run(exec(c, words.rollback), console::ok, &err_text).await.is_ok();
            return Ok((m, clean));
        }
        if let Some(run_id) = &req.run_id {
            console::emit("edit-progress", Progress { run_id, done: index as u32 + 1 });
        }
    }
    console::sent(words.commit).run(exec(c, words.commit), console::ok, &err_text).await?;
    // committed: a failure from here on is only told, and so is a stop
    let n = if req.ddl { req.statements.len() as u64 } else { changed };
    let _ = req.committed.set(n);
    let after_error = match &req.after_commit {
        Some(s) => console::sent(s.as_str()).run(exec(c, s), console::ok, &err_text).await.err().map(|e| err_text(&e)),
        None => None,
    };
    Ok((Applied::Done(n, after_error), true))
}

/// A save's work against Stop (`token`) and the statement timeout (0: none). When either ends it, `stop` runs (race
/// has told the calls still waiting as cancelled or timed out).
pub(in crate::db) async fn timed<E>(
    timeout_s: u64,
    token: &CancellationToken,
    work: impl std::future::Future<Output = Result<(Applied<E>, bool), E>>,
    stop: impl FnOnce(),
) -> Result<(Applied<E>, bool), E> {
    match race(work, token, timeout_s).await {
        Ok(r) => r,
        Err(s) => {
            stop();
            Ok((Applied::Stopped(s), false))
        }
    }
}

/// What a save answers: the run's outcome, and for a failed or missed change the index of its statement in the
/// request, so the grid can mark that row; the server's error when after_commit failed (the save itself stands).
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct EditOutcome {
    #[serde(flatten)]
    pub(in crate::db) outcome: RunOutcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) statement: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) after_error: Option<String>,
}

#[tauri::command]
pub async fn apply_edits(
    req: EditRequest,
    state: State<'_, DbState>,
    settings: State<'_, SettingsState>,
    guard_state: State<'_, GuardState>,
    store: State<'_, LocalStore>,
) -> Result<EditOutcome, String> {
    let conn = conns::find(&req.conn_id)?;
    if req.statements.is_empty() {
        return Err("Nothing to save.".into());
    }
    let what = format!("{} · {}", req.table, if req.counts.is_some() { "Import" } else { "Save" });
    let cx = Ctx { db: &state, settings: &settings, guard: &guard_state, store: &store };
    console::scope(&conn.id, Who::App, what, driver(conn.engine).apply_edits(req, &conn, cx)).await
}

/// What the write guard would ask before this SQL runs, without running it or touching the database: None when
/// it runs as is (level None, nothing protected, or Strict still unlocked). The column editor's Review shows the
/// passphrase well from this, and then sends its approval with apply_edits.
#[tauri::command]
pub async fn guard_ask(conn_id: String, sql: String, guard_state: State<'_, GuardState>) -> Result<Option<guard::Ask>, String> {
    let conn = conns::find(&conn_id)?;
    let c = guard::classify(&sql, conn.engine);
    guard::check(&c, &conn, None, &guard_state).await
}

/// What applying a save did, for any SQL driver's error `E`
pub(in crate::db) enum Applied<E> {
    /// the rows changed (DDL: the statements run), and after_commit's error
    Done(u64, Option<String>),
    /// statement `index` changed `n` rows, not the count it must: rolled back
    Miss {
        index: usize,
        n: u64,
    },
    Failed {
        index: usize,
        err: E,
    },
    /// Stop or the statement timeout stopped it (Stop.ended: whether ypacapy closed the connection to stop it)
    Stopped(Stop),
}

/// How many rows statement `index` must change: Some(n), or None when it isn't checked. Without `counts`, a grid
/// save's rule: exactly one row, and DDL only has to run. With them, each statement's own (an import's batch, its
/// row count); one past their end isn't checked.
pub(in crate::db) fn expected(counts: Option<&[Option<u64>]>, ddl: bool, index: usize) -> Option<u64> {
    match counts {
        None if ddl => None,
        None => Some(1),
        Some(c) => c.get(index).copied().flatten(),
    }
}

/// A statement that changed `n` rows against what it must (`want`, from `expected`). None: it counts as applied;
/// otherwise the miss that rolls the save back.
pub(in crate::db) fn missed<E>(index: usize, want: Option<u64>, n: u64) -> Option<Applied<E>> {
    match want {
        Some(w) if w != n => Some(Applied::Miss { index, n }),
        _ => None,
    }
}

/// What a save did, given what its transaction `committed` (EditRequest.committed): Stop or the timeout after the
/// commit only stopped after_commit, so the rows are saved and the stop is after_commit's error. Told as a cancelled
/// save, it would read as rolled back, and importing again would insert every row twice.
fn stands<E>(applied: Applied<E>, committed: Option<u64>) -> Applied<E> {
    match (applied, committed) {
        (Applied::Stopped(stop), Some(n)) => {
            let why = if stop.timed_out() { "the statement timeout stopped it" } else { "Stopped before it finished" };
            Applied::Done(n, Some(why.into()))
        }
        (applied, _) => applied,
    }
}

/// The text the write guard reads for a save. A grid save: all of it. An import (`counts` given) sends thousands of
/// rows in statements of one shape, up to a megabyte: the first is read, and any statement that opens with another
/// word than the first does, and after_commit, so every kind still gets asked about without reading every row.
fn guarded(req: &EditRequest) -> String {
    let lead = |s: &str| s.split_whitespace().next().unwrap_or("").to_string();
    let first = req.statements.first().map(|s| lead(s)).unwrap_or_default();
    let read = req.statements.iter().enumerate().filter(|(i, s)| req.counts.is_none() || *i == 0 || !lead(s).eq_ignore_ascii_case(&first));
    read.map(|(_, s)| s).chain(&req.after_commit).map(|s| format!("{s};")).collect::<Vec<_>>().join("\n")
}

/// An import's batch as the console shows it: its head and how much was left out. A batch holds up to 500 rows of
/// values; the console and History keep what it was, not every row again (the file has them).
pub(in crate::db) fn shown(s: &str, import: bool) -> String {
    const KEEP: usize = 2000;
    if !import || s.len() <= KEEP {
        return s.to_string();
    }
    let cut = (0..=KEEP).rev().find(|i| s.is_char_boundary(*i)).unwrap_or(0);
    format!("{} … ({} more characters)", &s[..cut], s.len() - cut)
}

/// An import's History entry: the first batch up to its values, the row and statement counts, and the statement run
/// after the commit. Not the batches: ~1 MB of values per import would bloat History and can't be run again as is.
pub(in crate::db) fn import_entry(req: &EditRequest) -> String {
    let first = req.statements.first().map(String::as_str).unwrap_or_default();
    let head = first.to_ascii_lowercase().find(" values ").map_or(first, |i| &first[..i]);
    let rows: u64 = req.counts.iter().flatten().flatten().sum();
    let mut out =
        format!("{head} values …;\n-- {} in {}, one transaction", console::count(rows as usize, "row"), console::count(req.statements.len(), "statement"));
    if let Some(a) = &req.after_commit {
        out.push_str(&format!("\n{a};"));
    }
    out
}

/// A save on any SQL engine, `K` being its open connection: the write guard; the connection's open one for the
/// request's database (one that doesn't open is a failed connect); the driver's `apply` on it, with the statement
/// timeout in seconds; then the outcome (the row a miss or an error stopped on) and the run's end (`conclude`: a
/// failed connect worded, a lost connection marked, the history entry). `failed` words the driver's error for the
/// statement it stopped on (or the whole save's text).
pub(in crate::db) async fn save<K: Kept, E>(
    mut req: EditRequest,
    conn: &Conn,
    cx: Ctx<'_>,
    apply: impl AsyncFnOnce(&K, &EditRequest, u64) -> Result<Applied<E>, Failed<E>>,
    failed: impl Fn(&E, &str, u64) -> RunOutcome,
) -> Result<EditOutcome, String> {
    let sql = if req.counts.is_some() { import_entry(&req) } else { req.statements.iter().map(|s| format!("{s};")).collect::<Vec<_>>().join("\n") };
    let c = guard::classify(&guarded(&req), conn.engine);
    if let Some(ask) = guard::check(&c, conn, req.approval.take(), cx.guard).await? {
        return Ok(EditOutcome { outcome: RunOutcome::Ask(ask), statement: None, after_error: None });
    }
    // Stop (cancel_query) finds the save under its run id while it runs
    let _running = req.run_id.clone().map(|id| {
        let (token, running) = cx.db.track(&id);
        req.token = token;
        running
    });
    let started_at = conns::now_ms();
    let t = Instant::now();
    let database = req.database.clone().unwrap_or_default();
    let timeout_s = conn.timeout_s(cx.settings);
    let res = match cx.db.open::<K>(conn, &database).await {
        Ok(open) => apply(&open, &req, timeout_s).await.map(|a| (stands(a, req.committed.get().copied()), open.server().to_string())),
        Err(e) => Err(Failed::Connect(e)),
    };
    let ms = t.elapsed().as_millis() as u64;
    let statement = match &res {
        Ok((Applied::Miss { index, .. } | Applied::Failed { index, .. }, _)) => Some(*index),
        _ => None,
    };
    let after_error = match &res {
        Ok((Applied::Done(_, e), _)) => e.clone(),
        _ => None,
    };
    let ended = match res {
        Ok((Applied::Done(n, _), server)) => Ok(RunOutcome::Done(RunDone {
            sets: vec![],
            messages: vec![if req.ddl {
                format!("{} ran", console::count(n as usize, "statement"))
            } else {
                format!("{} changed", console::count(n as usize, "row"))
            }
            .into()],
            ms,
            affected: if req.ddl { None } else { Some(n) },
            ddl: req.ddl,
            last_is_query: false,
            server,
            ..Default::default()
        })),
        // an import's batch: the count it had to change was its own
        Ok((Applied::Miss { index, n }, _)) if req.counts.is_some() => Ok(RunOutcome::Error(RunError {
            title: format!("A statement changed {n} rows, not {}", expected(req.counts.as_deref(), req.ddl, index).unwrap_or_default()),
            says: Some(shown(&req.statements[index], true)),
            message: "The transaction was rolled back, so nothing was saved.".into(),
            ms,
            ..Default::default()
        })),
        Ok((Applied::Miss { index, n }, _)) => Ok(RunOutcome::Error(RunError {
            title: if n == 0 { "A row to change was not found".into() } else { format!("A change matched {n} rows, not one") },
            says: Some(req.statements[index].clone()),
            message: "The transaction was rolled back, so nothing was saved.".into(),
            hint: Some(if n == 0 {
                "The row may have been changed or deleted since it was read. Refresh, then edit again.".into()
            } else {
                "Its key does not pick out a single row.".into()
            }),
            ms,
            ..Default::default()
        })),
        Ok((Applied::Failed { index, err }, _)) => {
            let mut out = failed(&err, &req.statements[index], ms);
            // the statement is one line ypacapy wrote: where the server stopped in it says nothing about the row
            if let RunOutcome::Error(e) = &mut out {
                if !e.lost() {
                    e.hint = None;
                }
            }
            Ok(out)
        }
        Ok((Applied::Stopped(stop), _)) => Ok(RunOutcome::cancelled(ms, stop)),
        Err(Failed::Connect(e)) => Err(e),
        Err(Failed::Busy(words)) => Ok(RunOutcome::Error(busy_error(words, ms, &[]))),
        Err(Failed::Run(e)) => Ok(failed(&e, &sql, ms)),
    };
    let outcome = conclude(cx, conn, ms, ended, Some(Entry { database, text: sql, started_at, rows: sql_rows })).await;
    Ok(EditOutcome { outcome, statement, after_error })
}

#[cfg(test)]
#[path = "edits_tests.rs"]
mod tests;

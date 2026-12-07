//! Saving changes on any SQL engine: grid edits and the column editor's ALTERs. The request, the write guard, the
//! statement timeout, the outcome and History, around each driver's own `apply` (sqlx here, SQL Server in
//! mssql/edits.rs, DuckDB in duckdb/edits.rs).

use super::*;

/// Changes made in the result grid: one UPDATE or DELETE per row, each keyed by the row's primary key.
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EditRequest {
    pub(in crate::db) conn_id: String,
    pub(in crate::db) database: Option<String>,
    pub(in crate::db) statements: Vec<String>,
    pub(in crate::db) approval: Option<Approval>,
    /// a table's structure (Columns › Review SQL): statements change no rows, and the schema tree is stale after
    #[serde(default)]
    pub(in crate::db) ddl: bool,
    /// the console history's label: the table's name ("orders" gives "orders · Save")
    pub(in crate::db) table: String,
}

/// All statements in one transaction; each must change exactly one row, or nothing is kept. DDL changes no
/// rows: it only has to run. (MySQL commits DDL on its own; the column editor sends it one ALTER.)
/// Console history: BEGIN, each statement (flag write), then COMMIT, or ROLLBACK after the one that missed; the one
/// the timeout stopped, as timed out.
pub(super) async fn apply(open: &Open, stmts: &[String], timeout_s: u64, ddl: bool) -> Result<Applied<sqlx::Error>, sqlx::Error> {
    let work = async {
        on_pool!(&open.pool, p => {
            let mut tx = console::sent("begin").run(p.begin(), console::ok, err_text).await?;
            match statements(&mut *tx, stmts, ddl, |c, s| c.changed(s), err_text).await {
                Ok(n) => {
                    console::sent("commit").run(tx.commit(), console::ok, err_text).await?;
                    Ok::<_, sqlx::Error>(Applied::Done(n))
                }
                Err(missed) => {
                    // nothing is kept: roll back now (dropping the transaction would too, a moment later)
                    let _ = console::sent("rollback").run(tx.rollback(), console::ok, err_text).await;
                    Ok(missed)
                }
            }
        })
    };
    timed(timeout_s, work, || {}).await
}

/// A save's statements in the transaction open on `c`, each through `exec`. Console history: each statement (flag
/// write; a count other than one, flag err). Ok: how many ran, all applied, for the commit; Err: the miss or the
/// failure that rolls the save back.
pub(in crate::db) async fn statements<C, E>(
    c: &mut C,
    stmts: &[String],
    ddl: bool,
    mut exec: impl for<'a> FnMut(&'a mut C, &'a str) -> BoxFuture<'a, Result<u64, E>>,
    err_text: impl Fn(&E) -> String,
) -> Result<u64, Applied<E>> {
    for (index, s) in stmts.iter().enumerate() {
        let r = console::sent(s.as_str())
            .run_with(exec(c, s), |l, r| match r {
                Ok(_) if ddl => l.flag(Flag::Write),
                Ok(n) => l.result(format!("{n} affected")).flag(if *n == 1 { Flag::Write } else { Flag::Err }),
                Err(e) => l.err(err_text(e)),
            })
            .await;
        match r {
            Ok(n) => {
                if let Some(m) = missed(index, ddl, n) {
                    return Err(m);
                }
            }
            Err(err) => return Err(Applied::Failed { index, err }),
        }
    }
    Ok(stmts.len() as u64)
}

/// A save's work under the statement timeout (0: none). When the timeout ends it, `stop` runs, then the calls
/// still waiting are told as timed out.
pub(in crate::db) async fn timed<E>(timeout_s: u64, work: impl std::future::Future<Output = Result<Applied<E>, E>>, stop: impl FnOnce()) -> Result<Applied<E>, E> {
    if timeout_s == 0 {
        return work.await;
    }
    match tokio::time::timeout(Duration::from_secs(timeout_s), work).await {
        Ok(r) => r,
        Err(_) => {
            stop();
            console::stopped(true);
            Ok(Applied::TimedOut)
        }
    }
}

/// What a save answers: the run's outcome, and for a failed or missed change the index of its statement in the
/// request, so the grid can mark that row.
#[derive(Serialize)]
pub struct EditOutcome {
    #[serde(flatten)]
    pub(in crate::db) outcome: RunOutcome,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(in crate::db) statement: Option<usize>,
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
    let what = format!("{} · Save", req.table);
    let cx = Ctx { db: &state, settings: &settings, guard: &guard_state, store: &store };
    console::scope(&conn.id, Who::App, what, driver(conn.engine).apply_edits(req, &conn, cx)).await
}

/// A save on a sqlx pool (PostgreSQL, MySQL, SQLite, CockroachDB)
pub(in crate::db) async fn sqlx_apply_edits(mut req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let approval = req.approval.take();
    let (st, req): (&DbState, &EditRequest) = (cx.db, &req);
    let apply = |database: String, timeout_s: u64| async move {
        let open = st.get(conn, &database).await?;
        apply(&open, &req.statements, timeout_s, req.ddl).await.map(|a| (a, open.server.clone()))
    };
    save(req, approval, conn, cx, apply, |e, stmt, ms| run_error(e, conn.engine, stmt, conn, ms)).await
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
    Done(u64),
    /// statement `index` changed `n` rows, not one: rolled back
    Miss { index: usize, n: u64 },
    Failed { index: usize, err: E },
    TimedOut,
}

/// A grid save's rule for one statement: it must change exactly one row; DDL only has to run. None: it counts
/// as applied; otherwise the miss that rolls the save back.
pub(in crate::db) fn missed<E>(index: usize, ddl: bool, n: u64) -> Option<Applied<E>> {
    if ddl || n == 1 {
        None
    } else {
        Some(Applied::Miss { index, n })
    }
}

/// A save on any SQL engine around its driver's `apply`: the write guard, the statement timeout, the outcome
/// (the row a miss or an error stopped on), a lost connection marked, and the history entry. `failed` words the
/// driver's error for the statement it stopped on (or the whole save's text).
pub(in crate::db) async fn save<E, Fut>(
    req: &EditRequest,
    approval: Option<Approval>,
    conn: &Conn,
    cx: Ctx<'_>,
    apply: impl FnOnce(String, u64) -> Fut,
    failed: impl Fn(&E, &str, u64) -> RunOutcome,
) -> Result<EditOutcome, String>
where
    Fut: std::future::Future<Output = Result<(Applied<E>, String), E>>,
{
    let Ctx { db: state, settings, guard: guard_state, store } = cx;
    let sql = req.statements.iter().map(|s| format!("{s};")).collect::<Vec<_>>().join("\n");
    let c = guard::classify(&sql, conn.engine);
    if let Some(ask) = guard::check(&c, conn, approval, guard_state).await? {
        return Ok(EditOutcome { outcome: RunOutcome::Ask(ask), statement: None });
    }
    let started_at = conns::now_ms();
    let t = Instant::now();
    let database = req.database.clone().unwrap_or_default();
    let timeout_s = conn.timeout_s(settings);
    let res = apply(database.clone(), timeout_s).await;
    let ms = t.elapsed().as_millis() as u64;
    let statement = match &res {
        Ok((Applied::Miss { index, .. } | Applied::Failed { index, .. }, _)) => Some(*index),
        _ => None,
    };
    let outcome = match res {
        Ok((Applied::Done(n), server)) => RunOutcome::Done(RunDone {
            sets: vec![],
            messages: vec![if req.ddl { format!("{} ran", console::count(n as usize, "statement")) } else { format!("{} changed", console::count(n as usize, "row")) }.into()],
            ms,
            limit: None,
            affected: if req.ddl { None } else { Some(n) },
            ddl: req.ddl,
            last_is_query: false,
            server,
            ..Default::default()
        }),
        Ok((Applied::Miss { index, n }, _)) => RunOutcome::Error(RunError {
            title: if n == 0 { "A row to change was not found".into() } else { format!("A change matched {n} rows, not one") },
            says: Some(req.statements[index].clone()),
            message: "The transaction was rolled back, so nothing was saved.".into(),
            hint: Some(if n == 0 { "The row may have been changed or deleted since it was read. Refresh, then edit again.".into() } else { "Its key does not pick out a single row.".into() }),
            ms,
            ..Default::default()
        }),
        Ok((Applied::Failed { index, err }, _)) => {
            let mut out = failed(&err, &req.statements[index], ms);
            // the statement is one line ypacapy wrote: where the server stopped in it says nothing about the row
            if let RunOutcome::Error(e) = &mut out {
                if !e.lost() {
                    e.hint = None;
                }
            }
            out
        }
        Ok((Applied::TimedOut, _)) => RunOutcome::Cancelled { ms, timeout: true },
        Err(e) => failed(&e, &sql, ms),
    };
    if outcome.lost() {
        state.lose(conn).await;
    }
    if conn.keeps_history(settings) {
        remember(store, conn, database, sql, started_at, ms, &outcome, sql_rows).await;
    }
    Ok(EditOutcome { outcome, statement })
}

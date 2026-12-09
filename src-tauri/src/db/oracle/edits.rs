//! Oracle's grid saves and the column editor's ALTERs, through edits.rs's save(): one transaction on a session of its
//! own. Oracle starts a transaction with the first change, so `set transaction read write` opens it in words the console
//! can show. DDL commits on its own, before and after it runs, as MySQL's does: the column editor's ALTERs land one by
//! one, and a failed one leaves the ones before it in place.
//!
//! The statements run as the app wrote them, Oracle's literals in them (to_date, to_timestamp_tz, hextoraw); a row is
//! picked out by its primary key, or by `rowid = chartorowid('…')` on a table without one.

use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};

use super::*;
use crate::db::edits::{save, transaction, Applied, TxWords};
use crate::db::sql_run::Failed;

/// What opens, keeps and drops a save's transaction on Oracle
const TX: TxWords = TxWords { begin: "set transaction read write", commit: "commit", rollback: "rollback" };

/// One statement on the save's session, off the async threads: the rows it changed (0 for DDL). After the timeout
/// (`stop`) nothing more is sent but the rollback. A lost session is spoiled.
async fn exec(s: Arc<Leased>, stop: Arc<AtomicBool>, sql: String) -> Result<u64, OrErr> {
    if stop.load(Ordering::SeqCst) && sql != TX.rollback {
        return Err(OrErr::Other("The statement timeout passed, so ypacapy didn't send it.".into()));
    }
    tokio::task::spawn_blocking(move || {
        let r = s.conn.execute(&sql, &[]).map(|r| r.rows_affected()).map_err(OrErr::from);
        if matches!(&r, Err(e) if e.lost()) {
            s.spoil();
        }
        r
    })
    .await
    .map_err(joined)?
}

/// The grid's changes (or the column editor's ALTERs) in one transaction: each change must hit exactly one row, or
/// everything rolls back; DDL only has to run. The statement timeout stops the one running (`timed`); the session's
/// calls give up CALL_GRACE past it meanwhile. A begin or a commit that failed leaves the session in a state nobody
/// knows: spoiled.
pub async fn apply_edits(mut req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let approval = req.approval.take();
    let req = &req;
    let apply = |_database: String, timeout_s: u64| async move {
        let open = cx.db.open::<OrOpen>(conn, "").await.map_err(Failed::Connect)?;
        let s = Arc::new(open.session(conn).await?);
        call_timeout(&s, call_wait(timeout_s));
        let stop = Arc::new(AtomicBool::new(false));
        let mut on = (s.clone(), stop.clone());
        let work = transaction(&mut on, &TX, &req.statements, req.ddl, |on, sql| Box::pin(exec(on.0.clone(), on.1.clone(), sql.to_string())), |e: &OrErr| e.to_string());
        let out = timed(&open, &s, &stop, timeout_s, work).await;
        if out.is_err() {
            s.spoil();
        }
        if s.kept() {
            call_timeout(&s, Some(IDLE_CALL));
        }
        Ok::<_, Failed<OrErr>>(out.map(|a| (a, open.server.clone()))?)
    };
    save(req, approval, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[])).await
}

/// A save's work under the statement timeout (0: none). When the timeout comes first, nothing more is sent (`stop`),
/// the statement running gets the cancel (Sessions::interrupt, which spoils the session), and the save gets STOP_WAIT
/// to come back (stop_blocking): one that committed meanwhile is saved; anything else is the timeout, and rolls back
/// as its session closes.
async fn timed(open: &OrOpen, s: &Arc<Leased>, stop: &AtomicBool, timeout_s: u64, work: impl Future<Output = Result<Applied<OrErr>, OrErr>>) -> Result<Applied<OrErr>, OrErr> {
    match stop_blocking(&open.sessions, s, work, stop, &CancellationToken::new(), timeout_s).await {
        Ok(r) => r,
        Err((_, _, Some(Ok(Applied::Done(n))))) => Ok(Applied::Done(n)),
        Err((_, how, _)) => {
            // the calls still waiting are told as timed out
            console::stopped(true);
            Ok(Applied::TimedOut { closed: matches!(how, Stopping::Shut) })
        }
    }
}

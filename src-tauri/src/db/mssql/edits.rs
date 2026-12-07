//! SQL Server's grid saves, through db.rs's save(): one transaction with xact_abort on.

use super::run::run_error;
use super::*;
use crate::db::edits::{save, timed, transaction, TxWords};
use crate::db::sql_run::Failed;

/// xact_abort on, so an error rolls everything back; the rollback only when a transaction is still open
const TX: TxWords = TxWords { begin: "set xact_abort on; begin tran", commit: "commit", rollback: "if @@trancount > 0 rollback" };

/// The grid's changes in one transaction (xact_abort on): each statement must change exactly one row, or
/// everything rolls back. DDL from the column editor only has to run. The count is the statement's own DONE,
/// the last one: a trigger's counts come before it.
pub async fn apply_edits(mut req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let approval = req.approval.take();
    let req = &req;
    let apply = |database: String, timeout_s: u64| async move {
        let open = cx.db.open::<SOpen>(conn, &database).await.map_err(Failed::Connect)?;
        let mut lease = open.lease().await.map_err(|e| Failed::Connect(open_err(&e)))?;
        let work = transaction(lease.client(), &TX, &req.statements, req.ddl, |c, s| Box::pin(run_count(c, s)), ms_err);
        let out = timed(timeout_s, work, || {}).await;
        match &out {
            // stopped mid-statement: closing the connection rolls the transaction back on the server
            Ok(Applied::TimedOut) => lease.keep = false,
            Err(e) if is_lost(e) => lease.keep = false,
            _ => {}
        }
        Ok::<_, Failed<TError>>(out.map(|a| (a, open.server.clone()))?)
    };
    save(req, approval, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[], None, 1)).await
}

/// Runs one statement and reads its whole reply; the rows it changed, by its last DONE count
async fn run_count(c: &mut MsClient, sql: &str) -> Result<u64, TError> {
    let mut s = c.simple_query(sql).await?;
    while s.try_next().await?.is_some() {}
    Ok(s.take_notes().into_iter().filter_map(|n| if let StreamNote::RowCount(k) = n { Some(k) } else { None }).next_back().unwrap_or(0))
}

//! SQL Server's grid saves, through edits.rs's save(): one transaction with xact_abort on.

use super::run::run_error;
use super::*;
use crate::db::edits::{save, timed, transaction, TxWords};
use crate::db::sql_run::Failed;

/// xact_abort on, so an error rolls everything back; the rollback only when a transaction is still open.
/// implicit_transactions off, since a run may have left it on: begin tran would then open two levels, and the commit
/// close only one
const TX: TxWords =
    TxWords { begin: "set implicit_transactions off; set xact_abort on; begin tran", commit: "commit", rollback: "if @@trancount > 0 rollback" };

/// The grid's changes in one transaction (xact_abort on): each statement must change exactly one row, or
/// everything rolls back. DDL from the column editor only has to run. The count is the statement's own DONE,
/// the last one: a trigger's counts come before it.
pub(super) async fn apply_edits(req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let apply = async |open: &SOpen, req: &EditRequest, timeout_s: u64| -> Result<Applied<TError>, Failed<TError>> {
        let mut lease = open.lease().await?;
        let work = transaction(&mut lease, &TX, req, |c, s| Box::pin(run_count(c, s)), ms_err);
        let out = timed(timeout_s, &req.token, work, || {}).await;
        // anything other than a clean commit or clean rollback (or a stop mid-statement) spoils the lease;
        // a clean lease resets xact_abort off before going back to idle
        let clean = matches!(&out, Ok((a, true)) if !matches!(a, Applied::Stopped(_)));
        if !clean || run_count(&mut lease, "set xact_abort off").await.is_err() {
            lease.spoil();
        }
        out.map(|(a, _)| a).map_err(Failed::Run)
    };
    save(req, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[], None, 1)).await
}

/// Runs one statement and reads its whole reply; the rows it changed, by its last DONE count. Only a DONE that carries
/// a count gives one: Import's `set identity_insert … on; insert …; set identity_insert … off` counts its INSERT, the
/// SETs' DONEs having none.
async fn run_count(c: &mut MsClient, sql: &str) -> Result<u64, TError> {
    let mut s = c.simple_query(sql).await?;
    while s.try_next().await?.is_some() {}
    Ok(s.take_notes().into_iter().filter_map(|n| if let StreamNote::RowCount(k) = n { Some(k) } else { None }).next_back().unwrap_or(0))
}

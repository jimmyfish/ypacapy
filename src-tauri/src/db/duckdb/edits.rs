//! DuckDB's grid saves and the column editor's ALTERs, through edits.rs's save(): one transaction on a session of its
//! own in the helper. DuckDB's DDL is transactional, so the column editor's statements land all together or not at all.

use super::helper::Session;
use super::run::{run_error, DkErr};
use super::*;
use crate::db::edits::{save, timed, transaction, Applied, TX};
use crate::db::sql_run::Failed;
use crate::db::sql_run::RunErr;

/// One statement on the save's session: the rows it changed (0 for DDL). A shared reference as transaction's state,
/// so the timeout can interrupt the session while the transaction holds it.
async fn exec(c: &mut &Session, sql: &str) -> Result<u64, DkErr> {
    c.execute(sql).await.map_err(DkErr)
}

/// The grid's changes (or the column editor's ALTERs) in one transaction: each change must hit exactly one row, or
/// everything rolls back; DDL only has to run. The statement timeout interrupts the one running, and the session
/// closing (after it, in the helper's order) rolls the transaction back.
pub async fn apply_edits(req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let apply = async |open: &DkOpen, req: &EditRequest, timeout_s: u64| -> Result<Applied<DkErr>, Failed<DkErr>> {
        let session = open.db.session(None, false).await.map_err(DkErr)?;
        let mut c = &session;
        let work = transaction(&mut c, &TX, req, |c, s| Box::pin(exec(c, s)), DkErr::text);
        // the statement stops between chunks; the session's close (it's dropped after), queued behind it, rolls the
        // rest back
        timed(timeout_s, &req.token, work, || session.interrupt()).await.map(|(a, _)| a).map_err(Failed::Run)
    };
    save(req, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[])).await
}

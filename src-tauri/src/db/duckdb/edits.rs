//! DuckDB's grid saves and the column editor's ALTERs, through edits.rs's save(): one transaction on a session of its
//! own in the helper. DuckDB's DDL is transactional, so the column editor's statements land all together or not at all.

use super::run::{run_error, DkErr};
use super::*;
use crate::db::edits::{save, timed, transaction, Applied, TX};
use crate::db::sql_run::Failed;
use crate::db::sql_run::RunErr;

/// The save's session on the file's helper
struct Save {
    db: Arc<Db>,
    sid: u64,
}

/// One statement on the save's session: the rows it changed (0 for DDL)
async fn exec(c: &mut Save, sql: &str) -> Result<u64, DkErr> {
    match c.db.call(Op::Execute { sid: c.sid, sql: sql.to_string() }).await.map_err(DkErr)? {
        Reply::Changed { n } => Ok(n),
        _ => Err(DkErr(unexpected())),
    }
}

/// The grid's changes (or the column editor's ALTERs) in one transaction: each change must hit exactly one row, or
/// everything rolls back; DDL only has to run. The statement timeout interrupts the one running, and the session
/// closing (after it, in the helper's order) rolls the transaction back.
pub async fn apply_edits(req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let apply = async |open: &DkOpen, req: &EditRequest, timeout_s: u64| -> Result<Applied<DkErr>, Failed<DkErr>> {
        let sid = match open.db.call(Op::Session { schema: None, progress: false }).await.map_err(DkErr)? {
            Reply::Session { sid } => sid,
            _ => return Err(Failed::Run(DkErr(unexpected()))),
        };
        let mut c = Save { db: open.db.clone(), sid };
        let work = transaction(&mut c, &TX, req, |c, s| Box::pin(exec(c, s)), DkErr::text);
        // the statement stops between chunks; the session's close, queued behind it, rolls the rest back
        let out = timed(timeout_s, &req.token, work, || open.db.tell(Op::Interrupt { sid })).await;
        open.db.tell(Op::Close { sid });
        out.map_err(Failed::Run)
    };
    save(req, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[])).await
}

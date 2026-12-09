//! DuckDB's grid saves and the column editor's ALTERs, through edits.rs's save(): one transaction on a connection of
//! its own. DuckDB's DDL is transactional, so the column editor's statements land all together or not at all.

use ::duckdb::Connection;

use super::run::{run_error, DkErr};
use crate::db::sql_run::RunErr;
use super::*;
use crate::db::edits::{save, timed, transaction, Applied, TX};
use crate::db::sql_run::Failed;

/// One statement on the save's connection, off the async threads: the rows it changed (0 for DDL)
async fn exec(c: &Arc<StdMutex<Connection>>, sql: &str) -> Result<u64, DkErr> {
    let (c, sql) = (c.clone(), sql.to_string());
    tokio::task::spawn_blocking(move || {
        let c = c.lock().map_err(|e| DkErr(e.to_string()))?;
        c.execute(&sql, []).map(|n| n as u64).map_err(DkErr::from)
    })
    .await
    .map_err(|e| DkErr(e.to_string()))?
}

/// The grid's changes (or the column editor's ALTERs) in one transaction: each change must hit exactly one row, or
/// everything rolls back; DDL only has to run. The statement timeout interrupts the one running, and the connection
/// going away rolls the transaction back.
pub async fn apply_edits(req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let apply = async |open: &DkOpen, req: &EditRequest, timeout_s: u64| -> Result<Applied<DkErr>, Failed<DkErr>> {
        let session = open.db.session().map_err(DkErr)?;
        let interrupt = session.interrupt_handle();
        let mut c = Arc::new(StdMutex::new(session));
        let work = transaction(&mut c, &TX, &req.statements, req.ddl, |c, s| Box::pin(exec(c, s)), DkErr::text);
        // the statement stops between chunks; its connection, dropped when it does, rolls the rest back
        let out = timed(timeout_s, work, || interrupt.interrupt()).await;
        out.map_err(Failed::Run)
    };
    save(req, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[])).await
}

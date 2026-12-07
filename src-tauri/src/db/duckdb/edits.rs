//! DuckDB's grid saves and the column editor's ALTERs, through edits.rs's save(): one transaction on a connection of
//! its own. DuckDB's DDL is transactional, so the column editor's statements land all together or not at all.

use ::duckdb::Connection;

use super::run::{run_error, DkErr};
use super::*;
use crate::db::edits::{save, statements, timed};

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
pub async fn apply_edits(mut req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let approval = req.approval.take();
    let req = &req;
    let apply = |_database: String, timeout_s: u64| async move {
        let open = cx.db.duckdb(conn).await.map_err(DkErr)?;
        let session = open.db.session().map_err(DkErr)?;
        let interrupt = session.interrupt_handle();
        let mut c = Arc::new(StdMutex::new(session));
        let work = async {
            console::sent("begin").run(exec(&c, "begin"), console::ok, DkErr::text).await?;
            Ok::<_, DkErr>(match statements(&mut c, &req.statements, req.ddl, |c, s| Box::pin(exec(c, s)), DkErr::text).await {
                Ok(n) => {
                    console::sent("commit").run(exec(&c, "commit"), console::ok, DkErr::text).await?;
                    Applied::Done(n)
                }
                Err(missed) => {
                    let _ = console::sent("rollback").run(exec(&c, "rollback"), console::ok, DkErr::text).await;
                    missed
                }
            })
        };
        // the statement stops between chunks; its connection, dropped when it does, rolls the rest back
        let out = timed(timeout_s, work, || interrupt.interrupt()).await;
        out.map(|a| (a, open.server.clone()))
    };
    save(req, approval, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[])).await
}

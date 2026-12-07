//! DuckDB's grid saves and the column editor's ALTERs, through edits.rs's save(): one transaction on a connection of
//! its own. DuckDB's DDL is transactional, so the column editor's statements land all together or not at all.

use ::duckdb::Connection;

use super::run::{run_error, DkErr};
use super::*;
use crate::db::edits::{missed, save};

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
        let c = Arc::new(StdMutex::new(session));
        let work = async {
            console::sent("begin").run(exec(&c, "begin"), console::ok, DkErr::text).await?;
            let mut total = 0;
            for (index, s) in req.statements.iter().enumerate() {
                let r = console::sent(s.as_str())
                    .run_with(exec(&c, s), |l, r| match r {
                        Ok(_) if req.ddl => l.flag(Flag::Write),
                        Ok(n) => l.result(format!("{n} affected")).flag(if *n == 1 { Flag::Write } else { Flag::Err }),
                        Err(e) => l.err(e.text()),
                    })
                    .await;
                let missed = match r {
                    Ok(n) => match missed(index, req.ddl, n) {
                        Some(m) => m,
                        None => {
                            total += 1;
                            continue;
                        }
                    },
                    Err(err) => Applied::Failed { index, err },
                };
                let _ = console::sent("rollback").run(exec(&c, "rollback"), console::ok, DkErr::text).await;
                return Ok(missed);
            }
            console::sent("commit").run(exec(&c, "commit"), console::ok, DkErr::text).await?;
            Ok::<_, DkErr>(Applied::Done(total))
        };
        let out = if timeout_s == 0 {
            work.await
        } else {
            match tokio::time::timeout(Duration::from_secs(timeout_s), work).await {
                Ok(r) => r,
                Err(_) => {
                    // the statement stops between chunks; its connection, dropped when it does, rolls the rest back
                    interrupt.interrupt();
                    console::stopped(true);
                    Ok(Applied::TimedOut)
                }
            }
        };
        out.map(|a| (a, open.server.clone()))
    };
    save(req, approval, conn, cx, apply, |e, _, ms| run_error(e, conn, ms, &[])).await
}

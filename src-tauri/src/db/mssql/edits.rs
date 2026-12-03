//! SQL Server's grid saves, through db.rs's save(): one transaction with xact_abort on.

use super::run::run_error;
use super::*;
use crate::db::edits::save;

/// The grid's changes in one transaction (xact_abort on): each statement must change exactly one row, or
/// everything rolls back. DDL from the column editor only has to run. The count is the statement's own DONE,
/// the last one: a trigger's counts come before it.
pub async fn apply_edits(mut req: EditRequest, conn: &Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<EditOutcome, String> {
    let approval = req.approval.take();
    let req = &req;
    let apply = |database: String, timeout_s: u64| async move {
        let open = state.mssql(conn, &database).await?;
        let mut lease = open.lease().await?;
        let work = async {
            let cl = lease.client();
            console::sent("set xact_abort on; begin tran").run(run_count(cl, "set xact_abort on; begin tran"), console::ok, ms_err).await?;
            let mut total = 0;
            for (index, s) in req.statements.iter().enumerate() {
                let r = console::sent(s.as_str())
                    .run_with(run_count(cl, s), |l, r| match r {
                        Ok(_) if req.ddl => l.flag(Flag::Write),
                        Ok(n) => l.result(format!("{n} affected")).flag(if *n == 1 { Flag::Write } else { Flag::Err }),
                        Err(e) => l.err(ms_err(e)),
                    })
                    .await;
                let missed = match r {
                    Ok(n) if req.ddl || n == 1 => {
                        total += 1;
                        continue;
                    }
                    Ok(n) => Applied::Miss { index, n },
                    Err(err) => Applied::Failed { index, err },
                };
                let _ = console::sent("if @@trancount > 0 rollback").run(run_count(cl, "if @@trancount > 0 rollback"), console::ok, ms_err).await;
                return Ok(missed);
            }
            console::sent("commit").run(run_count(cl, "commit"), console::ok, ms_err).await?;
            Ok::<_, TError>(Applied::Done(total))
        };
        let out = if timeout_s == 0 { work.await } else { tokio::time::timeout(Duration::from_secs(timeout_s), work).await.unwrap_or(Ok(Applied::TimedOut)) };
        match &out {
            // stopped mid-statement: closing the connection rolls the transaction back on the server
            Ok(Applied::TimedOut) => {
                lease.keep = false;
                console::stopped(true);
            }
            Err(e) if is_lost(e) => lease.keep = false,
            _ => {}
        }
        out.map(|a| (a, open.server.clone()))
    };
    save(req, approval, conn, state, settings, guard_state, store, apply, |e, _, ms| run_error(e, conn, ms, &[], None, 1)).await
}

/// Runs one statement and reads its whole reply; the rows it changed, by its last DONE count
async fn run_count(c: &mut MsClient, sql: &str) -> Result<u64, TError> {
    let mut s = c.simple_query(sql).await?;
    while s.try_next().await?.is_some() {}
    Ok(s.take_notes().into_iter().filter_map(|n| if let StreamNote::RowCount(k) = n { Some(k) } else { None }).next_back().unwrap_or(0))
}

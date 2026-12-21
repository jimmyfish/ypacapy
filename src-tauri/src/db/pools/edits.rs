//! A grid save on a sqlx pool (PostgreSQL, MySQL, SQLite, CockroachDB): the shared save (edits.rs) around one
//! transaction on a pooled connection.

use super::*;
use crate::db::edits::{save, timed, transaction, Applied, EditOutcome, EditRequest, TX};

/// All statements in one transaction; each must change exactly one row, or nothing is kept. DDL changes no
/// rows: it only has to run. (MySQL commits DDL on its own; the column editor sends it one ALTER.)
/// Console history: BEGIN, each statement (flag write), then COMMIT, or ROLLBACK after the one that missed; the one
/// the timeout stopped, as timed out.
pub(in crate::db) async fn apply(open: &Open, req: &EditRequest, timeout_s: u64) -> Result<Applied<sqlx::Error>, sqlx::Error> {
    let work = async {
        on_pool!(&open.pool, p => {
            let mut c = Settled { c: p.acquire().await?, settled: false };
            let out = transaction(&mut c, &TX, req, |c, s| c.c.changed(s), err_text).await;
            // a commit or a rollback that succeeded leaves the connection clean; anything else (an error on begin or
            // commit, a failed rollback, the timeout dropping this) closes it, which ends the transaction on the server
            c.settled = matches!(&out, Ok((_, true)));
            out
        })
    };
    timed(timeout_s, &req.token, work, || {}).await.map(|(a, _)| a)
}

/// A pooled connection a save's transaction runs on: closed instead of going back to the pool unless the
/// transaction settled
struct Settled<DB: sqlx::Database> {
    c: sqlx::pool::PoolConnection<DB>,
    settled: bool,
}

impl<DB: sqlx::Database> Drop for Settled<DB> {
    fn drop(&mut self) {
        if !self.settled {
            self.c.close_on_drop();
        }
    }
}

/// A save on a sqlx pool (PostgreSQL, MySQL, SQLite, CockroachDB)
pub(in crate::db) async fn sqlx_apply_edits(req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
    let d = Dialect::of_conn(conn)?;
    let on = async |open: &Open, req: &EditRequest, timeout_s: u64| apply(open, req, timeout_s).await.map_err(|e| failed(&open.pool, e));
    save(req, conn, cx, on, |e, stmt, ms| run_error(e, stmt, d, conn, ms)).await
}

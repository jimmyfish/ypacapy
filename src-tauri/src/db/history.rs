//! A finished run's row in History.

use super::{ResultSet, RunDone, RunOutcome};
use crate::conns::Conn;
use crate::store::{HistoryEntry, LocalStore};

/// The SQL engines' count for History: the last result set's rows, else the rows the run changed
pub(in crate::db) fn sql_rows(sets: &[ResultSet], affected: &Option<u64>) -> Option<i64> {
    sets.last().map(|s| s.rows.len() as i64).or(affected.map(|a| a as i64))
}

/// Writes a finished run's History row; the caller checks the history setting. `rows` picks the count the row
/// shows from a done run's result sets and the rows it changed (SQL: the last set's rows first; the document and
/// key engines: what they changed first).
#[allow(clippy::too_many_arguments)]
pub(in crate::db) async fn remember(
    store: &LocalStore,
    conn: &Conn,
    database: String,
    sql: String,
    started_at: i64,
    ms: u64,
    outcome: &RunOutcome,
    rows: impl FnOnce(&[ResultSet], &Option<u64>) -> Option<i64>,
) {
    let (status, rows, error) = match outcome {
        RunOutcome::Done(RunDone { sets, affected, .. }) => ("ok", rows(sets, affected), None),
        RunOutcome::Error(e) => ("error", None, Some(e.title.clone())),
        _ => ("cancelled", None, None),
    };
    let entry = HistoryEntry {
        id: 0,
        conn_id: conn.id.clone(),
        conn_name: conn.name.clone(),
        engine: conn.engine,
        database,
        sql,
        started_at,
        ms: ms as i64,
        rows,
        status: status.into(),
        error,
    };
    let _ = store.add_history(entry).await;
}

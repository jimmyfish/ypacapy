//! Delete all keys under a prefix: a folder in the key tree (config:app:) is only a prefix, so what goes is every key
//! in the connection's database whose name starts with it, read by the tree or not. SCAN cursor MATCH <prefix>* from 0
//! until the cursor is 0 again, each batch it finds in one UNLINK (DEL on a Redis older than 4.0). Never KEYS. UNLINK
//! frees the memory off the server's main thread, so a big hash doesn't hold it.
//!
//! The write guard asks first, as for DEL; nothing is sent before it lets the run through. Stop ends it between
//! batches (or during a SCAN); an UNLINK already sent is waited for, so what it deleted is counted. The first error
//! ends it, in Redis's own words. A run the guard let through gets one History row, with the keys gone even when Stop or
//! an error ended it.

use std::collections::HashSet;

use tokio_util::sync::CancellationToken;

use super::cli::{Cmd, RedisGuard};
use super::*;
use crate::db::kinds::{self, Class, OpGuard};
use crate::guard::Ask;
use crate::store::HistoryEntry;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct PrefixDelete {
    pub conn_id: String,
    pub run_id: String,
    pub prefix: String,
    /// the keys the tree has read under the prefix
    pub known: Vec<String>,
    #[cfg_attr(test, ts(optional))]
    pub approval: Option<Approval>,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PrefixOutcome {
    /// the write guard asks first; call again with the approval (the same ask as a run's)
    Ask(Ask),
    #[serde(rename_all = "camelCase")]
    Done {
        gone: u64,
        /// DBSIZE after the run (-1 if it couldn't be read)
        total: i64,
        /// which of `known` were deleted (so the tree can drop them after Stop or an error)
        deleted: Vec<String>,
        /// Stop (cancel_query on run_id) ended it
        stopped: bool,
        /// Redis's own words when an error ended it (NOPERM, READONLY, lost connection)
        error: Option<String>,
        /// the error was a lost connection: the tab says Disconnected and offers Reconnect
        lost: bool,
    },
}

/// redis:prefix-progress, after each SCAN and its UNLINK
#[derive(Serialize, Clone)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct PrefixProgress {
    run_id: String,
    gone: u64,
    /// SCAN calls so far
    steps: u64,
    /// the COUNT each SCAN asks for
    count: u64,
    /// DBSIZE, read at the start
    total: i64,
}

/// SCAN's MATCH for every key that starts with `prefix`: its glob characters escaped, so sale[1]: matches only itself
pub(crate) fn match_pattern(prefix: &str) -> String {
    let mut p = String::with_capacity(prefix.len() + 1);
    for ch in prefix.chars() {
        if matches!(ch, '\\' | '*' | '?' | '[' | ']') {
            p.push('\\');
        }
        p.push(ch);
    }
    p.push('*');
    p
}

/// The server has no UNLINK (Redis before 4.0): ERR unknown command 'unlink' (Redis 7 quotes it with backticks)
pub(crate) fn unknown_unlink(msg: &str) -> bool {
    let m = msg.to_ascii_lowercase();
    m.contains("unknown command") && (m.contains("'unlink'") || m.contains("`unlink`"))
}

/// What ended a call: the server's error or a lost connection, or no answer within the statement timeout (s)
enum Failed {
    Redis(RedisError),
    Wait(u64),
}

/// The run as the guard's ask and History write it: UNLINK <prefix>*
fn line(prefix: &str) -> String {
    format!("UNLINK {}", arg_text(format!("{prefix}*").as_bytes()))
}

/// The guard on UNLINK <prefix>*, read the way the console reads that line: Some(the ask) when it wants an approval
/// first. The request's approval is spent here.
async fn ask(req: &mut PrefixDelete, conn: &Conn, cx: Ctx<'_>) -> Result<Option<Ask>, String> {
    let pattern = format!("{}*", req.prefix).into_bytes();
    let cmd = Cmd { args: vec![b"UNLINK".to_vec(), pattern], line: 0, text: line(&req.prefix) };
    let class = [<RedisGuard as OpGuard>::classify(&cmd)];
    let ops = kinds::ops_by::<RedisGuard>([(&cmd, &class[0])]);
    let targets = kinds::targets_by::<RedisGuard>([(&cmd, &class[0])]);
    guard::check_ops(ops, &targets, class[0] == Class::Unknown, conn, req.approval.take(), cx.guard).await
}

/// A run's History row; None for an ask, which ran nothing. Not history::remember's: that one keeps no count for a run
/// that was stopped or failed, and here the keys already deleted are gone.
fn history_entry(conn: &Conn, database: String, sql: String, started_at: i64, ms: u64, out: &PrefixOutcome) -> Option<HistoryEntry> {
    let PrefixOutcome::Done { gone, stopped, error, .. } = out else { return None };
    let status = match (error, stopped) {
        (Some(_), _) => "error",
        (None, true) => "cancelled",
        (None, false) => "ok",
    };
    Some(HistoryEntry {
        id: 0,
        conn_id: conn.id.clone(),
        conn_name: conn.name.clone(),
        engine: conn.engine,
        database,
        sql,
        started_at,
        ms: ms as i64,
        rows: Some(*gone as i64),
        status: status.into(),
        error: error.clone(),
    })
}

/// The guard, then the sweep on the browse connection, Stop reaching it under the request's run_id
pub(super) async fn delete(mut req: PrefixDelete, app: &AppHandle, cx: Ctx<'_>) -> Result<PrefixOutcome, String> {
    // an empty prefix matches every key: that's FLUSHDB, not a folder
    if req.prefix.is_empty() {
        return Err("A folder's prefix is never empty; nothing was sent.".into());
    }
    let conn = conns::find(&req.conn_id)?;
    if let Some(a) = ask(&mut req, &conn, cx).await? {
        return Ok(PrefixOutcome::Ask(a));
    }
    let (token, running) = cx.db.track(&req.run_id);
    let started_at = conns::now_ms();
    let t = Instant::now();
    let (out, database) = match cx.db.open::<ROpen>(&conn, "").await {
        Ok(open) => (sweep(&open, &conn, &req, app, cx, &token).await, open.db.to_string()),
        // nothing was sent; dropped only when nothing answered, as a run's open is
        Err(e) => {
            if e.lost {
                cx.db.lose(&conn);
            }
            let out = PrefixOutcome::Done { gone: 0, total: -1, deleted: vec![], stopped: false, error: Some(e.message), lost: e.lost };
            (out, conn.database.clone().unwrap_or_default())
        }
    };
    drop(running);
    if conn.keeps_history(cx.settings) {
        if let Some(row) = history_entry(&conn, database, line(&req.prefix), started_at, t.elapsed().as_millis() as u64, &out) {
            // a row that can't be written doesn't undo the delete
            let _ = cx.store.add_history(row).await;
        }
    }
    Ok(out)
}

async fn sweep(open: &ROpen, conn: &Conn, req: &PrefixDelete, app: &AppHandle, cx: Ctx<'_>, token: &CancellationToken) -> PrefixOutcome {
    let mut c = open.browse();
    let wait = conn.timeout_s(cx.settings);
    let count = conn.scan_count.filter(|n| *n > 0).unwrap_or(1000);
    let pattern = match_pattern(&req.prefix);
    // each known key once: SCAN may return a key twice
    let mut known: HashSet<&str> = req.known.iter().map(String::as_str).collect();
    let total = dbsize(&mut c, wait).await;
    let mut p = PrefixProgress { run_id: req.run_id.clone(), gone: 0, steps: 0, count: count as u64, total };
    let (mut deleted, mut stopped, mut failed) = (vec![], false, None);
    let mut del = "UNLINK";
    let mut cursor = 0u64;
    loop {
        if token.is_cancelled() {
            stopped = true;
            break;
        }
        let mut q = ::redis::cmd("SCAN");
        q.arg(cursor).arg("MATCH").arg(&pattern).arg("COUNT").arg(count);
        let line = format!("SCAN {cursor} MATCH {} COUNT {count}", arg_text(pattern.as_bytes()));
        let scan = console::sent(line).run(q.query_async::<(String, Vec<Vec<u8>>)>(&mut c), |(_, k)| console::count(k.len(), "key"), err_text);
        let (next, keys) = match race(scan, token, wait).await {
            Ok(Ok(r)) => r,
            Ok(Err(e)) => {
                failed = Some(Failed::Redis(e));
                break;
            }
            Err(stop) if stop.timed_out() => {
                failed = Some(Failed::Wait(wait));
                break;
            }
            Err(_) => {
                stopped = true;
                break;
            }
        };
        p.steps += 1;
        if !keys.is_empty() {
            match unlink(&mut c, &keys, &mut del, wait).await {
                Ok(n) => {
                    p.gone += n;
                    deleted.extend(keys.iter().map(|k| text(k)).filter(|k| known.remove(k.as_str())));
                }
                Err(f) => {
                    failed = Some(f);
                    break;
                }
            }
        }
        let _ = app.emit("redis:prefix-progress", p.clone());
        // "0" (or a cursor that isn't one) ends the scan; starting over from 0 would never end
        match next.parse::<u64>() {
            Ok(n) if n != 0 => cursor = n,
            _ => break,
        }
    }
    let gone_conn = matches!(&failed, Some(Failed::Redis(e)) if lost(e));
    let error = failed.map(|f| match f {
        Failed::Redis(e) => err_text(&e),
        Failed::Wait(s) => format!("No answer in {s} s"),
    });
    // a lost connection has nothing left to read DBSIZE on: dropped, for the heartbeat to open again
    let total = if gone_conn {
        cx.db.lose(conn);
        -1
    } else {
        dbsize(&mut c, wait).await
    };
    PrefixOutcome::Done { gone: p.gone, total, deleted, stopped, error, lost: gone_conn }
}

/// One batch in one UNLINK, its reply how many went; DEL for it and every later one when the server has no UNLINK.
/// Waited for under the statement timeout, not Stop: once sent, what it deletes is gone, so it's counted.
async fn unlink(c: &mut MultiplexedConnection, keys: &[Vec<u8>], del: &mut &'static str, wait: u64) -> Result<u64, Failed> {
    loop {
        let mut q = ::redis::cmd(del);
        for k in keys {
            q.arg(k.as_slice());
        }
        // console history: the batch, not its 1,000 names
        let line = format!("{del} ×{}", console::count(keys.len(), "key"));
        let sent = console::sent(line).flag(console::Flag::Write).run(q.query_async::<u64>(&mut *c), |n| format!("(integer) {n}"), err_text);
        match race(sent, &CancellationToken::new(), wait).await {
            Ok(Ok(n)) => return Ok(n),
            Ok(Err(e)) if *del == "UNLINK" && unknown_unlink(&err_text(&e)) => *del = "DEL",
            Ok(Err(e)) => return Err(Failed::Redis(e)),
            Err(_) => return Err(Failed::Wait(wait)),
        }
    }
}

/// DBSIZE, -1 when it can't be read
async fn dbsize(c: &mut MultiplexedConnection, wait: u64) -> i64 {
    let q = ::redis::cmd("DBSIZE");
    let size = console::sent("DBSIZE").run(q.query_async::<i64>(&mut *c), |n| console::count(*n as usize, "key"), err_text);
    match race(size, &CancellationToken::new(), wait).await {
        Ok(Ok(n)) => n,
        _ => -1,
    }
}

#[cfg(test)]
#[path = "prefix_tests.rs"]
mod prefix_tests;

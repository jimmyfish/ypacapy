//! The guard's state and its asks: which connections are unlocked, what ypacapy asks before a guarded run (the
//! security level's kinds, and the connection's warnings), and the approval that answers it.

use std::collections::HashMap;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};

use super::Classified;
use crate::auth::Verdict;
use crate::conns::{Conn, SecurityLevel};

// ---------- state ----------

#[derive(Default)]
struct Inner {
    /// Per connection id: after its passphrase or Touch ID, its protected statements run without
    /// asking until then. Unlocking one connection never unlocks another.
    unlocked_until: HashMap<String, Instant>,
    /// The connection whose What to protect and passphrase protection are opened for changes, until
    /// its dialog closes (lock_protect). Opening one connection never opens another.
    protect_open: Option<String>,
}

#[derive(Default)]
pub struct GuardState(Mutex<Inner>);

impl GuardState {
    /// Whether this connection was opened for lowering changes (unlock_protect) and not locked since
    pub fn protect_unlocked_for(&self, conn_id: &str) -> bool {
        self.0.lock().is_ok_and(|g| g.protect_open.as_deref() == Some(conn_id))
    }
    /// Opens this connection, and only it, for lowering changes
    pub fn unlock_protect_for(&self, conn_id: &str) {
        if let Ok(mut g) = self.0.lock() {
            g.protect_open = Some(conn_id.to_string());
        }
    }
    pub fn lock_protect(&self) {
        if let Ok(mut g) = self.0.lock() {
            g.protect_open = None;
        }
    }
    fn unlocked(&self, conn_id: &str) -> bool {
        self.0.lock().ok().and_then(|g| g.unlocked_until.get(conn_id).copied()).is_some_and(|t| Instant::now() < t)
    }
    fn note_unlock(&self, conn_id: &str, secs: u32) {
        if let Ok(mut g) = self.0.lock() {
            if secs > 0 {
                g.unlocked_until.insert(conn_id.to_string(), Instant::now() + Duration::from_secs(secs.into()));
            } else {
                g.unlocked_until.remove(conn_id);
            }
        }
    }
    pub fn reset(&self) {
        if let Ok(mut g) = self.0.lock() {
            *g = Inner::default();
        }
    }
}

/// What the person gave when ypacapy asked before a guarded run.
#[derive(Deserialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Approval {
    Confirm,
    Passphrase { passphrase: String },
    TouchId,
}

#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub kinds: Vec<&'static str>,
    /// MongoDB: the methods the run calls that are asked about (deleteMany, $merge), shown in place of the kinds
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub ops: Option<Vec<String>>,
    /// low (confirm) or strict (passphrase)
    pub level: SecurityLevel,
    pub touch_id: bool,
    pub unreadable: bool,
    /// a wrong passphrase on the previous try
    pub error: Option<String>,
    /// something asked about deletes or overwrites: the ask says it cannot be undone
    #[serde(rename = "final")]
    pub final_: bool,
    /// The connection's warnings that apply to this run. They ask whatever the security level; only the
    /// connection's own switches turn them off.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(test, ts(as = "Option<Vec<Warning>>", optional))]
    pub warnings: Vec<Warning>,
    /// The one op asked about, when it's the only one: what it acts on, where the guard can name it (the index a
    /// DELETE drops). The ask says it in words.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub target: Option<Target>,
}

/// What one request acts on, as the ask words it: an index or data stream it deletes (Elasticsearch, OpenSearch), a
/// collection it deletes or a payload index it adds (Qdrant)
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Target {
    Index { name: String },
    DataStream { name: String },
    Collection { name: String },
    PayloadIndex,
}

impl Ask {
    /// The ask to confirm (Low); Strict asks the same with the passphrase or Touch ID
    fn confirm(kinds: Vec<&'static str>, ops: Option<Vec<String>>, unreadable: bool, final_: bool) -> Ask {
        Ask { kinds, ops, level: SecurityLevel::Low, touch_id: false, unreadable, error: None, final_, warnings: vec![], target: None }
    }
}

/// The target of the one op asked about (`asked`), from the run's ops that have one (`targets`: op, target); None when
/// more than one op is asked about or it names none
pub(super) fn target_of(asked: &[String], targets: &[(String, Target)]) -> Option<Target> {
    match asked {
        [one] => targets.iter().find(|(op, _)| op == one).map(|(_, t)| t.clone()),
        _ => None,
    }
}

/// A run that may do more than was meant. SQL engines only (each run that goes through `check_sql`).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Warning {
    /// A query can return more than BIG_LIMIT rows. limit: its LIMIT, or the row limit ypacapy adds (added);
    /// None when nothing bounds it (LIMIT ALL, OFFSET only, a parameter, or no limit and none added).
    BigLimit { limit: Option<u64>, added: bool },
    /// An UPDATE without WHERE: every row of its table changes.
    UpdateAll,
}

/// More rows than this asks first. Fixed: a row limit raised in Settings or on the connection still warns.
pub const BIG_LIMIT: u64 = 100;

/// The connection's warnings for a classified run. `console`: typed in a query tab (table tabs read a page
/// at a time and never warn about size). `added`: the row limit ypacapy adds to this run's one query, if it does.
pub fn warnings(c: &Classified, conn: &Conn, settings: &crate::settings::SettingsState, console: bool, added: Option<u64>) -> Vec<Warning> {
    let mut out = vec![];
    if console && conn.warns_big_limit(settings) {
        // each query's bound: its own, else the added row limit, else none; the biggest one, unbounded first
        let own = c.limits.iter().map(|&l| (l, false));
        let rest = (c.unlimited > 0).then_some((added, added.is_some()));
        let big = own.chain(rest).filter(|(l, _)| l.is_none_or(|n| n > BIG_LIMIT)).max_by_key(|(l, _)| l.unwrap_or(u64::MAX));
        if let Some((limit, added)) = big {
            out.push(Warning::BigLimit { limit, added });
        }
    }
    if c.update_all && conn.warns_update_all(settings) {
        out.push(Warning::UpdateAll);
    }
    out
}

/// check() plus the connection's warnings, for the SQL console. The guard asks as before, with the warnings
/// added to its ask. When it would not ask (None, statements it leaves alone, Strict still unlocked), the
/// warnings still ask to confirm; any approval answers them.
pub async fn check_sql(c: &Classified, conn: &Conn, settings: &crate::settings::SettingsState, console: bool, added: Option<u64>, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    let warns = warnings(c, conn, settings, console, added);
    let approved = approval.is_some();
    if let Some(mut ask) = check(c, conn, approval, guard).await? {
        ask.warnings = warns;
        return Ok(Some(ask));
    }
    if warns.is_empty() || approved {
        return Ok(None);
    }
    // no kinds: nothing the security level asks about; the warnings say what this ask is for
    let update_all = warns.contains(&Warning::UpdateAll);
    Ok(Some(Ask { warnings: warns, ..Ask::confirm(vec![], None, false, update_all) }))
}

/// Whether a run may go ahead. Ok(None): run. Ok(Some(ask)): ask first, then call again with an approval.
///
/// By the connection's security level, for the statements it asks about (and SQL that cannot be read):
/// None runs; Low asks to confirm; Strict asks for the passphrase, or Touch ID when the connection allows
/// it, and the connection then stays unlocked for its own window. Other statements run.
pub async fn check(c: &Classified, conn: &Conn, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    ask_about(c.names(), c.unreadable, None, conn, approval, guard).await
}

/// The kinds a run's ops (kind, what asks) write, each once, in `kinds`' order; a kind not in `kinds` goes last, in the
/// order it first appears. What check_ops asks about.
pub(super) fn writes_in(ops: &[(&'static str, String)], kinds: &[&str]) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = vec![];
    for (k, _) in ops {
        if !out.contains(k) {
            out.push(k);
        }
    }
    // stable: kinds not in the list keep their order
    out.sort_by_key(|k| kinds.iter().position(|x| x == k).unwrap_or(kinds.len()));
    out
}

/// check() for a run read as ops, (kind, what asks), each kind one of the connection's engine's Vocab: MongoDB's
/// methods, Redis's commands, the HTTP engines' requests. The ask shows the ops behind the kinds it asks about.
/// `targets`: what the ops that name one act on (op, target), for the ask's words when it asks about one op.
pub async fn check_ops(ops: Vec<(&'static str, String)>, targets: &[(String, Target)], unreadable: bool, conn: &Conn, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    let writes = writes_in(&ops, conn.engine.vocab().kinds);
    let ask = ask_about(writes, unreadable, Some(ops), conn, approval, guard).await?;
    Ok(ask.map(|a| Ask { target: target_of(a.ops.as_deref().unwrap_or_default(), targets), ..a }))
}

/// check() for any engine: `writes` are kinds of the engine's Vocab; `ops` what's behind them, as (kind, what asks),
/// shown in the ask for the kinds it asks about.
async fn ask_about(writes: Vec<&'static str>, unreadable: bool, ops: Option<Vec<(&'static str, String)>>, conn: &Conn, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    if conn.level == SecurityLevel::None || (writes.is_empty() && !unreadable) {
        return Ok(None);
    }
    let list = conn.protect_list();
    let asked: Vec<&'static str> = writes.iter().copied().filter(|k| list.contains(k)).collect();
    if asked.is_empty() && !unreadable {
        return Ok(None);
    }
    // Strict and still unlocked runs; checked before the keychain, which is slower to ask
    if conn.level == SecurityLevel::Strict && guard.unlocked(&conn.id) {
        return Ok(None);
    }
    let ops = ops.map(|o| o.into_iter().filter(|(k, _)| asked.contains(k)).map(|(_, m)| m).collect::<Vec<_>>());
    let final_ = (conn.engine.vocab().is_final)(&asked, ops.as_deref().unwrap_or_default());
    let mut ask = Ask::confirm(asked, ops, unreadable, final_);
    // Strict without a passphrase (it was disabled meanwhile) asks as Low does
    let strict = conn.level == SecurityLevel::Strict && crate::keychain::has_passphrase().await?;
    if !strict {
        return Ok(approval.is_none().then_some(ask));
    }
    ask.level = SecurityLevel::Strict;
    ask.touch_id = conn.touch_id;
    match crate::auth::verify(approval, conn.touch_id.then_some("run a write")).await? {
        Verdict::Approved => {
            guard.note_unlock(&conn.id, conn.unlock_window.unwrap_or(0));
            Ok(None)
        }
        Verdict::Refused(why) => Ok(Some(Ask { error: Some(why), ..ask })),
        Verdict::Missing => Ok(Some(ask)),
    }
}

#[cfg(test)]
mod target_tests {
    use super::*;

    #[test]
    fn only_one_op_asked_about_gets_its_target() {
        let targets = vec![("DELETE logs".to_string(), Target::Index { name: "logs".into() })];
        assert_eq!(target_of(&["DELETE logs".into()], &targets), Some(Target::Index { name: "logs".into() }));
        assert_eq!(target_of(&["DELETE logs".into(), "_bulk".into()], &targets), None);
        assert_eq!(target_of(&["_bulk".into()], &targets), None);
        assert_eq!(target_of(&[], &targets), None);
    }
}

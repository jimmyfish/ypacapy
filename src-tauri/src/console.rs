//! Console history: every statement or command ypacapy sends to a server, told to the window as it happens
//! (`console-entry`), so the bar can show a live log per connection. What the person typed and what the app
//! sends on its own (tree, table reads, lookups, saves, heartbeat, cancel) alike. Nothing is kept here: the
//! window holds the log in memory and drops it on quit.
//!
//! Each Tauri command that reaches a server opens a scope (`scope`) naming the connection, who asked and a
//! short label. A call to the server goes through `sent(text).run(call, ok, err)`: timed, then recorded with
//! the reply in a few words or the error. Until it answers the entry waits in the scope, so when Cancel or a
//! timeout drops the call, `stopped` still tells it. Heartbeat checks go through `ping`. What is recorded only
//! once a whole run is over (a run's statements, a mongosh command) uses `log(&started, text)..send()`.
//! Outside a scope (unit tests, a spawned task that opened none) or before the app is set up, recording does
//! nothing. Only counts are recorded, never result data, and never a password: Redis AUTH is masked before it
//! gets here.

use std::future::{Future, IntoFuture};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Set once in setup; until then (and in unit tests) nothing is emitted
pub fn init(app: AppHandle) {
    let _ = APP.set(app);
}

/// Tells the window something beside the console history (a run's read progress); nothing before `init`, or in
/// unit tests
pub fn emit<S: Serialize + Clone>(event: &str, payload: S) {
    if let Some(app) = APP.get() {
        let _ = app.emit(event, payload);
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Who {
    /// a statement the person typed in a query or console tab
    You,
    /// everything else ypacapy sends on its own
    App,
}

impl Who {
    fn as_str(self) -> &'static str {
        match self {
            Who::You => "you",
            Who::App => "app",
        }
    }
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Flag {
    Err,
    /// changed data or structure, and it worked
    Write,
    Ping,
    /// cancelled or timed out
    Cancel,
}

impl Flag {
    fn as_str(self) -> &'static str {
        match self {
            Flag::Err => "err",
            Flag::Write => "write",
            Flag::Ping => "ping",
            Flag::Cancel => "cancel",
        }
    }
}

#[derive(Clone)]
struct Ctx {
    conn: String,
    who: Who,
    what: String,
    /// calls sent and not answered yet (`Log::run`), by park id: what `stopped` tells. Shared by `again`.
    flight: Arc<Mutex<Vec<(u64, Log)>>>,
}

tokio::task_local! {
    static CTX: Ctx;
}

/// Runs `f` with this connection, who and label as the context of everything it sends. Task-locals don't
/// cross `tokio::spawn`: a spawned task opens its own scope.
pub async fn scope<F: Future>(conn: &str, who: Who, what: impl Into<String>, f: F) -> F::Output {
    CTX.scope(Ctx { conn: conn.to_string(), who, what: what.into(), flight: Arc::default() }, f).await
}

/// The same connection under another label, sent by the app in the middle of something else: opening a
/// connection, the cancel statement, a lookup the app makes for an error. Without a scope it just runs `f`.
pub async fn again<F: Future>(what: &str, f: F) -> F::Output {
    match CTX.try_with(|c| c.clone()) {
        Ok(mut c) => {
            c.who = Who::App;
            c.what = what.to_string();
            CTX.scope(c, f).await
        }
        Err(_) => f.await,
    }
}

/// Something would be recorded: there is a scope and a window to tell. Callers check this before building
/// text that costs a lot (a mongosh rendering of a whole find).
pub fn on() -> bool {
    APP.get().is_some() && CTX.try_with(|_| ()).is_ok()
}

/// When a statement started, wall clock (for `at`) and monotonic (for `ms`)
#[derive(Clone, Copy, Debug)]
pub struct Started {
    at: i64,
    t: Instant,
}

pub fn start() -> Started {
    Started { at: crate::conns::now_ms(), t: Instant::now() }
}

impl Started {
    /// ms since it started
    pub fn ms(&self) -> f64 {
        self.t.elapsed().as_secs_f64() * 1000.0
    }
}

/// The `console-entry` payload; the frontend codes against these names
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    pub conn_id: String,
    /// ms since the epoch when the statement started
    pub at: i64,
    /// "you" or "app"
    pub who: &'static str,
    pub what: String,
    pub text: String,
    pub result: String,
    pub ms: f64,
    /// err, write, ping or cancel; absent when none
    #[serde(skip_serializing_if = "Option::is_none")]
    pub flag: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

/// One entry being put together: `log(&started, text).result("3 rows").flag(Flag::Write).send()`, or
/// `sent(text).run(call, ok, err)` for a call made now
#[must_use]
pub struct Log {
    started: Started,
    text: String,
    result: String,
    flag: Option<Flag>,
    error: Option<String>,
    /// who and under what label: the scope's own when the call was parked, so `stopped` tells it as sent
    label: Option<(Who, String)>,
    /// how long it took, when it is recorded after the fact; else the time since `started`
    ms: Option<f64>,
}

pub fn log(started: &Started, text: impl Into<String>) -> Log {
    Log { started: *started, text: text.into(), result: "ok".into(), flag: None, error: None, label: None, ms: None }
}

/// A call about to be sent, timed from now
pub fn sent(text: impl Into<String>) -> Log {
    log(&start(), text)
}

/// The `ok` of a call whose reply needs no words: "ok"
pub fn ok<T>(_: &T) -> String {
    "ok".into()
}

static PARK: AtomicU64 = AtomicU64::new(0);

impl Log {
    pub fn result(mut self, r: impl Into<String>) -> Self {
        self.result = r.into();
        self
    }
    pub fn flag(mut self, f: Flag) -> Self {
        self.flag = Some(f);
        self
    }
    pub fn flag_if(mut self, yes: bool, f: Flag) -> Self {
        if yes {
            self.flag = Some(f);
        }
        self
    }
    /// failed: result "error", flag err, the message
    pub fn err(mut self, e: impl Into<String>) -> Self {
        self.result = "error".into();
        self.flag = Some(Flag::Err);
        self.error = Some(e.into());
        self
    }
    /// A call's outcome: `ok` words the reply, `err` the error
    pub fn of<T, E>(self, r: &Result<T, E>, ok: impl FnOnce(&T) -> String, err: impl FnOnce(&E) -> String) -> Self {
        match r {
            Ok(v) => self.result(ok(v)),
            Err(e) => self.err(err(e)),
        }
    }
    /// cancelled, or stopped by the statement timeout
    pub fn cancelled(mut self, timeout: bool) -> Self {
        self.result = if timeout { "timed out".into() } else { "cancelled".into() };
        self.flag = Some(Flag::Cancel);
        self
    }
    /// recorded later than it finished: the duration measured then
    pub fn took(mut self, ms: f64) -> Self {
        self.ms = Some(ms);
        self
    }
    /// Sends `call` and records it when it answers: `ok` words the reply, `err` the error. A flag set before
    /// (write, ping) stays unless it fails.
    pub async fn run<T, E>(self, call: impl IntoFuture<Output = Result<T, E>>, ok: impl FnOnce(&T) -> String, err: impl FnOnce(&E) -> String) -> Result<T, E> {
        self.run_with(call, |l, r| l.of(r, ok, err)).await
    }

    /// `run` for any reply: `finish` puts the entry together from it
    pub async fn run_with<R>(self, call: impl IntoFuture<Output = R>, finish: impl FnOnce(Self, &R) -> Self) -> R {
        let Some(id) = self.park() else { return call.await };
        let r = call.await;
        if let Some(l) = unpark(id) {
            finish(l, &r).send();
        }
        r
    }

    /// Waits in the scope until the call answers, under the label it was sent with; None outside a scope
    fn park(mut self) -> Option<u64> {
        CTX.try_with(move |c| {
            self.label.get_or_insert_with(|| (c.who, c.what.clone()));
            let id = PARK.fetch_add(1, Ordering::Relaxed);
            c.flight.lock().ok()?.push((id, self));
            Some(id)
        })
        .ok()
        .flatten()
    }

    /// text, result and flag, for tests
    #[cfg(test)]
    pub fn peek(&self) -> (String, String, Option<Flag>) {
        (self.text.clone(), self.result.clone(), self.flag)
    }

    pub fn send(self) {
        let Some(app) = APP.get() else { return };
        let Ok((conn_id, scoped)) = CTX.try_with(|c| (c.conn.clone(), (c.who, c.what.clone()))) else { return };
        let (who, what) = self.label.unwrap_or(scoped);
        let e = Entry {
            conn_id,
            at: self.started.at,
            who: who.as_str(),
            what,
            text: self.text,
            result: self.result,
            ms: self.ms.unwrap_or_else(|| self.started.ms()),
            flag: self.flag.map(Flag::as_str),
            error: self.error,
        };
        let _ = app.emit("console-entry", e);
    }
}

fn unpark(id: u64) -> Option<Log> {
    CTX.try_with(|c| {
        let mut f = c.flight.lock().ok()?;
        let i = f.iter().position(|(k, _)| *k == id)?;
        Some(f.remove(i).1)
    })
    .ok()
    .flatten()
}

/// Cancel or the statement timeout dropped what was running: the calls still waiting for an answer are told
/// as cancelled or timed out
pub fn stopped(timeout: bool) {
    let left = CTX.try_with(|c| c.flight.lock().map(|mut f| std::mem::take(&mut *f)).unwrap_or_default()).unwrap_or_default();
    for (_, l) in left {
        l.cancelled(timeout).send();
    }
}

/// A heartbeat check: flag ping when it answers in `wait`, else the error or "No answer in N s". True when it
/// answered.
pub async fn ping<T, E>(
    text: &str,
    wait: Duration,
    call: impl IntoFuture<Output = Result<T, E>>,
    ok: impl FnOnce(&T) -> String,
    err: impl FnOnce(&E) -> String,
) -> bool {
    let l = sent(text).flag(Flag::Ping);
    match tokio::time::timeout(wait, call.into_future()).await {
        Ok(r) => {
            let up = r.is_ok();
            l.of(&r, ok, err).send();
            up
        }
        Err(_) => {
            l.err(format!("No answer in {} s", wait.as_secs())).send();
            false
        }
    }
}

/// "1 row", "20 rows"; any noun with a plain s plural
pub fn count(n: usize, one: &str) -> String {
    format!("{n} {one}{}", if n == 1 { "" } else { "s" })
}

/// 1204331 as 1,204,331
pub fn thousands(n: impl Into<i128>) -> String {
    let n: i128 = n.into();
    let s = n.unsigned_abs().to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(ch);
    }
    if n < 0 {
        format!("-{out}")
    } else {
        out
    }
}

/// How a driver numbers the binds of a statement
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Marks {
    /// PostgreSQL and DuckDB: $1, $2
    Dollar,
    /// SQLite: ?1, ?2 (each list is bound once and may be named many times)
    Numbered,
    /// MySQL: ? each, one bind per mark
    Question,
    /// SQL Server (tiberius): @P1, @P2
    AtP,
    /// Oracle: :1, :2
    Colon,
}

impl Marks {
    /// The mark for bind `i` (from 1)
    pub fn mark(self, i: usize) -> String {
        match self {
            Marks::Dollar => format!("${i}"),
            Marks::Numbered => format!("?{i}"),
            Marks::Question => "?".into(),
            Marks::AtP => format!("@P{i}"),
            Marks::Colon => format!(":{i}"),
        }
    }
}

/// A catalog statement with its binds as a trailing comment, the way the console shows it:
/// `select … where n.nspname = $1  -- $1 = 'public'`. MySQL's and SQLite's both show as ?1, ?2;
/// SQL Server's values as N'…'.
pub fn with_binds(sql: &str, binds: &[&str], style: Marks) -> String {
    if binds.is_empty() {
        return sql.to_string();
    }
    let (mark, n) = match style {
        Marks::Dollar => ("$", ""),
        Marks::Numbered | Marks::Question => ("?", ""),
        Marks::AtP => ("@P", "N"),
        Marks::Colon => (":", ""),
    };
    let list: Vec<String> = binds.iter().enumerate().map(|(i, b)| format!("{mark}{} = {n}'{}'", i + 1, quoted(b))).collect();
    format!("{sql}  -- {}", list.join(", "))
}

/// A catalog statement with named parameters (ClickHouse's {db:String}) as a trailing comment:
/// `select … where database = {db:String}  -- db = 'shop'`
pub fn with_params(sql: &str, params: &[(&str, &str)]) -> String {
    if params.is_empty() {
        return sql.to_string();
    }
    let list: Vec<String> = params.iter().map(|(k, v)| format!("{k} = '{}'", quoted(v))).collect();
    format!("{sql}  -- {}", list.join(", "))
}

/// A value inside single quotes, its own quotes doubled
fn quoted(v: &str) -> String {
    v.replace('\'', "''")
}

#[cfg(test)]
mod marks_tests;

#[cfg(test)]
mod tests {
    use super::*;

    fn in_flight() -> usize {
        CTX.with(|c| c.flight.lock().unwrap().len())
    }

    #[test]
    fn binds_trail_as_a_comment() {
        assert_eq!(with_binds("select 1", &[], Marks::Dollar), "select 1");
        assert_eq!(with_binds("select $1, $2", &["a", "it's"], Marks::Dollar), "select $1, $2  -- $1 = 'a', $2 = 'it''s'");
        assert_eq!(with_binds("select ?", &["x"], Marks::Question), "select ?  -- ?1 = 'x'");
        assert_eq!(with_binds("select @P1", &["it's"], Marks::AtP), "select @P1  -- @P1 = N'it''s'");
        assert_eq!(with_binds("select :1, :2", &["a", "it's"], Marks::Colon), "select :1, :2  -- :1 = 'a', :2 = 'it''s'");
        assert_eq!(thousands(1204331u32), "1,204,331");
        assert_eq!(thousands(-1000i64), "-1,000");
    }

    #[tokio::test]
    async fn nothing_is_sent_without_an_app() {
        // no AppHandle in unit tests: recording is a no-op, inside a scope or not
        assert!(!on());
        assert_eq!(sent("select 1").run(async { Ok::<_, ()>(1) }, ok, |_| String::new()).await, Ok(1));
        scope("c1", Who::You, "Console", async {
            assert!(!on());
            log(&start(), "select 1").result("1 row").send();
            again("Connect", async { sent("select version()").send() }).await;
        })
        .await;
    }

    #[tokio::test]
    async fn a_dropped_call_waits_for_stopped() {
        scope("c1", Who::You, "Console", async {
            // answered: nothing is left waiting
            let r = sent("select 1").run(async { Ok::<_, ()>(()) }, ok, |_| String::new()).await;
            assert!(r.is_ok() && in_flight() == 0);
            // dropped by a timeout, also under another label: it waits until stopped tells it
            let call = again("Connect", sent("select pg_sleep(9)").run(std::future::pending::<Result<(), ()>>(), ok, |_| String::new()));
            assert!(tokio::time::timeout(Duration::from_millis(5), call).await.is_err());
            assert_eq!(in_flight(), 1);
            stopped(true);
            assert_eq!(in_flight(), 0);
        })
        .await;
    }

    #[tokio::test]
    async fn ping_answers() {
        assert!(ping("PING", Duration::from_secs(1), async { Ok::<_, ()>(()) }, ok, |_| String::new()).await);
        assert!(!ping("PING", Duration::from_secs(1), async { Err::<(), _>(()) }, ok, |_| String::new()).await);
        assert!(!ping("PING", Duration::from_millis(5), std::future::pending::<Result<(), ()>>(), ok, |_| String::new()).await);
    }
}

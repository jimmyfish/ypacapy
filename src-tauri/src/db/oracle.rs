//! Oracle Database, through Oracle's own pure-Rust thin driver (oracledb): no Instant Client. The same rule as the other
//! engines: ypacapy only runs catalog reads and limited reads on its own.
//! - one service (a pluggable database) per connection, named by Easy Connect (host:port/service), by SID through a
//!   descriptor of ypacapy's, or by a TNS descriptor pasted whole and used as written. A schema is a user: the query
//!   line picks one per run, so nothing here is kept per schema.
//! - the driver is blocking: every call runs on tokio's blocking threads, as DuckDB's do
//! - sessions: a run, a save or a catalog read leases a session of its own (at most `LIVE` at a time, waiting the
//!   connect timeout for one at most) and gives it back after; a few stay idle for the next one (db/idle.rs). A run
//!   ends committed or rolled back, so nothing it left uncommitted reaches another. A session in an unknown state
//!   (cancelled, lost, cut off by the timeout) or one the run may have changed (ALTER SESSION, SET ROLE, PL/SQL) is
//!   spoiled: it closes instead of going back, and holds its slot until it has.
//! - every session's calls give up after a while (the driver's call timeout): IDLE_CALL while it's idle or signing in,
//!   READ_WAIT for a catalog read, CALL_GRACE past the statement timeout for a run or a save (none without one)
//! - a control session, opened with the connection, sends Cancel's `alter system cancel sql` and nothing else (the
//!   driver has no break call). It never holds a transaction. When Oracle refuses the cancel (no ALTER SYSTEM), ypacapy
//!   shuts the query's socket (the session's oracledb::Breaker, taken at sign-in), which ends the call at once.
//! - the heartbeat is `select 1 from dual` on an idle session (a new one when none is idle), as SQL Server's is
//! - the tree reads all_tables, all_views, all_mviews and all_objects: the row estimate is all_tables.num_rows, which
//!   the optimizer statistics keep (None when the table was never analyzed); nothing is counted
//! - TLS is TCPS. The driver checks the certificate against the web's roots and a CA file given as its wallet; it has
//!   no way to skip the check, so "don't check the certificate" checks it all the same.
//!
//! `run` is the console's run (`output` its DBMS_OUTPUT, `quoted` its fix for a quoted name), `values` the grid's text
//! for Oracle's types, `edits` the grid's saves, `schema` the tree's and a table's catalog reads.

use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex as StdMutex;

use futures_util::FutureExt;
use oracledb::{Breaker, Config, Connection, ErrorKind, ToDbValue};

use super::idle::{Idle, Lease, Permit, Shut};
use super::outcome::{Stop, Why};
use super::sql_run::{self, Failed, Fault, RunErr};
use super::*;
use crate::conns::{OraclePrivilege, TlsMode};

mod edits;
mod output;
mod quoted;
mod run;
mod schema;
mod values;

#[cfg(test)]
mod tests;

pub use edits::apply_edits;
pub use run::run;
pub use schema::{schema_objects, table_columns, table_info};
pub(in crate::db) use schema::{is_pk, OWN_TABLES, TYPE_OF};

/// A catalog read's rows, every value as text
pub(super) type TextRows = Vec<Vec<Option<String>>>;

/// Sessions one connection has signed in at a time (runs, saves and catalog reads); one more waits for one to come back
const LIVE: usize = 4;
/// Idle sessions kept per connection for the next run or catalog read; more than this close when they come back
const IDLE: usize = 3;
/// An idle session older than this is pinged before it's used again (servers and firewalls drop idle sessions)
const STALE: Duration = Duration::from_secs(30);
/// How long the control session waits for Oracle to take a cancel before it gives up on the call; Cancel waits no
/// longer for it before it shuts the query's socket instead
const CONTROL_WAIT: Duration = Duration::from_secs(5);
/// The call timeout of a session while it's idle or signing in: a ping, the SID read. A run, a save or a catalog read
/// sets its own for as long as it has the session, and puts this one back after.
const IDLE_CALL: Duration = CONTROL_WAIT;
/// How long a stale idle session gets to answer its ping before a new one is signed in instead, as SQL Server's
const PING_WAIT: Duration = Duration::from_secs(5);
/// A catalog read's call timeout: the tree, a table's columns, the ER diagram (the dictionary views can be slow on a
/// big database, but not this slow)
const READ_WAIT: Duration = Duration::from_secs(60);
/// How long the driver waits on one socket read past the statement timeout before it breaks the call itself (a run's
/// or a save's): the stop for a user who may not run alter system cancel sql, when the socket couldn't be shut either
const CALL_GRACE: Duration = Duration::from_secs(10);
/// How long a run or a save waits for its statement to stop after the cancel took (or its socket was shut), before it
/// reports the stop anyway (and the session closes when its call comes back). No shorter than the cancel's own wait.
const STOP_WAIT: Duration = CONTROL_WAIT;

/// Oracle's error codes that mean the session is gone: end-of-file on the channel, not connected, killed, the database
/// shutting down or not open
const LOST_CODES: [usize; 9] = [28, 1012, 1033, 1034, 1089, 1092, 3113, 3114, 3135];

/// What went wrong, already in words
#[derive(Debug, Clone)]
pub(in crate::db) enum OrErr {
    /// Oracle's answer (the listener's too): its code (ORA-00942 is 942), where in the statement it stopped (in
    /// characters, as Oracle reports it; 0 when it doesn't say), and its words
    Db { code: usize, offset: usize, text: String },
    /// the session is gone (end-of-file on the channel, killed, the database shutting down, the connection closed)
    Lost(String),
    /// Oracle didn't answer in time: the connect timeout, or the driver's call timeout
    Timeout,
    /// TLS failed: the cause
    Tls(String),
    /// every session of the connection stayed out for the whole wait: the words
    Busy(String),
    /// Oracle refused the cancel and the query's socket couldn't be shut: the statement runs on. The words.
    Stuck(String),
    /// anything else on the way, not Oracle's answer (a thread that didn't come back, a missing password)
    Other(String),
}

impl std::fmt::Display for OrErr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            OrErr::Db { text, .. } | OrErr::Lost(text) | OrErr::Busy(text) | OrErr::Stuck(text) | OrErr::Other(text) => f.write_str(text),
            OrErr::Timeout => f.write_str("Oracle didn't answer in time."),
            OrErr::Tls(cause) => write!(f, "TLS: {cause}"),
        }
    }
}

impl OrErr {
    /// The driver's error: Oracle's own message for its errors ("ORA-00942: table or view does not exist"), the
    /// listener's in Oracle's code and plain words, and the cause of a network or TLS failure
    pub(super) fn of(e: &oracledb::Error) -> OrErr {
        let cause = || std::error::Error::source(e).map(|s| s.to_string());
        let listener = |code: usize, text: String| OrErr::Db { code, offset: 0, text };
        match e.kind() {
            ErrorKind::DbError(d) if LOST_CODES.contains(&d.code()) => OrErr::Lost(d.message().trim().to_string()),
            ErrorKind::DbError(d) => OrErr::Db { code: d.code(), offset: d.offset(), text: d.message().trim().to_string() },
            // the dialog offers Connect by SID on ORA-12514, so the code stays in the text
            ErrorKind::InvalidServiceName(_, svc, host, port) => {
                listener(12514, format!("ORA-12514: the listener at {host}:{port} doesn't know a service called {svc}. If {svc} is a SID, connect by SID."))
            }
            ErrorKind::InvalidSid(_, sid, host, port) => {
                listener(12505, format!("ORA-12505: the listener at {host}:{port} doesn't know a SID called {sid}. If it's a service name, connect by service name."))
            }
            ErrorKind::ListenerRefusedConnection(_, host, port, n) => listener(*n, format!("ORA-{n:05}: the listener at {host}:{port} refused the connection.")),
            ErrorKind::DeadConnection | ErrorKind::NotConnected | ErrorKind::UnableToRecover => OrErr::Lost(capitalise(&e.to_string())),
            ErrorKind::StreamOperation => OrErr::Lost(cause().map(|c| capitalise(&c)).unwrap_or_else(|| "The network connection failed.".into())),
            ErrorKind::CallTimeoutExceeded => OrErr::Timeout,
            ErrorKind::TlsOperation => OrErr::Tls(cause().unwrap_or_else(|| e.to_string())),
            ErrorKind::NoCredentials => OrErr::Other("Fill in the user and the password.".into()),
            _ => OrErr::Other(match cause() {
                Some(c) => format!("{}: {c}", capitalise(&e.to_string())),
                None => capitalise(&e.to_string()),
            }),
        }
    }

    /// Oracle's code, when Oracle answered: 942
    pub(super) fn code(&self) -> Option<usize> {
        match self {
            OrErr::Db { code, .. } => Some(*code),
            _ => None,
        }
    }

    /// Where in the statement Oracle stopped, in characters (0 when it didn't say)
    pub(super) fn offset(&self) -> usize {
        match self {
            OrErr::Db { offset, .. } => *offset,
            _ => 0,
        }
    }

    /// The session is gone: nothing on it can be trusted
    pub(super) fn lost(&self) -> bool {
        matches!(self, OrErr::Lost(_) | OrErr::Timeout)
    }
}

impl From<oracledb::Error> for OrErr {
    fn from(e: oracledb::Error) -> Self {
        OrErr::of(&e)
    }
}

/// A thread that didn't come back with an answer
fn joined(e: tokio::task::JoinError) -> OrErr {
    OrErr::Other(format!("The Oracle driver stopped: {e}"))
}

impl RunErr for OrErr {
    fn text(&self) -> String {
        self.to_string()
    }
    fn fault(&self) -> Fault {
        match self {
            OrErr::Db { .. } | OrErr::Stuck(_) => Fault::Server,
            OrErr::Lost(_) | OrErr::Timeout => Fault::Lost(self.to_string()),
            OrErr::Tls(_) | OrErr::Busy(_) | OrErr::Other(_) => Fault::Other(self.to_string()),
        }
    }
    fn lost_hint(conn: &Conn) -> String {
        match trimmed(&conn.descriptor) {
            Some(_) => "The database closed the connection while the query ran. Oracle rolls back anything the statement wrote.".into(),
            None => format!("{}:{} closed the connection while the query ran. Oracle rolls back anything the statement wrote.", trimmed(&conn.host).unwrap_or_default(), port_of(conn)),
        }
    }
    fn said(&self) -> Vec<String> {
        match self {
            // its words are the error's message already
            OrErr::Stuck(_) => vec![],
            e => e.to_string().lines().map(String::from).collect(),
        }
    }
}

/// Oracle's message without its code and the "Help:" link newer servers add: "table or view does not exist"
pub(super) fn bare(text: &str) -> String {
    let line = text.trim().lines().next().unwrap_or("");
    let line = match line.split_once(": ") {
        Some((code, rest)) if code.starts_with("ORA-") || code.starts_with("PLS-") || code.starts_with("SP2-") => rest,
        _ => line,
    };
    line.trim().to_string()
}

/// An error Oracle answered with, in its words: the message as the title, the code and the whole text as it said it.
/// A cancel that stopped nothing says so.
pub(super) fn words(e: &OrErr) -> RunError {
    if let OrErr::Stuck(text) = e {
        let hint = "Oracle stops a statement from another session only for a user with ALTER SYSTEM. Without it, a statement timeout (Settings › Queries) lets the driver break the call itself.";
        return RunError { title: "Oracle didn't stop the statement".into(), message: text.clone(), hint: Some(hint.into()), ..Default::default() };
    }
    let text = e.to_string();
    RunError { title: capitalise(bare(&text).trim_end_matches('.')), message: bare(&text), says: Some(text), ..Default::default() }
}

/// A save's error, with the lines the save gave before it in Messages
pub(in crate::db) fn run_error(e: &OrErr, conn: &Conn, ms: u64, before: &[Note]) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, before, words))
}

/// A sentence ends with its stop
fn stopped(s: &str) -> String {
    let s = s.trim_end();
    if s.ends_with(['.', '!', '?']) { s.to_string() } else { format!("{s}.") }
}

/// Signing in or testing went wrong: what Oracle said, and what to try for the usual suspects
pub(super) fn connect_err(e: &OrErr, conn: &Conn) -> String {
    let first = |text: &str| stopped(text.lines().next().unwrap_or("").trim());
    match e {
        OrErr::Db { code: 1017, text, .. } => format!(
            "{} If the password is right, the user may still have only an old 10G password version, which ypacapy can't sign in with. A DBA resetting the password fixes it.",
            first(text)
        ),
        OrErr::Db { code: 1031, text, .. } if conn.privilege.is_some() => format!("{} The user isn't granted {} here.", first(text), privilege_word(conn).unwrap_or_default()),
        OrErr::Tls(_) => format!("{} The Oracle driver always checks the server's certificate: if it's self-signed or from your own CA, add that CA file in the TLS tab.", stopped(&e.to_string())),
        OrErr::Timeout => match trimmed(&conn.host) {
            Some(h) if trimmed(&conn.descriptor).is_none() => format!("{h}:{} didn't answer in {} s.", port_of(conn), conn.connect_wait().as_secs()),
            _ => format!("The database didn't answer in {} s.", conn.connect_wait().as_secs()),
        },
        e => e.to_string(),
    }
}

/// Signing in or opening a session failed: in connect_err's words, lost when nothing answered
pub(super) fn open_err(e: &OrErr, conn: &Conn) -> OpenErr {
    OpenErr::new(connect_err(e, conn), e.lost())
}

// ---------- where to connect ----------

/// Sign in as, as Oracle names it: SYSDBA, SYSOPER
fn privilege_word(conn: &Conn) -> Option<&'static str> {
    conn.privilege.map(|p| match p {
        OraclePrivilege::Sysdba => "SYSDBA",
        OraclePrivilege::Sysoper => "SYSOPER",
    })
}

/// What the driver connects to: a pasted TNS descriptor as written; else Easy Connect, host:port/service (tcps:// in
/// front with TLS); a SID has no Easy Connect form, so it goes in a descriptor of ypacapy's
pub(super) fn connect_string(conn: &Conn) -> Result<String, String> {
    if let Some(d) = trimmed(&conn.descriptor) {
        return Ok(d);
    }
    let host = trimmed(&conn.host).ok_or("Add the host, or paste a TNS descriptor.")?;
    let service = trimmed(&conn.database).ok_or(if conn.oracle_sid { "Add the SID." } else { "Add the service name, or the SID." })?;
    let port = port_of(conn);
    let tls = conn.tls_mode() != TlsMode::Off;
    if conn.oracle_sid {
        let protocol = if tls { "TCPS" } else { "TCP" };
        return Ok(format!("(DESCRIPTION=(ADDRESS=(PROTOCOL={protocol})(HOST={host})(PORT={port}))(CONNECT_DATA=(SID={service})))"));
    }
    // an IPv6 address goes in brackets, or its colons read as the port's
    let host = if host.contains(':') && !host.starts_with('[') { format!("[{host}]") } else { host };
    Ok(format!("{}{host}:{port}/{service}", if tls { "tcps://" } else { "" }))
}

/// The service (or SID) the query line names: the connection's own, or the one its descriptor names. The keys are
/// found in an ASCII upper-case copy, whose byte offsets are the descriptor's own whatever else it holds.
pub(super) fn service_label(conn: &Conn) -> String {
    if let Some(d) = trimmed(&conn.descriptor) {
        let flat: String = d.chars().filter(|c| !c.is_whitespace()).collect();
        let upper = flat.to_ascii_uppercase();
        for key in ["SERVICE_NAME=", "SID="] {
            if let Some(at) = upper.find(key) {
                let rest = &flat[at + key.len()..];
                return rest.split(')').next().unwrap_or("").to_string();
            }
        }
        return String::new();
    }
    trimmed(&conn.database).unwrap_or_default()
}

/// The CA file as the driver takes one: a folder with an ewallet.pem in it (certificates only: the driver trusts them
/// on top of the web's roots). A file named ewallet.pem is used where it is; any other is copied into a folder of its
/// own, named by its contents (SHA-256), under the app's own folder (paths::config_dir, the user's alone: 0700 on
/// unix), never the shared temporary folder, where another user could plant a CA at a path known ahead.
fn ca_wallet(conn: &Conn) -> Result<Option<String>, String> {
    let Some(path) = file(&conn.ssl_ca) else { return Ok(None) };
    if path.file_name().is_some_and(|n| n == "ewallet.pem") {
        if let Some(dir) = path.parent() {
            return Ok(Some(dir.to_string_lossy().into_owned()));
        }
    }
    let pem = tls::read_named(&conn.ssl_ca, "CA file")?.unwrap_or_default();
    if !String::from_utf8_lossy(&pem).contains("-----BEGIN CERTIFICATE-----") {
        return Err(tls::ca_not_pem("no certificate in it"));
    }
    use sha2::{Digest, Sha256};
    let name: String = Sha256::digest(&pem).iter().take(16).map(|b| format!("{b:02x}")).collect();
    let ready = |e: std::io::Error| format!("Couldn't ready the CA file for the Oracle driver: {e}");
    let dir = crate::paths::config_dir()?.join("oracle-ca").join(name);
    let mut make = std::fs::DirBuilder::new();
    make.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        make.mode(0o700);
    }
    make.create(&dir).map_err(ready)?;
    std::fs::write(dir.join("ewallet.pem"), &pem).map_err(ready)?;
    Ok(Some(dir.to_string_lossy().into_owned()))
}

/// The driver's settings from the connection's fields and its password
fn config(conn: &Conn, password: Option<String>) -> Result<Config, String> {
    // the driver's TLS takes rustls's process-wide provider: the app's one (lib.rs), ensured for callers outside run()
    crate::tls_provider();
    let mut c = Config::default()
        .set_user(&trimmed(&conn.user).unwrap_or_default())
        .set_password(&password.unwrap_or_default())
        .set_transport_connect_timeout(Some(conn.connect_wait()))
        .set_connect_string(&connect_string(conn)?)
        .map_err(|e| OrErr::of(&e).to_string())?;
    if let Ok(p) = c.clone().set_program("ypacapy") {
        c = p;
    }
    if let Some(p) = conn.privilege {
        c = c.set_auth_mode(match p {
            OraclePrivilege::Sysdba => oracledb::AUTH_MODE_SYSDBA,
            OraclePrivilege::Sysoper => oracledb::AUTH_MODE_SYSOPER,
        });
    }
    if let Some(w) = ca_wallet(conn)? {
        c = c.set_wallet_location(w);
    }
    Ok(c)
}

/// One session, signed in. Blocking: the TCP connect gives up after the connect timeout, but the driver has no
/// timeout for the sign-in's replies (its call timeout only starts once it's signed in), so every caller bounds the
/// whole of it from outside, or runs it where a wait is already bounded (Cancel's, the heartbeat's).
fn dial(cfg: &Config) -> Result<Connection, OrErr> {
    oracledb::connect(cfg.clone()).map_err(OrErr::from)
}

/// One session, signed in, given up on after the connection's connect timeout; its calls give up after that long too.
/// One that signs in after the wait closes on its thread.
async fn dial_async(cfg: &Config, conn: &Conn) -> Result<Connection, OrErr> {
    let (cfg, wait) = (cfg.clone(), conn.connect_wait());
    let go = tokio::task::spawn_blocking(move || {
        let c = dial(&cfg)?;
        c.set_call_timeout(Some(wait))?;
        Ok(c)
    });
    match tokio::time::timeout(wait, go).await {
        Ok(r) => r.map_err(joined)?,
        Err(_) => Err(OrErr::Timeout),
    }
}

/// Runs `f` on a blocking thread when there's a runtime (closing is a network call), else here
fn off_thread(f: impl FnOnce() + Send + 'static) {
    match tokio::runtime::Handle::try_current() {
        Ok(h) => {
            h.spawn_blocking(f);
        }
        Err(_) => f(),
    }
}

// ---------- reading ----------

/// What the connection says about itself when it signs in
struct About {
    /// "Oracle Database 19c Enterprise Edition (19.27.0.0.0)"
    server: String,
    /// the user signed in: OPS
    user: String,
    /// the schema the session starts in: the user's, unless a logon trigger moved it
    schema: String,
}

/// product_component_version is readable by every user; v$version isn't
const ABOUT: &str = "select (select product from product_component_version where product like 'Oracle%' and rownum = 1), user, \
     sys_context('USERENV', 'CURRENT_SCHEMA') from dual";

/// Blocking
fn read_about(c: &Connection) -> Result<About, OrErr> {
    let r = c.query_row(ABOUT, &[])?;
    let product = r.get::<Option<String>>(0)?.map(|p| p.trim().to_string()).filter(|p| !p.is_empty()).unwrap_or_else(|| "Oracle Database".into());
    let version = c.version()?.to_string();
    Ok(About { server: format!("{product} ({version})"), user: r.get::<Option<String>>(1)?.unwrap_or_default(), schema: r.get::<Option<String>>(2)?.unwrap_or_default() })
}

/// ABOUT on a fresh session (dial_async's: its call timeout bounds the read), in the console history; the session
/// comes back with it, or closes when the read failed
async fn about(c: Connection) -> Result<(Connection, About), OrErr> {
    let call = async move {
        let (c, r) = tokio::task::spawn_blocking(move || {
            let r = read_about(&c);
            (c, r)
        })
        .await
        .map_err(joined)?;
        match r {
            Ok(a) => Ok((c, a)),
            Err(e) => {
                off_thread(move || drop(c));
                Err(e)
            }
        }
    };
    console::sent(ABOUT).run(call, |_| "1 row".into(), |e: &OrErr| e.to_string()).await
}

/// A catalog read's rows, every value as text. Binds are :1, :2 … by name, so a statement may name one more than once.
/// Blocking.
fn read(c: &Connection, sql: &str, params: &[String]) -> Result<TextRows, OrErr> {
    let names: Vec<String> = (1..=params.len()).map(|i| i.to_string()).collect();
    let binds: Vec<(&str, &dyn ToDbValue)> = names.iter().zip(params).map(|(n, v)| (n.as_str(), v as &dyn ToDbValue)).collect();
    let cursor = if binds.is_empty() { c.query(sql, &[])? } else { c.query_named(sql, &binds)? };
    let n = cursor.columns().len();
    let mut rows = vec![];
    for row in cursor {
        let row = row?;
        rows.push((0..n).map(|i| row.get::<Option<String>>(i)).collect::<Result<Vec<_>, _>>()?);
    }
    Ok(rows)
}

// ---------- sessions ----------

/// One signed-in session as the idle store keeps it: the driver's connection, its SID and serial# (what `alter system
/// cancel sql` names), and its socket's breaker, which ends a call blocked on it from any thread
pub(super) struct Session {
    pub conn: Connection,
    /// SID, as v$session names it: 412
    pub sid: u64,
    /// serial#: 38117
    pub serial: u64,
    /// None only when the driver couldn't clone the socket: Cancel then has only `alter system cancel sql`
    breaker: Option<Breaker>,
}

/// A session leased for one run, save or catalog read: it goes back idle when the lease ends, or closes when it was
/// spoiled (cancelled, lost, cut off by the timeout, or the run may have changed it), holding its slot until it has
pub(super) type Leased = Lease<Session>;

impl Session {
    /// One session, signed in, with its SID, serial# and breaker; its calls give up after IDLE_CALL from here on.
    /// Blocking (see `dial` for the sign-in's bound).
    fn open(cfg: &Config) -> Result<Session, OrErr> {
        let conn = dial(cfg)?;
        // before any call: it may wait on the session's lock
        let breaker = conn.breaker();
        conn.set_call_timeout(Some(IDLE_CALL))?;
        let (sid, serial) = ids(&conn)?;
        Ok(Session { conn, sid, serial, breaker })
    }

    /// Shuts its socket, so the call waiting on it ends now (as a lost session). False when it has no breaker.
    pub(super) fn shut(&self) -> bool {
        self.breaker.as_ref().map(Breaker::shut).is_some()
    }
}

/// Sets a leased session's call timeout (None: none); one that won't take it is spoiled
pub(super) fn call_timeout(s: &Leased, wait: Option<Duration>) {
    if s.conn.set_call_timeout(wait).is_err() {
        s.spoil();
    }
}

/// A run's or a save's call timeout: CALL_GRACE past its statement timeout, none without one
pub(super) fn call_wait(timeout_s: u64) -> Option<Duration> {
    (timeout_s > 0).then(|| Duration::from_secs(timeout_s) + CALL_GRACE)
}

/// How Cancel (or the timeout) went at the statement running on a session
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Stopping {
    /// Oracle took `alter system cancel sql`: the statement ends with ORA-01013
    Cancelled,
    /// refused (or no answer in time, or taken but slow to stop), so ypacapy shut the session's socket: the call ends
    /// now, the session closes
    Shut,
    /// refused, and the socket couldn't be shut: the statement runs until it ends, then its session closes
    Stuck,
}

/// What the sessions of one connection share: how to sign one in, the idle ones and the leases, and the control
/// session
pub(super) struct Sessions {
    cfg: Config,
    /// how long a run waits for one of the LIVE sessions before it says they're all busy
    wait: Duration,
    idle: Idle<Session>,
    /// Cancel's `alter system cancel sql`, and nothing else: locked for the call, on a blocking thread, so one Cancel
    /// waits for the other. None once it was lost (the next Cancel signs one in) or the connection closed.
    control: StdMutex<Option<Connection>>,
    /// the connection was closed: no control session is signed in again
    closed: AtomicBool,
}

impl Sessions {
    fn new(cfg: Config, wait: Duration, control: Connection) -> Self {
        Sessions { cfg, wait, idle: Idle::new(LIVE, IDLE, STALE), control: StdMutex::new(Some(control)), closed: AtomicBool::new(false) }
    }

    /// A session of its own for one run, save or catalog read: once one of LIVE is free (waiting `wait` at most), an
    /// idle one that still answers, else a new one, with the error as it came (lost or not)
    pub(super) async fn session(&self) -> Result<Leased, OrErr> {
        let permit = match self.idle.permit(self.wait).await {
            Ok(p) => p,
            Err(Shut::Closed) => return Err(OrErr::Lost("The connection was closed.".into())),
            Err(Shut::Busy) => {
                return Err(OrErr::Busy(format!(
                    "All {LIVE} of this connection's sessions stayed busy for {} s. A statement Oracle wouldn't cancel keeps its session until it ends.",
                    self.wait.as_secs()
                )))
            }
        };
        // one idle past STALE answers a ping first, PING_WAIT at most (its IDLE_CALL ends the call about then too);
        // one that doesn't closes on its thread
        while let Some((s, stale)) = self.idle.take() {
            if !stale {
                return Ok(self.idle.lease(permit, s));
            }
            let ping = tokio::task::spawn_blocking(move || s.conn.ping().is_ok().then_some(s));
            if let Ok(Ok(Some(s))) = tokio::time::timeout(PING_WAIT, ping).await {
                return Ok(self.idle.lease(permit, s));
            }
        }
        // a new one, given `wait` for all of its sign-in. One that signs in later closes on its thread, its slot held
        // until it has.
        let cfg = self.cfg.clone();
        let open = tokio::task::spawn_blocking(move || (Session::open(&cfg), permit));
        match tokio::time::timeout(self.wait, open).await {
            Ok(Ok((Ok(s), permit))) => Ok(self.idle.lease(permit, s)),
            Ok(Ok((Err(e), _))) => Err(e),
            Ok(Err(e)) => Err(joined(e)),
            Err(_) => Err(OrErr::Timeout),
        }
    }

    /// The heartbeat under `permit`: `select 1 from dual` on an idle session; one that doesn't answer closes, and a
    /// new one is tried, to tell a stale session from a server that's gone. The one that answered goes back idle.
    /// Blocking; each call gives up after IDLE_CALL.
    fn beat(&self, permit: Permit) -> Result<(), OrErr> {
        let one = |c: &Connection| c.query_row("select 1 from dual", &[]).map(|_| ()).map_err(OrErr::from);
        if let Some((s, _)) = self.idle.take() {
            if one(&s.conn).is_ok() {
                drop(self.idle.lease(permit, s));
                return Ok(());
            }
            // dropping it closes it
            drop(s);
        }
        let s = Session::open(&self.cfg)?;
        let r = one(&s.conn);
        let back = self.idle.lease(permit, s);
        if r.is_err() {
            back.spoil();
        }
        r
    }

    /// Closes the idle sessions and the control session; the leased ones close when they come back. A Cancel that has
    /// the control session meanwhile closes it when it's done.
    fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
        self.idle.close();
        let control = self.control.try_lock().ok().and_then(|mut g| g.take());
        off_thread(move || drop(control));
    }

    /// Cancel: `alter system cancel sql 'SID, SERIAL'` on the control session, which stops the statement running in
    /// that session (ORA-01013 there) and leaves the session up. One kept from before that's lost (a server's idle
    /// limit, a firewall) is signed in again and the cancel sent once more. Err is Oracle's answer: ORA-01031 when the
    /// user may not, ORA-02065 before Oracle 18c. Blocking.
    pub(super) fn cancel_sql(&self, sid: u64, serial: u64) -> Result<(), String> {
        if sid == 0 || serial == 0 {
            return Err("There's no session to cancel.".into());
        }
        let sql = cancel_text(sid, serial);
        let send = |c: &Connection| c.execute(&sql, &[]).map(|_| ()).map_err(OrErr::from);
        let mut control = self.control.lock().unwrap_or_else(|e| e.into_inner());
        let (c, r) = match control.take() {
            Some(c) => match send(&c) {
                Err(e) if e.lost() => {
                    drop(c);
                    let c = self.control_dial().map_err(|e| e.to_string())?;
                    let r = send(&c);
                    (c, r)
                }
                r => (c, r),
            },
            None => {
                let c = self.control_dial().map_err(|e| e.to_string())?;
                let r = send(&c);
                (c, r)
            }
        };
        // kept for the next Cancel, unless it was lost or the connection closed meanwhile (dropping it closes it)
        if !matches!(&r, Err(e) if e.lost()) && !self.closed.load(Ordering::SeqCst) {
            *control = Some(c);
        }
        r.map_err(|e| e.to_string())
    }

    /// A control session, signed in now; its calls give up after CONTROL_WAIT. Blocking.
    fn control_dial(&self) -> Result<Connection, OrErr> {
        if self.closed.load(Ordering::SeqCst) {
            return Err(OrErr::Lost("The connection was closed.".into()));
        }
        let c = dial(&self.cfg)?;
        c.set_call_timeout(Some(CONTROL_WAIT))?;
        Ok(c)
    }

    /// Stops the statement running on `s` for Cancel or the timeout: `alter system cancel sql` from the control
    /// session, given CONTROL_WAIT; refused or not answered, its socket shut. In the console history as the cancel,
    /// with what happened. `s` is spoiled either way: a cancel may still be on its way to it.
    pub(super) async fn interrupt(self: &Arc<Self>, s: &Arc<Leased>) -> Stopping {
        s.spoil();
        let (sid, serial) = (s.sid, s.serial);
        let (sessions, held) = (self.clone(), s.clone());
        let call = async move {
            let cancel = tokio::task::spawn_blocking(move || sessions.cancel_sql(sid, serial));
            let refused = match tokio::time::timeout(CONTROL_WAIT, cancel).await {
                Ok(Ok(Ok(()))) => return Ok(()),
                Ok(Ok(Err(e))) => e,
                Ok(Err(e)) => format!("The Oracle driver stopped: {e}"),
                Err(_) => format!("Oracle didn't answer the cancel in {} s", CONTROL_WAIT.as_secs()),
            };
            Err((refused, held.shut()))
        };
        let said = console::sent(cancel_text(sid, serial)).flag(Flag::Cancel).run_with(call, |l, r| match r {
            Ok(()) => l,
            Err((e, true)) => l.err(format!("{}. ypacapy closed the query's connection instead.", e.trim_end_matches('.'))),
            Err((e, false)) => l.err(format!("{}. ypacapy couldn't close the query's connection either: the statement runs until it ends.", e.trim_end_matches('.'))),
        });
        match console::again("Cancel", said).await {
            Ok(()) => Stopping::Cancelled,
            Err((_, true)) => Stopping::Shut,
            Err((_, false)) => Stopping::Stuck,
        }
    }
}

/// Closing the last handle closes what's left, as `close` does
impl Drop for Sessions {
    fn drop(&mut self) {
        self.close();
    }
}

/// A job on `s` (a run's statements on a blocking thread, a save's calls) against Cancel and the statement timeout
/// (`race`). Ok: it came back first. Err: the stop came first; `stop` is set (no statement starts after it), the
/// statement running gets `Sessions::interrupt`, and the job gets STOP_WAIT to come back: Err holds the stop, how the
/// interrupt went and what the job gave if it came back in time (one that came back Ok ran to its end: a normal
/// finish). When Oracle took the cancel but the job isn't back in time (a long rollback), the socket is shut too, so
/// the session gives back its slot now: that counts as Shut. When the statement runs on (Stuck), only a job that's
/// back already counts.
pub(super) async fn stop_blocking<T>(sessions: &Arc<Sessions>, s: &Arc<Leased>, job: impl Future<Output = T>, stop: &AtomicBool, token: &CancellationToken, timeout_s: u64) -> Result<T, (Stop, Stopping, Option<T>)> {
    tokio::pin!(job);
    let stopped = match race(&mut job, token, timeout_s).await {
        Ok(t) => return Ok(t),
        Err(st) => st,
    };
    stop.store(true, Ordering::SeqCst);
    let how = sessions.interrupt(s).await;
    let out = match how {
        Stopping::Stuck => (&mut job).now_or_never(),
        Stopping::Cancelled | Stopping::Shut => tokio::time::timeout(STOP_WAIT, &mut job).await.ok(),
    };
    let how = if out.is_none() && how == Stopping::Cancelled && s.shut() { Stopping::Shut } else { how };
    Err((stopped, how, out))
}

/// What Cancel sends for a session: `alter system cancel sql '412, 38117'`
pub(super) fn cancel_text(sid: u64, serial: u64) -> String {
    format!("alter system cancel sql '{sid}, {serial}'")
}

/// The session's SID and serial#, as alter system cancel sql names them: the driver's own, from signing in, else read
/// from the session (dbms_debug_jdwp needs no V$ privilege). 0 for one that can't be read. Blocking.
fn ids(c: &Connection) -> Result<(u64, u64), OrErr> {
    if let (Ok(sid), Ok(serial)) = (c.session_id(), c.serial_num()) {
        if sid > 0 && serial > 0 {
            return Ok((sid as u64, serial as u64));
        }
    }
    let r = c.query_row("select sys_context('USERENV', 'SID'), dbms_debug_jdwp.current_session_serial from dual", &[])?;
    let num = |i: usize| -> Result<u64, OrErr> { Ok(r.get::<Option<String>>(i)?.and_then(|v| v.trim().parse().ok()).unwrap_or(0)) };
    Ok((num(0)?, num(1)?))
}

// ---------- the open connection ----------

pub struct OrOpen {
    sessions: Arc<Sessions>,
    /// "Oracle Database 19c Enterprise Edition (19.27.0.0.0)": the query line's and Test's
    pub product: String,
    /// "Oracle Database 19c, 19.27": the server as a run's or a save's outcome names it, beside where it ran
    /// (Finish.at)
    server: String,
    /// the schema a session starts in, as signing in found it (the user's when Oracle said none): the query line's
    /// default, and where a run that moved its session puts it back
    pub schema: String,
    /// the service or SID the query line names: ERPPDB1
    pub service: String,
    heartbeat: Option<bool>,
}

impl OrOpen {
    /// A catalog read on a session of its own, in the console history. Binds are :1, :2 …
    pub(in crate::db) async fn rows(&self, sql: &str, params: &[&str]) -> Result<TextRows, String> {
        Ok(self.rows_many(&[(sql, params)]).await?.pop().unwrap_or_default())
    }

    /// Catalog reads in turn on one session, in one trip to a blocking thread: each read's rows, or the first error.
    /// Each is a line of its own in the console history. Binds are :1, :2 …
    pub(in crate::db) async fn rows_many(&self, reads: &[(&str, &[&str])]) -> Result<Vec<TextRows>, String> {
        let shown: Vec<String> = reads.iter().map(|(sql, p)| console::with_binds(sql, p, console::Binds::Colon)).collect();
        let owned: Vec<(String, Vec<String>)> = reads.iter().map(|(sql, p)| (sql.to_string(), p.iter().map(|v| v.to_string()).collect())).collect();
        let started = console::start();
        let s = match self.sessions.session().await {
            Ok(s) => s,
            Err(e) => {
                if let Some(text) = shown.first() {
                    console::log(&started, text.clone()).err(e.to_string()).send();
                }
                return Err(e.to_string());
            }
        };
        let done = tokio::task::spawn_blocking(move || {
            call_timeout(&s, Some(READ_WAIT));
            let mut out = vec![];
            for (sql, params) in &owned {
                let t = console::start();
                let r = read(&s.conn, sql, params);
                if matches!(&r, Err(e) if e.lost()) {
                    s.spoil();
                }
                let failed = r.is_err();
                out.push((t, t.ms(), r));
                if failed {
                    break;
                }
            }
            if s.kept() {
                call_timeout(&s, Some(IDLE_CALL));
            }
            out
        })
        .await
        .map_err(|e| joined(e).to_string())?;
        let mut rows = Vec::with_capacity(done.len());
        for ((t, ms, r), text) in done.into_iter().zip(shown) {
            console::log(&t, text).took(ms).of(&r, rows_text, |e: &OrErr| e.to_string()).send();
            rows.push(r.map_err(|e| e.to_string())?);
        }
        Ok(rows)
    }

    /// A session of its own for one run or save; every session busy isn't a failed sign-in, so that one is the run's
    /// error
    pub(super) async fn session(&self, conn: &Conn) -> Result<Leased, Failed<OrErr>> {
        self.sessions.session().await.map_err(|e| match e {
            OrErr::Busy(_) => Failed::Run(e),
            e => Failed::Connect(open_err(&e, conn)),
        })
    }
}

/// The connection's sessions, opened on first use with the control session (its ABOUT read) and kept for the session.
/// Closing closes the idle ones and the control session; a run still holding a session closes it when it ends.
impl Kept for OrOpen {
    type Key = String;
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<String, Arc<Self>>> {
        &state.oracle
    }
    fn key(conn: &Conn, _database: &str) -> Result<String, String> {
        Ok(conn.id.clone())
    }
    fn conn_id(key: &String) -> &str {
        key
    }
    async fn connect(conn: &Conn, _key: &String, secret: Option<String>) -> Result<Self, OpenErr> {
        let cfg = config(conn, secret)?;
        let c = dial_async(&cfg, conn).await.map_err(|e| open_err(&e, conn))?;
        let (c, about) = about(c).await.map_err(|e| open_err(&e, conn))?;
        // from here on the control session: Cancel's
        if let Err(e) = c.set_call_timeout(Some(CONTROL_WAIT)) {
            off_thread(move || drop(c));
            return Err(open_err(&OrErr::of(&e), conn));
        }
        let schema = if about.schema.is_empty() { about.user } else { about.schema };
        Ok(OrOpen {
            sessions: Arc::new(Sessions::new(cfg, conn.connect_wait(), c)),
            server: run::short_server(&about.server),
            product: about.server,
            schema,
            service: service_label(conn),
            heartbeat: conn.heartbeat,
        })
    }
    fn heartbeat(&self) -> Option<bool> {
        self.heartbeat
    }
    /// `select 1 from dual` on an idle session (Sessions::beat), under a slot of its own: with every session out on
    /// a run, it says nothing. Cancel never waits on it.
    async fn beat(&self) -> Option<bool> {
        // None after close, too
        let permit = self.sessions.idle.try_permit()?;
        let sessions = self.sessions.clone();
        let call = async move { tokio::task::spawn_blocking(move || sessions.beat(permit)).await.map_err(joined)? };
        Some(console::ping("select 1 from dual", BEAT_WAIT, call, |_| "1 row".into(), |e: &OrErr| e.to_string()).await)
    }
    fn closed(gone: Vec<Arc<Self>>) {
        for o in gone {
            o.sessions.close();
        }
    }
}

impl sql_run::Served for OrOpen {
    fn server(&self) -> &str {
        &self.server
    }
}

// ---------- connections ----------

/// New connection > Test: one session, what the server is and who signed in, closed again
pub async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let cfg = config(conn, password)?;
    let c = dial_async(&cfg, conn).await.map_err(|e| connect_err(&e, conn))?;
    let (c, about) = about(c).await.map_err(|e| connect_err(&e, conn))?;
    let ms = t.elapsed().as_millis() as u64;
    off_thread(move || drop(c));
    // a SYSOPER session's user is PUBLIC: the name typed is the one that signed in
    let who = match privilege_word(conn) {
        Some(p) => format!("{}, as {p}", trimmed(&conn.user).map(|u| u.to_uppercase()).unwrap_or(about.user)),
        None => about.user,
    };
    Ok(TestResult { server: about.server, ms, note: Some(format!("Signed in as {who}")), mismatch: None })
}

/// The query line: no databases to pick (one service per connection), the users as schemas: the signed-in user's own
/// first, then the other users that own something this user can see, then the ones Oracle maintains (SYS, SYSTEM,
/// XDB …)
pub async fn open_info(state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let rows = o
        .rows(
            "select u.username from all_users u \
             where u.username = user or exists (select 1 from all_objects o where o.owner = u.username and rownum = 1) \
             order by case when u.username = user then 0 when u.oracle_maintained = 'Y' then 2 else 1 end, u.username",
            &[],
        )
        .await?;
    let mut schemas: Vec<String> = rows.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect();
    let default_schema = o.schema.clone();
    if !default_schema.is_empty() && !schemas.contains(&default_schema) {
        schemas.insert(schemas.len().min(1), default_schema.clone());
    }
    Ok(OpenInfo { server: o.product.clone(), databases: vec![], database: o.service.clone(), schemas, default_schema })
}

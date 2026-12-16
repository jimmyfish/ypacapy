//! Oracle's errors in words: what went wrong (OrErr) from the driver's error, how a run's outcome reads it (RunErr),
//! Oracle's own message as an error box, and what to try when signing in fails.

use oracledb::ErrorKind;

use super::*;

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
    /// anything else on the way, not Oracle's answer (a thread that didn't come back, a missing password)
    Other(String),
    /// a run's stop that stopped nothing: Oracle refused alter system cancel sql and the query's socket couldn't be
    /// shut, so the statement may still be running. `armed`: a statement timeout is set. Worded by still_running.
    Running { stop: Stop, armed: bool },
}

impl std::fmt::Display for OrErr {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            OrErr::Db { text, .. } | OrErr::Lost(text) | OrErr::Other(text) => f.write_str(text),
            OrErr::Timeout => f.write_str("Oracle didn't answer in time."),
            OrErr::Tls(cause) => write!(f, "TLS: {cause}"),
            OrErr::Running { stop, armed } => f.write_str(&still_running(*stop, *armed).message),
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
            ErrorKind::InvalidSid(_, sid, host, port) => listener(
                12505,
                format!("ORA-12505: the listener at {host}:{port} doesn't know a SID called {sid}. If it's a service name, connect by service name."),
            ),
            ErrorKind::ListenerRefusedConnection(_, host, port, n) => {
                listener(*n, format!("ORA-{n:05}: the listener at {host}:{port} refused the connection."))
            }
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
pub(super) fn joined(e: tokio::task::JoinError) -> OrErr {
    OrErr::Other(format!("The Oracle driver stopped: {e}"))
}

impl RunErr for OrErr {
    /// Oracle's own, worded by `words`
    type Server = OrErr;
    fn text(&self) -> String {
        self.to_string()
    }
    fn fault(&self) -> Fault<&OrErr> {
        match self {
            OrErr::Db { .. } | OrErr::Running { .. } => Fault::Server(self),
            OrErr::Lost(_) | OrErr::Timeout => Fault::Lost(self.to_string()),
            OrErr::Tls(_) | OrErr::Other(_) => Fault::Other(self.to_string()),
        }
    }
    /// Oracle's words, a Messages line each; none for a stop that stopped nothing (ypacapy's words, not Oracle's)
    fn said(&self) -> Vec<String> {
        match self {
            OrErr::Running { .. } => vec![],
            _ => self.to_string().lines().map(String::from).collect(),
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
/// A stop that stopped nothing in still_running's.
pub(super) fn words(e: &OrErr) -> RunError {
    if let OrErr::Running { stop, armed } = e {
        return still_running(*stop, *armed);
    }
    let text = e.to_string();
    RunError::said(bare(&text), text, &['.'])
}

/// A stop that stopped nothing (OrErr::Running: Oracle refused alter system cancel sql and the query's socket couldn't
/// be shut), as the run's error. `armed`: a statement timeout is set, so the driver breaks the call itself, CALL_GRACE
/// past it.
fn still_running(stop: Stop, armed: bool) -> RunError {
    let what = if stop.timed_out() { "The statement timeout passed" } else { "You cancelled" };
    let until = if armed {
        format!("the driver gives up on the call {} s past the statement timeout", CALL_GRACE.as_secs())
    } else {
        "the statement runs on the server until it ends".to_string()
    };
    let message = format!("{what}, but Oracle refused alter system cancel sql and ypacapy couldn't close the query's connection, so {until}. Its session closes then, which rolls back what the run wrote.");
    let hint = "Oracle stops a statement from another session only for a user with ALTER SYSTEM. Without it, a statement timeout (Settings › Queries) lets the driver break the call itself.";
    RunError { title: "Oracle didn't stop the statement".into(), message, hint: Some(hint.into()), ..Default::default() }
}

/// A save's error, with the lines the save gave before it in Messages
pub(in crate::db) fn run_error(e: &OrErr, conn: &Conn, ms: u64, before: &[Note]) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, before, words))
}

/// A sentence ends with its stop
fn stopped(s: &str) -> String {
    let s = s.trim_end();
    if s.ends_with(['.', '!', '?']) {
        s.to_string()
    } else {
        format!("{s}.")
    }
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

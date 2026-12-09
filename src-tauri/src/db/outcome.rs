//! What a run hands the app: its outcome, and the Messages lines it left.

use serde::Serialize;

use super::ResultSet;
use crate::conns::Conn;
use crate::guard::Ask;

/// Which stopped a run: Cancel or the statement timeout
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::db) enum Why {
    Cancel,
    Timeout,
}

/// What stopped a run before it ended, and `closed`: the engine couldn't stop the statement on its connection, so
/// ypacapy closed the connection to stop it. The race hands it over with `closed` false (`Stop::new`); an engine
/// that closed the connection says so with `closing()`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::db) struct Stop {
    pub why: Why,
    pub closed: bool,
}

impl Stop {
    /// Stopped by `why`, the connection still open
    pub fn new(why: Why) -> Stop {
        Stop { why, closed: false }
    }

    /// The same stop, the engine having closed the connection to get it
    pub fn closing(self) -> Stop {
        Stop { closed: true, ..self }
    }

    /// The statement timeout stopped it, not Cancel
    pub fn timed_out(&self) -> bool {
        self.why == Why::Timeout
    }
}

/// One Messages line and what it is: info (what the server says), print (a SQL Server batch's PRINT), note
/// (ypacapy's own), err (the server's error)
#[derive(Serialize, Debug, Clone)]
pub struct Note {
    pub(in crate::db) kind: NoteKind,
    pub(in crate::db) text: String,
}

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum NoteKind {
    Info,
    Print,
    Note,
    Err,
}

impl Note {
    pub fn new(kind: NoteKind, text: impl Into<String>) -> Self {
        Note { kind, text: text.into() }
    }
}

impl From<String> for Note {
    fn from(text: String) -> Self {
        Note::new(NoteKind::Info, text)
    }
}

pub(in crate::db) fn infos(v: Vec<String>) -> Vec<Note> {
    v.into_iter().map(Note::from).collect()
}

/// How much a server read to answer a run
#[derive(Serialize, Clone, Copy, Debug, Default, PartialEq)]
pub struct ReadStats {
    pub rows: u64,
    pub bytes: u64,
}

/// DynamoDB: the read and write capacity units a run consumed, summed over its statements
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
pub struct Capacity {
    pub read: f64,
    pub write: f64,
}

/// DynamoDB: a select DynamoDB answered with a scan (no partition key given with =): what it read, and the index a
/// Query could use instead
#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScanNote {
    pub table: String,
    /// the attributes the where filters on that aren't the key
    pub filtered: Vec<String>,
    /// a page full: DynamoDB read `limit` items (NextToken came back)
    pub read_full: bool,
    pub limit: Option<u32>,
    /// an index whose partition key the where gives with =
    pub index: Option<String>,
    /// the same statement on that index: `"orders"."by_status"`
    pub command: Option<String>,
}

/// A run that finished. Build one with only the fields it has: `RunDone { sets, ms, server, ..Default::default() }`.
#[derive(Serialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct RunDone {
    pub sets: Vec<ResultSet>,
    pub messages: Vec<Note>,
    pub ms: u64,
    /// the row limit ypacapy added, if it did
    pub limit: Option<usize>,
    pub affected: Option<u64>,
    /// CREATE, ALTER or DROP ran: the schema tree reloads
    pub ddl: bool,
    pub last_is_query: bool,
    pub server: String,
    /// where it ran, when the engine says more than the server: "service ERPPDB1, schema FINANCE"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub at: Option<String>,
    /// how the row limit ypacapy added reads, when it isn't "limit n": "fetch first 20", "offset 20"
    #[serde(skip_serializing_if = "Option::is_none")]
    pub limit_says: Option<String>,
    /// why Next has no page after this one (SQL Server without an order by)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub no_paging: Option<String>,
    /// whether there's a page after this one, when the engine knows (Cassandra's paging state); None: Next guesses
    /// from the page's rows
    #[serde(skip_serializing_if = "Option::is_none")]
    pub more: Option<bool>,
    /// rows and bytes the server read to answer (ClickHouse's progress), summed over the run's statements
    #[serde(skip_serializing_if = "Option::is_none")]
    pub read: Option<ReadStats>,
    /// DynamoDB: read and write capacity units the run consumed
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capacity: Option<Capacity>,
    /// DynamoDB: the select read the table with a scan; what it read and the index a Query could use
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scan: Option<ScanNote>,
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RunOutcome {
    Done(RunDone),
    /// The write guard asks first; call again with an approval.
    Ask(Ask),
    Error(RunError),
    /// `closed`: Cancel couldn't stop the statement on its connection (Oracle without the privilege, SQL Server's
    /// unacknowledged attention), so ypacapy closed the run's connection. Build it with RunOutcome::cancelled.
    #[serde(rename_all = "camelCase")]
    Cancelled {
        ms: u64,
        timeout: bool,
        #[serde(skip_serializing_if = "std::ops::Not::not")]
        closed: bool,
    },
}

impl RunOutcome {
    /// Cancel or the timeout stopped the run after `ms`
    pub(in crate::db) fn cancelled(ms: u64, stop: Stop) -> RunOutcome {
        RunOutcome::Cancelled { ms, timeout: stop.timed_out(), closed: stop.closed }
    }

    /// The connection is gone: the session drops it and the app offers Reconnect
    pub fn lost(&self) -> bool {
        matches!(self, RunOutcome::Error(e) if e.lost())
    }
}

/// A run that failed. Build one with only the fields it has: `RunError { title, message, ms, ..Default::default() }`.
#[derive(Serialize, Default, Debug)]
#[serde(rename_all = "camelCase")]
pub struct RunError {
    pub title: String,
    /// the database's own words, as its own client prints them
    pub says: Option<String>,
    pub message: String,
    pub hint: Option<String>,
    pub ms: u64,
    /// what the app offers under the error, if anything
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recover: Option<Recover>,
    /// SQL Server: Messages as the run left them, the lines before the error, then the error's
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub messages: Vec<Note>,
    /// why it failed, for the session: the app reads `recover`, which the constructors derive from it
    #[serde(skip)]
    pub cause: Cause,
}

/// Why a run failed, as the session acts on it
#[derive(Debug, Default, Clone, Copy, PartialEq, Eq)]
pub enum Cause {
    /// the server (or the file) answered with an error: nothing to reconnect
    #[default]
    Server,
    /// the connection went while the run had it: dropped, and Reconnect offered
    Lost,
    /// the connection never opened because nothing answered: Reconnect offered
    NoConnect,
}

impl Cause {
    /// What the app offers under an error of this cause
    fn recover(self) -> Option<Recover> {
        match self {
            Cause::Lost | Cause::NoConnect => Some(Recover::Reconnect),
            Cause::Server => None,
        }
    }
}

impl RunError {
    /// A failure of `cause` with the app's offer derived from it
    fn caused(cause: Cause, title: String, message: String, hint: Option<String>, ms: u64) -> RunError {
        RunError { title, message, hint, ms, recover: cause.recover(), cause, ..Default::default() }
    }

    /// "Lost the connection to {name}", with Reconnect under it
    pub fn connection_lost(conn: &Conn, message: String, hint: String, ms: u64) -> RunError {
        RunError::caused(Cause::Lost, format!("Lost the connection to {}", conn.name), message, Some(hint), ms)
    }

    /// "Couldn't connect to {name}": the client never opened, with Reconnect under it
    pub fn no_connect(conn: &Conn, message: String, ms: u64) -> RunError {
        RunError::couldnt_connect(conn, message, ms, true)
    }

    /// "Couldn't connect to {name}": `lost`, nothing answered (Reconnect under it); else the server refused (a
    /// password, a database it doesn't have), which reconnecting wouldn't change
    pub fn couldnt_connect(conn: &Conn, message: String, ms: u64, lost: bool) -> RunError {
        RunError::caused(if lost { Cause::NoConnect } else { Cause::Server }, format!("Couldn't connect to {}", conn.name), message, None, ms)
    }

    /// The text couldn't be read: Capy reads it before sending, so nothing was sent
    pub fn unread(conn: &Conn, title: impl Into<String>, says: Option<String>, message: String, ms: u64) -> RunError {
        RunError { title: title.into(), says, message, hint: Some(format!("Capy reads it before sending, so nothing was sent to {}.", conn.name)), ms, ..Default::default() }
    }

    /// The connection is gone, or never opened: the session drops what it had and the app offers Reconnect
    pub fn lost(&self) -> bool {
        matches!(self.cause, Cause::Lost | Cause::NoConnect)
    }
}

/// How a run of one request or command after another ended: every reply (the item, its reply, its ms); the replies
/// before the one that failed, its index and why; or Cancel or the timeout stopped it
pub(in crate::db) enum Step<I, R, E> {
    Done(Vec<(I, R, u64)>),
    Failed(Vec<(I, R, u64)>, usize, E),
    Cancelled(Stop),
}

/// The one way on the app offers under an error
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Recover {
    /// the connection is gone: Reconnect
    Reconnect,
    /// CockroachDB's 40001: the server rolled the transaction back and asks for it to be run again. The app offers
    /// Run again; ypacapy never re-runs a write on its own
    RunAgain,
    /// Redis and Elasticsearch: a command that does what was meant (HGETALL for a hash read with LRANGE); Cassandra:
    /// the statement with allow filtering added. The app offers it on a button that says `label`
    Fix { command: String, label: String },
    /// DynamoDB: an expired SSO sign-in; the app offers Copy the command and Run again
    SignIn { command: String },
}

impl Recover {
    /// The command on a button that says "Use <word> and run"; `word` None: the command's first word
    pub fn use_and_run(command: String, word: Option<&str>) -> Recover {
        let label = format!("Use {} and run", word.unwrap_or_else(|| command.split(' ').next().unwrap_or("")));
        Recover::Fix { command, label }
    }
}

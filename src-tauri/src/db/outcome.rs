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

/// How a stop left the statement it was meant for
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::db) enum Ended {
    /// it stopped, and its connection stays
    Stopped,
    /// the engine couldn't stop it on its connection, so ypacapy closed the connection to stop it
    Closed,
    /// the engine couldn't stop it and ypacapy couldn't close its connection either (Oracle refusing the cancel, the
    /// socket not shut): it may still be running. Not a cancel: the run ends as the engine's error for it
    /// (EngineDriver::running).
    Running,
}

/// What stopped a run before it ended, and how that left its statement (`ended`). The race hands it over Stopped
/// (`Stop::new`); an engine that closed the connection says so with `closing()`, one that couldn't stop it at all with
/// `running()`.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::db) struct Stop {
    pub why: Why,
    pub ended: Ended,
}

impl Stop {
    /// Stopped by `why`, the connection still open
    pub fn new(why: Why) -> Stop {
        Stop { why, ended: Ended::Stopped }
    }

    /// The same stop, the engine having closed the connection to get it
    pub fn closing(self) -> Stop {
        Stop { ended: Ended::Closed, ..self }
    }

    /// The same stop, the statement still running: the engine couldn't stop it nor close its connection
    pub fn running(self) -> Stop {
        Stop { ended: Ended::Running, ..self }
    }

    /// ypacapy closed the connection to stop it
    pub fn closed(&self) -> bool {
        self.ended == Ended::Closed
    }

    /// The statement timeout stopped it, not Cancel
    pub fn timed_out(&self) -> bool {
        self.why == Why::Timeout
    }
}

/// One Messages line and what it is: info (what the server says), print (a SQL Server batch's PRINT), note
/// (ypacapy's own), err (the server's error)
#[derive(Serialize, Debug, Clone)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Note {
    pub(in crate::db) kind: NoteKind,
    pub(in crate::db) text: String,
}

#[derive(Serialize, Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ReadStats {
    pub rows: u64,
    pub bytes: u64,
}

/// `run:progress`, while a run's statement is out: the rows the server has read of the rows it expects to read (the
/// total can grow), bytes, and the engine's own estimate of how much is done, 0 to 100, when it makes one (DuckDB's;
/// ClickHouse sends rows and bytes). The window keeps the latest per run id (src/lib/progress.ts).
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub(in crate::db) struct ProgressEvent<'a> {
    pub run_id: &'a str,
    pub read: u64,
    pub total: u64,
    pub bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub percent: Option<f64>,
}

impl ProgressEvent<'_> {
    /// Sends it to the window
    pub fn emit(self) {
        crate::console::emit("run:progress", self);
    }
}

/// DynamoDB: the read and write capacity units a run consumed, summed over its statements
#[derive(Serialize, Clone, Debug, Default, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Capacity {
    pub read: f64,
    pub write: f64,
}

/// DynamoDB: a select DynamoDB answered with a scan (no partition key given with =): what it read, and the index a
/// Query could use instead
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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
/// What the engine adds besides is its `finish`, in the same JSON object; `done.limit` reads it too (Deref).
#[derive(Serialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct RunDone {
    pub sets: Vec<ResultSet>,
    pub messages: Vec<Note>,
    pub ms: u64,
    pub affected: Option<u64>,
    /// CREATE, ALTER or DROP ran: the schema tree reloads
    pub ddl: bool,
    pub last_is_query: bool,
    pub server: String,
    #[serde(flatten)]
    pub finish: Finish,
}

impl std::ops::Deref for RunDone {
    type Target = Finish;
    fn deref(&self) -> &Finish {
        &self.finish
    }
}

impl std::ops::DerefMut for RunDone {
    fn deref_mut(&mut self) -> &mut Finish {
        &mut self.finish
    }
}

/// What a finished run says besides its sets and counts, each when the engine knows it: RunDone's own part, flattened
/// into its JSON. An engine's SQL run hands it SqlRun at the end (SqlRun::execute's `then`); a RunDone built by hand
/// sets what it has: `finish: Finish { limit, ..Default::default() }`.
#[derive(Serialize, Default, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Finish {
    /// the row limit ypacapy added, if it did
    pub limit: Option<usize>,
    /// where it ran, when the engine says more than the server: "service ERPPDB1, schema FINANCE"
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub at: Option<String>,
    /// how the row limit ypacapy added reads, when it isn't "limit n": "fetch first 20", "offset 20"
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub limit_says: Option<String>,
    /// why Next has no page after this one (SQL Server without an order by)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub no_paging: Option<String>,
    /// whether there's a page after this one, when the engine knows (Cassandra's paging state); None: Next guesses
    /// from the page's rows
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub more: Option<bool>,
    /// rows and bytes the server read to answer (ClickHouse's progress), summed over the run's statements
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub read: Option<ReadStats>,
    /// DynamoDB: read and write capacity units the run consumed
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub capacity: Option<Capacity>,
    /// DynamoDB: the select read the table with a scan; what it read and the index a Query could use
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub scan: Option<ScanNote>,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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
        #[cfg_attr(test, ts(as = "Option<bool>", optional))]
        closed: bool,
    },
}

impl RunOutcome {
    /// Cancel or the timeout stopped the run after `ms`. A stop that left the statement running isn't one:
    /// SqlRun::finish words it as the engine's error.
    pub(in crate::db) fn cancelled(ms: u64, stop: Stop) -> RunOutcome {
        RunOutcome::Cancelled { ms, timeout: stop.timed_out(), closed: stop.closed() }
    }

    /// The connection is gone: the session drops it and the app offers Reconnect
    pub fn lost(&self) -> bool {
        matches!(self, RunOutcome::Error(e) if e.lost())
    }
}

/// A run that failed. Build one with only the fields it has: `RunError { title, message, ms, ..Default::default() }`.
#[derive(Serialize, Default, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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
    #[cfg_attr(test, ts(optional))]
    pub recover: Option<Recover>,
    /// SQL Server: Messages as the run left them, the lines before the error, then the error's
    #[serde(skip_serializing_if = "Vec::is_empty")]
    #[cfg_attr(test, ts(as = "Option<Vec<Note>>", optional))]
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

impl RunError {
    /// The server's error in its own words (Oracle's, DuckDB's): `bare`, its message without the server's head, is the
    /// message and, capitalised and without its closing `ends`, the title; `says` is all it said
    pub(in crate::db) fn said(bare: String, says: String, ends: &[char]) -> RunError {
        RunError { title: super::capitalise(bare.trim_end_matches(ends)), message: bare, says: Some(says), ..Default::default() }
    }
}

/// The one way on the app offers under an error
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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

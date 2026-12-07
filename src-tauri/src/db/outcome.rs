//! What a run hands the app: its outcome, and the Messages lines it left.

use serde::Serialize;

use super::ResultSet;
use crate::conns::Conn;
use crate::guard::Ask;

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
}

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RunOutcome {
    Done(RunDone),
    /// The write guard asks first; call again with an approval.
    Ask(Ask),
    Error(RunError),
    #[serde(rename_all = "camelCase")]
    Cancelled { ms: u64, timeout: bool },
}

impl RunOutcome {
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
}

impl RunError {
    /// "Lost the connection to {name}", with Reconnect under it
    pub fn connection_lost(conn: &Conn, message: String, hint: String, ms: u64) -> RunError {
        RunError { title: format!("Lost the connection to {}", conn.name), message, hint: Some(hint), ms, recover: Some(Recover::Reconnect), ..Default::default() }
    }

    /// "Couldn't connect to {name}": the client never opened, with Reconnect under it
    pub fn no_connect(conn: &Conn, message: String, ms: u64) -> RunError {
        RunError { title: format!("Couldn't connect to {}", conn.name), message, ms, recover: Some(Recover::Reconnect), ..Default::default() }
    }

    /// The text couldn't be read: Capy reads it before sending, so nothing was sent
    pub fn unread(conn: &Conn, title: impl Into<String>, says: Option<String>, message: String, ms: u64) -> RunError {
        RunError { title: title.into(), says, message, hint: Some(format!("Capy reads it before sending, so nothing was sent to {}.", conn.name)), ms, ..Default::default() }
    }

    pub fn lost(&self) -> bool {
        matches!(self.recover, Some(Recover::Reconnect))
    }
}

/// How a run of one request or command after another ended: every reply (the item, its reply, its ms); the replies
/// before the one that failed, its index and why; or Cancel or the timeout (true) stopped it
pub(in crate::db) enum Step<I, R, E> {
    Done(Vec<(I, R, u64)>),
    Failed(Vec<(I, R, u64)>, usize, E),
    Cancelled(bool),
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
}

impl Recover {
    /// The command on a button that says "Use <word> and run"; `word` None: the command's first word
    pub fn use_and_run(command: String, word: Option<&str>) -> Recover {
        let label = format!("Use {} and run", word.unwrap_or_else(|| command.split(' ').next().unwrap_or("")));
        Recover::Fix { command, label }
    }
}

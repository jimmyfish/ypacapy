//! What a run hands the app: its outcome, and the Messages lines it left.

use serde::Serialize;

use super::ResultSet;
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

#[derive(Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum RunOutcome {
    #[serde(rename_all = "camelCase")]
    Done {
        sets: Vec<ResultSet>,
        messages: Vec<Note>,
        ms: u64,
        /// the row limit ypacapy added, if it did
        limit: Option<usize>,
        affected: Option<u64>,
        /// CREATE, ALTER or DROP ran: the schema tree reloads
        ddl: bool,
        last_is_query: bool,
        server: String,
        /// why Next has no page after this one (SQL Server without an order by)
        #[serde(skip_serializing_if = "Option::is_none")]
        no_paging: Option<String>,
    },
    /// The write guard asks first; call again with an approval.
    Ask(Ask),
    #[serde(rename_all = "camelCase")]
    Error {
        title: String,
        /// the database's own words, as its own client prints them
        says: Option<String>,
        message: String,
        hint: Option<String>,
        /// the connection is gone: Reconnect
        lost: bool,
        ms: u64,
        /// Redis: a command that does what was meant (HGETALL for a hash read with LRANGE); the app offers it
        #[serde(skip_serializing_if = "Option::is_none")]
        fix: Option<String>,
        /// SQL Server: Messages as the run left them, the lines before the error, then the error's
        #[serde(skip_serializing_if = "Vec::is_empty")]
        messages: Vec<Note>,
    },
    #[serde(rename_all = "camelCase")]
    Cancelled { ms: u64, timeout: bool },
}

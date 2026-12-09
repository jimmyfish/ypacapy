//! What went wrong, in Cassandra's words: its errors as cqlsh prints them, and signing in's.

use scylla::errors::{DbError, ExecutionError, NewSessionError, RequestAttemptError};

use crate::conns::Conn;
use crate::db::sql_run::{Fault, RunErr};

/// Cassandra's own error: its code and its words
#[derive(Debug)]
pub(super) struct CDb {
    pub(super) e: DbError,
    pub(super) msg: String,
}

/// What went wrong: Cassandra's own error, a connection that's gone, or anything else on the way
pub(super) type CErr = Fault<CDb>;

impl RunErr for CDb {
    type Server = CDb;
    fn text(&self) -> String {
        says(&self.e, &self.msg)
    }
    fn fault(&self) -> Fault<&CDb> {
        Fault::Server(self)
    }
    fn lost_hint(_: &Conn) -> String {
        "Cassandra stopped answering while the statement ran. A write may still have landed.".into()
    }
    const DID_NOT_RUN: &'static str = "The statement did not run";
    fn said(&self) -> Vec<String> {
        vec![self.text()]
    }
}

impl From<ExecutionError> for CErr {
    fn from(e: ExecutionError) -> Self {
        match e {
            ExecutionError::LastAttemptError(RequestAttemptError::DbError(e, msg)) => CErr::Server(CDb { e, msg }),
            ExecutionError::LastAttemptError(RequestAttemptError::BrokenConnectionError(b)) => CErr::Lost(b.to_string()),
            ExecutionError::LastAttemptError(RequestAttemptError::UnableToAllocStreamId) => CErr::Lost("The connection has no room for another request.".into()),
            ExecutionError::ConnectionPoolError(p) => CErr::Lost(p.to_string()),
            ExecutionError::EmptyPlan => CErr::Other("No node in this connection's datacenter answers. Check Datacenter in its settings.".into()),
            e => CErr::Other(e.to_string()),
        }
    }
}

/// The tree's and a table's reads say what went wrong in the error's line
impl From<CErr> for String {
    fn from(e: CErr) -> String {
        e.text()
    }
}

/// The error's code, cqlsh's name for it and the protocol's words
fn code_of(e: &DbError) -> (i32, &'static str, &'static str) {
    match e {
        DbError::ServerError => (0x0000, "ServerError", "Server error"),
        DbError::ProtocolError => (0x000A, "ProtocolException", "Protocol error"),
        DbError::AuthenticationError => (0x0100, "AuthenticationFailed", "Bad credentials"),
        DbError::Unavailable { .. } => (0x1000, "Unavailable", "Unavailable exception"),
        DbError::Overloaded => (0x1001, "OverloadedErrorMessage", "Coordinator node overloaded"),
        DbError::IsBootstrapping => (0x1002, "IsBootstrappingErrorMessage", "Coordinator node is bootstrapping"),
        DbError::TruncateError => (0x1003, "TruncateError", "Truncate error"),
        DbError::WriteTimeout { .. } => (0x1100, "WriteTimeout", "Coordinator node timed out waiting for replica nodes' responses"),
        DbError::ReadTimeout { .. } => (0x1200, "ReadTimeout", "Coordinator node timed out waiting for replica nodes' responses"),
        DbError::ReadFailure { .. } => (0x1300, "ReadFailure", "Replica(s) failed to execute read"),
        DbError::FunctionFailure { .. } => (0x1400, "FunctionFailure", "Function failure"),
        DbError::WriteFailure { .. } => (0x1500, "WriteFailure", "Replica(s) failed to execute write"),
        DbError::SyntaxError => (0x2000, "SyntaxException", "Syntax error in CQL query"),
        DbError::Unauthorized => (0x2100, "Unauthorized", "Unauthorized"),
        DbError::Invalid => (0x2200, "InvalidRequest", "Invalid query"),
        DbError::ConfigError => (0x2300, "ConfigurationException", "Config error"),
        DbError::AlreadyExists { .. } => (0x2400, "AlreadyExists", "Already exists"),
        DbError::Unprepared { .. } => (0x2500, "Unprepared", "Unprepared"),
        DbError::Other(c) => (*c, "Error", "Error"),
        _ => (-1, "Error", "Error"),
    }
}

/// The error as cqlsh prints it: InvalidRequest: Error from server: code=2200 [Invalid query] message="…"
pub(super) fn says(e: &DbError, msg: &str) -> String {
    let (code, name, words) = code_of(e);
    if code < 0 {
        return format!("{name}: {msg}");
    }
    format!("{name}: Error from server: code={code:04X} [{words}] message=\"{msg}\"")
}

/// Signing in or opening `keyspace`: Cassandra's words, plus what to try. A node that doesn't answer never gets
/// here: `net::reachable` says so first.
pub(super) fn connect_err(e: &NewSessionError, keyspace: &str) -> String {
    if let NewSessionError::UseKeyspaceError(_) = e {
        return format!("There's no keyspace {keyspace} on this cluster, or this user can't use it.");
    }
    // the driver folds a refused sign-in and a failed handshake into the text of one MetadataError, with no variant
    // of their own to match: their words are all there is to go by
    let text = e.to_string();
    if text.contains("Authentication") || text.contains("authenticat") {
        return format!("{text} Check the user and password.");
    }
    if text.contains("certificate") || text.contains("InvalidCertificate") {
        return format!("{text} If the cluster uses a self-signed certificate, pick its CA file, or set TLS to on, without checking the certificate.");
    }
    text
}

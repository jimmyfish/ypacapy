//! The TLS files a connection names (a CA, a client certificate with its key), read the same way for every engine
//! that builds its own TLS, with the same words for what's wrong with them.

use std::fmt::Display;

use super::file;

/// A PEM file the connection names (CA, client certificate), read whole; None when it names none
pub(in crate::db) fn read_pem(f: &Option<String>) -> Result<Option<Vec<u8>>, String> {
    file(f).map(|p| std::fs::read(&p).map_err(|e| format!("Could not read {}: {e}", p.display()))).transpose()
}

/// The `what` file the connection names ("CA file", "client certificate"), read whole; None when it names none
pub(in crate::db) fn read_named(f: &Option<String>, what: &str) -> Result<Option<Vec<u8>>, String> {
    file(f).map(|p| std::fs::read(&p).map_err(|e| format!("Couldn't read the {what} {}: {e}", p.display()))).transpose()
}

/// The CA file's PEM didn't parse
pub(in crate::db) fn ca_not_pem(e: impl Display) -> String {
    format!("The CA file isn't a PEM certificate: {e}")
}

/// The client certificate file lacks its key, or isn't PEM; `e`: what the parser said, when it says
pub(in crate::db) fn needs_key(e: Option<&dyn Display>) -> String {
    match e {
        Some(e) => format!("The client certificate file needs the certificate and its key, in PEM: {e}"),
        None => "The client certificate file needs the certificate and its key, in PEM.".into(),
    }
}

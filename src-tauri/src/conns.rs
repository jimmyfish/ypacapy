//! connections.toml: every connection on this Mac, without passwords (those are in the keychain).
//! - engine: the engines and each one's facts (Engine::spec)
//! - model: a connection (Conn) and its settings' types
//! - file: reading and writing connections.toml, and the parsed copy find() reads
//! - protection: Strict's lock on lowering a connection
//! - commands: what the app calls (Save, Duplicate, Remove, groups, pins, levels)
//! - transfer: Export and Import of connections, a .ypacapy file with the passwords locked by a passphrase of its own

pub mod commands;
#[cfg(test)]
mod compat_tests;
mod engine;
mod file;
mod model;
mod protection;
#[cfg(test)]
mod ssh_tests;
pub mod transfer;
#[cfg(test)]
mod transfer_tests;

pub use engine::{Engine, Sqlx};
pub use file::{find, load, migrate_legacy, ConnLock};
pub use model::*;
pub use protection::strict_to_low;

tokio::task_local! {
    static SESSION_TOKEN: Option<String>;
}

/// Runs `work` with an ephemeral DynamoDB session token (Test, before Save), kept off `Conn` so it can never be
/// serialised into connections.toml.
pub(crate) async fn session_token_scope<T>(token: Option<String>, work: impl std::future::Future<Output = T>) -> T {
    SESSION_TOKEN.scope(token, work).await
}

/// A SQLite connection named "x", Strict or Low, asking about `protect` (None: every kind); for the tests
#[cfg(test)]
fn sample(strict: bool, protect: Option<&[&str]>) -> Conn {
    let level = if strict { "strict" } else { "low" };
    let toml = format!("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\nlevel = \"{level}\"\n");
    let mut c: Conn = toml::from_str(&toml).unwrap();
    c.protect = protect.map(|l| l.iter().map(|s| s.to_string()).collect());
    c
}

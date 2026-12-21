//! SSH tunnels (the connection dialog's SSH tab): a connection that tunnels reaches its database through one SSH
//! server, as that server sees it. Drivers ask tunnel_for for the local end and connect there; nothing else about
//! them changes. Host keys are checked against ~/.ssh/known_hosts, the list terminal ssh keeps, and written there.
//! - session: dialing, the host-key check, signing in (key file, password, SSH agent)
//! - tunnel: a session and its local listeners (TCP on 127.0.0.1, Unix sockets in a private folder)
//! - registry: the tunnel per connection, and a Test's own
//! - socks5: a tunnel's SOCKS5 door (MongoDB, so its TLS checks the real host name)
//! - known_hosts, config: ~/.ssh's files, as text
//! - commands: what the SSH tab calls

pub mod commands;
pub(crate) mod config;
pub(crate) mod known_hosts;
mod registry;
mod session;
mod shared;
pub(crate) mod socks5;
mod tunnel;

pub use registry::{close, refusal_or, test_scope, tunnel_for};
pub use tunnel::Tunnel;

#[cfg(test)]
mod tests;

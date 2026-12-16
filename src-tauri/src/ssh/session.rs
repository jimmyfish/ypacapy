//! The SSH session under a tunnel: dialing the server, checking its host key against ~/.ssh/known_hosts, and signing
//! in with a key file, a password or the SSH agent. Every error is a sentence for the person, naming what to change.

use std::sync::{Arc, Mutex};
use std::time::Duration;

use base64::engine::general_purpose::STANDARD;
use base64::Engine as _;
use russh::client::{self, Handle, Handler};
use russh::keys::{PrivateKey, PrivateKeyWithHashAlg, PublicKey, PublicKeyOrCertificate};

use super::known_hosts::{self, Lookup};
use crate::conns::{SshAuth, SshTunnel};

/// What the session saw of the server's host key, carried out of check_server_key: russh only hears yes or no from
/// it, and the person needs to hear which of unknown, changed or unreadable it was
pub(super) struct Seen {
    /// the wire type, "ssh-ed25519"
    pub key_type: String,
    /// the key blob, base64 as known_hosts writes it
    pub key_b64: String,
    /// known_hosts' answer, or why it couldn't be read
    pub verdict: Result<Lookup, String>,
}

type Slot = Arc<Mutex<Option<Seen>>>;

/// russh's client side. `capture` only looks at the host key and stops (ssh_host_key); otherwise a key known_hosts
/// holds goes on and anything else stops before a byte of sign-in is sent.
pub(super) struct Client {
    host: String,
    port: u16,
    seen: Slot,
    capture: bool,
}

impl Handler for Client {
    type Error = russh::Error;

    async fn check_server_key(&mut self, key: &PublicKeyOrCertificate) -> Result<bool, Self::Error> {
        // a host certificate is checked as its key: ypacapy doesn't read @cert-authority lines
        let key: PublicKey = match key {
            PublicKeyOrCertificate::PublicKey { key, .. } => key.clone(),
            PublicKeyOrCertificate::Certificate(c) => c.public_key().clone().into(),
        };
        let key_type = key.algorithm().as_str().to_string();
        let key_b64 = STANDARD.encode(key.to_bytes().unwrap_or_default());
        let verdict = known_hosts::read().map(|t| known_hosts::lookup(&t, &self.host, self.port, &key_type, &key_b64));
        let known = matches!(verdict, Ok(Lookup::Known));
        if self.capture || !known {
            *self.seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner) = Some(Seen { key_type, key_b64, verdict });
        }
        Ok(known && !self.capture)
    }
}

/// The session's settings: a keepalive every 30 s (3 missed and it's gone), so a dead tunnel is noticed and opened
/// again instead of hanging the next query
fn config() -> Arc<client::Config> {
    Arc::new(client::Config { keepalive_interval: Some(Duration::from_secs(30)), keepalive_max: 3, nodelay: true, ..Default::default() })
}

/// Why dialing host:port didn't get as far as a session
fn unreachable<T>(host: &str, port: u16, wait: Duration, r: Result<Result<T, russh::Error>, tokio::time::error::Elapsed>) -> String {
    match r {
        Err(_) => format!("Couldn't reach {host}:{port}: no answer in {} s. The database wasn't tried.", wait.as_secs()),
        Ok(Err(russh::Error::IO(e))) => format!("Couldn't reach {host}:{port}: {e}."),
        Ok(Err(e)) => format!("Couldn't start SSH with {host}:{port}: {e}."),
        Ok(Ok(_)) => String::new(),
    }
}

/// ssh_host_key: dials host:port and stops right after the server shows its host key, before any sign-in
pub(super) async fn host_key(host: &str, port: u16, wait: Duration) -> Result<Seen, String> {
    let seen = Slot::default();
    let client = Client { host: host.to_string(), port, seen: seen.clone(), capture: true };
    let r = tokio::time::timeout(wait, client::connect(config(), (host, port), client)).await;
    if let Some(s) = seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take() {
        return Ok(s);
    }
    Err(unreachable(host, port, wait, r))
}

/// A signed-in session to the SSH tab's server, for a tunnel. `secret` is the key passphrase or the password. The key
/// file is read before dialing, so a missing file or a wrong passphrase never reaches the server; the host key must be
/// in known_hosts as it is; `wait` bounds the dial and the sign-in each.
pub(super) async fn open(s: &SshTunnel, secret: Option<String>, wait: Duration) -> Result<Handle<Client>, String> {
    let host = s.host.trim();
    let port = s.port.unwrap_or(22);
    let user = s.user.trim();
    if host.is_empty() {
        return Err("Type the SSH server's host on the SSH tab.".into());
    }
    if user.is_empty() {
        return Err("Type the SSH user on the SSH tab.".into());
    }
    let secret = secret.filter(|s| !s.is_empty());
    let key = match s.auth {
        SshAuth::Key => {
            let (file, pass) = (s.key_file.clone(), secret.clone());
            let loaded = tokio::task::spawn_blocking(move || load_key(file.as_deref(), pass.as_deref()));
            Some(loaded.await.map_err(|e| e.to_string())??)
        }
        _ => None,
    };

    let seen = Slot::default();
    let client = Client { host: host.to_string(), port, seen: seen.clone(), capture: false };
    let r = tokio::time::timeout(wait, client::connect(config(), (host, port), client)).await;
    let mut handle = match r {
        Ok(Ok(h)) => h,
        r => {
            let seen = seen.lock().unwrap_or_else(std::sync::PoisonError::into_inner).take();
            return Err(match seen.map(|s| s.verdict) {
                Some(Ok(Lookup::Changed { .. })) => {
                    format!("{host}'s host key changed, so ypacapy stopped. Nothing was sent. Test the connection to see the new key.")
                }
                Some(Ok(_)) => format!("{host} isn't in ~/.ssh/known_hosts yet. Test the connection to check its fingerprint and trust it."),
                Some(Err(e)) => e,
                None => unreachable(host, port, wait, r),
            });
        }
    };
    let signed = tokio::time::timeout(wait, sign_in(&mut handle, s, host, user, key, secret)).await;
    match signed {
        Ok(Ok(())) => Ok(handle),
        Ok(Err(e)) => Err(e),
        Err(_) => Err(format!("{host} didn't finish signing in within {} s. The database wasn't tried.", wait.as_secs())),
    }
}

/// The key file at `key_file` (~ expanded), unlocked with `pass` when it's locked
fn load_key(key_file: Option<&str>, pass: Option<&str>) -> Result<PrivateKey, String> {
    let shown = key_file.map(str::trim).filter(|f| !f.is_empty()).ok_or("Choose the key file on the SSH tab.")?;
    let text = match std::fs::read_to_string(crate::paths::expand_tilde(shown)) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Err(format!("There's no key file at {shown}.")),
        Err(e) => return Err(format!("Couldn't read the key file {shown}: {e}.")),
    };
    match russh::keys::decode_secret_key(&text, None) {
        Ok(k) => Ok(k),
        // an OpenSSH key says it's locked; a PKCS#8 one only shows it in its header
        Err(e) if matches!(e, russh::keys::Error::KeyIsEncrypted) || text.contains("-----BEGIN ENCRYPTED PRIVATE KEY-----") => match pass {
            None => Err(format!("{shown} is locked with a passphrase. Type it in Key passphrase, or pick SSH agent if the key is loaded there.")),
            Some(p) => russh::keys::decode_secret_key(&text, Some(p)).map_err(|_| format!("That passphrase doesn't unlock {shown}.")),
        },
        Err(e) => Err(format!("Couldn't read the key file {shown}: {e}.")),
    }
}

/// The session closed while signing in (the server hung up, or the network went)
fn dropped(host: &str, e: impl std::fmt::Display) -> String {
    format!("{host} closed the SSH connection while signing in: {e}.")
}

/// Signs in as `user` the SSH tab's way
async fn sign_in(handle: &mut Handle<Client>, s: &SshTunnel, host: &str, user: &str, key: Option<PrivateKey>, secret: Option<String>) -> Result<(), String> {
    match (s.auth, key) {
        (SshAuth::Key, Some(key)) => {
            // RSA keys sign with the SHA-2 hash the server says it takes (plain ssh-rsa is SHA-1, refused by OpenSSH 8.8+)
            let hash = handle.best_supported_rsa_hash().await.ok().flatten().flatten();
            let r = handle.authenticate_publickey(user, PrivateKeyWithHashAlg::new(Arc::new(key), hash)).await.map_err(|e| dropped(host, e))?;
            let file = s.key_file.as_deref().unwrap_or("").trim();
            r.success().then_some(()).ok_or_else(|| {
                format!("{host} turned down the key {file} for {user}. Check that its public key is in ~/.ssh/authorized_keys for {user} there.")
            })
        }
        (SshAuth::Password, _) => {
            let r = handle.authenticate_password(user, secret.unwrap_or_default()).await.map_err(|e| dropped(host, e))?;
            r.success().then_some(()).ok_or_else(|| format!("{host} turned down the password for {user}."))
        }
        (SshAuth::Agent, _) => agent(handle, host, user).await,
        (SshAuth::Key, None) => Err("Choose the key file on the SSH tab.".into()),
    }
}

const NO_AGENT: &str = "There's no SSH agent to ask (SSH_AUTH_SOCK isn't set). Start one, or pick Key file.";

/// Signs in with each key the SSH agent at SSH_AUTH_SOCK holds, in its order, until the server takes one. The agent
/// signs; no private key ever comes to ypacapy.
#[cfg(unix)]
async fn agent(handle: &mut Handle<Client>, host: &str, user: &str) -> Result<(), String> {
    use russh::keys::agent::{client::AgentClient, AgentIdentity};
    let sock = std::env::var_os("SSH_AUTH_SOCK").filter(|s| !s.is_empty()).ok_or(NO_AGENT)?;
    let talk = |e: &dyn std::fmt::Display| format!("Couldn't talk to the SSH agent at {}: {e}.", std::path::Path::new(&sock).display());
    let mut agent = AgentClient::connect_uds(&sock).await.map_err(|e| talk(&e))?;
    let ids = agent.request_identities().await.map_err(|e| talk(&e))?;
    let hash = handle.best_supported_rsa_hash().await.ok().flatten().flatten();
    for id in ids {
        // a certificate in the agent isn't offered: OpenSSH certificates aren't part of the SSH tab
        let AgentIdentity::PublicKey { key, .. } = id else {
            continue;
        };
        let r = handle.authenticate_publickey_with(user, key, hash, &mut agent).await.map_err(|e| talk(&e))?;
        if r.success() {
            return Ok(());
        }
    }
    Err(format!("{host} turned down every key the SSH agent holds for {user}."))
}

/// Elsewhere the agent is a named pipe or Pageant, which the SSH tab doesn't speak to
#[cfg(not(unix))]
async fn agent(_: &mut Handle<Client>, _: &str, _: &str) -> Result<(), String> {
    Err(NO_AGENT.into())
}

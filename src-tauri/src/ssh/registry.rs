//! Which tunnel a connection uses: one per connection id, opened on first use and kept until the connection closes
//! (ssh::close); during a Test, the test's own tunnel (test_scope).

use std::collections::HashMap;
use std::future::Future;
use std::sync::{Arc, LazyLock, Mutex};

use tokio_util::sync::CancellationToken;

use super::session;
use super::tunnel::Tunnel;
use crate::conns::{Conn, SshAuth};
use crate::keychain;

/// One slot per connection id. The slot's own lock is held while its tunnel opens, so two drivers asking at once
/// share one session; another connection's slow SSH server never waits on it. `cancel` lets `close` abort an
/// in-flight handshake immediately instead of skipping it while the lock is held.
#[derive(Default)]
struct Slot {
    cancel: CancellationToken,
    tunnel: tokio::sync::Mutex<Option<Arc<Tunnel>>>,
}

static TUNNELS: LazyLock<Mutex<HashMap<String, Arc<Slot>>>> = LazyLock::new(Default::default);

tokio::task_local! {
    /// The tunnel a Test opened, answered by tunnel_for inside it
    static TESTING: Arc<Tunnel>;
}

/// The database end of the tunnel: the connection's host (localhost when empty) and port (its engine's own when empty)
fn db_target(conn: &Conn) -> (String, u16) {
    let host = conn.host.as_deref().map(str::trim).filter(|h| !h.is_empty()).unwrap_or("localhost");
    (host.to_string(), conn.port.unwrap_or(conn.engine.default_port()))
}

/// The SSH secret in the keychain (the key passphrase or the password); none for an agent or an unsaved connection
async fn stored_secret(conn: &Conn) -> Result<Option<String>, String> {
    let agent = conn.ssh.as_ref().is_some_and(|s| s.auth == SshAuth::Agent);
    if agent || conn.id.is_empty() {
        return Ok(None);
    }
    keychain::get_string(&keychain::ssh_account(&conn.id)).await
}

/// Signs in and puts the listener up. Only called for a connection that tunnels.
async fn open(conn: &Conn, secret: Option<String>) -> Result<Tunnel, String> {
    let ssh = conn.ssh.as_ref().ok_or("This connection has no SSH tunnel set up.")?;
    let handle = session::open(ssh, secret, conn.connect_wait()).await?;
    let (host, port) = db_target(conn);
    Tunnel::new(handle, ssh, host, port).await
}

/// The tunnel for this connection, or None when it doesn't tunnel (Conn::tunnels false). Opens it on first use and
/// keeps it per connection id; one whose session closed, or that was opened for other SSH settings or another
/// database host, is opened again. Inside a Test it's the test's tunnel. Errors are full sentences for the person.
/// Call it from async code, before any spawn_blocking: the Test's tunnel is a task-local.
pub async fn tunnel_for(conn: &Conn) -> Result<Option<Arc<Tunnel>>, String> {
    let Some(ssh) = conn.ssh.clone().filter(|_| conn.tunnels()) else {
        return Ok(None);
    };
    if let Ok(t) = TESTING.try_with(Arc::clone) {
        return Ok(Some(t));
    }
    let slot = TUNNELS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).entry(conn.id.clone()).or_default().clone();
    let mut held = tokio::select! {
        biased;
        _ = slot.cancel.cancelled() => return Err("The connection was closed while opening the SSH tunnel.".into()),
        g = slot.tunnel.lock() => g,
    };
    if slot.cancel.is_cancelled() {
        return Err("The connection was closed while opening the SSH tunnel.".into());
    }
    let (host, port) = db_target(conn);
    let wanted = (ssh, host, port);
    if let Some(t) = held.as_ref().filter(|t| !t.closed() && t.made_for == wanted) {
        return Ok(Some(t.clone()));
    }
    // the old one (if any) goes first, so its session isn't held open beside the new one
    *held = None;
    let opened = tokio::select! {
        biased;
        _ = slot.cancel.cancelled() => return Err("The connection was closed while opening the SSH tunnel.".into()),
        res = async { open(conn, stored_secret(conn).await?).await } => res?,
    };
    if slot.cancel.is_cancelled() {
        return Err("The connection was closed while opening the SSH tunnel.".into());
    }
    let t = Arc::new(opened);
    *held = Some(t.clone());
    Ok(Some(t))
}

/// Test: opens a tunnel with the typed secret (None or empty = the keychain's, for a saved connection) and runs `work`
/// with tunnel_for answering it; the tunnel closes when work ends. A database the SSH server couldn't reach is said
/// as such, not as the driver's dropped connection. When the connection doesn't tunnel, just runs work.
pub async fn test_scope<T>(conn: &Conn, ssh_secret: Option<String>, work: impl Future<Output = Result<T, String>>) -> Result<T, String> {
    if !conn.tunnels() {
        return work.await;
    }
    let secret = match ssh_secret.filter(|s| !s.is_empty()) {
        Some(s) => Some(s),
        None => stored_secret(conn).await?,
    };
    let tunnel = Arc::new(open(conn, secret).await?);
    let out = TESTING.scope(tunnel.clone(), work).await;
    out.map_err(|e| tunnel.take_refusal().unwrap_or(e))
}

/// Drops the connection's tunnel (its tab closed, Reconnect, a lost connection): cancels any in-flight handshake and
/// ends its listeners and session once no driver holds it. Called from DbState::close_all.
pub fn close(conn_id: &str) {
    let slot = TUNNELS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(conn_id);
    if let Some(slot) = slot {
        slot.cancel.cancel();
        if let Ok(mut held) = slot.tunnel.try_lock() {
            *held = None;
        }
    }
}

/// Connect's error with the tunnel's own reason in its place when the SSH server couldn't reach the database (a
/// channel it refused): "it couldn't reach db:5432 … as {ssh host} sees it" says what to fix, a dropped connection
/// doesn't
pub fn refusal_or(conn_id: &str, err: String) -> String {
    let slot = TUNNELS.lock().unwrap_or_else(std::sync::PoisonError::into_inner).get(conn_id).cloned();
    let refusal = slot.and_then(|s| s.tunnel.try_lock().ok().and_then(|t| t.as_ref().and_then(|t| t.take_refusal())));
    refusal.unwrap_or(err)
}

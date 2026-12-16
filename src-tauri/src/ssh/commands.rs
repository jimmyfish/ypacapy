//! What the SSH tab calls: ~/.ssh/config's Host entries for its picker, the Host key line (known_hosts only), and the
//! host-key check that runs before Test or Save & Connect with the tunnel on (check, trust, remove the old key).

use std::collections::HashMap;
use std::sync::{LazyLock, Mutex};
use std::time::Duration;

use serde::Serialize;

pub use super::config::SshConfigHost;
use super::known_hosts::{self, Lookup};
use super::session;

/// ~/.ssh/config's Host entries (no wildcard patterns), for the Host entry picker. Missing file = empty list.
#[tauri::command]
pub async fn ssh_config_hosts() -> Result<Vec<SshConfigHost>, String> {
    super::config::read()
}

/// What known_hosts says about a server's key
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub enum HostKeyStatus {
    Known,
    Unknown,
    Changed,
}

/// ssh_host_key's answer: the server's key as the trust ask shows it, and for a changed one the old key's line
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct HostKeyCheck {
    pub status: HostKeyStatus,
    pub host: String,
    pub port: u16,
    /// "ED25519", "RSA", "ECDSA", as OpenSSH names them beside a fingerprint
    pub key_type: String,
    /// "SHA256:7Kq2…", OpenSSH style
    pub fingerprint: String,
    /// changed: the line number(s) in known_hosts holding the old key for this host, 1-based (first one)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub line: Option<u32>,
    /// changed: the old key's fingerprint, when the old line's key parses
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub old_fingerprint: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub old_key_type: Option<String>,
}

/// ssh_known_host's answer: the key known_hosts holds for a server, as the SSH tab's Host key line shows it
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct KnownHostKey {
    /// "ED25519", "RSA", "ECDSA", as OpenSSH names them beside a fingerprint
    pub key_type: String,
    /// "SHA256:7Kq2…", OpenSSH style
    pub fingerprint: String,
    /// its line in known_hosts, 1-based
    pub line: u32,
}

/// The SSH tab's Host key line: the first key ~/.ssh/known_hosts holds for host:port (any type, hashed names
/// included), read from the file only, never from the network. None when it holds none (or no host is typed yet).
#[tauri::command]
pub async fn ssh_known_host(host: String, port: Option<u16>) -> Result<Option<KnownHostKey>, String> {
    let host = host.trim();
    if host.is_empty() {
        return Ok(None);
    }
    let Some((line, key_type, key_b64)) = known_hosts::first_key(&known_hosts::read()?, host, port.unwrap_or(22)) else {
        return Ok(None);
    };
    let fingerprint = known_hosts::fingerprint(&key_b64).map_err(|_| format!("Line {line} of ~/.ssh/known_hosts holds a key that isn't valid base64."))?;
    Ok(Some(KnownHostKey { key_type: known_hosts::type_name(&key_type), fingerprint, line }))
}

/// A key ssh_host_key saw, by (host, port, fingerprint): (wire type, base64 blob)
type Pending = HashMap<(String, u16, String), (String, String)>;

/// The keys ssh_host_key last saw: Trust writes the key the person was shown, and the app never sends key bytes
static PENDING: LazyLock<Mutex<Pending>> = LazyLock::new(Default::default);

/// How long the host-key check waits for the server: the default Connect timeout (it runs before the connection is saved)
const WAIT: Duration = Duration::from_secs(15);

/// Before Test / Save & Connect with the tunnel on: connects to the SSH server only as far as its host key (no
/// sign-in) and compares it with ~/.ssh/known_hosts. Network errors come back as Err(text), shown as the test line.
#[tauri::command]
pub async fn ssh_host_key(host: String, port: Option<u16>) -> Result<HostKeyCheck, String> {
    let host = host.trim().to_string();
    let port = port.unwrap_or(22);
    if host.is_empty() {
        return Err("Type the SSH server's host on the SSH tab.".into());
    }
    let seen = session::host_key(&host, port, WAIT).await?;
    let verdict = seen.verdict?;
    let fingerprint = known_hosts::fingerprint(&seen.key_b64)?;
    let mut check = HostKeyCheck {
        status: HostKeyStatus::Known,
        host: host.clone(),
        port,
        key_type: known_hosts::type_name(&seen.key_type),
        fingerprint: fingerprint.clone(),
        line: None,
        old_fingerprint: None,
        old_key_type: None,
    };
    match verdict {
        Lookup::Known => return Ok(check),
        Lookup::Unknown => check.status = HostKeyStatus::Unknown,
        Lookup::Changed { line, old_type, old_b64 } => {
            check.status = HostKeyStatus::Changed;
            check.line = Some(line);
            check.old_fingerprint = known_hosts::fingerprint(&old_b64).ok();
            check.old_key_type = Some(known_hosts::type_name(&old_type));
        }
    }
    PENDING.lock().unwrap_or_else(std::sync::PoisonError::into_inner).insert((host, port, fingerprint), (seen.key_type, seen.key_b64));
    Ok(check)
}

/// Trust: appends the key ssh_host_key last saw for host:port with this fingerprint (kept in memory by ssh_host_key;
/// the UI never sends key bytes). Err if no such pending key (then the UI re-runs ssh_host_key).
#[tauri::command]
pub async fn ssh_trust_host_key(host: String, port: Option<u16>, fingerprint: String) -> Result<(), String> {
    let host = host.trim().to_string();
    let port = port.unwrap_or(22);
    let key = PENDING.lock().unwrap_or_else(std::sync::PoisonError::into_inner).remove(&(host.clone(), port, fingerprint));
    let (key_type, key_b64) = key.ok_or_else(|| format!("{host}'s key wasn't checked just now. Test the connection again to see it."))?;
    known_hosts::trust(&host, port, &key_type, &key_b64)
}

/// Remove the old key: copies ~/.ssh/known_hosts to ~/.ssh/known_hosts.old, then drops every line for host:port
/// (plain "host", "[host]:port" for port != 22, hashed |1|salt|hash entries, comma lists: only that name leaves a
/// comma list; a line naming only it goes). Returns how many names were removed.
#[tauri::command]
pub async fn ssh_remove_host_key(host: String, port: Option<u16>) -> Result<u32, String> {
    known_hosts::forget(host.trim(), port.unwrap_or(22))
}

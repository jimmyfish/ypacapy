//! connections.toml on disk: reading it (with the move from the write guard to security levels), writing it under
//! ConnLock, and the parsed copy every find() reads.

use std::path::{Path, PathBuf};
use std::sync::RwLock;
use std::time::SystemTime;

use serde::{Deserialize, Serialize};
use tokio::sync::{Mutex, MutexGuard};

use super::{Conn, LegacyGuard, SecurityLevel};
use crate::keychain;
use crate::paths::{config_dir, write_atomic};

#[derive(Serialize, Deserialize, Default)]
struct ConnFile {
    #[serde(default, rename = "connection")]
    connections: Vec<Conn>,
}

/// Serialises read-modify-write of connections.toml. An async lock, so a Save holds it across its keychain changes
/// and the file write: two Saves of one connection never interleave their secrets.
#[derive(Default)]
pub struct ConnLock(Mutex<()>);

/// The lock held (hold): no other read-modify-write of connections.toml runs meanwhile, and `change` may write
pub(super) struct Holding<'a> {
    _guard: MutexGuard<'a, ()>,
}

fn path() -> Result<PathBuf, String> {
    Ok(config_dir()?.join("connections.toml"))
}

/// Waits for the lock and holds it until the Holding is dropped
pub(super) async fn hold(lock: &ConnLock) -> Holding<'_> {
    Holding { _guard: lock.0.lock().await }
}

/// What a file looked like when it was read: its modified time and length, None when there was no file.
type Stamp = Option<(SystemTime, u64)>;

/// connections.toml as last parsed. find() runs on every tree expand, autocomplete and run, so it reads this rather
/// than the file; a stat tells whether the file changed since (a hand edit while the app runs), and store() puts what
/// it writes here, so ypacapy's own writes never re-read.
struct Parsed {
    path: PathBuf,
    stamp: Stamp,
    all: Vec<Conn>,
}

static PARSED: RwLock<Option<Parsed>> = RwLock::new(None);

/// The file's stamp now; Err when it can't be told (the file is then read every time, and its error said)
fn stamp(p: &Path) -> Result<Stamp, ()> {
    match std::fs::metadata(p) {
        Ok(m) => Ok(Some((m.modified().map_err(|_| ())?, m.len()))),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(None),
        Err(_) => Err(()),
    }
}

/// `f` over every connection, as stored: the parsed copy when the file hasn't changed since, else the file read again.
fn with_all<R>(f: impl FnOnce(&[Conn]) -> R) -> Result<R, String> {
    let p = path()?;
    // stamped before reading: a change made during the read leaves a stamp that no longer matches, never a stale copy
    let now = stamp(&p);
    if let (Ok(now), Ok(parsed)) = (now, PARSED.read()) {
        if let Some(c) = parsed.as_ref().filter(|c| c.path == p && c.stamp == now) {
            return Ok(f(&c.all));
        }
    }
    let (all, _) = read(&p)?;
    let out = f(&all);
    remember(p, now, all);
    Ok(out)
}

/// Keeps `all` as the parsed copy of `p` at `stamp` (nothing kept when the stamp couldn't be told)
fn remember(p: PathBuf, stamp: Result<Stamp, ()>, all: Vec<Conn>) {
    if let Ok(mut parsed) = PARSED.write() {
        *parsed = stamp.ok().map(|stamp| Parsed { path: p, stamp, all });
    }
}

/// Every connection, as stored. Only reads: a file from before security levels is turned into levels here as it is
/// read, and written back once by migrate_legacy.
pub fn load() -> Result<Vec<Conn>, String> {
    with_all(<[Conn]>::to_vec)
}

pub fn find(id: &str) -> Result<Conn, String> {
    with_all(|all| all.iter().find(|c| c.id == id).cloned())?.ok_or_else(|| "This connection no longer exists.".to_string())
}

/// Writes a file from before security levels back with levels, once at startup and under the lock, so no later read
/// writes. Nothing else can hold the lock yet (no command has run), so it is taken without waiting.
pub fn migrate_legacy(lock: &ConnLock) -> Result<(), String> {
    let _g = lock.0.try_lock().map_err(|_| "connections.toml is busy".to_string())?;
    let (all, legacy) = read(&path()?)?;
    if legacy {
        store(all)?;
    }
    Ok(())
}

/// The file's connections, with levels; true when it was from before security levels.
fn read(p: &Path) -> Result<(Vec<Conn>, bool), String> {
    let text = match std::fs::read_to_string(p) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok((vec![], false)),
        Err(e) => return Err(format!("Could not read {}: {e}", p.display())),
    };
    let f: ConnFile = toml::from_str(&text).map_err(|e| format!("{} is not valid TOML: {e}", p.display()))?;
    let mut all = f.connections;
    // files from before security levels: the write guard and Protect with passphrase become one level
    let legacy = all.iter().any(|c| c.guard.is_some() || c.pass_protect);
    if legacy {
        let has_pass = keychain::has_passphrase_blocking().unwrap_or(false);
        // the oldest files kept What to protect app-wide, in settings.toml
        let app_list = crate::settings::read_file()
            .ok()
            .and_then(|v| v.get("protect").and_then(|p| p.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<_>>()));
        for c in all.iter_mut().filter(|c| c.guard.is_some() || c.pass_protect) {
            to_level(c, has_pass, &app_list);
        }
    }
    Ok((all, legacy))
}

/// One connection from before security levels: Ask for passphrase or Protect with passphrase becomes
/// Strict (Low without a passphrase, as it already acted), Ask to confirm becomes Low with every
/// statement (it asked before every write), Run it becomes None.
fn to_level(c: &mut Conn, has_pass: bool, app_list: &Option<Vec<String>>) {
    let verify = c.guard == Some(LegacyGuard::Verify);
    if verify && c.protect.is_none() {
        c.protect = app_list.clone();
    }
    c.level = if (c.pass_protect || verify) && has_pass {
        SecurityLevel::Strict
    } else if c.pass_protect || verify {
        SecurityLevel::Low
    } else if c.guard == Some(LegacyGuard::Confirm) {
        c.protect = None;
        SecurityLevel::Low
    } else {
        SecurityLevel::None
    };
    c.guard = None;
    c.pass_protect = false;
}

/// Writes the file, the only writer of it, and keeps what it wrote as the parsed copy.
fn store(conns: Vec<Conn>) -> Result<(), String> {
    let p = path()?;
    let text = toml::to_string_pretty(&ConnFile { connections: conns }).map_err(|e| e.to_string())?;
    if let Err(e) = write_atomic(&p, &format!("# ypacapy connections. Passwords are in the system keychain, never here.\n\n{text}")) {
        // what is on disk now is unknown: the next find() reads it
        remember(p, Err(()), vec![]);
        return Err(e);
    }
    match conns_back(&text) {
        Some(all) => remember(p.clone(), stamp(&p), all),
        None => remember(p, Err(()), vec![]),
    }
    Ok(())
}

/// The connections just written, as a read of the file gives them: serialising skips the never-written fields
/// (session_token, the legacy guard), so the parsed copy is the round trip, not the Vec that went in.
fn conns_back(text: &str) -> Option<Vec<Conn>> {
    toml::from_str::<ConnFile>(text).ok().map(|f| f.connections)
}

/// Every connection changed by `f` and written back, by a caller already holding the lock (a Save, across its
/// keychain changes too). Nothing is written when `f` fails.
pub(super) fn change(_held: &Holding<'_>, f: impl FnOnce(&mut Vec<Conn>) -> Result<(), String>) -> Result<(), String> {
    let mut all = load()?;
    f(&mut all)?;
    store(all)
}

/// Every connection changed by `f` and written back, under the lock.
pub(super) async fn update(lock: &ConnLock, f: impl FnOnce(&mut Vec<Conn>) -> Result<(), String>) -> Result<(), String> {
    let held = hold(lock).await;
    change(&held, f)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn old_guards_become_levels_never_weaker() {
        let old = |extra: &str| -> Conn { toml::from_str(&format!("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n{extra}")).unwrap() };
        let level = |extra: &str, has_pass: bool| {
            let mut c = old(extra);
            to_level(&mut c, has_pass, &None);
            (c.level, c.protect, c.guard, c.pass_protect)
        };
        assert_eq!(level("guard = \"run\"\n", true).0, SecurityLevel::None);
        assert_eq!(level("guard = \"confirm\"\nprotect = [\"DROP\"]\n", true), (SecurityLevel::Low, None, None, false));
        assert_eq!(level("guard = \"run\"\npassProtect = true\nprotect = [\"DROP\"]\n", true).0, SecurityLevel::Strict);
        assert_eq!(level("guard = \"run\"\npassProtect = true\n", false).0, SecurityLevel::Low);
        assert_eq!(level("guard = \"verify\"\n", true).0, SecurityLevel::Strict);
        // written back without the old keys
        let mut c = old("guard = \"confirm\"\npassProtect = true\n");
        to_level(&mut c, true, &None);
        let text = toml::to_string(&c).unwrap();
        assert!(text.contains("level = \"strict\"") && !text.contains("guard") && !text.contains("passProtect"));
    }

    #[test]
    fn the_parsed_copy_is_what_a_read_gives() {
        let mut c: Conn = toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"dynamodb\"\n").unwrap();
        c.session_token = Some("secret".into());
        let text = toml::to_string_pretty(&ConnFile { connections: vec![c] }).unwrap();
        let back = conns_back(&text).unwrap();
        assert_eq!(back.len(), 1);
        assert_eq!(back[0].session_token, None);
    }
}

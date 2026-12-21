//! The connection commands the app calls: Home's list, the connection dialog's Save, Duplicate, Remove, groups,
//! pins and the tabs bar's security level.

use futures_util::future::{join_all, try_join_all};
use tauri::State;

use super::file::{change, find, hold, load, update, ConnLock};
use super::model::{new_id, now_ms};
use super::protection::refuse_lowering;
use super::{Conn, Engine, SecurityLevel};
use crate::keychain;

#[tauri::command]
pub fn list_connections() -> Result<Vec<Conn>, String> {
    load()
}

/// What a keychain item held before Save changed it: the secret, or None for no item
type Held = (String, Option<Vec<u8>>);

/// Puts each (account, secret) in the keychain, an empty secret removing the item, and gives back what each held
/// before, for `put_back`. A connection never saved (`fresh`) had no items, so nothing is read. A write that fails
/// puts back the ones already made and is the Err.
async fn swap_secrets(changes: Vec<(String, String)>, fresh: bool) -> Result<Vec<Held>, String> {
    let mut held = Vec::new();
    for (account, secret) in changes {
        let old = if fresh { Ok(None) } else { keychain::get(&account).await };
        let old = match old {
            Ok(o) => o,
            Err(e) => {
                put_back(held).await;
                return Err(e);
            }
        };
        let written = if secret.is_empty() { keychain::delete(&account).await } else { keychain::set(&account, secret.as_bytes()).await };
        held.push((account, old));
        if let Err(e) = written {
            put_back(held).await;
            return Err(e);
        }
    }
    Ok(held)
}

/// The keychain as swap_secrets found it: each old secret back, and no item where there was none. Best effort: it
/// runs on the way out of a failed Save, whose own error is the one said.
async fn put_back(held: Vec<Held>) {
    for (account, old) in held.into_iter().rev() {
        let _ = match old {
            Some(s) => keychain::set(&account, &s).await,
            None => keychain::delete(&account).await,
        };
    }
}

/// Adds or updates a connection. `password`: Some(non-empty) is stored in the keychain; Some("") on a
/// new connection means none; None keeps what the keychain has. A DynamoDB connection's `session_token`
/// goes the same way into its own keychain item, never into connections.toml, and so does
/// `ssh_secret`, the SSH tab's key passphrase or SSH password (None keeps it, Some("") removes it).
/// The keychain and the file change together, under the lock: when the file can't be written, the keychain gets back
/// what it had, and no other Save of the connection runs in between.
#[tauri::command]
pub async fn save_connection(
    mut conn: Conn,
    password: Option<String>,
    ssh_secret: Option<String>,
    session_token: Option<String>,
    lock: State<'_, ConnLock>,
    guard: State<'_, crate::guard::GuardState>,
) -> Result<Conn, String> {
    conn.name = conn.name.trim().to_string();
    conn.group = clean_group(conn.group.take());
    if conn.name.is_empty() {
        return Err("Give the connection a name so you can find it again".into());
    }
    if conn.engine.file_based() && conn.file.as_deref().is_none_or(|f| f.trim().is_empty()) {
        return Err("Choose the database file".into());
    }
    let is_new = conn.id.is_empty();
    if is_new {
        conn.id = new_id();
        conn.created_at = Some(now_ms());
    }
    let has_pass = keychain::has_passphrase().await?;
    if conn.level == SecurityLevel::Strict && !has_pass {
        return Err("Strict needs a passphrase. Set one in Settings › Security.".into());
    }
    // weakening a Strict connection needs that connection opened with the passphrase first (unlock_protect)
    let locked = !is_new && has_pass && !guard.protect_unlocked_for(&conn.id);
    // held across the keychain and the file, so what's checked is what's stored, and two Saves never interleave
    let held_lock = hold(&lock).await;
    // asked before the keychain changes, so a refused change leaves it alone
    if locked {
        if let Some(old) = load()?.into_iter().find(|c| c.id == conn.id) {
            refuse_lowering(&old, &conn)?;
        }
    }
    // only DynamoDB keeps a session token
    let session = session_token.filter(|_| conn.engine == Engine::Dynamodb);
    let [account, session_account, ssh_account] = keychain::secret_accounts(&conn.id);
    let changes = [(account, password), (session_account, session), (ssh_account, ssh_secret)].into_iter().filter_map(|(a, s)| Some((a, s?))).collect();
    let held = swap_secrets(changes, is_new).await?;
    let saved = conn.clone();
    let stored = change(&held_lock, move |all| {
        match all.iter_mut().find(|c| c.id == conn.id) {
            // the dialog doesn't edit the pin; Home does (set_pinned)
            Some(c) => *c = Conn { last_opened: c.last_opened, created_at: c.created_at, pinned: c.pinned, ..conn },
            None => all.push(conn),
        }
        Ok(())
    });
    if let Err(e) = stored {
        // the file kept what it had, so the keychain does too: a new connection's secrets must not linger, and an
        // existing one keeps the password it connects with
        put_back(held).await;
        return Err(e);
    }
    Ok(saved)
}

/// Removes a connection: from connections.toml first, then its keychain items. A file that can't be written leaves
/// it listed with its password; a keychain item left behind (a failed delete) is harmless, as nothing lists it.
#[tauri::command]
pub async fn delete_connection(id: String, lock: State<'_, ConnLock>, store: State<'_, crate::store::LocalStore>) -> Result<(), String> {
    let held = hold(&lock).await;
    change(&held, |all| {
        all.retain(|c| c.id != id);
        Ok(())
    })?;
    drop(held);
    let accounts = keychain::secret_accounts(&id);
    join_all(accounts.iter().map(|account| keychain::delete(account))).await;
    // its query history goes with it; saved queries stay
    store.forget_history(&id).await
}

/// Copies a connection under a new id, named "<name> copy" (or "copy 2", "copy 3"…), in the same
/// group, never opened yet. Its keychain items (the password, a DynamoDB session token, the SSH secret) are copied too, so the
/// copy connects as it is.
#[tauri::command]
pub async fn duplicate_connection(id: String, lock: State<'_, ConnLock>) -> Result<Conn, String> {
    // held across the keychain copy and the file, as Save holds it
    let held = hold(&lock).await;
    let src = find(&id)?;
    let new_id = new_id();
    let from = keychain::secret_accounts(&id);
    let to = keychain::secret_accounts(&new_id);
    let copied = try_join_all(from.iter().zip(&to).map(|(from, to)| async move {
        if let Some(secret) = keychain::get(from).await? {
            keychain::set(to, &secret).await?;
        }
        Ok::<(), String>(())
    }))
    .await
    .map(|_| ());
    let mut copy = Conn { id: new_id, created_at: Some(now_ms()), last_opened: None, pinned: false, ..src };
    let saved = copied.and_then(|()| {
        change(&held, |all| {
            copy.name = copy_name(&copy.name, all);
            all.push(copy.clone());
            Ok(())
        })
    });
    if let Err(e) = saved {
        // the copy was never listed, so none of its secrets may linger
        join_all(to.iter().map(|account| keychain::delete(account))).await;
        return Err(e);
    }
    Ok(copy)
}

/// "<name> copy", or "<name> copy N" with the first N no connection uses.
pub(super) fn copy_name(name: &str, all: &[Conn]) -> String {
    let taken = |n: &str| all.iter().any(|c| c.name == n);
    let first = format!("{name} copy");
    if !taken(&first) {
        return first;
    }
    (2..).map(|n| format!("{name} copy {n}")).find(|n| !taken(n)).unwrap_or(first)
}

/// A group name as stored: trimmed, and None when that leaves nothing.
pub(super) fn clean_group(g: Option<String>) -> Option<String> {
    g.map(|g| g.trim().to_string()).filter(|g| !g.is_empty())
}

/// Moves connections into a group, or out of every group with None. Renaming or ungrouping a group
/// is this with all of its connections.
#[tauri::command]
pub async fn set_group(ids: Vec<String>, group: Option<String>, lock: State<'_, ConnLock>) -> Result<(), String> {
    let group = clean_group(group);
    update(&lock, |all| {
        for c in all.iter_mut().filter(|c| ids.contains(&c.id)) {
            c.group = group.clone();
        }
        Ok(())
    })
    .await
}

/// Pins a connection to the top of Home, or unpins it. Its group stays as it is.
#[tauri::command]
pub async fn set_pinned(id: String, pinned: bool, lock: State<'_, ConnLock>) -> Result<(), String> {
    update(&lock, |all| {
        if let Some(c) = all.iter_mut().find(|c| c.id == id) {
            c.pinned = pinned;
        }
        Ok(())
    })
    .await
}

#[tauri::command]
pub async fn touch_connection(id: String, lock: State<'_, ConnLock>) -> Result<(), String> {
    update(&lock, |all| {
        if let Some(c) = all.iter_mut().find(|c| c.id == id) {
            c.last_opened = Some(now_ms());
        }
        Ok(())
    })
    .await
}

/// Changes a connection's security level (the tabs bar). Strict needs a passphrase set; lowering it from
/// Strict needs the passphrase, or Touch ID when the connection allows it.
#[tauri::command]
pub async fn set_level(id: String, level: SecurityLevel, approval: Option<crate::guard::Approval>, lock: State<'_, ConnLock>) -> Result<(), String> {
    let cur = find(&id)?;
    if cur.level == level {
        return Ok(());
    }
    let has_pass = keychain::has_passphrase().await?;
    if level == SecurityLevel::Strict && !has_pass {
        return Err("Strict needs a passphrase. Set one in Settings › Security.".into());
    }
    let approved = cur.level == SecurityLevel::Strict && has_pass;
    if approved {
        crate::auth::approve_lowering(&cur, approval).await?;
    }
    update(&lock, |all| {
        if let Some(c) = all.iter_mut().find(|c| c.id == id) {
            // made Strict since the read above: lowering it now needs the passphrase too
            if has_pass && !approved && c.level == SecurityLevel::Strict && level != SecurityLevel::Strict {
                return Err("Strict is locked. Enter the passphrase to lower the security level.".into());
            }
            c.level = level;
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
#[path = "save_tests.rs"]
mod save_tests;

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conns::sample as conn;

    #[test]
    fn copy_names_skip_taken_ones() {
        let named = |n: &str| Conn { name: n.into(), ..conn(false, None) };
        assert_eq!(copy_name("prod", &[named("prod")]), "prod copy");
        assert_eq!(copy_name("prod", &[named("prod"), named("prod copy")]), "prod copy 2");
        assert_eq!(copy_name("prod", &[named("prod copy"), named("prod copy 2")]), "prod copy 3");
    }

    #[test]
    fn group_is_trimmed_and_blank_is_none() {
        assert_eq!(clean_group(Some("  prod ".into())), Some("prod".into()));
        assert_eq!(clean_group(Some("   ".into())), None);
        assert_eq!(clean_group(None), None);
        // stored only when set
        let mut c = conn(false, None);
        assert!(!toml::to_string(&c).unwrap().contains("group"));
        c.group = Some("prod".into());
        assert!(toml::to_string(&c).unwrap().contains("group = \"prod\""));
    }
}

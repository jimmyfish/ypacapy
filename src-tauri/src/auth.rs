//! The passphrase and Touch ID: the commands that set, change, disable and reset the passphrase and open What to
//! protect, and the approvals that lower a Strict connection or the default level. The write guard (guard.rs) asks
//! for them; this checks them.

use serde::Serialize;
use tauri::State;

use crate::conns::Conn;
use crate::guard::{Approval, GuardState};
use crate::keychain;

/// What a passphrase or Touch ID approval came to
pub enum Verdict {
    /// the passphrase matched, or Touch ID passed
    Approved,
    /// a wrong passphrase, or Touch ID didn't pass: why
    Refused(String),
    /// nothing to check: no approval, Confirm, or Touch ID where it isn't allowed
    Missing,
}

impl Verdict {
    /// For the commands: anything but Approved is an error, `missing` the one when nothing was given
    fn or(self, missing: &str) -> Result<(), String> {
        match self {
            Verdict::Approved => Ok(()),
            Verdict::Refused(why) => Err(why),
            Verdict::Missing => Err(missing.into()),
        }
    }
}

/// The one check of a passphrase or Touch ID approval, for the guard (a protected run) and every command here.
/// `touch`: what Touch ID's prompt says it's for, None where Touch ID isn't allowed. Err: the keychain couldn't be read.
pub async fn verify(approval: Option<Approval>, touch: Option<&str>) -> Result<Verdict, String> {
    Ok(match (approval, touch) {
        (Some(Approval::TouchId), Some(reason)) => match authenticate(reason.into()).await {
            Ok(()) => Verdict::Approved,
            Err(e) => Verdict::Refused(e),
        },
        (Some(Approval::Passphrase { passphrase }), _) => {
            if keychain::check_passphrase(&passphrase).await? {
                Verdict::Approved
            } else {
                Verdict::Refused("That passphrase is not right.".into())
            }
        }
        _ => Verdict::Missing,
    })
}

/// Lowering a connection from Strict: the passphrase, or Touch ID when that connection allows it.
pub async fn approve_lowering(conn: &Conn, approval: Option<Approval>) -> Result<(), String> {
    verify(approval, conn.touch_id.then_some("lower the security level")).await?.or("Enter the passphrase to lower the security level.")
}

/// Lowering the default level for new connections from Strict: the passphrase.
pub async fn approve_default_lowering(approval: Option<Approval>) -> Result<(), String> {
    verify(approval, None).await?.or("Enter the passphrase to lower the default security level.")
}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PassStatus {
    set: bool,
    touch_id_available: bool,
    /// Forgot passphrase can be reset in the app (macOS only: the Mac's owner approves it). Elsewhere the
    /// passphrase item is removed in the system's own keyring tool instead.
    reset_available: bool,
}

#[tauri::command]
pub async fn passphrase_status() -> Result<PassStatus, String> {
    let set = keychain::has_passphrase().await?;
    Ok(PassStatus { set, touch_id_available: available(), reset_available: no_reset().is_none() })
}

/// Set a passphrase, or change it (then `current` must match).
#[tauri::command]
pub async fn set_passphrase(new: String, current: Option<String>) -> Result<(), String> {
    if new.is_empty() {
        return Err("The passphrase cannot be empty.".into());
    }
    if keychain::has_passphrase().await? {
        verify(current.map(|passphrase| Approval::Passphrase { passphrase }), None).await?.or("Enter the current passphrase.")?;
    }
    keychain::set_passphrase(&new).await
}

/// Disable the passphrase: Strict connections become Low.
#[tauri::command]
pub async fn disable_passphrase(current: String, guard: State<'_, GuardState>) -> Result<(), String> {
    verify(Some(Approval::Passphrase { passphrase: current }), None).await?.or("Enter the current passphrase.")?;
    keychain::clear_passphrase().await?;
    guard.reset();
    crate::conns::strict_to_low()
}

/// Why Forgot passphrase can't reset it in the app, and where to remove the passphrase item by hand instead; None
/// where it can. Off macOS there is no owner check to lean on. The one answer for passphrase_status and
/// reset_passphrase.
fn no_reset() -> Option<String> {
    if cfg!(target_os = "macos") {
        None
    } else {
        Some(keychain::passphrase_removal_hint().unwrap_or_else(|| "Resetting a forgotten passphrase is only available on macOS.".into()))
    }
}

/// Forgot the passphrase: the Mac's owner (Touch ID or the login password) sets a new one. The old one
/// cannot be shown: the keychain holds only its hash. Connections keep their protection; any unlock and
/// open What to protect end, so the new passphrase is asked for from the next protected run.
/// Off macOS there is no owner check to lean on, so there is no in-app reset: the error says where to
/// remove the passphrase item by hand (then Set passphrase works again).
#[tauri::command]
pub async fn reset_passphrase(new: String, guard: State<'_, GuardState>) -> Result<(), String> {
    if let Some(why) = no_reset() {
        return Err(why);
    }
    if new.is_empty() {
        return Err("The passphrase cannot be empty.".into());
    }
    if !keychain::has_passphrase().await? {
        return Err("No passphrase is set. Use Set passphrase.".into());
    }
    authenticate_owner("reset the passphrase".into()).await?;
    keychain::set_passphrase(&new).await?;
    guard.reset();
    Ok(())
}

/// Opens a Strict connection for lowering changes until lock_protect (the connection dialog closes).
/// Touch ID only when that connection, as saved, allows it.
#[tauri::command]
pub async fn unlock_protect(conn_id: String, passphrase: Option<String>, touch_id: bool, guard: State<'_, GuardState>) -> Result<(), String> {
    let allows_touch = crate::conns::find(&conn_id).map(|c| c.touch_id).unwrap_or(false);
    // Touch ID asked for where it isn't allowed: the passphrase decides
    let approval = if touch_id && allows_touch { Approval::TouchId } else { Approval::Passphrase { passphrase: passphrase.unwrap_or_default() } };
    verify(Some(approval), allows_touch.then_some("change a Strict connection's settings")).await?.or("Enter the passphrase.")?;
    guard.set_protect_unlocked(true);
    Ok(())
}

#[tauri::command]
pub fn lock_protect(guard: State<'_, GuardState>) {
    guard.set_protect_unlocked(false);
}

// ---------- Touch ID ----------

pub use imp::{authenticate, authenticate_owner, available};

/// Touch ID through LocalAuthentication's LAContext (biometrics only; the passphrase is the fallback).
#[cfg(target_os = "macos")]
mod imp {
    pub fn available() -> bool {
        use objc2_local_authentication::{LAContext, LAPolicy};
        let ctx = unsafe { LAContext::new() };
        unsafe { ctx.canEvaluatePolicy_error(LAPolicy::DeviceOwnerAuthenticationWithBiometrics) }.is_ok()
    }

    /// Touch ID only: approving a protected run, opening What to protect.
    pub async fn authenticate(reason: String) -> Result<(), String> {
        evaluate(reason, false).await
    }

    /// The Mac's owner: Touch ID, or the login password when Touch ID is missing, off or locked out.
    /// Resetting a forgotten passphrase. No weaker than the passphrase's own keychain item, which the
    /// login password already controls.
    pub async fn authenticate_owner(reason: String) -> Result<(), String> {
        evaluate(reason, true).await
    }

    async fn evaluate(reason: String, owner: bool) -> Result<(), String> {
        tokio::task::spawn_blocking(move || {
            use block2::RcBlock;
            use objc2::runtime::Bool;
            use objc2_foundation::{NSError, NSString};
            use objc2_local_authentication::{LAContext, LAPolicy};

            let policy = if owner { LAPolicy::DeviceOwnerAuthentication } else { LAPolicy::DeviceOwnerAuthenticationWithBiometrics };
            let what = if owner { "macOS authentication" } else { "Touch ID" };
            let ctx = unsafe { LAContext::new() };
            if let Err(e) = unsafe { ctx.canEvaluatePolicy_error(policy) } {
                return Err(format!("{what} is not available: {}", e.localizedDescription()));
            }
            let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
            let reply = RcBlock::new(move |ok: Bool, err: *mut NSError| {
                let res = if ok.as_bool() {
                    Ok(())
                } else {
                    // SAFETY: LocalAuthentication passes a valid NSError or nil
                    Err(unsafe { err.as_ref() }.map(|e| e.localizedDescription().to_string()).unwrap_or_else(|| format!("{what} did not succeed")))
                };
                let _ = tx.send(res);
            });
            unsafe { ctx.evaluatePolicy_localizedReason_reply(policy, &NSString::from_str(&reason), &reply) };
            // the context must live until the reply arrives
            let res = rx.recv().map_err(|_| format!("{what} was interrupted"))?;
            drop(ctx);
            res
        })
        .await
        .map_err(|e| e.to_string())?
    }
}

#[cfg(not(target_os = "macos"))]
mod imp {
    pub fn available() -> bool {
        false
    }

    pub async fn authenticate(_: String) -> Result<(), String> {
        Err("Touch ID is only on macOS".into())
    }

    pub async fn authenticate_owner(_: String) -> Result<(), String> {
        Err("Touch ID is only on macOS".into())
    }
}

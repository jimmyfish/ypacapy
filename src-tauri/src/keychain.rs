//! Secrets in the system keyring: connection passwords and the app passphrase (as a salted PBKDF2
//! hash). Nothing secret is ever written to a file, and there is no fallback store: no keyring, no
//! saved password.
//! - macOS: generic passwords in the login keychain under service "ypacapy", marked not
//!   synchronizable, so iCloud Keychain never copies them off this Mac.
//! - Windows: generic credentials in Credential Manager, target "ypacapy:<account>", persisted
//!   LOCAL_MACHINE (this device only, never roamed with the profile), encrypted by Windows with DPAPI.
//! - Linux: items in the Secret Service's default (login) collection (GNOME Keyring, KWallet,
//!   KeePassXC), attributes service="ypacapy" username=<account>, label "ypacapy: <account>". Spoken
//!   over D-Bus in pure Rust (zbus), so no libdbus or libsecret is needed at run time.
//!
//! Debug builds share service "ypacapy" with the real app, unless CONFIG_DIR gives them a folder of their own:
//! then they use "ypacapy_dev", so a dev passphrase never locks the real app (paths::keyring_service).

fn service() -> &'static str {
    crate::paths::keyring_service()
}
const PASSPHRASE: &str = "app-passphrase";
const ITERATIONS: u32 = 210_000;

pub fn conn_account(id: &str) -> String {
    format!("connection:{id}")
}

/// DynamoDB: a connection's session token (temporary AWS credentials), kept beside its password (the secret key)
pub fn session_account(id: &str) -> String {
    format!("{}.session", conn_account(id))
}

/// SSH tunnel: a connection's key passphrase or SSH password (whichever its SSH tab signs in with), beside its password
pub fn ssh_account(id: &str) -> String {
    format!("{}.ssh", conn_account(id))
}

/// Every keychain item a connection may own: its password, DynamoDB's session token, and the SSH tunnel's secret.
/// Removing or copying a connection goes through this list, so a secret added later is covered everywhere at once.
pub fn secret_accounts(id: &str) -> [String; 3] {
    [conn_account(id), session_account(id), ssh_account(id)]
}

// Forgot passphrase: why it can't be reset in the app here, and where to remove the passphrase item by hand in the
// system's own keyring tool instead (service(), so a dev build with its own CONFIG_DIR names ypacapy_dev); then Set passphrase works again.
// None on macOS, where the Mac's owner approves a reset in the app. Each keyring's own (imp).
pub use imp::removal_hint;

// Runs a keychain call (and the passphrase's PBKDF2) off the async runtime's threads, and waits for it there: a
// keychain call can wait on an unlock prompt. Where it runs is each keyring's own (imp::run_off_runtime).
use imp::run_off_runtime;

// Runs a keychain call for code that can't await, waiting on the calling thread; where it runs is each keyring's own.
use imp::run_blocking;

/// Elsewhere than Linux: tokio's blocking pool (run_off_runtime)
#[cfg(not(target_os = "linux"))]
async fn on_blocking_pool<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
    tokio::task::spawn_blocking(f).await.map_err(|e| e.to_string())?
}

/// Elsewhere than Linux: right here (run_blocking)
#[cfg(not(target_os = "linux"))]
fn on_this_thread<T>(f: impl FnOnce() -> Result<T, String>) -> Result<T, String> {
    f()
}

#[cfg(target_os = "macos")]
mod imp {
    pub(super) use super::{on_blocking_pool as run_off_runtime, on_this_thread as run_blocking};
    use security_framework::passwords::{delete_generic_password_options, generic_password, set_generic_password_options, PasswordOptions};

    /// errSecItemNotFound
    const NOT_FOUND: i32 = -25300;

    fn opts(account: &str) -> PasswordOptions {
        let mut o = PasswordOptions::new_generic_password(super::service(), account);
        // this device only: never an iCloud Keychain item
        o.set_access_synchronized(Some(false));
        o
    }

    pub fn set(account: &str, secret: &[u8]) -> Result<(), String> {
        set_generic_password_options(secret, opts(account)).map_err(|e| format!("Keychain: {e}"))
    }

    pub fn get(account: &str) -> Result<Option<Vec<u8>>, String> {
        match generic_password(opts(account)) {
            Ok(v) => Ok(Some(v)),
            Err(e) if e.code() == NOT_FOUND => Ok(None),
            Err(e) => Err(format!("Keychain: {e}")),
        }
    }

    pub fn delete(account: &str) -> Result<(), String> {
        match delete_generic_password_options(opts(account)) {
            Ok(()) => Ok(()),
            Err(e) if e.code() == NOT_FOUND => Ok(()),
            Err(e) => Err(format!("Keychain: {e}")),
        }
    }

    /// The Mac's owner resets a forgotten passphrase in the app (auth::reset_passphrase)
    pub fn removal_hint() -> Option<String> {
        None
    }
}

/// Credential Manager through advapi32's Cred* calls. The blob is our raw bytes (UTF-8 for strings).
#[cfg(windows)]
mod imp {
    pub(super) use super::{on_blocking_pool as run_off_runtime, on_this_thread as run_blocking};
    use std::ptr;
    use windows_sys::Win32::Foundation::{GetLastError, ERROR_NOT_FOUND};
    use windows_sys::Win32::Security::Credentials::{
        CredDeleteW, CredFree, CredReadW, CredWriteW, CREDENTIALW, CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC,
    };

    /// NUL-terminated UTF-16.
    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    /// An account's Credential Manager target
    fn target_name(account: &str) -> String {
        format!("{}:{account}", super::service())
    }

    fn target(account: &str) -> Vec<u16> {
        wide(&target_name(account))
    }

    pub fn removal_hint() -> Option<String> {
        Some(format!("Open Credential Manager › Windows Credentials and remove {}, then set a new one.", target_name(super::PASSPHRASE)))
    }

    fn failed(what: &str, code: u32) -> String {
        format!("Credential Manager: could not {what} the credential (Windows error {code})")
    }

    pub fn set(account: &str, secret: &[u8]) -> Result<(), String> {
        if secret.len() > CRED_MAX_CREDENTIAL_BLOB_SIZE as usize {
            return Err(format!("Credential Manager: the secret is too long ({} bytes; Windows keeps at most {CRED_MAX_CREDENTIAL_BLOB_SIZE})", secret.len()));
        }
        let mut target = target(account);
        let mut user = wide(account);
        let cred = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: target.as_mut_ptr(),
            UserName: user.as_mut_ptr(),
            CredentialBlobSize: secret.len() as u32,
            // CredWriteW only reads the blob; the field is *mut in the C struct
            CredentialBlob: secret.as_ptr().cast_mut(),
            // this device only: a roaming profile never carries it elsewhere
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        // SAFETY: every pointer in `cred` points into `target`, `user` or `secret`, all alive for the call
        if unsafe { CredWriteW(&cred, 0) } != 0 {
            Ok(())
        } else {
            Err(failed("save", unsafe { GetLastError() }))
        }
    }

    pub fn get(account: &str) -> Result<Option<Vec<u8>>, String> {
        let target = target(account);
        let mut p: *mut CREDENTIALW = ptr::null_mut();
        // SAFETY: `target` is NUL-terminated and alive; `p` receives a system allocation on success
        if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut p) } == 0 {
            let code = unsafe { GetLastError() };
            return if code == ERROR_NOT_FOUND { Ok(None) } else { Err(failed("read", code)) };
        }
        if p.is_null() {
            return Err(failed("read", 0));
        }
        // SAFETY: CredReadW succeeded, so `p` is a valid CREDENTIALW whose blob holds CredentialBlobSize
        // bytes; the bytes are copied before the one CredFree, and `p` is not used after it
        let bytes = unsafe {
            let c = &*p;
            let bytes = if c.CredentialBlob.is_null() || c.CredentialBlobSize == 0 {
                Vec::new()
            } else {
                std::slice::from_raw_parts(c.CredentialBlob, c.CredentialBlobSize as usize).to_vec()
            };
            CredFree(p.cast_const().cast());
            bytes
        };
        Ok(Some(bytes))
    }

    pub fn delete(account: &str) -> Result<(), String> {
        let target = target(account);
        // SAFETY: `target` is NUL-terminated and alive for the call
        if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } != 0 {
            return Ok(());
        }
        match unsafe { GetLastError() } {
            ERROR_NOT_FOUND => Ok(()),
            code => Err(failed("remove", code)),
        }
    }
}

/// Secret Service (org.freedesktop.secrets) over D-Bus, through the pure-Rust zbus.
#[cfg(target_os = "linux")]
mod imp {
    use secret_service::blocking::SecretService;
    use secret_service::{EncryptionType, Error};
    use std::collections::HashMap;

    const NO_KEYRING: &str = "No keyring found. ypacapy keeps passwords in the system keyring (Secret Service): start or unlock GNOME Keyring, KWallet or KeePassXC, then try again.";

    /// No Secret Service provider, or no session bus to find one on.
    fn no_provider(e: &Error) -> bool {
        const MISSING: [&str; 3] =
            ["org.freedesktop.DBus.Error.ServiceUnknown", "org.freedesktop.DBus.Error.NameHasNoOwner", "org.freedesktop.DBus.Error.Spawn"];
        match e {
            Error::Unavailable => true,
            Error::Zbus(zbus::Error::MethodError(name, _, _)) => MISSING.iter().any(|m| name.as_str().starts_with(m)),
            Error::Zbus(zbus::Error::FDO(f)) => fdo_missing(f),
            Error::ZbusFdo(f) => fdo_missing(f),
            _ => false,
        }
    }

    fn fdo_missing(e: &zbus::fdo::Error) -> bool {
        use zbus::fdo::Error as F;
        matches!(e, F::ServiceUnknown(_) | F::NameHasNoOwner(_) | F::SpawnFailed(_) | F::SpawnServiceNotFound(_) | F::SpawnExecFailed(_))
    }

    fn err(e: Error) -> String {
        match e {
            e if no_provider(&e) => NO_KEYRING.into(),
            Error::Prompt | Error::PromptDisconnected => "Keyring: the keyring stayed locked (its unlock prompt was dismissed).".into(),
            Error::Locked => "Keyring: the keyring is locked. Unlock it, then try again.".into(),
            e => format!("Keyring: {e}"),
        }
    }

    fn connect<'a>() -> Result<SecretService<'a>, String> {
        SecretService::connect(EncryptionType::Dh).map_err(err)
    }

    /// An account's Secret Service item label
    fn item_label(account: &str) -> String {
        format!("{}: {account}", super::service())
    }

    pub fn removal_hint() -> Option<String> {
        let (service, pass) = (super::service(), super::PASSPHRASE);
        Some(format!(
            "Remove the '{}' item in Seahorse or KWallet Manager (or run `secret-tool clear service {service} username {pass}`), then set a new one.",
            item_label(pass)
        ))
    }

    const FAILED: &str = "Keyring: the Secret Service call failed unexpectedly";

    /// On its own plain thread: zbus's blocking API may block_on a runtime of its own, which would panic on a thread
    /// already inside tokio (tokio's blocking pool included). The calls are few (save, connect, unlock), so a thread
    /// each costs nothing.
    pub(super) async fn run_off_runtime<T: Send + 'static>(f: impl FnOnce() -> Result<T, String> + Send + 'static) -> Result<T, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        std::thread::Builder::new()
            .name("keyring".into())
            .spawn(move || {
                let _ = tx.send(f());
            })
            .map_err(|e| format!("Keyring: {e}"))?;
        rx.await.map_err(|_| FAILED.to_string())?
    }

    /// On a thread of its own too, for code that can't await, as run_off_runtime says why
    pub(super) fn run_blocking<T: Send>(f: impl FnOnce() -> Result<T, String> + Send) -> Result<T, String> {
        std::thread::scope(|s| s.spawn(f).join()).map_err(|_| FAILED.to_string())?
    }

    fn attrs(account: &str) -> HashMap<&str, &str> {
        HashMap::from([("service", super::service()), ("username", account)])
    }

    pub fn set(account: &str, secret: &[u8]) -> Result<(), String> {
        let ss = connect()?;
        let col = ss.get_default_collection().map_err(|e| match e {
            Error::NoResult => "Keyring: there is no default keyring. Make one the default in Seahorse, KWallet or KeePassXC, then try again.".to_string(),
            e => err(e),
        })?;
        // a locked keyring: the provider shows its own unlock prompt
        if col.is_locked().map_err(err)? {
            col.unlock().map_err(err)?;
        }
        let label = item_label(account);
        // replace: an item with the same attributes is overwritten, not duplicated
        col.create_item(&label, attrs(account), secret, true, "text/plain").map_err(err)?;
        Ok(())
    }

    pub fn get(account: &str) -> Result<Option<Vec<u8>>, String> {
        let ss = connect()?;
        let found = ss.search_items(attrs(account)).map_err(err)?;
        let item = match (found.unlocked.first(), found.locked.first()) {
            (Some(item), _) => item,
            (None, Some(item)) => {
                item.unlock().map_err(err)?;
                item
            }
            (None, None) => return Ok(None),
        };
        item.get_secret().map(Some).map_err(err)
    }

    pub fn delete(account: &str) -> Result<(), String> {
        let ss = connect()?;
        let found = ss.search_items(attrs(account)).map_err(err)?;
        for item in found.locked.iter() {
            item.unlock().map_err(err)?;
        }
        // every match, so a stray duplicate never brings an old password back
        for item in found.unlocked.iter().chain(found.locked.iter()) {
            item.delete().map_err(err)?;
        }
        Ok(())
    }
}

#[cfg(not(any(target_os = "macos", windows, target_os = "linux")))]
mod imp {
    pub(super) use super::{on_blocking_pool as run_off_runtime, on_this_thread as run_blocking};

    pub fn removal_hint() -> Option<String> {
        Some("Resetting a forgotten passphrase is only available on macOS.".into())
    }
    pub fn set(_: &str, _: &[u8]) -> Result<(), String> {
        Err("the keychain is only available on macOS, Windows and Linux".into())
    }
    pub fn get(_: &str) -> Result<Option<Vec<u8>>, String> {
        Ok(None)
    }
    pub fn delete(_: &str) -> Result<(), String> {
        Ok(())
    }
}

pub async fn set(account: &str, secret: &[u8]) -> Result<(), String> {
    let (account, secret) = (account.to_owned(), secret.to_vec());
    run_off_runtime(move || imp::set(&account, &secret)).await
}

pub async fn get(account: &str) -> Result<Option<Vec<u8>>, String> {
    let account = account.to_owned();
    run_off_runtime(move || imp::get(&account)).await
}

pub async fn delete(account: &str) -> Result<(), String> {
    let account = account.to_owned();
    run_off_runtime(move || imp::delete(&account)).await
}

pub async fn get_string(account: &str) -> Result<Option<String>, String> {
    Ok(get(account).await?.map(|b| String::from_utf8_lossy(&b).into_owned()))
}

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

fn unhex(s: &str) -> Option<Vec<u8>> {
    (0..s.len()).step_by(2).map(|i| s.get(i..i + 2).and_then(|h| u8::from_str_radix(h, 16).ok())).collect()
}

fn derive(pass: &str, salt: &[u8], iterations: u32) -> [u8; 32] {
    pbkdf2::pbkdf2_hmac_array::<sha2::Sha256, 32>(pass.as_bytes(), salt, iterations)
}

pub async fn has_passphrase() -> Result<bool, String> {
    Ok(get(PASSPHRASE).await?.is_some())
}

/// has_passphrase for code that can't await (conns turning old files into security levels): waits on the
/// calling thread (run_blocking).
pub fn has_passphrase_blocking() -> Result<bool, String> {
    run_blocking(|| Ok(imp::get(PASSPHRASE)?.is_some()))
}

pub async fn set_passphrase(pass: &str) -> Result<(), String> {
    let pass = pass.to_owned();
    run_off_runtime(move || {
        let mut salt = [0u8; 16];
        getrandom::fill(&mut salt).map_err(|e| format!("no random source: {e}"))?;
        let record = format!("pbkdf2-sha256${ITERATIONS}${}${}", hex(&salt), hex(&derive(&pass, &salt, ITERATIONS)));
        imp::set(PASSPHRASE, record.as_bytes())
    })
    .await
}

pub async fn clear_passphrase() -> Result<(), String> {
    delete(PASSPHRASE).await
}

/// Whether `pass` is the passphrase. Err when none is set or the stored record is unreadable.
pub async fn check_passphrase(pass: &str) -> Result<bool, String> {
    let pass = pass.to_owned();
    run_off_runtime(move || {
        let rec = imp::get(PASSPHRASE)?.ok_or("No passphrase is set. Use Set passphrase.")?;
        let rec = String::from_utf8_lossy(&rec);
        let parts: Vec<&str> = rec.split('$').collect();
        let [kind, iter, salt, hash] = parts[..] else { return Err("The stored passphrase is unreadable".into()) };
        let (Ok(iter), Some(salt), Some(hash)) = (iter.parse::<u32>(), unhex(salt), unhex(hash)) else {
            return Err("The stored passphrase is unreadable".into());
        };
        if kind != "pbkdf2-sha256" || hash.len() != 32 {
            return Err("The stored passphrase is unreadable".into());
        }
        let got = derive(&pass, &salt, iter);
        // constant time
        Ok(got.iter().zip(hash.iter()).fold(0u8, |acc, (a, b)| acc | (a ^ b)) == 0)
    })
    .await
}

#[cfg(test)]
mod tests {
    /// Touches the system keyring (adds, reads, replaces and removes one item): run with
    /// `cargo test -- --ignored`. On Linux it needs a session bus with an unlocked Secret Service.
    #[test]
    #[ignore]
    fn keychain_roundtrip() {
        let account = "test-roundtrip";
        use super::imp::{delete, get, set};
        set(account, b"secret").unwrap();
        assert_eq!(get(account).unwrap().as_deref(), Some(&b"secret"[..]));
        // a second save replaces the first
        set(account, b"secret 2").unwrap();
        assert_eq!(get(account).unwrap().as_deref(), Some(&b"secret 2"[..]));
        delete(account).unwrap();
        assert_eq!(get(account).unwrap(), None);
        // deleting what is not there is fine
        delete(account).unwrap();
    }

    #[test]
    fn hex_roundtrip() {
        let b = [0u8, 1, 0xab, 0xff];
        assert_eq!(super::unhex(&super::hex(&b)).unwrap(), b);
    }
}

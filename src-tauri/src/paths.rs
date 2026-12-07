//! Where ypacapy keeps its files: one folder that is easy to find, back up and remove.
//! - macOS: `~/.config/ypacapy` (not Application Support).
//! - Windows: `%APPDATA%\ypacapy` (Roaming AppData, FOLDERID_RoamingAppData).
//! - Linux: `$XDG_CONFIG_HOME/ypacapy` when that is set and absolute, else `~/.config/ypacapy`.
//!
//! Debug builds (`bun tauri dev`) use `ypacapy_dev` in place of `ypacapy`, so hacking on the app never
//! touches the real workspace. On unix the folder is created 0700. No secrets live here: those are in
//! the system keyring (keychain.rs).

use std::ffi::OsString;
use std::path::{Path, PathBuf};

/// The data folder's name, and the keyring service: `ypacapy_dev` in debug builds.
pub const APP_DIR: &str = if cfg!(debug_assertions) { "ypacapy_dev" } else { "ypacapy" };

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Os {
    Mac,
    Windows,
    Linux,
}

const HOST: Os = if cfg!(windows) {
    Os::Windows
} else if cfg!(target_os = "macos") {
    Os::Mac
} else {
    Os::Linux
};

/// Absolute by `os`'s rules, whatever the host: `/…` on unix; `C:\…`, `C:/…` or `\\server\…` on Windows.
fn is_absolute(os: Os, p: &str) -> bool {
    match os {
        Os::Windows => {
            let b = p.as_bytes();
            p.starts_with("\\\\") || (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/'))
        }
        Os::Mac | Os::Linux => p.starts_with('/'),
    }
}

/// An environment variable as an absolute path; unset, empty or relative is None.
fn abs_var(os: Os, env: &impl Fn(&str) -> Option<OsString>, key: &str) -> Option<PathBuf> {
    env(key).filter(|v| is_absolute(os, &v.to_string_lossy())).map(PathBuf::from)
}

/// The folder that holds APP_DIR on `os`, read through `env` (pure: testable on any host).
fn config_root(os: Os, env: impl Fn(&str) -> Option<OsString>) -> Result<PathBuf, String> {
    match os {
        Os::Windows => abs_var(os, &env, "APPDATA").ok_or_else(|| "cannot find the AppData folder (APPDATA is not set to an absolute path)".into()),
        Os::Linux => match abs_var(os, &env, "XDG_CONFIG_HOME") {
            Some(xdg) => Ok(xdg),
            None => abs_var(os, &env, "HOME").map(|h| h.join(".config")).ok_or_else(|| "cannot find the home folder".into()),
        },
        Os::Mac => abs_var(os, &env, "HOME").map(|h| h.join(".config")).ok_or_else(|| "cannot find the home folder".into()),
    }
}

/// The user's home folder: USERPROFILE on Windows, HOME elsewhere.
fn home(os: Os, env: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    abs_var(os, &env, if os == Os::Windows { "USERPROFILE" } else { "HOME" })
}

pub fn config_dir() -> Result<PathBuf, String> {
    let dir = config_root(HOST, |k| std::env::var_os(k))?.join(APP_DIR);
    if !dir.exists() {
        std::fs::create_dir_all(&dir).map_err(|e| format!("Could not create {}: {e}", dir.display()))?;
        // connection details are private to the user even without passwords
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
        }
    }
    Ok(dir)
}

/// Writes through a temp file and a rename, so a crash never leaves half a file.
pub fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, contents).map_err(|e| format!("Could not write {}: {e}", tmp.display()))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("Could not write {}: {e}", path.display()))
}

/// `~/x` (and `~\x` on Windows) to an absolute path; anything else as typed.
pub fn expand_tilde(p: &str) -> PathBuf {
    expand_tilde_in(HOST, p, |k| std::env::var_os(k))
}

fn expand_tilde_in(os: Os, p: &str, env: impl Fn(&str) -> Option<OsString>) -> PathBuf {
    let rest = p.strip_prefix("~/").or_else(|| if os == Os::Windows { p.strip_prefix("~\\") } else { None });
    if let (Some(rest), Some(home)) = (rest, home(os, env)) {
        return home.join(rest);
    }
    PathBuf::from(p)
}

#[tauri::command]
pub fn config_path() -> Result<String, String> {
    Ok(config_dir()?.to_string_lossy().into_owned())
}

/// Export: the frontend picks the path with the save dialog, Rust writes the text.
#[tauri::command]
pub async fn write_text_file(path: String, contents: String) -> Result<(), String> {
    tokio::task::spawn_blocking(move || std::fs::write(&path, contents).map_err(|e| format!("Could not write {path}: {e}")))
        .await
        .map_err(|e| e.to_string())?
}

/// Export: an image the frontend drew (PNG or JPG, base64), written where the save dialog said.
#[tauri::command]
pub async fn write_binary_file(path: String, base64: String) -> Result<(), String> {
    let bytes = decode_base64(&base64).ok_or("The image data is not valid base64")?;
    tokio::task::spawn_blocking(move || std::fs::write(&path, bytes).map_err(|e| format!("Could not write {path}: {e}")))
        .await
        .map_err(|e| e.to_string())?
}

/// Standard base64 (RFC 4648, padding optional); None on any other character.
fn decode_base64(s: &str) -> Option<Vec<u8>> {
    fn val(c: u8) -> Option<u32> {
        match c {
            b'A'..=b'Z' => Some(u32::from(c - b'A')),
            b'a'..=b'z' => Some(u32::from(c - b'a') + 26),
            b'0'..=b'9' => Some(u32::from(c - b'0') + 52),
            b'+' => Some(62),
            b'/' => Some(63),
            _ => None,
        }
    }
    let s = s.trim_end_matches('=').as_bytes();
    let mut out = Vec::with_capacity(s.len() * 3 / 4);
    let (mut acc, mut bits) = (0u32, 0u32);
    for &c in s {
        acc = (acc << 6) | val(c)?;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::{config_root, decode_base64, expand_tilde_in, Os};
    use std::ffi::OsString;
    use std::path::PathBuf;

    fn env<'a>(vars: &'a [(&'a str, &'a str)]) -> impl Fn(&str) -> Option<OsString> + 'a {
        move |k| vars.iter().find(|(n, _)| *n == k).map(|(_, v)| OsString::from(v))
    }

    const WIN_APPDATA: &str = r"C:\Users\capy\AppData\Roaming";
    const WIN_HOME: &str = r"C:\Users\capy";

    #[test]
    fn root_mac() {
        assert_eq!(config_root(Os::Mac, env(&[("HOME", "/Users/capy")])).unwrap(), PathBuf::from("/Users/capy/.config"));
        // XDG_CONFIG_HOME is a Linux thing: macOS keeps ~/.config
        assert_eq!(config_root(Os::Mac, env(&[("HOME", "/Users/capy"), ("XDG_CONFIG_HOME", "/x")])).unwrap(), PathBuf::from("/Users/capy/.config"));
        assert!(config_root(Os::Mac, env(&[])).is_err());
        assert!(config_root(Os::Mac, env(&[("HOME", "relative")])).is_err());
    }

    #[test]
    fn root_linux() {
        // XDG set and absolute
        assert_eq!(config_root(Os::Linux, env(&[("HOME", "/home/capy"), ("XDG_CONFIG_HOME", "/srv/cfg")])).unwrap(), PathBuf::from("/srv/cfg"));
        // XDG unset
        assert_eq!(config_root(Os::Linux, env(&[("HOME", "/home/capy")])).unwrap(), PathBuf::from("/home/capy/.config"));
        // XDG relative or empty: ignored, as the spec says
        assert_eq!(config_root(Os::Linux, env(&[("HOME", "/home/capy"), ("XDG_CONFIG_HOME", "cfg")])).unwrap(), PathBuf::from("/home/capy/.config"));
        assert_eq!(config_root(Os::Linux, env(&[("HOME", "/home/capy"), ("XDG_CONFIG_HOME", "")])).unwrap(), PathBuf::from("/home/capy/.config"));
        assert!(config_root(Os::Linux, env(&[])).is_err());
    }

    #[test]
    fn root_windows() {
        assert_eq!(config_root(Os::Windows, env(&[("APPDATA", WIN_APPDATA), ("HOME", "/ignored")])).unwrap(), PathBuf::from(WIN_APPDATA));
        assert!(config_root(Os::Windows, env(&[("HOME", "/home/capy")])).is_err());
        assert!(config_root(Os::Windows, env(&[("APPDATA", r"AppData\Roaming")])).is_err());
        // a unix-style path is not absolute on Windows
        assert!(config_root(Os::Windows, env(&[("APPDATA", "/c/Users")])).is_err());
        assert_eq!(config_root(Os::Windows, env(&[("APPDATA", r"\\srv\home\AppData")])).unwrap(), PathBuf::from(r"\\srv\home\AppData"));
    }

    #[test]
    fn tilde() {
        let unix = env(&[("HOME", "/home/capy"), ("USERPROFILE", "/nope")]);
        assert_eq!(expand_tilde_in(Os::Linux, "~/k/ca.pem", &unix), PathBuf::from("/home/capy/k/ca.pem"));
        assert_eq!(expand_tilde_in(Os::Mac, "~/k", &unix), PathBuf::from("/home/capy/k"));
        assert_eq!(expand_tilde_in(Os::Linux, "~\\k", &unix), PathBuf::from("~\\k"));
        assert_eq!(expand_tilde_in(Os::Linux, "/abs/k", &unix), PathBuf::from("/abs/k"));
        assert_eq!(expand_tilde_in(Os::Linux, "~/k", env(&[])), PathBuf::from("~/k"));
        assert_eq!(expand_tilde_in(Os::Windows, "~/k", &unix), PathBuf::from("~/k"));
        let win = env(&[("USERPROFILE", WIN_HOME), ("HOME", "/ignored")]);
        assert_eq!(expand_tilde_in(Os::Windows, "~\\k\\ca.pem", &win), PathBuf::from(WIN_HOME).join("k\\ca.pem"));
        assert_eq!(expand_tilde_in(Os::Windows, "~/k", &win), PathBuf::from(WIN_HOME).join("k"));
    }

    #[test]
    fn base64() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGVsbG8gd29ybGQ").unwrap(), b"hello world");
        assert_eq!(decode_base64("").unwrap(), b"");
        assert_eq!(decode_base64("/+8A").unwrap(), [0xff, 0xef, 0x00]);
        assert!(decode_base64("a b").is_none());
    }
}

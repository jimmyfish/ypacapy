//! Where ypacapy keeps its files: one folder that is easy to find, back up and remove.
//! - macOS: `~/.config/ypacapy` (not Application Support).
//! - Windows: `%APPDATA%\ypacapy` (Roaming AppData, FOLDERID_RoamingAppData).
//! - Linux: `$XDG_CONFIG_HOME/ypacapy` when that is set and absolute, else `~/.config/ypacapy`.
//!
//! Debug builds (`bun tauri dev`) share that folder and the keyring service with the real app, unless
//! `CONFIG_DIR` (in the environment or the repo's `.env`) names a folder of their own: then they use it,
//! and keyring service `ypacapy_dev`. Release builds ignore `CONFIG_DIR`. On unix the folder is created
//! 0700. No secrets live here: those are in the system keyring (keychain.rs).

use std::ffi::OsString;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::OnceLock;

/// The data folder's name, and the keyring service.
pub const APP_DIR: &str = "ypacapy";
/// The keyring service of a debug build that has a CONFIG_DIR, so its secrets stay apart from the real app's.
const DEV_SERVICE: &str = "ypacapy_dev";

/// Debug builds only: CONFIG_DIR from the environment, else from the repo's `.env`. `~/` is expanded and a
/// relative path is taken from the repo. None in release builds, or when it is unset or empty.
fn dev_config_dir() -> Option<&'static PathBuf> {
    static DIR: OnceLock<Option<PathBuf>> = OnceLock::new();
    DIR.get_or_init(|| {
        if !cfg!(debug_assertions) {
            return None;
        }
        let repo = Path::new(env!("CARGO_MANIFEST_DIR")).parent()?;
        let raw = std::env::var("CONFIG_DIR")
            .ok()
            .filter(|v| !v.trim().is_empty())
            .or_else(|| dotenv_value(&std::fs::read_to_string(repo.join(".env")).ok()?, "CONFIG_DIR"))?;
        let dir = expand_tilde(raw.trim());
        Some(if dir.is_absolute() { dir } else { repo.join(dir) })
    })
    .as_ref()
}

/// `KEY=value` from a `.env` file's text: `export ` and matching quotes are dropped, `#` lines skipped. None when
/// the key is missing or empty.
fn dotenv_value(text: &str, key: &str) -> Option<String> {
    text.lines().rev().find_map(|line| {
        let line = line.trim();
        let line = line.strip_prefix("export ").unwrap_or(line);
        let (k, v) = line.split_once('=')?;
        if line.starts_with('#') || k.trim() != key {
            return None;
        }
        let v = v.trim();
        let v = [('"', '"'), ('\'', '\'')].iter().find_map(|(a, b)| v.strip_prefix(*a)?.strip_suffix(*b)).unwrap_or(v);
        (!v.is_empty()).then(|| v.to_string())
    })
}

/// The keyring service: `ypacapy`, or `ypacapy_dev` in a debug build with its own CONFIG_DIR.
pub fn keyring_service() -> &'static str {
    if dev_config_dir().is_some() {
        DEV_SERVICE
    } else {
        APP_DIR
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Os {
    Mac,
    Windows,
    Linux,
}

pub(crate) const HOST: Os = if cfg!(windows) {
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

/// The folder that holds APP_DIR for app data on `os` (programs, not settings): macOS `~/Library/Application Support`,
/// Windows `%LOCALAPPDATA%`, Linux `$XDG_DATA_HOME`, else `~/.local/share`. None when the home folder can't be found.
pub(crate) fn data_root(os: Os, env: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    match os {
        Os::Mac => abs_var(os, &env, "HOME").map(|h| h.join("Library").join("Application Support")),
        Os::Windows => abs_var(os, &env, "LOCALAPPDATA"),
        Os::Linux => abs_var(os, &env, "XDG_DATA_HOME").or_else(|| abs_var(os, &env, "HOME").map(|h| h.join(".local").join("share"))),
    }
}

/// The user's home folder: USERPROFILE on Windows, HOME elsewhere.
fn home(os: Os, env: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    abs_var(os, &env, if os == Os::Windows { "USERPROFILE" } else { "HOME" })
}

pub fn config_dir() -> Result<PathBuf, String> {
    let dir = match dev_config_dir() {
        Some(dir) => dir.clone(),
        None => config_root(HOST, |k| std::env::var_os(k))?.join(APP_DIR),
    };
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

/// Writes through a temp file and a rename, so a crash never leaves half a file. Each write has a temp file of its
/// own (the process and a count), in the same folder so the rename stays on one volume: two writes at once never
/// share one.
pub fn write_atomic(path: &Path, contents: &str) -> Result<(), String> {
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let tmp = path.with_file_name(format!(".{name}.{}.{}.tmp", std::process::id(), WRITES.fetch_add(1, Ordering::Relaxed)));
    let written = std::fs::write(&tmp, contents)
        .map_err(|e| format!("Could not write {}: {e}", tmp.display()))
        .and_then(|()| std::fs::rename(&tmp, path).map_err(|e| format!("Could not write {}: {e}", path.display())));
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written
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
    tokio::task::spawn_blocking(move || std::fs::write(&path, contents).map_err(|e| format!("Could not write {path}: {e}"))).await.map_err(|e| e.to_string())?
}

/// Import: the frontend picks the file with the open dialog, Rust reads it as text. Up to 256 MB, UTF-8 only; a BOM
/// stays in, for the frontend to drop. `async`, so a big file isn't read on the window's thread.
#[tauri::command(async)]
pub fn read_text_file(path: String) -> Result<String, String> {
    read_text(Path::new(&path), 256 << 20)
}

/// The file at `path` as text: an error naming it when it's bigger than `max_bytes`, can't be read, or isn't UTF-8
pub(crate) fn read_text(path: &Path, max_bytes: u64) -> Result<String, String> {
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string());
    let len = std::fs::metadata(path).map_err(|e| format!("Could not read {name}: {e}"))?.len();
    if len > max_bytes {
        return Err(format!("{name} is bigger than {} MB.", max_bytes >> 20));
    }
    let bytes = std::fs::read(path).map_err(|e| format!("Could not read {name}: {e}"))?;
    String::from_utf8(bytes).map_err(|_| format!("{name} isn't UTF-8 text."))
}

/// Export: an image the frontend drew (PNG or JPG, base64), written where the save dialog said.
#[tauri::command]
pub async fn write_binary_file(path: String, base64: String) -> Result<(), String> {
    let bytes = decode_base64(&base64).ok_or("The image data is not valid base64")?;
    tokio::task::spawn_blocking(move || std::fs::write(&path, bytes).map_err(|e| format!("Could not write {path}: {e}"))).await.map_err(|e| e.to_string())?
}

/// Standard base64 (RFC 4648, padding optional, leftover bits ignored); None on any other character.
fn decode_base64(s: &str) -> Option<Vec<u8>> {
    use base64::engine::general_purpose::{GeneralPurpose, NO_PAD};
    use base64::{alphabet, Engine as _};
    const LENIENT: GeneralPurpose = GeneralPurpose::new(&alphabet::STANDARD, NO_PAD.with_decode_allow_trailing_bits(true));
    LENIENT.decode(s.trim_end_matches('=')).ok()
}

#[cfg(test)]
#[path = "paths_tests.rs"]
mod atomic_tests;

#[cfg(test)]
mod tests {
    use super::{config_root, decode_base64, dotenv_value, expand_tilde_in, read_text, Os};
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
    fn dotenv() {
        let text = "# CONFIG_DIR=/commented\nOTHER=1\nexport CONFIG_DIR=\"~/capy cfg\"\n";
        assert_eq!(dotenv_value(text, "CONFIG_DIR").as_deref(), Some("~/capy cfg"));
        assert_eq!(dotenv_value("CONFIG_DIR = '/x/y'", "CONFIG_DIR").as_deref(), Some("/x/y"));
        // the last line wins, as a shell would read it
        assert_eq!(dotenv_value("CONFIG_DIR=/a\nCONFIG_DIR=/b", "CONFIG_DIR").as_deref(), Some("/b"));
        assert_eq!(dotenv_value("CONFIG_DIR=", "CONFIG_DIR"), None);
        assert_eq!(dotenv_value("#CONFIG_DIR=/x", "CONFIG_DIR"), None);
        assert_eq!(dotenv_value("MY_CONFIG_DIR=/x", "CONFIG_DIR"), None);
    }

    #[test]
    fn base64() {
        assert_eq!(decode_base64("aGVsbG8=").unwrap(), b"hello");
        assert_eq!(decode_base64("aGVsbG8gd29ybGQ").unwrap(), b"hello world");
        assert_eq!(decode_base64("").unwrap(), b"");
        assert_eq!(decode_base64("/+8A").unwrap(), [0xff, 0xef, 0x00]);
        assert!(decode_base64("a b").is_none());
    }

    /// A temp file of this test's own with `bytes` in it
    fn temp(name: &str, bytes: &[u8]) -> PathBuf {
        let p = std::env::temp_dir().join(format!("ypacapy-{}-{name}", std::process::id()));
        std::fs::write(&p, bytes).unwrap();
        p
    }

    #[test]
    fn read_text_keeps_the_bom_and_refuses_what_isnt_text() {
        let ok = temp("ok.csv", b"\xEF\xBB\xBFid,name\n1,capy\n");
        assert_eq!(read_text(&ok, 1 << 20).unwrap(), "\u{FEFF}id,name\n1,capy\n");
        let latin = temp("latin.csv", b"name\ncaf\xE9\n");
        assert_eq!(read_text(&latin, 1 << 20).unwrap_err(), format!("ypacapy-{}-latin.csv isn't UTF-8 text.", std::process::id()));
        let big = temp("big.csv", &[b'a'; 2 << 20]);
        assert_eq!(read_text(&big, 1 << 20).unwrap_err(), format!("ypacapy-{}-big.csv is bigger than 1 MB.", std::process::id()));
        for p in [ok, latin, big] {
            let _ = std::fs::remove_file(p);
        }
    }
}

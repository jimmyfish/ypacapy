//! One-time moves for data that macOS files under the bundle identifier. Everything ypacapy writes
//! itself lives in `~/.config/ypacapy` and the keychain service "ypacapy", which never depend on it.
//!
//! 0.1.5 changed the identifier from `dev.ypacapy.app` (a name ending in `.app` clashes with the
//! macOS bundle extension) to `io.github.jimmyfish.ypacapy`. WKWebView keeps its website data
//! (localStorage: the console bar's height and open state) in `~/Library/WebKit/<identifier>`, so
//! without this an update would forget it. Release builds only: a `tauri dev` binary isn't bundled
//! and WebKit files its data under the executable name, which hasn't changed.

#[cfg(target_os = "macos")]
const OLD_ID: &str = "dev.ypacapy.app";
#[cfg(target_os = "macos")]
const NEW_ID: &str = "io.github.jimmyfish.ypacapy";

/// Runs before the Tauri builder, so before any webview opens its data store. Never fails the
/// launch: on any error the app starts with fresh website data and the old folder stays as it was.
pub fn run() {
    #[cfg(target_os = "macos")]
    if !cfg!(debug_assertions) {
        if let Some(home) = std::env::var_os("HOME").map(std::path::PathBuf::from).filter(|p| p.is_absolute()) {
            if let Err(e) = webkit_data(&home.join("Library/WebKit")) {
                eprintln!("ypacapy: could not move the old website data: {e}");
            }
        }
    }
}

/// One time: renames `<root>/dev.ypacapy.app` to `<root>/io.github.jimmyfish.ypacapy` (as voidHTTP
/// moves its old app data folder). Does nothing when the new folder already exists or the old one
/// doesn't, so after the first launch it's a no-op.
#[cfg(target_os = "macos")]
fn webkit_data(root: &std::path::Path) -> std::io::Result<()> {
    let old = root.join(OLD_ID);
    let new = root.join(NEW_ID);
    if new.exists() || !old.is_dir() {
        return Ok(());
    }
    std::fs::rename(&old, &new)
}

#[cfg(all(test, target_os = "macos"))]
mod tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let d = std::env::temp_dir().join(format!("ypacapy-migrate-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        d
    }

    #[test]
    fn moves_once() {
        let root = scratch("move");
        let old = root.join(OLD_ID).join("WebsiteData/Default/x/LocalStorage");
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("localstorage.sqlite3"), b"one").unwrap();

        webkit_data(&root).unwrap();
        let new = root.join(NEW_ID).join("WebsiteData/Default/x/LocalStorage/localstorage.sqlite3");
        assert_eq!(std::fs::read(&new).unwrap(), b"one");
        assert!(!root.join(OLD_ID).exists());

        // an old folder showing up again (a downgrade, then an update) never replaces the new one
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("localstorage.sqlite3"), b"stale").unwrap();
        webkit_data(&root).unwrap();
        assert_eq!(std::fs::read(&new).unwrap(), b"one");
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn nothing_to_move() {
        let root = scratch("none");
        std::fs::create_dir_all(&root).unwrap();
        webkit_data(&root).unwrap();
        assert!(!root.join(NEW_ID).exists());
        let _ = std::fs::remove_dir_all(&root);
    }
}

//! Drivers that live outside the app: today only DuckDB, which runs in its own helper program, `ypacapy-duckdb`, so
//! the app doesn't carry DuckDB's ~20 MB for people who never open a .duckdb file.
//!
//! The helper is downloaded only when asked (Install on the connection, or Settings > Drivers), from the GitHub
//! release of the app's own version, and checked with the updater's signing key before anything is unpacked.
//! Layout: `<base>/duckdb/<app version>/ypacapy-duckdb[.exe]`. Base is
//! - macOS: `~/Library/Application Support/ypacapy/drivers`
//! - Linux: `$XDG_DATA_HOME/ypacapy/drivers`, else `~/.local/share/ypacapy/drivers`
//! - Windows: `%LOCALAPPDATA%\ypacapy\drivers`
//!
//! A program, not settings, so it sits with app data rather than in ~/.config/ypacapy. `YPACAPY_DUCKDB_DRIVER` points
//! at a local build instead (`bun tauri dev`), so developing never downloads anything.

use serde::{Deserialize, Serialize};
use std::ffi::OsString;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};
use tokio_util::sync::CancellationToken;

pub const DUCKDB_MISSING: &str = "DuckDB isn't installed yet.";
pub const BAD_SIGNATURE: &str = "The download didn't pass the signature check.";

/// The one driver there is. Every command takes a name so the frontend doesn't change when there's a second.
const DUCKDB: &str = "duckdb";
/// A local build of the helper to use instead of the installed one (dev).
const ENV_OVERRIDE: &str = "YPACAPY_DUCKDB_DRIVER";
/// The driver this app needs: its id, a hash of drivers/duckdb's source (build.rs, drivers/fingerprint.rs). Nobody
/// keeps it by hand: an app release that doesn't touch the driver has the same id, so nobody downloads it again for a
/// UI change; a change to the driver's source moves it, and the app fetches the new one once.
pub(crate) const DRIVER: &str = env!("DUCKDB_DRIVER_ID");
/// The app's own version: which release to download from, and the download's user agent
const APP: &str = env!("CARGO_PKG_VERSION");
const RELEASES: &str = "https://github.com/jimmyfish/ypacapy/releases/download";

static BASE: OnceLock<PathBuf> = OnceLock::new();
/// The running install, if any: its token is how driver_cancel stops it. One at a time, since both would write the
/// same folder.
static INSTALLING: Mutex<Option<CancellationToken>> = Mutex::new(None);

/// Set once in setup: where drivers live. Tests pass a temp dir.
pub fn init(base: PathBuf) {
    let _ = BASE.set(base);
}

fn base() -> Result<&'static PathBuf, String> {
    BASE.get().ok_or_else(|| "Can't find the folder drivers go in.".to_string())
}

/// The base folder on this machine, from its environment; None when the home folder can't be found.
pub fn default_base() -> Option<PathBuf> {
    base_dir_in(std::env::consts::OS, |k| std::env::var_os(k))
}

/// The base folder for `os` (std::env::consts::OS spelling), read through `env` so it's testable on any host.
/// Unset, empty or relative variables don't count, as in paths.rs.
pub(crate) fn base_dir_in(os: &str, env: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    let abs = |key: &str| {
        env(key)
            .filter(|v| {
                let s = v.to_string_lossy();
                if os == "windows" {
                    let b = s.as_bytes();
                    s.starts_with("\\\\") || (b.len() >= 3 && b[0].is_ascii_alphabetic() && b[1] == b':' && (b[2] == b'\\' || b[2] == b'/'))
                } else {
                    s.starts_with('/')
                }
            })
            .map(PathBuf::from)
    };
    let root = match os {
        "macos" => abs("HOME")?.join("Library").join("Application Support"),
        "windows" => abs("LOCALAPPDATA")?,
        _ => abs("XDG_DATA_HOME").or_else(|| abs("HOME").map(|h| h.join(".local").join("share")))?,
    };
    Some(root.join(crate::paths::APP_DIR).join("drivers"))
}

/// The helper's file name on this platform.
pub(crate) fn bin_name() -> &'static str {
    if cfg!(windows) {
        "ypacapy-duckdb.exe"
    } else {
        "ypacapy-duckdb"
    }
}

/// `<base>/duckdb`: everything DuckDB has on disk, so Remove is one delete.
pub(crate) fn duckdb_dir(base: &Path) -> PathBuf {
    base.join(DUCKDB)
}

/// `<base>/duckdb/<version>`: one installed driver.
pub(crate) fn version_dir(base: &Path, version: &str) -> PathBuf {
    duckdb_dir(base).join(version)
}

/// `<base>/duckdb/<version>.partial`: where a download is unpacked, renamed into place only once it's whole.
pub(crate) fn partial_dir(base: &Path, version: &str) -> PathBuf {
    duckdb_dir(base).join(format!("{version}.partial"))
}

/// The release target triple for an arch and OS (std::env::consts spelling); None where no helper is built.
pub(crate) fn target_triple(arch: &str, os: &str) -> Option<String> {
    let arch = match arch {
        "aarch64" | "x86_64" => arch,
        _ => return None,
    };
    let os = match os {
        "macos" => "apple-darwin",
        "windows" => "pc-windows-msvc",
        "linux" => "unknown-linux-gnu",
        _ => return None,
    };
    Some(format!("{arch}-{os}"))
}

/// The driver's asset in the app's release: every release carries the driver it needs, named by the driver's version.
/// Its signature is the same URL with `.sig`.
pub(crate) fn asset_url(app: &str, driver: &str, target: &str) -> String {
    format!("{RELEASES}/v{app}/ypacapy-duckdb-{driver}-{target}.tar.gz")
}

/// The helper binary to spawn.
pub fn duckdb_path() -> Result<PathBuf, String> {
    if let Some(p) = std::env::var_os(ENV_OVERRIDE).filter(|v| !v.is_empty()) {
        return Ok(PathBuf::from(p));
    }
    // tests spawn the helper cargo built next to the app's own test binary
    #[cfg(test)]
    {
        let p = concat!(env!("CARGO_MANIFEST_DIR"), "/target/debug/ypacapy-duckdb");
        Ok(PathBuf::from(if cfg!(windows) { format!("{p}.exe") } else { p.to_string() }))
    }
    #[cfg(not(test))]
    {
        let bin = version_dir(base().map_err(|_| DUCKDB_MISSING.to_string())?, DRIVER).join(bin_name());
        if bin.is_file() {
            Ok(bin)
        } else {
            Err(DUCKDB_MISSING.into())
        }
    }
}

// ---------- pure pieces: version dirs, sizes, signature, unpack ----------

/// Whether a folder name is a driver id: 16 hex digits (not `<id>.partial`, not stray files)
fn is_id(s: &str) -> bool {
    s.len() == 16 && s.bytes().all(|b| b.is_ascii_hexdigit())
}

/// The driver ids installed in `<base>/duckdb`, sorted. Only folders named like an id count.
pub(crate) fn versions_in(dir: &Path) -> Vec<String> {
    let mut found: Vec<String> = std::fs::read_dir(dir)
        .into_iter()
        .flatten()
        .flatten()
        .filter(|e| e.path().is_dir())
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .filter(|n| is_id(n))
        .collect();
    found.sort();
    found
}

/// Another driver that's installed, when `current` itself isn't: the app was updated to one that needs a driver
/// built from newer source, and that one isn't here yet. Ids have no order, so any other one counts.
pub(crate) fn outdated_in(dir: &Path, current: &str) -> Option<String> {
    let ids = versions_in(dir);
    if ids.iter().any(|v| v == current) {
        return None;
    }
    ids.into_iter().next()
}

/// Deletes everything in `<base>/duckdb` but `keep`: older drivers and leftovers of earlier tries.
pub(crate) fn prune_except(dir: &Path, keep: &str) {
    for e in std::fs::read_dir(dir).into_iter().flatten().flatten() {
        if e.file_name() == keep {
            continue;
        }
        let p = e.path();
        let _ = if p.is_dir() { std::fs::remove_dir_all(&p) } else { std::fs::remove_file(&p) };
    }
}

/// Bytes on disk under `path` (a file or a folder); links aren't followed.
pub(crate) fn dir_size(path: &Path) -> u64 {
    let Ok(meta) = std::fs::symlink_metadata(path) else { return 0 };
    if !meta.is_dir() {
        return meta.len();
    }
    std::fs::read_dir(path).into_iter().flatten().flatten().map(|e| dir_size(&e.path())).sum()
}

/// Checks `data` against a `.sig` file's text the way tauri-plugin-updater checks an app update: both the key and the
/// signature are base64 of minisign's text form. When the signed trusted comment names a version it has to be
/// `version`, so an older release's signed archive can't be passed off as this one. Any failure is BAD_SIGNATURE.
pub(crate) fn verify_signature(data: &[u8], sig_b64: &str, pubkey_b64: &str, version: &str) -> Result<(), String> {
    use base64::Engine as _;
    use minisign_verify::{PublicKey, Signature};
    let text = |b64: &str| {
        let bytes = base64::engine::general_purpose::STANDARD.decode(b64.trim()).ok()?;
        String::from_utf8(bytes).ok()
    };
    let bad = || BAD_SIGNATURE.to_string();
    let key = PublicKey::decode(&text(pubkey_b64).ok_or_else(bad)?).map_err(|_| bad())?;
    let sig = Signature::decode(&text(sig_b64).ok_or_else(bad)?).map_err(|_| bad())?;
    key.verify(data, &sig, true).map_err(|_| bad())?;
    // only read after verify: the global signature is what makes the trusted comment trustworthy
    match sig.trusted_comment().split('\t').find_map(|f| f.strip_prefix("version:")) {
        Some(v) if v.trim_start_matches('v') != version.trim_start_matches('v') => Err(bad()),
        _ => Ok(()),
    }
}

/// Unpacks a `.tar.gz` into `dest` and returns the helper inside it, made executable on unix. The archive holds the
/// helper at its root. tar refuses entries that would land outside `dest`.
pub(crate) fn unpack(archive: &Path, dest: &Path) -> Result<PathBuf, String> {
    let fail = |e: std::io::Error| format!("Couldn't unpack DuckDB: {e}");
    std::fs::create_dir_all(dest).map_err(fail)?;
    let file = std::fs::File::open(archive).map_err(fail)?;
    tar::Archive::new(flate2::read::GzDecoder::new(file)).unpack(dest).map_err(fail)?;
    let bin = dest.join(bin_name());
    if !bin.is_file() {
        return Err(format!("Couldn't unpack DuckDB: the download has no {}.", bin_name()));
    }
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(&bin, std::fs::Permissions::from_mode(0o755)).map_err(fail)?;
    }
    Ok(bin)
}

// ---------- status ----------

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Installed {
    /// The driver's id, which is its folder's name (in dev: what the binary says)
    version: String,
    /// The ypacapy release that built it ("0.1.8"); None for a local build or one that didn't answer --version
    release: Option<String>,
    /// DuckDB's own version, "v2.0.1"; empty when the helper didn't answer --version
    duckdb: String,
    /// Size on disk of the version folder (in dev: of the binary)
    bytes: u64,
    /// The version folder (in dev: the binary), full path
    path: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DriverStatus {
    name: String,
    installed: Option<Installed>,
    /// When the driver this app needs isn't installed but another is: the release that built that one ("0.1.7"), or
    /// empty when it didn't say
    outdated: Option<String>,
    /// YPACAPY_DUCKDB_DRIVER is set: `installed` describes that binary, and Remove is refused
    dev: bool,
}

/// What `ypacapy-duckdb --version` prints: one JSON line.
#[derive(Deserialize)]
struct VersionLine {
    driver: String,
    /// "v0.1.8" as release.yml sets it; see release()
    #[serde(default)]
    release: Option<String>,
    duckdb: String,
}

impl VersionLine {
    /// The release that built it, "0.1.8"
    fn release(&self) -> Option<String> {
        self.release.as_deref().map(|r| r.trim_start_matches('v').to_string()).filter(|r| !r.is_empty())
    }
}

/// Asks the helper its versions. None when it doesn't start, says something else, or takes over 5 s.
async fn ask_version(bin: PathBuf) -> Option<VersionLine> {
    let run = tokio::task::spawn_blocking(move || {
        let mut cmd = std::process::Command::new(bin);
        cmd.arg("--version");
        // no console window flashing up on Windows
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000);
        }
        cmd.output().ok()
    });
    let out = tokio::time::timeout(Duration::from_secs(5), run).await.ok()?.ok()??;
    let text = String::from_utf8_lossy(&out.stdout);
    serde_json::from_str(text.lines().next()?.trim()).ok()
}

fn check_name(name: &str) -> Result<(), String> {
    if name == DUCKDB {
        Ok(())
    } else {
        Err(format!("There's no driver called {name}."))
    }
}

fn dev_override() -> Option<PathBuf> {
    std::env::var_os(ENV_OVERRIDE).filter(|v| !v.is_empty()).map(PathBuf::from)
}

async fn status() -> Result<DriverStatus, String> {
    let name = DUCKDB.to_string();
    if let Some(bin) = dev_override() {
        let installed = match bin.is_file() {
            true => {
                let v = ask_version(bin.clone()).await;
                Some(Installed {
                    version: v.as_ref().map(|v| v.driver.clone()).unwrap_or_default(),
                    release: v.as_ref().and_then(VersionLine::release),
                    duckdb: v.map(|v| v.duckdb).unwrap_or_default(),
                    bytes: dir_size(&bin),
                    path: bin.to_string_lossy().into_owned(),
                })
            }
            false => None,
        };
        return Ok(DriverStatus { name, installed, outdated: None, dev: true });
    }
    let base = base()?;
    let dir = version_dir(base, DRIVER);
    let bin = dir.join(bin_name());
    let installed = match bin.is_file() {
        true => {
            let v = ask_version(bin).await;
            Some(Installed {
                version: DRIVER.to_string(),
                release: v.as_ref().and_then(VersionLine::release),
                duckdb: v.map(|v| v.duckdb).unwrap_or_default(),
                bytes: dir_size(&dir),
                path: dir.to_string_lossy().into_owned(),
            })
        }
        false => None,
    };
    // the driver that's here but isn't the one this app needs: which release built it, for "from ypacapy 0.1.7"
    let outdated = match outdated_in(&duckdb_dir(base), DRIVER) {
        Some(id) => Some(ask_version(version_dir(base, &id).join(bin_name())).await.and_then(|v| v.release()).unwrap_or_default()),
        None => None,
    };
    Ok(DriverStatus { name, installed, outdated, dev: false })
}

#[tauri::command]
pub async fn driver_status(name: String) -> Result<DriverStatus, String> {
    check_name(&name)?;
    status().await
}

// ---------- install ----------

/// `driver:progress`: how an install is going. `read` and `total` are bytes of the download.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress {
    name: &'static str,
    /// "downloading", "verifying" or "unpacking"
    phase: &'static str,
    read: u64,
    total: Option<u64>,
}

fn progress(app: &AppHandle, phase: &'static str, read: u64, total: Option<u64>) {
    let _ = app.emit("driver:progress", Progress { name: DUCKDB, phase, read, total });
}

/// Marks the one install running; clears it however the install ends.
struct Running;

impl Running {
    fn start() -> Result<(Self, CancellationToken), String> {
        let mut slot = INSTALLING.lock().unwrap_or_else(|e| e.into_inner());
        if slot.is_some() {
            return Err("Already installing DuckDB.".into());
        }
        let token = CancellationToken::new();
        *slot = Some(token.clone());
        Ok((Running, token))
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        *INSTALLING.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

const CANCELLED: &str = "Cancelled.";

#[tauri::command]
pub async fn driver_install(app: AppHandle, name: String) -> Result<DriverStatus, String> {
    check_name(&name)?;
    let (_running, token) = Running::start()?;
    let base = base()?;
    let target = target_triple(std::env::consts::ARCH, std::env::consts::OS).ok_or("There's no DuckDB driver for this computer.")?;
    let url = asset_url(APP, DRIVER, &target);
    // in base, outside duckdb/: a version scan never sees it, and Remove can't delete it mid-download
    let archive = base.join(format!(".ypacapy-duckdb-{DRIVER}.tar.gz.download"));
    let partial = partial_dir(base, DRIVER);
    let result = install(&app, base, &url, &archive, &partial, &token).await;
    // whatever happened, nothing half-done stays behind (after a good install `partial` was renamed away)
    let _ = std::fs::remove_file(&archive);
    let _ = std::fs::remove_dir_all(&partial);
    result?;
    status().await
}

async fn install(app: &AppHandle, base: &Path, url: &str, archive: &Path, partial: &Path, token: &CancellationToken) -> Result<(), String> {
    let pubkey = app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|u| u.get("pubkey"))
        .and_then(|k| k.as_str())
        .ok_or("ypacapy has no signing key to check DuckDB with.")?
        .to_string();
    std::fs::create_dir_all(duckdb_dir(base)).map_err(|e| format!("Could not create {}: {e}", duckdb_dir(base).display()))?;

    crate::tls_provider();
    let client = reqwest::Client::builder().connect_timeout(Duration::from_secs(15)).user_agent(format!("ypacapy/{APP}")).build().map_err(|e| e.to_string())?;
    let fetch = |u: String| {
        let client = client.clone();
        async move { client.get(u).send().await.and_then(|r| r.error_for_status()).map_err(|e| e.to_string()) }
    };

    // the signature first: it's tiny, and a release without one isn't worth 20 MB
    let sig = tokio::select! {
        _ = token.cancelled() => return Err(CANCELLED.into()),
        r = async { fetch(format!("{url}.sig")).await?.text().await.map_err(|e| e.to_string()) } => r?,
    };

    let mut resp = tokio::select! {
        _ = token.cancelled() => return Err(CANCELLED.into()),
        r = fetch(url.to_string()) => r?,
    };
    let total = resp.content_length();
    let mut file = std::fs::File::create(archive).map_err(|e| format!("Could not write {}: {e}", archive.display()))?;
    let mut read = 0u64;
    let mut last = Instant::now();
    progress(app, "downloading", 0, total);
    loop {
        let chunk = tokio::select! {
            _ = token.cancelled() => return Err(CANCELLED.into()),
            c = resp.chunk() => c.map_err(|e| e.to_string())?,
        };
        let Some(chunk) = chunk else { break };
        file.write_all(&chunk).map_err(|e| format!("Could not write {}: {e}", archive.display()))?;
        read += chunk.len() as u64;
        // about ten a second is plenty for a progress bar
        if last.elapsed() >= Duration::from_millis(100) {
            progress(app, "downloading", read, total);
            last = Instant::now();
        }
    }
    file.flush().map_err(|e| e.to_string())?;
    drop(file);
    progress(app, "downloading", read, total);

    progress(app, "verifying", read, total);
    let (path, ver) = (archive.to_path_buf(), DRIVER.to_string());
    tokio::task::spawn_blocking(move || {
        let data = std::fs::read(&path).map_err(|e| format!("Could not read {}: {e}", path.display()))?;
        verify_signature(&data, &sig, &pubkey, &ver)
    })
    .await
    .map_err(|e| e.to_string())??;
    if token.is_cancelled() {
        return Err(CANCELLED.into());
    }

    progress(app, "unpacking", read, total);
    let _ = std::fs::remove_dir_all(partial);
    let (from, to) = (archive.to_path_buf(), partial.to_path_buf());
    tokio::task::spawn_blocking(move || unpack(&from, &to)).await.map_err(|e| e.to_string())??;
    if token.is_cancelled() {
        return Err(CANCELLED.into());
    }

    let dir = version_dir(base, DRIVER);
    if dir.exists() {
        // a reinstall: running helpers hold the old binary open (and on Windows, locked)
        crate::db::duckdb::stop_all().await;
        std::fs::remove_dir_all(&dir).map_err(|e| format!("Could not replace {}: {e}", dir.display()))?;
    }
    std::fs::rename(partial, &dir).map_err(|e| format!("Could not move DuckDB into {}: {e}", dir.display()))?;
    // only now that the new one is in: the old one stayed usable until this point
    prune_except(&duckdb_dir(base), DRIVER);
    Ok(())
}

#[tauri::command]
pub fn driver_cancel(name: String) -> Result<(), String> {
    check_name(&name)?;
    if let Some(token) = INSTALLING.lock().unwrap_or_else(|e| e.into_inner()).as_ref() {
        token.cancel();
    }
    Ok(())
}

#[tauri::command]
pub async fn driver_remove(name: String) -> Result<DriverStatus, String> {
    check_name(&name)?;
    if dev_override().is_some() {
        return Err(format!("DuckDB comes from {ENV_OVERRIDE} here, so there's nothing to remove."));
    }
    if INSTALLING.lock().unwrap_or_else(|e| e.into_inner()).is_some() {
        return Err("DuckDB is installing. Cancel that first.".into());
    }
    let dir = duckdb_dir(base()?);
    crate::db::duckdb::stop_all().await;
    if dir.exists() {
        std::fs::remove_dir_all(&dir).map_err(|e| format!("Could not remove {}: {e}", dir.display()))?;
    }
    status().await
}

#[cfg(test)]
#[path = "drivers_tests.rs"]
mod tests;

//! The driver manager's pure pieces, no network: where drivers go, the release asset's name, the installed versions
//! found on disk, the signature check and the unpack. Files live in a temp folder of their own, removed afterwards.

use super::*;
use std::collections::HashMap;
use std::ffi::OsString;

/// A folder of its own under the system's temp folder, empty, removed again when dropped
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let p = std::env::temp_dir().join(format!("ypacapy-drivers-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        Scratch(p)
    }
    fn dir(&self, name: &str) -> PathBuf {
        let p = self.0.join(name);
        std::fs::create_dir_all(&p).unwrap();
        p
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn env_of(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
    let map: HashMap<String, OsString> = pairs.iter().map(|(k, v)| (k.to_string(), OsString::from(v))).collect();
    move |k| map.get(k).cloned()
}

// ---------- where drivers go ----------

#[test]
fn base_dir_per_os() {
    let home = [("HOME", "/Users/rina")];
    assert_eq!(base_dir_in("macos", env_of(&home)), Some(PathBuf::from("/Users/rina/Library/Application Support/ypacapy/drivers")));
    assert_eq!(base_dir_in("linux", env_of(&home)), Some(PathBuf::from("/Users/rina/.local/share/ypacapy/drivers")));
    assert_eq!(base_dir_in("linux", env_of(&[("HOME", "/home/rina"), ("XDG_DATA_HOME", "/data/rina")])), Some(PathBuf::from("/data/rina/ypacapy/drivers")));
    assert_eq!(
        base_dir_in("windows", env_of(&[("LOCALAPPDATA", "C:\\Users\\rina\\AppData\\Local")])),
        Some(PathBuf::from("C:\\Users\\rina\\AppData\\Local").join("ypacapy").join("drivers"))
    );
}

/// Unset, empty or relative variables don't count, as in paths.rs
#[test]
fn base_dir_ignores_what_isnt_absolute() {
    assert_eq!(base_dir_in("macos", env_of(&[])), None);
    assert_eq!(base_dir_in("macos", env_of(&[("HOME", "")])), None);
    assert_eq!(base_dir_in("macos", env_of(&[("HOME", "rina")])), None);
    // a relative XDG_DATA_HOME falls back to HOME
    assert_eq!(
        base_dir_in("linux", env_of(&[("HOME", "/home/rina"), ("XDG_DATA_HOME", "data")])),
        Some(PathBuf::from("/home/rina/.local/share/ypacapy/drivers"))
    );
    assert_eq!(base_dir_in("windows", env_of(&[("LOCALAPPDATA", "AppData\\Local")])), None);
}

#[test]
fn folders_under_the_base() {
    let base = Path::new("/drivers");
    assert_eq!(duckdb_dir(base), PathBuf::from("/drivers/duckdb"));
    assert_eq!(version_dir(base, "0.1.8"), PathBuf::from("/drivers/duckdb/0.1.8"));
    assert_eq!(partial_dir(base, "0.1.8"), PathBuf::from("/drivers/duckdb/0.1.8.partial"));
    assert_eq!(bin_name(), if cfg!(windows) { "ypacapy-duckdb.exe" } else { "ypacapy-duckdb" });
}

// ---------- the release asset ----------

#[test]
fn target_triples() {
    assert_eq!(target_triple("aarch64", "macos").as_deref(), Some("aarch64-apple-darwin"));
    assert_eq!(target_triple("x86_64", "macos").as_deref(), Some("x86_64-apple-darwin"));
    assert_eq!(target_triple("x86_64", "linux").as_deref(), Some("x86_64-unknown-linux-gnu"));
    assert_eq!(target_triple("x86_64", "windows").as_deref(), Some("x86_64-pc-windows-msvc"));
    assert_eq!(target_triple("riscv64", "linux"), None);
    assert_eq!(target_triple("aarch64", "freebsd"), None);
}

/// The asset comes from the release of the app's own version; its signature is the same URL with .sig
#[test]
fn asset_url_names_version_and_target() {
    // the app's release, the driver's own id
    assert_eq!(
        asset_url("0.1.9", "3f2a9c1e00d4b7a8", "aarch64-apple-darwin"),
        "https://github.com/jimmyfish/ypacapy/releases/download/v0.1.9/ypacapy-duckdb-3f2a9c1e00d4b7a8-aarch64-apple-darwin.tar.gz"
    );
    assert_eq!(
        asset_url("1.0.0", "00000000000000b2", "x86_64-pc-windows-msvc"),
        "https://github.com/jimmyfish/ypacapy/releases/download/v1.0.0/ypacapy-duckdb-00000000000000b2-x86_64-pc-windows-msvc.tar.gz"
    );
}

/// DRIVER is the driver's source id: 16 hex digits, the shape the folder scan counts
#[test]
fn driver_id_is_a_source_hash() {
    assert_eq!(super::DRIVER.len(), 16);
    assert!(super::DRIVER.bytes().all(|b| b.is_ascii_hexdigit()), "{}", super::DRIVER);
}

// ---------- what's on disk ----------

const OLD: &str = "00000000000000a1";
const NEW: &str = "00000000000000b2";

/// Only folders named like an id count: not `<id>.partial`, not files, not names of another shape
#[test]
fn versions_found_on_disk() {
    let s = Scratch::new("versions");
    let dir = s.0.join("duckdb");
    assert!(versions_in(&dir).is_empty(), "no folder yet: nothing installed");
    for v in [NEW, OLD, &format!("{NEW}.partial"), "0.1.8", "junk", "00000000000000zz"] {
        s.dir(&format!("duckdb/{v}"));
    }
    std::fs::write(dir.join("00000000000000c3"), b"a file, not a folder").unwrap();
    std::fs::write(dir.join(format!(".ypacapy-duckdb-{NEW}.tar.gz.download")), b"").unwrap();
    assert_eq!(versions_in(&dir), [OLD, NEW]);
}

/// Installed, outdated, none: the id the app needs there means up to date; any other id means outdated
#[test]
fn outdated_after_an_app_update() {
    let s = Scratch::new("outdated");
    let dir = s.0.join("duckdb");
    // none
    assert_eq!(outdated_in(&dir, NEW), None);
    s.dir(&format!("duckdb/{NEW}.partial"));
    assert_eq!(outdated_in(&dir, NEW), None, "a half-done download isn't a driver");
    // outdated: built from other source
    s.dir(&format!("duckdb/{OLD}"));
    assert_eq!(outdated_in(&dir, NEW).as_deref(), Some(OLD));
    // installed: an app update that didn't touch the driver needs the same id, so nothing is outdated
    s.dir(&format!("duckdb/{NEW}"));
    assert_eq!(outdated_in(&dir, NEW), None);
}

#[test]
fn prune_keeps_only_the_named_version() {
    let s = Scratch::new("prune");
    let dir = s.0.join("duckdb");
    for v in [OLD, NEW, &format!("{NEW}.partial")] {
        std::fs::write(s.dir(&format!("duckdb/{v}")).join("ypacapy-duckdb"), b"x").unwrap();
    }
    std::fs::write(dir.join("stray"), b"x").unwrap();
    prune_except(&dir, NEW);
    let left: Vec<String> = std::fs::read_dir(&dir).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
    assert_eq!(left, [NEW]);
    assert!(dir.join(NEW).join("ypacapy-duckdb").is_file());
    // no folder: nothing to do, no panic
    prune_except(&s.0.join("nope"), NEW);
}

#[test]
fn size_on_disk() {
    let s = Scratch::new("size");
    let d = s.dir("v");
    std::fs::write(d.join("a"), vec![0u8; 1000]).unwrap();
    std::fs::write(s.dir("v/sub").join("b"), vec![0u8; 24]).unwrap();
    assert_eq!(dir_size(&d), 1024);
    assert_eq!(dir_size(&d.join("a")), 1000);
    assert_eq!(dir_size(&s.0.join("missing")), 0);
}

/// Tests never download: the helper cargo built next to the test binary, unless YPACAPY_DUCKDB_DRIVER says otherwise
#[test]
fn tests_use_the_local_build() {
    if std::env::var_os("YPACAPY_DUCKDB_DRIVER").is_some_and(|v| !v.is_empty()) {
        return;
    }
    let p = duckdb_path().unwrap();
    assert!(p.starts_with(env!("CARGO_MANIFEST_DIR")), "{}", p.display());
    assert!(p.ends_with(Path::new("target/debug").join(bin_name())), "{}", p.display());
}

/// The app and the driver hash the same source the same way (drivers/fingerprint.rs): the id the app asks for is the
/// one the driver built from this tree says. Needs the local build (cargo test in drivers/duckdb); skipped without it.
#[test]
fn the_app_and_the_driver_agree_on_its_id() {
    let Ok(p) = duckdb_path() else { return };
    let Ok(out) = std::process::Command::new(&p).arg("--version").output() else { return };
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap();
    assert_eq!(v["driver"], super::DRIVER, "rebuild the driver (cargo build in drivers/duckdb) if its source just changed");
}

#[test]
fn the_words_the_frontend_matches() {
    assert_eq!(DUCKDB_MISSING, "DuckDB isn't installed yet.");
    assert_eq!(BAD_SIGNATURE, "The download didn't pass the signature check.");
}

// ---------- the signature check ----------

/// The updater's public key, as tauri.conf.json has it: base64 of minisign's text form
fn updater_pubkey() -> String {
    let conf: serde_json::Value = serde_json::from_str(include_str!("../tauri.conf.json")).unwrap();
    conf["plugins"]["updater"]["pubkey"].as_str().unwrap().to_string()
}

fn b64(bytes: &[u8]) -> String {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.encode(bytes)
}

fn unb64(text: &str) -> Vec<u8> {
    use base64::Engine as _;
    base64::engine::general_purpose::STANDARD.decode(text.trim()).unwrap()
}

/// A .sig as a release has it (base64 of minisign's text form), in every way well formed but signed by nobody:
/// `key_id` and 64-byte signatures of `fill`. Prehashed ("ED") as minisign writes them today.
fn forged_sig(key_id: [u8; 8], fill: u8, trusted: &str) -> String {
    let mut sig = b"ED".to_vec();
    sig.extend_from_slice(&key_id);
    sig.extend_from_slice(&[fill; 64]);
    let text = format!("untrusted comment: signature from minisign secret key\n{}\ntrusted comment: {trusted}\n{}\n", b64(&sig), b64(&[fill ^ 0x5a; 64]));
    b64(text.as_bytes())
}

/// The key id inside the updater's key, so a forged signature claims to be from it
fn updater_key_id() -> [u8; 8] {
    let text = String::from_utf8(unb64(&updater_pubkey())).unwrap();
    let line = text.lines().nth(1).unwrap();
    let raw = unb64(line);
    raw[2..10].try_into().unwrap()
}

#[test]
fn garbage_signatures_fail() {
    let key = updater_pubkey();
    let data = b"the archive";
    for sig in ["", "not base64 at all!", b64(b"base64, but not minisign").as_str(), b64(b"untrusted comment: x\nAAAA\ntrusted comment: y\nAAAA\n").as_str()] {
        assert_eq!(verify_signature(data, sig, &key, "0.1.8").unwrap_err(), BAD_SIGNATURE, "{sig:?}");
    }
}

/// Well formed, claims the updater's key, but the bytes don't check out: a tampered file looks exactly like this
#[test]
fn a_wrong_signature_fails() {
    let key = updater_pubkey();
    let data = b"the archive, changed on the way";
    let sig = forged_sig(updater_key_id(), 7, "timestamp:1765800000\tfile:ypacapy-duckdb-0.1.8-aarch64-apple-darwin.tar.gz\tversion:0.1.8");
    assert_eq!(verify_signature(data, &sig, &key, "0.1.8").unwrap_err(), BAD_SIGNATURE);
    // and one from another key altogether
    let other = forged_sig([1, 2, 3, 4, 5, 6, 7, 8], 7, "timestamp:1765800000");
    assert_eq!(verify_signature(data, &other, &key, "0.1.8").unwrap_err(), BAD_SIGNATURE);
}

#[test]
fn a_broken_key_fails_too() {
    let sig = forged_sig(updater_key_id(), 1, "x");
    assert_eq!(verify_signature(b"x", &sig, "", "0.1.8").unwrap_err(), BAD_SIGNATURE);
    assert_eq!(verify_signature(b"x", &sig, &b64(b"untrusted comment: k\nnot a key\n"), "0.1.8").unwrap_err(), BAD_SIGNATURE);
}

// ---------- the unpack ----------

/// A .tar.gz with these files at its root
fn targz(path: &Path, files: &[(&str, &[u8])]) {
    let gz = flate2::write::GzEncoder::new(std::fs::File::create(path).unwrap(), flate2::Compression::fast());
    let mut b = tar::Builder::new(gz);
    for (name, data) in files {
        let mut h = tar::Header::new_gnu();
        h.set_size(data.len() as u64);
        h.set_mode(0o644);
        h.set_cksum();
        b.append_data(&mut h, name, *data).unwrap();
    }
    b.into_inner().unwrap().finish().unwrap();
}

#[test]
fn unpacks_the_helper() {
    let s = Scratch::new("unpack");
    let archive = s.0.join("d.tar.gz");
    targz(&archive, &[(bin_name(), b"#!/bin/sh\necho hi\n"), ("LICENSE", b"MIT")]);
    let dest = s.0.join("duckdb/0.1.8.partial");
    let bin = unpack(&archive, &dest).unwrap();
    assert_eq!(bin, dest.join(bin_name()));
    assert_eq!(std::fs::read(&bin).unwrap(), b"#!/bin/sh\necho hi\n");
    assert!(dest.join("LICENSE").is_file());
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(std::fs::metadata(&bin).unwrap().permissions().mode() & 0o777, 0o755, "made executable");
    }
}

#[test]
fn an_archive_without_the_helper_fails() {
    let s = Scratch::new("unpack-none");
    let archive = s.0.join("d.tar.gz");
    targz(&archive, &[("README", b"nothing here")]);
    assert_eq!(unpack(&archive, &s.0.join("out")).unwrap_err(), format!("Couldn't unpack DuckDB: the download has no {}.", bin_name()));
}

#[test]
fn a_broken_archive_fails() {
    let s = Scratch::new("unpack-broken");
    let archive = s.0.join("d.tar.gz");
    std::fs::write(&archive, b"not gzip at all").unwrap();
    let e = unpack(&archive, &s.0.join("out")).unwrap_err();
    assert!(e.starts_with("Couldn't unpack DuckDB: "), "{e}");
    assert!(unpack(&s.0.join("missing.tar.gz"), &s.0.join("out")).unwrap_err().starts_with("Couldn't unpack DuckDB: "));
}

/// An entry that climbs out of the folder never lands outside it
#[test]
fn nothing_lands_outside_the_folder() {
    let s = Scratch::new("unpack-escape");
    let archive = s.0.join("d.tar.gz");
    {
        let gz = flate2::write::GzEncoder::new(std::fs::File::create(&archive).unwrap(), flate2::Compression::fast());
        let mut b = tar::Builder::new(gz);
        let bin = b"#!/bin/sh\n";
        let mut h = tar::Header::new_gnu();
        h.set_size(bin.len() as u64);
        h.set_mode(0o755);
        h.set_cksum();
        b.append_data(&mut h, bin_name(), &bin[..]).unwrap();
        // set_path refuses "..", so the name goes into the header's bytes directly
        let evil = b"evil";
        let mut h = tar::Header::new_old();
        let name = b"../escaped";
        h.as_old_mut().name[..name.len()].copy_from_slice(name);
        h.set_size(evil.len() as u64);
        h.set_mode(0o644);
        h.set_entry_type(tar::EntryType::Regular);
        h.set_cksum();
        b.append(&h, &evil[..]).unwrap();
        b.into_inner().unwrap().finish().unwrap();
    }
    let dest = s.0.join("in");
    let _ = unpack(&archive, &dest);
    assert!(!s.0.join("escaped").exists(), "an entry got out of the folder");
}

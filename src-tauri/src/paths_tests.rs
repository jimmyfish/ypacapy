//! write_atomic: a temp file in the same folder, then a rename. Each write gets its own temp name, so
//! two writes to the same file at once never share (and clobber) one temp file.
//! Every test works in its own folder under the system temp dir, never in the real config folder.
//! Also data_root, the app-data folder drivers go in.

use super::*;
use std::ffi::OsString;
use std::path::PathBuf;
use std::sync::{Arc, Barrier};
use std::time::{SystemTime, UNIX_EPOCH};

/// A new empty folder under the system temp dir; removed when dropped.
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let nanos = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
        let dir = std::env::temp_dir().join(format!("ypacapy-atomic-{name}-{}-{nanos}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        Scratch(dir)
    }
    fn file(&self, name: &str) -> PathBuf {
        self.0.join(name)
    }
    /// Every name in the folder, sorted.
    fn names(&self) -> Vec<String> {
        let mut v: Vec<String> = std::fs::read_dir(&self.0).unwrap().map(|e| e.unwrap().file_name().to_string_lossy().into_owned()).collect();
        v.sort();
        v
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[test]
fn write_then_read() {
    let s = Scratch::new("read");
    let p = s.file("conns.json");
    write_atomic(&p, "{\"a\":1}").unwrap();
    assert_eq!(std::fs::read_to_string(&p).unwrap(), "{\"a\":1}");
    // empty is a valid file too
    let e = s.file("empty.json");
    write_atomic(&e, "").unwrap();
    assert_eq!(std::fs::read_to_string(&e).unwrap(), "");
}

#[test]
fn overwrite_replaces() {
    let s = Scratch::new("overwrite");
    let p = s.file("settings.json");
    write_atomic(&p, "a much longer first version of the file").unwrap();
    write_atomic(&p, "short").unwrap();
    // replaced whole, not written over the start of the old one
    assert_eq!(std::fs::read_to_string(&p).unwrap(), "short");
}

#[test]
fn no_temp_file_left_behind() {
    let s = Scratch::new("leftover");
    let p = s.file("workspace.json");
    write_atomic(&p, "one").unwrap();
    assert_eq!(s.names(), vec!["workspace.json".to_string()]);
    write_atomic(&p, "two").unwrap();
    assert_eq!(s.names(), vec!["workspace.json".to_string()]);
    assert!(!s.names().iter().any(|n| n.ends_with(".tmp")));
}

#[test]
fn a_file_without_extension_keeps_its_name() {
    let s = Scratch::new("noext");
    let p = s.file("history");
    write_atomic(&p, "x").unwrap();
    assert_eq!(std::fs::read_to_string(&p).unwrap(), "x");
    assert_eq!(s.names(), vec!["history".to_string()]);
}

#[test]
fn concurrent_writes_never_mix() {
    const THREADS: usize = 8;
    const ROUNDS: usize = 20;
    let s = Scratch::new("concurrent");
    let p = s.file("conns.json");
    // big enough that two writers into one shared temp file would interleave
    let contents: Vec<String> = (0..THREADS).map(|i| char::from(b'a' + i as u8).to_string().repeat(256 * 1024)).collect();
    for round in 0..ROUNDS {
        let barrier = Arc::new(Barrier::new(THREADS));
        let results: Vec<Result<(), String>> = std::thread::scope(|sc| {
            let handles: Vec<_> = contents
                .iter()
                .map(|c| {
                    let barrier = barrier.clone();
                    let p = &p;
                    sc.spawn(move || {
                        barrier.wait();
                        write_atomic(p, c)
                    })
                })
                .collect();
            handles.into_iter().map(|h| h.join().unwrap()).collect()
        });
        for (i, r) in results.iter().enumerate() {
            assert!(r.is_ok(), "round {round}, writer {i}: {r:?}");
        }
        let got = std::fs::read_to_string(&p).unwrap();
        assert!(contents.contains(&got), "round {round}: the file is not exactly one writer's contents (len {})", got.len());
        assert_eq!(s.names(), vec!["conns.json".to_string()], "round {round}: a temp file was left behind");
    }
}

// ---------- data_root: where drivers go (drivers.rs adds ypacapy/drivers) ----------

fn env_of(pairs: &[(&str, &str)]) -> impl Fn(&str) -> Option<OsString> {
    let map: std::collections::HashMap<String, OsString> = pairs.iter().map(|(k, v)| (k.to_string(), OsString::from(v))).collect();
    move |k| map.get(k).cloned()
}

/// data_root as drivers.rs uses it: with APP_DIR/drivers joined on
fn drivers_in(os: Os, env: impl Fn(&str) -> Option<OsString>) -> Option<PathBuf> {
    data_root(os, env).map(|r| r.join(APP_DIR).join("drivers"))
}

#[test]
fn data_root_per_os() {
    let home = [("HOME", "/Users/rina")];
    assert_eq!(drivers_in(Os::Mac, env_of(&home)), Some(PathBuf::from("/Users/rina/Library/Application Support/ypacapy/drivers")));
    assert_eq!(drivers_in(Os::Linux, env_of(&home)), Some(PathBuf::from("/Users/rina/.local/share/ypacapy/drivers")));
    assert_eq!(drivers_in(Os::Linux, env_of(&[("HOME", "/home/rina"), ("XDG_DATA_HOME", "/data/rina")])), Some(PathBuf::from("/data/rina/ypacapy/drivers")));
    assert_eq!(
        drivers_in(Os::Windows, env_of(&[("LOCALAPPDATA", "C:\\Users\\rina\\AppData\\Local")])),
        Some(PathBuf::from("C:\\Users\\rina\\AppData\\Local").join("ypacapy").join("drivers"))
    );
}

/// Unset, empty or relative variables don't count
#[test]
fn data_root_ignores_what_isnt_absolute() {
    assert_eq!(drivers_in(Os::Mac, env_of(&[])), None);
    assert_eq!(drivers_in(Os::Mac, env_of(&[("HOME", "")])), None);
    assert_eq!(drivers_in(Os::Mac, env_of(&[("HOME", "rina")])), None);
    // a relative XDG_DATA_HOME falls back to HOME
    assert_eq!(
        drivers_in(Os::Linux, env_of(&[("HOME", "/home/rina"), ("XDG_DATA_HOME", "data")])),
        Some(PathBuf::from("/home/rina/.local/share/ypacapy/drivers"))
    );
    assert_eq!(drivers_in(Os::Windows, env_of(&[("LOCALAPPDATA", "AppData\\Local")])), None);
}

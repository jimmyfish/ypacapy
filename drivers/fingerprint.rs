// A driver's id: a hash of its source, so nobody keeps a driver version by hand. The app's build script and the
// driver's own each `include!` this file and hash the same folders, so the app knows which driver it was built
// against and the driver says the same id in `--version`. Same source, same id: an app release that doesn't touch
// a driver keeps the one people have installed. Change a byte of it and the id moves, and the app downloads it once.
//
// Only what goes into the binary counts: Cargo.toml, Cargo.lock, build.rs and src/ of each folder. FNV-1a, not a
// cryptographic hash: it names a build, it doesn't protect one (the download's minisign signature does that).

/// The id of the driver built from `roots` (label, folder), 16 hex digits. Tells cargo to rerun when any of it changes.
#[allow(dead_code)]
fn driver_fingerprint(roots: &[(&str, &std::path::Path)]) -> String {
    fn walk(dir: &std::path::Path, out: &mut Vec<std::path::PathBuf>) {
        let Ok(rd) = std::fs::read_dir(dir) else { return };
        for e in rd.flatten() {
            let p = e.path();
            if p.is_dir() {
                walk(&p, out);
            } else {
                out.push(p);
            }
        }
    }
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut eat = |bytes: &[u8]| {
        for b in bytes {
            h ^= u64::from(*b);
            h = h.wrapping_mul(0x0100_0000_01b3);
        }
    };
    for (label, root) in roots {
        let mut files: Vec<std::path::PathBuf> = ["Cargo.toml", "Cargo.lock", "build.rs"].iter().map(|f| root.join(f)).filter(|p| p.is_file()).collect();
        walk(&root.join("src"), &mut files);
        // the same order and the same names on every computer: paths relative to the root, with forward slashes
        let mut named: Vec<(String, std::path::PathBuf)> =
            files.into_iter().map(|p| (p.strip_prefix(root).unwrap_or(&p).to_string_lossy().replace('\\', "/"), p)).collect();
        named.sort();
        println!("cargo:rerun-if-changed={}", root.join("src").display());
        for (name, path) in named {
            println!("cargo:rerun-if-changed={}", path.display());
            eat(label.as_bytes());
            eat(b"/");
            eat(name.as_bytes());
            eat(&[0]);
            eat(&std::fs::read(&path).unwrap_or_default());
            eat(&[0]);
        }
    }
    format!("{h:016x}")
}

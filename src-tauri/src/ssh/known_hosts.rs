//! ~/.ssh/known_hosts, the list terminal ssh keeps: read to check an SSH server's host key, appended to when the
//! person trusts one, and a host's lines removed the way `ssh-keygen -R` does when its key changed. The work is done on
//! text (lookup, append, remove), so the tests never touch the real file; the file wrappers at the end are thin.

use std::io::Write;
use std::path::PathBuf;

use base64::alphabet;
use base64::engine::general_purpose::{GeneralPurpose, GeneralPurposeConfig, STANDARD_NO_PAD};
use base64::engine::DecodePaddingMode;
use base64::Engine as _;
use hmac::{Hmac, KeyInit, Mac};
use sha2::{Digest, Sha256};

/// Standard base64 that takes it with or without the padding: OpenSSH pads, a pasted blob may not
const LENIENT: GeneralPurpose = GeneralPurpose::new(&alphabet::STANDARD, GeneralPurposeConfig::new().with_decode_padding_mode(DecodePaddingMode::Indifferent));

/// What known_hosts says about the key a server offered for host:port
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Lookup {
    /// a line for this name holds exactly this key
    Known,
    /// no line for this name holds a key of this type
    Unknown,
    /// a line for this name holds another key of the same type: the first such line (1-based) and its key
    Changed { line: u32, old_type: String, old_b64: String },
}

/// The name known_hosts files a server under: "host" for port 22, "[host]:port" otherwise (as ssh writes it)
pub fn host_pattern(host: &str, port: u16) -> String {
    if port == 22 {
        host.to_string()
    } else {
        format!("[{host}]:{port}")
    }
}

/// Whether one name of a line's comma list is `pattern`: plain (ssh lowercases host names, so case doesn't matter), or
/// hashed as |1|salt|hash, where hash is HMAC-SHA1 of the name keyed by the salt (HashKnownHosts yes)
fn names(entry: &str, pattern: &str) -> bool {
    let Some(hashed) = entry.strip_prefix("|1|") else {
        return entry.eq_ignore_ascii_case(pattern);
    };
    let Some((salt, hash)) = hashed.split_once('|') else {
        return false;
    };
    let (Ok(salt), Ok(hash)) = (LENIENT.decode(salt), LENIENT.decode(hash)) else {
        return false;
    };
    let Ok(mac) = Hmac::<sha1::Sha1>::new_from_slice(&salt) else {
        return false;
    };
    mac.chain_update(pattern.as_bytes()).verify_slice(&hash).is_ok()
}

/// A host-key line split into its names, key type and key; None for a comment, a blank line, a @marker line (a CA or
/// a revoked key, which ypacapy doesn't act on) or a line too short to be one
fn entry(line: &str) -> Option<(&str, &str, &str)> {
    let t = line.trim_start();
    if t.is_empty() || t.starts_with('#') || t.starts_with('@') {
        return None;
    }
    let mut parts = t.split_whitespace();
    Some((parts.next()?, parts.next()?, parts.next()?))
}

/// Checks the key a server offered (wire type "ssh-ed25519", base64 blob) against known_hosts' text. As OpenSSH does,
/// only keys of the same type are compared: a host saved with an RSA key that now offers ed25519 is new for ed25519,
/// not changed. A line holding this very key wins over another line of the same type that doesn't.
pub fn lookup(text: &str, host: &str, port: u16, key_type: &str, key_b64: &str) -> Lookup {
    let pattern = host_pattern(host, port);
    let mut changed = None;
    for (i, line) in text.lines().enumerate() {
        let Some((hosts, ty, b64)) = entry(line) else {
            continue;
        };
        if ty != key_type || !hosts.split(',').any(|h| names(h, &pattern)) {
            continue;
        }
        if b64 == key_b64 {
            return Lookup::Known;
        }
        changed.get_or_insert(Lookup::Changed { line: i as u32 + 1, old_type: ty.to_string(), old_b64: b64.to_string() });
    }
    changed.unwrap_or(Lookup::Unknown)
}

/// The first line for host:port, whatever its key type (hashed names count): its number (1-based), wire key type and
/// base64 key. What the SSH tab shows as the host key without dialing the server.
pub fn first_key(text: &str, host: &str, port: u16) -> Option<(u32, String, String)> {
    let pattern = host_pattern(host, port);
    text.lines().enumerate().find_map(|(i, line)| {
        let (hosts, ty, b64) = entry(line)?;
        hosts.split(',').any(|h| names(h, &pattern)).then(|| (i as u32 + 1, ty.to_string(), b64.to_string()))
    })
}

/// known_hosts' text with "{pattern} {key_type} {key_b64}" added as a line of its own, unhashed (so the person can
/// read what was trusted), as ssh would add it
pub fn append(text: &str, host: &str, port: u16, key_type: &str, key_b64: &str) -> String {
    let mut out = text.to_string();
    if !out.is_empty() && !out.ends_with('\n') {
        out.push('\n');
    }
    out.push_str(&format!("{} {key_type} {key_b64}\n", host_pattern(host, port)));
    out
}

/// known_hosts' text without host:port, as `ssh-keygen -R` leaves it: a line naming only it goes, a comma list loses
/// just that name, hashed names count. Comments and @marker lines stay as they are. Also how many names went.
pub fn remove(text: &str, host: &str, port: u16) -> (String, u32) {
    let pattern = host_pattern(host, port);
    let mut out = String::with_capacity(text.len());
    let mut removed = 0;
    for line in text.split_inclusive('\n') {
        let Some((hosts, _, _)) = entry(line) else {
            out.push_str(line);
            continue;
        };
        let kept: Vec<&str> = hosts.split(',').filter(|h| !names(h, &pattern)).collect();
        let gone = hosts.split(',').count() - kept.len();
        if gone == 0 {
            out.push_str(line);
            continue;
        }
        removed += gone as u32;
        if !kept.is_empty() {
            // the names are the line's first field: everything after them stays as written
            let start = line.len() - line.trim_start().len();
            out.push_str(&line[..start]);
            out.push_str(&kept.join(","));
            out.push_str(&line[start + hosts.len()..]);
        }
    }
    (out, removed)
}

/// OpenSSH's fingerprint of a key: "SHA256:" and the unpadded base64 of SHA-256 over the decoded blob, what
/// `ssh-keygen -l` and ssh's own trust question show
pub fn fingerprint(key_b64: &str) -> Result<String, String> {
    let blob = LENIENT.decode(key_b64.trim()).map_err(|e| format!("That key isn't valid base64: {e}"))?;
    Ok(format!("SHA256:{}", STANDARD_NO_PAD.encode(Sha256::digest(&blob))))
}

/// A wire key type as OpenSSH names it beside a fingerprint: "ED25519", "RSA", "ECDSA"
pub fn type_name(key_type: &str) -> String {
    match key_type {
        "ssh-ed25519" => "ED25519".into(),
        "ssh-rsa" => "RSA".into(),
        "ssh-dss" => "DSA".into(),
        "sk-ssh-ed25519@openssh.com" => "ED25519-SK".into(),
        "sk-ecdsa-sha2-nistp256@openssh.com" => "ECDSA-SK".into(),
        t if t.starts_with("ecdsa-sha2-") => "ECDSA".into(),
        t => t.to_ascii_uppercase(),
    }
}

// ---------- the file ----------

/// ~/.ssh/known_hosts
fn path() -> PathBuf {
    crate::paths::expand_tilde("~/.ssh/known_hosts")
}

/// known_hosts' text; a file that isn't there yet is empty
pub fn read() -> Result<String, String> {
    match std::fs::read_to_string(path()) {
        Ok(t) => Ok(t),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(String::new()),
        Err(e) => Err(format!("Couldn't read ~/.ssh/known_hosts: {e}")),
    }
}

/// Opens known_hosts to append, making ~/.ssh (0700) and the file (0600) as ssh would when they aren't there. An
/// existing file is appended in place, so its mode stays and a symlinked one (dotfiles) stays a symlink.
fn open_append() -> Result<std::fs::File, String> {
    let path = path();
    if let Some(dir) = path.parent().filter(|d| !d.exists()) {
        let mut b = std::fs::DirBuilder::new();
        b.recursive(true);
        #[cfg(unix)]
        std::os::unix::fs::DirBuilderExt::mode(&mut b, 0o700);
        b.create(dir).map_err(|e| format!("Couldn't create ~/.ssh: {e}"))?;
    }
    let mut o = std::fs::OpenOptions::new();
    o.create(true).append(true);
    #[cfg(unix)]
    std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
    o.open(&path).map_err(|e| format!("Couldn't write ~/.ssh/known_hosts: {e}"))
}

/// Writes `contents` to `path` via a temp file in the same directory (0600 on unix, preserving existing permissions)
/// and renames it into place, so a crash or concurrent reader never sees a truncated file. Follows symlinks so a
/// symlinked known_hosts (dotfiles) stays a symlink.
fn write_atomic_file(path: &std::path::Path, contents: &[u8]) -> Result<(), std::io::Error> {
    use std::sync::atomic::{AtomicU64, Ordering};
    static WRITES: AtomicU64 = AtomicU64::new(0);
    let target = std::fs::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    let perms = std::fs::metadata(&target).ok().map(|m| m.permissions());
    let name = target.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "known_hosts".into());
    let tmp = target.with_file_name(format!(".{name}.{}.{}.tmp", std::process::id(), WRITES.fetch_add(1, Ordering::Relaxed)));
    let write = (|| -> Result<(), std::io::Error> {
        let mut o = std::fs::OpenOptions::new();
        o.write(true).create_new(true);
        #[cfg(unix)]
        std::os::unix::fs::OpenOptionsExt::mode(&mut o, 0o600);
        let mut f = o.open(&tmp)?;
        f.write_all(contents)?;
        f.sync_all()?;
        if let Some(p) = perms {
            let _ = std::fs::set_permissions(&tmp, p);
        }
        drop(f);
        std::fs::rename(&tmp, &target)?;
        Ok(())
    })();
    if write.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    write
}

/// Trust: adds host:port's key to known_hosts. Appended, not rewritten, so a terminal ssh writing at the same time
/// loses nothing.
pub fn trust(host: &str, port: u16, key_type: &str, key_b64: &str) -> Result<(), String> {
    let text = read()?;
    let line = append("", host, port, key_type, key_b64);
    let line = if text.is_empty() || text.ends_with('\n') { line } else { format!("\n{line}") };
    open_append()?.write_all(line.as_bytes()).map_err(|e| format!("Couldn't write ~/.ssh/known_hosts: {e}"))
}

/// Remove the old key: copies known_hosts to known_hosts.old (as ssh-keygen -R does), then atomically writes it back
/// without host:port. How many names went; nothing is written when none did.
pub fn forget(host: &str, port: u16) -> Result<u32, String> {
    let text = read()?;
    let (left, removed) = remove(&text, host, port);
    if removed == 0 {
        return Ok(0);
    }
    let p = path();
    let old = p.with_file_name("known_hosts.old");
    std::fs::copy(&p, &old).map_err(|e| format!("Couldn't copy ~/.ssh/known_hosts to known_hosts.old, so nothing was removed: {e}"))?;
    write_atomic_file(&p, left.as_bytes()).map_err(|e| format!("Couldn't write ~/.ssh/known_hosts (known_hosts.old has it as it was): {e}"))?;
    Ok(removed)
}

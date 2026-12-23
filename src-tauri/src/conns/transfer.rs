//! Export and Import of connections: a .ypacapy file. Its settings are readable JSON, so Import lists them before
//! anything is unlocked; the passwords go in only when the export is locked with a passphrase of its own (not the app
//! passphrase, and never kept): Argon2id turns it into a key, AES-256-GCM locks the keychain items with it, and the
//! connections' exact text is bound into the lock, so a file changed by hand won't open.

use std::collections::BTreeMap;
use std::path::Path;

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use argon2::{Algorithm, Argon2, Params, Version};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine as _;
use futures_util::{StreamExt, TryStreamExt};
use serde::{Deserialize, Serialize};
use serde_json::value::RawValue;
use tauri::State;

use super::commands::{clean_group, copy_name};
use super::file::{change, hold, load, ConnLock};
use super::model::{new_id, now_ms};
use super::Conn;
use crate::keychain;
use crate::paths::{expand_tilde, write_atomic};

/// The file's format. A file with a bigger one is from a newer ypacapy: it says so and imports nothing.
pub const FORMAT: u32 = 1;

/// Argon2id's costs: memory in KiB, passes, lanes
#[derive(Clone, Copy, Debug)]
pub struct Kdf {
    pub m: u32,
    pub t: u32,
    pub p: u32,
}

/// What an export uses: 64 MiB, 3 passes, 1 lane (OWASP's Argon2id floor is 19 MiB, 2 passes)
pub const KDF: Kdf = Kdf { m: 65536, t: 3, p: 1 };

/// The most a file may ask Argon2id for. A file's own costs are read back to open it, so a crafted one can't make the
/// app spend gigabytes or minutes: past these the lock simply doesn't open.
const MAX_KDF: Kdf = Kdf { m: 1_048_576, t: 10, p: 16 };

const WRONG: &str = "That passphrase doesn't open this file.";

/// A connection's keychain items, as bytes: the password, DynamoDB's session token, the SSH tunnel's secret
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct SecretSet {
    pub password: Option<Vec<u8>>,
    pub session: Option<Vec<u8>>,
    pub ssh: Option<Vec<u8>>,
}

/// Each connection's keychain items, by its id in the file
pub type Secrets = BTreeMap<String, SecretSet>;

/// One connection's items in the locked text, each base64 and only when the item exists
#[derive(Serialize, Deserialize, Default)]
struct SecretText {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    password: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    session: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    ssh: Option<String>,
}

/// The lock as the file holds it: Argon2id's costs and salt, AES-256-GCM's nonce, and the locked text
#[derive(Serialize, Deserialize)]
struct Lock {
    kdf: String,
    m: u32,
    t: u32,
    p: u32,
    salt: String,
    nonce: String,
    data: String,
}

#[derive(Serialize)]
struct FileOut<'a> {
    ypacapy: &'static str,
    format: u32,
    app: &'a str,
    exported: i64,
    connections: &'a RawValue,
    secrets: Option<Lock>,
}

/// A file as read, before anything in it is trusted. The connections and the lock stay raw text: the connections'
/// exact bytes are what the lock is bound to, and a newer format may shape either one differently.
#[derive(Deserialize)]
struct FileIn {
    ypacapy: String,
    format: u64,
    #[serde(default)]
    app: String,
    #[serde(default)]
    exported: i64,
    connections: Box<RawValue>,
    #[serde(default)]
    secrets: Option<Box<RawValue>>,
}

/// The key Argon2id makes from a passphrase; None for costs it refuses
fn key(passphrase: &str, salt: &[u8], kdf: Kdf) -> Option<[u8; 32]> {
    let params = Params::new(kdf.m, kdf.t, kdf.p, Some(32)).ok()?;
    let mut out = [0u8; 32];
    Argon2::new(Algorithm::Argon2id, Version::V0x13, params).hash_password_into(passphrase.as_bytes(), salt, &mut out).ok()?;
    Some(out)
}

fn random<const N: usize>() -> Result<[u8; N], String> {
    let mut b = [0u8; N];
    getrandom::fill(&mut b).map_err(|e| format!("no random source: {e}"))?;
    Ok(b)
}

/// The file's text. secrets: None writes "secrets": null; Some((secrets, passphrase)) locks them with kdf, under a
/// fresh salt and nonce each time.
pub fn write_file(conns: &[Conn], secrets: Option<(&Secrets, &str)>, kdf: Kdf, app: &str, now_ms: i64) -> Result<String, String> {
    // indented as the pretty printer indents a field's value one level down (a JSON string never holds a raw newline),
    // so the file reads as one pretty document and the lock is bound to exactly the text it shows
    let text = serde_json::to_string_pretty(conns).map_err(|e| e.to_string())?.replace('\n', "\n  ");
    let connections = RawValue::from_string(text).map_err(|e| e.to_string())?;
    let secrets = match secrets {
        None => None,
        Some((secrets, passphrase)) => {
            let b64 = |s: &Option<Vec<u8>>| s.as_ref().map(|s| B64.encode(s));
            let plain: BTreeMap<&str, SecretText> =
                secrets.iter().map(|(id, s)| (id.as_str(), SecretText { password: b64(&s.password), session: b64(&s.session), ssh: b64(&s.ssh) })).collect();
            let plain = serde_json::to_vec(&plain).map_err(|e| e.to_string())?;
            let (salt, nonce) = (random::<16>()?, random::<12>()?);
            let key = key(passphrase, &salt, kdf).ok_or("Could not make the file's key.")?;
            let cipher = Aes256Gcm::new_from_slice(&key).map_err(|e| e.to_string())?;
            let data = cipher
                .encrypt(&Nonce::from(nonce), Payload { msg: &plain, aad: connections.get().as_bytes() })
                .map_err(|_| "Could not lock the passwords.".to_string())?;
            let (m, t, p) = (kdf.m, kdf.t, kdf.p);
            Some(Lock { kdf: "argon2id".into(), m, t, p, salt: B64.encode(salt), nonce: B64.encode(nonce), data: B64.encode(data) })
        }
    };
    let file = FileOut { ypacapy: "connections", format: FORMAT, app, exported: now_ms, connections: &connections, secrets };
    serde_json::to_string_pretty(&file).map_err(|e| e.to_string())
}

/// What a file turned out to be
#[derive(Debug)]
pub enum Read {
    Ok(Parsed),
    /// not JSON, not a connections file, or connections that don't read
    Bad,
    /// from a newer ypacapy (its version)
    Newer {
        app: String,
    },
}

/// A connections file read
#[derive(Debug)]
pub struct Parsed {
    /// the version of ypacapy that wrote it
    pub app: String,
    /// ms since the epoch
    pub exported: i64,
    pub conns: Vec<Conn>,
    /// it carries passwords, locked
    pub locked: bool,
    /// the connections' text as the file has it, which the lock is bound to
    raw: String,
    /// None when it is locked but the lock doesn't read: it never opens, and the settings still import
    lock: Option<Lock>,
}

impl std::fmt::Debug for Lock {
    // never the salt or the locked text
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Lock({}, m={}, t={}, p={})", self.kdf, self.m, self.t, self.p)
    }
}

pub fn read_file(text: &str) -> Read {
    let Ok(file) = serde_json::from_str::<FileIn>(text) else { return Read::Bad };
    if file.ypacapy != "connections" {
        return Read::Bad;
    }
    if file.format > u64::from(FORMAT) {
        return Read::Newer { app: file.app };
    }
    let Ok(conns) = serde_json::from_str::<Vec<Conn>>(file.connections.get()) else { return Read::Bad };
    let lock = file.secrets.as_ref().and_then(|s| serde_json::from_str::<Lock>(s.get()).ok());
    Read::Ok(Parsed { app: file.app, exported: file.exported, conns, locked: file.secrets.is_some(), raw: file.connections.get().to_string(), lock })
}

impl Parsed {
    /// The passwords the file carries, by connection id: Ok(empty) when it isn't locked. A wrong passphrase, a file
    /// changed since it was written, and costs past MAX_KDF all say the passphrase doesn't open it.
    pub fn unlock(&self, passphrase: &str) -> Result<Secrets, String> {
        if !self.locked {
            return Ok(Secrets::new());
        }
        self.open(passphrase).ok_or_else(|| WRONG.to_string())
    }

    fn open(&self, passphrase: &str) -> Option<Secrets> {
        let lock = self.lock.as_ref()?;
        let kdf = Kdf { m: lock.m, t: lock.t, p: lock.p };
        let bounded = |n: u32, max: u32| n > 0 && n <= max;
        if lock.kdf != "argon2id" || !bounded(kdf.m, MAX_KDF.m) || !bounded(kdf.t, MAX_KDF.t) || !bounded(kdf.p, MAX_KDF.p) {
            return None;
        }
        let salt = B64.decode(&lock.salt).ok()?;
        let nonce: [u8; 12] = B64.decode(&lock.nonce).ok()?.try_into().ok()?;
        let data = B64.decode(&lock.data).ok()?;
        let key = key(passphrase, &salt, kdf)?;
        let cipher = Aes256Gcm::new_from_slice(&key).ok()?;
        let plain = cipher.decrypt(&Nonce::from(nonce), Payload { msg: &data, aad: self.raw.as_bytes() }).ok()?;
        let text: BTreeMap<String, SecretText> = serde_json::from_slice(&plain).ok()?;
        // Some(None) for an item that isn't there, None for one that doesn't decode
        let bytes = |s: Option<String>| match s {
            None => Some(None),
            Some(s) => B64.decode(s).ok().map(Some),
        };
        text.into_iter().map(|(id, s)| Some((id, SecretSet { password: bytes(s.password)?, session: bytes(s.session)?, ssh: bytes(s.ssh)? }))).collect()
    }
}

/// Whether two connections reach the same thing: the same engine, and each engine's own target fields (file for
/// SQLite/DuckDB; endpoint, region, profile and user for DynamoDB; cloud_id for Elastic/OpenSearch Cloud; TNS
/// descriptor for Oracle; named instance for SQL Server; else host, port, database and user). Import calls one like
/// that a duplicate.
pub fn same_target(a: &Conn, b: &Conn) -> bool {
    if a.engine != b.engine {
        return false;
    }
    if a.engine.file_based() {
        return a.file == b.file;
    }
    match a.engine {
        super::Engine::Dynamodb => a.endpoint == b.endpoint && a.region == b.region && a.aws_profile == b.aws_profile && a.user == b.user,
        super::Engine::Elasticsearch | super::Engine::Opensearch if a.cloud_id.is_some() || b.cloud_id.is_some() => {
            a.cloud_id == b.cloud_id && a.user == b.user
        }
        super::Engine::Oracle if a.descriptor.is_some() || b.descriptor.is_some() => a.descriptor == b.descriptor && a.user == b.user,
        super::Engine::Mssql => a.host == b.host && a.port == b.port && a.instance == b.instance && a.database == b.database && a.user == b.user,
        _ => a.host == b.host && a.port == b.port && a.database == b.database && a.user == b.user,
    }
}

/// One connection of a file, as Import lists it
#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ImportRow {
    pub conn: Conn,
    /// the name of the Home connection it duplicates (same_target): left unticked
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub dupe_of: Option<String>,
    /// the paths it names that aren't on this Mac (the database file, the SSH key, a CA or client certificate)
    pub missing: Vec<String>,
    /// its group isn't on Home yet: importing it makes the group
    pub new_group: bool,
}

/// One row per file connection, in file order.
pub fn plan(file: &[Conn], home: &[Conn], exists: &dyn Fn(&str) -> bool) -> Vec<ImportRow> {
    file.iter()
        .map(|c| {
            let paths = [&c.file, &c.ssh.as_ref().and_then(|s| s.key_file.clone()), &c.ssl_ca, &c.tls_cert, &c.tls_key];
            let missing = paths.into_iter().flatten().filter(|p| !p.trim().is_empty() && !exists(p)).cloned().collect();
            let group = clean_group(c.group.clone());
            ImportRow {
                conn: c.clone(),
                dupe_of: home.iter().find(|h| same_target(c, h)).map(|h| h.name.clone()),
                missing,
                new_group: group.is_some() && !home.iter().any(|h| h.group == group),
            }
        })
        .collect()
}

/// Which keychain items a connection has (the export dialog's key next to each one)
#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SecretFlags {
    pub id: String,
    pub password: bool,
    pub ssh: bool,
    pub session: bool,
}

/// An export written
#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ExportDone {
    pub count: u32,
    /// keychain items locked into the file
    pub secrets: u32,
}

/// A file picked for Import, read: its rows, or why there are none. hasPassphrase: the app passphrase is set on this
/// Mac (a Strict connection without one asks for it at its first write).
#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum FileRead {
    Ok { app: String, exported: i64, locked: bool, rows: Vec<ImportRow>, has_passphrase: bool },
    Bad,
    Newer { app: String },
}

/// A connection's passwords in an unlocked file: the password itself, for the eye, and whether the others are there
#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct UnlockedSecret {
    pub id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub password: Option<String>,
    pub ssh: bool,
    pub session: bool,
}

/// A connection ticked for Import
#[derive(Serialize, Deserialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ImportPick {
    /// the connection's id in the file
    pub id: String,
    /// a Review edited it: this goes in place of the file's (its id is ignored)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub conn: Option<Conn>,
    /// typed in its Review, in place of the file's; empty = none
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub password: Option<String>,
    /// the SSH key passphrase or SSH password typed in its Review; empty = none
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub ssh_secret: Option<String>,
    /// DynamoDB's session token typed in its Review; empty = none
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub session_token: Option<String>,
}

/// An import done: how many came in, and the names they got
#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ImportDone {
    pub imported: u32,
    pub names: Vec<String>,
}

/// A connections file is a few KB; anything this big isn't one
const MAX_FILE: u64 = 32 << 20;

/// The text at `path`. Text that isn't UTF-8, or a file far too big to be one, comes back empty, which read_file
/// calls Bad.
fn file_text(path: &str) -> Result<String, String> {
    let p = Path::new(path);
    let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.to_string());
    let len = std::fs::metadata(p).map_err(|e| format!("Could not read {name}: {e}"))?.len();
    if len > MAX_FILE {
        return Ok(String::new());
    }
    let bytes = std::fs::read(p).map_err(|e| format!("Could not read {name}: {e}"))?;
    Ok(String::from_utf8(bytes).unwrap_or_default())
}

/// The file at `path`, read; Err when it isn't one Import can take
fn parsed_at(path: &str) -> Result<Parsed, String> {
    match read_file(&file_text(path)?) {
        Read::Ok(p) => Ok(p),
        Read::Bad => Err("This isn't a ypacapy connections file.".into()),
        Read::Newer { app } => Err(format!("This file is from a newer ypacapy ({app}). Update ypacapy to import it.")),
    }
}

/// `unlock` off the async runtime: Argon2id takes a moment and 64 MiB. The file comes back with the result.
async fn unlock_off(parsed: Parsed, passphrase: String) -> Result<(Parsed, Secrets), String> {
    let (parsed, secrets) = tokio::task::spawn_blocking(move || {
        let s = parsed.unlock(&passphrase);
        (parsed, s)
    })
    .await
    .map_err(|e| e.to_string())?;
    Ok((parsed, secrets?))
}

/// The keychain items a connection has, read the way connecting reads them
async fn secrets_of(id: &str) -> Result<SecretSet, String> {
    let [password, session, ssh] = keychain::secret_accounts(id);
    let (password, session, ssh) = tokio::try_join!(keychain::get(&password), keychain::get(&session), keychain::get(&ssh))?;
    Ok(SecretSet { password, session, ssh })
}

/// Export's dialog: which keychain items each connection has
#[tauri::command]
pub async fn connection_secrets(ids: Vec<String>) -> Result<Vec<SecretFlags>, String> {
    futures_util::stream::iter(ids)
        .map(|id| async move {
            let s = secrets_of(&id).await?;
            Ok::<_, String>(SecretFlags { password: s.password.is_some(), ssh: s.ssh.is_some(), session: s.session.is_some(), id })
        })
        .buffered(8)
        .try_collect()
        .await
}

/// Writes the connections ticked to `path`, in Home's order. With a passphrase their keychain items go in too, locked
/// with it; without one no secret leaves the keychain. The file is written whole or not at all.
#[tauri::command]
pub async fn export_connections(ids: Vec<String>, passphrase: Option<String>, path: String) -> Result<ExportDone, String> {
    if ids.is_empty() {
        return Err("Tick at least one connection to export.".into());
    }
    let conns: Vec<Conn> = load()?.into_iter().filter(|c| ids.contains(&c.id)).collect();
    if conns.is_empty() {
        return Err("Those connections aren't on Home anymore.".into());
    }
    let passphrase = passphrase.filter(|p| !p.is_empty());
    let mut secrets = Secrets::new();
    if passphrase.is_some() {
        let conn_ids: Vec<String> = conns.iter().map(|c| c.id.clone()).collect();
        let fetched: Vec<(String, SecretSet)> = futures_util::stream::iter(conn_ids)
            .map(|id| async move {
                let s = secrets_of(&id).await?;
                Ok::<_, String>((id, s))
            })
            .buffered(8)
            .try_collect()
            .await?;
        for (id, s) in fetched {
            if s != SecretSet::default() {
                secrets.insert(id, s);
            }
        }
    }
    let items = secrets.values().map(|s| [&s.password, &s.session, &s.ssh].into_iter().flatten().count()).sum::<usize>();
    let count = conns.len();
    tokio::task::spawn_blocking(move || {
        // nothing to lock: a passphrase would only be asked for at Import to open nothing
        let lock = passphrase.as_deref().filter(|_| !secrets.is_empty()).map(|p| (&secrets, p));
        let text = write_file(&conns, lock, KDF, env!("CARGO_PKG_VERSION"), now_ms())?;
        write_atomic(Path::new(&path), &text)
    })
    .await
    .map_err(|e| e.to_string())??;
    Ok(ExportDone { count: count as u32, secrets: items as u32 })
}

/// Import's list: what the file holds, each connection checked against Home and this Mac's files
#[tauri::command]
pub async fn read_connections_file(path: String) -> Result<FileRead, String> {
    let parsed = match read_file(&file_text(&path)?) {
        Read::Ok(p) => p,
        Read::Bad => return Ok(FileRead::Bad),
        Read::Newer { app } => return Ok(FileRead::Newer { app }),
    };
    let rows = plan(&parsed.conns, &load()?, &|p| expand_tilde(p).exists());
    // only for what Strict says, so a keychain that can't be read doesn't stop the list
    let has_passphrase = keychain::has_passphrase().await.unwrap_or(false);
    Ok(FileRead::Ok { app: parsed.app, exported: parsed.exported, locked: parsed.locked, rows, has_passphrase })
}

/// The file's passwords, opened with its passphrase: one entry per connection that has any, in file order
#[tauri::command]
pub async fn unlock_connections_file(path: String, passphrase: String) -> Result<Vec<UnlockedSecret>, String> {
    let (parsed, mut secrets) = unlock_off(parsed_at(&path)?, passphrase).await?;
    let out = parsed.conns.iter().filter_map(|c| {
        let s = secrets.remove(&c.id).filter(|s| *s != SecretSet::default())?;
        Some(UnlockedSecret {
            id: c.id.clone(),
            password: s.password.map(|p| String::from_utf8_lossy(&p).into_owned()),
            ssh: s.ssh.is_some(),
            session: s.session.is_some(),
        })
    });
    Ok(out.collect())
}

/// Adds the connections picked from the file to Home, each under a new id, in pick order. Nothing on Home changes: one
/// that duplicates a connection (on Home, or picked before it) gets the name Duplicate gives. Its passwords go to the
/// keychain first, then the file takes them all in one write; when that write fails, every item written goes again.
/// A Strict connection stays Strict on a Mac without the app passphrase: it asks for one at its first write.
#[tauri::command]
pub async fn import_connections(path: String, picks: Vec<ImportPick>, passphrase: Option<String>, lock: State<'_, ConnLock>) -> Result<ImportDone, String> {
    let parsed = parsed_at(&path)?;
    let (parsed, secrets) = match passphrase {
        Some(p) => unlock_off(parsed, p).await?,
        None => (parsed, Secrets::new()),
    };
    // held across the keychain writes and the file, as Save holds it
    let held = hold(&lock).await;
    let home = load()?;
    let mut added: Vec<Conn> = vec![];
    let mut items: Vec<(String, Vec<u8>)> = vec![];
    for pick in picks {
        let Some(from_file) = parsed.conns.iter().find(|c| c.id == pick.id) else { continue };
        let mut c = pick.conn.unwrap_or_else(|| from_file.clone());
        c.name = c.name.trim().to_string();
        if c.name.is_empty() {
            c.name = from_file.name.clone();
        }
        let dupe = home.iter().chain(&added).any(|h| same_target(&c, h));
        if dupe {
            let all: Vec<Conn> = home.iter().chain(&added).cloned().collect();
            c.name = copy_name(&c.name, &all);
        }
        let c = Conn { id: new_id(), created_at: Some(now_ms()), last_opened: None, group: clean_group(c.group.take()), ..c };
        let file = secrets.get(&pick.id).cloned().unwrap_or_default();
        let typed = |t: Option<String>, file: Option<Vec<u8>>| match t {
            Some(t) => Some(t.into_bytes()).filter(|t| !t.is_empty()),
            None => file,
        };
        let [password, session, ssh] = keychain::secret_accounts(&c.id);
        let theirs =
            [(password, typed(pick.password, file.password)), (session, typed(pick.session_token, file.session)), (ssh, typed(pick.ssh_secret, file.ssh))];
        items.extend(theirs.into_iter().filter_map(|(account, s)| Some((account, s?))));
        added.push(c);
    }
    let names: Vec<String> = added.iter().map(|c| c.name.clone()).collect();
    if added.is_empty() {
        return Ok(ImportDone { imported: 0, names });
    }
    let mut written = vec![];
    let mut stored = Ok(());
    for (account, secret) in &items {
        // counted before it's written: a write that fails part way may still have left the item
        written.push(account);
        stored = keychain::set(account, secret).await;
        if stored.is_err() {
            break;
        }
    }
    let count = added.len() as u32;
    let stored = stored.and_then(|()| {
        change(&held, |all| {
            all.extend(added);
            Ok(())
        })
    });
    if let Err(e) = stored {
        // none of these connections were listed, so none of their secrets may linger
        for account in written {
            let _ = keychain::delete(account).await;
        }
        return Err(e);
    }
    Ok(ImportDone { imported: count, names })
}

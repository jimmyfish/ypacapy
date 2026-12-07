//! connections.toml: every connection on this Mac, without passwords (those are in the keychain).

use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::State;

use crate::keychain;
use crate::paths::{config_dir, write_atomic};

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Hash)]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Postgres,
    Mysql,
    /// MySQL's wire protocol, so the same sqlx driver and the same catalog reads; its own name and glyph
    Mariadb,
    Sqlite,
    Mongo,
    Redis,
    Elasticsearch,
    Opensearch,
    Mssql,
    Qdrant,
    /// PostgreSQL's wire protocol, so the same sqlx driver; its own catalog reads, cancel and errors
    Cockroach,
    /// Over ClickHouse's HTTP interface (8123, or 8443 with TLS): its own module, not a sqlx pool
    Clickhouse,
    /// CQL's native protocol (9042) through the scylla driver: its own module, not a sqlx pool
    Cassandra,
    /// A .duckdb file on this Mac, opened in-process through the bundled duckdb crate: its own module
    Duckdb,
}

impl Engine {
    pub fn label(self) -> &'static str {
        match self {
            Engine::Postgres => "PostgreSQL",
            Engine::Mysql => "MySQL",
            Engine::Mariadb => "MariaDB",
            Engine::Sqlite => "SQLite",
            Engine::Mongo => "MongoDB",
            Engine::Redis => "Redis",
            Engine::Elasticsearch => "Elasticsearch",
            Engine::Opensearch => "OpenSearch",
            Engine::Mssql => "SQL Server",
            Engine::Qdrant => "Qdrant",
            Engine::Cockroach => "CockroachDB",
            Engine::Clickhouse => "ClickHouse",
            Engine::Cassandra => "Cassandra",
            Engine::Duckdb => "DuckDB",
        }
    }
    /// A database file on this Mac, not a server: SQLite and DuckDB
    pub fn file_based(self) -> bool {
        match self {
            Engine::Sqlite | Engine::Duckdb => true,
            Engine::Postgres | Engine::Mysql | Engine::Mariadb | Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Mssql | Engine::Qdrant | Engine::Cockroach | Engine::Clickhouse | Engine::Cassandra => false,
        }
    }
    /// Runs SQL (CQL too) that the write guard classifies by statement: its kinds are guard::STATEMENTS
    pub fn is_sql(self) -> bool {
        match self {
            Engine::Postgres | Engine::Mysql | Engine::Mariadb | Engine::Sqlite | Engine::Mssql | Engine::Cockroach | Engine::Clickhouse | Engine::Cassandra | Engine::Duckdb => true,
            Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Qdrant => false,
        }
    }
    /// MySQL's wire protocol and SQL: MySQL itself, and MariaDB on the same driver
    pub fn my(self) -> bool {
        matches!(self, Engine::Mysql | Engine::Mariadb)
    }
    /// The engines on a sqlx pool (db.rs); None for the ones with a module of their own
    pub fn sqlx(self) -> Option<Sqlx> {
        match self {
            Engine::Postgres => Some(Sqlx::Postgres),
            Engine::Mysql | Engine::Mariadb => Some(Sqlx::Mysql),
            Engine::Sqlite => Some(Sqlx::Sqlite),
            Engine::Cockroach => Some(Sqlx::Cockroach),
            Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Mssql | Engine::Qdrant | Engine::Clickhouse | Engine::Cassandra | Engine::Duckdb => None,
        }
    }
    /// The port a connection without one goes to (ClickHouse with TLS: 8443, clickhouse.rs). SQLite and DuckDB have none;
    /// SQL Server's tiberius defaults to 1433 itself, or asks SQL Server Browser for a named instance.
    pub fn default_port(self) -> u16 {
        match self {
            Engine::Postgres | Engine::Sqlite | Engine::Duckdb => 5432,
            Engine::Mysql | Engine::Mariadb => 3306,
            Engine::Mongo => 27017,
            Engine::Redis => 6379,
            Engine::Elasticsearch | Engine::Opensearch => 9200,
            Engine::Mssql => 1433,
            Engine::Qdrant => 6333,
            Engine::Cockroach => 26257,
            Engine::Clickhouse => 8123,
            Engine::Cassandra => 9042,
        }
    }
}

/// An engine on a sqlx pool: what db.rs's catalog reads and runs match on
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sqlx {
    Postgres,
    Mysql,
    Sqlite,
    /// on sqlx's PostgreSQL driver; where its catalog or behaviour differs, it has an arm of its own
    Cockroach,
}

impl Sqlx {
    /// PostgreSQL's wire protocol: $1 binds, the pg_catalog tables, PgDatabaseError
    pub fn pg(self) -> bool {
        matches!(self, Sqlx::Postgres | Sqlx::Cockroach)
    }
}

impl From<Sqlx> for Engine {
    fn from(k: Sqlx) -> Engine {
        match k {
            Sqlx::Postgres => Engine::Postgres,
            Sqlx::Mysql => Engine::Mysql,
            Sqlx::Sqlite => Engine::Sqlite,
            Sqlx::Cockroach => Engine::Cockroach,
        }
    }
}

/// Elasticsearch and OpenSearch: how ypacapy signs in. Missing = basic (a user and password), or none without a user.
/// Qdrant: key (sent as api-key) or none; missing = key when one is in the keychain.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum SearchAuth {
    Basic,
    /// an API key, as Elasticsearch gives it encoded (base64 of id:key); kept in the keychain like a password
    Key,
    None,
}

/// A connection's TLS: off, on, or on without checking the certificate. What missing means is each engine's own:
/// MongoDB on for an SRV record (Atlas requires it), else off; Redis and Elasticsearch off; SQL Server (Encrypt) on,
/// and its off still encrypts the sign-in.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum TlsMode {
    Off,
    On,
    /// on, without checking the server's certificate or host name
    Insecure,
}

/// Cassandra: the consistency level of every request, as CQL names it. Missing = LocalOne.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Consistency {
    #[default]
    LocalOne,
    LocalQuorum,
    One,
    Quorum,
    All,
}

/// A connection's security level, picked in its Options or the tabs bar. None runs every statement;
/// Low asks to confirm the statements in `protect`; Strict asks for the passphrase for them (or Touch ID
/// when the connection allows it) and needs a passphrase set. A connection that never had one is None,
/// the same as DEFAULT_LEVEL in src/types.ts.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "lowercase")]
pub enum SecurityLevel {
    #[default]
    None,
    Low,
    Strict,
}

/// connections.toml before security levels: the write guard. Read once by load(), never written.
#[derive(Deserialize, Clone, Copy, PartialEq, Eq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum LegacyGuard {
    Run,
    Confirm,
    Verify,
}

/// SSL for PostgreSQL and MySQL, named as libpq names it. Missing = prefer.
#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Default)]
#[serde(rename_all = "kebab-case")]
pub enum SslMode {
    Disable,
    #[default]
    Prefer,
    Require,
    VerifyCa,
    VerifyFull,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Conn {
    pub id: String,
    pub name: String,
    pub engine: Engine,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub port: Option<u16>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub database: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub user: Option<String>,
    /// SQLite: the database file, opened in place
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub file: Option<String>,
    /// 1..8, the tile colour (src/lib/connColors.ts)
    #[serde(default = "one")]
    pub color: u8,
    /// Home groups connections under this name; missing = ungrouped
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub group: Option<String>,
    /// Home shows it in Pinned, above every group, whatever group it's in
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub pinned: bool,
    #[serde(default)]
    pub level: SecurityLevel,
    /// Before security levels: the write guard and Protect with passphrase. load() turns them into
    /// `level` and drops them; never written.
    #[serde(default, skip_serializing)]
    pub guard: Option<LegacyGuard>,
    #[serde(default, skip_serializing)]
    pub pass_protect: bool,
    /// Low and Strict: the statements they ask about; missing = every kind
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub protect: Option<Vec<String>>,
    /// Strict: Touch ID may stand in for the passphrase
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub touch_id: bool,
    /// Strict: seconds this connection stays unlocked after the passphrase; missing or 0 asks every time
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unlock_window: Option<u32>,
    /// Options tab. Each one missing = the value in Settings.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub row_limit: Option<u32>,
    /// seconds
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub statement_timeout: Option<u32>,
    /// SSL tab (PostgreSQL and MySQL)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ssl_mode: Option<SslMode>,
    /// CA certificate file, for verify-ca and verify-full
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ssl_ca: Option<String>,
    /// Advanced tab. PostgreSQL application_name; missing = "ypacapy"
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_name: Option<String>,
    /// seconds to wait for a connection; missing = 15
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub connect_timeout: Option<u32>,
    /// missing = Settings > Queries > Connection heartbeat
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub heartbeat: Option<bool>,
    /// missing = Settings > Queries > Keep query history; false keeps this connection's runs out of history
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub keep_history: Option<bool>,
    /// SQL: warn before a query that can return more than 100 rows (guard::Warning::BigLimit);
    /// missing = Settings > Security > Warnings (on by default)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warn_big_limit: Option<bool>,
    /// SQL: warn before an UPDATE without WHERE (guard::Warning::UpdateAll); missing = Settings > Security > Warnings
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub warn_update_all: Option<bool>,
    /// MongoDB: the database the user is defined in; missing = admin
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth_source: Option<String>,
    /// MongoDB: host is a DNS seed list name (mongodb+srv), so there is no port
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub srv: bool,
    /// TLS for the engines that aren't on a sqlx pool (MongoDB, Redis, SQL Server, the HTTP engines, Cassandra); the
    /// CA file is ssl_ca. Redis: on is rediss://. ClickHouse: on moves the default port to 8443.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls: Option<TlsMode>,
    /// MongoDB: a PEM file with the client certificate and its key, for X.509 sign-in. Redis: the same file,
    /// when the server asks for a client certificate. CockroachDB: the client certificate (client.<user>.crt),
    /// for a cluster that signs users in with certificates; its key is tls_key
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls_cert: Option<String>,
    /// CockroachDB: the client certificate's key (client.<user>.key); missing = the key is in tls_cert's file
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub tls_key: Option<String>,
    /// MongoDB: the replica set name; missing = read from the server
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub replica_set: Option<String>,
    /// MongoDB read preference: primary, primaryPreferred, secondary, secondaryPreferred, nearest; missing = primary
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub read_pref: Option<String>,
    /// MongoDB: talk to this host only, not the rest of its replica set
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub direct: bool,
    /// MongoDB: seconds between the driver's hello to each host while connected; missing = 60. The driver
    /// cannot stop checking, so this only makes it rarer.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub server_check: Option<u32>,
    /// Redis: the tree puts keys into folders on this; missing = ":", empty = every key flat
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub key_sep: Option<String>,
    /// Redis: about this many keys per SCAN call when the tree reads keys; missing = 1000
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scan_count: Option<u32>,
    /// Elasticsearch: an Elastic Cloud deployment's Cloud ID, in place of the host and port
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cloud_id: Option<String>,
    /// Elasticsearch, OpenSearch and Qdrant: how to sign in
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub auth: Option<SearchAuth>,
    /// Elasticsearch, OpenSearch and Qdrant behind a proxy on a sub-path: every request goes under it (/es)
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub path_prefix: Option<String>,
    /// SQL Server: a named instance (SQLEXPRESS); without a port, SQL Server Browser (UDP 1434) gives its port
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub instance: Option<String>,
    /// SQL Server: ApplicationIntent=ReadOnly, so an Always On listener sends the connection to a readable secondary
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_intent: bool,
    /// Cassandra: the datacenter reads and writes go to; missing = the one the first node is in
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub datacenter: Option<String>,
    /// Cassandra: the consistency level of every request; missing = LOCAL_ONE
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub consistency: Option<Consistency>,
    /// DuckDB: open the file read only (access_mode=read_only), so another process may hold it too
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub read_only: bool,
    /// DuckDB: let DuckDB download and load the extensions a query needs on its own (autoinstall and autoload of
    /// known extensions); off = an INSTALL or LOAD typed and asked about by the guard, nothing else
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub extensions: bool,
    /// ms since the epoch
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub last_opened: Option<i64>,
    /// ms since the epoch; missing on connections saved before it was recorded
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub created_at: Option<i64>,
}

fn one() -> u8 {
    1
}

impl Conn {
    /// What to protect, in STATEMENTS order (MONGO_KINDS for MongoDB, redis_cli::KINDS for Redis); every kind
    /// when the list was never changed.
    pub fn protect_list(&self) -> Vec<&'static str> {
        let all: &[&'static str] = match self.engine {
            Engine::Mongo => &crate::guard::MONGO_KINDS,
            Engine::Redis => &crate::redis_cli::KINDS,
            Engine::Elasticsearch | Engine::Opensearch => &crate::es_req::KINDS,
            Engine::Qdrant => &crate::qd_req::KINDS,
            e if e.is_sql() => &crate::guard::STATEMENTS,
            _ => &[],
        };
        all.iter().copied().filter(|k| self.protect.as_ref().is_none_or(|l| l.iter().any(|x| x == k))).collect()
    }

    /// Whether this connection's runs go to history: its own choice, else Settings > Queries > Keep query history.
    pub fn keeps_history(&self, settings: &crate::settings::SettingsState) -> bool {
        self.keep_history.unwrap_or_else(|| settings.bool("keepHistory", true))
    }

    /// How long connecting may take: its own Connect timeout, else 15 s
    pub fn connect_wait(&self) -> std::time::Duration {
        std::time::Duration::from_secs(self.connect_timeout.filter(|s| *s > 0).map(u64::from).unwrap_or(15))
    }

    /// Rows a run reads at most where ypacapy adds the limit: its own Row limit, else Settings > Queries (100).
    pub fn row_limit(&self, settings: &crate::settings::SettingsState) -> u64 {
        self.row_limit.map(u64::from).unwrap_or_else(|| settings.u64("rowLimit", 100))
    }

    /// Seconds a statement may run, 0 for as long as it takes: its own Statement timeout, else Settings (30).
    pub fn timeout_s(&self, settings: &crate::settings::SettingsState) -> u64 {
        self.statement_timeout.map(u64::from).unwrap_or_else(|| settings.u64("statementTimeout", 30))
    }

    /// Whether a query that can return more than 100 rows asks first: its own choice, else Settings (on).
    pub fn warns_big_limit(&self, settings: &crate::settings::SettingsState) -> bool {
        self.warn_big_limit.unwrap_or_else(|| settings.bool("warnBigLimit", true))
    }

    /// Whether an UPDATE without WHERE asks first: its own choice, else Settings (on).
    pub fn warns_update_all(&self, settings: &crate::settings::SettingsState) -> bool {
        self.warn_update_all.unwrap_or_else(|| settings.bool("warnUpdateAll", true))
    }
}

/// Whether going from `old` to `new` weakens a Strict connection: a lower level, dropping a statement,
/// letting Touch ID stand in, or staying unlocked longer. Only Strict is locked behind the passphrase; the
/// warnings (more than 100 rows, UPDATE without WHERE) are not part of it.
fn lowers_protection(old: &Conn, new: &Conn) -> bool {
    if old.level != SecurityLevel::Strict {
        return false;
    }
    let kept = new.protect_list();
    new.level != SecurityLevel::Strict
        || old.protect_list().iter().any(|k| !kept.contains(k))
        || (new.touch_id && !old.touch_id)
        || new.unlock_window.unwrap_or(0) > old.unlock_window.unwrap_or(0)
}

#[derive(Serialize, Deserialize, Default)]
struct ConnFile {
    #[serde(default, rename = "connection")]
    connections: Vec<Conn>,
}

/// Serialises read-modify-write of connections.toml.
#[derive(Default)]
pub struct ConnLock(Mutex<()>);

fn path() -> Result<std::path::PathBuf, String> {
    Ok(config_dir()?.join("connections.toml"))
}

pub fn load() -> Result<Vec<Conn>, String> {
    let p = path()?;
    let text = match std::fs::read_to_string(&p) {
        Ok(t) => t,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(vec![]),
        Err(e) => return Err(format!("Could not read {}: {e}", p.display())),
    };
    let f: ConnFile = toml::from_str(&text).map_err(|e| format!("{} is not valid TOML: {e}", p.display()))?;
    let mut all = f.connections;
    // files from before security levels: the write guard and Protect with passphrase become one level
    if all.iter().any(|c| c.guard.is_some() || c.pass_protect) {
        let has_pass = keychain::has_passphrase().unwrap_or(false);
        // the oldest files kept What to protect app-wide, in settings.toml
        let app_list = crate::settings::read_file().ok().and_then(|v| v.get("protect").and_then(|p| p.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect::<Vec<_>>()));
        for c in all.iter_mut().filter(|c| c.guard.is_some() || c.pass_protect) {
            to_level(c, has_pass, &app_list);
        }
        store(all.clone())?;
    }
    Ok(all)
}

/// One connection from before security levels: Ask for passphrase or Protect with passphrase becomes
/// Strict (Low without a passphrase, as it already acted), Ask to confirm becomes Low with every
/// statement (it asked before every write), Run it becomes None.
fn to_level(c: &mut Conn, has_pass: bool, app_list: &Option<Vec<String>>) {
    let verify = c.guard == Some(LegacyGuard::Verify);
    if verify && c.protect.is_none() {
        c.protect = app_list.clone();
    }
    c.level = if (c.pass_protect || verify) && has_pass {
        SecurityLevel::Strict
    } else if c.pass_protect || verify {
        SecurityLevel::Low
    } else if c.guard == Some(LegacyGuard::Confirm) {
        c.protect = None;
        SecurityLevel::Low
    } else {
        SecurityLevel::None
    };
    c.guard = None;
    c.pass_protect = false;
}

fn store(conns: Vec<Conn>) -> Result<(), String> {
    let text = toml::to_string_pretty(&ConnFile { connections: conns }).map_err(|e| e.to_string())?;
    write_atomic(&path()?, &format!("# ypacapy connections. Passwords are in the macOS login keychain, never here.\n\n{text}"))
}

pub fn find(id: &str) -> Result<Conn, String> {
    load()?.into_iter().find(|c| c.id == id).ok_or_else(|| "This connection no longer exists.".to_string())
}

fn update(lock: &ConnLock, f: impl FnOnce(&mut Vec<Conn>) -> Result<(), String>) -> Result<Vec<Conn>, String> {
    let _g = lock.0.lock().map_err(|e| e.to_string())?;
    let mut all = load()?;
    f(&mut all)?;
    store(all.clone())?;
    Ok(all)
}

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn new_id() -> String {
    let mut b = [0u8; 8];
    let _ = getrandom::fill(&mut b);
    b.iter().map(|x| format!("{x:02x}")).collect()
}

#[tauri::command]
pub fn list_connections() -> Result<Vec<Conn>, String> {
    load()
}

/// Adds or updates a connection. `password`: Some(non-empty) is stored in the keychain; Some("") on a
/// new connection means none; None keeps what the keychain has.
#[tauri::command]
pub async fn save_connection(mut conn: Conn, password: Option<String>, lock: State<'_, ConnLock>, guard: State<'_, crate::guard::GuardState>) -> Result<Conn, String> {
    conn.name = conn.name.trim().to_string();
    conn.group = clean_group(conn.group.take());
    if conn.name.is_empty() {
        return Err("Give the connection a name so you can find it again".into());
    }
    if conn.engine.file_based() && conn.file.as_deref().is_none_or(|f| f.trim().is_empty()) {
        return Err("Choose the database file".into());
    }
    let is_new = conn.id.is_empty();
    if is_new {
        conn.id = new_id();
        conn.created_at = Some(now_ms());
    }
    let has_pass = tokio::task::spawn_blocking(keychain::has_passphrase).await.map_err(|e| e.to_string())??;
    if conn.level == SecurityLevel::Strict && !has_pass {
        return Err("Strict needs a passphrase. Set one in Settings › Security.".into());
    }
    // weakening a Strict connection needs it opened with the passphrase first (unlock_protect)
    if !is_new && has_pass && !guard.protect_unlocked() {
        if let Ok(old) = find(&conn.id) {
            if lowers_protection(&old, &conn) {
                return Err("Strict is locked. Enter the passphrase to lower the security level.".into());
            }
        }
    }
    if let Some(pw) = password {
        let account = keychain::conn_account(&conn.id);
        tokio::task::spawn_blocking(move || if pw.is_empty() { keychain::delete(&account) } else { keychain::set(&account, pw.as_bytes()) })
            .await
            .map_err(|e| e.to_string())??;
    }
    let saved = conn.clone();
    update(&lock, move |all| {
        match all.iter_mut().find(|c| c.id == conn.id) {
            // the dialog doesn't edit the pin; Home does (set_pinned)
            Some(c) => *c = Conn { last_opened: c.last_opened, created_at: c.created_at, pinned: c.pinned, ..conn },
            None => all.push(conn),
        }
        Ok(())
    })?;
    Ok(saved)
}

#[tauri::command]
pub async fn delete_connection(id: String, lock: State<'_, ConnLock>, store: State<'_, crate::store::LocalStore>) -> Result<(), String> {
    let account = keychain::conn_account(&id);
    tokio::task::spawn_blocking(move || keychain::delete(&account)).await.map_err(|e| e.to_string())??;
    update(&lock, |all| {
        all.retain(|c| c.id != id);
        Ok(())
    })?;
    // its query history goes with it; saved queries stay
    store.forget_history(&id).await
}

/// Copies a connection under a new id, named "<name> copy" (or "copy 2", "copy 3"…), in the same
/// group, never opened yet. Its keychain password is copied too, so the copy connects as it is.
#[tauri::command]
pub async fn duplicate_connection(id: String, lock: State<'_, ConnLock>) -> Result<Conn, String> {
    let src = find(&id)?;
    let new_id = new_id();
    let (from, to) = (keychain::conn_account(&id), keychain::conn_account(&new_id));
    tokio::task::spawn_blocking(move || match keychain::get(&from)? {
        Some(pw) => keychain::set(&to, &pw),
        None => Ok(()),
    })
    .await
    .map_err(|e| e.to_string())??;
    let mut copy = Conn { id: new_id, created_at: Some(now_ms()), last_opened: None, pinned: false, ..src };
    let saved = update(&lock, |all| {
        copy.name = copy_name(&copy.name, all);
        all.push(copy.clone());
        Ok(())
    });
    if let Err(e) = saved {
        // the copy was never listed, so its password must not linger
        let account = keychain::conn_account(&copy.id);
        let _ = tokio::task::spawn_blocking(move || keychain::delete(&account)).await;
        return Err(e);
    }
    Ok(copy)
}

/// "<name> copy", or "<name> copy N" with the first N no connection uses.
fn copy_name(name: &str, all: &[Conn]) -> String {
    let taken = |n: &str| all.iter().any(|c| c.name == n);
    let first = format!("{name} copy");
    if !taken(&first) {
        return first;
    }
    (2..).map(|n| format!("{name} copy {n}")).find(|n| !taken(n)).unwrap_or(first)
}

/// A group name as stored: trimmed, and None when that leaves nothing.
fn clean_group(g: Option<String>) -> Option<String> {
    g.map(|g| g.trim().to_string()).filter(|g| !g.is_empty())
}

/// Moves connections into a group, or out of every group with None. Renaming or ungrouping a group
/// is this with all of its connections.
#[tauri::command]
pub fn set_group(ids: Vec<String>, group: Option<String>, lock: State<'_, ConnLock>) -> Result<(), String> {
    let group = clean_group(group);
    update(&lock, |all| {
        for c in all.iter_mut().filter(|c| ids.contains(&c.id)) {
            c.group = group.clone();
        }
        Ok(())
    })?;
    Ok(())
}

/// Pins a connection to the top of Home, or unpins it. Its group stays as it is.
#[tauri::command]
pub fn set_pinned(id: String, pinned: bool, lock: State<'_, ConnLock>) -> Result<(), String> {
    update(&lock, |all| {
        if let Some(c) = all.iter_mut().find(|c| c.id == id) {
            c.pinned = pinned;
        }
        Ok(())
    })?;
    Ok(())
}

#[tauri::command]
pub fn touch_connection(id: String, lock: State<'_, ConnLock>) -> Result<(), String> {
    update(&lock, |all| {
        if let Some(c) = all.iter_mut().find(|c| c.id == id) {
            c.last_opened = Some(now_ms());
        }
        Ok(())
    })?;
    Ok(())
}

/// Changes a connection's security level (the tabs bar). Strict needs a passphrase set; lowering it from
/// Strict needs the passphrase, or Touch ID when the connection allows it.
#[tauri::command]
pub async fn set_level(id: String, level: SecurityLevel, approval: Option<crate::guard::Approval>, lock: State<'_, ConnLock>) -> Result<(), String> {
    let cur = find(&id)?;
    if cur.level == level {
        return Ok(());
    }
    let has_pass = tokio::task::spawn_blocking(keychain::has_passphrase).await.map_err(|e| e.to_string())??;
    if level == SecurityLevel::Strict && !has_pass {
        return Err("Strict needs a passphrase. Set one in Settings › Security.".into());
    }
    if cur.level == SecurityLevel::Strict && has_pass {
        crate::guard::approve_lowering(&cur, approval).await?;
    }
    update(&lock, |all| {
        if let Some(c) = all.iter_mut().find(|c| c.id == id) {
            c.level = level;
        }
        Ok(())
    })?;
    Ok(())
}

/// The passphrase was disabled: Strict connections become Low, so they still ask before the same statements.
pub fn strict_to_low() -> Result<(), String> {
    let mut all = load()?;
    if all.iter().any(|c| c.level == SecurityLevel::Strict) {
        for c in all.iter_mut().filter(|c| c.level == SecurityLevel::Strict) {
            c.level = SecurityLevel::Low;
        }
        store(all)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn copy_names_skip_taken_ones() {
        let named = |n: &str| Conn { name: n.into(), ..conn(false, None) };
        assert_eq!(copy_name("prod", &[named("prod")]), "prod copy");
        assert_eq!(copy_name("prod", &[named("prod"), named("prod copy")]), "prod copy 2");
        assert_eq!(copy_name("prod", &[named("prod copy"), named("prod copy 2")]), "prod copy 3");
    }

    fn conn(strict: bool, protect: Option<&[&str]>) -> Conn {
        let level = if strict { "strict" } else { "low" };
        let toml = format!("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\nlevel = \"{level}\"\n");
        let mut c: Conn = toml::from_str(&toml).unwrap();
        c.protect = protect.map(|l| l.iter().map(|s| s.to_string()).collect());
        c
    }

    #[test]
    fn protect_list_defaults_to_every_kind_in_order() {
        assert_eq!(conn(true, None).protect_list(), crate::guard::STATEMENTS.to_vec());
        assert_eq!(conn(true, Some(&["DROP", "DELETE", "NOPE"])).protect_list(), vec!["DELETE", "DROP"]);
    }

    #[test]
    fn keep_history_overrides_settings_only_when_set() {
        let app = |on: bool| crate::settings::SettingsState(std::sync::RwLock::new(serde_json::json!({ "keepHistory": on })));
        let none = crate::settings::SettingsState::default();
        assert!(conn(false, None).keeps_history(&none));
        assert!(!conn(false, None).keeps_history(&app(false)));
        let off = Conn { keep_history: Some(false), ..conn(false, None) };
        assert!(!off.keeps_history(&app(true)));
        let on = Conn { keep_history: Some(true), ..conn(false, None) };
        assert!(on.keeps_history(&app(false)));
    }

    #[test]
    fn lowering_is_switching_off_or_dropping_a_kind() {
        let on_all = conn(true, None);
        assert!(lowers_protection(&on_all, &conn(false, None)));
        assert!(lowers_protection(&on_all, &conn(true, Some(&["DROP"]))));
        assert!(!lowers_protection(&conn(true, Some(&["DROP"])), &conn(true, Some(&["DROP", "DELETE"]))));
        assert!(!lowers_protection(&conn(false, None), &conn(true, None)));
        assert!(!lowers_protection(&conn(false, Some(&["DROP"])), &conn(false, None)));
    }

    #[test]
    fn old_guards_become_levels_never_weaker() {
        let old = |extra: &str| -> Conn { toml::from_str(&format!("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n{extra}")).unwrap() };
        let level = |extra: &str, has_pass: bool| {
            let mut c = old(extra);
            to_level(&mut c, has_pass, &None);
            (c.level, c.protect, c.guard, c.pass_protect)
        };
        assert_eq!(level("guard = \"run\"\n", true).0, SecurityLevel::None);
        assert_eq!(level("guard = \"confirm\"\nprotect = [\"DROP\"]\n", true), (SecurityLevel::Low, None, None, false));
        assert_eq!(level("guard = \"run\"\npassProtect = true\nprotect = [\"DROP\"]\n", true).0, SecurityLevel::Strict);
        assert_eq!(level("guard = \"run\"\npassProtect = true\n", false).0, SecurityLevel::Low);
        assert_eq!(level("guard = \"verify\"\n", true).0, SecurityLevel::Strict);
        // written back without the old keys
        let mut c = old("guard = \"confirm\"\npassProtect = true\n");
        to_level(&mut c, true, &None);
        let text = toml::to_string(&c).unwrap();
        assert!(text.contains("level = \"strict\"") && !text.contains("guard") && !text.contains("passProtect"));
    }

    #[test]
    fn lowering_is_also_touch_id_on_or_a_longer_unlock() {
        let strict = conn(true, None);
        let touch = Conn { touch_id: true, ..conn(true, None) };
        let longer = Conn { unlock_window: Some(300), ..conn(true, None) };
        assert!(lowers_protection(&strict, &touch));
        assert!(lowers_protection(&strict, &longer));
        assert!(!lowers_protection(&touch, &strict));
        assert!(!lowers_protection(&longer, &strict));
        // the warnings are not behind the passphrase
        let quiet = Conn { warn_update_all: Some(false), warn_big_limit: Some(false), ..conn(true, None) };
        assert!(!lowers_protection(&strict, &quiet));
    }

    #[test]
    fn group_is_trimmed_and_blank_is_none() {
        assert_eq!(clean_group(Some("  prod ".into())), Some("prod".into()));
        assert_eq!(clean_group(Some("   ".into())), None);
        assert_eq!(clean_group(None), None);
        // stored only when set
        let mut c = conn(false, None);
        assert!(!toml::to_string(&c).unwrap().contains("group"));
        c.group = Some("prod".into());
        assert!(toml::to_string(&c).unwrap().contains("group = \"prod\""));
    }
}

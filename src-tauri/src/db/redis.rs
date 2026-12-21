//! Redis, through redis-rs: per connection, one multiplexed connection for the tree, key tabs and Info, and
//! one for the console, so a slow or blocking command there never holds up browsing. Opened on demand, kept
//! for the session, on the connection's own database only (0 unless it names another).
//!
//! The same rule as the other engines: ypacapy only runs cheap reads on its own.
//! - the tree reads keys with SCAN (about scan_count per call, more only when asked), never KEYS, plus one
//!   pipelined TYPE and PTTL per key it got; the database's size is DBSIZE
//! - a key tab reads its O(1) length (STRLEN, HLEN, LLEN, SCARD, ZCARD, XLEN) and one page of its value
//!   (GETRANGE up to STRING_CAP, HSCAN, LRANGE, SSCAN, ZRANGE, XREVRANGE)
//! - Info is TYPE, OBJECT ENCODING, PTTL, MEMORY USAGE (5 samples) and OBJECT IDLETIME, read when the dialog
//!   opens and on Refresh
//!
//! The console takes redis-cli text (cli.rs parses it and reads each command's kind). Redis cannot stop a command it started: Cancel and
//! the command timeout stop the wait here and drop the console's connection, so the next run opens a new one.
//!
//! This file holds the connection, the tab commands and the heartbeat. `values` prints replies as redis-cli does
//! and shapes them into tables, `keys` reads the tree and the key tab, `types` names the key types it reads, `run` is
//! the console's run.

use std::net::SocketAddr;

use ::redis::aio::MultiplexedConnection;
use ::redis::io::AsyncDNSResolver;
use ::redis::{
    AsyncConnectionConfig, Client, ClientTlsConfig, ConnectionAddr, IntoConnectionInfo, RedisConnectionInfo, RedisError, RedisFuture, TlsCertificates, Value,
};

use super::client;
use super::page::{page_err, DriverErr};
use super::*;
use crate::conns::TlsMode;

pub mod cli;
mod keys;
mod prefix;
mod run;
mod types;
mod values;

#[cfg(test)]
mod fix_tests;
#[cfg(test)]
mod tests;

pub use run::run;
pub use values::{raw, text};

use keys::{redis_key_in, redis_key_info_in, redis_scan_in};
pub use prefix::{PrefixDelete, PrefixOutcome};
use values::{quoted, summary};

/// A string value is read up to this many bytes; the rest is left on the server
const STRING_CAP: i64 = 1 << 20;

pub struct ROpen {
    client: Client,
    /// the tree, key tabs, Info and the heartbeat; the heartbeat puts a new one in when it stops answering
    browse: std::sync::Mutex<MultiplexedConnection>,
    /// the console; None after a run was given up on, opened again by the next run
    console: tokio::sync::Mutex<Option<MultiplexedConnection>>,
    /// "Redis 7.2.4", ", replica" when it is one
    pub server: String,
    db: i64,
    wait: Duration,
    name: String,
    /// the SSH tunnel's local end (T29), where every connection goes; the tunnel registry keeps it open
    via: Option<SocketAddr>,
}

/// The connection's database number; empty is 0
pub fn db_of(conn: &Conn) -> Result<i64, String> {
    match trimmed(&conn.database) {
        None => Ok(0),
        Some(d) => d.trim_start_matches("db").parse::<u32>().map(i64::from).map_err(|_| format!("The database is a number, such as 0. {d} is not one.")),
    }
}

fn client(conn: &Conn, password: Option<String>) -> Result<Client, String> {
    let host = host_of(conn);
    let port = port_of(conn);
    let tls = conn.tls_mode();
    let addr = match tls {
        TlsMode::Off => ConnectionAddr::Tcp(host, port),
        TlsMode::On => ConnectionAddr::TcpTls { host, port, insecure: false, tls_params: None },
        TlsMode::Insecure => ConnectionAddr::TcpTls { host, port, insecure: true, tls_params: None },
    };
    let mut r = RedisConnectionInfo::default().set_db(db_of(conn)?);
    if let Some(u) = trimmed(&conn.user) {
        r = r.set_username(u);
    }
    if let Some(p) = password.filter(|p| !p.is_empty()) {
        r = r.set_password(p);
    }
    let info = addr.into_connection_info().map_err(|e| err_text(&e))?.set_redis_settings(r);
    let (ca, cert) = (tls::read_pem(&conn.ssl_ca)?, tls::read_pem(&conn.tls_cert)?);
    if tls != TlsMode::Off && (ca.is_some() || cert.is_some()) {
        // one PEM file holds the client certificate and its key; each is read from it
        let certs = TlsCertificates { client_tls: cert.map(|b| ClientTlsConfig { client_cert: b.clone(), client_key: b }), root_cert: ca };
        return Client::build_with_tls(info, certs).map_err(|e| err_text(&e));
    }
    Client::open(info).map_err(|e| err_text(&e))
}

/// The server's error as redis-cli prints it after "(error) ": WRONGTYPE Operation against a key …
pub fn err_text(e: &RedisError) -> String {
    match (e.code(), e.detail()) {
        (Some(c), Some(d)) => format!("{c} {d}"),
        (Some(c), None) => c.to_string(),
        _ => e.to_string(),
    }
}

fn lost(e: &RedisError) -> bool {
    e.is_io_error() || e.is_connection_dropped() || e.is_connection_refusal() || e.is_timeout()
}

/// A tab's read that failed: lost when the connection is gone
impl DriverErr for RedisError {
    fn lost(&self) -> bool {
        lost(self)
    }
    fn text(&self) -> String {
        err_text(self)
    }
}

/// Through an SSH tunnel (T29): the driver looks the server's host up here and gets the tunnel's local end. The
/// address keeps the server's own host, so TLS still checks the certificate against that name (SNI too).
struct Through(SocketAddr);

impl AsyncDNSResolver for Through {
    fn resolve<'a, 'b: 'a>(&'a self, _host: &'b str, _port: u16) -> RedisFuture<'a, Box<dyn Iterator<Item = SocketAddr> + Send + 'a>> {
        let at = self.0;
        Box::pin(async move { Ok(Box::new(std::iter::once(at)) as Box<dyn Iterator<Item = SocketAddr> + Send>) })
    }
}

async fn open_one(client: &Client, wait: Duration, name: &str, via: Option<SocketAddr>) -> Result<MultiplexedConnection, RedisError> {
    let mut cfg = AsyncConnectionConfig::new().set_connection_timeout(Some(wait)).set_response_timeout(None);
    if let Some(at) = via {
        cfg = cfg.set_dns_resolver(Through(at));
    }
    let st = console::start();
    let c = client.get_multiplexed_async_connection_with_config(&cfg).await;
    // console history: the driver's own handshake, AUTH masked (a password never reaches the log)
    let r = client.get_connection_info().redis_settings();
    let mut hand = vec![];
    if r.password().is_some() {
        hand.push(match r.username() {
            Some(u) => format!("AUTH {} ••••••••", arg_text(u.as_bytes())),
            None => "AUTH ••••••••".to_string(),
        });
    }
    if r.db() != 0 {
        hand.push(format!("SELECT {}", r.db()));
    }
    if !hand.is_empty() {
        console::log(&st, hand.join("\n")).of(&c, |_| "OK".into(), err_text).send();
    }
    let mut c = c?;
    // the name shows in CLIENT LIST; a server that refuses it is fine
    let _ = console::sent(format!("CLIENT SETNAME {}", arg_text(name.as_bytes())))
        .run(::redis::cmd("CLIENT").arg("SETNAME").arg(name).query_async::<Value>(&mut c), Value::short, err_text)
        .await;
    Ok(c)
}

/// One argument of a command line as redis-cli would take it back: bare, or quoted when it has spaces,
/// quotes or bytes that aren't text
fn arg_text(b: &[u8]) -> String {
    match std::str::from_utf8(b) {
        Ok(s) if !s.is_empty() && !s.chars().any(|c| c.is_whitespace() || c == '"' || c == '\'' || c.is_control()) => s.to_string(),
        _ => quoted(b),
    }
}

/// A command line for the console history, with every password masked: AUTH, HELLO … AUTH, MIGRATE … AUTH/AUTH2,
/// CONFIG SET requirepass/masterauth, ACL SETUSER >pass and #hash
fn line_text(args: &[Vec<u8>]) -> String {
    const MASK: &str = "••••••••";
    let up = |i: usize| args.get(i).map(|a| String::from_utf8_lossy(a).to_uppercase()).unwrap_or_default();
    let name = up(0);
    args.iter()
        .enumerate()
        .map(|(i, a)| {
            let secret = match name.as_str() {
                // AUTH pass, AUTH user pass: the last one
                "AUTH" => i > 0 && i + 1 == args.len(),
                // HELLO 3 AUTH user pass
                "HELLO" => i >= 2 && up(i - 2) == "AUTH",
                // MIGRATE … AUTH pass, MIGRATE … AUTH2 user pass
                "MIGRATE" => (i >= 1 && up(i - 1) == "AUTH") || (i >= 2 && up(i - 2) == "AUTH2"),
                // CONFIG SET name value [name value …]
                "CONFIG" => up(1) == "SET" && i >= 3 && i % 2 == 1 && matches!(up(i - 1).as_str(), "REQUIREPASS" | "MASTERAUTH"),
                _ => false,
            };
            if secret {
                return MASK.to_string();
            }
            // ACL SETUSER name >pass <pass #hash !hash
            if name == "ACL" && up(1) == "SETUSER" && i >= 3 && matches!(a.first(), Some(b'>' | b'<' | b'#' | b'!')) {
                return format!("{}{MASK}", a[0] as char);
            }
            arg_text(a)
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// A reply in a few words for the console history: OK, PONG, (integer) 3, 12 bytes, 20 elements
trait ShortReply {
    fn short(&self) -> String;
}
impl ShortReply for Value {
    fn short(&self) -> String {
        match self {
            Value::BulkString(b) => console::count(b.len(), "byte"),
            Value::ServerError(e) => format!("(error) {}", e.code()),
            v => summary(v),
        }
    }
}
impl ShortReply for String {
    fn short(&self) -> String {
        if self.len() <= 24 && !self.contains('\n') {
            self.clone()
        } else {
            console::count(self.len(), "byte")
        }
    }
}

/// A pipeline's replies in a few words: "3 replies"
#[allow(clippy::ptr_arg)] // `Log::run` hands the reply as it is
fn replies(g: &Vec<Value>) -> String {
    format!("{} repl{}", g.len(), if g.len() == 1 { "y" } else { "ies" })
}

/// "Redis 7.2.4"; ", replica" when this server is one. INFO may be off for this user: then just "Redis".
async fn server_of(c: &mut MultiplexedConnection) -> String {
    let info = console::sent("INFO server").run(::redis::cmd("INFO").arg("server").query_async::<String>(c), String::short, err_text).await;
    let Ok(info) = info else { return "Redis".into() };
    let field = |k: &str| info.lines().find_map(|l| l.strip_prefix(k)).map(|v| v.trim().to_string());
    let name = if field("server_name:").as_deref() == Some("valkey") { "Valkey" } else { "Redis" };
    let mut s = format!("{name} {}", field("valkey_version:").or_else(|| field("redis_version:")).unwrap_or_default()).trim().to_string();
    let rep = console::sent("INFO replication").run(::redis::cmd("INFO").arg("replication").query_async::<String>(c), String::short, err_text).await;
    if rep.is_ok_and(|r| r.lines().any(|l| l.trim() == "role:slave")) {
        s += ", replica";
    }
    s
}

/// Signing in: the browsing connection, PING and what the server is. Lost when nothing answered (in time, or
/// `lost`); a setting or a refused sign-in otherwise.
async fn connect(conn: &Conn, password: Option<String>) -> Result<ROpen, OpenErr> {
    let via = crate::ssh::tunnel_for(conn).await.map_err(OpenErr::refused)?.map(|t| t.local_addr());
    let client = client(conn, password).map_err(OpenErr::refused)?;
    let wait = conn.connect_wait();
    let name = trimmed(&conn.app_name).unwrap_or_else(|| "ypacapy".into()).replace(char::is_whitespace, "-");
    let open_err = |e: RedisError| OpenErr::new(err_text(&e), lost(&e));
    let mut browse = tokio::time::timeout(wait, open_one(&client, wait, &name, via))
        .await
        .map_err(|_| OpenErr::new(format!("No answer in {} s", wait.as_secs()), true))?
        .map_err(open_err)?;
    console::sent("PING").run(::redis::cmd("PING").query_async::<Value>(&mut browse), Value::short, err_text).await.map_err(open_err)?;
    let server = server_of(&mut browse).await;
    let db = db_of(conn).map_err(OpenErr::refused)?;
    Ok(ROpen { client, browse: std::sync::Mutex::new(browse), console: tokio::sync::Mutex::new(None), server, db, wait, name, via })
}

/// One client per connection, on its own database. Closing only forgets it: dropping the last handle closes the
/// sockets.
impl Kept for ROpen {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, password: Option<String>) -> Result<Self, OpenErr> {
        connect(conn, password).await
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// The optional heartbeat's PING; one that doesn't answer gets a new connection in its place, if the server
    /// answers that.
    async fn beat(&self) -> Option<bool> {
        let mut c = self.browse();
        Some(console::ping("PING", BEAT_WAIT, ::redis::cmd("PING").query_async::<Value>(&mut c), Value::short, err_text).await || self.renew().await)
    }
    /// "Redis 7.2.4. db0 holds 1,204 keys": DBSIZE, when it can be read
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        let mut c = self.browse();
        let size = console::sent("DBSIZE").run(::redis::cmd("DBSIZE").query_async::<i64>(&mut c), |n| console::count(*n as usize, "key"), err_text).await;
        let server = match size.ok() {
            Some(n) => format!("{}. db{} holds {} key{}", self.server, self.db, console::thousands(n), if n == 1 { "" } else { "s" }),
            None => self.server.clone(),
        };
        Ok((server, None))
    }
}

impl KeptClient for ROpen {
    const ENGINES: &'static [Engine] = &[Engine::Redis];
}

impl ROpen {
    fn browse(&self) -> MultiplexedConnection {
        self.browse.lock().unwrap_or_else(|e| e.into_inner()).clone()
    }
    /// A multiplexed connection doesn't heal: open a new one, and use it if it answers
    async fn renew(&self) -> bool {
        let fresh = console::again("Connect", async {
            let mut c = open_one(&self.client, self.wait, &self.name, self.via).await?;
            console::sent("PING").run(::redis::cmd("PING").query_async::<Value>(&mut c), Value::short, err_text).await?;
            Ok::<_, RedisError>(c)
        });
        match tokio::time::timeout(super::BEAT_WAIT, fresh).await {
            Ok(Ok(c)) => {
                *self.browse.lock().unwrap_or_else(|e| e.into_inner()) = c;
                self.drop_console().await;
                true
            }
            _ => false,
        }
    }
    async fn console(&self) -> Result<MultiplexedConnection, RedisError> {
        let mut c = self.console.lock().await;
        if let Some(con) = c.as_ref() {
            return Ok(con.clone());
        }
        let con = console::again("Connect", open_one(&self.client, self.wait, &self.name, self.via)).await?;
        *c = Some(con.clone());
        Ok(con)
    }
    async fn drop_console(&self) {
        *self.console.lock().await = None;
    }
}

// ---------- connections ----------

pub async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    client::test::<ROpen>(conn, password).await
}

/// The connection's database is the only one: no list of the others is read
pub async fn open_info(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let open = state.open::<ROpen>(conn, "").await?;
    Ok(OpenInfo::single(open.server.clone(), open.db.to_string()))
}

/// Redis: redis-cli text, its own guard kinds and runner. The tree reads keys with redis_scan, and keys have no
/// declared columns.
pub(in crate::db) struct Redis;

impl EngineDriver for Redis {
    type Open = ROpen;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run(req, conn, cx).await
    }
    fn read_only(&self, _conn: &Conn) -> String {
        "Editing values in the grid is not available for Redis yet.".into()
    }
}

// ---------- the tree: SCAN ----------

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ScanKey {
    key: String,
    /// string, hash, list, set, zset, stream, or a module's type name; none when it went away meanwhile
    #[serde(rename = "type")]
    kind: String,
    /// ms left, as PTTL said when it was read; -1 no expiry
    ttl_ms: i64,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ScanPage {
    /// "0" when the scan is done
    cursor: String,
    keys: Vec<ScanKey>,
    /// DBSIZE, with this page
    total: i64,
}

/// One SCAN step from `cursor` ("0" starts over), with TYPE and PTTL for each key it returned, in one pipeline.
/// `pattern` is SCAN's MATCH. COUNT is the connection's Keys per scan.
#[tauri::command]
pub async fn redis_scan(id: String, cursor: String, pattern: Option<String>, state: State<'_, DbState>) -> Result<ScanPage, PageErr> {
    page::tab_read(&state, &id, "Key tree", |open, conn| redis_scan_in(open, conn, cursor, pattern)).await
}

/// Delete all keys under a prefix (a folder in the tree): the write guard on UNLINK <prefix>*, then SCAN MATCH and
/// UNLINK in batches on the browse connection, redis:prefix-progress after each. Stop is cancel_query on run_id.
#[tauri::command]
pub async fn redis_delete_prefix(
    req: PrefixDelete,
    app: AppHandle,
    state: State<'_, DbState>,
    settings: State<'_, SettingsState>,
    guard_state: State<'_, GuardState>,
    store: State<'_, LocalStore>,
) -> Result<PrefixOutcome, String> {
    // the person asked for it, as for Delete key: under their label, not the app's
    let (conn_id, what) = (req.conn_id.clone(), format!("{}* · Delete", req.prefix));
    let cx = Ctx { db: &state, settings: &settings, guard: &guard_state, store: &store };
    console::scope(&conn_id, Who::You, what, prefix::delete(req, &app, cx)).await
}

// ---------- the key tab ----------

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, optional_fields))]
#[serde(rename_all = "camelCase")]
pub struct KeyRequest {
    run_id: String,
    conn_id: String,
    key: String,
    /// hash and set: the SCAN cursor of this page ("0" for the first)
    cursor: Option<String>,
    /// list and sorted set: the index this page starts at
    offset: Option<i64>,
    /// stream: the page starts after this id (newest first); none for the newest
    after: Option<String>,
    /// hash and set: HSCAN or SSCAN's MATCH
    pattern: Option<String>,
    /// sorted set: lowest score first; the default is highest first
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<bool>", optional))]
    ascending: bool,
}

#[derive(Serialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct KeyPage {
    /// string, hash, list, set, zset, stream, a module's type, or none (the key is gone)
    #[serde(rename = "type")]
    kind: String,
    /// STRLEN (bytes), HLEN, LLEN, SCARD, ZCARD or XLEN
    len: Option<i64>,
    /// ms left; -1 no expiry
    ttl_ms: i64,
    columns: Vec<ColMeta>,
    rows: Vec<Vec<Option<String>>>,
    /// string: its value, up to STRING_CAP bytes, as text
    value: Option<String>,
    /// string: not UTF-8, shown with \x escapes
    binary: bool,
    /// string: longer than what was read
    cut: bool,
    /// hash and set: the next page's cursor; list and zset: its offset; stream: the last id. None at the end
    next: Option<String>,
    ms: u64,
}

/// One page of a key, read for its type. Run again for the next page with the `next` it gave.
#[tauri::command]
pub async fn redis_key(req: KeyRequest, state: State<'_, DbState>, settings: State<'_, SettingsState>) -> Result<KeyPage, PageErr> {
    let (id, what) = (req.conn_id.clone(), format!("{} · Read", req.key));
    let t = Instant::now();
    page::tab_read(&state, &id, what, |open, conn| redis_key_in(open, conn, req, t, &state, &settings)).await
}

#[derive(Serialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct KeyInfo {
    #[serde(rename = "type")]
    kind: String,
    encoding: Option<String>,
    len: Option<i64>,
    ttl_ms: i64,
    /// MEMORY USAGE with 5 samples; None when the server does not allow it
    memory: Option<i64>,
    /// seconds since the last read or write; None under an LFU eviction policy
    idle: Option<i64>,
    read_at: i64,
}

/// Info: TYPE, OBJECT ENCODING, the length, PTTL, MEMORY USAGE (5 samples) and OBJECT IDLETIME, in one pipeline.
/// Read when the dialog opens and on Refresh, never on its own.
#[tauri::command]
pub async fn redis_key_info(id: String, key: String, state: State<'_, DbState>) -> Result<KeyInfo, PageErr> {
    page::tab_read(&state, &id, format!("{key} · Info"), |open, _| redis_key_info_in(open, key)).await
}

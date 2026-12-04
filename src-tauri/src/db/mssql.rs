//! SQL Server, through tiberius (sqlx dropped its MSSQL driver): a few clients per connection and database,
//! opened on demand, kept for the session. The same rule as the other engines: ypacapy only runs catalog reads
//! and limited reads on its own.
//! - the tree lists tables and views with sys.partitions' row counts (metadata, nothing is scanned), then
//!   procedures and functions
//! - the console's text is split at GO lines, as sqlcmd and SSMS do, and each batch runs in turn; the first
//!   error stops the run
//! - the row limit: the first page adds `top (n)` to a query without one; later pages run it again with
//!   `offset … fetch`, which needs the query's own ORDER BY (without one there is no next page)
//! - Cancel and the statement timeout send TDS attention, SQL Server's own cancel, on the same connection.
//!   When it isn't acknowledged in time, the connection is closed, which also ends the batch on the server.
//! - Messages: PRINT lines, SQL Server's informational messages and "(n rows affected)", from the patched
//!   tiberius in vendor/ (YPACAPY-PATCH.md)

use tiberius::error::Error as TError;
use tiberius::time::chrono::{DateTime, FixedOffset, NaiveDate, NaiveDateTime, NaiveTime};
use tiberius::{AuthMethod, Client, ColumnData, ColumnType, Config, EncryptionLevel, FromSql, QueryItem, SqlBrowser, StreamNote};
use tokio::net::TcpStream;
use tokio_util::compat::{Compat, TokioAsyncWriteCompatExt};

use super::*;
use crate::conns::TlsMode;
use crate::guard::Batch;

type MsClient = Client<Compat<TcpStream>>;
pub(super) type Rows = Vec<Vec<Option<String>>>;

/// Clients per connection and database: the console's tabs, a table tab and the tree at once
const CLIENTS: usize = 4;
/// An idle client older than this answers `select 1` before it's used again (servers drop idle sessions)
const STALE: Duration = Duration::from_secs(30);
/// How long Cancel waits for SQL Server to acknowledge the attention before it closes the connection
const ATTENTION_WAIT: Duration = Duration::from_secs(5);

pub struct SOpen {
    cfg: Config,
    /// a named instance without a port: SQL Server Browser (UDP 1434) gives its port
    named: bool,
    wait: Duration,
    /// last used last: a run picks up the client the previous run left (its session, its open transaction)
    idle: std::sync::Mutex<Vec<(MsClient, Instant)>>,
    slots: Arc<tokio::sync::Semaphore>,
    /// "SQL Server 2022 (16.0.4135.4)"
    pub server: String,
    pub heartbeat: Option<bool>,
}

/// One client taken from a connection's pool; it goes back when the lease ends, unless it was spoiled
pub(super) struct Lease<'a> {
    open: &'a SOpen,
    client: Option<MsClient>,
    _slot: tokio::sync::OwnedSemaphorePermit,
    /// false: close it instead of keeping it (lost, cut off mid-reply, or switched database with USE)
    keep: bool,
}

impl Lease<'_> {
    fn client(&mut self) -> &mut MsClient {
        self.client.as_mut().expect("a leased client")
    }
}

impl Drop for Lease<'_> {
    fn drop(&mut self) {
        if let (true, Some(c)) = (self.keep, self.client.take()) {
            if let Ok(mut idle) = self.open.idle.lock() {
                idle.push((c, Instant::now()));
            }
        }
    }
}

impl SOpen {
    pub(super) async fn lease(&self) -> Result<Lease<'_>, TError> {
        let slot = tokio::time::timeout(self.wait, self.slots.clone().acquire_owned())
            .await
            .map_err(|_| io_err(std::io::ErrorKind::TimedOut, format!("All {CLIENTS} connections stayed busy for {} s.", self.wait.as_secs())))?
            .map_err(|_| io_err(std::io::ErrorKind::NotConnected, "The connection was closed.".into()))?;
        loop {
            let next = self.idle.lock().ok().and_then(|mut i| i.pop());
            let Some((mut c, at)) = next else { break };
            if at.elapsed() < STALE || ping(&mut c, Duration::from_secs(5)).await {
                return Ok(Lease { open: self, client: Some(c), _slot: slot, keep: true });
            }
        }
        let c = dial(&self.cfg, self.named, self.wait).await?;
        Ok(Lease { open: self, client: Some(c), _slot: slot, keep: true })
    }
}

fn io_err(kind: std::io::ErrorKind, message: String) -> TError {
    TError::Io { kind, message }
}

async fn ping(c: &mut MsClient, wait: Duration) -> bool {
    let check = async {
        let s = c.simple_query("select 1").await?;
        s.into_results().await
    };
    matches!(tokio::time::timeout(wait, check).await, Ok(Ok(_)))
}

fn trimmed(s: &Option<String>) -> Option<String> {
    s.as_deref().map(str::trim).filter(|x| !x.is_empty()).map(String::from)
}

/// The driver's settings from a connection's fields. Encrypt: on (missing) checks the certificate, with the
/// connection's CA file when it has one; insecure skips the check (TrustServerCertificate); off still
/// encrypts the sign-in, as SQL Server's own clients do, without checking the certificate.
fn config(conn: &Conn, database: &str, password: Option<String>) -> Config {
    let mut c = Config::new();
    c.host(host_of(conn));
    let instance = trimmed(&conn.instance);
    if let Some(p) = conn.port {
        c.port(p);
    }
    if let Some(i) = &instance {
        c.instance_name(i);
    }
    if let Some(d) = Some(database.trim()).filter(|d| !d.is_empty()).map(String::from).or_else(|| trimmed(&conn.database)) {
        c.database(d);
    }
    c.application_name(trimmed(&conn.app_name).unwrap_or_else(|| "ypacapy".into()));
    match conn.tls {
        Some(TlsMode::Off) => {
            c.encryption(EncryptionLevel::Off);
            c.trust_cert();
        }
        Some(TlsMode::Insecure) => {
            c.encryption(EncryptionLevel::Required);
            c.trust_cert();
        }
        _ => {
            c.encryption(EncryptionLevel::Required);
            if let Some(ca) = trimmed(&conn.ssl_ca) {
                c.trust_cert_ca(crate::paths::expand_tilde(&ca).to_string_lossy());
            }
        }
    }
    c.readonly(conn.read_intent);
    c.authentication(AuthMethod::sql_server(trimmed(&conn.user).unwrap_or_default(), password.unwrap_or_default()));
    c
}

/// One client: TCP (through SQL Server Browser for a named instance without a port), then TLS and the sign-in.
/// Azure SQL may answer with another address to go to: followed once.
async fn dial(cfg: &Config, named: bool, wait: Duration) -> Result<MsClient, TError> {
    async fn once(cfg: &Config, named: bool) -> Result<MsClient, TError> {
        let tcp = if named { TcpStream::connect_named(cfg).await? } else { TcpStream::connect(cfg.get_addr()).await? };
        tcp.set_nodelay(true)?;
        Client::connect(cfg.clone(), tcp.compat_write()).await
    }
    let go = async {
        match once(cfg, named).await {
            Err(TError::Routing { host, port }) => {
                let mut to = cfg.clone();
                to.host(&host);
                to.port(port);
                once(&to, false).await
            }
            r => r,
        }
    };
    tokio::time::timeout(wait, go).await.map_err(|_| io_err(std::io::ErrorKind::TimedOut, format!("{} didn't answer in {} s.", cfg.get_addr(), wait.as_secs())))?
}

fn wait_of(conn: &Conn) -> Duration {
    Duration::from_secs(conn.connect_timeout.filter(|s| *s > 0).unwrap_or(15) as u64)
}

/// "SQL Server 2022 (16.0.4135.4)" and its edition. Azure SQL says so in place of the year.
async fn version(c: &mut MsClient) -> Result<(String, String), TError> {
    let sql = "select cast(serverproperty('ProductVersion') as nvarchar(128)), cast(serverproperty('Edition') as nvarchar(128)), \
               cast(serverproperty('EngineEdition') as nvarchar(8))";
    let rows = console::sent(sql).run(query_rows(c, sql, &[]), rows_text, ms_err).await?;
    let r = rows.first().cloned().unwrap_or_default();
    let (v, edition, engine) = (col(&r, 0), col(&r, 1), col(&r, 2));
    let name = match engine.as_str() {
        "5" => "Azure SQL Database".to_string(),
        "8" => "Azure SQL Managed Instance".to_string(),
        _ => match v.split('.').next().unwrap_or("") {
            "17" => "SQL Server 2025".into(),
            "16" => "SQL Server 2022".into(),
            "15" => "SQL Server 2019".into(),
            "14" => "SQL Server 2017".into(),
            "13" => "SQL Server 2016".into(),
            "12" => "SQL Server 2014".into(),
            "11" => "SQL Server 2012".into(),
            _ => "SQL Server".into(),
        },
    };
    Ok((format!("{name} ({v})"), edition))
}

impl DbState {
    /// The pool for a connection and database, opened on first use with one client (its version query).
    pub(super) async fn mssql(&self, conn: &Conn, database: &str) -> Result<Arc<SOpen>, TError> {
        // a connection with a Database field opens that database only
        let database = match pinned(conn) {
            Some(db) if !database.is_empty() && database != db => return Err(TError::Conversion(outside(db).into())),
            Some(db) => db,
            None => database,
        };
        let key = (conn.id.clone(), database.to_string());
        if let Some(o) = self.mssql.lock().await.get(&key) {
            return Ok(o.clone());
        }
        let password = password_for(conn).await.map_err(|e| TError::Conversion(e.into()))?;
        let cfg = config(conn, database, password);
        let named = conn.port.is_none() && trimmed(&conn.instance).is_some();
        let wait = wait_of(conn);
        // whatever asked for the pool, signing in and its version query are part of connecting
        let (client, server) = console::again("Connect", async {
            let mut c = dial(&cfg, named, wait).await?;
            let v = version(&mut c).await.map(|v| v.0).unwrap_or_else(|_| "SQL Server".into());
            Ok::<_, TError>((c, v))
        })
        .await?;
        let open = Arc::new(SOpen {
            cfg,
            named,
            wait,
            idle: std::sync::Mutex::new(vec![(client, Instant::now())]),
            slots: Arc::new(tokio::sync::Semaphore::new(CLIENTS)),
            server,
            heartbeat: conn.heartbeat,
        });
        Ok(self.mssql.lock().await.entry(key).or_insert(open).clone())
    }

    pub(super) async fn drop_mssql(&self, id: &str) {
        let gone: Vec<Arc<SOpen>> = {
            let mut map = self.mssql.lock().await;
            let keys: Vec<_> = map.keys().filter(|(c, _)| c == id).cloned().collect();
            keys.into_iter().filter_map(|k| map.remove(&k)).collect()
        };
        // a run still holding a client keeps it until it ends; the idle ones close now
        for o in gone {
            o.slots.close();
            if let Ok(mut idle) = o.idle.lock() {
                idle.clear();
            }
        }
    }
}

// ---------- errors ----------

/// The error's own words: SQL Server's message, or what went wrong on the way
pub(super) fn ms_err(e: &TError) -> String {
    match e {
        TError::Server(t) => t.message().to_string(),
        TError::Io { message, .. } => message.clone(),
        TError::Tls(m) => format!("TLS: {m}"),
        TError::Conversion(m) => m.to_string(),
        e => e.to_string(),
    }
}

/// Signing in or testing: SQL Server's errors as its clients print them, plus what to try for a certificate
fn connect_err(e: &TError) -> String {
    match e {
        TError::Server(t) => format!("Msg {}, Level {}, State {}: {}", t.code(), t.class(), t.state(), t.message()),
        TError::Tls(_) => format!("{} If the server uses a self-signed certificate, set Encrypt to on, don't check the certificate.", ms_err(e)),
        e => ms_err(e),
    }
}

/// The connection is gone: the wire broke, or SQL Server ended the session (severity 20 and up)
fn is_lost(e: &TError) -> bool {
    match e {
        TError::Io { .. } | TError::Protocol(_) | TError::Tls(_) | TError::Routing { .. } => true,
        TError::Server(t) => t.class() >= 20,
        _ => false,
    }
}

/// SQL Server's header line for an error, as SSMS prints it
fn msg_head(t: &tiberius::error::TokenError) -> String {
    let proc_ = if t.procedure().is_empty() { String::new() } else { format!("Procedure {}, ", t.procedure()) };
    format!("Msg {}, Level {}, State {}, {proc_}Line {}", t.code(), t.class(), t.state(), t.line())
}

// ---------- connections ----------

/// New connection > Test: one client, the server's version and edition, closed again
pub async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let cfg = config(conn, "", password);
    let named = conn.port.is_none() && trimmed(&conn.instance).is_some();
    let mut c = dial(&cfg, named, wait_of(conn)).await.map_err(|e| connect_err(&e))?;
    let (server, edition) = version(&mut c).await.map_err(|e| connect_err(&e))?;
    let ms = t.elapsed().as_millis() as u64;
    let _ = c.close().await;
    Ok(TestResult { server: if edition.is_empty() { server } else { format!("{server}, {edition}") }, ms, note: None })
}

pub async fn open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let open = state.mssql(conn, database).await.map_err(|e| connect_err(&e))?;
    let first_col = |rows: Rows| rows.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect::<Vec<_>>();
    let databases = match pinned(conn) {
        Some(db) => vec![db.to_string()],
        // the person's databases first, then master, model, msdb and tempdb
        None => first_col(catalog(&open, "select name from sys.databases where state = 0 and has_dbaccess(name) = 1 order by case when database_id <= 4 then 1 else 0 end, name", &[]).await?),
    };
    let cur = catalog(&open, "select db_name(), schema_name()", &[]).await?;
    let schemas = first_col(
        catalog(&open, "select name from sys.schemas where schema_id < 16384 and name not in ('sys', 'INFORMATION_SCHEMA', 'guest') order by name", &[]).await?,
    );
    let row = cur.first().cloned().unwrap_or_default();
    Ok(OpenInfo { server: open.server.clone(), databases, database: col(&row, 0), schemas, default_schema: r_or(col(&row, 1), "dbo") })
}

fn r_or(s: String, or: &str) -> String {
    if s.is_empty() {
        or.into()
    } else {
        s
    }
}

// ---------- heartbeat ----------

/// The optional heartbeat: `select 1` on one idle client of each open SQL Server pool that has it on. One that
/// doesn't answer is dropped and a fresh one tried, to tell a stale session from a server that's gone. A pool
/// with every client busy says nothing.
pub(super) async fn heartbeat(state: &DbState, global: bool, beat: &mut super::Beat<'_>) {
    let mut by_conn: Vec<(String, Vec<Arc<SOpen>>)> = vec![];
    for ((id, _), o) in state.mssql.lock().await.iter() {
        if !o.heartbeat.unwrap_or(global) {
            continue;
        }
        match by_conn.iter_mut().find(|(x, _)| x == id) {
            Some((_, v)) => v.push(o.clone()),
            None => by_conn.push((id.clone(), vec![o.clone()])),
        }
    }
    for (id, opens) in by_conn {
        beat.start(&id);
        let mut up = None;
        for o in opens {
            let r = console::scope(&id, Who::App, "Heartbeat", async {
                let slot = o.slots.clone().try_acquire_owned().ok()?;
                let idle = o.idle.lock().ok().and_then(|mut i| i.pop());
                let mut lease = Lease { open: &o, client: idle.map(|(c, _)| c), _slot: slot, keep: true };
                if lease.client.is_some() {
                    let ok = console::ping("select 1", super::BEAT_WAIT, async { if ping(lease.client(), super::BEAT_WAIT).await { Ok(()) } else { Err(()) } }, |_| "1 row".into(), |_| "no answer".into()).await;
                    if ok {
                        return Some(true);
                    }
                    lease.client = None;
                }
                let fresh = async {
                    let mut c = dial(&o.cfg, o.named, super::BEAT_WAIT).await?;
                    let s = c.simple_query("select 1").await?;
                    s.into_results().await?;
                    Ok::<_, TError>(c)
                };
                match console::ping("select 1", super::BEAT_WAIT, fresh, |_| "1 row".into(), ms_err).await {
                    true => Some(true),
                    false => Some(false),
                }
            })
            .await;
            match r {
                Some(false) => {
                    up = Some(false);
                    break;
                }
                Some(true) => up = Some(true),
                None => {}
            }
        }
        beat.done(&id, up);
    }
}

mod edits;
mod run;
mod schema;
#[cfg(test)]
mod tests;

pub use edits::apply_edits;
pub use run::run;
pub(in crate::db) use schema::{catalog, is_pk, TYPE_OF};
use schema::query_rows;
pub use schema::{schema_objects, table_columns, table_info};

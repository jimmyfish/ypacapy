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

use super::idle::{self, Checkout, Idle};
use super::sql_run::Failed;
use super::*;
use crate::conns::TlsMode;
use crate::guard::Batch;
use crate::ssh::Tunnel;
use std::net::SocketAddr;

type MsClient = Client<Compat<TcpStream>>;

/// Clients per connection and database: the console's tabs, a table tab and the tree at once
const CLIENTS: usize = 4;
/// An idle client older than this answers `select 1` before it's used again (servers drop idle sessions)
const STALE: Duration = Duration::from_secs(30);
/// How long a stale idle client gets to answer `select 1` before a new one is opened instead
const PING_WAIT: Duration = Duration::from_secs(5);
/// How long Cancel waits for SQL Server to acknowledge the attention before it closes the connection
const ATTENTION_WAIT: Duration = Duration::from_secs(5);

pub struct SOpen {
    cfg: Config,
    /// a named instance without a port: SQL Server Browser (UDP 1434) gives its port
    named: bool,
    /// the SSH tunnel every client dials through (T29), held as long as the pool can open clients
    tunnel: Option<Arc<Tunnel>>,
    wait: Duration,
    /// last used last: a run picks up the client the previous run left (its session, its open transaction)
    idle: Idle<MsClient>,
    /// "SQL Server 2022 (16.0.4135.4)"
    pub server: String,
}

/// One client taken from a connection's pool; it goes back when the lease ends, unless it was spoiled (lost, cut off
/// mid-reply, or switched database with USE). Its client is `&mut *lease`.
pub(super) type Lease = idle::Lease<MsClient>;

impl SOpen {
    /// A pool for one database, its first client (the one that read the version) idle in it. A client that closes is
    /// dropped (on a blocking thread), which closes its socket; its slot frees as it does.
    pub(super) fn new(cfg: Config, named: bool, tunnel: Option<Arc<Tunnel>>, wait: Duration, first: MsClient, server: String) -> SOpen {
        let idle = Idle::new(CLIENTS, CLIENTS, STALE);
        idle.seed(first);
        SOpen { cfg, named, tunnel, wait, idle, server }
    }

    /// A client of its own for a catalog read: once one of CLIENTS is free (waiting `wait` at most), an idle one that
    /// still answers (one that doesn't is dropped, which closes it), else a new one
    pub(super) async fn checkout(&self) -> Result<Lease, Checkout<TError>> {
        let answers = |mut c: MsClient| async move { ping(&mut c, PING_WAIT).await.then_some(c) };
        let fresh = |permit| async move { Ok::<_, TError>((dial(&self.cfg, self.named, self.tunnel.as_deref(), self.wait).await?, permit)) };
        self.idle.checkout(self.wait, answers, fresh).await
    }

    /// The same for a run or a save, a failed checkout as its failure (lease_failed)
    pub(super) async fn lease(&self) -> Result<Lease, Failed<TError>> {
        self.checkout().await.map_err(|e| lease_failed(e, self.wait))
    }
}

/// Every client staying out for the whole wait, in words
fn busy(wait: Duration) -> String {
    format!("All {CLIENTS} connections stayed busy for {} s.", wait.as_secs())
}

/// A checkout that failed, as a run's or a save's failure (Checkout::into_failed): every client busy is the run's
/// error, as Oracle's busy sessions are (never "Couldn't connect"); a client that couldn't be opened is a failed
/// connect, lost when nothing answered
pub(super) fn lease_failed(e: Checkout<TError>, wait: Duration) -> Failed<TError> {
    e.into_failed(|| busy(wait), |e| open_err(&e))
}

/// A catalog read's error from a failed checkout, in a line
pub(super) fn checkout_text(e: Checkout<TError>, wait: Duration) -> String {
    e.into_text(|| busy(wait), |e| ms_err(&e))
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
    match conn.tls_mode() {
        TlsMode::Off => {
            c.encryption(EncryptionLevel::Off);
            c.trust_cert();
        }
        TlsMode::Insecure => {
            c.encryption(EncryptionLevel::Required);
            c.trust_cert();
        }
        TlsMode::On => {
            c.encryption(EncryptionLevel::Required);
            if let Some(ca) = trimmed(&conn.ssl_ca) {
                c.trust_cert_ca(crate::paths::expand_tilde(&ca).to_string_lossy());
            }
        }
    }
    c.readonly(conn.read_intent);
    // bad text in one cell shows as U+FFFD instead of failing the whole result: a lone surrogate in
    // nvarchar/ntext, or varchar/text bytes the column's collation can't read (legacy data, nothing checks it)
    c.lossy_utf16_decoding(true);
    c.lossy_collation_decoding(true);
    c.authentication(AuthMethod::sql_server(trimmed(&conn.user).unwrap_or_default(), password.unwrap_or_default()));
    c
}

/// One client: TCP (through SQL Server Browser for a named instance without a port), then TLS and the sign-in.
/// Azure SQL may answer with another address to go to: followed once.
/// Through an SSH tunnel (T29) the TCP connection is the tunnel's local end (`at`, or a forward of the redirect's
/// address), while the config keeps the server's own host: TLS checks the certificate against that name.
async fn dial(cfg: &Config, named: bool, tunnel: Option<&Tunnel>, wait: Duration) -> Result<MsClient, TError> {
    async fn once(cfg: &Config, named: bool, at: Option<SocketAddr>) -> Result<MsClient, TError> {
        let tcp = match at {
            Some(a) => TcpStream::connect(a).await?,
            None if named => TcpStream::connect_named(cfg).await?,
            None => TcpStream::connect(cfg.get_addr()).await?,
        };
        tcp.set_nodelay(true)?;
        Client::connect(cfg.clone(), tcp.compat_write()).await
    }
    let go = async {
        match once(cfg, named, tunnel.map(Tunnel::local_addr)).await {
            Err(TError::Routing { host, port }) => {
                let mut to = cfg.clone();
                to.host(&host);
                to.port(port);
                let at = match tunnel {
                    Some(t) => Some(t.forward(&host, port).await.map_err(|m| io_err(std::io::ErrorKind::Other, m))?),
                    None => None,
                };
                once(&to, false, at).await
            }
            r => r,
        }
    };
    let through = tunnel.map(|t| format!(" through {}", t.label())).unwrap_or_default();
    tokio::time::timeout(wait, go)
        .await
        .map_err(|_| io_err(std::io::ErrorKind::TimedOut, format!("{} didn't answer{through} in {} s.", cfg.get_addr(), wait.as_secs())))?
}

/// A named instance without a port asks SQL Server Browser for it
fn named(conn: &Conn) -> bool {
    conn.port.is_none() && trimmed(&conn.instance).is_some()
}

/// The connection's SSH tunnel (T29), None when it connects directly. SQL Server Browser answers over UDP, which an
/// SSH tunnel doesn't carry: a named instance needs its port to go through one.
async fn tunnel(conn: &Conn) -> Result<Option<Arc<Tunnel>>, String> {
    if named(conn) && conn.tunnels() {
        return Err("Through a tunnel, give SQL Server's port on General. SQL Server Browser can't be asked through it.".into());
    }
    crate::ssh::tunnel_for(conn).await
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

/// A connection's pool for one database, opened on first use with one client (its version query). The Database
/// field is where a SQL Server connection starts, not a limit (see `pinned`): any database asked for opens.
impl Kept for SOpen {
    type Key = (String, String);
    async fn connect(conn: &Conn, key: &Self::Key, secret: Option<String>) -> Result<Self, OpenErr> {
        let tunnel = tunnel(conn).await.map_err(OpenErr::refused)?;
        let cfg = config(conn, &key.1, secret);
        let named = named(conn);
        let wait = conn.connect_wait();
        let mut client = dial(&cfg, named, tunnel.as_deref(), wait).await.map_err(|e| open_err(&e))?;
        let server = version(&mut client).await.map_err(|e| open_err(&e))?.0;
        Ok(SOpen::new(cfg, named, tunnel, wait, client, server))
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// `select 1` on one idle client. One that doesn't answer is dropped and a fresh one tried, to tell a stale
    /// session from a server that's gone. A pool with every client busy says nothing.
    async fn beat(&self) -> Option<bool> {
        // None after close, too
        let slot = self.idle.try_permit()?;
        let check = |mut c: MsClient| async move {
            let ok = console::ping(
                "select 1",
                BEAT_WAIT,
                async {
                    if ping(&mut c, BEAT_WAIT).await {
                        Ok(())
                    } else {
                        Err(())
                    }
                },
                |_| "1 row".into(),
                |_| "no answer".into(),
            )
            .await;
            ok.then_some(c)
        };
        // tried under the same slot; it closes again after (only an idle one that answered goes back)
        let fresh = |slot| async move {
            let open = async {
                let mut c = dial(&self.cfg, self.named, self.tunnel.as_deref(), BEAT_WAIT).await?;
                let s = c.simple_query("select 1").await?;
                s.into_results().await?;
                Ok::<_, TError>(c)
            };
            if console::ping("select 1", BEAT_WAIT, open, |_| "1 row".into(), ms_err).await {
                Ok((None, slot))
            } else {
                Err(())
            }
        };
        Some(self.idle.beat(slot, check, fresh).await.is_ok())
    }
    /// a run still holding a client keeps it until it ends; the idle ones close now
    fn closed(gone: Vec<Arc<Self>>) {
        for o in gone {
            o.idle.close();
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
pub(super) fn connect_err(e: &TError) -> String {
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

/// Signing in or leasing a client failed: in connect_err's words, lost when the server is gone
pub(super) fn open_err(e: &TError) -> OpenErr {
    OpenErr::new(connect_err(e), is_lost(e))
}

/// SQL Server's header line for an error, as SSMS prints it
fn msg_head(t: &tiberius::error::TokenError) -> String {
    let proc_ = if t.procedure().is_empty() { String::new() } else { format!("Procedure {}, ", t.procedure()) };
    format!("Msg {}, Level {}, State {}, {proc_}Line {}", t.code(), t.class(), t.state(), t.line())
}

// ---------- connections ----------

/// New connection > Test: one client, the server's version and edition, closed again
pub(super) async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let tunnel = tunnel(conn).await?;
    let cfg = config(conn, "", password);
    let mut c = dial(&cfg, named(conn), tunnel.as_deref(), conn.connect_wait()).await.map_err(|e| connect_err(&e))?;
    let (server, edition) = version(&mut c).await.map_err(|e| connect_err(&e))?;
    let ms = t.elapsed().as_millis() as u64;
    let _ = c.close().await;
    Ok(TestResult { server: if edition.is_empty() { server } else { format!("{server}, {edition}") }, ms, note: None, mismatch: None })
}

pub(super) async fn open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let open = state.open::<SOpen>(conn, database).await?;
    // the person's databases first, then master, model, msdb and tempdb
    let databases = first_col(
        catalog(
            &open,
            "select name from sys.databases where state = 0 and has_dbaccess(name) = 1 order by case when database_id <= 4 then 1 else 0 end, name",
            &[],
        )
        .await?,
    );
    let cur = catalog(&open, "select db_name(), schema_name()", &[]).await?;
    let schemas = first_col(
        catalog(&open, "select name from sys.schemas where schema_id < 16384 and name not in ('sys', 'INFORMATION_SCHEMA', 'guest') order by name", &[])
            .await?,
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

/// SQL Server: GO batches, top or offset … fetch, TDS attention on Cancel
pub(in crate::db) struct Mssql;

impl EngineDriver for Mssql {
    type Open = SOpen;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String> {
        schema_objects(state, conn, database, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        table_columns(state, conn, database, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        table_info(state, conn, database, schema, table).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        apply_edits(req, conn, cx).await
    }
    const DIAGRAMS: bool = true;
    async fn diagram(&self, open: &SOpen, _conn: &Conn, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        erd::sqlserver::diagram(open, schema, picked).await
    }
    async fn links(&self, open: &SOpen, _conn: &Conn, schema: &str) -> Result<Vec<[String; 2]>, String> {
        erd::sqlserver::links(open, schema).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sizes(state, conn, database, schema, table).await
    }
    async fn ddl(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        ddl::ddl(state, conn, database, schema, target).await
    }
}

#[cfg(test)]
mod busy_tests;
mod ddl;
mod edits;
mod run;
mod schema;
#[cfg(test)]
mod tests;

use edits::apply_edits;
use run::run;
use schema::query_rows;
pub(in crate::db) use schema::{catalog, is_pk, TYPE_OF};
use schema::{schema_objects, sizes, table_columns, table_info};

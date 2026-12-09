//! The databases the person added: one sqlx pool per connection and database, opened on demand,
//! kept for the session. ypacapy only ever runs catalog lookups and limited reads on its own;
//! everything else is what the person typed. No polling: a pooled connection is tested when it is
//! acquired, and the heartbeat (Settings > Queries, on by default) is the only timer. With it on, the
//! heartbeat also tells the window each connection's status, and opens again one that dropped.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::future::BoxFuture;
use futures_util::stream::BoxStream;
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use sqlx::mysql::{MySqlConnectOptions, MySqlDatabaseError, MySqlPool, MySqlPoolOptions, MySqlQueryResult, MySqlRow, MySqlSslMode};
use sqlx::postgres::{PgConnectOptions, PgDatabaseError, PgErrorPosition, PgPool, PgPoolOptions, PgQueryResult, PgRow, PgSslMode};
use sqlx::sqlite::{SqliteConnectOptions, SqliteError, SqlitePool, SqlitePoolOptions, SqliteQueryResult, SqliteRow};
use sqlx::{Column, Either, Executor, Row, TypeInfo, ValueRef};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio_util::sync::CancellationToken;

use crate::conns::{self, Conn, Engine, SslMode, Sqlx};
use crate::console::{self, Flag, Who};
use crate::guard::{self, Approval, GuardState};
use crate::settings::SettingsState;
use crate::store::LocalStore;

/// MongoDB: the driver, the console's runs, the collection tab and Info (a child module, so it shares
/// this module's result types)
pub mod mongo;
/// Redis: the tree's SCAN, key tabs, Info and the console's runs
pub mod redis;
/// What Elasticsearch, OpenSearch and Qdrant share: the HTTP client, JSON as a table, the console run
pub mod rest;
/// Elasticsearch and OpenSearch
pub mod elastic;
/// Qdrant, over its REST API on the same HTTP client as Elasticsearch
pub mod qdrant;
/// SQL Server, through tiberius: its own clients, GO batches, top/offset paging and attention for Cancel
pub mod mssql;
/// ClickHouse, over its HTTP interface: progress while it reads, the row limit as settings, KILL QUERY for Cancel
pub mod clickhouse;
/// Cassandra and ScyllaDB, over CQL through the scylla driver: a session per keyspace, paging states, read-only grids
pub mod cassandra;
/// DuckDB, a .duckdb file opened in-process: one database per file, progress from DuckDB's estimate, interrupt for Cancel
pub mod duckdb;
/// Amazon DynamoDB, through the AWS SDK: one client per connection, PartiQL paged by NextToken, capacity and scan notes
pub mod dynamodb;
/// Oracle, through Oracle's pure-Rust thin driver (oracledb): one service per connection, a schema per run, fetch first
/// for the row limit, scripts split at /, DBMS_OUTPUT in Messages, ALTER SYSTEM CANCEL SQL for Cancel
pub mod oracle;
/// Each engine's module behind one trait, so the commands never match on engines
mod driver;
/// ER diagrams: one schema's tables, columns and foreign keys, from the catalog
pub mod erd;
mod crdb;
mod history;
/// The idle connections an engine keeps between runs, under a cap on the live ones (SQL Server, Oracle)
mod idle;
/// What a driver keeps open per connection: one open per key, closing, the heartbeat
mod kept;
mod outcome;
mod pg_types;
mod run_log;
/// What the commands hand the app and take from it: result sets, the tree, a table's info, a run's request
mod shapes;
mod sql_run;
/// Supabase's Transaction pooler: what a run reads off its text and its error to word the SET that didn't carry over
mod supabase;
#[cfg(test)]
mod supabase_tests;
/// The console's run shared by Redis and the REST engines: a list of requests or commands, one after another
mod step_run;
/// The TLS files a connection names, read for the engines that build their own TLS
mod tls;

use history::{remember, sql_rows};
use kept::kept;
use kept::{Kept, Life, OpenErr};
pub use outcome::{Capacity, Note, NoteKind, ReadStats, Recover, RunDone, RunError, RunOutcome, ScanNote};
use outcome::{infos, Step, Stop, Why};
use run_log::{Collected, End, Outcome};
pub use shapes::*;
use sql_run::{Finish, SqlRun};
use driver::driver;
use edits::{Applied, EditOutcome, EditRequest};

/// Rows kept from one result set when no row limit could be added to the query itself.
const HARD_CAP: usize = 10_000;

pub enum Pool {
    Pg(PgPool),
    My(MySqlPool),
    Lite(SqlitePool),
    /// CockroachDB, on the PostgreSQL driver
    Crdb(PgPool),
}

impl Pool {
    /// Which engine the pool speaks: every catalog read and run matches on this
    pub fn kind(&self) -> Sqlx {
        match self {
            Pool::Pg(_) => Sqlx::Postgres,
            Pool::My(_) => Sqlx::Mysql,
            Pool::Lite(_) => Sqlx::Sqlite,
            Pool::Crdb(_) => Sqlx::Cockroach,
        }
    }
}

/// Runs the same block once per driver, with `$p` bound to that driver's pool (concrete types per arm).
macro_rules! on_pool {
    ($pool:expr, $p:ident => $body:expr) => {
        match $pool {
            Pool::Pg($p) => $body,
            Pool::My($p) => $body,
            Pool::Lite($p) => $body,
            Pool::Crdb($p) => $body,
        }
    };
}

// after on_pool!, which they use
pub mod edits;
mod pools;
use pools::*;

pub struct Open {
    pool: Pool,
    /// "PostgreSQL 16.4"
    server: String,
    /// a MySQL connection's server is MariaDB (its version says so): its catalog writes defaults its own way
    mariadb: bool,
    /// the connection's own heartbeat choice; None follows Settings
    heartbeat: Option<bool>,
    /// Supabase's Transaction pooler (Conn::tx_pooler): the tab's schema goes in the run's own text, and there's no
    /// backend to cancel
    tx_pooler: bool,
    /// Transaction pooler: the schema the last run that was only a `set search_path` named, after it ran. The next
    /// run can't see that SET, so a missing table there names this schema in its hint and Fix.
    tx_path: std::sync::Mutex<Option<String>>,
}

/// What a run or a save reads besides its request: the open connections, the settings, the write guard and the
/// local store (History)
#[derive(Clone, Copy)]
pub struct Ctx<'a> {
    pub db: &'a DbState,
    pub settings: &'a SettingsState,
    pub guard: &'a GuardState,
    pub store: &'a LocalStore,
}

#[derive(Default)]
pub struct DbState {
    /// sqlx pools: (connection id, database; "" for the connection's own)
    pools: tokio::sync::Mutex<HashMap<(String, String), Arc<Open>>>,
    /// MongoDB: one client per connection, for every database on it
    mongo: tokio::sync::Mutex<HashMap<String, Arc<mongo::MOpen>>>,
    /// Redis: one entry per connection, on its own database
    redis: tokio::sync::Mutex<HashMap<String, Arc<redis::ROpen>>>,
    /// Elasticsearch and OpenSearch: one HTTP client per connection
    elastic: tokio::sync::Mutex<HashMap<String, Arc<elastic::EOpen>>>,
    /// Qdrant: one HTTP client per connection
    qdrant: tokio::sync::Mutex<HashMap<String, Arc<qdrant::QOpen>>>,
    /// SQL Server: (connection id, database; "" for the connection's own), a few clients each
    mssql: tokio::sync::Mutex<HashMap<(String, String), Arc<mssql::SOpen>>>,
    /// ClickHouse: one HTTP client per connection, the database picked per request
    clickhouse: tokio::sync::Mutex<HashMap<String, Arc<clickhouse::CHOpen>>>,
    /// Cassandra: one entry per connection, a driver session per keyspace inside
    cassandra: tokio::sync::Mutex<HashMap<String, Arc<cassandra::COpen>>>,
    /// DuckDB: one entry per connection, on the database open on its file (shared by connections on the same file)
    duckdb: tokio::sync::Mutex<HashMap<String, Arc<duckdb::DkOpen>>>,
    /// DynamoDB: one SDK client per connection, on its region (or its endpoint)
    dynamodb: tokio::sync::Mutex<HashMap<String, Arc<dynamodb::DyOpen>>>,
    /// Oracle: one entry per connection, on its one service (a schema is picked per run, not per connection)
    oracle: tokio::sync::Mutex<HashMap<String, Arc<oracle::OrOpen>>>,
    runs: std::sync::Mutex<HashMap<String, CancellationToken>>,
    /// connections a run lost (their pools or clients dropped), by id: the heartbeat opens them again
    lost: std::sync::Mutex<HashMap<String, Conn>>,
}

// ---------- values: every cell is read as the text the database gives ----------

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

// ---------- connecting ----------

async fn password_for(conn: &Conn) -> Result<Option<String>, String> {
    if conn.engine.file_based() || conn.id.is_empty() {
        return Ok(None);
    }
    crate::keychain::get_string(&crate::keychain::conn_account(&conn.id)).await
}

fn host_of(conn: &Conn) -> String {
    conn.host.clone().filter(|h| !h.trim().is_empty()).unwrap_or_else(|| "localhost".into())
}

fn port_of(conn: &Conn) -> u16 {
    conn.port.unwrap_or(conn.engine.default_port())
}

/// The field trimmed; None when it is empty
fn trimmed(s: &Option<String>) -> Option<String> {
    s.as_deref().map(str::trim).filter(|x| !x.is_empty()).map(String::from)
}

/// A file a connection names (CA, client certificate, key), with ~ expanded; None when the field is empty
fn file(f: &Option<String>) -> Option<std::path::PathBuf> {
    trimmed(f).map(|f| crate::paths::expand_tilde(&f))
}

/// A result's size for the console history: "20 rows"
#[allow(clippy::ptr_arg)] // `Log::run` hands the reply as it is
fn rows_text<R>(rows: &Vec<R>) -> String {
    console::count(rows.len(), "row")
}

fn first(rows: &[Vec<Option<String>>]) -> String {
    rows.first().and_then(|r| r.first().cloned().flatten()).unwrap_or_default()
}

/// The database a connection is limited to: its Database field, when filled (PostgreSQL and MySQL).
fn pinned(conn: &Conn) -> Option<&str> {
    match conn.engine {
        // SQLite has no databases; a MongoDB or SQL Server connection's Database is where it starts, not a limit
        Engine::Postgres | Engine::Mysql | Engine::Mariadb | Engine::Cockroach | Engine::Supabase => conn.database.as_deref().map(str::trim).filter(|d| !d.is_empty()),
        Engine::Sqlite
        | Engine::Mongo
        | Engine::Redis
        | Engine::Elasticsearch
        | Engine::Opensearch
        | Engine::Mssql
        | Engine::Qdrant
        | Engine::Clickhouse
        | Engine::Cassandra
        | Engine::Duckdb
        | Engine::Dynamodb
        | Engine::Oracle => None,
    }
}

fn outside(db: &str) -> String {
    format!("This connection is limited to the database {db}.")
}

/// The database a pool opens: the one asked for, or the connection's own when it is limited to one (Err: asked for
/// another)
fn pool_db<'a>(conn: &'a Conn, database: &'a str) -> Result<&'a str, String> {
    match pinned(conn) {
        Some(db) if !database.is_empty() && database != db => Err(outside(db)),
        Some(db) => Ok(db),
        None => Ok(database),
    }
}

/// MySQL and MariaDB: a schema is a database, so a connection limited to one database reads only that schema.
fn check_schema(conn: &Conn, schema: &str) -> Result<(), String> {
    match pinned(conn) {
        Some(db) if conn.engine.my() && schema != db => Err(outside(db)),
        _ => Ok(()),
    }
}

/// A run Cancel can reach: its token stays in `DbState.runs` until this drops
pub(super) struct Running<'a> {
    state: &'a DbState,
    id: String,
}

impl Drop for Running<'_> {
    fn drop(&mut self) {
        if let Ok(mut runs) = self.state.runs.lock() {
            runs.remove(&self.id);
        }
    }
}

/// A run's work against Cancel and the statement timeout: Ok(what the work gave), Err(the stop) when Cancel or
/// `timeout_s` (0: as long as it takes) ended it first, `closed` false. Dropping the work ends it here; what the
/// server does with the statement is the engine's to settle (one that closes the connection says so:
/// `stop.closing()`). The console history's entries the work left waiting are told as
/// cancelled or timed out (console::stopped, harmless when the caller tells them again).
async fn race<F: std::future::Future>(work: F, token: &CancellationToken, timeout_s: u64) -> Result<F::Output, Stop> {
    let sleep = async {
        if timeout_s > 0 {
            tokio::time::sleep(Duration::from_secs(timeout_s)).await
        } else {
            std::future::pending::<()>().await
        }
    };
    let out = tokio::select! {
        r = work => Ok(r),
        _ = token.cancelled() => Err(Stop::new(Why::Cancel)),
        _ = sleep => Err(Stop::new(Why::Timeout)),
    };
    if let Err(stop) = out {
        console::stopped(stop.timed_out());
    }
    out
}

impl DbState {
    /// A new run under `id`: its cancel token, kept where Cancel finds it while the guard lives
    pub(super) fn track(&self, id: &str) -> (CancellationToken, Running<'_>) {
        let token = CancellationToken::new();
        if let Ok(mut runs) = self.runs.lock() {
            runs.insert(id.to_string(), token.clone());
        }
        (token, Running { state: self, id: id.to_string() })
    }

    /// The connection's open `K` for `database` ("": the connection's own), opened on first use
    pub(in crate::db) async fn open<K: Kept>(&self, conn: &Conn, database: &str) -> Result<Arc<K>, OpenErr> {
        kept::open::<K>(self, conn, database).await
    }

    /// A run lost the connection: drop what was open and leave it to the heartbeat to open again
    pub(super) async fn lose(&self, conn: &Conn) {
        self.drop_conn(&conn.id).await;
        if let Ok(mut l) = self.lost.lock() {
            l.insert(conn.id.clone(), conn.clone());
        }
    }
    /// Open the connection again after a drop: its own database, client or console
    async fn reopen(&self, conn: &Conn) -> Result<(), String> {
        driver(conn.engine).kept().reopen(self, conn).await
    }
    /// Drop everything the connection has open, on every engine (only its own has anything)
    async fn drop_conn(&self, id: &str) {
        if let Ok(mut l) = self.lost.lock() {
            l.remove(id);
        }
        for d in driver::ALL {
            d.kept().close(self, id).await;
        }
    }
}

/// New connection > Test: one connection, the server's version, closed again. With `test_id`, Stop test
/// (cancel_query on that id) drops the attempt: a host that never answers is given up on before the timeout.
#[tauri::command]
pub async fn test_connection(conn: Conn, password: Option<String>, test_id: Option<String>, state: State<'_, DbState>) -> Result<TestResult, String> {
    let password = match password.filter(|p| !p.is_empty()) {
        Some(p) => Some(p),
        None => password_for(&conn).await?,
    };
    // with an id, Stop can reach the test until it ends
    let (token, _running) = match test_id.as_deref() {
        Some(id) => {
            let (t, r) = state.track(id);
            (t, Some(r))
        }
        None => (CancellationToken::new(), None),
    };
    let work = console::scope(&conn.id, Who::App, "Test", driver(conn.engine).test(&conn, password));
    // dropping the attempt closes whatever it had opened
    let out = tokio::select! {
        r = work => r,
        _ = token.cancelled() => Err("Stopped the test. Nothing was saved.".into()),
    };
    out
}

/// Opens (or reuses) the pool for a connection and database and lists what the context picker shows.
#[tauri::command]
pub async fn open_connection(id: String, database: Option<String>, state: State<'_, DbState>) -> Result<OpenInfo, String> {
    console::scope(&id, Who::App, "Connect", open_connection_in(&id, database, &state)).await
}

async fn open_connection_in(id: &str, database: Option<String>, state: &DbState) -> Result<OpenInfo, String> {
    let conn = conns::find(id)?;
    driver(conn.engine).open_info(state, &conn, &database.unwrap_or_default()).await
}

/// Closes every pool of a connection (closing its tab, or Reconnect before opening again).
#[tauri::command]
pub async fn close_connection(id: String, state: State<'_, DbState>) -> Result<(), String> {
    state.drop_conn(&id).await;
    Ok(())
}

// ---------- commands: catalog ----------

fn quote_ident(engine: Engine, s: &str) -> String {
    match engine {
        Engine::Mysql | Engine::Mariadb => format!("`{}`", s.replace('`', "``")),
        Engine::Postgres
        | Engine::Supabase
        | Engine::Sqlite
        | Engine::Mongo
        | Engine::Redis
        | Engine::Elasticsearch
        | Engine::Opensearch
        | Engine::Mssql
        | Engine::Qdrant
        | Engine::Cockroach
        | Engine::Clickhouse
        | Engine::Cassandra
        | Engine::Duckdb
        | Engine::Dynamodb
        | Engine::Oracle => format!("\"{}\"", s.replace('"', "\"\"")),
    }
}

/// One schema of the tree, loaded when it is expanded.
#[tauri::command]
pub async fn load_schema(id: String, database: Option<String>, schema: String, state: State<'_, DbState>) -> Result<SchemaObjects, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    console::scope(&id, Who::App, format!("Schema tree · {schema}"), driver(conn.engine).schema_objects(&state, &conn, &database, &schema)).await
}

fn col(r: &[Option<String>], i: usize) -> String {
    r.get(i).cloned().flatten().unwrap_or_default()
}

fn truthy(s: &str) -> bool {
    matches!(s.to_lowercase().as_str(), "true" | "t" | "1" | "yes")
}

/// A table's columns only, for autocomplete: one catalog read, no indexes or keys. The editor asks once per
/// table, the first time a statement names it, and keeps the answer until Refresh.
#[tauri::command]
pub async fn table_columns(
    id: String,
    database: Option<String>,
    schema: String,
    table: String,
    state: State<'_, DbState>,
) -> Result<Vec<ColumnBrief>, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    console::scope(&id, Who::App, format!("Autocomplete · {table}"), driver(conn.engine).table_columns(&state, &conn, &database, &schema, &table)).await
}

/// A table's columns, indexes and foreign keys, from the catalog.
#[tauri::command]
pub async fn table_info(
    id: String,
    database: Option<String>,
    schema: String,
    table: String,
    state: State<'_, DbState>,
) -> Result<TableInfo, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    let d = driver(conn.engine);
    console::scope(&id, Who::App, format!("{table} · {}", d.info_label()), d.table_info(&state, &conn, &database, &schema, &table)).await
}

/// Catalog rows that list one column each, grouped: consecutive rows with the same first `head` cells are one entry,
/// its columns the cell at `at` of each, in row order
fn grouped(rows: &[Vec<Option<String>>], head: usize, at: usize) -> Vec<(&[Option<String>], Vec<String>)> {
    let mut out: Vec<(&[Option<String>], Vec<String>)> = vec![];
    for r in rows {
        let h = &r[..head.min(r.len())];
        match out.last_mut() {
            Some((k, cols)) if *k == h => cols.push(col(r, at)),
            _ => out.push((h, vec![col(r, at)])),
        }
    }
    out
}

// ---------- commands: running SQL ----------

fn capitalise(s: &str) -> String {
    let mut c = s.chars();
    match c.next() {
        Some(f) => f.to_uppercase().collect::<String>() + c.as_str(),
        None => String::new(),
    }
}

#[tauri::command]
pub async fn run_query(
    req: RunRequest,
    state: State<'_, DbState>,
    settings: State<'_, SettingsState>,
    guard_state: State<'_, GuardState>,
    store: State<'_, LocalStore>,
) -> Result<RunOutcome, String> {
    let (who, what) = req.console_label();
    let conn_id = req.conn_id.clone();
    console::scope(&conn_id, who, what, run_query_in(req, state, settings, guard_state, store)).await
}

async fn run_query_in(
    req: RunRequest,
    state: State<'_, DbState>,
    settings: State<'_, SettingsState>,
    guard_state: State<'_, GuardState>,
    store: State<'_, LocalStore>,
) -> Result<RunOutcome, String> {
    let conn = conns::find(&req.conn_id)?;
    driver(conn.engine).run(req, conn, Ctx { db: &state, settings: &settings, guard: &guard_state, store: &store }).await
}

#[tauri::command]
pub fn cancel_query(run_id: String, state: State<'_, DbState>) {
    if let Some(t) = state.runs.lock().ok().and_then(|r| r.get(&run_id).cloned()) {
        t.cancel();
    }
}

// ---------- heartbeat ----------

/// How long one heartbeat check waits for an answer before it counts as none
const BEAT_WAIT: Duration = Duration::from_secs(10);

/// conn:link, for the status on the connection's tab and at the foot of the sidebar
#[derive(Serialize, Clone)]
struct Link<'a> {
    id: &'a str,
    /// connected, disconnected, reconnecting (connecting is the window's own, while a tab opens)
    state: &'a str,
}

/// One tick's report: what each check found, said to the window
struct Beat<'a> {
    app: &'a AppHandle,
    /// connections the last check found down: their next check is a reconnect
    down: &'a mut HashSet<String>,
}

impl Beat<'_> {
    fn say(&self, id: &str, state: &str) {
        let _ = self.app.emit("conn:link", Link { id, state });
    }
    /// before a check: one that was down is being reconnected
    fn start(&self, id: &str) {
        if self.down.contains(id) {
            self.say(id, "reconnecting");
        }
    }
    /// after it: Some(answered), None when there was nothing to ask (every pooled connection busy with a run)
    fn done(&mut self, id: &str, up: Option<bool>) {
        match up {
            Some(true) => {
                self.down.remove(id);
                self.say(id, "connected");
            }
            Some(false) => {
                self.down.insert(id.to_string());
                self.say(id, "disconnected");
            }
            None if self.down.contains(id) => self.say(id, "disconnected"),
            None => {}
        }
    }
}

/// Settings > Queries > Connection heartbeat (on by default; missing = on): every interval, `select 1` on each idle
/// pooled connection of every open PostgreSQL and MySQL connection, for servers that drop idle sessions.
/// A connection's own Heartbeat choice (Advanced tab) overrides the setting for that connection.
/// Connections busy with a run are not touched (they are not idle). SQLite is never pinged.
/// Each tick tells the window every such connection's status (conn:link), and opens again the ones a run
/// lost, so a dropped connection comes back on its own once the server answers.
pub fn start_heartbeat(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        let mut down = HashSet::new();
        loop {
            let every = app.state::<SettingsState>().enforced().heartbeat_every.max(5);
            tokio::time::sleep(Duration::from_secs(every)).await;
            let global = app.state::<SettingsState>().enforced().heartbeat;
            let state = app.state::<DbState>();
            let mut beat = Beat { app: &app, down: &mut down };
            // the ones a run lost: down by definition, so this check is a reconnect
            let lost: Vec<Conn> = state.lost.lock().map(|l| l.values().filter(|c| c.heartbeat.unwrap_or(global)).cloned().collect()).unwrap_or_default();
            for c in lost {
                beat.down.insert(c.id.clone());
                beat.start(&c.id);
                // the spawned loop has no console scope of its own: one per connection checked
                let up = matches!(console::scope(&c.id, Who::App, "Heartbeat", tokio::time::timeout(BEAT_WAIT, state.reopen(&c))).await, Ok(Ok(())));
                if up {
                    if let Ok(mut l) = state.lost.lock() {
                        l.remove(&c.id);
                    }
                }
                beat.done(&c.id, Some(up));
            }
            for d in driver::ALL {
                d.kept().heartbeat(&state, global, &mut beat).await;
            }
        }
    });
}

#[cfg(test)]
mod tests;

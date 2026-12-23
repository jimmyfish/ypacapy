//! The databases the person added: what each engine keeps per connection (a sqlx pool per database, a client, a
//! file), opened on demand, kept for the session. ypacapy only ever runs catalog lookups and limited reads on its own;
//! everything else is what the person typed. No polling: a pooled connection is tested when it is
//! acquired, and the heartbeat (Settings > Queries, on by default) is the only timer. With it on, the
//! heartbeat also tells the window each connection's status, and opens again one that dropped.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::time::{Duration, Instant};

use futures_util::future::{join_all, BoxFuture};
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};
use tokio_util::sync::CancellationToken;

use crate::conns::{self, Conn, Engine};
use crate::console::{self, Flag, Who};
use crate::guard::{self, Approval, GuardState};
use crate::settings::SettingsState;
use crate::store::LocalStore;

/// Cassandra and ScyllaDB, over CQL through the scylla driver: a session per keyspace, paging states, read-only grids
pub mod cassandra;
/// ClickHouse, over its HTTP interface: progress while it reads, the row limit as settings, KILL QUERY for Cancel
pub mod clickhouse;
/// Schema compare (T34): one schema's tables, views, routines and enums read off the catalog for the app to compare
mod compare;
mod crdb;
/// DDL, from the catalog: a table, view or routine, a schema or the whole database, and the script they're laid out in (T28)
mod ddl;
/// Each engine's module behind one trait, so the commands never match on engines
mod driver;
/// DuckDB, a .duckdb file opened in-process: one database per file, progress from DuckDB's estimate, interrupt for Cancel
pub mod duckdb;
/// Amazon DynamoDB, through the AWS SDK: one client per connection, PartiQL paged by NextToken, capacity and scan notes
pub mod dynamodb;
/// Elasticsearch and OpenSearch
pub mod elastic;
/// ER diagrams: one schema's tables, columns and foreign keys, from the catalog
pub mod erd;
/// Explain (T30): the plan of the statement at the cursor, EXPLAIN ANALYZE of a write rolled back after
mod explain;
mod history;
/// The idle connections an engine keeps between runs, under a cap on the live ones (SQL Server, Oracle)
mod idle;
/// What a driver keeps open per connection: one open per key, closing, the heartbeat
mod kept;
/// MongoDB: the driver, the console's runs, the collection tab and Info (a child module, so it shares
/// this module's result types)
pub mod mongo;
/// SQL Server, through tiberius: its own clients, GO batches, top/offset paging and attention for Cancel
pub mod mssql;
/// Oracle, through Oracle's pure-Rust thin driver (oracledb): one service per connection, a schema per run, fetch first
/// for the row limit, scripts split at /, DBMS_OUTPUT in Messages, ALTER SYSTEM CANCEL SQL for Cancel
pub mod oracle;
mod outcome;
/// Paging tokens kept per connection, and the walk back to a page whose token wasn't (Cassandra, DynamoDB)
mod page_memo;
mod pg_types;
/// Qdrant, over its REST API on the same HTTP client as Elasticsearch
pub mod qdrant;
/// Redis: the tree's SCAN, key tabs, Info and the console's runs
pub mod redis;
/// What Elasticsearch, OpenSearch and Qdrant share: the HTTP client, JSON as a table, the console run
pub mod rest;
mod run_log;
/// What the commands hand the app and take from it: result sets, the tree, a table's info, a run's request
mod shapes;
/// Sizes on disk, from the catalog: a table and its indexes, or a schema's tables and the database (T27)
mod sizes;
mod sql_run;
/// The console's run shared by Redis and the REST engines: a list of requests or commands, one after another
mod step_run;
/// Supabase's Transaction pooler: what a run reads off its text and its error to word the SET that didn't carry over
mod supabase;
#[cfg(test)]
mod supabase_tests;
/// The kinds of write of the engines whose guard reads a list (Redis, the REST engines, MongoDB), typed: the guard's
/// own framework (guard/ops.rs), named here where those engines' runs use it
pub(crate) use crate::guard::ops as kinds;
/// The engines that keep one client per connection (Redis, the REST clients): keeping it, Test, opening it
mod client;
/// A tab's own reads: why one didn't come (PageErr), and the one way each runs
mod page;
/// Why console text didn't parse, and where: one error for every console that reads its own text
pub(crate) mod text_err;
/// The TLS files a connection names, read for the engines that build their own TLS
mod tls;

use client::KeptClient;
pub use compare::SchemaSnapshot;
pub use ddl::{Ddl, DdlTarget};
use history::{remember, sql_rows};
use kept::{Keep, Kept, OpenErr, PerConn};
use outcome::{infos, Stop, Why};
pub use outcome::{Capacity, Note, NoteKind, ReadStats, Recover, RunDone, RunError, RunOutcome, ScanNote};
use page::PageErr;
use run_log::{Collected, End, Outcome};
pub use shapes::*;
pub use sizes::{IndexSize, Sizes, TableSize};
// the command with the two macros #[tauri::command] makes beside it, so generate_handler! finds db::explain_query
use driver::{driver, EngineDriver};
use edits::{Applied, EditOutcome, EditRequest};
pub use explain::{__cmd__explain_query, __tauri_command_name_explain_query, explain_query};
use sql_run::{Finish, SqlRun};

/// Rows kept from one result set when no row limit could be added to the query itself.
const HARD_CAP: usize = 10_000;

/// Saving changes on any SQL engine: the request, the guard, the outcome and History around each driver's apply
pub mod edits;
/// PostgreSQL, MySQL, MariaDB, SQLite, CockroachDB and Supabase on sqlx: a pool per connection and database
mod pools;
use pools::*;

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
struct LostState {
    conns: HashMap<String, Conn>,
    /// bumped on every `drop_conn(id)` and `open_connection(id)` so an in-flight heartbeat `reopen` notices a
    /// lifecycle change while it was opening
    epochs: HashMap<String, u64>,
    /// in-flight heartbeat reopens by connection id, cancelled immediately by `drop_conn` or `open_connection`
    reopening: HashMap<String, CancellationToken>,
    /// connections whose last lifecycle event was `drop_conn` (cleared by `open_connection`), so a stale
    /// heartbeat `reopen` that finished right as `drop_conn` ran cleans up without killing a newer open, and a run
    /// that ends lost after the close doesn't have the heartbeat open it again
    closed: HashSet<String>,
}

#[derive(Default)]
pub struct DbState {
    /// What every engine keeps open, by its open type and key (each engine's `Kept` impl says what one is: a sqlx
    /// pool per connection and database, one MongoDB client per connection, …)
    opens: kept::Opens,
    runs: std::sync::Mutex<HashMap<String, CancellationToken>>,
    /// connections a run lost (their pools or clients dropped), by id: the heartbeat opens them again
    lost: std::sync::Mutex<LostState>,
}

// ---------- values: every cell is read as the text the database gives ----------

fn hex(b: &[u8]) -> String {
    b.iter().map(|x| format!("{x:02x}")).collect()
}

/// Bytes as upper-case hex, the way SQL Server shows binary and Oracle shows RAW (a BLOB cell's MB of it too)
fn hex_upper(b: &[u8]) -> String {
    const D: &[u8; 16] = b"0123456789ABCDEF";
    let mut s = String::with_capacity(b.len() * 2);
    for x in b {
        s.push(D[(x >> 4) as usize] as char);
        s.push(D[(x & 15) as usize] as char);
    }
    s
}

/// A catalog read's rows, every value as text (None: NULL)
type TextRows = Vec<Vec<Option<String>>>;

/// Each row's first value, NULLs left out: a catalog read of names
fn first_col(rows: TextRows) -> Vec<String> {
    rows.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect()
}

// ---------- connecting ----------

async fn password_for(conn: &Conn) -> Result<Option<String>, String> {
    if conn.engine.file_based() || conn.id.is_empty() {
        return Ok(None);
    }
    crate::keychain::get_string(&crate::keychain::conn_account(&conn.id)).await
}

fn host_of(conn: &Conn) -> String {
    trimmed(&conn.host).unwrap_or_else(|| "localhost".into())
}

fn port_of(conn: &Conn) -> u16 {
    conn.port.unwrap_or(conn.engine.default_port())
}

/// The Host field's seed list, each with a port: "10.0.0.5, 10.0.0.6:9043" → ["10.0.0.5:9042", "10.0.0.6:9043"].
/// An IPv6 address goes in brackets: "::1" is that address on the Port field's port, never host "::" port 1.
fn seed_list(conn: &Conn) -> Vec<String> {
    let port = port_of(conn);
    let host = host_of(conn);
    host.split(',')
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .map(|h| {
            let colons = h.matches(':').count();
            if h.starts_with('[') {
                if h.contains("]:") {
                    h.to_string()
                } else {
                    format!("{h}:{port}")
                }
            } else if colons == 1 {
                h.to_string()
            } else if colons > 1 {
                // a bare IPv6 address
                format!("[{h}]:{port}")
            } else {
                format!("{h}:{port}")
            }
        })
        .collect()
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

    /// A run lost the connection: drop what was open and leave it to the heartbeat to open again, unless the person
    /// closed the connection while the run was still going.
    pub(super) fn lose(&self, conn: &Conn) {
        self.close_all(&conn.id);
        let mut lost = self.lost.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        if !lost.closed.contains(&conn.id) {
            lost.conns.insert(conn.id.clone(), conn.clone());
        }
    }
    /// Open the connection again after a drop: its own database, client or console
    async fn reopen(&self, conn: &Conn) -> Result<(), String> {
        driver(conn.engine).reopen(self, conn).await
    }
    /// The user is opening (or re-opening) the connection: cancel any in-flight heartbeat reopen and mark it not closed
    /// so a stale heartbeat cannot tear down the newly opened connection.
    fn begin_open(&self, id: &str) {
        let mut lost = self.lost.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
        lost.closed.remove(id);
        lost.conns.remove(id);
        if let Some(t) = lost.reopening.remove(id) {
            t.cancel();
        }
        let epoch = lost.epochs.entry(id.to_string()).or_insert(0);
        *epoch = epoch.wrapping_add(1);
    }
    /// The connection closed (its tab, or Reconnect before opening again): nothing open, and not lost either
    fn drop_conn(&self, id: &str) {
        {
            let mut lost = self.lost.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
            lost.conns.remove(id);
            lost.closed.insert(id.to_string());
            if let Some(t) = lost.reopening.remove(id) {
                t.cancel();
            }
            let epoch = lost.epochs.entry(id.to_string()).or_insert(0);
            *epoch = epoch.wrapping_add(1);
        }
        self.close_all(id);
    }
    /// Drop everything the connection has open, on every engine (only its own has anything), and its SSH tunnel
    fn close_all(&self, id: &str) {
        for d in driver::ALL {
            d.close(self, id);
        }
        crate::ssh::close(id);
    }
}

/// New connection > Test: one connection, the server's version, closed again. With `test_id`, Stop test
/// (cancel_query on that id) drops the attempt: a host that never answers is given up on before the timeout.
/// With the SSH tab's tunnel on, the test goes through a tunnel of its own, signed in with `ssh_secret` (empty or
/// None = the keychain's, like the password), closed with it.
#[tauri::command]
pub async fn test_connection(
    conn: Conn,
    password: Option<String>,
    ssh_secret: Option<String>,
    session_token: Option<String>,
    test_id: Option<String>,
    state: State<'_, DbState>,
) -> Result<TestResult, String> {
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
    let work = console::scope(
        &conn.id,
        Who::App,
        "Test",
        crate::conns::session_token_scope(session_token, crate::ssh::test_scope(&conn, ssh_secret, driver(conn.engine).test(&conn, password))),
    );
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
    state.begin_open(id);
    // a database its SSH server couldn't reach is said as that, not as the driver's dropped connection
    driver(conn.engine).open_info(state, &conn, &database.unwrap_or_default()).await.map_err(|e| crate::ssh::refusal_or(id, e))
}

/// Closes every pool of a connection (closing its tab, or Reconnect before opening again).
#[tauri::command]
pub async fn close_connection(id: String, state: State<'_, DbState>) -> Result<(), String> {
    state.drop_conn(&id);
    Ok(())
}

// ---------- commands: catalog ----------

/// An identifier quoted for `engine`'s SQL (EngineSpec::quote: backticks on MySQL and MariaDB, double quotes elsewhere)
fn quote_ident(engine: Engine, s: &str) -> String {
    engine.quote_ident(s)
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
pub async fn table_columns(id: String, database: Option<String>, schema: String, table: String, state: State<'_, DbState>) -> Result<Vec<ColumnBrief>, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    console::scope(&id, Who::App, format!("Autocomplete · {table}"), driver(conn.engine).table_columns(&state, &conn, &database, &schema, &table)).await
}

/// A table's columns, indexes and foreign keys, from the catalog.
#[tauri::command]
pub async fn table_info(id: String, database: Option<String>, schema: String, table: String, state: State<'_, DbState>) -> Result<TableInfo, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    let d = driver(conn.engine);
    console::scope(&id, Who::App, format!("{table} · {}", d.info_label()), d.table_info(&state, &conn, &database, &schema, &table)).await
}

/// Sizes on disk from the catalog: one table and its indexes, or every table of a schema and the database's total
#[tauri::command]
pub async fn object_sizes(id: String, database: Option<String>, schema: String, table: Option<String>, state: State<'_, DbState>) -> Result<Sizes, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    let what = format!("{} · Sizes", table.as_deref().unwrap_or(&schema));
    console::scope(&id, Who::App, what, driver(conn.engine).sizes(&state, &conn, &database, &schema, table.as_deref())).await
}

/// DDL from the catalog (T28): a table's, a view's or a routine's, or a whole schema's or database's as one script
#[tauri::command]
pub async fn object_ddl(id: String, database: Option<String>, schema: String, target: DdlTarget, state: State<'_, DbState>) -> Result<Ddl, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    console::scope(&id, Who::App, ddl::ddl_label(&schema, &target), driver(conn.engine).ddl(&state, &conn, &database, &schema, &target)).await
}

/// Schema compare (T34): one side's tables (info and DDL), views, routines and enums, from the catalog only. The app
/// reads both sides and compares them itself.
#[tauri::command]
pub async fn schema_snapshot(id: String, database: Option<String>, schema: String, state: State<'_, DbState>) -> Result<SchemaSnapshot, String> {
    let conn = conns::find(&id)?;
    let database = database.unwrap_or_default();
    console::scope(&id, Who::App, format!("{schema} · Compare"), compare::snapshot(&state, &conn, &database, &schema)).await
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
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "LinkEvent"))]
struct Link<'a> {
    id: &'a str,
    /// connected, disconnected, reconnecting (connecting is the window's own, while a tab opens)
    #[cfg_attr(test, ts(type = "\"connected\" | \"disconnected\" | \"reconnecting\""))]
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
            // the ones a run lost: down by definition, so this check is a reconnect. Every reopen at once, each up to
            // BEAT_WAIT; what they found is told after.
            let lost: Vec<(Conn, u64, CancellationToken)> = state
                .lost
                .lock()
                .map(|mut l| {
                    let items: Vec<(Conn, u64, CancellationToken)> = l
                        .conns
                        .values()
                        .filter(|c| c.heartbeat.unwrap_or(global))
                        .map(|c| (c.clone(), l.epochs.get(&c.id).copied().unwrap_or(0), CancellationToken::new()))
                        .collect();
                    for (c, _, token) in &items {
                        if let Some(prev) = l.reopening.insert(c.id.clone(), token.clone()) {
                            prev.cancel();
                        }
                    }
                    items
                })
                .unwrap_or_default();
            for (c, _, _) in &lost {
                beat.down.insert(c.id.clone());
                beat.start(&c.id);
            }
            // the spawned loop has no console scope of its own: one per connection checked
            // each one leaves lost as soon as its own reopen answers: a run that loses it again while the others are
            // still reopening puts it back, and that stays. If drop_conn or open_connection runs while reopen is in
            // flight, token cancels reopen immediately; if reopen finished right as drop_conn ran (and no new open
            // followed), close_all cleans it up without touching a newer open.
            let reopened = join_all(lost.iter().map(|(c, epoch, token)| async {
                let work = console::scope(&c.id, Who::App, "Heartbeat", tokio::time::timeout(BEAT_WAIT, state.reopen(c)));
                let up = tokio::select! {
                    biased;
                    _ = token.cancelled() => None,
                    r = work => Some(matches!(r, Ok(Ok(())))),
                };
                let (stale, should_close) = {
                    let mut l = state.lost.lock().unwrap_or_else(std::sync::PoisonError::into_inner);
                    let changed = l.epochs.get(&c.id).copied().unwrap_or(0) != *epoch;
                    if !changed {
                        l.reopening.remove(&c.id);
                        if up == Some(true) {
                            l.conns.remove(&c.id);
                        }
                    }
                    (changed, changed && up == Some(true) && l.closed.contains(&c.id))
                };
                if stale {
                    if should_close {
                        state.close_all(&c.id);
                    }
                    return (c.id.clone(), None);
                }
                (c.id.clone(), up)
            }))
            .await;
            for (id, up) in reopened {
                if let Some(up) = up {
                    beat.done(&id, Some(up));
                } else {
                    beat.down.remove(&id);
                }
            }
            // every driver's open connections at once
            let checked = join_all(driver::ALL.iter().map(|d| d.heartbeat(&state, global, &beat))).await;
            for (id, up) in checked.into_iter().flatten() {
                beat.done(&id, up);
            }
        }
    });
}

#[cfg(test)]
mod fk_tests;
#[cfg(test)]
mod host_tests;
#[cfg(test)]
mod quality_review_tests;
#[cfg(test)]
mod review_live_tests;
#[cfg(test)]
mod seed_tests;
#[cfg(test)]
mod tests;

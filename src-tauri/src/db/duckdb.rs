//! DuckDB: a .duckdb file on this Mac, opened by the ypacapy-duckdb driver, a helper program downloaded on first use
//! (drivers/duckdb). DuckDB's C++ is most of an app's size, so it isn't in ypacapy itself. The app starts one helper
//! per file and talks to it over stdin and stdout, one JSON message a line (ypacapy_duckdb_proto). The same rule as
//! the other engines: ypacapy only runs catalog reads and limited reads on its own.
//! - one helper, so one DuckDB database, per file. DuckDB's file lock is per process, so two helpers on one file here
//!   would shut each other out: every connection, Test and run on a file goes through the helper already open on it. A
//!   file open read only on one connection and read-write on another is refused, as one database can't be both.
//! - a helper that quits (a crash, or Settings > Drivers removing it) fails what's waiting on it with "The DuckDB
//!   driver quit: …". A run says DuckDB stopped and offers Reconnect; the next use starts a fresh helper. Its last
//!   connection closing closes its stdin, and it exits on its own, letting go of the file.
//! - Read only opens the file with access_mode=read_only: other programs may read it too, nothing here writes to it.
//!   Read-write takes DuckDB's write lock, which no other program shares while ypacapy holds it.
//! - a file that isn't there is made when the connection opens (read-write only). Test never makes it.
//! - extensions: autoinstall and autoload of known extensions are off unless the connection's Advanced tab turns them
//!   on. Parquet and JSON are built in. A typed INSTALL or LOAD still works, and the guard asks about it.
//! - each run gets a session of its own on the file's database (a DuckDB connection in the helper): a USE or SET lasts
//!   for that run. Statements go one by one; the row limit is written into the one query without a limit of its own, as
//!   on PostgreSQL. Progress is DuckDB's own estimate, asked for while the statement runs. Cancel and the statement
//!   timeout interrupt the session; DuckDB stops between chunks and rolls back what the statement changed.
//! - the tree reads duckdb_tables(), whose estimated_size is DuckDB's own row estimate (metadata, never a count)
//!
//! `run` is the console's run. The helper writes the grid's text and the type names itself.

use std::collections::{HashMap, VecDeque};
use std::path::{Path, PathBuf};
use std::process::{ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{LazyLock, Mutex as StdMutex, MutexGuard, PoisonError, Weak};

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdout, Command};
use tokio::sync::{mpsc, oneshot, watch};
use ypacapy_duckdb_proto::{self as proto, Op, Reply};

use super::*;

mod ddl;
mod edits;
mod run;

#[cfg(test)]
mod tests;

pub use edits::apply_edits;
pub use run::run;

/// How every error of a helper that quit starts: "The DuckDB driver quit: signal 11 (SIGSEGV)"
pub const DUCKDB_QUIT: &str = "The DuckDB driver quit";

/// The helper installed speaks another version of the messages than this ypacapy
pub const DUCKDB_OUTDATED: &str = "The DuckDB driver is out of date.";

/// How many of the helper's last stderr lines a crash's message keeps: what it said on its way out
const STDERR_KEEP: usize = 5;

/// How long an open waits for the last helper on its file to exit: DuckDB's lock on it is that helper's until it does
const EXIT_WAIT: Duration = Duration::from_secs(10);

fn lock<T>(m: &StdMutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the helper owes answers to, by request id. `gone`: it quit, in words; every call after fails with them.
#[derive(Default)]
struct Waiting {
    calls: HashMap<u64, oneshot::Sender<proto::Answer>>,
    gone: Option<String>,
}

/// One helper, the database open in it shared by every connection on its file
pub(super) struct Db {
    /// lines to its stdin, written in order by a task of their own, so a call dropped halfway never leaves half a line.
    /// Dropped with the last connection: its stdin closes and it exits.
    lines: mpsc::UnboundedSender<String>,
    waiting: Arc<StdMutex<Waiting>>,
    next: AtomicU64,
    /// kills it (stop_all)
    kill: StdMutex<Option<oneshot::Sender<()>>>,
    /// true once it exited (its sender dropped: the runtime that watched it is gone, which counts too)
    exited: watch::Receiver<bool>,
    read_only: bool,
}

/// The helper answered with something its request doesn't answer with
fn unexpected() -> String {
    "The DuckDB driver gave an answer ypacapy didn't expect.".into()
}

impl Db {
    /// The helper started and past its hello, nothing open in it yet; with DuckDB's version as it says it. Err: not
    /// installed (DUCKDB_MISSING, as the frontend matches it), out of date, or it wouldn't start.
    async fn start(read_only: bool) -> Result<(Db, String), String> {
        let path = crate::drivers::duckdb_path()?;
        let mut child = Command::new(&path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Couldn't start the DuckDB driver: {e}"))?;
        let (Some(mut stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            return Err("Couldn't start the DuckDB driver: no pipes to it".into());
        };
        let (lines, mut out) = mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            while let Some(l) = out.recv().await {
                // a pipe that broke: it's going, and the watch below tells everyone why
                if stdin.write_all(l.as_bytes()).await.is_err() {
                    break;
                }
            }
        });
        let waiting = Arc::new(StdMutex::new(Waiting::default()));
        let (kill, killed) = oneshot::channel();
        let (done, exited) = watch::channel(false);
        tokio::spawn(watch_over(child, stdout, stderr, killed, waiting.clone(), done));
        let db = Db { lines, waiting, next: AtomicU64::new(1), kill: StdMutex::new(Some(kill)), exited, read_only };
        match db.call(Op::Hello).await {
            Ok(Reply::Hello { protocol, duckdb, .. }) if protocol == proto::PROTOCOL => Ok((db, duckdb)),
            Err(e) if e.starts_with(DUCKDB_QUIT) => Err(e),
            // another version, or one too old to know hello
            _ => Err(DUCKDB_OUTDATED.into()),
        }
    }

    /// One request and its answer: DuckDB's error as its words; a helper that quit as DUCKDB_QUIT's
    async fn call(&self, op: Op) -> Result<Reply, String> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        {
            let mut w = lock(&self.waiting);
            if let Some(gone) = &w.gone {
                return Err(gone.clone());
            }
            w.calls.insert(id, tx);
        }
        match serde_json::to_string(&proto::Request { id, op }) {
            // not sent (its writer is gone): it's quitting, and the watch fails this call with why
            Ok(line) => drop(self.lines.send(line + "\n")),
            Err(e) => {
                lock(&self.waiting).calls.remove(&id);
                return Err(e.to_string());
            }
        }
        match rx.await {
            Ok(proto::Answer::Ok(r)) => Ok(r),
            Ok(proto::Answer::Err(e)) => Err(e),
            Err(_) => Err(lock(&self.waiting).gone.clone().unwrap_or_else(|| format!("{DUCKDB_QUIT}."))),
        }
    }

    /// A request whose answer nobody waits for (closing a session, an interrupt from a stop that can't wait)
    fn tell(&self, op: Op) {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        if let Ok(line) = serde_json::to_string(&proto::Request { id, op }) {
            let _ = self.lines.send(line + "\n");
        }
    }

    /// Still running: it hasn't quit
    fn alive(&self) -> bool {
        lock(&self.waiting).gone.is_none() && !*self.exited.borrow() && self.exited.has_changed().is_ok()
    }

    fn kill(&self) {
        if let Some(k) = lock(&self.kill).take() {
            let _ = k.send(());
        }
    }
}

/// The helper's answers to whoever waits on them, its last stderr lines, and its exit: once it's gone, every call
/// waiting and every one after fails with DUCKDB_QUIT's words, and `done` says it exited
async fn watch_over(
    mut child: Child,
    stdout: ChildStdout,
    stderr: ChildStderr,
    killed: oneshot::Receiver<()>,
    waiting: Arc<StdMutex<Waiting>>,
    done: watch::Sender<bool>,
) {
    let reading = async {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            // an answer nobody waits for any more (a closed session's, a run that stopped) is let go
            if let Ok(r) = serde_json::from_str::<proto::Response>(&line) {
                if let Some(tx) = lock(&waiting).calls.remove(&r.id) {
                    let _ = tx.send(r.answer);
                }
            }
        }
    };
    let mut tail = VecDeque::new();
    let errors = async {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            if tail.len() == STDERR_KEEP {
                tail.pop_front();
            }
            tail.push_back(l);
        }
    };
    let exit = async {
        // a dropped kill (the helper let go of the normal way) never kills it
        let status = tokio::select! {
            s = child.wait() => Some(s),
            Ok(()) = killed => None,
        };
        match status {
            Some(s) => s,
            None => {
                let _ = child.start_kill();
                child.wait().await
            }
        }
    };
    let ((), (), status) = tokio::join!(reading, errors, exit);
    let text = quit_words(status, &tail);
    {
        let mut w = lock(&waiting);
        for (_, tx) in w.calls.drain() {
            let _ = tx.send(proto::Answer::Err(text.clone()));
        }
        w.gone = Some(text);
    }
    let _ = done.send(true);
}

/// "The DuckDB driver quit: signal 11 (SIGSEGV)", and what it said on stderr last
fn quit_words(status: std::io::Result<ExitStatus>, tail: &VecDeque<String>) -> String {
    let how = match status {
        Ok(s) => exit_words(s),
        Err(e) => e.to_string(),
    };
    let said: Vec<&str> = tail.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    if said.is_empty() {
        format!("{DUCKDB_QUIT}: {how}")
    } else {
        format!("{DUCKDB_QUIT}: {how}\n{}", said.join("\n"))
    }
}

/// "signal 11 (SIGSEGV)", "exit code 1"
fn exit_words(s: ExitStatus) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(n) = s.signal() {
            return match signal_name(n) {
                Some(name) => format!("signal {n} ({name})"),
                None => format!("signal {n}"),
            };
        }
    }
    match s.code() {
        Some(c) => format!("exit code {c}"),
        None => s.to_string(),
    }
}

/// The signals a crash or a kill comes as
#[cfg(unix)]
fn signal_name(n: i32) -> Option<&'static str> {
    Some(match n {
        1 => "SIGHUP",
        2 => "SIGINT",
        3 => "SIGQUIT",
        4 => "SIGILL",
        5 => "SIGTRAP",
        6 => "SIGABRT",
        8 => "SIGFPE",
        9 => "SIGKILL",
        #[cfg(target_os = "macos")]
        10 => "SIGBUS",
        #[cfg(not(target_os = "macos"))]
        7 => "SIGBUS",
        11 => "SIGSEGV",
        13 => "SIGPIPE",
        15 => "SIGTERM",
        _ => return None,
    })
}

/// A file's helper, and its exit to wait for after the last connection lets go of it
type Held = (Weak<Db>, watch::Receiver<bool>);

/// The helpers open in this process, by the file's full path: gone once the last connection on one closes and it exits
static FILES: LazyLock<tokio::sync::Mutex<HashMap<PathBuf, Held>>> = LazyLock::new(Default::default);

/// Settings > Drivers is removing or replacing the helper: every one running is killed and forgotten. Their
/// connections' next run fails as the driver quitting, and the one after starts the new helper.
pub async fn stop_all() {
    let mut files = FILES.lock().await;
    for (db, _) in files.drain().map(|(_, v)| v) {
        if let Some(db) = db.upgrade() {
            db.kill();
        }
    }
}

pub struct DkOpen {
    db: Arc<Db>,
    /// "DuckDB v2.0.1"
    pub server: String,
}

/// An SQLite file starts with these 16 bytes
const SQLITE_MAGIC: &[u8; 16] = b"SQLite format 3\0";

/// What Test and Connect say about a file that's SQLite's (ConnectModal offers Switch to SQLite on these words)
pub(super) const SQLITE_FILE: &str = "That's an SQLite file, not DuckDB.";

/// The connection's file, with ~ expanded
fn file_of(conn: &Conn) -> Result<PathBuf, String> {
    file(&conn.file).ok_or_else(|| "Choose the database file".to_string())
}

/// The file's name, as messages name it: funnels.duckdb
fn short(path: &Path) -> String {
    path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| path.display().to_string())
}

/// The key FILES keeps a file under: its full path, links resolved; a file not made yet by its folder's
fn key_of(path: &Path) -> PathBuf {
    if let Ok(p) = std::fs::canonicalize(path) {
        return p;
    }
    match (path.parent().and_then(|d| std::fs::canonicalize(if d.as_os_str().is_empty() { Path::new(".") } else { d }).ok()), path.file_name()) {
        (Some(d), Some(n)) => d.join(n),
        _ => path.to_path_buf(),
    }
}

/// Whether the file is SQLite's, by its first bytes
fn is_sqlite(path: &Path) -> bool {
    use std::io::Read;
    let mut head = [0u8; 16];
    std::fs::File::open(path).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == SQLITE_MAGIC
}

/// DuckDB's lock error, in words: "python3.12 (PID 41207) has funnels.duckdb open to write, …"
fn lock_words(text: &str, path: &Path) -> Option<String> {
    if !text.contains("Could not set lock on file") {
        return None;
    }
    // "Conflicting lock is held in /opt/homebrew/bin/python3.12 (PID 41207) by user rina."
    let who = text.split("Conflicting lock is held in ").nth(1).and_then(|r| {
        let (prog, rest) = r.split_once(" (PID ")?;
        let pid = rest.split(')').next()?;
        let prog = prog.rsplit('/').next().unwrap_or(prog);
        Some(format!("{prog} (PID {pid})"))
    });
    Some(format!(
        "{} has {} open to write, and DuckDB lets only one program in while it does. Close it there and try again.",
        who.unwrap_or_else(|| "Another program".into()),
        short(path)
    ))
}

/// The database on the connection's file: the helper already open on it in this process, else one started now
async fn open_db(conn: &Conn) -> Result<Arc<Db>, String> {
    open_file(&file_of(conn)?, conn.read_only, conn.extensions).await
}

/// The database on `path`, opened `read_only` or not, extensions loading on their own or not
async fn open_file(path: &Path, read_only: bool, extensions: bool) -> Result<Arc<Db>, String> {
    let key = key_of(path);
    let mut files = FILES.lock().await;
    if let Some((db, exited)) = files.get(&key) {
        if let Some(db) = db.upgrade().filter(|d| d.alive()) {
            if db.read_only != read_only {
                return Err(format!(
                    "{} is already open {} on another connection here, and one file can't be open both ways. Close that connection's tab first.",
                    short(path),
                    if db.read_only { "read only" } else { "read-write" }
                ));
            }
            return Ok(db);
        }
        // the last helper on the file may still be letting go of it: DuckDB's lock is its own until it exits
        let mut exited = exited.clone();
        let _ = tokio::time::timeout(EXIT_WAIT, exited.wait_for(|e| *e)).await;
        files.remove(&key);
    }
    files.retain(|_, (db, exited)| db.strong_count() > 0 || !*exited.borrow());
    if !path.exists() && read_only {
        return Err(format!("There's no file at {}. Read only opens a file that's there; it never makes one.", path.display()));
    }
    if is_sqlite(path) {
        return Err(SQLITE_FILE.into());
    }
    let (db, _) = Db::start(read_only).await?;
    // DuckDB's words when it won't open, the lock's in plain ones
    db.call(Op::Open { path: path.to_string_lossy().into_owned(), read_only, extensions }).await.map_err(|e| lock_words(&e, path).unwrap_or(e))?;
    let db = Arc::new(db);
    files.insert(key, (Arc::downgrade(&db), db.exited.clone()));
    Ok(db)
}

/// A catalog read on a session of its own: rows as text, nothing capped
async fn read(db: &Db, sql: &str, params: &[&str]) -> Result<TextRows, String> {
    match db.call(Op::Read { sql: sql.to_string(), params: params.iter().map(|p| p.to_string()).collect() }).await? {
        Reply::Rows { rows } => Ok(rows),
        _ => Err(unexpected()),
    }
}

/// "DuckDB v2.0.1"
async fn version(db: &Db) -> Result<String, String> {
    Ok(format!("DuckDB {}", first(&read(db, "select version()", &[]).await?)))
}

/// The connection's open file; one whose helper quit since (a crash, Settings > Drivers) is let go and opened again,
/// so the tree doesn't keep failing on a helper that's gone
pub(super) async fn opened(state: &DbState, conn: &Conn) -> Result<Arc<DkOpen>, String> {
    let o = state.open::<DkOpen>(conn, "").await?;
    if o.db.alive() {
        return Ok(o);
    }
    drop(o);
    kept::close::<DkOpen>(state, &conn.id);
    Ok(state.open::<DkOpen>(conn, "").await?)
}

/// Fixture files for the tests: `sql` run as one batch on a session of the file's database, opened read-write through
/// FILES, so a connection the test opens on the file shares it
#[cfg(test)]
pub(crate) async fn test_exec(path: &Path, sql: &str) -> Result<(), String> {
    let db = open_file(path, false, false).await?;
    let sid = match db.call(Op::Session { schema: None, progress: false }).await? {
        Reply::Session { sid } => sid,
        _ => return Err(unexpected()),
    };
    let out = db.call(Op::Batch { sid, sql: sql.to_string() }).await.map(|_| ());
    db.tell(Op::Close { sid });
    out
}

impl DkOpen {
    /// A catalog read, in the console history
    pub(in crate::db) async fn rows(&self, sql: &str, params: &[&str]) -> Result<TextRows, String> {
        console::sent(console::with_binds(sql, params, Marks::Dollar)).run(read(&self.db, sql, params), rows_text, String::clone).await
    }
}

/// The connection's DuckDB file, opened on first use and kept for the session. Closing lets go of it: its helper
/// exits once no other connection or run holds it.
impl Kept for DkOpen {
    type Key = PerConn;
    /// A file that doesn't open was refused (a lock, a path, the driver not installed), never lost
    async fn connect(conn: &Conn, _key: &PerConn, _secret: Option<String>) -> Result<Self, OpenErr> {
        let db = open_db(conn).await.map_err(OpenErr::refused)?;
        let server = version(&db).await.map_err(OpenErr::refused)?;
        Ok(DkOpen { db, server })
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// Never asked: a file doesn't drop like a server does, so the heartbeat doesn't ping it (as SQLite's)
    async fn beat(&self) -> Option<bool> {
        None
    }
}

/// "5 tables and 2 views in main"
async fn contents(db: &Db) -> Result<String, String> {
    let n = async |sql: &str| read(db, sql, &[]).await.map(|r| first(&r).parse::<usize>().unwrap_or(0));
    let tables = n("select count(*) from duckdb_tables() where database_name = current_database() and schema_name = 'main' and not temporary").await?;
    let views =
        n("select count(*) from duckdb_views() where database_name = current_database() and schema_name = 'main' and not internal and not temporary").await?;
    Ok(format!("{} and {} in main", console::count(tables, "table"), console::count(views, "view")))
}

/// New connection > Test: the file opened the way Connect opens it, DuckDB's version and what main holds, and let go
/// again. A file that isn't there yet is never made: Connect makes it. The driver not installed is DUCKDB_MISSING's
/// words as they are, which the connect dialog reads.
pub async fn test(conn: &Conn) -> Result<TestResult, String> {
    let t = Instant::now();
    let path = file_of(conn)?;
    if !path.exists() && !conn.read_only {
        // DuckDB's version from the helper's hello: nothing opens, nothing is written anywhere
        let (_, v) = Db::start(false).await?;
        let ms = t.elapsed().as_millis() as u64;
        let note = format!("There's no file at {} yet. Connect makes an empty DuckDB database there.", path.display());
        let v = if v.starts_with('v') { v } else { format!("v{v}") };
        return Ok(TestResult { server: format!("DuckDB {v}"), ms, note: Some(note), mismatch: Some(Mismatch::NoFile) });
    }
    if is_sqlite(&path) {
        let ms = t.elapsed().as_millis() as u64;
        return Ok(TestResult { server: "SQLite".into(), ms, note: Some(SQLITE_FILE.into()), mismatch: Some(Mismatch::Engine { engine: Engine::Sqlite }) });
    }
    let db = open_db(conn).await?;
    let server = version(&db).await?;
    let ms = t.elapsed().as_millis() as u64;
    Ok(TestResult { server, ms, note: Some(contents(&db).await?), mismatch: None })
}

/// The query line: no databases to pick (the file is the database), its schemas with main first
pub async fn open_info(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let o = opened(state, conn).await?;
    let rows = o
        .rows(
            "select schema_name from duckdb_schemas() where database_name = current_database() and schema_name not in ('information_schema', 'pg_catalog') order by schema_name <> 'main', schema_name",
            &[],
        )
        .await?;
    let schemas = first_col(rows);
    Ok(OpenInfo { server: o.server.clone(), databases: vec![], database: String::new(), schemas, default_schema: "main".into() })
}

// ---------- catalog ----------

/// One schema of the tree: tables with DuckDB's row estimate, views, and macros (the tree's functions)
pub async fn schema_objects(state: &DbState, conn: &Conn, schema: &str) -> Result<SchemaObjects, String> {
    let o = opened(state, conn).await?;
    let tables = o
        .rows("select table_name, estimated_size::varchar from duckdb_tables() where database_name = current_database() and schema_name = $1 and not temporary order by table_name", &[schema])
        .await?;
    let views = o
        .rows("select view_name from duckdb_views() where database_name = current_database() and schema_name = $1 and not internal and not temporary order by view_name", &[schema])
        .await?;
    let macros = o
        .rows(
            "select distinct function_name from duckdb_functions() where database_name = current_database() and schema_name = $1 and not internal and function_type in ('macro', 'table_macro') order by function_name",
            &[schema],
        )
        .await?;
    let mut out: Vec<TreeTable> = tables.iter().map(|r| TreeTable { name: col(r, 0), kind: "table".into(), estimate: col(r, 1).parse().ok() }).collect();
    out.extend(views.iter().map(|r| TreeTable { name: col(r, 0), kind: "view".into(), estimate: None }));
    out.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(SchemaObjects { tables: out, functions: macros.iter().map(|r| col(r, 0)).collect(), ..Default::default() })
}

/// The table's primary key columns, from duckdb_constraints()
async fn primary_key(o: &DkOpen, schema: &str, table: &str) -> Result<Vec<String>, String> {
    let rows = o
        .rows(
            "select unnest(constraint_column_names) from duckdb_constraints() where database_name = current_database() and schema_name = $1 and table_name = $2 and constraint_type = 'PRIMARY KEY'",
            &[schema, table],
        )
        .await?;
    Ok(rows.iter().map(|r| col(r, 0)).collect())
}

pub async fn table_columns(state: &DbState, conn: &Conn, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
    let o = opened(state, conn).await?;
    let rows = o
        .rows("select column_name, data_type from duckdb_columns() where database_name = current_database() and schema_name = $1 and table_name = $2 order by column_index", &[schema, table])
        .await?;
    let pk = primary_key(&o, schema, table).await?;
    Ok(rows
        .iter()
        .map(|r| {
            let ty = col(r, 1);
            ColumnBrief { name: col(r, 0), ty: ty.to_lowercase(), primary: pk.contains(&col(r, 0)), enum_values: enum_labels(&ty) }
        })
        .collect())
}

/// The method an index of a key (PRIMARY KEY, UNIQUE) goes by in the Indexes tab. The column editor tells these from
/// the ones CREATE INDEX made, since DuckDB alters a table with one of those only to add a column.
const KEY_INDEX: &str = "constraint";

/// An index's columns as the Indexes tab lists them: duckdb_indexes() writes them as a list of expressions,
/// ['"name"', 'lower(b)'], each quoted the way it was written
fn index_columns(exprs: &str) -> Vec<String> {
    let inner = exprs.trim().trim_start_matches('[').trim_end_matches(']');
    inner
        .split("', '")
        .map(|e| {
            let e = e.trim().trim_matches('\'');
            match e.strip_prefix('"').and_then(|x| x.strip_suffix('"')) {
                Some(x) if !x.contains('"') => x.to_string(),
                _ => e.to_string(),
            }
        })
        .filter(|e| !e.is_empty())
        .collect()
}

/// A table's columns, its primary key, unique constraints and indexes, and its foreign keys
pub async fn table_info(state: &DbState, conn: &Conn, schema: &str, table: &str) -> Result<TableInfo, String> {
    let o = opened(state, conn).await?;
    let p = [schema, table];
    let cols = o
        .rows(
            "select column_name, data_type, is_nullable::varchar, column_default from duckdb_columns() where database_name = current_database() and schema_name = $1 and table_name = $2 order by column_index",
            &p,
        )
        .await?;
    // the key columns as JSON arrays: exact whatever the names hold
    let cons = o
        .rows(
            "select constraint_type, coalesce(constraint_name, ''), to_json(constraint_column_names)::varchar, coalesce(referenced_table, ''), to_json(referenced_column_names)::varchar \
             from duckdb_constraints() where database_name = current_database() and schema_name = $1 and table_name = $2 \
             and constraint_type in ('PRIMARY KEY', 'UNIQUE', 'FOREIGN KEY') order by constraint_index",
            &p,
        )
        .await?;
    let list = |r: &[Option<String>], i: usize| serde_json::from_str::<Vec<String>>(&col(r, i)).unwrap_or_default();
    let names = |r: &[Option<String>]| list(r, 2);
    let mut idx: Vec<TableIndex> = vec![];
    let mut fks: Vec<TableKey> = vec![];
    for r in &cons {
        match col(r, 0).as_str() {
            "PRIMARY KEY" => idx
                .insert(0, TableIndex::new(Some(col(r, 1)).filter(|n| !n.is_empty()).unwrap_or_else(|| "primary key".into()), names(r), KEY_INDEX, true, true)),
            "UNIQUE" => {
                idx.push(TableIndex::new(Some(col(r, 1)).filter(|n| !n.is_empty()).unwrap_or_else(|| "unique".into()), names(r), KEY_INDEX, true, false))
            }
            _ => {
                // a key references a table of its own schema
                let to = list(r, 4);
                let target = FkTarget { schema: schema.to_string(), table: col(r, 3), columns: to.clone() };
                fks.push(TableKey::new(col(r, 1), names(r), format!("{}({})", col(r, 3), to.join(", ")), "", target))
            }
        }
    }
    let own = o
        .rows("select index_name, coalesce(expressions, ''), is_unique::varchar from duckdb_indexes() where database_name = current_database() and schema_name = $1 and table_name = $2 order by index_name", &p)
        .await?;
    idx.extend(own.iter().map(|r| TableIndex::new(col(r, 0), index_columns(&col(r, 1)), "art", truthy(&col(r, 2)), false)));
    let cols: Vec<ColRow> = cols.iter().map(|r| (col(r, 0), col(r, 1).to_lowercase(), truthy(&col(r, 2)), r.get(3).cloned().flatten(), None)).collect();
    Ok(build_info(cols, idx, fks))
}

/// Sizes (T27): the file's only, as DuckDB splits nothing per table. pragma_database_size's total blocks × block size:
/// the whole file as allocated, free blocks (space DuckDB reuses) included; the write-ahead log isn't counted.
pub async fn sizes(state: &DbState, conn: &Conn, table: Option<&str>) -> Result<Sizes, String> {
    if table.is_some() {
        return Err("DuckDB gives the whole file's size only.".into());
    }
    let o = opened(state, conn).await?;
    let rows = o.rows("select total_blocks * block_size from pragma_database_size() where database_name = current_database()", &[]).await?;
    Ok(Sizes { database: first(&rows).parse().ok(), ..Default::default() })
}

/// DuckDB: a file opened by its helper, so nothing to ping; the schema is one of the file's
pub(in crate::db) struct Duckdb;

impl EngineDriver for Duckdb {
    type Open = DkOpen;
    async fn test(&self, conn: &Conn, _password: Option<String>) -> Result<TestResult, String> {
        test(conn).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        table_columns(state, conn, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        table_info(state, conn, schema, table).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, _database: &str, _schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sizes(state, conn, table).await
    }
    async fn ddl(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        ddl::ddl(state, conn, schema, target).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        apply_edits(req, conn, cx).await
    }
    /// One database per file: the database asked for is the file's
    const DIAGRAMS: bool = true;
    async fn diagram(&self, open: &DkOpen, _conn: &Conn, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        erd::duckdb::diagram(open, schema, picked).await
    }
    async fn links(&self, open: &DkOpen, _conn: &Conn, schema: &str) -> Result<Vec<[String; 2]>, String> {
        erd::duckdb::links(open, schema).await
    }
}

//! DuckDB: a .duckdb file on this Mac, opened in-process through the bundled duckdb crate. The same rule as the other
//! engines: ypacapy only runs catalog reads and limited reads on its own.
//! - one DuckDB database per file in this process. DuckDB's file lock is per process, so two connections on one file
//!   here would not stop each other, and each would keep its own write-ahead log: every connection, Test and run on a
//!   file goes through the database already open on it. A file open read only on one connection and read-write on
//!   another is refused, as one database can't be both.
//! - Read only opens the file with access_mode=read_only: other programs may read it too, nothing here writes to it.
//!   Read-write takes DuckDB's write lock, which no other program shares while ypacapy holds it.
//! - a file that isn't there is made when the connection opens (read-write only). Test never makes it.
//! - extensions: autoinstall and autoload of known extensions are off unless the connection's Advanced tab turns them
//!   on. Parquet and JSON are built in. A typed INSTALL or LOAD still works, and the guard asks about it.
//! - each run gets a connection of its own on the file's database (`try_clone`): a USE or SET lasts for that run.
//!   Statements go one by one; the row limit is written into the one query without a limit of its own, as on
//!   PostgreSQL. Progress is DuckDB's own estimate, polled while the statement runs. Cancel and the statement timeout
//!   interrupt the connection; DuckDB stops between chunks and rolls back what the statement changed.
//! - the tree reads duckdb_tables(), whose estimated_size is DuckDB's own row estimate (metadata, never a count)
//!
//! `values` turns DuckDB's Arrow batches into the grid's text, `run` is the console's run.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::{LazyLock, Mutex as StdMutex, Weak};

use ::duckdb::{AccessMode, Config, Connection};

use super::*;

mod ddl;
mod edits;
mod run;
mod values;

#[cfg(test)]
mod tests;

pub use edits::apply_edits;
pub use run::run;

/// One database open on a file, shared by every connection on it in this process
pub(super) struct Db {
    /// the database's first connection: runs and catalog reads each take a clone of it
    conn: StdMutex<Connection>,
    read_only: bool,
}

impl Db {
    /// A connection of its own on this database, for one run or one catalog read
    fn session(&self) -> Result<Connection, String> {
        let c = self.conn.lock().map_err(|e| e.to_string())?;
        c.try_clone().map_err(|e| e.to_string())
    }
}

/// The databases open in this process, by the file's full path; gone when the last connection on one closes
static FILES: LazyLock<StdMutex<HashMap<PathBuf, Weak<Db>>>> = LazyLock::new(Default::default);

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

/// Opening the file went wrong: DuckDB's words, the lock's in plain ones
fn open_err(e: &::duckdb::Error, path: &Path) -> String {
    let text = e.to_string();
    lock_words(&text, path).unwrap_or(text)
}

/// The database on the connection's file: the one already open in this process, else opened now. Blocking.
fn open_db(conn: &Conn) -> Result<Arc<Db>, String> {
    let path = file_of(conn)?;
    let key = key_of(&path);
    let mut files = FILES.lock().map_err(|e| e.to_string())?;
    files.retain(|_, w| w.strong_count() > 0);
    if let Some(db) = files.get(&key).and_then(Weak::upgrade) {
        if db.read_only != conn.read_only {
            return Err(format!(
                "{} is already open {} on another connection here, and one file can't be open both ways. Close that connection's tab first.",
                short(&path),
                if db.read_only { "read only" } else { "read-write" }
            ));
        }
        return Ok(db);
    }
    if !path.exists() && conn.read_only {
        return Err(format!("There's no file at {}. Read only opens a file that's there; it never makes one.", path.display()));
    }
    if is_sqlite(&path) {
        return Err(SQLITE_FILE.into());
    }
    let mode = if conn.read_only { AccessMode::ReadOnly } else { AccessMode::ReadWrite };
    let config = Config::default().access_mode(mode).and_then(|c| c.enable_autoload_extension(conn.extensions)).map_err(|e| e.to_string())?;
    let c = Connection::open_with_flags(&path, config).map_err(|e| open_err(&e, &path))?;
    let db = Arc::new(Db { conn: StdMutex::new(c), read_only: conn.read_only });
    files.insert(key, Arc::downgrade(&db));
    Ok(db)
}

/// A catalog read on a connection of its own: rows as text, nothing capped. Blocking.
fn read(db: &Db, sql: &str, params: &[&str]) -> Result<TextRows, String> {
    let c = db.session()?;
    let mut st = c.prepare(sql).map_err(|e| e.to_string())?;
    let stream = st.stream_arrow(::duckdb::params_from_iter(params.iter())).map_err(|e| e.to_string())?;
    let mut rows = vec![];
    for b in stream {
        values::rows_into(&b.map_err(|e| e.to_string())?, usize::MAX, &mut rows);
    }
    Ok(rows)
}

/// "DuckDB v2.0.1". Blocking.
fn version(db: &Db) -> Result<String, String> {
    Ok(format!("DuckDB {}", first(&read(db, "select version()", &[])?)))
}

impl DkOpen {
    /// A catalog read, in the console history
    pub(in crate::db) async fn rows(&self, sql: &str, params: &[&str]) -> Result<TextRows, String> {
        let db = self.db.clone();
        let (text, owned): (String, Vec<String>) = (sql.to_string(), params.iter().map(|p| p.to_string()).collect());
        let call = async move {
            tokio::task::spawn_blocking(move || read(&db, &text, &owned.iter().map(String::as_str).collect::<Vec<_>>())).await.map_err(|e| e.to_string())?
        };
        console::sent(console::with_binds(sql, params, Marks::Dollar)).run(call, rows_text, String::clone).await
    }
}

/// The connection's DuckDB file, opened on first use and kept for the session. Closing lets go of it: its database
/// closes once no other connection or run holds it.
impl Kept for DkOpen {
    type Key = PerConn;
    /// In-process: a file that doesn't open was refused (a lock, a path), never lost
    async fn connect(conn: &Conn, _key: &PerConn, _secret: Option<String>) -> Result<Self, OpenErr> {
        let c = conn.clone();
        let (db, server) = tokio::task::spawn_blocking(move || {
            let db = open_db(&c)?;
            let server = version(&db)?;
            Ok::<_, String>((db, server))
        })
        .await
        .map_err(|e| e.to_string())
        .and_then(|r| r)
        .map_err(OpenErr::refused)?;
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

/// "5 tables and 2 views in main". Blocking.
fn contents(db: &Db) -> Result<String, String> {
    let n = |sql: &str| read(db, sql, &[]).map(|r| first(&r).parse::<usize>().unwrap_or(0));
    let tables = n("select count(*) from duckdb_tables() where database_name = current_database() and schema_name = 'main' and not temporary")?;
    let views = n("select count(*) from duckdb_views() where database_name = current_database() and schema_name = 'main' and not internal and not temporary")?;
    Ok(format!("{} and {} in main", console::count(tables, "table"), console::count(views, "view")))
}

/// New connection > Test: the file opened the way Connect opens it, DuckDB's version and what main holds, and let go
/// again. A file that isn't there yet is never made: Connect makes it.
pub async fn test(conn: &Conn) -> Result<TestResult, String> {
    let conn = conn.clone();
    tokio::task::spawn_blocking(move || {
        let t = Instant::now();
        let path = file_of(&conn)?;
        if !path.exists() && !conn.read_only {
            // DuckDB's version from a database in memory: nothing is written anywhere
            let c = Connection::open_in_memory().map_err(|e| e.to_string())?;
            let v: String = c.query_row("select version()", [], |r| r.get(0)).map_err(|e| e.to_string())?;
            let ms = t.elapsed().as_millis() as u64;
            let note = format!("There's no file at {} yet. Connect makes an empty DuckDB database there.", path.display());
            return Ok(TestResult { server: format!("DuckDB {v}"), ms, note: Some(note), mismatch: Some(Mismatch::NoFile) });
        }
        if is_sqlite(&path) {
            let ms = t.elapsed().as_millis() as u64;
            return Ok(TestResult { server: "SQLite".into(), ms, note: Some(SQLITE_FILE.into()), mismatch: Some(Mismatch::Engine { engine: Engine::Sqlite }) });
        }
        let db = open_db(&conn)?;
        let server = version(&db)?;
        let ms = t.elapsed().as_millis() as u64;
        Ok(TestResult { server, ms, note: Some(contents(&db)?), mismatch: None })
    })
    .await
    .map_err(|e| e.to_string())?
}

/// The query line: no databases to pick (the file is the database), its schemas with main first
pub async fn open_info(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let o = state.open::<DkOpen>(conn, "").await?;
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
    let o = state.open::<DkOpen>(conn, "").await?;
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
    let o = state.open::<DkOpen>(conn, "").await?;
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
    let o = state.open::<DkOpen>(conn, "").await?;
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
            "PRIMARY KEY" => idx.insert(0, TableIndex::new(Some(col(r, 1)).filter(|n| !n.is_empty()).unwrap_or_else(|| "primary key".into()), names(r), KEY_INDEX, true, true)),
            "UNIQUE" => idx.push(TableIndex::new(Some(col(r, 1)).filter(|n| !n.is_empty()).unwrap_or_else(|| "unique".into()), names(r), KEY_INDEX, true, false)),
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
    let o = state.open::<DkOpen>(conn, "").await?;
    let rows = o.rows("select total_blocks * block_size from pragma_database_size() where database_name = current_database()", &[]).await?;
    Ok(Sizes { database: first(&rows).parse().ok(), ..Default::default() })
}

/// DuckDB: a file opened in-process, so nothing to ping; the schema is one of the file's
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

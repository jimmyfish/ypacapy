//! PostgreSQL, MySQL, SQLite and CockroachDB on sqlx: a pool per connection and database. The pool and the
//! connection limited to one database, connecting, Test, the query line's info and the heartbeat are here; what sets
//! each engine apart in `dialect`, the tree and a table's catalog in `catalog`, the console's run in `run`, a grid
//! save in `edits`. db.rs keeps what the other engines share.

use futures_util::stream::BoxStream;
pub(in crate::db) use sqlx::mysql::{MySqlConnectOptions, MySqlDatabaseError, MySqlPool, MySqlPoolOptions, MySqlQueryResult, MySqlRow, MySqlSslMode};
pub(in crate::db) use sqlx::postgres::{PgConnectOptions, PgDatabaseError, PgErrorPosition, PgPool, PgPoolOptions, PgQueryResult, PgRow, PgSslMode};
pub(in crate::db) use sqlx::sqlite::{SqliteConnectOptions, SqliteError, SqlitePool, SqlitePoolOptions, SqliteQueryResult, SqliteRow};
pub(in crate::db) use sqlx::{Column, Either, Executor, Row, TypeInfo, ValueRef};

use super::sql_run::Failed;
use super::supabase::{self, TxPooler};
use super::*;
use crate::conns::SslMode;

/// A sqlx pool, by the driver it speaks. Which engine is behind it (PostgreSQL or CockroachDB, MySQL or MariaDB) is
/// the Open's dialect, not the pool's.
pub enum Pool {
    /// PostgreSQL, CockroachDB and Supabase
    Pg(PgPool),
    /// MySQL and MariaDB
    My(MySqlPool),
    Lite(SqlitePool),
}

/// Runs the same block once per driver, with `$p` bound to that driver's pool (concrete types per arm). Declared
/// before the modules below, which use it by its textual scope.
macro_rules! on_pool {
    ($pool:expr, $p:ident => $body:expr) => {
        match $pool {
            Pool::Pg($p) => $body,
            Pool::My($p) => $body,
            Pool::Lite($p) => $body,
        }
    };
}

mod catalog;
mod ddl;
mod dialect;
pub(in crate::db) mod driver;
pub(in crate::db) mod edits;
mod run;
pub(in crate::db) use catalog::*;
pub(in crate::db) use dialect::*;
pub(in crate::db) use run::*;

/// A pool for a connection and database, and what connecting read off it
/// (its fields are the db module's, as when it lived there: the ERD and the edits read them)
pub struct Open {
    pub(in crate::db) pool: Pool,
    /// what sets the engine apart; MySQL's is MariaDB's once the server's version says so
    pub(in crate::db) dialect: &'static Dialect,
    /// "PostgreSQL 16.4"
    pub(in crate::db) server: String,
    /// how runs reach the server's session behind a connection: their own, or Supabase's Transaction pooler's
    pub(in crate::db) backend: Backend,
}

/// The database a connection is limited to: its Database field, when filled (PostgreSQL and MySQL).
/// Which engines limit is EngineSpec::pins_database.
pub(in crate::db) fn pinned(conn: &Conn) -> Option<&str> {
    conn.database.as_deref().map(str::trim).filter(|d| conn.engine.spec().pins_database && !d.is_empty())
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
pub(in crate::db) fn check_schema(conn: &Conn, schema: &str) -> Result<(), String> {
    match pinned(conn) {
        Some(db) if conn.engine.my() && schema != db => Err(outside(db)),
        _ => Ok(()),
    }
}

pub(in crate::db) trait Cells {
    fn cells(&self) -> Vec<Option<String>>;
    /// The storage type of one value, for result columns without a declared type (SQLite expressions).
    fn value_type(&self, i: usize) -> Option<String>;
    /// PostgreSQL: the column's type OID. Raw SQL leaves types sqlx does not know (enums, domains,
    /// extension types) unnamed ("?"); the OID lets one catalog lookup name them.
    fn type_oid(&self, i: usize) -> Option<u32>;
}

/// Raw wire bytes for a non-null value when typed decoding fails (PostgreSQL and MySQL expose them; SQLite's
/// `Vec<u8>` decode already handles any non-null value).
trait RawBytes {
    fn raw_bytes(&self) -> Option<&[u8]>;
}
impl RawBytes for sqlx::postgres::PgValueRef<'_> {
    fn raw_bytes(&self) -> Option<&[u8]> {
        self.as_bytes().ok()
    }
}
impl RawBytes for sqlx::mysql::MySqlValueRef<'_> {
    fn raw_bytes(&self) -> Option<&[u8]> {
        None
    }
}
impl RawBytes for sqlx::sqlite::SqliteValueRef<'_> {
    fn raw_bytes(&self) -> Option<&[u8]> {
        None
    }
}

macro_rules! impl_cells {
    ($row:ty, $oid:expr) => {
        impl Cells for $row {
            fn cells(&self) -> Vec<Option<String>> {
                (0..self.len())
                    .map(|i| {
                        let raw = self.try_get_raw(i).ok()?;
                        if raw.is_null() {
                            return None;
                        }
                        // text protocol (raw SQL) and text casts in catalog queries: the database's own rendering
                        if let Ok(s) = self.try_get_unchecked::<String, _>(i) {
                            return Some(s);
                        }
                        if let Ok(b) = self.try_get_unchecked::<Vec<u8>, _>(i) {
                            return Some(format!("0x{}", hex(&b)));
                        }
                        if let Some(b) = raw.raw_bytes() {
                            return Some(match std::str::from_utf8(b) {
                                Ok(s) => s.to_string(),
                                Err(_) => format!("0x{}", hex(b)),
                            });
                        }
                        Some(format!("<{}>", raw.type_info().name()))
                    })
                    .collect()
            }
            fn value_type(&self, i: usize) -> Option<String> {
                let v = self.try_get_raw(i).ok()?;
                (!v.is_null()).then(|| v.type_info().name().to_lowercase())
            }
            fn type_oid(&self, i: usize) -> Option<u32> {
                let f: fn(&$row, usize) -> Option<u32> = $oid;
                f(self, i)
            }
        }
    };
}
impl_cells!(PgRow, |r, i| r.columns().get(i)?.type_info().oid().map(|o| o.0));
impl_cells!(MySqlRow, |_, _| None);
impl_cells!(SqliteRow, |_, _| None);

/// Raw SQL on one connection, with the lifetimes spelled out: inferring them inside a Send future
/// trips the compiler's higher-ranked Executor bounds.
/// A raw run's items: a statement finished (rows affected) or a row.
pub(in crate::db) type RawItem<D, R> = Result<Either<D, R>, sqlx::Error>;

pub(in crate::db) trait RawExec: Send {
    type Row: Row + Cells + Send;
    type Done: Affected + Send;
    fn stream<'c>(&'c mut self, sql: &'c str) -> BoxStream<'c, RawItem<Self::Done, Self::Row>>;
    fn rows<'c>(&'c mut self, sql: &'c str) -> BoxFuture<'c, Result<Vec<Self::Row>, sqlx::Error>>;
    fn run<'c>(&'c mut self, sql: &'c str) -> BoxFuture<'c, Result<(), sqlx::Error>>;
    /// rows the statement(s) changed
    fn changed<'c>(&'c mut self, sql: &'c str) -> BoxFuture<'c, Result<u64, sqlx::Error>>;
    /// the session is still inside a transaction (a run's begin with no commit); PostgreSQL's search_path is reset on the
    /// way
    fn left_open(&mut self) -> BoxFuture<'_, Result<bool, sqlx::Error>>;
}
macro_rules! impl_raw {
    ($conn:ty, $row:ty, $done:ty, $left_open:path) => {
        impl RawExec for $conn {
            type Row = $row;
            type Done = $done;
            fn stream<'c>(&'c mut self, sql: &'c str) -> BoxStream<'c, RawItem<$done, $row>> {
                sqlx::raw_sql(sql).fetch_many(self)
            }
            // built on the stream: RawSql's own async fetch_all/execute on a connection are not Send-general
            fn rows<'c>(&'c mut self, sql: &'c str) -> BoxFuture<'c, Result<Vec<$row>, sqlx::Error>> {
                Box::pin(async move {
                    let mut s = self.stream(sql);
                    let mut out = vec![];
                    while let Some(x) = s.try_next().await? {
                        if let Either::Right(r) = x {
                            out.push(r);
                        }
                    }
                    Ok(out)
                })
            }
            fn run<'c>(&'c mut self, sql: &'c str) -> BoxFuture<'c, Result<(), sqlx::Error>> {
                Box::pin(async move {
                    let mut s = self.stream(sql);
                    while s.try_next().await?.is_some() {}
                    Ok(())
                })
            }
            fn changed<'c>(&'c mut self, sql: &'c str) -> BoxFuture<'c, Result<u64, sqlx::Error>> {
                Box::pin(async move {
                    let mut s = self.stream(sql);
                    let mut n = 0;
                    while let Some(x) = s.try_next().await? {
                        if let Either::Left(d) = x {
                            n += d.affected();
                        }
                    }
                    Ok(n)
                })
            }
            fn left_open(&mut self) -> BoxFuture<'_, Result<bool, sqlx::Error>> {
                $left_open(self)
            }
        }
    };
}
impl_raw!(sqlx::PgConnection, PgRow, PgQueryResult, pg_open);
impl_raw!(sqlx::MySqlConnection, MySqlRow, MySqlQueryResult, my_open);
impl_raw!(sqlx::SqliteConnection, SqliteRow, SqliteQueryResult, lite_open);

/// PostgreSQL (CockroachDB, Supabase) and MySQL (MariaDB): the server tells the driver after every statement whether
/// its session is in a transaction (ReadyForQuery's status, the OK packet's SERVER_STATUS_IN_TRANS), and sqlx only
/// lets that out through begin_with, which runs its statement and fails with BeginFailed when that leaves no
/// transaction open. `sql` is that statement. Its own Transaction, when there is one, is dropped here: the caller closes
/// the connection.
fn status_open<'c, C: sqlx::Connection>(c: &'c mut C, sql: &'static str) -> BoxFuture<'c, Result<bool, sqlx::Error>> {
    Box::pin(async move {
        match c.begin_with(sql).await {
            Ok(_) => Ok(true),
            Err(sqlx::Error::BeginFailed) => Ok(false),
            Err(e) => Err(e),
        }
    })
}

/// PostgreSQL's: the statement also puts back the search_path the run set for its tab, since the pool hands the
/// connection to catalog reads next, and what format_type and pg_get_expr leave out of a name depends on it
fn pg_open(c: &mut sqlx::PgConnection) -> BoxFuture<'_, Result<bool, sqlx::Error>> {
    status_open(c, "reset search_path")
}

/// MySQL's: `select 1` changes nothing
fn my_open(c: &mut sqlx::MySqlConnection) -> BoxFuture<'_, Result<bool, sqlx::Error>> {
    status_open(c, "select 1")
}

/// SQLite: sqlx keeps its autocommit reading to itself, and its begin_with would count a transaction that isn't
/// there. BEGIN fails inside a transaction; outside one it's undone at once (deferred, so it takes no lock).
fn lite_open(c: &mut sqlx::SqliteConnection) -> BoxFuture<'_, Result<bool, sqlx::Error>> {
    Box::pin(async move {
        match c.run("begin; rollback").await {
            Ok(()) => Ok(false),
            Err(sqlx::Error::Database(_)) => Ok(true),
            Err(e) => Err(e),
        }
    })
}

pub(in crate::db) trait Affected {
    fn affected(&self) -> u64;
}
macro_rules! impl_affected {
    ($t:ty) => {
        impl Affected for $t {
            fn affected(&self) -> u64 {
                self.rows_affected()
            }
        }
    };
}
impl_affected!(PgQueryResult);
impl_affected!(MySqlQueryResult);
impl_affected!(SqliteQueryResult);

pub(in crate::db) async fn connect(conn: &Conn, database: &str, password: Option<String>, read_only: bool, max: u32) -> Result<Pool, sqlx::Error> {
    let db = Some(database).filter(|d| !d.is_empty()).or(conn.database.as_deref().filter(|d| !d.trim().is_empty()));
    let user = conn.user.clone().filter(|u| !u.trim().is_empty());
    let acquire = conn.connect_wait();
    // a connection without a choice goes by its engine's (Supabase requires SSL)
    let ssl = conn.ssl_mode.unwrap_or(conn.engine.spec().default_ssl);
    let ca = file(&conn.ssl_ca);
    // every other engine goes through its own module, never a sqlx pool
    let d = Dialect::of_conn(conn).map_err(|e| sqlx::Error::Configuration(e.into()))?;
    // SSH tunnel (T29): kept alive by the tunnel registry (or the Test's scope) as long as the pool can use it
    let tunnel = crate::ssh::tunnel_for(conn).await.map_err(|e| sqlx::Error::Configuration(e.into()))?;
    Ok(match d.wire {
        Wire::Pg => {
            let app = conn.app_name.as_deref().map(str::trim).filter(|a| !a.is_empty()).unwrap_or("ypacapy");
            let mut o = PgConnectOptions::new()
                .host(&host_of(conn))
                .port(port_of(conn))
                .ssl_mode(match ssl {
                    SslMode::Disable => PgSslMode::Disable,
                    SslMode::Prefer => PgSslMode::Prefer,
                    SslMode::Require => PgSslMode::Require,
                    SslMode::VerifyCa => PgSslMode::VerifyCa,
                    SslMode::VerifyFull => PgSslMode::VerifyFull,
                })
                .application_name(app);
            if let Some(ca) = &ca {
                o = o.ssl_root_cert(ca);
            }
            // CockroachDB: a client certificate signs the user in; its key may sit in the same file
            if let Some(cert) = file(&conn.tls_cert).filter(|_| d.client_cert) {
                o = o.ssl_client_key(file(&conn.tls_key).unwrap_or_else(|| cert.clone())).ssl_client_cert(cert);
            }
            if let Some(u) = &user {
                o = o.username(u);
            }
            if let Some(d) = db {
                o = o.database(d);
            }
            if let Some(pw) = &password {
                o = o.password(pw);
            }
            // TODO: unverified through Supavisor (Supabase's poolers), which may not pass startup options on
            if read_only {
                o = o.options([("default_transaction_read_only", "on")]);
            }
            // through a tunnel: on unix, a socket the tunnel forwards. host() stays the server's own, which TLS checks
            // the certificate against and Supabase's pooler detection reads; a TCP address would replace it.
            if let Some(t) = &tunnel {
                #[cfg(unix)]
                {
                    let path = t.unix_socket(&format!(".s.PGSQL.{}", port_of(conn))).await.map_err(|e| sqlx::Error::Configuration(e.into()))?;
                    // sqlx takes the socket's folder and adds .s.PGSQL.<port> itself
                    o = o.socket(path.parent().unwrap_or(&path));
                }
                #[cfg(not(unix))]
                {
                    o = o.host("127.0.0.1").port(t.local_addr().port());
                }
            }
            let o = if conn.tx_pooler() { TxPooler::options(o) } else { o };
            Pool::Pg(PgPoolOptions::new().max_connections(max).test_before_acquire(true).acquire_timeout(acquire).connect_with(o).await?)
        }
        Wire::My => {
            let mut o = MySqlConnectOptions::new().host(&host_of(conn)).port(port_of(conn)).ssl_mode(match ssl {
                SslMode::Disable => MySqlSslMode::Disabled,
                SslMode::Prefer => MySqlSslMode::Preferred,
                SslMode::Require => MySqlSslMode::Required,
                SslMode::VerifyCa => MySqlSslMode::VerifyCa,
                SslMode::VerifyFull => MySqlSslMode::VerifyIdentity,
            });
            if let Some(ca) = &ca {
                o = o.ssl_ca(ca);
            }
            if let Some(u) = &user {
                o = o.username(u);
            }
            if let Some(d) = db {
                o = o.database(d);
            }
            if let Some(pw) = &password {
                o = o.password(pw);
            }
            // through a tunnel: as PostgreSQL's above, host() stays for TLS's name check
            if let Some(t) = &tunnel {
                #[cfg(unix)]
                {
                    o = o.socket(t.unix_socket("mysql.sock").await.map_err(|e| sqlx::Error::Configuration(e.into()))?);
                }
                #[cfg(not(unix))]
                {
                    o = o.host("127.0.0.1").port(t.local_addr().port());
                }
            }
            let opts = MySqlPoolOptions::new().max_connections(max).test_before_acquire(true).acquire_timeout(acquire).after_connect(move |c, _| {
                Box::pin(async move {
                    if read_only {
                        c.execute("SET SESSION TRANSACTION READ ONLY").await?;
                    }
                    Ok(())
                })
            });
            Pool::My(opts.connect_with(o).await?)
        }
        Wire::Lite => {
            let file = conn.file.clone().unwrap_or_default();
            // opened in place, never created or copied
            let o = SqliteConnectOptions::new().filename(crate::paths::expand_tilde(file.trim())).create_if_missing(false).read_only(read_only);
            Pool::Lite(SqlitePoolOptions::new().max_connections(max).test_before_acquire(true).acquire_timeout(acquire).connect_with(o).await?)
        }
    })
}

/// Text rows of a catalog query; every selected value is cast to text in the SQL itself.
/// Each call is one console history entry, its binds shown after the SQL.
pub(in crate::db) async fn catalog(pool: &Pool, sql: &str, binds: &[&str]) -> Result<Vec<Vec<Option<String>>>, sqlx::Error> {
    let fetch = async {
        on_pool!(pool, p => {
            let mut q = sqlx::query(sql);
            for b in binds {
                q = q.bind(b.to_string());
            }
            let rows = q.fetch_all(p).await?;
            Ok::<_, sqlx::Error>(rows.iter().map(|r| r.cells()).collect::<Vec<_>>())
        })
    };
    console::sent(console::with_binds(sql, binds, pool.marks())).run(fetch, rows_text, err_text).await
}

/// Raw SQL (text protocol), rows only. One console history entry per call.
pub(in crate::db) async fn raw_rows(pool: &Pool, sql: &str) -> Result<Vec<Vec<Option<String>>>, sqlx::Error> {
    console::sent(sql).run(fetch_raw(pool, sql), rows_text, err_text).await
}

/// raw_rows without the history entry, for callers that record their own (the cancel statement)
pub(in crate::db) async fn fetch_raw(pool: &Pool, sql: &str) -> Result<Vec<Vec<Option<String>>>, sqlx::Error> {
    on_pool!(pool, p => {
        let rows = sqlx::raw_sql(sql).fetch_all(p).await?;
        Ok(rows.iter().map(|r| r.cells()).collect())
    })
}

/// The server's name and version, as the query line shows it ("PostgreSQL 16.4"), and the dialect it speaks: `d`,
/// the connection's, unless the version says otherwise (MariaDB behind a MySQL connection)
pub(in crate::db) async fn server_version(pool: &Pool, d: &'static Dialect) -> Result<(String, &'static Dialect), sqlx::Error> {
    let (server, other) = (d.version)(&first(&raw_rows(pool, d.version_sql).await?));
    Ok((server, other.unwrap_or(d)))
}

impl Open {
    /// An Open on a pool `connect` opened for `conn`: the server's version read (the engine's name when it can't be),
    /// which picks the dialect
    pub(in crate::db) async fn new(conn: &Conn, pool: Pool) -> Result<Open, String> {
        let d = Dialect::of_conn(conn)?;
        let (server, dialect) = server_version(&pool, d).await.unwrap_or_else(|_| (conn.engine.label().to_string(), d));
        Ok(Open { pool, dialect, server, backend: Backend::of(conn, dialect) })
    }
}

pub(in crate::db) fn err_text(e: &sqlx::Error) -> String {
    match e {
        sqlx::Error::Database(d) => d.message().to_string(),
        sqlx::Error::Configuration(c) => c.to_string(),
        e => e.to_string(),
    }
}

/// The connection is gone, or never answered: the wire, TLS, the pool. A run's or a save's PoolTimedOut with every
/// connection open is the pool busy, not gone: `failed` makes it Failed::Busy before it gets here.
pub(in crate::db) fn is_lost(e: &sqlx::Error) -> bool {
    matches!(
        e,
        sqlx::Error::Io(_) | sqlx::Error::Tls(_) | sqlx::Error::Protocol(_) | sqlx::Error::PoolTimedOut | sqlx::Error::PoolClosed | sqlx::Error::WorkerCrashed
    )
}

/// A run's or a save's error on `pool`. PoolTimedOut while the pool has all its connections open: they stayed out on
/// other runs for the whole wait, the run's own error as SQL Server's and Oracle's (Failed::Busy), never a lost
/// connection, which would close the pool, the tunnel and the runs still going. With fewer open, none could be opened:
/// the connection is gone (is_lost).
pub(in crate::db) fn failed(pool: &Pool, e: sqlx::Error) -> Failed<sqlx::Error> {
    let full = on_pool!(pool, p => {
        let max = p.options().get_max_connections();
        (p.size() >= max).then(|| (max, p.options().get_acquire_timeout()))
    });
    match full.filter(|_| matches!(e, sqlx::Error::PoolTimedOut)) {
        Some((max, wait)) => Failed::Busy(format!("All {max} connections stayed busy for {} s.", wait.as_secs())),
        None => Failed::Run(e),
    }
}

/// One pool's check: `select 1` on each idle connection. One that doesn't answer is closed, and a fresh one is
/// opened to tell a stale session from a server that's gone. An empty pool opens one; an all-busy pool says nothing.
macro_rules! beat_pool {
    ($p:expr) => {{
        let p = $p;
        let mut held = vec![];
        while let Some(c) = p.try_acquire() {
            held.push(c);
        }
        if held.is_empty() && p.size() > 0 {
            None
        } else {
            let mut fresh = held.is_empty();
            for c in held.iter_mut() {
                if !console::ping("select 1", BEAT_WAIT, c.run("select 1"), select_1, err_text).await {
                    c.close_on_drop();
                    fresh = true;
                }
            }
            drop(held);
            if !fresh {
                Some(true)
            } else {
                // acquire() tests what it takes (test_before_acquire) and opens a new one in place of a dead one
                let check = async {
                    let mut c = p.acquire().await?;
                    c.run("select 1").await
                };
                Some(console::ping("select 1", BEAT_WAIT, check, select_1, err_text).await)
            }
        }
    }};
}

/// A heartbeat `select 1` that answered, in the console history
pub(in crate::db) fn select_1(_: &()) -> String {
    "1 row".into()
}

/// A pool for a connection and database, kept for the session. SQLite's is never pinged nor opened again by the
/// heartbeat: a file doesn't drop like a server does.
impl Kept for Open {
    type Key = (String, String);
    /// a connection with a Database field opens that database only
    fn key(conn: &Conn, database: &str) -> Result<Self::Key, String> {
        Ok((conn.id.clone(), pool_db(conn, database)?.to_string()))
    }
    async fn connect(conn: &Conn, key: &Self::Key, secret: Option<String>) -> Result<Self, OpenErr> {
        let pool = connect(conn, &key.1, secret, false, 4).await.map_err(|e| OpenErr::new(err_text(&e), is_lost(&e)))?;
        Open::new(conn, pool).await.map_err(|e| OpenErr::new(e, false))
    }
    fn server(&self) -> &str {
        &self.server
    }
    async fn beat(&self) -> Option<bool> {
        on_pool!(&self.pool, p => beat_pool!(p))
    }
    /// close() waits for every checked-out connection (a query still running) to come back: the closing tab doesn't
    /// wait for that. Off the map already, so reopening gets a fresh pool.
    fn closed(gone: Vec<Arc<Self>>) {
        tauri::async_runtime::spawn(async move {
            for o in gone {
                on_pool!(&o.pool, p => p.close().await);
            }
        });
    }
}

// ---------- commands: connections ----------

/// Test on a sqlx pool: one connection, the server's version, closed again
pub(in crate::db) async fn sqlx_test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let d = Dialect::of_conn(conn)?;
    let pool = connect(conn, "", password, true, 1).await.map_err(|e| err_text(&e))?;
    let server = server_version(&pool, d).await.map_err(|e| err_text(&e));
    let ms = t.elapsed().as_millis() as u64;
    on_pool!(&pool, p => p.close().await);
    Ok(TestResult { server: supabase::served(conn, server?.0), ms, note: None, mismatch: None })
}

/// What the query line shows on a sqlx pool: the databases, the schemas, where it starts
pub(in crate::db) async fn sqlx_open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let open = state.open::<Open>(conn, database).await?;
    (open.dialect.places)(&open, conn).await.map_err(|e| err_text(&e))
}

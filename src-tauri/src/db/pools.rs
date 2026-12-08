//! PostgreSQL, MySQL, SQLite and CockroachDB on sqlx: a pool per connection and database. Connecting, Test, the
//! query line's info and the heartbeat are here; what sets each engine apart in `dialect`, the tree and a table's
//! catalog in `catalog`, the console's run in `run`. db.rs keeps what the other engines share.

use super::*;

mod catalog;
mod dialect;
mod run;
pub(in crate::db) use catalog::*;
pub(in crate::db) use dialect::*;
pub(in crate::db) use run::*;

pub(in crate::db) trait Cells {
    fn cells(&self) -> Vec<Option<String>>;
    /// The storage type of one value, for result columns without a declared type (SQLite expressions).
    fn value_type(&self, i: usize) -> Option<String>;
    /// PostgreSQL: the column's type OID. Raw SQL leaves types sqlx does not know (enums, domains,
    /// extension types) unnamed ("?"); the OID lets one catalog lookup name them.
    fn type_oid(&self, i: usize) -> Option<u32>;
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
                        Some(String::new())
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
}
macro_rules! impl_raw {
    ($conn:ty, $row:ty, $done:ty) => {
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
        }
    };
}
impl_raw!(sqlx::PgConnection, PgRow, PgQueryResult);
impl_raw!(sqlx::MySqlConnection, MySqlRow, MySqlQueryResult);
impl_raw!(sqlx::SqliteConnection, SqliteRow, SqliteQueryResult);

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
    // Supabase takes SSL on every way in, so a connection without a choice requires it
    let ssl = conn.ssl_mode.unwrap_or(if conn.engine == Engine::Supabase { SslMode::Require } else { SslMode::default() });
    let ca = file(&conn.ssl_ca);
    Ok(match conn.engine.sqlx() {
        Some(kind @ (Sqlx::Postgres | Sqlx::Cockroach)) => {
            let d = Dialect::of(kind);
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
            // Supavisor's Transaction pooler can't keep a prepared statement between transactions: sqlx then uses
            // unnamed ones only
            if conn.tx_pooler() {
                o = o.statement_cache_capacity(0);
            }
            let pool = PgPoolOptions::new().max_connections(max).test_before_acquire(true).acquire_timeout(acquire).connect_with(o).await?;
            if kind == Sqlx::Cockroach { Pool::Crdb(pool) } else { Pool::Pg(pool) }
        }
        Some(Sqlx::Mysql) => {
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
        Some(Sqlx::Sqlite) => {
            let file = conn.file.clone().unwrap_or_default();
            // opened in place, never created or copied
            let o = SqliteConnectOptions::new().filename(crate::paths::expand_tilde(file.trim())).create_if_missing(false).read_only(read_only);
            Pool::Lite(SqlitePoolOptions::new().max_connections(max).test_before_acquire(true).acquire_timeout(acquire).connect_with(o).await?)
        }
        // every other engine goes through its own module, never a sqlx pool
        None => return Err(sqlx::Error::Configuration(format!("{} has no sqlx pool", conn.engine.label()).into())),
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
    console::sent(console::with_binds(sql, binds, pool.dialect().marks.binds())).run(fetch, rows_text, err_text).await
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

/// The server's name and version, as the query line shows it ("PostgreSQL 16.4"), and whether it's MariaDB
pub(in crate::db) async fn server_version(pool: &Pool) -> Result<(String, bool), sqlx::Error> {
    let d = pool.dialect();
    Ok((d.version)(&first(&raw_rows(pool, d.version_sql).await?)))
}

pub(in crate::db) fn err_text(e: &sqlx::Error) -> String {
    match e {
        sqlx::Error::Database(d) => d.message().to_string(),
        sqlx::Error::Configuration(c) => c.to_string(),
        e => e.to_string(),
    }
}

/// The connection is gone, or never answered: the wire, TLS, the pool
pub(in crate::db) fn is_lost(e: &sqlx::Error) -> bool {
    matches!(e, sqlx::Error::Io(_) | sqlx::Error::Tls(_) | sqlx::Error::Protocol(_) | sqlx::Error::PoolTimedOut | sqlx::Error::PoolClosed | sqlx::Error::WorkerCrashed)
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

/// A pool for a connection and database, kept for the session
impl Kept for Open {
    type Key = (String, String);
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<Self::Key, Arc<Self>>> {
        &state.pools
    }
    /// a connection with a Database field opens that database only
    fn key(conn: &Conn, database: &str) -> Result<Self::Key, String> {
        Ok((conn.id.clone(), pool_db(conn, database)?.to_string()))
    }
    fn conn_id(key: &Self::Key) -> &str {
        &key.0
    }
    async fn connect(conn: &Conn, key: &Self::Key, secret: Option<String>) -> Result<Self, OpenErr> {
        let pool = connect(conn, &key.1, secret, false, 4).await.map_err(|e| OpenErr::new(err_text(&e), is_lost(&e)))?;
        let (server, mariadb) = server_version(&pool).await.unwrap_or_else(|_| (conn.engine.label().to_string(), false));
        Ok(Open { pool, server, mariadb, heartbeat: conn.heartbeat, tx_pooler: conn.tx_pooler(), tx_path: Default::default() })
    }
    fn heartbeat(&self) -> Option<bool> {
        self.heartbeat
    }
    /// SQLite is never pinged
    fn beats(&self) -> bool {
        self.pool.dialect().beats
    }
    async fn beat(&self) -> Option<bool> {
        on_pool!(&self.pool, p => beat_pool!(p))
    }
    fn reopens(conn: &Conn) -> bool {
        Dialect::of_conn(conn).beats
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

impl sql_run::Served for Open {
    fn server(&self) -> &str {
        &self.server
    }
}

// ---------- commands: connections ----------

/// Test on a sqlx pool: one connection, the server's version, closed again
pub(in crate::db) async fn sqlx_test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let pool = connect(conn, "", password, true, 1).await.map_err(|e| err_text(&e))?;
    let server = server_version(&pool).await.map_err(|e| err_text(&e));
    let ms = t.elapsed().as_millis() as u64;
    on_pool!(&pool, p => p.close().await);
    // Supabase: which way it went in, "PostgreSQL 17.6 on Supabase, Session pooler"
    let server = match conn.supabase_way() {
        Some(way) => format!("{} on Supabase, {}", server?.0, way.label()),
        None => server?.0,
    };
    Ok(TestResult { server, ms, note: None, mismatch: None })
}

/// What the query line shows on a sqlx pool: the databases, the schemas, where it starts
pub(in crate::db) async fn sqlx_open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let open = state.open::<Open>(conn, database).await?;
    (open.pool.dialect().places)(&open, conn).await.map_err(|e| err_text(&e))
}

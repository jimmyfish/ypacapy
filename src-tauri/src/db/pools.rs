//! PostgreSQL, MySQL, SQLite and CockroachDB on sqlx: a pool per connection and database. Connecting, Test, the
//! query line's info and the heartbeat are here; the tree and a table's catalog in `catalog`, the console's run in
//! `run`. db.rs keeps what the other engines share.

use super::*;

mod catalog;
mod run;
pub(in crate::db) use catalog::*;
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
    let ssl = conn.ssl_mode.unwrap_or_default();
    let ca = file(&conn.ssl_ca);
    Ok(match conn.engine.sqlx() {
        Some(kind @ (Sqlx::Postgres | Sqlx::Cockroach)) => {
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
            if let Some(cert) = file(&conn.tls_cert).filter(|_| kind == Sqlx::Cockroach) {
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
            if read_only {
                o = o.options([("default_transaction_read_only", "on")]);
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
    console::sent(console::with_binds(sql, binds, if pool.kind().pg() { console::Binds::Dollar } else { console::Binds::Question })).run(fetch, rows_text, err_text).await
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

pub(in crate::db) async fn server_version(pool: &Pool) -> Result<String, sqlx::Error> {
    Ok(match pool.kind() {
        Sqlx::Postgres => {
            let v = first(&raw_rows(pool, "select version()").await?);
            v.split_whitespace().take(2).collect::<Vec<_>>().join(" ")
        }
        Sqlx::Mysql => {
            let v = first(&raw_rows(pool, "select version()").await?);
            let num = v.split('-').next().unwrap_or(&v).to_string();
            if v.to_lowercase().contains("mariadb") {
                format!("MariaDB {num}")
            } else {
                format!("MySQL {num}")
            }
        }
        Sqlx::Sqlite => format!("SQLite {}", first(&raw_rows(pool, "select sqlite_version()").await?)),
        Sqlx::Cockroach => crdb::version(&first(&raw_rows(pool, "select version()").await?)),
    })
}

pub(in crate::db) fn err_text(e: &sqlx::Error) -> String {
    match e {
        sqlx::Error::Database(d) => d.message().to_string(),
        sqlx::Error::Configuration(c) => c.to_string(),
        e => e.to_string(),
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
    Ok(TestResult { server: server?, ms, note: None })
}

/// What the query line shows on a sqlx pool: the databases, the schemas, where it starts
pub(in crate::db) async fn sqlx_open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let open = state.get(conn, database).await.map_err(|e| err_text(&e))?;
    let pool = &open.pool;
    let r = async {
        Ok::<_, sqlx::Error>(match open.pool.kind() {
            Sqlx::Postgres | Sqlx::Cockroach => {
                let databases = catalog(pool, "select datname::text from pg_database where datallowconn and not datistemplate order by datname", &[]).await?;
                let cur = raw_rows(pool, "select current_database()::text, coalesce(current_schema()::text, 'public')").await?;
                let def = cur.first().and_then(|r| r.get(1).cloned().flatten()).unwrap_or_else(|| "public".into());
                let cur = first(&cur);
                // crdb_internal is CockroachDB's own internals, like pg_catalog
                let schemas = catalog(
                    pool,
                    "select nspname::text from pg_namespace where nspname !~ '^pg_' and nspname not in ('information_schema', 'crdb_internal') order by nspname",
                    &[],
                )
                .await?;
                OpenInfo {
                    server: open.server.clone(),
                    databases: match pinned(conn) {
                        Some(db) => vec![db.to_string()],
                        None => databases.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect(),
                    },
                    database: cur,
                    schemas: schemas.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect(),
                    default_schema: def,
                }
            }
            Sqlx::Mysql if pinned(conn).is_some() => {
                let db = pinned(conn).unwrap_or_default().to_string();
                OpenInfo { server: open.server.clone(), databases: vec![db.clone()], database: db.clone(), schemas: vec![db.clone()], default_schema: db }
            }
            Sqlx::Mysql => {
                let dbs: Vec<String> = catalog(pool, "select cast(SCHEMA_NAME as char) from information_schema.SCHEMATA order by SCHEMA_NAME", &[])
                    .await?
                    .into_iter()
                    .filter_map(|r| r.into_iter().next().flatten())
                    .collect();
                let cur = first(&raw_rows(pool, "select cast(coalesce(database(), '') as char)").await?);
                OpenInfo { server: open.server.clone(), databases: dbs.clone(), database: cur.clone(), schemas: dbs, default_schema: cur }
            }
            Sqlx::Sqlite => OpenInfo { server: open.server.clone(), databases: vec![], database: String::new(), schemas: vec!["main".into()], default_schema: "main".into() },
        })
    }
    .await;
    r.map_err(|e| err_text(&e))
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

/// The heartbeat on the sqlx pools (PostgreSQL, MySQL, CockroachDB): every pool of a connection (one per database)
/// has to answer
pub(in crate::db) async fn sqlx_heartbeat(state: &DbState, global: bool, beat: &mut Beat<'_>) {
    let mut pools: Vec<(String, Vec<Arc<Open>>)> = vec![];
    for ((id, _), o) in state.open.lock().await.iter() {
        if !o.heartbeat.unwrap_or(global) || matches!(o.pool, Pool::Lite(_)) {
            continue;
        }
        match pools.iter_mut().find(|(x, _)| x == id) {
            Some((_, v)) => v.push(o.clone()),
            None => pools.push((id.clone(), vec![o.clone()])),
        }
    }
    for (id, opens) in pools {
        beat.start(&id);
        let mut up = None;
        for o in opens {
            let r = console::scope(&id, Who::App, "Heartbeat", async {
                match &o.pool {
                    Pool::Pg(p) => beat_pool!(p),
                    Pool::My(p) => beat_pool!(p),
                    Pool::Crdb(p) => beat_pool!(p),
                    Pool::Lite(_) => None,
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

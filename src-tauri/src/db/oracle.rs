//! Oracle Database, through Oracle's own pure-Rust thin driver (oracledb): no Instant Client. The same rule as the other
//! engines: ypacapy only runs catalog reads and limited reads on its own.
//! - one service (a pluggable database) per connection, named by Easy Connect (host:port/service), by SID through a
//!   descriptor of ypacapy's, or by a TNS descriptor pasted whole and used as written. A schema is a user: the query
//!   line picks one per run, so nothing here is kept per schema.
//! - the driver is blocking: every call runs on tokio's blocking threads, as DuckDB's do
//! - sessions: a run, a save or a catalog read leases a session of its own (at most `LIVE` at a time, waiting the
//!   connect timeout for one at most) and gives it back after; a few stay idle for the next one (db/idle.rs). A run
//!   ends committed or rolled back, so nothing it left uncommitted reaches another. A session in an unknown state
//!   (cancelled, lost, cut off by the timeout) or one the run may have changed (ALTER SESSION, SET ROLE, PL/SQL) is
//!   spoiled: it closes instead of going back, and holds its slot until it has.
//! - every session's calls give up after a while (the driver's call timeout): IDLE_CALL while it's idle or signing in,
//!   READ_WAIT for a catalog read, CALL_GRACE past the statement timeout for a run or a save (none without one)
//! - a control session, opened with the connection, sends Cancel's `alter system cancel sql` and nothing else (the
//!   driver has no break call). It never holds a transaction. When Oracle refuses the cancel (no ALTER SYSTEM), ypacapy
//!   shuts the query's socket (the session's oracledb::Breaker, taken at sign-in), which ends the call at once.
//! - the heartbeat is `select 1 from dual` on an idle session (a new one when none is idle), as SQL Server's is
//! - the tree reads all_tables, all_views, all_mviews and all_objects: the row estimate is all_tables.num_rows, which
//!   the optimizer statistics keep (None when the table was never analyzed); nothing is counted
//! - TLS is TCPS. The driver checks the certificate against the web's roots and a CA file given as its wallet; it has
//!   no way to skip the check, so "don't check the certificate" checks it all the same.
//!
//! `connect` is where a connection goes and how a session signs in, `sessions` the sessions a connection keeps (and
//! Cancel's control session), `errors` Oracle's errors in words. `run` is the console's run (`output` its DBMS_OUTPUT, `quoted` its fix for a quoted name), `values` the grid's text
//! for Oracle's types, `edits` the grid's saves, `schema` the tree's and a table's catalog reads.

use oracledb::{Connection, ToDbValue};

use super::outcome::{Stop, Why};
use super::sql_run::{self, Failed, Fault, RunErr};
use super::*;

mod connect;
mod ddl;
mod edits;
mod errors;
mod output;
mod quoted;
mod run;
mod schema;
mod sessions;
mod values;

#[cfg(test)]
mod tests;

use connect::{about, config, dial, dial_async, privilege_word, service_label};
use errors::{connect_err, joined, open_err, words};
pub(in crate::db) use errors::{run_error, OrErr};
use sessions::{call_wait, stop_blocking, Leased, Sessions, Stopping};

pub use edits::apply_edits;
pub use run::run;
pub(in crate::db) use schema::{is_pk, OWN_TABLES, TYPE_OF};
pub use schema::{schema_objects, sizes, table_columns, table_info};

/// Sessions one connection has signed in at a time (runs, saves and catalog reads); one more waits for one to come back
const LIVE: usize = 4;
/// Idle sessions kept per connection for the next run or catalog read; more than this close when they come back
const IDLE: usize = 3;
/// An idle session older than this is pinged before it's used again (servers and firewalls drop idle sessions)
const STALE: Duration = Duration::from_secs(30);
/// How long a stale idle session gets to answer its ping before a new one is signed in instead, as SQL Server's
const PING_WAIT: Duration = Duration::from_secs(5);
/// The call timeout of a session while it's idle or signing in: a ping, the SID read. The ping is the call an idle
/// session gets, so the driver gives up on it about when the ping's own wait does. A run, a save or a catalog read
/// sets its own for as long as it has the session, and puts this one back after (Leased::calls_within).
const IDLE_CALL: Duration = PING_WAIT;
/// How long the control session waits for Oracle to take a cancel before it gives up on the call; Cancel waits no
/// longer for it before it shuts the query's socket instead
const CONTROL_WAIT: Duration = Duration::from_secs(5);
/// A catalog read's call timeout: the tree, a table's columns, the ER diagram (the dictionary views can be slow on a
/// big database, but not this slow)
const READ_WAIT: Duration = Duration::from_secs(60);
/// How long the driver waits on one socket read past the statement timeout before it breaks the call itself (a run's
/// or a save's): the stop for a user who may not run alter system cancel sql, when the socket couldn't be shut either
const CALL_GRACE: Duration = Duration::from_secs(10);
/// How long a run or a save waits for its statement to stop after the cancel took (or its socket was shut), before it
/// reports the stop anyway (and the session closes when its call comes back). No shorter than the cancel's own wait,
/// so it's that wait.
const STOP_WAIT: Duration = CONTROL_WAIT;

/// A catalog read's rows, every value as text. Binds are :1, :2 … by name, so a statement may name one more than once.
/// Blocking.
fn read(c: &Connection, sql: &str, params: &[String]) -> Result<TextRows, OrErr> {
    let names: Vec<String> = (1..=params.len()).map(|i| i.to_string()).collect();
    let binds: Vec<(&str, &dyn ToDbValue)> = names.iter().zip(params).map(|(n, v)| (n.as_str(), v as &dyn ToDbValue)).collect();
    let cursor = if binds.is_empty() { c.query(sql, &[])? } else { c.query_named(sql, &binds)? };
    let n = cursor.columns().len();
    let mut rows = vec![];
    for row in cursor {
        let row = row?;
        rows.push((0..n).map(|i| row.get::<Option<String>>(i)).collect::<Result<Vec<_>, _>>()?);
    }
    Ok(rows)
}

// ---------- the open connection ----------

pub struct OrOpen {
    sessions: Arc<Sessions>,
    /// "Oracle Database 19c Enterprise Edition (19.27.0.0.0)": the query line's and Test's
    pub product: String,
    /// "Oracle Database 19c, 19.27": the server as a run's or a save's outcome names it, beside where it ran
    /// (Finish.at)
    server: String,
    /// the schema a session starts in, as signing in found it (the user's when Oracle said none): the query line's
    /// default, and where a run that moved its session puts it back
    pub schema: String,
    /// the user signed in: OPS. Its own schema reads the USER_ views; another's needs the DBA_ ones (sizes).
    user: String,
    /// the service or SID the query line names: ERPPDB1
    pub service: String,
}

impl OrOpen {
    /// A catalog read on a session of its own, in the console history. Binds are :1, :2 …
    pub(in crate::db) async fn rows(&self, sql: &str, params: &[&str]) -> Result<TextRows, String> {
        Ok(self.rows_many(&[(sql, params)]).await?.pop().unwrap_or_default())
    }

    /// Catalog reads in turn on one session, in one trip to a blocking thread: each read's rows, or the first error.
    /// Each is a line of its own in the console history. Binds are :1, :2 …
    pub(in crate::db) async fn rows_many(&self, reads: &[(&str, &[&str])]) -> Result<Vec<TextRows>, String> {
        let shown: Vec<String> = reads.iter().map(|(sql, p)| console::with_binds(sql, p, console::Marks::Colon)).collect();
        let owned: Vec<(String, Vec<String>)> = reads.iter().map(|(sql, p)| (sql.to_string(), p.iter().map(|v| v.to_string()).collect())).collect();
        let started = console::start();
        let s = match self.sessions.session().await {
            Ok(s) => s,
            Err(e) => {
                let e = e.into_text(|| self.sessions.busy(), |e| e.to_string());
                if let Some(text) = shown.first() {
                    console::log(&started, text.clone()).err(e.clone()).send();
                }
                return Err(e);
            }
        };
        let done = tokio::task::spawn_blocking(move || {
            let _calls = s.calls_within(Some(READ_WAIT));
            let mut out = vec![];
            for (sql, params) in &owned {
                let t = console::start();
                let r = s.spoil_lost(read(&s.conn, sql, params));
                let failed = r.is_err();
                out.push((t, t.ms(), r));
                if failed {
                    break;
                }
            }
            out
        })
        .await
        .map_err(|e| joined(e).to_string())?;
        let mut rows = Vec::with_capacity(done.len());
        for ((t, ms, r), text) in done.into_iter().zip(shown) {
            console::log(&t, text).took(ms).of(&r, rows_text, |e: &OrErr| e.to_string()).send();
            rows.push(r.map_err(|e| e.to_string())?);
        }
        Ok(rows)
    }

    /// A session of its own for one run or save; every session busy isn't a failed sign-in, so that one is the run's
    /// error (Checkout::into_failed)
    pub(super) async fn session(&self, conn: &Conn) -> Result<Leased, Failed<OrErr>> {
        self.sessions.session().await.map_err(|e| e.into_failed(|| self.sessions.busy(), |e| open_err(&e, conn)))
    }
}

/// The connection's sessions, opened on first use with the control session (its ABOUT read) and kept for the session.
/// Closing closes the idle ones and the control session; a run still holding a session closes it when it ends.
impl Kept for OrOpen {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, secret: Option<String>) -> Result<Self, OpenErr> {
        let cfg = config(conn, secret).await.map_err(OpenErr::refused)?;
        let c = dial_async(&cfg, conn).await.map_err(|e| open_err(&e, conn))?;
        let (c, about) = about(c).await.map_err(|e| open_err(&e, conn))?;
        // from here on the control session: Cancel's
        if let Err(e) = c.set_call_timeout(Some(CONTROL_WAIT)) {
            idle::drop_off(c);
            return Err(open_err(&OrErr::of(&e), conn));
        }
        let schema = if about.schema.is_empty() { about.user.clone() } else { about.schema };
        Ok(OrOpen {
            sessions: Arc::new(Sessions::new(cfg, conn.connect_wait(), c)),
            server: run::short_server(&about.server),
            product: about.server,
            schema,
            user: about.user,
            service: service_label(conn),
        })
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// `select 1 from dual` on an idle session (Sessions::beat), under a slot of its own: with every session out on
    /// a run, it says nothing. Cancel never waits on it.
    async fn beat(&self) -> Option<bool> {
        // None after close, too
        let permit = self.sessions.idle.try_permit()?;
        Some(console::ping("select 1 from dual", BEAT_WAIT, self.sessions.beat(permit), |_| "1 row".into(), |e: &OrErr| e.to_string()).await)
    }
    fn closed(gone: Vec<Arc<Self>>) {
        for o in gone {
            o.sessions.close();
        }
    }
}

// ---------- connections ----------

/// New connection > Test: one session, what the server is and who signed in, closed again
pub async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let cfg = config(conn, password).await?;
    let c = dial_async(&cfg, conn).await.map_err(|e| connect_err(&e, conn))?;
    let (c, about) = about(c).await.map_err(|e| connect_err(&e, conn))?;
    let ms = t.elapsed().as_millis() as u64;
    idle::drop_off(c);
    // a SYSOPER session's user is PUBLIC: the name typed is the one that signed in
    let who = match privilege_word(conn) {
        Some(p) => format!("{}, as {p}", trimmed(&conn.user).map(|u| u.to_uppercase()).unwrap_or(about.user)),
        None => about.user,
    };
    Ok(TestResult { server: about.server, ms, note: Some(format!("Signed in as {who}")), mismatch: None })
}

/// The query line: no databases to pick (one service per connection), the users as schemas: the signed-in user's own
/// first, then the other users that own something this user can see, then the ones Oracle maintains (SYS, SYSTEM,
/// XDB …)
pub async fn open_info(state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
    let o = state.open::<OrOpen>(conn, "").await?;
    let rows = o
        .rows(
            "select u.username from all_users u \
             where u.username = user or exists (select 1 from all_objects o where o.owner = u.username and rownum = 1) \
             order by case when u.username = user then 0 when u.oracle_maintained = 'Y' then 2 else 1 end, u.username",
            &[],
        )
        .await?;
    let mut schemas = first_col(rows);
    let default_schema = o.schema.clone();
    if !default_schema.is_empty() && !schemas.contains(&default_schema) {
        schemas.insert(schemas.len().min(1), default_schema.clone());
    }
    Ok(OpenInfo { server: o.product.clone(), databases: vec![], database: o.service.clone(), schemas, default_schema })
}

/// Oracle: one service (a pluggable database) per connection, so there are no databases to pick; a schema is a user.
/// fetch first for the row limit, a script split at /, DBMS_OUTPUT in Messages; Cancel is ALTER SYSTEM CANCEL SQL from
/// a second session, or closing the run's connection when the user may not.
pub(in crate::db) struct Oracle;

impl EngineDriver for Oracle {
    type Open = OrOpen;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn, database).await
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
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        apply_edits(req, conn, cx).await
    }
    /// One service per connection: the database asked for is the connection's own
    const DIAGRAMS: bool = true;
    async fn diagram(&self, open: &OrOpen, _conn: &Conn, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        erd::oracle::diagram(open, schema, picked).await
    }
    async fn links(&self, open: &OrOpen, _conn: &Conn, schema: &str) -> Result<Vec<[String; 2]>, String> {
        erd::oracle::links(open, schema).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sizes(state, conn, schema, table).await
    }
    async fn ddl(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        ddl::ddl(state, conn, schema, target).await
    }
    /// The server closed the session: Oracle rolls a statement back when its session dies
    fn lost_hint(&self, conn: &Conn) -> String {
        match trimmed(&conn.descriptor) {
            Some(_) => "The database closed the connection while the query ran. Oracle rolls back anything the statement wrote.".into(),
            None => format!(
                "{}:{} closed the connection while the query ran. Oracle rolls back anything the statement wrote.",
                trimmed(&conn.host).unwrap_or_default(),
                port_of(conn)
            ),
        }
    }
}

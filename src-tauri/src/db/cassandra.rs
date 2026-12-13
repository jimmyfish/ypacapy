//! Cassandra (and ScyllaDB, which speaks the same protocol), over CQL's native protocol (9042) through the scylla
//! driver. The same rule as the other engines: ypacapy only runs catalog reads and limited reads on its own.
//! - one driver session per keyspace a connection uses, kept for the session: `USE` changes a whole session's
//!   keyspace, so tabs on different keyspaces each have their own. A `USE ks` in the console moves the rest of that
//!   run to ks's session; it isn't sent.
//! - a Datacenter left empty is the one the first node answering is in; every request stays in that datacenter
//!   (no failover), at the connection's consistency (Local one unless its Options say otherwise)
//! - the row limit is the page size: one SELECT without a LIMIT of its own reads one page, and Next sends the
//!   paging state Cassandra gave back, kept per text and page. A page whose state wasn't kept (the app restarted)
//!   is reached by reading the pages before it again, one page at a time. Every other statement that returns rows
//!   reads one page of HARD_CAP rows at most. Nothing is ever counted.
//! - ypacapy never adds ALLOW FILTERING. The error offers it as a fix the person picks.
//! - Cancel and the statement timeout stop waiting: CQL has no way to stop a request already sent, so a write
//!   may still land
//! - writes answer with nothing to count: they finish as Done, never "0 rows affected"
//! - a node advertises the address it listens on. Behind Docker, a port-forward or an SSH tunnel that address
//!   doesn't answer from here: with one node in Host, a node whose address doesn't answer is reached through it.
//! - TLS: the driver dials nodes by their IP address (the cluster names its peers by IP). With a CA file the chain
//!   is checked against that CA only, and any name goes; without one, against the macOS roots, and the certificate
//!   must name the IP or a name in Host
//!
//! This file holds the connection: its sessions, signing in, Test and the heartbeat. `net` reaches the nodes (Host,
//! addresses, TLS), `errors` reads what went wrong, `values` turns cells into text, `catalog` reads the tree and a
//! table's columns, `run` is the console's run.

use std::num::NonZeroUsize;

use scylla::client::execution_profile::ExecutionProfile;
use scylla::client::session::Session;
use scylla::client::session_builder::SessionBuilder;
use scylla::client::PoolSize;
use scylla::policies::load_balancing::DefaultPolicy;
use scylla::response::PagingState;
use scylla::statement::Consistency;

use super::*;

mod catalog;
mod ddl;
mod errors;
mod net;
mod run;
mod values;

#[cfg(test)]
mod tests;

use catalog::{open_info, schema_objects, table_columns, table_info};
use run::run;

use catalog::query_rows;
use errors::{connect_err, CErr};
use super::page_memo::PageMemo;
use super::sql_run::RunErr;

/// A keyspace Cassandra keeps for itself: system and every system_* (src/lib/caps.ts lists them for the tree)
fn is_system(ks: &str) -> bool {
    ks == "system" || ks.starts_with("system_")
}

/// The connection's consistency (its Options); Local one when unset
fn consistency_of(conn: &Conn) -> Consistency {
    match conn.consistency.unwrap_or_default() {
        conns::Consistency::LocalOne => Consistency::LocalOne,
        conns::Consistency::LocalQuorum => Consistency::LocalQuorum,
        conns::Consistency::One => Consistency::One,
        conns::Consistency::Quorum => Consistency::Quorum,
        conns::Consistency::All => Consistency::All,
    }
}

/// LOCAL_QUORUM, as cqlsh writes it
fn cl_name(c: Consistency) -> &'static str {
    match c {
        Consistency::Any => "ANY",
        Consistency::One => "ONE",
        Consistency::Two => "TWO",
        Consistency::Three => "THREE",
        Consistency::Quorum => "QUORUM",
        Consistency::All => "ALL",
        Consistency::LocalQuorum => "LOCAL_QUORUM",
        Consistency::EachQuorum => "EACH_QUORUM",
        Consistency::Serial => "SERIAL",
        Consistency::LocalSerial => "LOCAL_SERIAL",
        Consistency::LocalOne => "LOCAL_ONE",
    }
}

// ---------- sessions ----------

/// A paging state's place: keyspace, text and page size (the memo adds the offset of the page it fetches)
type PagePlace = (String, String, usize);

pub struct COpen {
    /// what every session of the connection is built from: the nodes that answered, the user, TLS, the address
    /// translator, and one execution profile handle (consistency, datacenter) its sessions all share
    template: SessionBuilder,
    /// the datacenter every request stays in
    pub dc: String,
    pub cluster: String,
    /// "Cassandra 5.0.6"
    pub server: String,
    /// by keyspace; "" is the session without one
    sessions: Keep<String, Session>,
    /// where the connection's own keyspace (its Keyspace field) went
    home: String,
    /// the paging states the console's paged selects were given, by place and the offset of the page each fetches
    pages: PageMemo<PagePlace, PagingState>,
}

/// Requests at the connection's consistency, in `dc` with no failover; no timeout of the driver's own (the run's
/// statement timeout is the wait)
fn profile(conn: &Conn, dc: Option<&str>) -> ExecutionProfile {
    let mut p = ExecutionProfile::builder().consistency(consistency_of(conn)).request_timeout(None);
    if let Some(dc) = dc {
        p = p.load_balancing_policy(DefaultPolicy::builder().prefer_datacenter(dc.to_string()).permit_dc_failover(false).build());
    }
    p.build()
}

/// The connection's session settings, with no datacenter preference yet: the first answer says which ones there are.
/// Lost when no node of Host answers (`net::reachable`); a TLS file that doesn't read is refused.
async fn template(conn: &Conn, password: Option<String>) -> Result<SessionBuilder, OpenErr> {
    let tls = net::tls_config(conn).map_err(OpenErr::refused)?;
    // through an SSH tunnel (T29) the driver dials the tunnel's forwards; TLS still checks the Host field's names
    let (nodes, reach) = match crate::ssh::tunnel_for(conn).await.map_err(OpenErr::refused)? {
        Some(t) => (net::forwarded(conn, &t).await.map_err(OpenErr::refused)?, net::Reach::through(t)),
        None => {
            let nodes = net::reachable(conn).await.map_err(|e| OpenErr::new(e, true))?;
            let reach = net::Reach::new(&nodes);
            (nodes, reach)
        }
    };
    let reach = Arc::new(reach);
    let mut b = SessionBuilder::new()
        .known_nodes_addr(nodes)
        .connection_timeout(conn.connect_wait())
        .fetch_schema_metadata(false)
        .pool_size(PoolSize::PerHost(NonZeroUsize::new(1).expect("one is not zero")))
        .default_execution_profile_handle(profile(conn, None).into_handle())
        .tls_context(tls)
        .address_translator(reach);
    if let Some(u) = trimmed(&conn.user) {
        b = b.user(u, password.unwrap_or_default());
    }
    Ok(b)
}

/// One session from the template, in `keyspace` when it isn't empty
async fn open_in(template: &SessionBuilder, keyspace: &str) -> Result<Session, String> {
    let b = if keyspace.is_empty() { template.clone() } else { template.clone().use_keyspace(keyspace, true) };
    b.build().await.map_err(|e| connect_err(&e, keyspace))
}

/// What `select … from system.local` says: version, cluster and datacenter of the node that answered
async fn local(s: &Session) -> Result<(String, String, String), CErr> {
    let rows = query_rows(s, "select release_version, cluster_name, data_center from system.local", &[]).await?;
    let r = rows.first().cloned().unwrap_or_default();
    Ok((col(&r, 0), col(&r, 1), col(&r, 2)))
}

/// "Cassandra 5.0.6", or "ScyllaDB 2025.1.2" when system.versions says so. The probe isn't in the console: on
/// Cassandra, which has no such table, it fails every time, and that's the answer.
async fn version(s: &Session, release: &str) -> String {
    let scylla = async {
        let r = s.query_unpaged("select version from system.versions where key = 'local'", ()).await.ok()?;
        values::rows_of(r).ok()??.1.first().map(|r| col(r, 0)).filter(|v| !v.is_empty())
    };
    match scylla.await {
        Some(v) => format!("ScyllaDB {v}"),
        None => format!("Cassandra {release}"),
    }
}

/// Signing in: a session in the connection's keyspace, its version, cluster and datacenter. An empty Datacenter
/// field is the datacenter of the node that answered; one the cluster doesn't have is an error naming the ones it does.
/// Lost when nothing answered; once a node has, a session that doesn't open was refused (the sign-in, the keyspace).
async fn connect(conn: &Conn, password: Option<String>) -> Result<(COpen, usize), OpenErr> {
    let home = trimmed(&conn.database).unwrap_or_default();
    let template = template(conn, password).await?;
    let s = open_in(&template, &home).await.map_err(OpenErr::refused)?;
    let (release, cluster, here) = local(&s).await.map_err(|e| OpenErr::new(e.text(), matches!(e, CErr::Lost(_))))?;
    let members = s.get_cluster_state().get_nodes_info().to_vec();
    let mut dcs: Vec<String> = members.iter().filter_map(|n| n.datacenter.clone()).collect();
    dcs.sort();
    dcs.dedup();
    let dc = match trimmed(&conn.datacenter) {
        Some(d) if !dcs.contains(&d) => {
            return Err(OpenErr::refused(format!("There's no datacenter {d} in {cluster}. It has {}.", dcs.join(", "))));
        }
        Some(d) => d,
        // stay where the first answer came from
        None => here,
    };
    // the handle is shared by the template and every session built from it: mapping it once moves them all
    s.get_default_execution_profile_handle().clone().map_to_another_profile(profile(conn, Some(&dc)));
    let n = members.iter().filter(|x| x.datacenter.as_deref() == Some(dc.as_str())).count();
    let server = version(&s, &release).await;
    let open = COpen {
        template,
        dc,
        cluster,
        server,
        sessions: Keep::holding(home.clone(), s),
        home,
        pages: Default::default(),
    };
    Ok((open, n))
}

impl COpen {
    /// The session in `keyspace` ("" is the connection's own), opened on first use
    async fn session(&self, keyspace: &str) -> Result<Arc<Session>, CErr> {
        let ks = if keyspace.is_empty() { self.home.as_str() } else { keyspace };
        self.sessions.get_or_open(ks.to_string(), async { console::again("Connect", open_in(&self.template, ks)).await.map_err(CErr::Other) }).await
    }
    /// The session catalog reads go through: any will do, the names are all written out
    async fn any(&self) -> Result<Arc<Session>, CErr> {
        self.session("").await
    }
}

/// A connection's sessions, opened on first use with its own keyspace's
impl Kept for COpen {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, secret: Option<String>) -> Result<Self, OpenErr> {
        Ok(connect(conn, secret).await?.0)
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// `select release_version from system.local` through the session its catalog reads use (the connection's own
    /// keyspace's, open since connecting)
    async fn beat(&self) -> Option<bool> {
        let s = self.sessions.get(&self.home)?;
        let sql = "select release_version from system.local";
        Some(console::ping(sql, BEAT_WAIT, async { s.query_unpaged(sql, ()).await.map_err(CErr::from) }, |_| "1 row".into(), CErr::text).await)
    }
}

// ---------- connections ----------

/// New connection > Test: a session, the version, cluster and datacenter, closed again
pub(super) async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let (open, n) = connect(conn, password).await?;
    let ms = t.elapsed().as_millis() as u64;
    let note = format!("cluster {}, datacenter {} ({})", open.cluster, open.dc, console::count(n, "node"));
    Ok(TestResult { server: open.server.clone(), ms, note: Some(note), mismatch: None })
}

/// Cassandra: a driver session per keyspace; the keyspace is the schema
pub(in crate::db) struct Cassandra;

impl EngineDriver for Cassandra {
    type Open = COpen;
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
    async fn ddl(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        ddl::ddl(state, conn, schema, target).await
    }
    /// An update is an upsert and a delete writes a tombstone, so an edit could bring back a row or leave one
    /// behind. The grid stays read only, as ClickHouse's.
    fn read_only(&self, conn: &Conn) -> String {
        driver::tables_read_only(conn)
    }
    fn lost_hint(&self, _conn: &Conn) -> String {
        "Cassandra stopped answering while the statement ran. A write may still have landed.".into()
    }
    const DID_NOT_RUN: &'static str = "The statement did not run";
}

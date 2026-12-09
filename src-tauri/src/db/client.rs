//! The engines that keep one client per connection, opened on demand and kept for the session: Redis, and every REST
//! client (Elasticsearch, OpenSearch, Qdrant, ClickHouse). Each says how it connects, what Test reads and how its
//! heartbeat pings; keeping it (kept.rs), Test's timing and opening it for the context bar are here, once.

use std::future::Future;

use super::rest::RestClient;
use super::*;

/// One client per connection, whatever database is asked for
pub(in crate::db) trait KeptClient: Send + Sync + Sized + 'static {
    /// the engines this client serves: a tab's read on any other connection is refused
    const ENGINES: &'static [Engine];
    /// opens a client, signed in with the keychain's secret. Lost when nothing answered.
    fn connect(conn: &Conn, secret: Option<String>) -> impl Future<Output = Result<Self, OpenErr>> + Send;
    /// Test's read once connected, timed with the connect: what the server is, and a note ("4 collections")
    fn tested(&self) -> impl Future<Output = Result<(String, Option<String>), String>> + Send;
    fn heartbeat(&self) -> Option<bool>;
    /// the optional heartbeat's ping
    fn beat(&self) -> impl Future<Output = Option<bool>> + Send;
}

/// Such a client is kept like any driver's open one (kept::open, close, heartbeat): one per connection
impl<C: KeptClient> Kept for C {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, secret: Option<String>) -> Result<Self, OpenErr> {
        <C as KeptClient>::connect(conn, secret).await
    }
    fn heartbeat(&self) -> Option<bool> {
        <C as KeptClient>::heartbeat(self)
    }
    async fn beat(&self) -> Option<bool> {
        <C as KeptClient>::beat(self).await
    }
}

/// A REST client is one: RestClient::PING is its heartbeat
impl<C: RestClient> KeptClient for C {
    const ENGINES: &'static [Engine] = <C as RestClient>::ENGINES;
    async fn connect(conn: &Conn, secret: Option<String>) -> Result<Self, OpenErr> {
        <C as RestClient>::connect(conn, secret).await
    }
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        <C as RestClient>::tested(self).await
    }
    fn heartbeat(&self) -> Option<bool> {
        self.http().heartbeat
    }
    async fn beat(&self) -> Option<bool> {
        let (method, path) = C::PING;
        let line = format!("{method} /{path}");
        let rq = self.http().call(method, path);
        let call = async move { rq.send().await.and_then(|r| r.error_for_status()) };
        Some(console::ping(&line, BEAT_WAIT, call, |r| r.status().as_u16().to_string(), rest::err_text).await)
    }
}

/// New connection > Test: a client of its own (not kept), the engine's own read, timed together
pub(in crate::db) async fn test<C: KeptClient>(conn: &Conn, secret: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let open = <C as KeptClient>::connect(conn, secret).await?;
    let (server, note) = <C as KeptClient>::tested(&open).await?;
    Ok(TestResult { server, ms: t.elapsed().as_millis() as u64, note, mismatch: None })
}

impl OpenInfo {
    /// A server with one thing to pick (Redis's database, a cluster, a Qdrant server): `name` stands in for the
    /// database and the schema both
    pub(in crate::db) fn single(server: String, name: String) -> OpenInfo {
        OpenInfo { server, databases: vec![name.clone()], database: name.clone(), schemas: vec![name.clone()], default_schema: name }
    }
}

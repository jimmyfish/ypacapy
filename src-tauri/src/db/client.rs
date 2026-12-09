//! The engines that keep one client per connection, opened on demand and kept for the session: MongoDB, Redis, and
//! every REST client (Elasticsearch, OpenSearch, Qdrant, ClickHouse). Each says how it connects, what Test reads and
//! how its heartbeat pings; keeping it (kept.rs), Test's timing and opening it for the context bar are here, once.

use std::future::Future;

use super::rest::RestClient;
use super::*;

/// One client per connection, whatever database is asked for, kept like any driver's open one (kept::open, close,
/// heartbeat). MongoDB and Redis are one through their own Kept; every REST client through RestClient (below).
pub(in crate::db) trait KeptClient: Kept<Key = PerConn> {
    /// the engines this client serves: a tab's read on any other connection is refused
    const ENGINES: &'static [Engine];
    /// Test's read once connected, timed with the connect: what the server is, and a note ("4 collections")
    fn tested(&self) -> impl Future<Output = Result<(String, Option<String>), String>> + Send;
}

/// A REST client is kept like any driver's open one: RestClient::PING is its heartbeat
impl<C: RestClient> Kept for C {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, secret: Option<String>) -> Result<Self, OpenErr> {
        <C as RestClient>::connect(conn, secret).await
    }
    fn server(&self) -> &str {
        self.served()
    }
    async fn beat(&self) -> Option<bool> {
        let (method, path) = C::PING;
        let line = format!("{method} /{path}");
        let rq = self.http().call(method, path);
        let call = async move { rq.send().await.and_then(|r| r.error_for_status()) };
        Some(console::ping(&line, BEAT_WAIT, call, |r| r.status().as_u16().to_string(), rest::err_text).await)
    }
}

/// A REST client is one: its engines and Test's read are RestClient's
impl<C: RestClient> KeptClient for C {
    const ENGINES: &'static [Engine] = <C as RestClient>::ENGINES;
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        <C as RestClient>::tested(self).await
    }
}

/// New connection > Test: a client of its own (not kept), the engine's own read, timed together, then closed the
/// engine's way (MongoDB's shutdown)
pub(in crate::db) async fn test<C: KeptClient>(conn: &Conn, secret: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let open = <C as Kept>::connect(conn, &PerConn(conn.id.clone()), secret).await?;
    let tested = <C as KeptClient>::tested(&open).await;
    let ms = t.elapsed().as_millis() as u64;
    C::closed(vec![Arc::new(open)]);
    let (server, note) = tested?;
    Ok(TestResult { server, ms, note, mismatch: None })
}

impl OpenInfo {
    /// A server with one thing to pick (Redis's database, a cluster, a Qdrant server): `name` stands in for the
    /// database and the schema both
    pub(in crate::db) fn single(server: String, name: String) -> OpenInfo {
        OpenInfo { server, databases: vec![name.clone()], database: name.clone(), schemas: vec![name.clone()], default_schema: name }
    }
}

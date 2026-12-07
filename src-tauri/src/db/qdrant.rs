//! Qdrant, over its REST API (port 6333), on the same reqwest client as Elasticsearch: one HTTP client per
//! connection, opened on demand and kept for the session. No gRPC.
//!
//! The same rule as the other engines: ypacapy only runs cheap reads on its own.
//! - connecting is GET / (the version) and GET cluster (the peers)
//! - the tree is GET collections and GET aliases, read when it opens and on Refresh. A row's status, points_count
//!   (Qdrant's own estimate, nothing is counted) and vectors are one GET collections/<name> per row as it comes
//!   into view
//! - a collection tab reads one page: a scroll (Browse) or a query (Similar to, Vector), vectors off unless asked.
//!   A point's vectors are one GET points/<id> when its card asks. A count is one points/count with exact off,
//!   only when asked
//! - the heartbeat is GET /healthz
//!
//! The console takes Elasticsearch's text (es_req parses it: a method line, then a JSON body); qd_req decides what
//! the write guard asks about. Cancel and the request timeout stop the wait here; a write Qdrant took goes on.

use reqwest::Method;
use serde_json::{json, Map, Value};

use super::rest::{self, flatten, json_box, rows_of, rows_or_one, Console, Http, PageErr, Preview, Refused, Reply, Resp, RestClient, Said, Sign, JSON};
use super::*;
use crate::conns::SearchAuth;
use crate::es_req::{self, Kind, Req};
use crate::qd_req;

mod answers;
mod points;
mod tree;

#[cfg(test)]
mod tests;

pub use points::*;
pub use tree::*;

pub struct QOpen {
    /// https://host:6333/prefix, signed in with an api-key header or nothing
    http: Http<QOpen>,
    /// "Qdrant 1.16.2"
    pub server: String,
    /// peers in the cluster; 1 with clustering off
    pub peers: u64,
}

/// "Qdrant 1.16.2, 3 peers", or "Qdrant 1.16.2" on one node
fn server_line(o: &QOpen) -> String {
    if o.peers > 1 {
        format!("{}, {}", o.server, console::count(o.peers as usize, "peer"))
    } else {
        o.server.clone()
    }
}

impl RestClient for QOpen {
    const ENGINES: &'static [Engine] = &[Engine::Qdrant];
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<String, Arc<Self>>> {
        &state.qdrant
    }
    async fn connect(conn: &Conn, key: Option<String>) -> Result<Self, String> {
        let sign = match (conn.auth, key.filter(|k| !k.is_empty())) {
            (Some(SearchAuth::None), _) | (_, None) => Sign::None,
            (_, Some(k)) => Sign::Header("api-key", k),
        };
        let http = Http::new(conn, rest::with_prefix(conn, rest::address(conn, Engine::Qdrant.default_port())), sign)?;
        let mut open = QOpen { http, server: "Qdrant".into(), peers: 1 };
        let root = open.http.read(Method::GET, "", None).await?;
        let title = root.get("title").and_then(Value::as_str).unwrap_or("");
        if !title.to_lowercase().contains("qdrant") {
            let what = if root.pointer("/version/number").is_some() { "Elasticsearch or OpenSearch" } else { "something else" };
            return Err(format!("{} answered, but it's {what}, not Qdrant. Qdrant's REST API is on port 6333.", open.http.base));
        }
        let version = root.get("version").and_then(Value::as_str).unwrap_or("");
        open.server = format!("Qdrant {version}").trim().to_string();
        // the cluster's peers; this read also needs the API key, so a wrong one fails here and not on the tree
        let cluster = open.http.read(Method::GET, "cluster", None).await?;
        open.peers = cluster.get("peers").and_then(Value::as_object).map_or(1, |p| p.len().max(1) as u64);
        Ok(open)
    }
    fn http(&self) -> &Http<Self> {
        &self.http
    }
    const PING: (Method, &'static str) = (Method::GET, "healthz");
    /// "Qdrant 1.16.2, 3 peers", and "4 collections" as the note
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        let colls = self.http.read(Method::GET, "collections", None).await?;
        let n = colls.get("collections").and_then(Value::as_array).map_or(0, Vec::len);
        Ok((server_line(self), Some(console::count(n, "collection"))))
    }
    /// Qdrant wraps every answer: { result, status, time }
    fn result(v: Value) -> Value {
        v.get("result").cloned().unwrap_or(v)
    }
}

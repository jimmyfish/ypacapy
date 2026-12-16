//! Elasticsearch and OpenSearch, over their REST API (reqwest, rustls): one HTTP client per connection, opened on
//! demand and kept for the session. Both speak the same API for everything ypacapy reads.
//!
//! The same rule as the other engines: ypacapy only runs cheap reads on its own.
//! - connecting is GET / (the version and cluster name); Test adds GET _cluster/health
//! - the tree is one _cat/indices (docs.count is the index's own estimate, nothing is counted), _data_stream
//!   and _alias, read when it opens and on Refresh
//! - an index tab reads one page of hits (from and size, track_total_hits off), its mapping, its settings; a
//!   count is one _count, only when asked
//! - the heartbeat is HEAD /
//!
//! The console takes Kibana Dev Tools text (rest/req.rs parses it, guard.rs reads what each request does). Each
//! request goes as written. Cancel and the request timeout stop the wait here; a task the cluster started (a
//! _delete_by_query) runs on there.

use reqwest::Method;
use serde_json::{json, Map, Value};

use super::rest::req::Req;
use super::rest::{self, flatten, json_box, num, rows_of, rows_or_one, Console, Http, Preview, Refused, Reply, Resp, RestClient, Said, Sign, JSON, NDJSON};
use super::*;
use crate::conns::SearchAuth;

mod answers;
pub mod guard;
mod search;
mod tree;

#[cfg(test)]
#[path = "elastic/steps_tests.rs"]
mod steps_tests;
#[cfg(test)]
mod tests;

pub use search::*;
pub use tree::*;

/// Elasticsearch refuses from + size past this (index.max_result_window's default)
pub const MAX_WINDOW: u64 = 10_000;

pub struct EOpen {
    /// https://host:9200/prefix, signed in with a user and password, an API key, or nothing
    http: Http<EOpen>,
    /// "Elasticsearch 8.15.1"
    pub server: String,
    /// "Elasticsearch", "OpenSearch"
    product: &'static str,
    pub cluster: String,
}

/// Elastic Cloud's Cloud ID: name:base64(host[:port]$es-uuid$kibana-uuid), the cluster at https://es-uuid.host
pub fn cloud_url(id: &str) -> Result<String, String> {
    use base64::Engine as _;
    let bad = || "That Cloud ID isn't one Elastic Cloud gives. Copy it again from the deployment's page.".to_string();
    let enc = id.trim().rsplit_once(':').map(|(_, e)| e).unwrap_or(id.trim());
    let raw = base64::engine::general_purpose::STANDARD
        .decode(enc.trim())
        .or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(enc.trim()))
        .map_err(|_| bad())?;
    let text = String::from_utf8(raw).map_err(|_| bad())?;
    let mut parts = text.split('$');
    let (host, es) = (parts.next().unwrap_or(""), parts.next().unwrap_or(""));
    if host.is_empty() || es.is_empty() {
        return Err(bad());
    }
    let (host, port) = match host.rsplit_once(':') {
        Some((h, p)) if p.parse::<u16>().is_ok() => (h, Some(p)),
        _ => (host, None),
    };
    Ok(match port {
        Some(p) if p != "443" => format!("https://{es}.{host}:{p}"),
        _ => format!("https://{es}.{host}"),
    })
}

/// The cluster's address (a Cloud ID's, or host and port), with the path prefix
pub fn base_url(conn: &Conn) -> Result<String, String> {
    let root = match trimmed(&conn.cloud_id) {
        Some(id) if conn.engine == Engine::Elasticsearch => cloud_url(&id)?,
        _ => rest::address(conn, conn.engine.default_port()),
    };
    Ok(rest::with_prefix(conn, root))
}

impl RestClient for EOpen {
    const ENGINES: &'static [Engine] = &[Engine::Elasticsearch, Engine::Opensearch];
    async fn connect(conn: &Conn, password: Option<String>) -> Result<Self, OpenErr> {
        let password = password.filter(|p| !p.is_empty());
        let sign = match (conn.auth, trimmed(&conn.user)) {
            (Some(SearchAuth::None), _) => Sign::None,
            (Some(SearchAuth::Key), _) => Sign::Header(
                "Authorization",
                format!("ApiKey {}", password.clone().ok_or_else(|| OpenErr::refused("Paste the API key. It's kept in the system keychain."))?),
            ),
            (_, Some(u)) => Sign::Basic(u, password),
            (_, None) => Sign::None,
        };
        let http = Http::new(conn, base_url(conn).map_err(OpenErr::refused)?, sign).await.map_err(OpenErr::refused)?;
        let mut open = EOpen { http, server: conn.engine.label().into(), product: "Elasticsearch", cluster: String::new() };
        let root = open.http.read(Method::GET, "", None).await?;
        open.product = if root.pointer("/version/distribution").and_then(Value::as_str) == Some("opensearch") { "OpenSearch" } else { "Elasticsearch" };
        let version = root.pointer("/version/number").and_then(Value::as_str).unwrap_or("");
        open.server = format!("{} {version}", open.product).trim().to_string();
        open.cluster = root.get("cluster_name").and_then(Value::as_str).unwrap_or("").to_string();
        Ok(open)
    }
    fn http(&self) -> &Http<Self> {
        &self.http
    }
    fn served(&self) -> &str {
        &self.server
    }
    const PING: (Method, &'static str) = (Method::HEAD, "");
    /// "Elasticsearch 8.15.1, cluster logs-prod (green, 3 nodes)": _cluster/health, when it can be read
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        let health = self.http.read(Method::GET, "_cluster/health", None).await.ok();
        let mut server = format!("{}, cluster {}", self.server, self.cluster);
        if let Some(h) = health {
            let status = h.get("status").and_then(Value::as_str).unwrap_or("");
            let nodes = h.get("number_of_nodes").and_then(Value::as_u64).unwrap_or(0);
            server += &format!(" ({status}, {})", console::count(nodes as usize, "node"));
        }
        Ok((server, None))
    }
}

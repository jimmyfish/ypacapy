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
//! The console takes Kibana Dev Tools text (es_req parses it). Each request goes as written. Cancel and the
//! request timeout stop the wait here; a task the cluster started (a _delete_by_query) runs on there.

use reqwest::{Client, Method};
use serde_json::{json, Map, Value};

use super::*;
use crate::conns::{MongoTls, SearchAuth};
use crate::es_req::{self, Kind, Req};

/// Elasticsearch refuses from + size past this (index.max_result_window's default)
pub const MAX_WINDOW: u64 = 10_000;

enum Auth {
    None,
    Basic(String, Option<String>),
    Key(String),
}

pub struct EOpen {
    http: Client,
    /// https://host:9200/prefix, no slash at the end
    base: String,
    auth: Auth,
    /// "Elasticsearch 8.15.1"
    pub server: String,
    pub cluster: String,
    pub heartbeat: Option<bool>,
}

/// One answer: the status, and the body as text
pub struct Resp {
    status: u16,
    json: bool,
    body: String,
}

impl Resp {
    fn ok(&self) -> bool {
        self.status < 400
    }
    fn value(&self) -> Option<Value> {
        if self.json { serde_json::from_str(&self.body).ok() } else { None }
    }
    /// "200 OK"
    fn line(&self) -> String {
        let reason = reqwest::StatusCode::from_u16(self.status).ok().and_then(|s| s.canonical_reason()).unwrap_or("");
        format!("{} {reason}", self.status).trim().to_string()
    }
}

fn trimmed(s: &Option<String>) -> Option<String> {
    s.as_deref().map(str::trim).filter(|x| !x.is_empty()).map(String::from)
}

/// Elastic Cloud's Cloud ID: name:base64(host[:port]$es-uuid$kibana-uuid), the cluster at https://es-uuid.host
pub fn cloud_url(id: &str) -> Result<String, String> {
    use base64::Engine as _;
    let bad = || "That Cloud ID isn't one Elastic Cloud gives. Copy it again from the deployment's page.".to_string();
    let enc = id.trim().rsplit_once(':').map(|(_, e)| e).unwrap_or(id.trim());
    let raw = base64::engine::general_purpose::STANDARD.decode(enc.trim()).or_else(|_| base64::engine::general_purpose::STANDARD_NO_PAD.decode(enc.trim())).map_err(|_| bad())?;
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

/// The cluster's address, with the path prefix
pub fn base_url(conn: &Conn) -> Result<String, String> {
    let root = match trimmed(&conn.cloud_id) {
        Some(id) if conn.engine == Engine::Elasticsearch => cloud_url(&id)?,
        _ => {
            let host = trimmed(&conn.host).unwrap_or_else(|| "localhost".into());
            let scheme = if conn.tls.unwrap_or(MongoTls::Off) == MongoTls::Off { "http" } else { "https" };
            format!("{scheme}://{host}:{}", conn.port.unwrap_or(9200))
        }
    };
    let prefix = trimmed(&conn.path_prefix).map(|p| p.trim_matches('/').to_string()).filter(|p| !p.is_empty());
    Ok(match prefix {
        Some(p) => format!("{root}/{p}"),
        None => root,
    })
}

fn client(conn: &Conn) -> Result<Client, String> {
    // reqwest's rustls-no-provider panics on build without one; an Err means another part of the app installed it first
    let _ = rustls::crypto::ring::default_provider().install_default();
    let wait = Duration::from_secs(conn.connect_timeout.filter(|s| *s > 0).map(u64::from).unwrap_or(15));
    let mut b = Client::builder().connect_timeout(wait).user_agent(format!("ypacapy/{}", env!("CARGO_PKG_VERSION")));
    let read = |f: &Option<String>| -> Result<Option<Vec<u8>>, String> {
        trimmed(f).map(|p| crate::paths::expand_tilde(&p)).map(|p| std::fs::read(&p).map_err(|e| format!("Could not read {}: {e}", p.display()))).transpose()
    };
    let tls = conn.tls.unwrap_or(MongoTls::Off);
    if tls == MongoTls::Insecure {
        b = b.tls_danger_accept_invalid_certs(true);
    }
    if tls != MongoTls::Off || trimmed(&conn.cloud_id).is_some() {
        if let Some(ca) = read(&conn.ssl_ca)? {
            let certs = reqwest::Certificate::from_pem_bundle(&ca).map_err(|e| format!("The CA file isn't a PEM certificate: {e}"))?;
            b = b.tls_certs_merge(certs);
        }
        if let Some(pem) = read(&conn.tls_cert)? {
            // one PEM file holds the client certificate and its key
            b = b.identity(reqwest::Identity::from_pem(&pem).map_err(|e| format!("The client certificate file needs the certificate and its key, in PEM: {e}"))?);
        }
    }
    b.build().map_err(|e| err_text(&e))
}

/// A transport error in words, with what caused it (the driver's top line alone says "error sending request")
pub fn err_text(e: &reqwest::Error) -> String {
    let mut s = if e.is_timeout() { "No answer in time".to_string() } else if e.is_connect() { "Could not connect".to_string() } else { e.to_string() };
    let mut src = std::error::Error::source(e);
    while let Some(c) = src {
        let t = c.to_string();
        if !s.contains(&t) {
            s = format!("{s}: {t}");
        }
        src = c.source();
    }
    // TLS sent to a cluster that speaks plain HTTP: rustls only sees bytes that aren't a TLS record
    if s.contains("InvalidContentType") || s.contains("corrupt message") {
        return format!("{s}. The cluster answered in plain HTTP: turn TLS off, or start the URL with http://");
    }
    s
}

fn lost(e: &reqwest::Error) -> bool {
    e.is_connect() || e.is_timeout() || e.is_request()
}

/// The server's error in one line, as Dev Tools would show it: 400 parsing_exception: unknown query [x]
pub fn says(r: &Resp) -> String {
    let v = r.value();
    let e = v.as_ref().and_then(|v| v.get("error"));
    let what = match e {
        Some(Value::String(s)) => s.clone(),
        Some(e) => {
            let root = e.get("root_cause").and_then(|r| r.get(0)).unwrap_or(e);
            let ty = root.get("type").and_then(Value::as_str).or(e.get("type").and_then(Value::as_str)).unwrap_or("");
            let reason = root.get("reason").and_then(Value::as_str).or(e.get("reason").and_then(Value::as_str)).unwrap_or("");
            // a search's failure says little at the top: the shard's cause says what was wrong
            let cause = e.get("caused_by").and_then(|c| c.get("reason")).and_then(Value::as_str).filter(|c| *c != reason);
            match cause {
                Some(c) if ty == "search_phase_execution_exception" => format!("{ty}: {c}"),
                _ => format!("{ty}: {reason}"),
            }
        }
        None if r.body.trim().is_empty() => String::new(),
        None => r.body.lines().next().unwrap_or("").chars().take(300).collect(),
    };
    format!("{} {what}", r.status).trim().to_string()
}

/// A reply in a few words for the console history: 8 hits, 10 buckets, 3,120 deleted, green, 6 lines
fn short(r: &Resp) -> String {
    if !r.ok() {
        return r.line();
    }
    let Some(v) = r.value() else {
        let n = r.body.lines().filter(|l| !l.trim().is_empty()).count();
        return if r.body.is_empty() { r.line() } else { console::count(n, "line") };
    };
    if let Some(h) = v.pointer("/hits/hits").and_then(Value::as_array) {
        if h.is_empty() {
            if let Some((_, b)) = buckets(&v) {
                return console::count(b.len(), "bucket");
            }
        }
        return console::count(h.len(), "hit");
    }
    for k in ["deleted", "updated", "created"] {
        if let (Some(n), true) = (v.get(k).and_then(Value::as_u64), v.get("total").is_some()) {
            return format!("{} {k}", group(n));
        }
    }
    if let Some(n) = v.get("count").and_then(Value::as_u64) {
        return group(n);
    }
    if let Some(s) = v.get("result").and_then(Value::as_str) {
        return s.to_string();
    }
    if v.get("items").and_then(Value::as_array).is_some() {
        return console::count(v["items"].as_array().map_or(0, Vec::len), "item");
    }
    if v.get("acknowledged").and_then(Value::as_bool) == Some(true) {
        return "acknowledged".into();
    }
    if let Some(s) = v.get("status").and_then(Value::as_str) {
        return s.to_string();
    }
    match &v {
        Value::Array(a) => console::count(a.len(), "item"),
        _ => console::count(r.body.len(), "byte"),
    }
}

/// 1204331 as 1,204,331
fn group(n: u64) -> String {
    let s = n.to_string();
    let mut out = String::new();
    for (i, ch) in s.chars().enumerate() {
        if i > 0 && (s.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

impl EOpen {
    /// Sends one request and records it in the console history. A 4xx or 5xx is an answer, not an error here;
    /// the history marks it as one.
    async fn send(&self, method: &str, path: &str, body: Option<&str>, ndjson: bool, write: bool) -> Result<Resp, reqwest::Error> {
        let text = match body {
            Some(b) => format!("{method} {path}\n{}", b.trim_end()),
            None => format!("{method} {path}"),
        };
        let m = Method::from_bytes(method.as_bytes()).unwrap_or(Method::GET);
        let url = format!("{}/{}", self.base, path.trim_start_matches('/'));
        let mut rq = self.http.request(m, url);
        rq = match &self.auth {
            Auth::None => rq,
            Auth::Basic(u, p) => rq.basic_auth(u, p.as_deref()),
            Auth::Key(k) => rq.header("Authorization", format!("ApiKey {k}")),
        };
        if let Some(b) = body {
            rq = rq.header("Content-Type", if ndjson { "application/x-ndjson" } else { "application/json" }).body(b.to_string());
        }
        let call = async move {
            let r = rq.send().await?;
            let status = r.status().as_u16();
            let json = r.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|c| c.contains("json"));
            let body = r.text().await?;
            Ok::<_, reqwest::Error>(Resp { status, json, body })
        };
        console::sent(text)
            .run_with(call, |l, r| match r {
                Ok(resp) if !resp.ok() => l.err(says(resp)),
                Ok(resp) => l.flag_if(write, console::Flag::Write).result(short(resp)),
                Err(e) => l.err(err_text(e)),
            })
            .await
    }

    /// A request ypacapy makes itself: its JSON, or the server's error in one line
    async fn read(&self, method: &str, path: &str, body: Option<Value>) -> Result<Value, String> {
        let body = body.map(|b| serde_json::to_string_pretty(&b).unwrap_or_default());
        let r = self.send(method, path, body.as_deref(), false, false).await.map_err(|e| err_text(&e))?;
        if !r.ok() {
            return Err(says(&r));
        }
        r.value().ok_or_else(|| format!("The answer to {method} {path} isn't JSON"))
    }
}

async fn connect(conn: &Conn, password: Option<String>) -> Result<EOpen, String> {
    let http = client(conn)?;
    let base = base_url(conn)?;
    let password = password.filter(|p| !p.is_empty());
    let auth = match (conn.auth, trimmed(&conn.user)) {
        (Some(SearchAuth::None), _) => Auth::None,
        (Some(SearchAuth::Key), _) => Auth::Key(password.clone().ok_or("Paste the API key. It's kept in the macOS login keychain.")?),
        (_, Some(u)) => Auth::Basic(u, password),
        (_, None) => Auth::None,
    };
    let mut open = EOpen { http, base, auth, server: conn.engine.label().into(), cluster: String::new(), heartbeat: conn.heartbeat };
    let root = open.read("GET", "", None).await?;
    let product = if root.pointer("/version/distribution").and_then(Value::as_str) == Some("opensearch") { "OpenSearch" } else { "Elasticsearch" };
    let version = root.pointer("/version/number").and_then(Value::as_str).unwrap_or("");
    open.server = format!("{product} {version}").trim().to_string();
    open.cluster = root.get("cluster_name").and_then(Value::as_str).unwrap_or("").to_string();
    Ok(open)
}

impl DbState {
    pub(super) async fn elastic(&self, conn: &Conn) -> Result<Arc<EOpen>, String> {
        if let Some(o) = self.elastic.lock().await.get(&conn.id) {
            return Ok(o.clone());
        }
        let password = password_for(conn).await?;
        // whatever asked for it, opening is part of connecting
        let open = Arc::new(console::again("Connect", connect(conn, password)).await?);
        Ok(self.elastic.lock().await.entry(conn.id.clone()).or_insert(open).clone())
    }
    pub(super) async fn drop_elastic(&self, id: &str) {
        self.elastic.lock().await.remove(id);
    }
}

async fn open_of(state: &DbState, id: &str) -> Result<(Conn, Arc<EOpen>), String> {
    let conn = conns::find(id)?;
    if !conn.engine.is_search() {
        return Err("This connection isn't Elasticsearch or OpenSearch".into());
    }
    let open = state.elastic(&conn).await?;
    Ok((conn, open))
}

// ---------- connections ----------

/// "Elasticsearch 8.15.1, cluster logs-prod (green, 3 nodes)"
pub async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let open = connect(conn, password).await?;
    let health = open.read("GET", "_cluster/health", None).await.ok();
    let ms = t.elapsed().as_millis() as u64;
    let mut server = format!("{}, cluster {}", open.server, open.cluster);
    if let Some(h) = health {
        let status = h.get("status").and_then(Value::as_str).unwrap_or("");
        let nodes = h.get("number_of_nodes").and_then(Value::as_u64).unwrap_or(0);
        server += &format!(" ({status}, {})", console::count(nodes as usize, "node"));
    }
    Ok(TestResult { server, ms })
}

/// A cluster has no databases to pick: the cluster's name stands in for one
pub async fn open_info(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let open = state.elastic(conn).await?;
    let c = open.cluster.clone();
    Ok(OpenInfo { server: open.server.clone(), databases: vec![c.clone()], database: c.clone(), schemas: vec![c.clone()], default_schema: c })
}

// ---------- the tree ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EsIndex {
    name: String,
    /// green, yellow, red; none for a closed index
    health: Option<String>,
    /// open, close
    status: String,
    /// docs.count from _cat: the index's own number, not counted
    docs: Option<u64>,
    /// store.size as _cat says it: 34.2mb
    size: Option<String>,
    /// a leading dot: a system or hidden index (data streams' backing indices too)
    hidden: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EsStream {
    name: String,
    indices: Vec<String>,
    /// the backing indices' docs.count, added up
    docs: Option<u64>,
    hidden: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EsAlias {
    name: String,
    indices: Vec<String>,
    hidden: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EsTree {
    indices: Vec<EsIndex>,
    streams: Vec<EsStream>,
    aliases: Vec<EsAlias>,
    /// green, yellow, red
    health: Option<String>,
    nodes: Option<u64>,
    cluster: String,
}

fn cat_u64(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}

/// The tree: every index (_cat/indices, hidden ones marked), data streams and aliases, and the cluster's health
#[tauri::command]
pub async fn es_tree(id: String, state: State<'_, DbState>) -> Result<EsTree, String> {
    console::scope(&id, Who::App, "Index tree", async {
        let (_, open) = open_of(&state, &id).await?;
        let cat = open.read("GET", "_cat/indices?format=json&h=index,health,status,docs.count,store.size&expand_wildcards=all&s=index", None).await?;
        let mut indices: Vec<EsIndex> = cat
            .as_array()
            .map(|a| {
                a.iter()
                    .filter_map(|r| {
                        let name = r.get("index")?.as_str()?.to_string();
                        Some(EsIndex {
                            hidden: name.starts_with('.'),
                            health: r.get("health").and_then(Value::as_str).filter(|h| !h.is_empty()).map(String::from),
                            status: r.get("status").and_then(Value::as_str).unwrap_or("open").to_string(),
                            docs: r.get("docs.count").and_then(cat_u64),
                            size: r.get("store.size").and_then(Value::as_str).map(String::from),
                            name,
                        })
                    })
                    .collect()
            })
            .unwrap_or_default();
        indices.sort_by(|a, b| a.name.cmp(&b.name));
        // older clusters and some OpenSearch setups have no data streams: an error there is none
        let streams = match open.read("GET", "_data_stream", None).await {
            Ok(v) => v
                .get("data_streams")
                .and_then(Value::as_array)
                .map(|a| {
                    a.iter()
                        .filter_map(|s| {
                            let name = s.get("name")?.as_str()?.to_string();
                            let backing: Vec<String> = s.get("indices").and_then(Value::as_array).map(|i| i.iter().filter_map(|x| x.get("index_name").and_then(Value::as_str).map(String::from)).collect()).unwrap_or_default();
                            let docs = backing.iter().map(|b| indices.iter().find(|i| &i.name == b).and_then(|i| i.docs)).sum::<Option<u64>>();
                            let hidden = name.starts_with('.') || s.get("hidden").and_then(Value::as_bool) == Some(true);
                            Some(EsStream { name, indices: backing, docs, hidden })
                        })
                        .collect()
                })
                .unwrap_or_default(),
            Err(_) => vec![],
        };
        let mut aliases: Vec<EsAlias> = vec![];
        if let Ok(Value::Object(m)) = open.read("GET", "_alias", None).await {
            for (index, v) in m {
                for name in v.get("aliases").and_then(Value::as_object).map(|a| a.keys().cloned().collect::<Vec<_>>()).unwrap_or_default() {
                    match aliases.iter_mut().find(|a| a.name == name) {
                        Some(a) => a.indices.push(index.clone()),
                        None => aliases.push(EsAlias { hidden: name.starts_with('.'), name, indices: vec![index.clone()] }),
                    }
                }
            }
        }
        aliases.sort_by(|a, b| a.name.cmp(&b.name));
        for a in aliases.iter_mut() {
            a.indices.sort();
        }
        let health = open.read("GET", "_cluster/health", None).await.ok();
        Ok(EsTree {
            indices,
            streams,
            aliases,
            health: health.as_ref().and_then(|h| h.get("status")).and_then(Value::as_str).map(String::from),
            nodes: health.as_ref().and_then(|h| h.get("number_of_nodes")).and_then(Value::as_u64),
            cluster: open.cluster.clone(),
        })
    })
    .await
}

// ---------- an index tab ----------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchRequest {
    id: String,
    /// an index, a data stream, an alias or a pattern
    index: String,
    /// the query box: a query clause as JSON (the value of "query"); empty is match_all
    query: Option<String>,
    /// JSON: an array or object, as "sort" takes it
    sort: Option<String>,
    /// JSON: as "_source" takes it (an array of fields, an object, false)
    source: Option<String>,
    size: u64,
    from: u64,
    /// past max_result_window: the previous page's last sort values, sent as search_after in place of from
    after: Option<Value>,
    label: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    /// the hits as the server sent them: _index, _id, _score, _source, sort
    hits: Vec<Value>,
    took: Option<u64>,
    ms: u64,
}

/// One box of the index tab as JSON, or why it isn't
fn field(name: &str, text: &Option<String>) -> Result<Option<Value>, String> {
    match text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(t) => serde_json::from_str(t).map(Some).map_err(|e| format!("The {name} isn't JSON: {e}")),
    }
}

fn query_of(text: &Option<String>) -> Result<Value, String> {
    Ok(field("query", text)?.unwrap_or_else(|| json!({ "match_all": {} })))
}

/// The path of an index, a stream or a pattern: a name that can't be one is refused before it's sent
fn index_path(index: &str) -> Result<String, String> {
    let i = index.trim();
    if i.is_empty() || i.contains(['/', ' ', '"', '\\', '?', '#']) {
        return Err(format!("{i} isn't an index name"));
    }
    Ok(i.to_string())
}

/// An index tab's page as a _search body. Past max_result_window, the last page's sort values (search_after) stand
/// in for from; without them it's refused here, before anything is sent.
fn search_body(req: &SearchRequest) -> Result<Value, String> {
    let mut body = Map::new();
    body.insert("query".into(), query_of(&req.query)?);
    if let Some(s) = field("sort", &req.sort)? {
        body.insert("sort".into(), s);
    }
    if let Some(s) = field("_source", &req.source)? {
        body.insert("_source".into(), s);
    }
    let size = req.size.clamp(1, MAX_WINDOW);
    match &req.after {
        Some(after @ Value::Array(_)) if body.contains_key("sort") => {
            body.insert("search_after".into(), after.clone());
        }
        _ => {
            if req.from + size > MAX_WINDOW {
                return Err(format!("from {} and size {size} go past {MAX_WINDOW}, the most Elasticsearch pages through. Sort on a field to read further with search_after.", req.from));
            }
            if req.from > 0 {
                body.insert("from".into(), json!(req.from));
            }
        }
    }
    body.insert("size".into(), json!(size));
    body.insert("track_total_hits".into(), json!(false));
    Ok(Value::Object(body))
}

/// One page of hits: from and size, with the query, sort and _source. track_total_hits is off: nothing is counted.
#[tauri::command]
pub async fn es_search(req: SearchRequest, state: State<'_, DbState>) -> Result<SearchPage, String> {
    let label = req.label.clone().unwrap_or_else(|| format!("{} · Documents", req.index));
    console::scope(&req.id.clone(), Who::App, label, async move {
        let index = index_path(&req.index)?;
        let body = search_body(&req)?;
        let (_, open) = open_of(&state, &req.id).await?;
        let t = Instant::now();
        let v = open.read("POST", &format!("{index}/_search"), Some(body)).await?;
        Ok(SearchPage {
            hits: v.pointer("/hits/hits").and_then(Value::as_array).cloned().unwrap_or_default(),
            took: v.get("took").and_then(Value::as_u64),
            ms: t.elapsed().as_millis() as u64,
        })
    })
    .await
}

/// The documents a query matches: one _count, only when asked
#[tauri::command]
pub async fn es_count(id: String, index: String, query: Option<String>, state: State<'_, DbState>) -> Result<u64, String> {
    let label = format!("{index} · Count");
    console::scope(&id.clone(), Who::App, label, async move {
        let index = index_path(&index)?;
        let (_, open) = open_of(&state, &id).await?;
        let v = open.read("POST", &format!("{index}/_count"), Some(json!({ "query": query_of(&query)? }))).await?;
        v.get("count").and_then(Value::as_u64).ok_or_else(|| "The answer had no count".into())
    })
    .await
}

/// An index's mapping or settings, as the server sent them. A pattern or alias gives one entry per index.
#[tauri::command]
pub async fn es_index_info(id: String, index: String, what: String, state: State<'_, DbState>) -> Result<Value, String> {
    let (path, label) = match what.as_str() {
        "mapping" => ("_mapping", "Mapping"),
        "settings" => ("_settings", "Settings"),
        _ => return Err(format!("{what} isn't something an index tab reads")),
    };
    console::scope(&id.clone(), Who::App, format!("{index} · {label}"), async move {
        let index = index_path(&index)?;
        let (_, open) = open_of(&state, &id).await?;
        open.read("GET", &format!("{index}/{path}"), None).await
    })
    .await
}

// ---------- the console ----------

/// The first aggregation with buckets, by name, in the response's own order
fn buckets(v: &Value) -> Option<(String, Vec<Value>)> {
    let aggs = v.get("aggregations")?.as_object()?;
    aggs.iter().find_map(|(name, a)| match a.get("buckets") {
        Some(Value::Array(b)) => Some((name.clone(), b.clone())),
        // filters aggregations keyed by name
        Some(Value::Object(m)) => Some((name.clone(), m.iter().map(|(k, b)| { let mut b = b.clone(); if let Some(o) = b.as_object_mut() { o.insert("key".into(), json!(k)); } b }).collect())),
        _ => None,
    })
}

/// A JSON value as a table cell: text as is, null as none, objects and arrays as compact JSON
fn cell(v: &Value) -> Option<String> {
    match v {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        v => Some(v.to_string()),
    }
}

/// An object's leaves as dotted paths (customer.email), arrays kept whole
fn flatten(prefix: &str, v: &Value, out: &mut Vec<(String, Value)>) {
    match v {
        Value::Object(m) if !m.is_empty() => {
            for (k, x) in m {
                let p = if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") };
                flatten(&p, x, out);
            }
        }
        v => out.push((prefix.to_string(), v.clone())),
    }
}

fn col_type(v: &Value) -> &'static str {
    match v {
        // JSON's own words; the grid reads integer and float as numbers, boolean as true/false
        Value::Number(n) if n.is_i64() || n.is_u64() => "integer",
        Value::Number(_) => "float",
        Value::Bool(_) => "boolean",
        Value::Object(_) | Value::Array(_) => "json",
        _ => "string",
    }
}

/// Rows of flattened objects as one table: columns in first-seen order
fn rows_of(items: &[Vec<(String, Value)>]) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>) {
    let mut cols: Vec<(String, &'static str)> = vec![];
    for it in items {
        for (k, v) in it {
            match cols.iter_mut().find(|(c, _)| c == k) {
                Some((_, t)) if *t == "null" => *t = col_type(v),
                Some(_) => {}
                None => cols.push((k.clone(), if v.is_null() { "null" } else { col_type(v) })),
            }
        }
    }
    let rows = items.iter().map(|it| cols.iter().map(|(c, _)| it.iter().find(|(k, _)| k == c).and_then(|(_, v)| cell(v))).collect()).collect();
    (cols.into_iter().map(|(c, t)| ColMeta::new(c, if t == "null" { "string" } else { t })).collect(), rows)
}

/// _cat's text as a table: with ?v the first line names the columns, else they're numbered
fn cat_table(text: &str, header: bool) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>) {
    let mut lines = text.lines().filter(|l| !l.trim().is_empty());
    let head: Vec<String> = if header { lines.next().map(|l| l.split_whitespace().map(String::from).collect()).unwrap_or_default() } else { vec![] };
    let rows: Vec<Vec<Option<String>>> = lines.map(|l| l.split_whitespace().map(|w| Some(w.to_string())).collect()).collect();
    let n = rows.iter().map(Vec::len).max().unwrap_or(0).max(head.len());
    let cols = (0..n).map(|i| ColMeta::new(head.get(i).cloned().unwrap_or_else(|| format!("column {}", i + 1)), if rows.iter().all(|r| r.get(i).and_then(|c| c.as_deref()).is_none_or(|c| c.parse::<f64>().is_ok())) { "number" } else { "string" })).collect();
    let rows = rows.into_iter().map(|mut r| { r.resize(n, None); r }).collect();
    (cols, rows)
}

/// What a response shows: hits as documents, else an aggregation's buckets, else the body itself; the same as a
/// table; and the body as sent for Response. The note says which, when it isn't plain.
fn shown(req: &Req, r: &Resp) -> (ResultSet, Option<String>) {
    let raw = match r.value() {
        Some(v) => serde_json::to_string_pretty(&v).unwrap_or_else(|_| r.body.clone()),
        None => r.body.clone(),
    };
    let set = |docs: Vec<Value>, (columns, rows): (Vec<ColMeta>, Vec<Vec<Option<String>>>)| ResultSet { columns, rows, truncated: false, docs: Some(docs), raw: Some(raw.clone()), note: None };
    let Some(v) = r.value() else {
        if r.body.trim().is_empty() {
            return (ResultSet { raw: Some(raw), ..Default::default() }, None);
        }
        let header = req.path.split_once('?').is_some_and(|(_, q)| q.split('&').any(|p| p == "v" || p.starts_with("v=")));
        let t = cat_table(&r.body, header);
        return (ResultSet { columns: t.0, rows: t.1, truncated: false, docs: None, raw: Some(raw), note: None }, (!header && req.bare().starts_with("_cat")).then(|| "Without ?v, _cat sends no header row, so the columns are numbered.".to_string()));
    };
    if let Some(hits) = v.pointer("/hits/hits").and_then(Value::as_array) {
        if hits.is_empty() {
            if let Some((name, b)) = buckets(&v) {
                let flat: Vec<Vec<(String, Value)>> = b
                    .iter()
                    .map(|x| {
                        let mut out = vec![];
                        // a sub-aggregation's value reads as its name: revenue, not revenue.value
                        if let Some(m) = x.as_object() {
                            for (k, y) in m {
                                match y.get("value") {
                                    Some(val) if y.as_object().is_some_and(|o| o.len() <= 2) => out.push((k.clone(), val.clone())),
                                    _ => flatten(k, y, &mut out),
                                }
                            }
                        }
                        out
                    })
                    .collect();
                let note = format!("Buckets of aggregations.{name}. The search asked for no hits (size 0).");
                return (set(b.clone(), rows_of(&flat)), Some(note));
            }
        }
        let flat: Vec<Vec<(String, Value)>> = hits
            .iter()
            .map(|h| {
                let mut out = vec![("_id".to_string(), h.get("_id").cloned().unwrap_or(Value::Null))];
                if let Some(s) = h.get("_source") {
                    flatten("", s, &mut out);
                }
                out
            })
            .collect();
        let note = v.get("aggregations").map(|_| "The response has aggregations too: Response shows them.".to_string());
        return (set(hits.clone(), rows_of(&flat)), note);
    }
    match &v {
        Value::Array(items) if items.iter().all(Value::is_object) => {
            let flat: Vec<Vec<(String, Value)>> = items.iter().map(|x| { let mut out = vec![]; flatten("", x, &mut out); out }).collect();
            (set(items.clone(), rows_of(&flat)), None)
        }
        v => {
            let mut out = vec![];
            flatten("", v, &mut out);
            (set(vec![v.clone()], rows_of(&[out])), None)
        }
    }
}

/// An error's title: "unknown query [match_phrse] did you mean …" reads "Elasticsearch doesn't know the query match_phrse";
/// anything else is the server's reason, capitalised
fn titled(reason: &str, product: &str) -> String {
    let unknown = reason.strip_prefix("unknown ").and_then(|r| {
        let (what, rest) = r.split_once(" [")?;
        let name = rest.split(']').next()?;
        (!what.is_empty() && what.len() < 40 && !name.is_empty()).then(|| format!("{product} doesn't know the {what} {name}"))
    });
    unknown.unwrap_or_else(|| capitalise(reason))
}

/// "unknown query [match_phrse] did you mean [match_phrase]?", or "did you mean any of [match_phrase, match_none]?":
/// the request with the server's first suggestion in place of the typo
fn suggested(src: &str, reason: &str) -> Option<String> {
    let after = reason.split("did you mean ").nth(1)?;
    let mean = after.strip_prefix("any of ").unwrap_or(after).strip_prefix('[')?.split(']').next()?;
    let wrong = reason.split('[').nth(1)?.split(']').next()?;
    if wrong.is_empty() || wrong == mean || !src.contains(&format!("\"{wrong}\"")) {
        return None;
    }
    let mean = mean.split(',').next()?.trim();
    Some(src.replacen(&format!("\"{wrong}\""), &format!("\"{mean}\""), 1))
}

enum Step {
    Done(Vec<(Req, Resp, u64)>),
    /// the replies before it, the failed one's index, and the answer or the transport error
    Failed(Vec<(Req, Resp, u64)>, usize, Result<Resp, reqwest::Error>),
    Cancelled(bool),
}

pub async fn run(req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
    let t = Instant::now();
    let ms = |t: &Instant| t.elapsed().as_millis() as u64;
    let reqs = match es_req::parse(&req.sql) {
        Ok(r) => r,
        Err(e) => {
            let line = req.sql.lines().nth(e.line).unwrap_or("");
            return Ok(RunOutcome::Error {
                title: "Capy couldn't make sense of the request".into(),
                says: Some(format!("{} at line {}\n{line}", e.message, e.line + 1)),
                message: e.message,
                hint: Some(format!("Capy reads it before sending, so nothing was sent to {}.", conn.name)),
                lost: false,
                ms: ms(&t),
                fix: None,
            });
        }
    };
    let ops = es_req::kinds(&reqs);
    let mut writes: Vec<&'static str> = ops.iter().map(|(k, _)| *k).collect();
    writes.sort_by_key(|k| es_req::KINDS.iter().position(|x| x == k));
    writes.dedup();
    if let Some(ask) = guard::check_kinds(writes, false, Some(ops), &conn, req.approval, guard_state).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let timeout_s = conn.statement_timeout.map(u64::from).unwrap_or_else(|| settings.u64("statementTimeout", 30));
    let token = CancellationToken::new();
    if let Ok(mut runs) = state.runs.lock() {
        runs.insert(req.run_id.clone(), token.clone());
    }
    let started_at = conns::now_ms();
    let open = match state.elastic(&conn).await {
        Ok(o) => o,
        Err(e) => {
            if let Ok(mut runs) = state.runs.lock() {
                runs.remove(&req.run_id);
            }
            return Ok(RunOutcome::Error { title: format!("Could not open {}", conn.name), says: None, message: e, hint: None, lost: true, ms: ms(&t), fix: None });
        }
    };
    let work = async {
        let mut done = vec![];
        for (i, r) in reqs.iter().enumerate() {
            let t1 = Instant::now();
            let write = matches!(es_req::kind(r), Kind::Write(_));
            match open.send(&r.method, &r.path, r.body.as_deref(), r.ndjson(), write).await {
                Ok(resp) if resp.ok() => done.push((r.clone(), resp, t1.elapsed().as_millis() as u64)),
                got => return Step::Failed(done, i, got),
            }
        }
        Step::Done(done)
    };
    let sleep = async {
        if timeout_s > 0 {
            tokio::time::sleep(Duration::from_secs(timeout_s)).await
        } else {
            std::future::pending::<()>().await
        }
    };
    let step = tokio::select! {
        s = work => s,
        _ = token.cancelled() => Step::Cancelled(false),
        _ = sleep => Step::Cancelled(true),
    };
    if let Ok(mut runs) = state.runs.lock() {
        runs.remove(&req.run_id);
    }
    let elapsed = ms(&t);
    if let Step::Cancelled(timeout) = step {
        console::stopped(timeout);
    }
    let from = format!("from {} ({}, cluster {})", conn.name, open.server, open.cluster);
    let outcome = match step {
        Step::Cancelled(timeout) => RunOutcome::Cancelled { ms: elapsed, timeout },
        Step::Failed(before, i, got) => {
            let ran = if before.is_empty() { None } else { Some(format!("The {} before it ran.", if before.len() == 1 { "request".to_string() } else { format!("{} requests", before.len()) })) };
            match got {
                Err(e) if lost(&e) => {
                    state.lose(&conn).await;
                    RunOutcome::Error {
                        title: format!("Lost the connection to {}", conn.name),
                        says: None,
                        message: err_text(&e),
                        hint: Some(ran.unwrap_or_else(|| "A read is safe to send again; Capy never resends a write on its own.".into())),
                        lost: true,
                        ms: elapsed,
                        fix: None,
                    }
                }
                Err(e) => RunOutcome::Error { title: "The request didn't get an answer".into(), says: None, message: err_text(&e), hint: ran, lost: false, ms: elapsed, fix: None },
                Ok(resp) => {
                    let s = says(&resp);
                    let reason = s.split_once(": ").map(|(_, r)| r).unwrap_or(&s).to_string();
                    let fix = suggested(&req.sql, &reason);
                    let r = &reqs[i];
                    let hint = match (&fix, &ran) {
                        (_, Some(ran)) => Some(ran.clone()),
                        (Some(_), None) => Some(format!("{} read the request and ran nothing.", open.server.split(' ').next().unwrap_or("The cluster"))),
                        (None, None) if resp.status == 404 => Some(format!("{} answered 404 to {}.", open.server.split(' ').next().unwrap_or("The cluster"), r.head())),
                        _ => None,
                    };
                    RunOutcome::Error { title: titled(reason.lines().next().unwrap_or(""), open.server.split(' ').next().unwrap_or("The cluster")), says: Some(s.clone()), message: s, hint, lost: false, ms: elapsed, fix }
                }
            }
        }
        Step::Done(replies) => {
            let mut messages = vec![];
            let mut sets = vec![];
            let mut ddl = false;
            for (r, resp, t1) in &replies {
                let (mut set, note) = shown(r, resp);
                set.note = note.clone();
                let took = resp.value().and_then(|v| v.get("took").and_then(Value::as_u64));
                messages.push(format!("{}: {}, {} in {}, {from}", r.head(), resp.line(), short(resp), took.map(|t| format!("{t} ms (took)")).unwrap_or(format!("{t1} ms"))));
                if let Some(n) = note {
                    messages.push(n);
                }
                if let Kind::Write(k) = es_req::kind(r) {
                    if matches!(k, "drop" | "create" | "settings" | "_reindex") {
                        ddl = true;
                    }
                }
                sets.push(set);
            }
            let (last_r, last_resp, _) = replies.last().expect("at least one request");
            let wrote = matches!(es_req::kind(last_r), Kind::Write(_));
            let v = last_resp.value();
            let affected = v.as_ref().and_then(|v| ["deleted", "updated", "created"].iter().map(|k| v.get(*k).and_then(Value::as_u64).unwrap_or(0)).reduce(|a, b| a + b)).filter(|n| *n > 0);
            RunOutcome::Done { affected: if wrote { affected } else { None }, last_is_query: !wrote, sets, messages, ms: elapsed, limit: None, ddl, server: open.server.clone() }
        }
    };
    if req.history && conn.keeps_history(settings) {
        let (status, rows, error) = match &outcome {
            RunOutcome::Done { sets, affected, .. } => ("ok", affected.map(|a| a as i64).or(sets.last().map(|s| s.docs.as_ref().map_or(s.rows.len(), Vec::len) as i64)), None),
            RunOutcome::Error { title, .. } => ("error", None, Some(title.clone())),
            _ => ("cancelled", None, None),
        };
        let _ = store
            .add_history(HistoryEntry { id: 0, conn_id: conn.id.clone(), conn_name: conn.name.clone(), engine: conn.engine, database: open.cluster.clone(), sql: req.sql.clone(), started_at, ms: elapsed as i64, rows, status: status.into(), error })
            .await;
    }
    Ok(outcome)
}

/// The optional heartbeat: HEAD / on each open cluster that has it on. The HTTP client opens new connections on
/// its own, so a cluster that answers is up.
pub(super) async fn heartbeat(state: &DbState, global: bool, beat: &mut super::Beat<'_>) {
    let opens: Vec<(String, Arc<EOpen>)> = state.elastic.lock().await.iter().filter(|(_, o)| o.heartbeat.unwrap_or(global)).map(|(id, o)| (id.clone(), o.clone())).collect();
    for (id, o) in opens {
        beat.start(&id);
        let up = console::scope(&id, Who::App, "Heartbeat", async {
            let url = format!("{}/", o.base);
            let mut rq = o.http.head(url);
            rq = match &o.auth {
                Auth::None => rq,
                Auth::Basic(u, p) => rq.basic_auth(u, p.as_deref()),
                Auth::Key(k) => rq.header("Authorization", format!("ApiKey {k}")),
            };
            let call = async move { rq.send().await.and_then(|r| r.error_for_status()) };
            console::ping("HEAD /", super::BEAT_WAIT, call, |r| r.status().as_u16().to_string(), err_text).await
        })
        .await;
        beat.done(&id, Some(up));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cloud_ids_point_at_the_cluster() {
        use base64::Engine as _;
        let enc = base64::engine::general_purpose::STANDARD.encode("ap-southeast-1.aws.found.io:9243$abc123$kb456");
        assert_eq!(cloud_url(&format!("logs-prod:{enc}")).unwrap(), "https://abc123.ap-southeast-1.aws.found.io:9243");
        let enc = base64::engine::general_purpose::STANDARD.encode("us-east-1.aws.found.io$es1$kb1");
        assert_eq!(cloud_url(&format!("x:{enc}")).unwrap(), "https://es1.us-east-1.aws.found.io");
        assert!(cloud_url("nope").is_err());
    }

    fn resp(status: u16, body: &str) -> Resp {
        Resp { status, json: body.trim_start().starts_with(['{', '[']), body: body.into() }
    }

    #[test]
    fn errors_read_like_dev_tools() {
        let r = resp(400, r#"{"error":{"root_cause":[{"type":"parsing_exception","reason":"unknown query [match_phrse] did you mean [match_phrase]?"}],"type":"parsing_exception","reason":"x"},"status":400}"#);
        assert_eq!(says(&r), "400 parsing_exception: unknown query [match_phrse] did you mean [match_phrase]?");
        let src = "GET customers/_search\n{ \"query\": { \"match_phrse\": { \"a\": \"b\" } } }";
        assert_eq!(suggested(src, "unknown query [match_phrse] did you mean [match_phrase]?").unwrap(), src.replace("match_phrse", "match_phrase"));
        assert_eq!(titled("unknown query [match_phrse] did you mean any of [match_phrase, match_none]?", "OpenSearch"), "OpenSearch doesn't know the query match_phrse");
        assert_eq!(titled("index [nope] missing", "Elasticsearch"), "Index [nope] missing");
        assert_eq!(says(&resp(404, "")), "404");
    }

    #[test]
    fn hits_buckets_and_cat_become_tables() {
        let req = |p: &str| es_req::parse(&format!("GET {p}")).unwrap().remove(0);
        let (s, note) = shown(&req("orders/_search"), &resp(200, r#"{"took":3,"hits":{"hits":[{"_id":"1","_source":{"status":"paid","customer":{"email":"a@x"}}},{"_id":"2","_source":{"total":5}}]}}"#));
        let names: Vec<&str> = s.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["_id", "status", "customer.email", "total"]);
        assert_eq!(s.rows[1], vec![Some("2".into()), None, None, Some("5".into())]);
        assert!(note.is_none());
        let (s, note) = shown(&req("orders/_search"), &resp(200, r#"{"hits":{"total":{"value":0},"hits":[]},"aggregations":{"by_day":{"buckets":[{"key_as_string":"2026-11-07","key":1,"doc_count":412,"revenue":{"value":48210.5}}]}}}"#));
        let names: Vec<&str> = s.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["key_as_string", "key", "doc_count", "revenue"]);
        assert_eq!(s.rows[0][3].as_deref(), Some("48210.5"));
        assert!(note.unwrap().starts_with("Buckets of aggregations.by_day."));
        let (s, _) = shown(&req("_cat/indices?v"), &resp(200, "health index docs.count\ngreen  orders 48213\n"));
        assert_eq!(s.columns.len(), 3);
        assert_eq!(s.rows[0][1].as_deref(), Some("orders"));
    }

    #[test]
    fn short_words_for_the_history() {
        assert_eq!(short(&resp(200, r#"{"took":1,"hits":{"hits":[{},{}]}}"#)), "2 hits");
        assert_eq!(short(&resp(200, r#"{"took":842,"total":3120,"deleted":3120}"#)), "3,120 deleted");
        assert_eq!(short(&resp(200, r#"{"status":"green"}"#)), "green");
        assert_eq!(short(&resp(404, "")), "404 Not Found");
    }

    async fn one(o: &EOpen, src: &str) -> (Req, Resp) {
        let r = es_req::parse(src).expect("parses").remove(0);
        let resp = o.send(&r.method, &r.path, r.body.as_deref(), r.ndjson(), false).await.expect("answers");
        (r, resp)
    }

    /// Needs a local Elasticsearch or OpenSearch on localhost:9200 without sign-in, seeded with dev/seed/elastic.sh:
    /// `cargo test --lib -- --ignored elastic_live`. Reads only.
    #[tokio::test]
    #[ignore]
    async fn elastic_live() {
        let conn: Conn = serde_json::from_value(json!({ "id": "t", "name": "local", "engine": "elasticsearch", "host": "localhost", "port": 9200, "auth": "none" })).unwrap();
        let t = test(&conn, None).await.expect("test");
        assert!(t.server.contains(", cluster "), "{}", t.server);
        let o = connect(&conn, None).await.expect("connect");
        assert!(o.server.starts_with("Elasticsearch") || o.server.starts_with("OpenSearch"), "{}", o.server);

        // TLS on, to a cluster that speaks plain HTTP: the error says so
        let tls: Conn = serde_json::from_value(json!({ "id": "t2", "name": "local", "engine": "elasticsearch", "host": "localhost", "port": 9200, "auth": "none", "tls": "on" })).unwrap();
        let e = connect(&tls, None).await.err().expect("TLS to plain HTTP fails");
        assert!(e.contains("plain HTTP"), "{e}");

        // hits: _id, then _source flattened; docs are the hits as sent
        let (r, resp) = one(&o, "GET capy_capybaras/_search\n{ \"size\": 3, \"sort\": [{ \"born_on\": \"asc\" }] }").await;
        assert!(resp.ok(), "{}", resp.body);
        let (set, note) = shown(&r, &resp);
        assert_eq!(set.rows.len(), 3);
        assert_eq!(set.columns[0].name, "_id");
        assert!(set.columns.iter().any(|c| c.name == "habitat.name"));
        assert_eq!(set.docs.as_ref().map(Vec::len), Some(3));
        assert!(note.is_none());

        // an aggregation with size 0: its buckets, and a note saying so
        let (r, resp) = one(&o, "GET capy_feedings/_search\n{ \"size\": 0, \"aggs\": { \"by_food\": { \"terms\": { \"field\": \"food\" } } } }").await;
        let (set, note) = shown(&r, &resp);
        assert_eq!(set.rows.len(), 5, "{:?}", set.columns);
        assert!(note.unwrap().contains("aggregations.by_food"));

        // _cat with ?v: a table with its own header row, no documents
        let (r, resp) = one(&o, "GET _cat/indices/capy_*?v&s=index").await;
        let (set, _) = shown(&r, &resp);
        assert!(set.docs.is_none());
        assert!(set.columns.iter().any(|c| c.name == "index"), "{:?}", set.columns);

        // a typo the server knows the fix for
        let src = "GET capy_capybaras/_search\n{ \"query\": { \"match_phrse\": { \"name\": \"capy 1\" } } }";
        let (_, resp) = one(&o, src).await;
        assert_eq!(resp.status, 400);
        let s = says(&resp);
        let reason = s.split_once(": ").map(|(_, r)| r).unwrap_or(&s);
        assert!(suggested(src, reason).unwrap().contains("\"match_phrase\""), "{s}");

        // paging past 10,000: from and size refuse; search_after from the last hit's sort goes on
        let page = |from: u64, after: Option<Value>| SearchRequest { id: "t".into(), index: "capy_events".into(), query: None, sort: Some(r#"[{ "seq": "asc" }]"#.into()), source: None, size: 1000, from, after, label: None };
        assert!(search_body(&page(9500, None)).is_err());
        let v = o.read("POST", "capy_events/_search", Some(search_body(&page(9000, None)).unwrap())).await.unwrap();
        let hits = v.pointer("/hits/hits").and_then(Value::as_array).unwrap();
        assert_eq!(hits.len(), 1000);
        let after = hits.last().unwrap().get("sort").cloned();
        let v = o.read("POST", "capy_events/_search", Some(search_body(&page(10_000, after)).unwrap())).await.unwrap();
        let first = v.pointer("/hits/hits/0/_source/seq").and_then(Value::as_u64);
        assert_eq!(first, Some(10_001));
    }
}

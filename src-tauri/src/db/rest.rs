//! What the HTTP engines share. Elasticsearch, OpenSearch and Qdrant speak JSON over HTTP (reqwest, rustls), and
//! their consoles take the same text (req.rs parses it: a method line, then a JSON body). ClickHouse uses the client,
//! the sign-in and the open/cache/heartbeat here, with a console run of its own (clickhouse.rs). This holds:
//! - the HTTP client for a connection, one request recorded in the console history, and its answer (Resp)
//! - a JSON answer as a table: objects flattened to dotted paths, columns in first-seen order
//! - the console's run (run.rs): each request in order through the shared runner (step_run). Each engine says
//!   only what is its own, through Console.

use std::future::Future;
use std::marker::PhantomData;
use std::net::SocketAddr;

use reqwest::{Client, Method, RequestBuilder};
use serde_json::Value;

use super::*;
use crate::conns::TlsMode;

pub mod req;
mod run;

pub(in crate::db) use super::client::test;
use req::{Examples, Req};
#[cfg(test)]
pub(in crate::db) use run::Call;
pub use run::{run, Console, Refused, Reply};

// ---------- HTTP ----------

/// One answer: the status, the body as text, and the body read as JSON once (None: not JSON, by content type)
pub struct Resp {
    pub status: u16,
    pub body: String,
    value: Option<Value>,
}

impl Resp {
    /// `json`: the server said it sent JSON
    pub fn new(status: u16, body: String, json: bool) -> Self {
        let value = if json { serde_json::from_str(&body).ok() } else { None };
        Resp { status, body, value }
    }
    pub fn ok(&self) -> bool {
        self.status < 400
    }
    pub fn value(&self) -> Option<&Value> {
        self.value.as_ref()
    }
    /// The body for Response: JSON pretty printed, anything else as sent
    pub fn pretty(&self) -> String {
        self.value.as_ref().and_then(|v| serde_json::to_string_pretty(v).ok()).unwrap_or_else(|| self.body.clone())
    }
    /// "200 OK"
    pub fn line(&self) -> String {
        let reason = reqwest::StatusCode::from_u16(self.status).ok().and_then(|s| s.canonical_reason()).unwrap_or("");
        format!("{} {reason}", self.status).trim().to_string()
    }
}

/// http(s)://host:port, from the connection's host, port (the engine's own without one) and TLS
pub fn address(conn: &Conn, default_port: u16) -> String {
    let host = host_of(conn);
    let scheme = if conn.tls_mode() == TlsMode::Off { "http" } else { "https" };
    format!("{scheme}://{host}:{}", conn.port.unwrap_or(default_port))
}

/// The address with the connection's path prefix (a server behind a proxy on /es), no slash at the end
pub fn with_prefix(conn: &Conn, root: String) -> String {
    match trimmed(&conn.path_prefix).map(|p| p.trim_matches('/').to_string()).filter(|p| !p.is_empty()) {
        Some(p) => format!("{root}/{p}"),
        None => root,
    }
}

/// The HTTP client for a connection: its connect timeout, TLS, CA and client certificate. `resolve`: a host name
/// looked up as that address instead (the SSH tunnel's, see `through`).
pub(in crate::db) fn client(conn: &Conn, resolve: Option<(&str, SocketAddr)>) -> Result<Client, String> {
    // reqwest's rustls-no-provider panics on build without a provider: the app's one (lib.rs), installed at start;
    // ensured here too for a caller that never went through run() (the live tests)
    crate::tls_provider();
    let wait = conn.connect_wait();
    let mut b = Client::builder().connect_timeout(wait).user_agent(format!("ypacapy/{}", env!("CARGO_PKG_VERSION")));
    let tls = conn.tls_mode();
    if tls == TlsMode::Insecure {
        b = b.tls_danger_accept_invalid_certs(true);
    }
    if tls != TlsMode::Off || trimmed(&conn.cloud_id).is_some() {
        if let Some(ca) = tls::read_pem(&conn.ssl_ca)? {
            let certs = reqwest::Certificate::from_pem_bundle(&ca).map_err(tls::ca_not_pem)?;
            b = b.tls_certs_merge(certs);
        }
        if let Some(pem) = tls::read_pem(&conn.tls_cert)? {
            // one PEM file holds the client certificate and its key
            b = b.identity(reqwest::Identity::from_pem(&pem).map_err(|e| tls::needs_key(Some(&e)))?);
        }
    }
    if let Some((host, at)) = resolve {
        b = b.resolve(host, at);
    }
    b.build().map_err(|e| err_text(&e))
}

/// Through an SSH tunnel (T29): the base address with its port the tunnel's forward to the host and port it names,
/// and the host name to look up as 127.0.0.1. The URL keeps the host's name, so TLS checks the certificate against
/// it (SNI too); its port is the one the client dials (reqwest's resolve with port 0). A host given as an IP address
/// has no name to keep: the URL says 127.0.0.1.
async fn through(base: &str, t: &crate::ssh::Tunnel) -> Result<(String, Option<String>), String> {
    let mut url = reqwest::Url::parse(base).map_err(|e| format!("{base} isn't an address: {e}"))?;
    let host = url.host_str().ok_or_else(|| format!("{base} has no host."))?.trim_matches(['[', ']']).to_string();
    let port = url.port_or_known_default().unwrap_or(80);
    let at = t.forward(&host, port).await?;
    let ip = host.parse::<std::net::IpAddr>().is_ok();
    if ip {
        url.set_host(Some(&at.ip().to_string())).map_err(|e| e.to_string())?;
    }
    url.set_port(Some(at.port())).map_err(|_| format!("{base} can't take a port."))?;
    // Url writes an empty path as "/": the requests add their own
    Ok((url.as_str().trim_end_matches('/').to_string(), (!ip).then_some(host)))
}

/// A transport error in words, with what caused it (the driver's top line alone says "error sending request")
pub fn err_text(e: &reqwest::Error) -> String {
    let mut s = if e.is_timeout() {
        "No answer in time".to_string()
    } else if e.is_connect() {
        "Could not connect".to_string()
    } else {
        e.to_string()
    };
    let mut src = std::error::Error::source(e);
    while let Some(c) = src {
        let t = c.to_string();
        if !s.contains(&t) {
            s = format!("{s}: {t}");
        }
        src = c.source();
    }
    // TLS sent to a server that speaks plain HTTP: rustls only sees bytes that aren't a TLS record
    if s.contains("InvalidContentType") || s.contains("corrupt message") {
        return format!("{s}. The server answered in plain HTTP: turn TLS off, or start the URL with http://");
    }
    s
}

/// A transport error that means the server is gone, not that it refused
pub fn lost(e: &reqwest::Error) -> bool {
    e.is_connect() || e.is_timeout() || e.is_request()
}

pub const JSON: &str = "application/json";
/// _bulk and _msearch's body: one JSON object per line
pub const NDJSON: &str = "application/x-ndjson";

/// How a connection's requests sign in
pub enum Sign {
    None,
    /// a user and its password
    Basic(String, Option<String>),
    /// a header and its value: Elasticsearch's Authorization: ApiKey …, Qdrant's api-key
    Header(&'static str, String),
}

/// A connection's HTTP side: the client, the address and how it signs in. C is the engine, whose words the console
/// history uses for each request it sends.
pub struct Http<C> {
    client: Client,
    /// https://host:port/prefix, no slash at the end
    pub base: String,
    sign: Sign,
    engine: PhantomData<fn() -> C>,
}

impl<C> Http<C> {
    /// Through the connection's SSH tunnel when it has one; the tunnel registry (or the Test) keeps it open
    pub async fn new(conn: &Conn, base: String, sign: Sign) -> Result<Self, String> {
        let (base, name) = match crate::ssh::tunnel_for(conn).await? {
            Some(t) => through(&base, &t).await?,
            None => (base, None),
        };
        let resolve = name.as_deref().map(|n| (n, SocketAddr::from(([127, 0, 0, 1], 0))));
        Ok(Http { client: client(conn, resolve)?, base, sign, engine: PhantomData })
    }

    /// One request to base/path, signed in
    pub fn call(&self, method: Method, path: &str) -> RequestBuilder {
        let rq = self.client.request(method, format!("{}/{}", self.base, path.trim_start_matches('/')));
        match &self.sign {
            Sign::None => rq,
            Sign::Basic(u, p) => rq.basic_auth(u, p.as_deref()),
            Sign::Header(name, value) => rq.header(*name, value),
        }
    }
}

/// Sending needs the engine's console words: the history line says what came back in them (C::says, C::short)
impl<C: Console> Http<C> {
    /// Sends one request, its body as `content_type`, and records it in the console history. A 4xx or 5xx is an
    /// answer, not an error here.
    pub async fn send(&self, method: Method, path: &str, body: Option<&str>, content_type: &str, write: bool) -> Result<Resp, reqwest::Error> {
        let text = request_text(&method, path, body);
        let mut rq = self.call(method, path);
        if let Some(b) = body {
            rq = rq.header("Content-Type", content_type).body(b.to_string());
        }
        send::<C>(rq, text, write).await
    }

    /// A request ypacapy makes itself: its JSON as the engine reads it (C::result), or why not (the server's error
    /// in one line)
    pub async fn read(&self, method: Method, path: &str, body: Option<Value>) -> Result<Value, PageErr> {
        let body = body.map(|b| serde_json::to_string_pretty(&b).unwrap_or_default());
        let r = self.send(method.clone(), path, body.as_deref(), JSON, false).await.map_err(PageErr::sent)?;
        if !r.ok() {
            return Err(PageErr::server(C::says(&r).text));
        }
        r.value().cloned().map(C::result).ok_or_else(|| PageErr::server(format!("The answer to {method} {path} isn't JSON")))
    }
}

/// How a REST engine's client opens, is kept for the session and is read: what the tabs and the heartbeat need
pub trait RestClient: Send + Sync + Sized + 'static {
    /// the engines this client serves: a tab's read on any other connection is refused
    const ENGINES: &'static [Engine];
    /// opens a client: what the server says it is, signed in with the keychain's secret. Lost when nothing answered
    /// (`lost`, or a read's PageErr::Lost).
    fn connect(conn: &Conn, secret: Option<String>) -> impl Future<Output = Result<Self, OpenErr>> + Send;
    fn http(&self) -> &Http<Self>;
    /// what the server says it is, as connecting read it (Kept::server): "Elasticsearch 8.15.1", "Qdrant 1.16.2"
    fn served(&self) -> &str;
    /// the heartbeat's request: a method and a path
    const PING: (Method, &'static str);
    /// Test's read once connected, timed with the connect: what the server is, and a note ("4 collections")
    fn tested(&self) -> impl Future<Output = Result<(String, Option<String>), String>> + Send;
    /// a read's JSON as callers take it: Elasticsearch's whole answer, Qdrant's result
    fn result(v: Value) -> Value {
        v
    }
}

/// Opening the connection: the kept client, and what stands in for a database and a schema
pub(super) async fn open_info<C: Console>(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let open = state.open::<C>(conn, "").await?;
    Ok(OpenInfo::single(open.server().to_string(), open.stand_in()))
}

/// One read a tab (or a tree row) makes, in the console history as "<name> · <what>": the name as a path segment
/// (`path`: the engine's segment for it, checked before anything opens), then `read` with the connection's client and
/// the segment (page::tab_read)
pub(super) async fn tab_read<C, T, F, Fut>(
    state: &DbState,
    id: &str,
    name: &str,
    path: fn(&str) -> Result<String, PageErr>,
    what: &str,
    read: F,
) -> Result<T, PageErr>
where
    C: RestClient,
    F: FnOnce(Arc<C>, String) -> Fut,
    Fut: Future<Output = Result<T, PageErr>>,
{
    let seg = path(name)?;
    super::page::tab_read::<C, _, _, _>(state, id, format!("{name} · {what}"), |open, _| read(open, seg)).await
}

/// A REST console's driver, one per client type: Elasticsearch and OpenSearch (`EOpen`), Qdrant (`QOpen`). Each
/// reads its console text with its own guard (elastic/guard.rs, qdrant/guard.rs); connecting, Test, the run and the
/// heartbeat are this module's. Their sidebars are their own, and documents have no declared columns.
pub(in crate::db) struct Rest<C>(PhantomData<fn() -> C>);

impl<C> Rest<C> {
    pub const NEW: Rest<C> = Rest(PhantomData);
}

impl<C: Console> EngineDriver for Rest<C> {
    type Open = C;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        test::<C>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        open_info::<C>(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run::<C>(req, &conn, cx).await
    }
}

/// The server's error, as the history and the error box show it ("400 parsing_exception: unknown query [x]"), and
/// its reason alone ("unknown query [x]"), which the engine reads for a title and a fix
pub struct Said {
    pub text: String,
    pub reason: String,
}

impl Said {
    /// With no reason, the text stands in for one
    pub fn new(text: String, reason: String) -> Said {
        let reason = if reason.is_empty() { text.clone() } else { reason };
        Said { text, reason }
    }
}

/// Sends one request (signed in, body attached) and records it in the console history as `text`, in the engine's
/// words. A 4xx or 5xx is an answer, not an error here; the history marks it as one.
async fn send<C: Console>(rq: RequestBuilder, text: String, write: bool) -> Result<Resp, reqwest::Error> {
    let call = async move {
        let r = rq.send().await?;
        let status = r.status().as_u16();
        let json = r.headers().get("content-type").and_then(|v| v.to_str().ok()).is_some_and(|c| c.contains("json"));
        let body = r.text().await?;
        Ok::<_, reqwest::Error>(Resp::new(status, body, json))
    };
    console::sent(text)
        .run_with(call, |l, r| match r {
            Ok(resp) if !resp.ok() => l.err(C::says(resp).text),
            Ok(resp) => l.flag_if(write, console::Flag::Write).result(C::short(resp)),
            Err(e) => l.err(err_text(e)),
        })
        .await
}

/// "POST orders/_search", then the body, as the console history shows a request
fn request_text(method: &Method, path: &str, body: Option<&str>) -> String {
    match body {
        Some(b) => format!("{method} {path}\n{}", b.trim_end()),
        None => format!("{method} {path}"),
    }
}

/// A transport error: lost when the server is gone
impl PageErr {
    pub fn sent(e: reqwest::Error) -> PageErr {
        let message = err_text(&e);
        if lost(&e) {
            PageErr::Lost { message }
        } else {
            PageErr::Server { message }
        }
    }
}

/// A tab's read as the request it would send, for Open as a request: the path and the body. Nothing is sent.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "RequestPreview"))]
pub struct Preview {
    pub path: String,
    #[cfg_attr(test, ts(type = "unknown"))]
    pub body: Value,
}

/// One box of a tab as JSON, or why it isn't; empty is none
pub fn json_box(field: &'static str, text: &Option<String>) -> Result<Option<Value>, PageErr> {
    match text.as_deref().map(str::trim).filter(|t| !t.is_empty()) {
        None => Ok(None),
        Some(t) => serde_json::from_str(t).map(Some).map_err(|e| PageErr::bad(field, format!("The {field} isn't JSON"), Some(e.to_string()))),
    }
}

/// A name (an index, a collection) as one path segment: one that can't be is refused before it's sent
pub fn segment(name: &str, what: &str) -> Result<String, PageErr> {
    let n = name.trim();
    if n.is_empty() || n.contains(['/', ' ', '"', '\\', '?', '#', '%']) {
        return Err(PageErr::server(format!("{n} isn't {what}")));
    }
    Ok(n.to_string())
}

// ---------- JSON as a table ----------

/// A JSON number or a quoted one
pub(in crate::db) fn num(v: &Value) -> Option<u64> {
    v.as_u64().or_else(|| v.as_str().and_then(|s| s.parse().ok()))
}

/// A JSON value as a table cell: text as is, null as none, objects and arrays as compact JSON (ClickHouse's
/// numbers as it wrote them, its maps and tuples too)
pub(in crate::db) fn cell(v: &Value) -> Option<String> {
    match v {
        Value::Null => None,
        Value::String(s) => Some(s.clone()),
        v => Some(v.to_string()),
    }
}

/// An object's leaves as dotted paths (customer.email), arrays kept whole
pub fn flatten(prefix: &str, v: &Value) -> Vec<(String, Value)> {
    match v {
        Value::Object(m) if !m.is_empty() => {
            m.iter().flat_map(|(k, x)| flatten(&if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") }, x)).collect()
        }
        v => vec![(prefix.to_string(), v.clone())],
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

/// A table: its columns, and its rows of cells
pub type Table = (Vec<ColMeta>, Vec<Vec<Option<String>>>);

/// Rows of flattened objects as one table: columns in first-seen order
pub fn rows_of(items: &[Vec<(String, Value)>]) -> Table {
    let mut cols: Vec<(String, &'static str)> = vec![];
    let mut index: HashMap<&str, usize> = HashMap::new();
    for it in items {
        for (k, v) in it {
            match index.get(k.as_str()).copied() {
                Some(i) => {
                    if cols[i].1 == "null" {
                        cols[i].1 = col_type(v);
                    }
                }
                None => {
                    index.insert(k.as_str(), cols.len());
                    cols.push((k.clone(), if v.is_null() { "null" } else { col_type(v) }));
                }
            }
        }
    }
    let width = cols.len();
    let rows = items
        .iter()
        .map(|it| {
            let mut row = vec![None; width];
            for (k, v) in it {
                if let Some(&i) = index.get(k.as_str()) {
                    if row[i].is_none() {
                        row[i] = cell(v);
                    }
                }
            }
            row
        })
        .collect();
    (cols.into_iter().map(|(c, t)| ColMeta::new(c, if t == "null" { "string" } else { t })).collect(), rows)
}

/// An answer that isn't hits or points, as rows: an array of objects is one row each, anything else one row. A
/// value that isn't an object goes under the column `bare`. The items are what the rows were read from.
pub fn rows_or_one(v: &Value, bare: &str) -> (Vec<Value>, Table) {
    let items = match v {
        Value::Array(a) if a.iter().all(Value::is_object) => a.clone(),
        v => vec![v.clone()],
    };
    let flat: Vec<Vec<(String, Value)>> = items.iter().map(|x| flatten(if x.is_object() { "" } else { bare }, x)).collect();
    let table = rows_of(&flat);
    (items, table)
}

/// A response as a test writes it: JSON when the body looks like JSON
#[cfg(test)]
pub(in crate::db) fn resp(status: u16, body: &str) -> Resp {
    Resp::new(status, body.into(), body.trim_start().starts_with(['{', '[']))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_fix_button_names_the_command() {
        let Recover::Fix { label, .. } = Recover::use_and_run("HGETALL k".into(), None) else { panic!() };
        assert_eq!(label, "Use HGETALL and run");
    }
}

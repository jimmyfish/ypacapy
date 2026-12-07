//! What the HTTP engines share. Elasticsearch, OpenSearch and Qdrant speak JSON over HTTP (reqwest, rustls), and
//! their consoles take the same text (es_req parses it: a method line, then a JSON body). ClickHouse uses the client,
//! the sign-in and the open/cache/heartbeat here, with a console run of its own (clickhouse.rs). This holds:
//! - the HTTP client for a connection, one request recorded in the console history, and its answer (Resp)
//! - a JSON answer as a table: objects flattened to dotted paths, columns in first-seen order
//! - the console's run: parse, the write guard, each request in order under Cancel and the request timeout,
//!   the outcome and its history row. Each engine says only what is its own, through Console.

use std::future::Future;
use std::marker::PhantomData;

use reqwest::{Client, Method, RequestBuilder};
use serde_json::Value;

use super::*;
use crate::conns::TlsMode;
use crate::es_req::{self, Kind, Req};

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
    let host = trimmed(&conn.host).unwrap_or_else(|| "localhost".into());
    let scheme = if conn.tls.unwrap_or(TlsMode::Off) == TlsMode::Off { "http" } else { "https" };
    format!("{scheme}://{host}:{}", conn.port.unwrap_or(default_port))
}

/// The address with the connection's path prefix (a server behind a proxy on /es), no slash at the end
pub fn with_prefix(conn: &Conn, root: String) -> String {
    match trimmed(&conn.path_prefix).map(|p| p.trim_matches('/').to_string()).filter(|p| !p.is_empty()) {
        Some(p) => format!("{root}/{p}"),
        None => root,
    }
}

/// The HTTP client for a connection: its connect timeout, TLS, CA and client certificate
pub(in crate::db) fn client(conn: &Conn) -> Result<Client, String> {
    // reqwest's rustls-no-provider panics on build without one; an Err means another part of the app installed it first
    let _ = rustls::crypto::ring::default_provider().install_default();
    let wait = conn.connect_wait();
    let mut b = Client::builder().connect_timeout(wait).user_agent(format!("ypacapy/{}", env!("CARGO_PKG_VERSION")));
    let tls = conn.tls.unwrap_or(TlsMode::Off);
    if tls == TlsMode::Insecure {
        b = b.tls_danger_accept_invalid_certs(true);
    }
    if tls != TlsMode::Off || trimmed(&conn.cloud_id).is_some() {
        if let Some(ca) = read_pem(&conn.ssl_ca)? {
            let certs = reqwest::Certificate::from_pem_bundle(&ca).map_err(|e| format!("The CA file isn't a PEM certificate: {e}"))?;
            b = b.tls_certs_merge(certs);
        }
        if let Some(pem) = read_pem(&conn.tls_cert)? {
            // one PEM file holds the client certificate and its key
            b = b.identity(reqwest::Identity::from_pem(&pem).map_err(|e| format!("The client certificate file needs the certificate and its key, in PEM: {e}"))?);
        }
    }
    b.build().map_err(|e| err_text(&e))
}

/// A PEM file the connection names (CA, client certificate), read whole; None when it names none
pub(crate) fn read_pem(f: &Option<String>) -> Result<Option<Vec<u8>>, String> {
    trimmed(f).map(|p| crate::paths::expand_tilde(&p)).map(|p| std::fs::read(&p).map_err(|e| format!("Could not read {}: {e}", p.display()))).transpose()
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

/// A connection's HTTP side: the client, the address, how it signs in, and its heartbeat. C is the engine, whose
/// words the console history uses for each request it sends.
pub struct Http<C> {
    client: Client,
    /// https://host:port/prefix, no slash at the end
    pub base: String,
    sign: Sign,
    pub heartbeat: Option<bool>,
    engine: PhantomData<fn() -> C>,
}

impl<C> Http<C> {
    pub fn new(conn: &Conn, base: String, sign: Sign) -> Result<Self, String> {
        Ok(Http { client: client(conn)?, base, sign, heartbeat: conn.heartbeat, engine: PhantomData })
    }

    /// One request to base/path, signed in
    pub fn request(&self, method: &str, path: &str) -> RequestBuilder {
        let m = Method::from_bytes(method.as_bytes()).unwrap_or(Method::GET);
        let rq = self.client.request(m, format!("{}/{}", self.base, path.trim_start_matches('/')));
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
    pub async fn send(&self, method: &str, path: &str, body: Option<&str>, content_type: &str, write: bool) -> Result<Resp, reqwest::Error> {
        let mut rq = self.request(method, path);
        if let Some(b) = body {
            rq = rq.header("Content-Type", content_type).body(b.to_string());
        }
        send::<C>(rq, request_text(method, path, body), write).await
    }

    /// A request ypacapy makes itself: its JSON as the engine reads it (C::result), or why not (the server's error
    /// in one line)
    pub async fn read(&self, method: &str, path: &str, body: Option<Value>) -> Result<Value, PageErr> {
        let body = body.map(|b| serde_json::to_string_pretty(&b).unwrap_or_default());
        let r = self.send(method, path, body.as_deref(), JSON, false).await.map_err(PageErr::sent)?;
        if !r.ok() {
            return Err(PageErr::server(C::says(&r).text));
        }
        r.value().cloned().map(C::result).ok_or_else(|| PageErr::server(format!("The answer to {method} {path} isn't JSON")))
    }
}

/// A connection's open client, opened on demand and kept for the session
pub(super) async fn open<C: RestClient>(state: &DbState, conn: &Conn) -> Result<Arc<C>, String> {
    if let Some(o) = C::cache(state).lock().await.get(&conn.id) {
        return Ok(o.clone());
    }
    let secret = password_for(conn).await?;
    // whatever asked for it, opening is part of connecting
    let open = Arc::new(console::again("Connect", C::connect(conn, secret)).await?);
    Ok(C::cache(state).lock().await.entry(conn.id.clone()).or_insert(open).clone())
}

/// A connection's open client, for a tab's read. One that fails to open is lost: opening is part of connecting.
pub(super) async fn open_of<C: RestClient>(state: &DbState, id: &str) -> Result<Arc<C>, PageErr> {
    let conn = conns::find(id).map_err(PageErr::server)?;
    if !C::ENGINES.contains(&conn.engine) {
        let names: Vec<&str> = C::ENGINES.iter().map(|e| e.label()).collect();
        return Err(PageErr::server(format!("This connection isn't {}", names.join(" or "))));
    }
    open::<C>(state, &conn).await.map_err(|message| PageErr::Lost { message })
}

/// One read a tab (or a tree row) makes, in the console history as "<name> · <what>": the name as a path segment
/// (`path`: the engine's segment for it), the connection's client, then `read` with both. A box the read needs is
/// checked before this, so one that's refused is refused before the client opens.
pub(super) async fn tab_read<C, T, F, Fut>(state: &DbState, id: &str, name: &str, path: fn(&str) -> Result<String, PageErr>, what: &str, read: F) -> Result<T, PageErr>
where
    C: RestClient,
    F: FnOnce(Arc<C>, String) -> Fut,
    Fut: Future<Output = Result<T, PageErr>>,
{
    console::scope(id, Who::App, format!("{name} · {what}"), async {
        let seg = path(name)?;
        let open = open_of::<C>(state, id).await?;
        read(open, seg).await
    })
    .await
}

/// New connection > Test: a client of its own (not kept), the engine's own read, timed together
pub(super) async fn test<C: RestClient>(conn: &Conn, secret: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let open = C::connect(conn, secret).await?;
    let (server, note) = open.tested().await?;
    Ok(TestResult { server, ms: t.elapsed().as_millis() as u64, note, mismatch: None })
}

/// Opening the connection: the kept client, and what stands in for a database and a schema
pub(super) async fn open_info<C: Console>(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let open = open::<C>(state, conn).await?;
    let s = open.stand_in();
    Ok(OpenInfo { server: open.server(), databases: vec![s.clone()], database: s.clone(), schemas: vec![s.clone()], default_schema: s })
}

/// A connection's client, closed: the next read opens it again
pub(super) async fn close<C: RestClient>(state: &DbState, id: &str) {
    C::cache(state).lock().await.remove(id);
}

/// The optional heartbeat: C::PING on each open client that has it on
pub(super) async fn heartbeat<C: RestClient>(state: &DbState, global: bool, beat: &mut super::Beat<'_>) {
    let opens: Vec<(String, Arc<C>)> = C::cache(state).lock().await.iter().filter(|(_, o)| o.http().heartbeat.unwrap_or(global)).map(|(id, o)| (id.clone(), o.clone())).collect();
    let (method, path) = C::PING;
    let line = format!("{method} /{path}");
    for (id, o) in opens {
        beat.start(&id);
        let up = console::scope(&id, Who::App, "Heartbeat", async {
            let rq = o.http().request(method, path);
            let call = async move { rq.send().await.and_then(|r| r.error_for_status()) };
            console::ping(&line, super::BEAT_WAIT, call, |r| r.status().as_u16().to_string(), err_text).await
        })
        .await;
        beat.done(&id, Some(up));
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
fn request_text(method: &str, path: &str, body: Option<&str>) -> String {
    match body {
        Some(b) => format!("{method} {path}\n{}", b.trim_end()),
        None => format!("{method} {path}"),
    }
}

/// Why something a tab reads (a page of hits or points, a count, an index's info) didn't come, as the tab shows it
#[derive(Serialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum PageErr {
    /// a box of the tab (Elasticsearch: query, sort, _source; Qdrant: filter, payload, order, point, vector)
    /// isn't what the server takes: read here, so nothing was sent. The title, and the whole message under it.
    Box { field: &'static str, title: String, message: String },
    /// the server took the request and refused a box's value (Qdrant: a vector of the wrong size)
    Rejected { field: &'static str, title: String, message: String },
    /// the server didn't answer, or the connection couldn't open
    Lost { message: String },
    /// the server wants an index on a field before it takes what a box asked (Qdrant: order_by on a field without a
    /// range index). The tab offers to make it: a write, behind the guard. The title and the hint, in the engine's
    /// words.
    NeedsIndex { field: String, title: String, hint: String, message: String },
    /// anything else the server said, or a read that can't be asked for
    Server { message: String },
}

impl PageErr {
    /// A box's text the server wouldn't take: "The filter isn't JSON", and what's wrong with it when there's more
    pub fn bad(field: &'static str, title: impl Into<String>, more: Option<String>) -> PageErr {
        let title = title.into();
        let message = match more {
            Some(m) => format!("{title}: {m}"),
            None => format!("{title}."),
        };
        PageErr::Box { field, title, message }
    }
    pub fn server(message: impl Into<String>) -> PageErr {
        PageErr::Server { message: message.into() }
    }
    /// A transport error: lost when the server is gone
    pub fn sent(e: reqwest::Error) -> PageErr {
        let message = err_text(&e);
        if lost(&e) { PageErr::Lost { message } } else { PageErr::Server { message } }
    }
    pub fn message(&self) -> &str {
        match self {
            PageErr::Box { message, .. } | PageErr::Rejected { message, .. } | PageErr::Lost { message } | PageErr::NeedsIndex { message, .. } | PageErr::Server { message } => message,
        }
    }
}

/// Where only words go (connecting, the tree), the error is its message
impl From<PageErr> for String {
    fn from(e: PageErr) -> String {
        e.message().to_string()
    }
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
        Value::Object(m) if !m.is_empty() => m.iter().flat_map(|(k, x)| flatten(&if prefix.is_empty() { k.clone() } else { format!("{prefix}.{k}") }, x)).collect(),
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

/// Rows of flattened objects as one table: columns in first-seen order
pub fn rows_of(items: &[Vec<(String, Value)>]) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>) {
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

// ---------- the console ----------

/// One reply, as the console shows it
pub struct Reply {
    pub set: ResultSet,
    /// after the status in Messages: "8 hits in 3 ms (took)"
    pub line: String,
    /// more lines for Messages: the set's note, what a write did
    pub notes: Vec<String>,
    /// it changed the tree: a create, a drop, settings
    pub ddl: bool,
}

/// A request the server refused, in this engine's words. The run adds the hint that requests before it ran, or
/// that it was a 404, when the engine has none of its own.
pub struct Refused {
    pub title: String,
    pub hint: Option<String>,
    /// the request with the server's suggestion in place, and the word it put in (the button: Use <word> and run)
    pub fix: Option<(String, String)>,
}

/// How a REST engine's client opens, is kept for the session and is read: what the tabs and the heartbeat need
pub trait RestClient: Send + Sync + Sized + 'static {
    /// the engines this client serves: a tab's read on any other connection is refused
    const ENGINES: &'static [Engine];
    /// the open clients, by connection id
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<String, Arc<Self>>>;
    /// opens a client: what the server says it is, signed in with the keychain's secret
    fn connect(conn: &Conn, secret: Option<String>) -> impl Future<Output = Result<Self, String>> + Send;
    fn http(&self) -> &Http<Self>;
    /// the heartbeat's request: a method and a path
    const PING: (&'static str, &'static str);
    /// Test's read once connected, timed with the connect: what the server is, and a note ("4 collections")
    fn tested(&self) -> impl Future<Output = Result<(String, Option<String>), String>> + Send;
    /// a read's JSON as callers take it: Elasticsearch's whole answer, Qdrant's result
    fn result(v: Value) -> Value {
        v
    }
}

/// What a REST engine brings to the shared console run: what its write guard asks about, and its words
pub trait Console: RestClient {
    /// what stands in for a database and a schema in the context bar: the server has none to pick
    fn stand_in(&self) -> String;
    /// the guard's kinds, in Requests to ask about's order
    const KINDS: &'static [&'static str];
    fn kind(r: &Req) -> Kind;
    /// the run's kinds, each with the requests behind it as the ask shows them
    fn ops(reqs: &[Req]) -> es_req::Ops;
    /// a request's body type: JSON, unless the engine says otherwise (Elasticsearch's _bulk is NDJSON)
    fn body_type(_r: &Req) -> &'static str {
        JSON
    }
    /// sends one of the run's requests, as written
    fn send_req(&self, r: &Req, write: bool) -> impl Future<Output = Result<Resp, reqwest::Error>> + Send {
        self.http().send(&r.method, &r.path, r.body.as_deref(), Self::body_type(r), write)
    }
    /// the server's error: "400 parsing_exception: unknown query [x]", and its reason
    fn says(r: &Resp) -> Said;
    /// a reply in a few words for the console history: "8 hits", "completed"
    fn short(r: &Resp) -> String;
    /// the examples a parse error gives: Elasticsearch's, unless the engine has its own
    const EXAMPLES: &'static es_req::Examples = &es_req::ES_EXAMPLES;
    /// "Elasticsearch 8.15.1", "Qdrant 1.16.2"
    fn server(&self) -> String;
    /// "Elasticsearch", "OpenSearch", "Qdrant"
    fn product(&self) -> &'static str;
    /// "from orders (Elasticsearch 8.15.1, cluster c)"
    fn from(&self, conn: &Conn) -> String;
    /// what the history row names as the database
    fn history_db(&self) -> String;
    /// the server refused the request: reason is says' reason
    fn refused(&self, src: &str, reason: &str) -> Refused;
    fn reply(r: &Req, resp: &Resp, ms: u64) -> Reply;
    /// how many documents the last request wrote, when the server says
    fn affected(_resp: &Resp) -> Option<u64> {
        None
    }
}

enum Step {
    Done(Vec<(Req, Resp, u64)>),
    /// the replies before it, the failed one's index, and the answer or the transport error
    Failed(Vec<(Req, Resp, u64)>, usize, Result<Resp, reqwest::Error>),
    Cancelled(bool),
}

/// A console run on a REST engine. The engine's client opens only once the guard let the run through.
pub async fn run<C: Console>(
    req: RunRequest,
    conn: &Conn,
    cx: Ctx<'_>,
) -> Result<RunOutcome, String> {
    let Ctx { db: state, settings, guard: guard_state, store } = cx;
    let t = Instant::now();
    let ms = |t: &Instant| t.elapsed().as_millis() as u64;
    let reqs = match es_req::parse_with(&req.sql, C::EXAMPLES) {
        Ok(r) => r,
        Err(e) => {
            let line = req.sql.lines().nth(e.line).unwrap_or("");
            let message = e.message;
            return Ok(RunOutcome::Error(RunError {
                title: "Capy couldn't make sense of the request".into(),
                says: Some(format!("{message} at line {}\n{line}", e.line + 1)),
                message,
                hint: Some(format!("Capy reads it before sending, so nothing was sent to {}.", conn.name)),
                ms: ms(&t),
                ..Default::default()
            }));
        }
    };
    let ops = C::ops(&reqs);
    let writes = guard::writes_in(&ops, C::KINDS);
    if let Some(ask) = guard::check_kinds(writes, false, Some(ops), conn, req.approval, guard_state).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let timeout_s = conn.timeout_s(settings);
    let (token, running) = state.track(&req.run_id);
    let started_at = conns::now_ms();
    let open = match open::<C>(state, conn).await {
        Ok(o) => o,
        Err(e) => {
            return Ok(RunOutcome::Error(RunError { title: format!("Couldn't connect to {}", conn.name), message: e, ms: ms(&t), recover: Some(Recover::Reconnect), ..Default::default() }));
        }
    };
    let work = async {
        let mut done = vec![];
        for (i, r) in reqs.iter().enumerate() {
            let t1 = Instant::now();
            let write = matches!(C::kind(r), Kind::Write(_));
            match open.send_req(r, write).await {
                Ok(resp) if resp.ok() => done.push((r.clone(), resp, t1.elapsed().as_millis() as u64)),
                got => return Step::Failed(done, i, got),
            }
        }
        Step::Done(done)
    };
    let step = race(work, &token, timeout_s).await.unwrap_or_else(Step::Cancelled);
    drop(running);
    let elapsed = ms(&t);
    if let Step::Cancelled(timeout) = step {
        console::stopped(timeout);
    }
    let outcome = match step {
        Step::Cancelled(timeout) => RunOutcome::Cancelled { ms: elapsed, timeout },
        Step::Failed(before, i, got) => {
            let ran = match before.len() {
                0 => None,
                1 => Some("The request before it ran.".to_string()),
                n => Some(format!("The {n} requests before it ran.")),
            };
            match got {
                Err(e) if lost(&e) => {
                    state.lose(conn).await;
                    RunOutcome::Error(RunError::connection_lost(conn, err_text(&e), ran.unwrap_or_else(|| "A read is safe to send again; Capy never resends a write on its own.".into()), elapsed))
                }
                Err(e) => RunOutcome::Error(RunError { title: "The request didn't get an answer".into(), message: err_text(&e), hint: ran, ms: elapsed, ..Default::default() }),
                Ok(resp) => {
                    let said = C::says(&resp);
                    let Refused { title, hint, fix } = open.refused(&req.sql, &said.reason);
                    let hint = ran.or(hint).or_else(|| (resp.status == 404).then(|| format!("{} answered 404 to {}.", open.product(), reqs[i].head())));
                    let recover = fix.map(|(command, word)| Recover::use_and_run(command, Some(&word)));
                    RunOutcome::Error(RunError { title, says: Some(said.text.clone()), message: said.text, hint, ms: elapsed, recover, ..Default::default() })
                }
            }
        }
        Step::Done(replies) => {
            let from = open.from(conn);
            let mut messages = vec![];
            let mut sets = vec![];
            let mut ddl = false;
            for (r, resp, t1) in &replies {
                let reply = C::reply(r, resp, *t1);
                messages.push(format!("{}: {}, {}, {from}", r.head(), resp.line(), reply.line));
                messages.extend(reply.notes);
                ddl |= reply.ddl;
                sets.push(reply.set);
            }
            let (last_r, last_resp, _) = replies.last().expect("at least one request");
            let wrote = matches!(C::kind(last_r), Kind::Write(_));
            let affected = if wrote { C::affected(last_resp) } else { None };
            RunOutcome::Done(RunDone { affected, last_is_query: !wrote, sets, messages: infos(messages), ms: elapsed, limit: None, ddl, server: open.server(), ..Default::default() })
        }
    };
    if req.history && conn.keeps_history(settings) {
        remember(store, conn, open.history_db(), req.sql.clone(), started_at, elapsed, &outcome, |sets, affected| affected.map(|a| a as i64).or(sets.last().map(|s| s.docs.as_ref().map_or(s.rows.len(), Vec::len) as i64))).await;
    }
    Ok(outcome)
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

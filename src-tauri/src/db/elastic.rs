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

use serde_json::{json, Map, Value};

use super::rest::{self, flatten, json_box, rows_of, Console, RestClient, Http, PageErr, Refused, Reply, Resp, Said, Sign, JSON, NDJSON};
use super::*;
use crate::conns::SearchAuth;
use crate::es_req::{self, Kind, Req};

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

/// The cluster's address (a Cloud ID's, or host and port), with the path prefix
pub fn base_url(conn: &Conn) -> Result<String, String> {
    let root = match trimmed(&conn.cloud_id) {
        Some(id) if conn.engine == Engine::Elasticsearch => cloud_url(&id)?,
        _ => rest::address(conn, conn.engine.default_port()),
    };
    Ok(rest::with_prefix(conn, root))
}



async fn connect(conn: &Conn, password: Option<String>) -> Result<EOpen, String> {
    let password = password.filter(|p| !p.is_empty());
    let sign = match (conn.auth, trimmed(&conn.user)) {
        (Some(SearchAuth::None), _) => Sign::None,
        (Some(SearchAuth::Key), _) => Sign::Header("Authorization", format!("ApiKey {}", password.clone().ok_or("Paste the API key. It's kept in the macOS login keychain.")?)),
        (_, Some(u)) => Sign::Basic(u, password),
        (_, None) => Sign::None,
    };
    let http = Http::new(conn, base_url(conn)?, sign)?;
    let mut open = EOpen { http, server: conn.engine.label().into(), product: "Elasticsearch", cluster: String::new() };
    let root = open.http.read("GET", "", None).await?;
    open.product = if root.pointer("/version/distribution").and_then(Value::as_str) == Some("opensearch") { "OpenSearch" } else { "Elasticsearch" };
    let version = root.pointer("/version/number").and_then(Value::as_str).unwrap_or("");
    open.server = format!("{} {version}", open.product).trim().to_string();
    open.cluster = root.get("cluster_name").and_then(Value::as_str).unwrap_or("").to_string();
    Ok(open)
}

// ---------- connections ----------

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
        let open = rest::open_of::<EOpen>(&state, &id).await?;
        // four reads that don't wait on each other; only the index list's failure fails the tree
        let (cat, streams, alias, health) = tokio::join!(
            open.http.read("GET", "_cat/indices?format=json&h=index,health,status,docs.count,store.size&expand_wildcards=all&s=index", None),
            open.http.read("GET", "_data_stream", None),
            open.http.read("GET", "_alias", None),
            open.http.read("GET", "_cluster/health", None),
        );
        let cat = cat?;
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
        let streams = match streams {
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
        if let Ok(Value::Object(m)) = alias {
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
        let health = health.ok();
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
    /// the hits as a table (hits_table), with the hits as the server sent them as its docs: _index, _id, _score,
    /// _source, sort
    set: ResultSet,
    /// the last hit's sort values: where the next page starts past max_result_window (search_after)
    after: Option<Value>,
    took: Option<u64>,
    ms: u64,
}

fn query_of(text: &Option<String>) -> Result<Value, PageErr> {
    Ok(json_box("query", text)?.unwrap_or_else(|| json!({ "match_all": {} })))
}

/// The path of an index, a stream or a pattern
fn index_path(index: &str) -> Result<String, PageErr> {
    rest::segment(index, "an index name")
}

/// An index tab's page as a _search body. Past max_result_window, the last page's sort values (search_after) stand
/// in for from; without them it's refused here, before anything is sent.
fn search_body(req: &SearchRequest) -> Result<Value, PageErr> {
    let mut body = Map::new();
    body.insert("query".into(), query_of(&req.query)?);
    if let Some(s) = json_box("sort", &req.sort)? {
        body.insert("sort".into(), s);
    }
    if let Some(s) = json_box("_source", &req.source)? {
        body.insert("_source".into(), s);
    }
    let size = req.size.clamp(1, MAX_WINDOW);
    match &req.after {
        Some(after @ Value::Array(_)) if body.contains_key("sort") => {
            body.insert("search_after".into(), after.clone());
        }
        _ => {
            if req.from + size > MAX_WINDOW {
                return Err(PageErr::server(format!("from {} and size {size} go past {MAX_WINDOW}, the most Elasticsearch pages through. Sort on a field to read further with search_after.", req.from)));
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
pub async fn es_search(req: SearchRequest, state: State<'_, DbState>) -> Result<SearchPage, PageErr> {
    let label = req.label.clone().unwrap_or_else(|| format!("{} · Documents", req.index));
    let id = req.id.clone();
    console::scope(&id, Who::App, label, async move {
        let index = index_path(&req.index)?;
        let body = search_body(&req)?;
        let open = rest::open_of::<EOpen>(&state, &req.id).await?;
        let t = Instant::now();
        let v = open.http.read("POST", &format!("{index}/_search"), Some(body)).await?;
        let hits = v.pointer("/hits/hits").and_then(Value::as_array).cloned().unwrap_or_default();
        let (columns, rows) = hits_table(&hits);
        Ok(SearchPage {
            after: hits.last().and_then(|h| h.get("sort")).filter(|s| s.is_array()).cloned(),
            set: ResultSet { columns, rows, docs: Some(hits), ..Default::default() },
            took: v.get("took").and_then(Value::as_u64),
            ms: t.elapsed().as_millis() as u64,
        })
    })
    .await
}

/// The documents a query matches: one _count, only when asked
#[tauri::command]
pub async fn es_count(id: String, index: String, query: Option<String>, state: State<'_, DbState>) -> Result<u64, PageErr> {
    let label = format!("{index} · Count");
    let scope = id.clone();
    console::scope(&scope, Who::App, label, async move {
        let index = index_path(&index)?;
        let open = rest::open_of::<EOpen>(&state, &id).await?;
        let v = open.http.read("POST", &format!("{index}/_count"), Some(json!({ "query": query_of(&query)? }))).await?;
        v.get("count").and_then(Value::as_u64).ok_or_else(|| PageErr::server("The answer had no count"))
    })
    .await
}

/// An index's mapping or settings, as the server sent them. A pattern or alias gives one entry per index.
#[tauri::command]
pub async fn es_index_info(id: String, index: String, what: String, state: State<'_, DbState>) -> Result<Value, PageErr> {
    let (path, label) = match what.as_str() {
        "mapping" => ("_mapping", "Mapping"),
        "settings" => ("_settings", "Settings"),
        _ => return Err(PageErr::server(format!("{what} isn't something an index tab reads"))),
    };
    let scope = id.clone();
    console::scope(&scope, Who::App, format!("{index} · {label}"), async move {
        let index = index_path(&index)?;
        let open = rest::open_of::<EOpen>(&state, &id).await?;
        open.http.read("GET", &format!("{index}/{path}"), None).await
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

/// Hits as a table: _id, then every _source field seen, dotted, in first-seen order. The console and an index tab
/// both read hits this way.
fn hits_table(hits: &[Value]) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>) {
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
    rows_of(&flat)
}

/// What a response shows: hits as documents, else an aggregation's buckets, else the body itself; the same as a
/// table; and the body as sent for Response. The note says which, when it isn't plain.
fn shown(req: &Req, r: &Resp) -> (ResultSet, Option<String>) {
    let raw = r.pretty();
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
            if let Some((name, b)) = buckets(v) {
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
        let note = v.get("aggregations").map(|_| "The response has aggregations too: Response shows them.".to_string());
        return (set(hits.clone(), hits_table(hits)), note);
    }
    match v {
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
/// the request with the server's first suggestion in place of the typo, and that suggestion
fn suggested(src: &str, reason: &str) -> Option<(String, String)> {
    let after = reason.split("did you mean ").nth(1)?;
    let mean = after.strip_prefix("any of ").unwrap_or(after).strip_prefix('[')?.split(']').next()?;
    let wrong = reason.split('[').nth(1)?.split(']').next()?;
    if wrong.is_empty() || wrong == mean || !src.contains(&format!("\"{wrong}\"")) {
        return None;
    }
    let mean = mean.split(',').next()?.trim();
    Some((src.replacen(&format!("\"{wrong}\""), &format!("\"{mean}\""), 1), mean.to_string()))
}

impl RestClient for EOpen {
    const ENGINES: &'static [Engine] = &[Engine::Elasticsearch, Engine::Opensearch];
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<String, Arc<Self>>> {
        &state.elastic
    }
    fn connect(conn: &Conn, secret: Option<String>) -> impl std::future::Future<Output = Result<Self, String>> + Send {
        connect(conn, secret)
    }
    fn http(&self) -> &Http<Self> {
        &self.http
    }
    const PING: (&'static str, &'static str) = ("HEAD", "");
    /// "Elasticsearch 8.15.1, cluster logs-prod (green, 3 nodes)": _cluster/health, when it can be read
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        let health = self.http.read("GET", "_cluster/health", None).await.ok();
        let mut server = format!("{}, cluster {}", self.server, self.cluster);
        if let Some(h) = health {
            let status = h.get("status").and_then(Value::as_str).unwrap_or("");
            let nodes = h.get("number_of_nodes").and_then(Value::as_u64).unwrap_or(0);
            server += &format!(" ({status}, {})", console::count(nodes as usize, "node"));
        }
        Ok((server, None))
    }
}

impl Console for EOpen {
    /// A cluster has no databases to pick: the cluster's name stands in for one
    fn stand_in(&self) -> String {
        self.cluster.clone()
    }
    const KINDS: &'static [&'static str] = &es_req::KINDS;
    fn kind(r: &Req) -> Kind {
        es_req::kind(r)
    }
    fn ops(reqs: &[Req]) -> es_req::Ops {
        es_req::kinds(reqs)
    }
    fn body_type(r: &Req) -> &'static str {
        if r.ndjson() { NDJSON } else { JSON }
    }
    /// The server's error, as Dev Tools would show it: 400 parsing_exception: unknown query [x]. The reason is what
    /// follows the type, or the server's own words when it sent no error object.
    fn says(r: &Resp) -> Said {
        let v = r.value();
        let e = v.as_ref().and_then(|v| v.get("error"));
        let (what, reason) = match e {
            Some(Value::String(s)) => (s.clone(), s.clone()),
            Some(e) => {
                let root = e.get("root_cause").and_then(|r| r.get(0)).unwrap_or(e);
                let ty = root.get("type").and_then(Value::as_str).or(e.get("type").and_then(Value::as_str)).unwrap_or("");
                let reason = root.get("reason").and_then(Value::as_str).or(e.get("reason").and_then(Value::as_str)).unwrap_or("");
                // a search's failure says little at the top: the shard's cause says what was wrong
                let cause = e.get("caused_by").and_then(|c| c.get("reason")).and_then(Value::as_str).filter(|c| *c != reason);
                let reason = match cause {
                    Some(c) if ty == "search_phase_execution_exception" => c,
                    _ => reason,
                };
                (format!("{ty}: {reason}"), reason.to_string())
            }
            None if r.body.trim().is_empty() => (String::new(), String::new()),
            None => {
                let line: String = r.body.lines().next().unwrap_or("").chars().take(300).collect();
                (line.clone(), line)
            }
        };
        Said::new(format!("{} {what}", r.status).trim().to_string(), reason)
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
                if let Some((_, b)) = buckets(v) {
                    return console::count(b.len(), "bucket");
                }
            }
            return console::count(h.len(), "hit");
        }
        for k in ["deleted", "updated", "created"] {
            if let (Some(n), true) = (v.get(k).and_then(Value::as_u64), v.get("total").is_some()) {
                return format!("{} {k}", console::thousands(n));
            }
        }
        if let Some(n) = v.get("count").and_then(Value::as_u64) {
            return console::thousands(n);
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
    fn server(&self) -> String {
        self.server.clone()
    }
    fn product(&self) -> &'static str {
        self.product
    }
    fn from(&self, conn: &Conn) -> String {
        format!("from {} ({}, cluster {})", conn.name, self.server, self.cluster)
    }
    fn history_db(&self) -> String {
        self.cluster.clone()
    }
    fn refused(&self, src: &str, reason: &str) -> Refused {
        let product = self.product;
        let fix = suggested(src, reason);
        Refused { title: titled(reason.lines().next().unwrap_or(""), product), hint: fix.as_ref().map(|_| format!("{product} read the request and ran nothing.")), fix }
    }
    fn reply(r: &Req, resp: &Resp, ms: u64) -> Reply {
        let (mut set, note) = shown(r, resp);
        set.note = note.clone();
        let took = resp.value().and_then(|v| v.get("took").and_then(Value::as_u64));
        let ddl = matches!(es_req::kind(r), Kind::Write(k) if matches!(k, "drop" | "create" | "settings" | "_reindex"));
        Reply { set, line: format!("{} in {}", Self::short(resp), took.map(|t| format!("{t} ms (took)")).unwrap_or(format!("{ms} ms"))), notes: note.into_iter().collect(), ddl }
    }
    fn affected(resp: &Resp) -> Option<u64> {
        let v = resp.value()?;
        ["deleted", "updated", "created"].iter().map(|k| v.get(*k).and_then(Value::as_u64).unwrap_or(0)).reduce(|a, b| a + b).filter(|n| *n > 0)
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
        Resp::new(status, body.into(), body.trim_start().starts_with(['{', '[']))
    }

    #[test]
    fn errors_read_like_dev_tools() {
        let r = resp(400, r#"{"error":{"root_cause":[{"type":"parsing_exception","reason":"unknown query [match_phrse] did you mean [match_phrase]?"}],"type":"parsing_exception","reason":"x"},"status":400}"#);
        assert_eq!(EOpen::says(&r).text, "400 parsing_exception: unknown query [match_phrse] did you mean [match_phrase]?");
        assert_eq!(EOpen::says(&r).reason, "unknown query [match_phrse] did you mean [match_phrase]?");
        let src = "GET customers/_search\n{ \"query\": { \"match_phrse\": { \"a\": \"b\" } } }";
        assert_eq!(suggested(src, "unknown query [match_phrse] did you mean [match_phrase]?").unwrap(), (src.replace("match_phrse", "match_phrase"), "match_phrase".into()));
        assert_eq!(titled("unknown query [match_phrse] did you mean any of [match_phrase, match_none]?", "OpenSearch"), "OpenSearch doesn't know the query match_phrse");
        assert_eq!(titled("index [nope] missing", "Elasticsearch"), "Index [nope] missing");
        assert_eq!(EOpen::says(&resp(404, "")).text, "404");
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
        assert_eq!(EOpen::short(&resp(200, r#"{"took":1,"hits":{"hits":[{},{}]}}"#)), "2 hits");
        assert_eq!(EOpen::short(&resp(200, r#"{"took":842,"total":3120,"deleted":3120}"#)), "3,120 deleted");
        assert_eq!(EOpen::short(&resp(200, r#"{"status":"green"}"#)), "green");
        assert_eq!(EOpen::short(&resp(404, "")), "404 Not Found");
    }

    async fn one(o: &EOpen, src: &str) -> (Req, Resp) {
        let r = es_req::parse(src).expect("parses").remove(0);
        let resp = o.send_req(&r, false).await.expect("answers");
        (r, resp)
    }

    /// Needs a local Elasticsearch or OpenSearch on localhost:9200 without sign-in, seeded with dev/seed/elastic.sh:
    /// `cargo test --lib -- --ignored elastic_live`. Reads only.
    #[tokio::test]
    #[ignore]
    async fn elastic_live() {
        let conn: Conn = serde_json::from_value(json!({ "id": "t", "name": "local", "engine": "elasticsearch", "host": "localhost", "port": 9200, "auth": "none" })).unwrap();
        let t = rest::test::<EOpen>(&conn, None).await.expect("test");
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
        let s = EOpen::says(&resp);
        assert!(suggested(src, &s.reason).unwrap().0.contains("\"match_phrase\""), "{}", s.text);

        // paging past 10,000: from and size refuse; search_after from the last hit's sort goes on
        let page = |from: u64, after: Option<Value>| SearchRequest { id: "t".into(), index: "capy_events".into(), query: None, sort: Some(r#"[{ "seq": "asc" }]"#.into()), source: None, size: 1000, from, after, label: None };
        assert!(search_body(&page(9500, None)).is_err());
        let v = o.http.read("POST", "capy_events/_search", Some(search_body(&page(9000, None)).unwrap())).await.unwrap();
        let hits = v.pointer("/hits/hits").and_then(Value::as_array).unwrap();
        assert_eq!(hits.len(), 1000);
        let after = hits.last().unwrap().get("sort").cloned();
        let v = o.http.read("POST", "capy_events/_search", Some(search_body(&page(10_000, after)).unwrap())).await.unwrap();
        let first = v.pointer("/hits/hits/0/_source/seq").and_then(Value::as_u64);
        assert_eq!(first, Some(10_001));
    }
}

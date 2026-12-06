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

use serde_json::{json, Map, Value};

use super::rest::{self, flatten, json_box, rows_of, Console, RestClient, Http, PageErr, Refused, Reply, Resp, Said, Sign, JSON};
use super::*;
use crate::conns::SearchAuth;
use crate::es_req::{self, Kind, Req};
use crate::qd_req;

pub struct QOpen {
    /// https://host:6333/prefix, signed in with an api-key header or nothing
    http: Http<QOpen>,
    /// "Qdrant 1.16.2"
    pub server: String,
    /// peers in the cluster; 1 with clustering off
    pub peers: u64,
}

async fn connect(conn: &Conn, key: Option<String>) -> Result<QOpen, String> {
    let sign = match (conn.auth, key.filter(|k| !k.is_empty())) {
        (Some(SearchAuth::None), _) | (_, None) => Sign::None,
        (_, Some(k)) => Sign::Header("api-key", k),
    };
    let http = Http::new(conn, rest::with_prefix(conn, rest::address(conn, 6333)), sign)?;
    let mut open = QOpen { http, server: "Qdrant".into(), peers: 1 };
    let root = open.http.read("GET", "", None).await?;
    let title = root.get("title").and_then(Value::as_str).unwrap_or("");
    if !title.to_lowercase().contains("qdrant") {
        let what = if root.pointer("/version/number").is_some() { "Elasticsearch or OpenSearch" } else { "something else" };
        return Err(format!("{} answered, but it's {what}, not Qdrant. Qdrant's REST API is on port 6333.", open.http.base));
    }
    let version = root.get("version").and_then(Value::as_str).unwrap_or("");
    open.server = format!("Qdrant {version}").trim().to_string();
    // the cluster's peers; this read also needs the API key, so a wrong one fails here and not on the tree
    let cluster = open.http.read("GET", "cluster", None).await?;
    open.peers = cluster.get("peers").and_then(Value::as_object).map_or(1, |p| p.len().max(1) as u64);
    Ok(open)
}

/// "Qdrant 1.16.2, 3 peers", or "Qdrant 1.16.2" on one node
fn server_line(o: &QOpen) -> String {
    if o.peers > 1 {
        format!("{}, {}", o.server, console::count(o.peers as usize, "peer"))
    } else {
        o.server.clone()
    }
}

// ---------- connections ----------

// ---------- the tree ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdVector {
    /// "" for a collection's one unnamed vector
    name: String,
    /// numbers in it; none for a sparse vector
    size: Option<u64>,
    /// Cosine, Dot, Euclid, Manhattan; a sparse vector's modifier (idf) or none
    distance: Option<String>,
    sparse: bool,
    /// a multivector: several vectors of this size per point
    multi: bool,
    /// what else its config says: on disk or in memory, quantization, a datatype; a sparse vector's modifier
    note: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdCollection {
    name: String,
    /// green, yellow (optimizing), grey (optimizations pending), red; none when its info couldn't be read
    status: Option<String>,
    /// points_count: Qdrant's own number, approximate
    points: Option<u64>,
    vectors: Vec<QdVector>,
    /// the info couldn't be read: why
    error: Option<String>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdAlias {
    name: String,
    collection: String,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdTree {
    collections: Vec<QdCollection>,
    aliases: Vec<QdAlias>,
    server: String,
    peers: u64,
}

/// A collection's vectors from its info: config.params.vectors (one unnamed, or named) and sparse_vectors. A dense
/// vector's note says where it's kept and how: its own quantization, else the collection's.
fn vectors_of(info: &Value) -> Vec<QdVector> {
    let params = info.pointer("/config/params");
    let first_key = |v: Option<&Value>| v.and_then(Value::as_object).and_then(|m| m.keys().next().cloned());
    let quant = first_key(info.pointer("/config/quantization_config"));
    let dense = |name: String, v: &Value| {
        let mut notes = vec![if v.get("on_disk").and_then(Value::as_bool) == Some(true) { "on disk".to_string() } else { "in memory".to_string() }];
        if let Some(q) = first_key(v.get("quantization_config")).or(quant.clone()) {
            notes.push(format!("{q} quantization"));
        }
        let multi = v.get("multivector_config").is_some_and(|m| !m.is_null());
        if multi {
            notes.push("multivector".into());
        }
        if let Some(d) = v.get("datatype").and_then(Value::as_str).filter(|d| *d != "float32") {
            notes.push(d.to_string());
        }
        QdVector { name, size: v.get("size").and_then(Value::as_u64), distance: v.get("distance").and_then(Value::as_str).map(String::from), sparse: false, multi, note: notes.join(", ") }
    };
    let mut out = vec![];
    match params.and_then(|p| p.get("vectors")) {
        Some(v) if v.get("size").is_some() => out.push(dense(String::new(), v)),
        Some(Value::Object(m)) => out.extend(m.iter().map(|(k, v)| dense(k.clone(), v))),
        _ => {}
    }
    if let Some(Value::Object(m)) = params.and_then(|p| p.get("sparse_vectors")) {
        for (k, v) in m {
            let note = v.get("modifier").and_then(Value::as_str).map(|m| format!("{} modifier", m.to_uppercase())).unwrap_or_default();
            out.push(QdVector { name: k.clone(), size: None, distance: Some("Dot".into()), sparse: true, multi: false, note });
        }
    }
    out
}

/// The tree: the collections' names (each row reads its own info with qd_collection as it comes into view), the
/// aliases, and the server
#[tauri::command]
pub async fn qd_tree(id: String, state: State<'_, DbState>) -> Result<QdTree, String> {
    console::scope(&id, Who::App, "Collection tree", async {
        let (_, open) = rest::open_of::<QOpen>(&state, &id).await?;
        // two reads, neither waits on the other
        let (list, aliases) = tokio::join!(open.http.read("GET", "collections", None), open.http.read("GET", "aliases", None));
        let list = list?;
        let mut names: Vec<String> = list.get("collections").and_then(Value::as_array).map(|a| a.iter().filter_map(|c| c.get("name").and_then(Value::as_str).map(String::from)).collect()).unwrap_or_default();
        names.sort();
        let collections = names.into_iter().map(|name| QdCollection { name, status: None, points: None, vectors: vec![], error: None }).collect();
        let mut aliases: Vec<QdAlias> = match aliases {
            Ok(v) => v
                .get("aliases")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(|x| Some(QdAlias { name: x.get("alias_name")?.as_str()?.to_string(), collection: x.get("collection_name")?.as_str()?.to_string() })).collect())
                .unwrap_or_default(),
            Err(_) => vec![],
        };
        aliases.sort_by(|a, b| a.name.cmp(&b.name));
        Ok(QdTree { collections, aliases, server: open.server.clone(), peers: open.peers })
    })
    .await
}

/// One row of the tree as it comes into view: GET collections/<name>, for its status, points_count and vectors.
/// qd_info reads the same endpoint for a tab's Info; the frontend puts that answer into the tree row too, so a
/// collection with its tab open is never read twice.
#[tauri::command]
pub async fn qd_collection(id: String, collection: String, state: State<'_, DbState>) -> Result<QdCollection, PageErr> {
    let name = collection.clone();
    tab_read(&state, &id, &collection, "Row", |open, coll| async move {
        let info = open.http.read("GET", &format!("collections/{coll}"), None).await?;
        Ok(QdCollection {
            status: info.get("status").and_then(Value::as_str).map(String::from),
            points: info.get("points_count").and_then(Value::as_u64),
            vectors: vectors_of(&info),
            error: None,
            name,
        })
    })
    .await
}

// ---------- a collection tab ----------

/// One read a collection tab (or a tree row) makes, in the console history as "<collection> · <what>": the name as
/// a path segment, the connection's client, then `read` with both. A box the read needs is checked before this, so
/// one that's refused is refused before the client opens.
async fn tab_read<T, F, Fut>(state: &DbState, id: &str, collection: &str, what: &str, read: F) -> Result<T, PageErr>
where
    F: FnOnce(Arc<QOpen>, String) -> Fut,
    Fut: std::future::Future<Output = Result<T, PageErr>>,
{
    console::scope(id, Who::App, format!("{collection} · {what}"), async {
        let coll = coll_path(collection)?;
        let (_, open) = rest::open_of::<QOpen>(state, id).await?;
        read(open, coll).await
    })
    .await
}

/// "Wrong input: Vector dimension error: expected dim: 768, got 4": the size wanted, and the size sent
fn dim_of(reason: &str) -> Option<(u64, u64)> {
    let rest = reason.split("expected dim: ").nth(1)?;
    let num = |s: &str| s.split(|c: char| !c.is_ascii_digit()).next().and_then(|n| n.parse().ok());
    Some((num(rest)?, num(rest.split("got ").nth(1)?)?))
}

/// "No range index for `order_by` key: `weight_kg`": the field
fn no_range_index(reason: &str) -> Option<String> {
    Some(reason.split("No range index for `order_by` key: `").nth(1)?.split('`').next()?.to_string())
}

/// A collection or alias name as one path segment
fn coll_path(name: &str) -> Result<String, PageErr> {
    rest::segment(name, "a collection name")
}

/// A point id as Qdrant takes it: a whole number, or a UUID (as a string)
fn point_id(text: &str) -> Result<Value, PageErr> {
    let t = text.trim().trim_matches('"');
    if let Ok(n) = t.parse::<u64>() {
        return Ok(json!(n));
    }
    let hex = t.chars().filter(|c| *c != '-').collect::<String>();
    if hex.len() == 32 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Ok(json!(t));
    }
    Err(if t.is_empty() { PageErr::bad("point", "Type a point's id", Some("a whole number or a UUID.".into())) } else { PageErr::bad("point", format!("{t} isn't a point id. Qdrant's ids are whole numbers or UUIDs"), None) })
}

/// The pasted vector: a JSON array of numbers (the brackets can be left out), or a sparse one as
/// { "indices": [...], "values": [...] }
fn vector_of(text: &str) -> Result<Value, PageErr> {
    let t = text.trim();
    if t.is_empty() {
        return Err(PageErr::bad("vector", "Paste a vector", Some("its numbers, as JSON.".into())));
    }
    let t = if t.starts_with('[') || t.starts_with('{') { t.to_string() } else { format!("[{t}]") };
    let v: Value = serde_json::from_str(&t).map_err(|e| PageErr::bad("vector", "The vector isn't JSON", Some(e.to_string())))?;
    match &v {
        Value::Array(a) if !a.is_empty() && a.iter().all(Value::is_number) => Ok(v),
        Value::Array(a) if !a.is_empty() && a.iter().all(|x| x.as_array().is_some_and(|i| i.iter().all(Value::is_number))) => Ok(v),
        Value::Object(o) if o.get("indices").is_some_and(Value::is_array) && o.get("values").is_some_and(Value::is_array) => Ok(v),
        _ => Err(PageErr::bad("vector", "The vector isn't a list of numbers", None)),
    }
}

/// browse: a scroll in id order; similar: near a point's own vector; vector: near a pasted one
#[derive(Deserialize, Clone, Copy, PartialEq, Debug)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Browse,
    Similar,
    Vector,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PointsRequest {
    id: String,
    /// a collection or an alias
    collection: String,
    mode: Mode,
    /// Qdrant's filter object, as JSON; empty is none
    filter: Option<String>,
    /// with_payload as JSON (true, a list of fields, include/exclude); empty is true
    payload: Option<String>,
    /// Browse: order_by as JSON, or a bare field name
    order: Option<String>,
    /// Similar to: the point's id
    point: Option<String>,
    /// Vector: the pasted vector
    vector: Option<String>,
    /// the named vector to search by; none for a collection's unnamed one
    using: Option<String>,
    threshold: Option<f64>,
    /// every point's vectors on the page too
    #[serde(default)]
    vectors: bool,
    limit: u64,
    /// Similar to and Vector: points to skip, best first
    #[serde(default)]
    offset: u64,
    /// Browse: next_page_offset from the page before; none for the first
    cursor: Option<Value>,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PointsPage {
    /// the points as a table (id, score, the payload flattened, a vector as its size); docs are the points as
    /// Qdrant sent them
    set: ResultSet,
    /// Browse: where the next page starts; none at the end (or with an order, which Qdrant doesn't page)
    next: Option<Value>,
    /// the request as sent, for Open as a request
    path: String,
    body: Value,
    /// Qdrant's own time, in seconds
    time: Option<f64>,
    ms: u64,
}

/// A collection tab's page as the request it sends: the path and the body. Every box is read here, before
/// anything is sent.
fn points_request(req: &PointsRequest) -> Result<(String, Value), PageErr> {
    let coll = coll_path(&req.collection)?;
    let mut body = Map::new();
    if let Some(f) = json_box("filter", &req.filter)? {
        body.insert("filter".into(), f);
    }
    body.insert("with_payload".into(), json_box("payload", &req.payload)?.unwrap_or(json!(true)));
    body.insert("with_vector".into(), json!(req.vectors));
    body.insert("limit".into(), json!(req.limit.clamp(1, 10_000)));
    let query = match req.mode {
        Mode::Browse => {
            if let Some(o) = req.order.as_deref().map(str::trim).filter(|o| !o.is_empty()) {
                let v = if o.starts_with('{') { json_box("order", &req.order)?.unwrap_or_default() } else { json!(o.trim_matches('"')) };
                body.insert("order_by".into(), v);
            } else if let Some(c) = req.cursor.as_ref().filter(|c| !c.is_null()) {
                body.insert("offset".into(), c.clone());
            }
            return Ok((format!("collections/{coll}/points/scroll"), Value::Object(body)));
        }
        Mode::Similar => point_id(req.point.as_deref().unwrap_or(""))?,
        Mode::Vector => vector_of(req.vector.as_deref().unwrap_or(""))?,
    };
    body.insert("query".into(), query);
    if let Some(u) = trimmed(&req.using) {
        body.insert("using".into(), json!(u));
    }
    if let Some(t) = req.threshold {
        body.insert("score_threshold".into(), json!(t));
    }
    if req.offset > 0 {
        body.insert("offset".into(), json!(req.offset));
    }
    Ok((format!("collections/{coll}/points/query"), Value::Object(body)))
}

/// "The vector has 4 numbers. text takes 768": a pasted vector of the wrong size, by the vector searched
fn size_title(want: u64, got: u64, using: Option<&str>) -> String {
    let n = if got == 1 { "number" } else { "numbers" };
    format!("The vector has {} {n}. {} takes {}", console::thousands(got), using.unwrap_or("This collection's vector"), console::thousands(want))
}

/// Qdrant's refusal of a page, as the tab shows it: a vector of the wrong size and an order without an index
/// say what Qdrant wanted. coll: the collection, for the index's hint; using: the vector searched by, for the size's
/// title.
fn refused_page(r: &Resp, coll: &str, using: Option<&str>) -> PageErr {
    let message = QOpen::says(r).text;
    if let Some((want, got)) = dim_of(&message) {
        return PageErr::Rejected { field: "vector", title: size_title(want, got, using), message };
    }
    if let Some(field) = no_range_index(&message) {
        let hint = format!("{field} has no range index on {coll}. Making one is a write, so Capy asks first.");
        return PageErr::NeedsIndex { field, title: "Qdrant orders only by a field with a range index".into(), hint, message };
    }
    PageErr::Server { message }
}

/// A collection tab's page as the request it would send: the path and the body
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PointsPreview {
    path: String,
    body: Value,
}

/// The request a collection tab's boxes make, for Open as a request: read as qd_points reads them, nothing sent
#[tauri::command]
pub fn qd_points_request(req: PointsRequest) -> Result<PointsPreview, PageErr> {
    let (path, body) = points_request(&req)?;
    Ok(PointsPreview { path, body })
}

/// One page of points: a scroll, or a query near a point or a vector. Vectors stay on the server unless asked.
#[tauri::command]
pub async fn qd_points(req: PointsRequest, state: State<'_, DbState>) -> Result<PointsPage, PageErr> {
    // every box is read before the client opens
    let (path, body) = points_request(&req)?;
    tab_read(&state, &req.id, &req.collection, "Points", |open, coll| async move {
        let t = Instant::now();
        let text = serde_json::to_string_pretty(&body).unwrap_or_default();
        let r = open.http.send("POST", &path, Some(&text), JSON, false).await.map_err(PageErr::sent)?;
        if !r.ok() {
            return Err(refused_page(&r, &coll, trimmed(&req.using).as_deref()));
        }
        let v = r.value().ok_or_else(|| PageErr::server("The answer isn't JSON"))?;
        let points = v.pointer("/result/points").and_then(Value::as_array).cloned().unwrap_or_default();
        let (columns, rows) = rows_of(&point_rows(&points));
        Ok(PointsPage {
            set: ResultSet { columns, rows, truncated: false, docs: Some(points), raw: None, note: None },
            next: v.pointer("/result/next_page_offset").cloned().filter(|n| !n.is_null()),
            time: v.get("time").and_then(Value::as_f64),
            ms: t.elapsed().as_millis() as u64,
            path,
            body,
        })
    })
    .await
}

/// The points a filter matches: one points/count with exact off (Qdrant's estimate), only when asked
#[tauri::command]
pub async fn qd_count(id: String, collection: String, filter: Option<String>, state: State<'_, DbState>) -> Result<u64, PageErr> {
    let mut body = json!({ "exact": false });
    if let Some(f) = json_box("filter", &filter)? {
        body["filter"] = f;
    }
    tab_read(&state, &id, &collection, "Count", |open, coll| async move {
        let v = open.http.read("POST", &format!("collections/{coll}/points/count"), Some(body)).await?;
        v.get("count").and_then(Value::as_u64).ok_or_else(|| PageErr::server("The answer had no count"))
    })
    .await
}

/// One point with its vectors, for a card's Read vectors: GET points/<id>
#[tauri::command]
pub async fn qd_point(id: String, collection: String, point: String, state: State<'_, DbState>) -> Result<Value, PageErr> {
    let pid = match point_id(&point)? {
        Value::String(s) => s,
        v => v.to_string(),
    };
    tab_read(&state, &id, &collection, "Vectors", |open, coll| async move {
        open.http.read("GET", &format!("collections/{coll}/points/{pid}"), None).await
    })
    .await
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdIndexed {
    field: String,
    /// keyword, integer, float, datetime, text…
    kind: String,
    /// points with the field indexed
    points: Option<u64>,
}

/// A collection's info, for Info and Payload index: GET collections/<name> as the tab shows it
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QdInfo {
    /// green, yellow, grey, red
    status: Option<String>,
    /// the optimizer's error; none while it's ok
    optimizer: Option<String>,
    /// points_count: Qdrant's own number, approximate
    points: Option<u64>,
    indexed_vectors: Option<u64>,
    segments: Option<u64>,
    shards: Option<u64>,
    replication: Option<u64>,
    payload_on_disk: bool,
    vectors: Vec<QdVector>,
    payload_index: Vec<QdIndexed>,
    hnsw_m: Option<u64>,
    hnsw_ef_construct: Option<u64>,
    full_scan_threshold: Option<u64>,
    indexing_threshold: Option<u64>,
    /// the aliases that point to it
    aliases: Vec<String>,
}

fn info_of(info: &Value, aliases: Vec<String>) -> QdInfo {
    let n = |p: &str| info.pointer(p).and_then(Value::as_u64);
    let optimizer = match info.get("optimizer_status") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s == "ok" => None,
        Some(o) => Some(o.get("error").and_then(Value::as_str).map(String::from).unwrap_or_else(|| o.to_string())),
    };
    let payload_index = info
        .get("payload_schema")
        .and_then(Value::as_object)
        .map(|m| m.iter().map(|(f, v)| QdIndexed { field: f.clone(), kind: v.get("data_type").and_then(Value::as_str).unwrap_or("").to_string(), points: v.get("points").and_then(Value::as_u64) }).collect())
        .unwrap_or_default();
    QdInfo {
        status: info.get("status").and_then(Value::as_str).map(String::from),
        optimizer,
        points: n("/points_count"),
        indexed_vectors: n("/indexed_vectors_count"),
        segments: n("/segments_count"),
        shards: n("/config/params/shard_number"),
        replication: n("/config/params/replication_factor"),
        payload_on_disk: info.pointer("/config/params/on_disk_payload").and_then(Value::as_bool) == Some(true),
        vectors: vectors_of(info),
        payload_index,
        hnsw_m: n("/config/hnsw_config/m"),
        hnsw_ef_construct: n("/config/hnsw_config/ef_construct"),
        full_scan_threshold: n("/config/hnsw_config/full_scan_threshold"),
        indexing_threshold: n("/config/optimizer_config/indexing_threshold"),
        aliases,
    }
}

/// A collection's info and its aliases, for Info and Payload index: GET collections/<name> (as qd_collection reads
/// it for a tree row), then GET collections/<name>/aliases. The frontend puts its status, points_count and vectors
/// into the collection's tree row too, so an open tab never reads it twice.
#[tauri::command]
pub async fn qd_info(id: String, collection: String, state: State<'_, DbState>) -> Result<QdInfo, PageErr> {
    tab_read(&state, &id, &collection, "Info", |open, coll| async move {
        // two reads, neither waits on the other
        let (info_path, aliases_path) = (format!("collections/{coll}"), format!("collections/{coll}/aliases"));
        let (info, aliases) = tokio::join!(open.http.read("GET", &info_path, None), open.http.read("GET", &aliases_path, None));
        let info = info?;
        let aliases = match aliases {
            Ok(v) => v.get("aliases").and_then(Value::as_array).map(|a| a.iter().filter_map(|x| x.get("alias_name").and_then(Value::as_str).map(String::from)).collect()).unwrap_or_default(),
            Err(_) => vec![],
        };
        Ok(info_of(&info, aliases))
    })
    .await
}

// ---------- the console ----------

/// A vector as a table cell: [768 × f32], sparse (41 values), 3 × [128 × f32]
fn vector_cell(v: &Value) -> String {
    match v {
        Value::Array(a) if a.first().is_some_and(Value::is_array) => format!("{} × [{} × f32]", a.len(), a[0].as_array().map_or(0, Vec::len)),
        Value::Array(a) => format!("[{} × f32]", a.len()),
        Value::Object(o) if o.contains_key("indices") => format!("sparse ({} values)", o.get("values").and_then(Value::as_array).map_or(0, Vec::len)),
        v => v.to_string(),
    }
}

/// Points as table rows: id, score on a search, the payload flattened, then a column per vector
fn point_rows(points: &[Value]) -> Vec<Vec<(String, Value)>> {
    points
        .iter()
        .map(|p| {
            let mut out = vec![("id".to_string(), p.get("id").cloned().unwrap_or(Value::Null))];
            if let Some(s) = p.get("score") {
                out.push(("score".into(), s.clone()));
            }
            if let Some(pl) = p.get("payload").filter(|x| x.is_object()) {
                flatten("", pl, &mut out);
            }
            match p.get("vector") {
                Some(Value::Object(m)) if !m.contains_key("indices") => out.extend(m.iter().map(|(k, v)| (format!("vector.{k}"), json!(vector_cell(v))))),
                Some(v) if !v.is_null() => out.push(("vector".into(), json!(vector_cell(v)))),
                _ => {}
            }
            out
        })
        .collect()
}

/// A run's points, when the result is points: result.points (query, scroll), or result itself (search, retrieve,
/// recommend)
fn points_of(v: &Value) -> Option<&Vec<Value>> {
    let res = v.get("result")?;
    match res.get("points") {
        Some(Value::Array(p)) => Some(p),
        _ => res.as_array().filter(|a| !a.is_empty() && a.iter().all(|x| x.get("id").is_some())),
    }
}

/// What a response shows: points as cards and a table, else the result as a table; and the body as sent for
/// Response. The note says what isn't plain.
fn shown(r: &Resp) -> ResultSet {
    let raw = match r.value() {
        Some(v) => serde_json::to_string_pretty(&v).unwrap_or_else(|_| r.body.clone()),
        None => r.body.clone(),
    };
    let Some(v) = r.value() else {
        return ResultSet { raw: Some(raw), ..Default::default() };
    };
    if let Some(points) = points_of(&v) {
        let (columns, rows) = rows_of(&point_rows(points));
        let note = match v.pointer("/result/next_page_offset") {
            Some(Value::Null) => Some("next_page_offset is null: that's the last page.".to_string()),
            Some(n) => Some(format!("More points follow: send the same scroll with \"offset\": {n}.")),
            None => None,
        };
        return ResultSet { columns, rows, truncated: false, docs: Some(points.clone()), raw: Some(raw), note };
    }
    let res = v.get("result").cloned().unwrap_or(v.clone());
    let items: Vec<Value> = match &res {
        Value::Object(o) if o.len() == 1 && o.values().next().is_some_and(|x| x.as_array().is_some_and(|a| a.iter().all(Value::is_object))) => o.values().next().and_then(Value::as_array).cloned().unwrap_or_default(),
        Value::Array(a) if a.iter().all(Value::is_object) => a.clone(),
        v => vec![v.clone()],
    };
    let flat: Vec<Vec<(String, Value)>> = items.iter().map(|x| { let mut out = vec![]; flatten(if x.is_object() { "" } else { "result" }, x, &mut out); out }).collect();
    let (columns, rows) = rows_of(&flat);
    ResultSet { columns, rows, truncated: false, docs: None, raw: Some(raw), note: None }
}

/// An error's title. A vector of the wrong size says both sizes; anything else is Qdrant's reason, capitalised.
fn titled(reason: &str) -> (String, Option<String>) {
    let r = reason.strip_prefix("Wrong input: ").unwrap_or(reason);
    if let Some((want, got)) = dim_of(r) {
        return (
            size_title(want, got, None),
            Some("ypacapy can't turn words into a vector. Paste a whole one, or search by a point's id: Qdrant then uses that point's own vector.".into()),
        );
    }
    (capitalise(r.lines().next().unwrap_or("")), None)
}

/// What a write did, for Messages: Qdrant says completed or acknowledged, not how many points
fn wrote_line(v: &Value) -> Option<String> {
    let s = v.pointer("/result/status").and_then(Value::as_str)?;
    let op = v.pointer("/result/operation_id").and_then(Value::as_u64).map(|n| format!(" (operation {n})")).unwrap_or_default();
    Some(format!("Qdrant says {s}{op}. It doesn't say how many points changed."))
}

impl RestClient for QOpen {
    const ENGINES: &'static [Engine] = &[Engine::Qdrant];
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<String, Arc<Self>>> {
        &state.qdrant
    }
    fn connect(conn: &Conn, secret: Option<String>) -> impl std::future::Future<Output = Result<Self, String>> + Send {
        connect(conn, secret)
    }
    fn http(&self) -> &Http<Self> {
        &self.http
    }
    const PING: (&'static str, &'static str) = ("GET", "healthz");
    /// "Qdrant 1.16.2, 3 peers", and "4 collections" as the note
    async fn tested(&self) -> Result<(String, Option<String>), String> {
        let colls = self.http.read("GET", "collections", None).await?;
        let n = colls.get("collections").and_then(Value::as_array).map_or(0, Vec::len);
        Ok((server_line(self), Some(console::count(n, "collection"))))
    }
    /// Qdrant wraps every answer: { result, status, time }
    fn result(v: Value) -> Value {
        v.get("result").cloned().unwrap_or(v)
    }
}

impl Console for QOpen {
    /// A Qdrant server has no databases to pick: its version (and its peers) stands in for one
    fn stand_in(&self) -> String {
        server_line(self)
    }
    const KINDS: &'static [&'static str] = &qd_req::KINDS;
    fn kind(r: &Req) -> Kind {
        qd_req::kind(r)
    }
    fn ops(reqs: &[Req]) -> es_req::Ops {
        qd_req::kinds(reqs)
    }
    /// Qdrant's error: 400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4. The reason is
    /// Qdrant's own words, after the status.
    fn says(r: &Resp) -> Said {
        let v = r.value();
        let what = v
            .as_ref()
            .and_then(|v| v.pointer("/status/error").and_then(Value::as_str).map(String::from).or_else(|| v.get("error").and_then(Value::as_str).map(String::from)))
            .unwrap_or_else(|| r.body.lines().next().unwrap_or("").chars().take(300).collect());
        let text = if what.is_empty() { r.line() } else { format!("{}: {what}", r.line()) };
        Said::new(text, what)
    }
    /// A reply in a few words for the console history: 10 points, 24,812, completed, 4 collections
    fn short(r: &Resp) -> String {
        if !r.ok() {
            return r.line();
        }
        let Some(v) = r.value() else {
            return if r.body.is_empty() { r.line() } else { console::count(r.body.len(), "byte") };
        };
        let res = v.get("result").unwrap_or(&v);
        if let Some(p) = res.get("points").and_then(Value::as_array) {
            return console::count(p.len(), "point");
        }
        if let Some(c) = res.get("collections").and_then(Value::as_array) {
            return console::count(c.len(), "collection");
        }
        if let Some(n) = res.get("count").and_then(Value::as_u64) {
            return console::thousands(n);
        }
        if let Some(s) = res.get("status").and_then(Value::as_str) {
            return s.to_string();
        }
        match res {
            Value::Array(a) if a.iter().all(|x| x.get("id").is_some()) => console::count(a.len(), "point"),
            Value::Array(a) => console::count(a.len(), "item"),
            Value::Bool(true) => "done".into(),
            _ => r.line(),
        }
    }
    fn parse_message(m: String) -> String {
        m.replace(es_req::EXAMPLE_REQUEST, "GET collections").replace(es_req::EXAMPLE_FIRST, "GET collections")
    }
    fn server(&self) -> String {
        self.server.clone()
    }
    fn product(&self) -> &'static str {
        "Qdrant"
    }
    fn from(&self, conn: &Conn) -> String {
        format!("from {} ({})", conn.name, server_line(self))
    }
    fn history_db(&self) -> String {
        self.server.clone()
    }
    fn refused(&self, _src: &str, reason: &str) -> Refused {
        let (title, hint) = titled(reason);
        Refused { title, hint, fix: None }
    }
    fn reply(r: &Req, resp: &Resp, ms: u64) -> Reply {
        let mut set = shown(resp);
        let mut notes: Vec<String> = set.note.iter().cloned().collect();
        let v = resp.value();
        let took = v.as_ref().and_then(|v| v.get("time").and_then(Value::as_f64)).map(|s| format!(" ({} ms Qdrant's own time)", (s * 1000.0).round())).unwrap_or_default();
        let mut ddl = false;
        if let (Kind::Write(k), Some(v)) = (qd_req::kind(r), &v) {
            notes.extend(wrote_line(v));
            ddl = matches!(k, "drop" | "create" | "settings");
        }
        if set.columns.is_empty() && set.docs.is_none() {
            set.note = None;
        }
        Reply { set, line: format!("{} in {ms} ms{took}", Self::short(resp)), notes, ddl }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn resp(status: u16, body: &str) -> Resp {
        Resp { status, json: body.trim_start().starts_with(['{', '[']), body: body.into() }
    }

    #[test]
    fn parse_errors_give_qdrant_examples() {
        for text in ["", "{}"] {
            let m = QOpen::parse_message(es_req::parse(text).unwrap_err().message);
            assert!(m.contains("GET collections") && !m.contains("orders") && !m.contains("_cat"), "{m}");
        }
    }

    #[test]
    fn errors_and_titles() {
        let r = resp(400, r#"{"status":{"error":"Wrong input: Vector dimension error: expected dim: 768, got 4"},"time":0.0}"#);
        assert_eq!(QOpen::says(&r).text, "400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4");
        assert_eq!(QOpen::says(&r).reason, "Wrong input: Vector dimension error: expected dim: 768, got 4");
        let (t, h) = titled("Wrong input: Vector dimension error: expected dim: 768, got 4");
        assert_eq!(t, "The vector has 4 numbers. This collection's vector takes 768");
        assert!(h.is_some());
        assert_eq!(titled("Not found: Collection `x` doesn't exist!").0, "Not found: Collection `x` doesn't exist!");
        assert_eq!(QOpen::says(&resp(401, "Invalid api-key")).text, "401 Unauthorized: Invalid api-key");
        assert_eq!(size_title(1536, 1, Some("text")), "The vector has 1 number. text takes 1,536");
    }

    #[test]
    fn points_become_a_table() {
        let r = resp(200, r#"{"result":{"points":[{"id":"a1","score":0.97,"payload":{"name":"tee","price":24,"dims":{"w":1}},"vector":{"text":[0.1,0.2,0.3]}},{"id":"a2","payload":{"name":"mug"}}],"next_page_offset":null},"status":"ok","time":0.004}"#);
        let s = shown(&r);
        let names: Vec<&str> = s.columns.iter().map(|c| c.name.as_str()).collect();
        assert_eq!(names, ["id", "score", "name", "price", "dims.w", "vector.text"]);
        assert_eq!(s.rows[0][5].as_deref(), Some("[3 × f32]"));
        assert_eq!(s.docs.as_ref().map(Vec::len), Some(2));
        assert!(s.note.unwrap().contains("last page"));
        assert_eq!(QOpen::short(&r), "2 points");
        let s = shown(&resp(200, r#"{"result":{"collections":[{"name":"a"},{"name":"b"}]},"status":"ok"}"#));
        assert_eq!(s.rows.len(), 2);
        assert_eq!(QOpen::short(&resp(200, r#"{"result":{"operation_id":4,"status":"completed"},"status":"ok"}"#)), "completed");
    }

    #[test]
    fn pages_are_read_before_sending() {
        let req = |mode: Mode, point: Option<&str>, vector: Option<&str>, filter: Option<&str>| PointsRequest {
            id: "t".into(),
            collection: "products".into(),
            mode,
            filter: filter.map(String::from),
            payload: None,
            order: None,
            point: point.map(String::from),
            vector: vector.map(String::from),
            using: Some("text".into()),
            threshold: None,
            vectors: false,
            limit: 20,
            offset: 20,
            cursor: Some(json!(42)),
        };
        let (p, b) = points_request(&req(Mode::Browse, None, None, None)).unwrap();
        assert_eq!(p, "collections/products/points/scroll");
        assert_eq!(qd_points_request(req(Mode::Browse, None, None, None)).unwrap().path, "collections/products/points/scroll");
        assert_eq!(b["offset"], 42);
        assert!(b.get("using").is_none());
        let (p, b) = points_request(&req(Mode::Similar, Some("7"), None, None)).unwrap();
        assert_eq!(p, "collections/products/points/query");
        assert_eq!((b["query"].clone(), b["using"].clone(), b["offset"].clone()), (json!(7), json!("text"), json!(20)));
        assert_eq!(points_request(&req(Mode::Similar, Some("0b6f5d2e-1c3a-4e8b-9f0a-2d4c6e8f0a1b"), None, None)).unwrap().1["query"], "0b6f5d2e-1c3a-4e8b-9f0a-2d4c6e8f0a1b");
        assert!(matches!(points_request(&req(Mode::Similar, Some("tee"), None, None)), Err(PageErr::Box { field: "point", .. })));
        assert_eq!(points_request(&req(Mode::Vector, None, Some("0.1, -0.2"), None)).unwrap().1["query"], json!([0.1, -0.2]));
        assert!(matches!(points_request(&req(Mode::Vector, None, Some("[\"a\"]"), None)), Err(PageErr::Box { field: "vector", .. })));
        assert!(matches!(points_request(&req(Mode::Browse, None, None, Some("{ \"must\" [] }"))), Err(PageErr::Box { field: "filter", title, message }) if title == "The filter isn't JSON" && message.starts_with("The filter isn't JSON: ")));
        assert_eq!(dim_of("400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4"), Some((768, 4)));
        assert_eq!(no_range_index("Bad request: No range index for `order_by` key: `weight_kg`. Please create one"), Some("weight_kg".into()));
    }

    #[test]
    fn vectors_from_info() {
        let named = json!({ "config": { "params": { "vectors": { "text": { "size": 768, "distance": "Cosine", "on_disk": true } }, "sparse_vectors": { "kw": { "modifier": "idf" } } }, "quantization_config": { "scalar": {} } }, "payload_schema": { "age": { "data_type": "integer", "points": 12 } } });
        let v = vectors_of(&named);
        assert_eq!((v[0].name.as_str(), v[0].size, v[1].sparse), ("text", Some(768), true));
        assert_eq!((v[0].note.as_str(), v[1].note.as_str()), ("on disk, scalar quantization", "IDF modifier"));
        let i = info_of(&named, vec![]);
        assert_eq!((i.payload_index[0].field.as_str(), i.payload_index[0].kind.as_str(), i.payload_index[0].points), ("age", "integer", Some(12)));
        let one = json!({ "config": { "params": { "vectors": { "size": 4, "distance": "Dot" } } } });
        assert_eq!(vectors_of(&one)[0].name, "");
    }

    /// Needs a local Qdrant on localhost:6333 without an API key, seeded with dev/seed/qdrant.sh:
    /// `cargo test --lib -- --ignored qdrant_live`. Reads only.
    #[tokio::test]
    #[ignore]
    async fn qdrant_live() {
        let conn: Conn = serde_json::from_value(json!({ "id": "t", "name": "local", "engine": "qdrant", "host": "localhost", "port": 6333, "auth": "none" })).unwrap();
        let t = rest::test::<QOpen>(&conn, None).await.expect("test");
        assert!(t.server.starts_with("Qdrant ") && t.note.as_deref().is_some_and(|n| n.contains("collection")), "{}", t.server);
        let o = connect(&conn, None).await.expect("connect");

        let page = |coll: &str, mode: Mode| PointsRequest {
            id: "t".into(),
            collection: coll.into(),
            mode,
            filter: None,
            payload: None,
            order: None,
            point: None,
            vector: None,
            using: None,
            threshold: None,
            vectors: false,
            limit: 1000,
            offset: 0,
            cursor: None,
        };
        let send = |path: String, body: Value| {
            let o = &o;
            async move {
                let r = o.http.send("POST", &path, Some(&body.to_string()), JSON, false).await.expect("answers");
                (r.status, r.value().unwrap_or_default())
            }
        };

        // Browse: 1,500 points, 1,000 a page; next_page_offset carries on
        let (path, body) = points_request(&page("capy_sounds", Mode::Browse)).unwrap();
        let (status, v) = send(path, body).await;
        assert_eq!(status, 200);
        assert_eq!(v.pointer("/result/points").and_then(Value::as_array).map(Vec::len), Some(1000));
        let next = v.pointer("/result/next_page_offset").cloned().expect("a next page");
        let (path, body) = points_request(&PointsRequest { cursor: Some(next), ..page("capy_sounds", Mode::Browse) }).unwrap();
        let (_, v) = send(path, body).await;
        assert_eq!(v.pointer("/result/points").and_then(Value::as_array).map(Vec::len), Some(500));
        assert!(v.pointer("/result/next_page_offset").is_some_and(Value::is_null));

        // Similar to: a point's own vector, by name; Qdrant leaves the point itself out
        let first = o.http.read("POST", "collections/capy_capybaras/points/scroll", Some(json!({ "limit": 1 }))).await.unwrap();
        let id = first.pointer("/points/0/id").and_then(Value::as_str).unwrap().to_string();
        let (path, body) = points_request(&PointsRequest { point: Some(id.clone()), using: Some("text".into()), limit: 5, ..page("capy_capybaras", Mode::Similar) }).unwrap();
        let (status, v) = send(path, body).await;
        assert_eq!(status, 200, "{v}");
        let pts = v.pointer("/result/points").and_then(Value::as_array).unwrap();
        assert_eq!(pts.len(), 5);
        assert!(pts.iter().all(|p| p.get("score").is_some() && p.get("id").and_then(Value::as_str) != Some(&id)));

        // Vector: the wrong size is Qdrant's 400, and its title says both sizes
        let (path, body) = points_request(&PointsRequest { vector: Some("0.1, 0.2".into()), using: Some("text".into()), ..page("capy_capybaras", Mode::Vector) }).unwrap();
        let r = o.http.send("POST", &path, Some(&body.to_string()), JSON, false).await.unwrap();
        assert_eq!(r.status, 400);
        let s = QOpen::says(&r);
        let (title, hint) = titled(&s.reason);
        assert!(title.starts_with("The vector has 2 numbers"), "{}", s.text);
        assert!(hint.is_some());
        assert!(matches!(refused_page(&r, "capy_capybaras", Some("text")), PageErr::Rejected { field: "vector", title, .. } if title == "The vector has 2 numbers. text takes 8"));

        // order_by on a field with no range index: Qdrant says which
        let (path, body) = points_request(&PointsRequest { order: Some("weight_kg".into()), ..page("capy_capybaras", Mode::Browse) }).unwrap();
        let r = o.http.send("POST", &path, Some(&body.to_string()), JSON, false).await.unwrap();
        assert_eq!(r.status, 400);
        assert!(matches!(refused_page(&r, "capy_capybaras", None), PageErr::NeedsIndex { field, hint, .. } if field == "weight_kg" && hint.contains("capy_capybaras")), "{}", QOpen::says(&r).text);

        // a filter, and its estimated count; an alias reads as its collection
        let filter = json!({ "must": [{ "key": "habitat.name", "match": { "value": "river" } }] });
        let c = o.http.read("POST", "collections/capy_live/points/count", Some(json!({ "filter": filter, "exact": false }))).await.unwrap();
        assert_eq!(c.get("count").and_then(Value::as_u64), Some(4));

        // a point with its vectors, and the collection's vectors from its info
        let p = o.http.read("GET", &format!("collections/capy_capybaras/points/{id}"), None).await.unwrap();
        assert_eq!(p.pointer("/vector/text").and_then(Value::as_array).map(Vec::len), Some(8));
        let info = o.http.read("GET", "collections/capy_capybaras", None).await.unwrap();
        let vs = vectors_of(&info);
        assert_eq!(vs.iter().map(|v| (v.name.as_str(), v.sparse)).collect::<Vec<_>>(), [("photo", false), ("text", false), ("tags", true)]);

        // the console's view of a scroll: a table with the payload flattened
        let r = o.http.send("POST", "collections/capy_capybaras/points/scroll", Some(r#"{ "limit": 3, "with_vector": ["text"] }"#), JSON, false).await.unwrap();
        let set = shown(&r);
        let names: Vec<&str> = set.columns.iter().map(|c| c.name.as_str()).collect();
        assert!(names.contains(&"habitat.name") && names.contains(&"vector.text"), "{names:?}");
        assert_eq!(set.rows[0][names.iter().position(|n| *n == "vector.text").unwrap()].as_deref(), Some("[8 × f32]"));
    }
}

//! A collection tab: a page of points, a count, a point's vectors, Info and its payload index

use super::tree::{vectors_of, QdVector};
use super::*;

/// "Wrong input: Vector dimension error: expected dim: 768, got 4": the size wanted, and the size sent
pub(super) fn dim_of(reason: &str) -> Option<(u64, u64)> {
    let rest = reason.split("expected dim: ").nth(1)?;
    let num = |s: &str| s.split(|c: char| !c.is_ascii_digit()).next().and_then(|n| n.parse().ok());
    Some((num(rest)?, num(rest.split("got ").nth(1)?)?))
}

/// "No range index for `order_by` key: `weight_kg`": the field
pub(super) fn no_range_index(reason: &str) -> Option<String> {
    Some(reason.split("No range index for `order_by` key: `").nth(1)?.split('`').next()?.to_string())
}

/// A collection or alias name as one path segment
pub(super) fn coll_path(name: &str) -> Result<String, PageErr> {
    rest::segment(name, "a collection name")
}

/// A point id as Qdrant takes it: a whole number, or a UUID (as a string)
pub(super) fn point_id(text: &str) -> Result<Value, PageErr> {
    let t = text.trim().trim_matches('"');
    if let Ok(n) = t.parse::<u64>() {
        return Ok(json!(n));
    }
    let hex = t.chars().filter(|c| *c != '-').collect::<String>();
    if hex.len() == 32 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        return Ok(json!(t));
    }
    Err(if t.is_empty() {
        PageErr::bad("point", "Type a point's id", Some("a whole number or a UUID.".into()))
    } else {
        PageErr::bad("point", format!("{t} isn't a point id. Qdrant's ids are whole numbers or UUIDs"), None)
    })
}

/// The pasted vector: a JSON array of numbers (the brackets can be left out), or a sparse one as
/// { "indices": [...], "values": [...] }
pub(super) fn vector_of(text: &str) -> Result<Value, PageErr> {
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
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "QdPointsMode"))]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    Browse,
    Similar,
    Vector,
}

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "QdPointsReq", optional_fields))]
#[serde(rename_all = "camelCase")]
pub struct PointsRequest {
    pub(super) id: String,
    /// a collection or an alias
    pub(super) collection: String,
    pub(super) mode: Mode,
    /// Qdrant's filter object, as JSON; empty is none
    pub(super) filter: Option<String>,
    /// with_payload as JSON (true, a list of fields, include/exclude); empty is true
    pub(super) payload: Option<String>,
    /// Browse: order_by as JSON, or a bare field name
    pub(super) order: Option<String>,
    /// Similar to: the point's id
    pub(super) point: Option<String>,
    /// Vector: the pasted vector
    pub(super) vector: Option<String>,
    /// the named vector to search by; none for a collection's unnamed one
    pub(super) using: Option<String>,
    pub(super) threshold: Option<f64>,
    /// every point's vectors on the page too
    #[serde(default)]
    pub(super) vectors: bool,
    pub(super) limit: u64,
    /// Similar to and Vector: points to skip, best first
    #[serde(default)]
    pub(super) offset: u64,
    /// Browse: next_page_offset from the page before; none for the first
    #[cfg_attr(test, ts(optional, type = "unknown"))]
    pub(super) cursor: Option<Value>,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "QdPointsPage"))]
#[serde(rename_all = "camelCase")]
pub struct PointsPage {
    /// the points as a table (id, score, the payload flattened, a vector as its size); docs are the points as
    /// Qdrant sent them
    set: ResultSet,
    /// Browse: where the next page starts; none at the end (or with an order, which Qdrant doesn't page)
    #[cfg_attr(test, ts(type = "unknown"))]
    next: Option<Value>,
    /// the request as sent, for Open as a request
    path: String,
    #[cfg_attr(test, ts(type = "unknown"))]
    body: Value,
    /// Qdrant's own time, in seconds
    time: Option<f64>,
    ms: u64,
}

/// A collection tab's page as the request it sends: the path and the body. Every box is read here, before
/// anything is sent.
pub(super) fn points_request(req: &PointsRequest) -> Result<(String, Value), PageErr> {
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
pub(super) fn size_title(want: u64, got: u64, using: Option<&str>) -> String {
    let n = if got == 1 { "number" } else { "numbers" };
    format!("The vector has {} {n}. {} takes {}", console::thousands(got), using.unwrap_or("This collection's vector"), console::thousands(want))
}

/// Qdrant's refusal of a page, as the tab shows it: a vector of the wrong size and an order without an index
/// say what Qdrant wanted. coll: the collection, for the index's hint; using: the vector searched by, for the size's
/// title.
pub(super) fn refused_page(r: &Resp, coll: &str, using: Option<&str>) -> PageErr {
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

/// The request a collection tab's boxes make, for Open as a request: read as qd_points reads them, nothing sent
#[tauri::command]
pub fn qd_points_request(req: PointsRequest) -> Result<Preview, PageErr> {
    let (path, body) = points_request(&req)?;
    Ok(Preview { path, body })
}

/// One page of points: a scroll, or a query near a point or a vector. Vectors stay on the server unless asked.
#[tauri::command]
pub async fn qd_points(req: PointsRequest, state: State<'_, DbState>) -> Result<PointsPage, PageErr> {
    // every box is read before the client opens
    let (path, body) = points_request(&req)?;
    rest::tab_read(&state, &req.id, &req.collection, coll_path, "Points", |open: Arc<QOpen>, coll| async move {
        let t = Instant::now();
        let text = serde_json::to_string_pretty(&body).unwrap_or_default();
        let r = open.http.send(Method::POST, &path, Some(&text), JSON, false).await.map_err(PageErr::sent)?;
        if !r.ok() {
            return Err(refused_page(&r, &coll, trimmed(&req.using).as_deref()));
        }
        let v = r.value().ok_or_else(|| PageErr::server("The answer isn't JSON"))?;
        let points = v.pointer("/result/points").and_then(Value::as_array).cloned().unwrap_or_default();
        let (columns, rows) = rows_of(&point_rows(&points));
        Ok(PointsPage {
            set: ResultSet { columns, rows, truncated: false, docs: Some(points), raw: None, ..Default::default() },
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
    rest::tab_read(&state, &id, &collection, coll_path, "Count", |open: Arc<QOpen>, coll| async move {
        let v = open.http.read(Method::POST, &format!("collections/{coll}/points/count"), Some(body)).await?;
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
    rest::tab_read(&state, &id, &collection, coll_path, "Vectors", |open: Arc<QOpen>, coll| async move {
        open.http.read(Method::GET, &format!("collections/{coll}/points/{pid}"), None).await
    })
    .await
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct QdIndexed {
    pub(super) field: String,
    /// keyword, integer, float, datetime, text…
    pub(super) kind: String,
    /// points with the field indexed
    pub(super) points: Option<u64>,
}

/// A collection's info, for Info and Payload index: GET collections/<name> as the tab shows it
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct QdInfo {
    /// green, yellow, grey, red
    pub(super) status: Option<String>,
    /// the optimizer's error; none while it's ok
    pub(super) optimizer: Option<String>,
    /// points_count: Qdrant's own number, approximate
    pub(super) points: Option<u64>,
    pub(super) indexed_vectors: Option<u64>,
    pub(super) segments: Option<u64>,
    pub(super) shards: Option<u64>,
    pub(super) replication: Option<u64>,
    pub(super) payload_on_disk: bool,
    pub(super) vectors: Vec<QdVector>,
    pub(super) payload_index: Vec<QdIndexed>,
    pub(super) hnsw_m: Option<u64>,
    pub(super) hnsw_ef_construct: Option<u64>,
    pub(super) full_scan_threshold: Option<u64>,
    pub(super) indexing_threshold: Option<u64>,
    /// the aliases that point to it
    pub(super) aliases: Vec<String>,
}

pub(super) fn info_of(info: &Value, aliases: Vec<String>) -> QdInfo {
    let n = |p: &str| info.pointer(p).and_then(Value::as_u64);
    let optimizer = match info.get("optimizer_status") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if s == "ok" => None,
        Some(o) => Some(o.get("error").and_then(Value::as_str).map(String::from).unwrap_or_else(|| o.to_string())),
    };
    let payload_index = info
        .get("payload_schema")
        .and_then(Value::as_object)
        .map(|m| {
            m.iter()
                .map(|(f, v)| QdIndexed {
                    field: f.clone(),
                    kind: v.get("data_type").and_then(Value::as_str).unwrap_or("").to_string(),
                    points: v.get("points").and_then(Value::as_u64),
                })
                .collect()
        })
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
    rest::tab_read(&state, &id, &collection, coll_path, "Info", |open: Arc<QOpen>, coll| async move {
        // two reads, neither waits on the other
        let (info_path, aliases_path) = (format!("collections/{coll}"), format!("collections/{coll}/aliases"));
        let (info, aliases) = tokio::join!(open.http.read(Method::GET, &info_path, None), open.http.read(Method::GET, &aliases_path, None));
        let info = info?;
        let aliases = aliases?
            .get("aliases")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|x| x.get("alias_name").and_then(Value::as_str).map(String::from)).collect())
            .unwrap_or_default();
        Ok(info_of(&info, aliases))
    })
    .await
}

/// A vector as a table cell: [768 × f32], sparse (41 values), 3 × [128 × f32]
pub(super) fn vector_cell(v: &Value) -> String {
    match v {
        Value::Array(a) if a.first().is_some_and(Value::is_array) => format!("{} × [{} × f32]", a.len(), a[0].as_array().map_or(0, Vec::len)),
        Value::Array(a) => format!("[{} × f32]", a.len()),
        Value::Object(o) if o.contains_key("indices") => format!("sparse ({} values)", o.get("values").and_then(Value::as_array).map_or(0, Vec::len)),
        v => v.to_string(),
    }
}

/// Points as table rows: id, score on a search, the payload flattened, then a column per vector
pub(super) fn point_rows(points: &[Value]) -> Vec<Vec<(String, Value)>> {
    points
        .iter()
        .map(|p| {
            let mut out = vec![("id".to_string(), p.get("id").cloned().unwrap_or(Value::Null))];
            if let Some(s) = p.get("score") {
                out.push(("score".into(), s.clone()));
            }
            if let Some(pl) = p.get("payload").filter(|x| x.is_object()) {
                out.extend(flatten("", pl));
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

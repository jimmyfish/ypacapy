//! An index tab: a page of hits, a count, the request a page sends, its mapping and settings

use super::*;

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "EsSearchReq", optional_fields))]
#[serde(rename_all = "camelCase")]
pub struct SearchRequest {
    pub(super) id: String,
    /// an index, a data stream, an alias or a pattern
    pub(super) index: String,
    /// the query box: a query clause as JSON (the value of "query"); empty is match_all
    pub(super) query: Option<String>,
    /// JSON: an array or object, as "sort" takes it
    pub(super) sort: Option<String>,
    /// JSON: as "_source" takes it (an array of fields, an object, false)
    pub(super) source: Option<String>,
    pub(super) size: u64,
    pub(super) from: u64,
    /// past max_result_window: the previous page's last sort values, sent as search_after in place of from
    #[cfg_attr(test, ts(optional, type = "Array<unknown>"))]
    pub(super) after: Option<Value>,
    pub(super) label: Option<String>,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, rename = "EsSearchPage"))]
#[serde(rename_all = "camelCase")]
pub struct SearchPage {
    /// the hits as a table (hits_table), with the hits as the server sent them as its docs: _index, _id, _score,
    /// _source, sort
    set: ResultSet,
    /// the last hit's sort values: where the next page starts past max_result_window (search_after)
    #[cfg_attr(test, ts(type = "Array<unknown> | null"))]
    after: Option<Value>,
    took: Option<u64>,
    ms: u64,
}

pub(super) fn query_of(text: &Option<String>) -> Result<Value, PageErr> {
    Ok(json_box("query", text)?.unwrap_or_else(|| json!({ "match_all": {} })))
}

/// The path of an index, a stream or a pattern
pub(super) fn index_path(index: &str) -> Result<String, PageErr> {
    rest::segment(index, "an index name")
}

/// An index tab's page as a _search body. Past max_result_window, the last page's sort values (search_after) stand
/// in for from; without them it's refused here, before anything is sent.
pub(super) fn search_body(req: &SearchRequest) -> Result<Value, PageErr> {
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
                return Err(PageErr::server(format!(
                    "from {} and size {size} go past {MAX_WINDOW}, the most Elasticsearch pages through. Sort on a field to read further with search_after.",
                    req.from
                )));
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

/// An index tab's page as the request it sends, a POST: the path and the body. Every box is read here, before
/// anything is sent.
pub(super) fn search_request(req: &SearchRequest) -> Result<(String, Value), PageErr> {
    let index = index_path(&req.index)?;
    Ok((format!("{index}/_search"), search_body(req)?))
}

/// The request an index tab's boxes make, for Open as a request: read as es_search reads them, nothing sent. The
/// method is POST.
#[tauri::command]
pub fn es_search_request(req: SearchRequest) -> Result<Preview, PageErr> {
    let (path, body) = search_request(&req)?;
    Ok(Preview { path, body })
}

/// One page of hits: from and size, with the query, sort and _source. track_total_hits is off: nothing is counted.
#[tauri::command]
pub async fn es_search(req: SearchRequest, state: State<'_, DbState>) -> Result<SearchPage, PageErr> {
    let label = req.label.clone().unwrap_or_else(|| format!("{} · Documents", req.index));
    // every box is read before the client opens
    let (path, body) = search_request(&req)?;
    page::tab_read(&state, &req.id, label, |open: Arc<EOpen>, _| async move {
        let t = Instant::now();
        let v = open.http.read(Method::POST, &path, Some(body)).await?;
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
    rest::tab_read(&state, &id, &index, index_path, "Count", |open: Arc<EOpen>, index| async move {
        let v = open.http.read(Method::POST, &format!("{index}/_count"), Some(json!({ "query": query_of(&query)? }))).await?;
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
    rest::tab_read(&state, &id, &index, index_path, label, |open: Arc<EOpen>, index| async move {
        open.http.read(Method::GET, &format!("{index}/{path}"), None).await
    })
    .await
}

/// Hits as a table: _id, then every _source field seen, dotted, in first-seen order. The console and an index tab
/// both read hits this way.
pub(super) fn hits_table(hits: &[Value]) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>) {
    let flat: Vec<Vec<(String, Value)>> = hits
        .iter()
        .map(|h| {
            let mut out = vec![("_id".to_string(), h.get("_id").cloned().unwrap_or(Value::Null))];
            if let Some(s) = h.get("_source") {
                out.extend(flatten("", s));
            }
            out
        })
        .collect();
    rows_of(&flat)
}

//! The tree: every index, data streams and aliases, and the cluster's health

use super::*;

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct EsStream {
    name: String,
    indices: Vec<String>,
    /// the backing indices' docs.count, added up
    docs: Option<u64>,
    hidden: bool,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct EsAlias {
    name: String,
    indices: Vec<String>,
    hidden: bool,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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

/// The tree: every index (_cat/indices, hidden ones marked), data streams and aliases, and the cluster's health
#[tauri::command]
pub async fn es_tree(id: String, state: State<'_, DbState>) -> Result<EsTree, PageErr> {
    page::tab_read(&state, &id, "Index tree", |open: Arc<EOpen>, _| async move {
        // four reads that don't wait on each other; only the index list's failure fails the tree
        let (cat, streams, alias, health) = tokio::join!(
            open.http.read(Method::GET, "_cat/indices?format=json&h=index,health,status,docs.count,store.size&expand_wildcards=all&s=index", None),
            open.http.read(Method::GET, "_data_stream", None),
            open.http.read(Method::GET, "_alias", None),
            open.http.read(Method::GET, "_cluster/health", None),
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
                            docs: r.get("docs.count").and_then(num),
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
                            let backing: Vec<String> = s
                                .get("indices")
                                .and_then(Value::as_array)
                                .map(|i| i.iter().filter_map(|x| x.get("index_name").and_then(Value::as_str).map(String::from)).collect())
                                .unwrap_or_default();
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

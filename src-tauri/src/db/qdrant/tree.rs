//! The tree: the collections, each row's info as it comes into view, and the aliases

use super::*;

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct QdVector {
    /// "" for a collection's one unnamed vector
    pub(super) name: String,
    /// numbers in it; none for a sparse vector
    pub(super) size: Option<u64>,
    /// Cosine, Dot, Euclid, Manhattan; a sparse vector's modifier (idf) or none
    pub(super) distance: Option<String>,
    pub(super) sparse: bool,
    /// a multivector: several vectors of this size per point
    pub(super) multi: bool,
    /// what else its config says: on disk or in memory, quantization, a datatype; a sparse vector's modifier
    pub(super) note: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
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
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct QdAlias {
    name: String,
    collection: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct QdTree {
    collections: Vec<QdCollection>,
    aliases: Vec<QdAlias>,
    server: String,
    peers: u64,
}

/// A collection's vectors from its info: config.params.vectors (one unnamed, or named) and sparse_vectors. A dense
/// vector's note says where it's kept and how: its own quantization, else the collection's.
pub(super) fn vectors_of(info: &Value) -> Vec<QdVector> {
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
        QdVector {
            name,
            size: v.get("size").and_then(Value::as_u64),
            distance: v.get("distance").and_then(Value::as_str).map(String::from),
            sparse: false,
            multi,
            note: notes.join(", "),
        }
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
pub async fn qd_tree(id: String, state: State<'_, DbState>) -> Result<QdTree, PageErr> {
    page::tab_read(&state, &id, "Collection tree", |open: Arc<QOpen>, _| async move {
        // two reads, neither waits on the other
        let (list, aliases) = tokio::join!(open.http.read(Method::GET, "collections", None), open.http.read(Method::GET, "aliases", None));
        let list = list?;
        let mut names: Vec<String> = list
            .get("collections")
            .and_then(Value::as_array)
            .map(|a| a.iter().filter_map(|c| c.get("name").and_then(Value::as_str).map(String::from)).collect())
            .unwrap_or_default();
        names.sort();
        let collections = names.into_iter().map(|name| QdCollection { name, status: None, points: None, vectors: vec![], error: None }).collect();
        // a wrong key already failed at connect: an error here is the server's, and the tree says it
        let mut aliases: Vec<QdAlias> = aliases?
            .get("aliases")
            .and_then(Value::as_array)
            .map(|a| {
                a.iter()
                    .filter_map(|x| {
                        Some(QdAlias { name: x.get("alias_name")?.as_str()?.to_string(), collection: x.get("collection_name")?.as_str()?.to_string() })
                    })
                    .collect()
            })
            .unwrap_or_default();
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
    rest::tab_read(&state, &id, &collection, coll_path, "Row", |open: Arc<QOpen>, coll| async move {
        let info = open.http.read(Method::GET, &format!("collections/{coll}"), None).await?;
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

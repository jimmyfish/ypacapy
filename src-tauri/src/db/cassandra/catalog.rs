//! The tree and a table's details, from system_schema (and system_virtual_schema for the virtual keyspaces): keyspaces,
//! tables, materialized views, functions, columns, keys and indexes. Every read is a catalog read, logged.

use scylla::client::session::Session;
use serde_json::Value;

use scylla::errors::DbError;

use super::errors::CDb;
use super::values::{rows_of, Rows};
use super::*;

/// The text with each `?` written as the value bound to it, for the console history
fn shown(sql: &str, params: &[&str]) -> String {
    let mut out = String::new();
    let mut it = params.iter();
    for ch in sql.chars() {
        match (ch, ch == '?') {
            (_, true) => match it.next() {
                Some(p) => out.push_str(&format!("'{}'", p.replace('\'', "''"))),
                None => out.push('?'),
            },
            (c, false) => out.push(c),
        }
    }
    out
}

/// A catalog read with its values bound, every row (system_schema answers are small)
pub(super) async fn query_rows(s: &Session, sql: &str, params: &[&str]) -> Result<Rows, CErr> {
    console::sent(shown(sql, params))
        .run(
            async {
                let r = s.query_unpaged(sql, params).await?;
                Ok::<_, CErr>(rows_of(r)?.map(|(_, rows)| rows).unwrap_or_default())
            },
            |r| console::count(r.len(), "row"),
            CErr::text,
        )
        .await
}

/// Where a keyspace's tables and columns are listed: Cassandra 4 and up keep the virtual keyspaces' in
/// system_virtual_schema
fn schema_of(ks: &str) -> &'static str {
    if matches!(ks, "system_views" | "system_virtual_schema") {
        "system_virtual_schema"
    } else {
        "system_schema"
    }
}

/// The keyspaces, as the tree's schemas, by name (the tree puts Cassandra's own last). The query line starts in the
/// one asked for, else the connection's own, else the first that isn't Cassandra's.
pub async fn open_info(state: &DbState, conn: &Conn, keyspace: &str) -> Result<OpenInfo, String> {
    let o = state.open::<COpen>(conn, "").await?;
    let s = o.any().await.map_err(|e| e.text())?;
    let mut all: Vec<String> = query_rows(&s, "select keyspace_name from system_schema.keyspaces", &[]).await.map_err(|e| e.text())?.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect();
    // Cassandra 4 and up: system_views and system_virtual_schema live in the virtual schema
    if let Ok(v) = query_rows(&s, "select keyspace_name from system_virtual_schema.keyspaces", &[]).await {
        all.extend(v.into_iter().filter_map(|r| r.into_iter().next().flatten()));
    }
    all.sort();
    all.dedup();
    let cur = Some(keyspace.trim())
        .filter(|k| !k.is_empty())
        .map(String::from)
        .or_else(|| Some(o.home.clone()).filter(|h| !h.is_empty()))
        .or_else(|| all.iter().find(|k| !is_system(k)).or(all.first()).cloned())
        .unwrap_or_default();
    Ok(OpenInfo { server: o.server.clone(), databases: all.clone(), database: cur.clone(), schemas: all, default_schema: cur })
}

/// One keyspace of the tree: its tables, then its materialized views, and its functions and aggregates. No
/// row counts: Cassandra has none to read without scanning.
pub async fn schema_objects(state: &DbState, conn: &Conn, ks: &str) -> Result<SchemaObjects, String> {
    let o = state.open::<COpen>(conn, "").await?;
    let s = o.any().await.map_err(|e| e.text())?;
    let schema = schema_of(ks);
    let names = |rows: Rows| rows.into_iter().filter_map(|r| r.into_iter().next().flatten()).collect::<Vec<_>>();
    let mut tables: Vec<TreeTable> = names(query_rows(&s, &format!("select table_name from {schema}.tables where keyspace_name = ?"), &[ks]).await.map_err(|e| e.text())?)
        .into_iter()
        .map(|name| TreeTable { name, kind: "table".into(), estimate: None })
        .collect();
    let mut functions = vec![];
    // the virtual keyspaces have tables only
    if schema == "system_schema" {
        let views = names(query_rows(&s, "select view_name from system_schema.views where keyspace_name = ?", &[ks]).await.unwrap_or_default());
        tables.extend(views.into_iter().map(|name| TreeTable { name, kind: "matview".into(), estimate: None }));
        functions = names(query_rows(&s, "select function_name from system_schema.functions where keyspace_name = ?", &[ks]).await.unwrap_or_default());
        functions.extend(names(query_rows(&s, "select aggregate_name from system_schema.aggregates where keyspace_name = ?", &[ks]).await.unwrap_or_default()));
        functions.sort();
        functions.dedup();
    }
    Ok(SchemaObjects { tables, functions, ..Default::default() })
}

/// One column of system_schema.columns
struct CqlCol {
    name: String,
    ty: String,
    /// partition_key, clustering, static, regular
    kind: String,
    position: i64,
    /// clustering columns: asc or desc
    order: String,
}

/// A table's (or view's) columns in Cassandra's own order: the partition key, the clustering columns, then the rest
/// by name
async fn columns_of(o: &COpen, ks: &str, table: &str) -> Result<Vec<CqlCol>, String> {
    let s = o.any().await.map_err(|e| e.text())?;
    let sql = format!("select column_name, type, kind, position, clustering_order from {}.columns where keyspace_name = ? and table_name = ?", schema_of(ks));
    let rows = query_rows(&s, &sql, &[ks, table]).await.map_err(|e| e.text())?;
    let mut cols: Vec<CqlCol> = rows.iter().map(|r| CqlCol { name: col(r, 0), ty: col(r, 1), kind: col(r, 2), position: col(r, 3).parse().unwrap_or(-1), order: col(r, 4) }).collect();
    let rank = |k: &str| match k {
        "partition_key" => 0,
        "clustering" => 1,
        "static" => 2,
        _ => 3,
    };
    cols.sort_by(|a, b| (rank(&a.kind), a.position, &a.name).cmp(&(rank(&b.kind), b.position, &b.name)));
    Ok(cols)
}

pub async fn table_columns(state: &DbState, conn: &Conn, ks: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
    let o = state.open::<COpen>(conn, "").await?;
    Ok(columns_of(&o, ks, table).await?.into_iter().map(|c| ColumnBrief { primary: matches!(c.kind.as_str(), "partition_key" | "clustering"), name: c.name, ty: c.ty }).collect())
}

/// The primary key as CQL writes it: ((a, b), c DESC)
fn primary_key(cols: &[CqlCol]) -> String {
    let part: Vec<&str> = cols.iter().filter(|c| c.kind == "partition_key").map(|c| c.name.as_str()).collect();
    let clus: Vec<String> = cols.iter().filter(|c| c.kind == "clustering").map(|c| if c.order.eq_ignore_ascii_case("desc") { format!("{} DESC", c.name) } else { c.name.clone() }).collect();
    let p = if part.len() == 1 { part[0].to_string() } else { format!("({})", part.join(", ")) };
    if clus.is_empty() {
        format!("({p})")
    } else {
        format!("({p}, {})", clus.join(", "))
    }
}

/// A table's columns (the partition key and clustering columns marked, static ones named), its primary key and
/// secondary indexes. Cassandra has no foreign keys.
pub async fn table_info(state: &DbState, conn: &Conn, ks: &str, table: &str) -> Result<TableInfo, String> {
    let o = state.open::<COpen>(conn, "").await?;
    let cols = columns_of(&o, ks, table).await?;
    let columns = cols
        .iter()
        .map(|c| {
            let key = matches!(c.kind.as_str(), "partition_key" | "clustering");
            let ty = if c.kind == "static" { format!("{} static", c.ty) } else { c.ty.clone() };
            TableColumn { name: c.name.clone(), ty, nullable: !key, default: None, primary: key, references: None, mysql: None }
        })
        .collect();
    let mut indexes = vec![];
    if !cols.is_empty() {
        indexes.push(TableIndex::new("PRIMARY KEY", vec![primary_key(&cols)], "partition, clustering", true, true));
    }
    let s = o.any().await.map_err(|e| e.text())?;
    // options is a map<text, text>: its target is the column, or keys(col), values(col) …
    // the virtual keyspaces have no system_schema.indexes rows; a cluster without the table says Invalid: none
    let rows = match query_rows(&s, "select index_name, kind, options from system_schema.indexes where keyspace_name = ? and table_name = ?", &[ks, table]).await {
        Err(CErr::Server(CDb { e: DbError::Invalid, .. })) => vec![],
        r => r.map_err(|e| e.text())?,
    };
    for r in rows {
        let opts: Value = serde_json::from_str(&col(&r, 2)).unwrap_or(Value::Null);
        let target = opts.get("target").and_then(Value::as_str).unwrap_or("").to_string();
        let class = opts.get("class_name").and_then(Value::as_str).map(|c| c.rsplit('.').next().unwrap_or(c).to_string());
        indexes.push(TableIndex::new(col(&r, 0), vec![target], class.unwrap_or_else(|| col(&r, 1).to_lowercase()), false, false));
    }
    Ok(TableInfo { columns, indexes, foreign_keys: vec![], kind: None })
}

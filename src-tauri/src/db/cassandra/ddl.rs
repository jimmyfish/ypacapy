//! DDL (T28) for Cassandra and ScyllaDB, rebuilt from system_schema: the keyspace's replication, its types, tables
//! (columns, key, clustering order) and their secondary indexes, materialized views, functions and aggregates. A
//! table's options (compaction, caching …) are left out, all but a default TTL and a comment. Catalog reads only.

use std::collections::{HashMap, HashSet};

use scylla::client::session::Session;
use scylla::errors::DbError;
use serde_json::Value;

use super::catalog::query_rows;
use super::errors::CDb;
use super::*;
use crate::db::ddl::{one, Script};

const SOURCE: &str = "Rebuilt from system_schema.";

/// The words CQL keeps for itself: a name that's one of them goes in double quotes
const RESERVED: &[&str] = &[
    "add",
    "allow",
    "alter",
    "and",
    "apply",
    "asc",
    "authorize",
    "batch",
    "begin",
    "by",
    "columnfamily",
    "create",
    "delete",
    "desc",
    "describe",
    "drop",
    "entries",
    "execute",
    "from",
    "full",
    "grant",
    "if",
    "in",
    "index",
    "infinity",
    "insert",
    "into",
    "is",
    "keyspace",
    "limit",
    "materialized",
    "modify",
    "nan",
    "norecursive",
    "not",
    "null",
    "of",
    "on",
    "or",
    "order",
    "primary",
    "rename",
    "replace",
    "revoke",
    "schema",
    "select",
    "set",
    "table",
    "to",
    "token",
    "truncate",
    "unlogged",
    "update",
    "use",
    "using",
    "view",
    "where",
    "with",
];

/// A name as CQL takes it: as it is when it's plain lowercase, double-quoted when it has capitals, other characters
/// or is a reserved word
fn q(s: &str) -> String {
    let plain = s.starts_with(|c: char| c.is_ascii_lowercase()) && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    if plain && !RESERVED.contains(&s) {
        s.to_string()
    } else {
        format!("\"{}\"", s.replace('"', "\"\""))
    }
}

/// A text as a CQL string literal
fn lit(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// A map<text, text> as CQL writes it: {'class': 'SimpleStrategy', 'replication_factor': '3'}, class first
fn cql_map(m: &serde_json::Map<String, Value>) -> String {
    let mut keys: Vec<&String> = m.keys().collect();
    keys.sort_by_key(|k| (k.as_str() != "class", k.as_str()));
    let pairs: Vec<String> = keys.iter().map(|k| format!("{}: {}", lit(k), lit(m[*k].as_str().unwrap_or_default()))).collect();
    format!("{{{}}}", pairs.join(", "))
}

/// A frozen<list<text>> cell (JSON) as its strings
fn strings(json: &str) -> Vec<String> {
    serde_json::from_str(json).unwrap_or_default()
}

/// A read of a system_schema table or column an older cluster (or ScyllaDB) doesn't have (Invalid): none
async fn maybe(s: &Session, sql: &str, p: &[&str]) -> Result<TextRows, String> {
    match query_rows(s, sql, p).await {
        Err(CErr::Server(CDb { e: DbError::Invalid, .. })) => Ok(vec![]),
        r => Ok(r?),
    }
}

/// `where keyspace_name = ?`, and `and {name_col} = ?` for one object, with the values to bind
fn narrow<'a>(name_col: &str, ks: &'a str, name: Option<&'a str>) -> (String, Vec<&'a str>) {
    match name {
        Some(n) => (format!(" where keyspace_name = ? and {name_col} = ?"), vec![ks, n]),
        None => (" where keyspace_name = ?".into(), vec![ks]),
    }
}

/// One column of system_schema.columns
struct CqlCol {
    name: String,
    ty: String,
    /// partition_key, clustering, static, regular
    kind: String,
    position: i64,
    desc: bool,
}

/// The columns of the keyspace's tables and views (or of one), by table, each in CQL's order: the partition key,
/// the clustering columns, then the rest by name
async fn columns(s: &Session, ks: &str, table: Option<&str>) -> Result<HashMap<String, Vec<CqlCol>>, String> {
    let (w, p) = narrow("table_name", ks, table);
    let rows = query_rows(s, &format!("select table_name, column_name, type, kind, position, clustering_order from system_schema.columns{w}"), &p).await?;
    let mut by: HashMap<String, Vec<CqlCol>> = HashMap::new();
    for r in &rows {
        let c =
            CqlCol { name: col(r, 1), ty: col(r, 2), kind: col(r, 3), position: col(r, 4).parse().unwrap_or(-1), desc: col(r, 5).eq_ignore_ascii_case("desc") };
        by.entry(col(r, 0)).or_default().push(c);
    }
    let rank = |k: &str| match k {
        "partition_key" => 0,
        "clustering" => 1,
        _ => 2,
    };
    for cols in by.values_mut() {
        cols.sort_by(|a, b| {
            (rank(&a.kind), if rank(&a.kind) < 2 { a.position } else { 0 }, &a.name).cmp(&(
                rank(&b.kind),
                if rank(&b.kind) < 2 { b.position } else { 0 },
                &b.name,
            ))
        });
    }
    Ok(by)
}

/// PRIMARY KEY ((a, b), c), and WITH's clustering order when a clustering column goes DESC
fn key_and_order(cols: &[CqlCol]) -> (String, Option<String>) {
    let part: Vec<String> = cols.iter().filter(|c| c.kind == "partition_key").map(|c| q(&c.name)).collect();
    let clus: Vec<&CqlCol> = cols.iter().filter(|c| c.kind == "clustering").collect();
    let p = if part.len() == 1 { part[0].clone() } else { format!("({})", part.join(", ")) };
    let mut key = vec![p];
    key.extend(clus.iter().map(|c| q(&c.name)));
    let order = clus.iter().any(|c| c.desc).then(|| {
        format!(
            "CLUSTERING ORDER BY ({})",
            clus.iter().map(|c| format!("{} {}", q(&c.name), if c.desc { "DESC" } else { "ASC" })).collect::<Vec<_>>().join(", ")
        )
    });
    (format!("PRIMARY KEY ({})", key.join(", ")), order)
}

/// The table options kept: clustering order, a default TTL that isn't 0, a comment that isn't empty
fn with(order: Option<String>, ttl: &str, comment: &str) -> String {
    let mut opts: Vec<String> = order.into_iter().collect();
    if !ttl.is_empty() && ttl != "0" {
        opts.push(format!("default_time_to_live = {ttl}"));
    }
    if !comment.is_empty() {
        opts.push(format!("comment = {}", lit(comment)));
    }
    if opts.is_empty() {
        String::new()
    } else {
        format!(" WITH {}", opts.join("\n    AND "))
    }
}

/// CREATE TABLE ks.t (columns, PRIMARY KEY (…)) WITH …;
fn create_table(ks: &str, name: &str, cols: &[CqlCol], ttl: &str, comment: &str) -> String {
    let mut lines: Vec<String> = cols.iter().map(|c| format!("    {} {}{}", q(&c.name), c.ty, if c.kind == "static" { " static" } else { "" })).collect();
    let (key, order) = key_and_order(cols);
    lines.push(format!("    {key}"));
    format!("CREATE TABLE {}.{} (\n{}\n){};", q(ks), q(name), lines.join(",\n"), with(order, ttl, comment))
}

/// One secondary index: CREATE [CUSTOM] INDEX name ON ks.t (target) [USING 'class' [WITH OPTIONS = {…}]];
fn create_index(ks: &str, table: &str, name: &str, kind: &str, options: &str) -> String {
    let mut opts = match serde_json::from_str::<Value>(options) {
        Ok(Value::Object(m)) => m,
        _ => Default::default(),
    };
    let target = opts.remove("target").and_then(|t| t.as_str().map(String::from)).unwrap_or_default();
    // ScyllaDB's local index: {"pk":["p"],"ck":["c"]} is ((p), c)
    let target = match serde_json::from_str::<Value>(&target) {
        Ok(Value::Object(t)) => {
            let names = |k: &str| t.get(k).and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_str).map(q).collect::<Vec<_>>()).unwrap_or_default();
            let mut parts = vec![format!("({})", names("pk").join(", "))];
            parts.extend(names("ck"));
            parts.join(", ")
        }
        _ => target,
    };
    let on = format!("{} ON {}.{} ({target})", q(name), q(ks), q(table));
    match opts.remove("class_name").and_then(|c| c.as_str().map(String::from)) {
        Some(class) if kind.eq_ignore_ascii_case("custom") => {
            let rest = if opts.is_empty() { String::new() } else { format!(" WITH OPTIONS = {}", cql_map(&opts)) };
            format!("CREATE CUSTOM INDEX {on} USING {}{rest};", lit(&class))
        }
        _ => format!("CREATE INDEX {on};"),
    }
}

/// The indexes of the keyspace's tables (or of one), by table; ScyllaDB's index views are named `{index}_index`
async fn indexes(s: &Session, ks: &str, table: Option<&str>) -> Result<HashMap<String, Vec<(String, String)>>, String> {
    let (w, p) = narrow("table_name", ks, table);
    let rows = maybe(s, &format!("select table_name, index_name, kind, options from system_schema.indexes{w}"), &p).await?;
    let mut by: HashMap<String, Vec<(String, String)>> = HashMap::new();
    for r in &rows {
        let t = col(r, 0);
        let stmt = create_index(ks, &t, &col(r, 1), &col(r, 2), &col(r, 3));
        by.entry(t).or_default().push((col(r, 1), stmt));
    }
    for v in by.values_mut() {
        v.sort();
    }
    Ok(by)
}

/// The keyspace's tables (or one) with their indexes after each, by name
async fn tables(s: &Session, ks: &str, name: Option<&str>, cols: &mut HashMap<String, Vec<CqlCol>>) -> Result<(Vec<String>, HashSet<String>), String> {
    let (w, p) = narrow("table_name", ks, name);
    let rows = query_rows(s, &format!("select table_name, default_time_to_live, comment from system_schema.tables{w}"), &p).await?;
    let mut idx = indexes(s, ks, name).await?;
    let mut index_views = HashSet::new();
    let mut out: Vec<(String, String)> = rows
        .iter()
        .map(|r| {
            let t = col(r, 0);
            let mut stmt = create_table(ks, &t, &cols.remove(&t).unwrap_or_default(), &col(r, 1), &col(r, 2));
            for (i, create) in idx.remove(&t).unwrap_or_default() {
                index_views.insert(format!("{i}_index"));
                stmt.push('\n');
                stmt.push_str(&create);
            }
            (t, stmt)
        })
        .collect();
    out.sort();
    Ok((out.into_iter().map(|(_, s)| s).collect(), index_views))
}

/// The keyspace's materialized views (or one), by name; `skip`: ScyllaDB's views behind secondary indexes
async fn views(s: &Session, ks: &str, name: Option<&str>, skip: &HashSet<String>, cols: &mut HashMap<String, Vec<CqlCol>>) -> Result<Vec<String>, String> {
    let (w, p) = narrow("view_name", ks, name);
    let rows = maybe(s, &format!("select view_name, base_table_name, include_all_columns, where_clause, comment from system_schema.views{w}"), &p).await?;
    let mut rows: Vec<_> = rows.into_iter().filter(|r| !skip.contains(&col(r, 0))).collect();
    if rows.is_empty() {
        return Ok(vec![]);
    }
    rows.sort_by_key(|r| col(r, 0));
    Ok(rows
        .iter()
        .map(|r| {
            let v = col(r, 0);
            let cs = cols.remove(&v).unwrap_or_default();
            let select = if truthy(&col(r, 2)) { "*".to_string() } else { cs.iter().map(|c| q(&c.name)).collect::<Vec<_>>().join(", ") };
            let (key, order) = key_and_order(&cs);
            let mut stmt = format!("CREATE MATERIALIZED VIEW {}.{} AS\n    SELECT {select}\n    FROM {}.{}", q(ks), q(&v), q(ks), q(&col(r, 1)));
            let wh = col(r, 3);
            if !wh.is_empty() {
                stmt.push_str(&format!("\n    WHERE {wh}"));
            }
            stmt.push_str(&format!("\n    {key}{};", with(order, "", &col(r, 4))));
            stmt
        })
        .collect())
}

/// The keyspace's types, each after the types its fields use
async fn types(s: &Session, ks: &str) -> Result<Vec<String>, String> {
    let rows = maybe(s, "select type_name, field_names, field_types from system_schema.types where keyspace_name = ?", &[ks]).await?;
    let mut left: Vec<(String, Vec<String>, Vec<String>)> = rows.iter().map(|r| (col(r, 0), strings(&col(r, 1)), strings(&col(r, 2)))).collect();
    left.sort_by(|a, b| a.0.cmp(&b.0));
    let names: HashSet<String> = left.iter().map(|t| t.0.clone()).collect();
    // the type names a field's type mentions: frozen<address> uses address
    let uses = |tys: &[String]| -> HashSet<String> {
        tys.iter()
            .flat_map(|t| t.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '"')).map(|w| w.trim_matches('"').to_string()).collect::<Vec<_>>())
            .filter(|w| names.contains(w))
            .collect()
    };
    let mut done: HashSet<String> = HashSet::new();
    let mut out = vec![];
    while !left.is_empty() {
        // the next type whose fields use only types already made; in a loop (CQL can't make one), the next by name
        let at = left.iter().position(|(n, _, tys)| uses(tys).iter().all(|u| u == n || done.contains(u))).unwrap_or(0);
        let (n, fields, tys) = left.remove(at);
        let body: Vec<String> = fields.iter().zip(&tys).map(|(f, t)| format!("    {} {t}", q(f))).collect();
        out.push(format!("CREATE TYPE {}.{} (\n{}\n);", q(ks), q(&n), body.join(",\n")));
        done.insert(n);
    }
    Ok(out)
}

/// A function's body between $$, or as a string when it has $$ in it
fn body(b: &str) -> String {
    if b.contains("$$") {
        lit(b)
    } else {
        format!("$${b}$$")
    }
}

/// The keyspace's functions (or every overload of one), by name
async fn functions(s: &Session, ks: &str, name: Option<&str>) -> Result<Vec<String>, String> {
    let (w, p) = narrow("function_name", ks, name);
    let mut rows = maybe(
        s,
        &format!("select function_name, argument_names, argument_types, return_type, language, body, called_on_null_input from system_schema.functions{w}"),
        &p,
    )
    .await?;
    rows.sort_by_key(|r| (col(r, 0), col(r, 2)));
    Ok(rows
        .iter()
        .map(|r| {
            let args: Vec<String> = strings(&col(r, 1)).iter().zip(strings(&col(r, 2))).map(|(n, t)| format!("{} {t}", q(n))).collect();
            let null = if truthy(&col(r, 6)) { "CALLED ON NULL INPUT" } else { "RETURNS NULL ON NULL INPUT" };
            format!(
                "CREATE FUNCTION {}.{} ({})\n    {null}\n    RETURNS {}\n    LANGUAGE {}\n    AS {};",
                q(ks),
                q(&col(r, 0)),
                args.join(", "),
                col(r, 3),
                col(r, 4),
                body(&col(r, 5))
            )
        })
        .collect())
}

/// The keyspace's aggregates (or every overload of one), by name
async fn aggregates(s: &Session, ks: &str, name: Option<&str>) -> Result<Vec<String>, String> {
    let (w, p) = narrow("aggregate_name", ks, name);
    let mut rows =
        maybe(s, &format!("select aggregate_name, argument_types, state_func, state_type, final_func, initcond from system_schema.aggregates{w}"), &p).await?;
    rows.sort_by_key(|r| (col(r, 0), col(r, 1)));
    Ok(rows
        .iter()
        .map(|r| {
            let mut stmt = format!(
                "CREATE AGGREGATE {}.{} ({})\n    SFUNC {}\n    STYPE {}",
                q(ks),
                q(&col(r, 0)),
                strings(&col(r, 1)).join(", "),
                q(&col(r, 2)),
                col(r, 3)
            );
            if !col(r, 4).is_empty() {
                stmt.push_str(&format!("\n    FINALFUNC {}", q(&col(r, 4))));
            }
            // initcond is kept as the CQL literal it was written as
            if !col(r, 5).is_empty() {
                stmt.push_str(&format!("\n    INITCOND {}", col(r, 5)));
            }
            stmt.push(';');
            stmt
        })
        .collect())
}

/// CREATE KEYSPACE ks WITH replication = {…} AND durable_writes = …;
async fn keyspace(s: &Session, ks: &str) -> Result<Option<String>, String> {
    let rows = query_rows(s, "select replication, durable_writes from system_schema.keyspaces where keyspace_name = ?", &[ks]).await?;
    Ok(rows.first().map(|r| {
        let repl = match serde_json::from_str::<Value>(&col(r, 0)) {
            Ok(Value::Object(m)) => cql_map(&m),
            _ => "{}".into(),
        };
        let durable = if col(r, 1).is_empty() { "true".into() } else { col(r, 1) };
        format!("CREATE KEYSPACE {} WITH replication = {repl} AND durable_writes = {durable};", q(ks))
    }))
}

/// A keyspace's DDL: Keyspace, Types, Tables (each with its indexes), Materialized views, Functions, Aggregates
async fn script(s: &Session, conn: &Conn, ks: &str) -> Result<Ddl, String> {
    let Some(made) = keyspace(s, ks).await? else { return Err(format!("There's no keyspace {ks}.")) };
    let mut cols = columns(s, ks, None).await?;
    let (tabs, index_views) = tables(s, ks, None, &mut cols).await?;
    let mut out = Script::new(&[format!("{} / {ks}", conn.name)]);
    out.part("Keyspace", &[made]);
    out.part("Types", &types(s, ks).await?);
    out.part("Tables", &tabs);
    out.part("Materialized views", &views(s, ks, None, &index_views, &mut cols).await?);
    out.part("Functions", &functions(s, ks, None).await?);
    out.part("Aggregates", &aggregates(s, ks, None).await?);
    Ok(out.finish(SOURCE))
}

/// The DDL of a table (its indexes after it) or materialized view, a function or aggregate (every overload), or a
/// keyspace (a database is its keyspace)
pub(super) async fn ddl(state: &DbState, conn: &Conn, ks: &str, target: &DdlTarget) -> Result<Ddl, String> {
    if matches!(ks, "system_views" | "system_virtual_schema") {
        return Err("Cassandra makes the virtual keyspaces' tables itself, so they have no DDL.".into());
    }
    let o = state.open::<COpen>(conn, "").await?;
    let s = o.any().await?;
    match target {
        DdlTarget::Table { name } | DdlTarget::View { name } => {
            let mut cols = columns(&s, ks, Some(name)).await?;
            let (mut found, _) = tables(&s, ks, Some(name), &mut cols).await?;
            if found.is_empty() {
                found = views(&s, ks, Some(name), &HashSet::new(), &mut cols).await?;
            }
            if found.is_empty() {
                return Err(format!("There's no table {name} in {ks}."));
            }
            Ok(one(&found, SOURCE))
        }
        DdlTarget::Routine { name } => {
            let mut found = functions(&s, ks, Some(name)).await?;
            found.extend(aggregates(&s, ks, Some(name)).await?);
            if found.is_empty() {
                return Err(format!("There's no function or aggregate {name} in {ks}."));
            }
            Ok(one(&found, SOURCE))
        }
        DdlTarget::Schema | DdlTarget::Database => script(&s, conn, ks).await,
    }
}

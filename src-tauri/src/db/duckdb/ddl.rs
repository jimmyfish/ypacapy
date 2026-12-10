//! DDL (T28) for DuckDB: the sql DuckDB keeps for each table, view, index and sequence, as its catalog has it; enums
//! and macros, which keep none, written out from duckdb_types() and duckdb_functions(). Catalog reads only.
//! DuckDB can't add a foreign key with ALTER, so foreign keys stay in their table's CREATE: a table comes after the
//! tables it points at.

use std::collections::{HashMap, HashSet};

use serde_json::Value;

use super::*;
use crate::db::ddl::{one, with_semicolon, Script};

const SOURCE: &str = "As DuckDB keeps it in its catalog.";

/// A name as DuckDB's SQL takes it: as it is when it's plain lowercase, double-quoted otherwise
fn q(s: &str) -> String {
    let plain = s.starts_with(|c: char| c.is_ascii_lowercase() || c == '_') && s.chars().all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
    if plain {
        s.to_string()
    } else {
        Engine::Duckdb.quote_ident(s)
    }
}

/// A text as a string literal
fn lit(s: &str) -> String {
    format!("'{}'", s.replace('\'', "''"))
}

/// `and schema_name = $1 [and {name_col} = $2]` and the values it binds; nothing for the whole file
fn narrow<'a>(name_col: &str, schema: Option<&'a str>, name: Option<&'a str>) -> (String, Vec<&'a str>) {
    let (mut f, mut p) = (String::new(), vec![]);
    if let Some(s) = schema {
        p.push(s);
        f.push_str(&format!(" and schema_name = ${}", p.len()));
    }
    if let Some(n) = name {
        p.push(n);
        f.push_str(&format!(" and {name_col} = ${}", p.len()));
    }
    (f, p)
}

/// One catalog object and the statement that makes it
struct Obj {
    schema: String,
    name: String,
    sql: String,
}

fn objs(rows: TextRows) -> Vec<Obj> {
    rows.iter().map(|r| Obj { schema: col(r, 0), name: col(r, 1), sql: with_semicolon(&col(r, 2)) }).collect()
}

async fn tables(o: &DkOpen, schema: Option<&str>, name: Option<&str>) -> Result<Vec<Obj>, String> {
    let (f, p) = narrow("table_name", schema, name);
    let sql = format!("select schema_name, table_name, sql from duckdb_tables() where database_name = current_database() and not internal and not temporary{f} order by schema_name, table_name");
    Ok(objs(o.rows(&sql, &p).await?))
}

/// The CREATE INDEX statements, by their table (`name` is the table's); a key's own index has no sql and stays out
async fn indexes(o: &DkOpen, schema: Option<&str>, table: Option<&str>) -> Result<Vec<Obj>, String> {
    let (f, p) = narrow("table_name", schema, table);
    let sql = format!("select schema_name, table_name, sql from duckdb_indexes() where database_name = current_database() and sql is not null{f} order by schema_name, table_name, index_name");
    Ok(objs(o.rows(&sql, &p).await?))
}

/// Views in the order they were made (by oid), so one built on another comes after it
async fn views(o: &DkOpen, schema: Option<&str>, name: Option<&str>) -> Result<Vec<Obj>, String> {
    let (f, p) = narrow("view_name", schema, name);
    let sql = format!("select schema_name, view_name, sql from duckdb_views() where database_name = current_database() and not internal and not temporary{f} order by view_oid");
    Ok(objs(o.rows(&sql, &p).await?))
}

async fn sequences(o: &DkOpen, schema: Option<&str>) -> Result<Vec<Obj>, String> {
    let (f, p) = narrow("", schema, None);
    let sql = format!("select schema_name, sequence_name, sql from duckdb_sequences() where database_name = current_database() and not temporary{f} order by schema_name, sequence_name");
    Ok(objs(o.rows(&sql, &p).await?))
}

/// CREATE TYPE s.t AS ENUM ('a', 'b'), labels in their order
async fn enums(o: &DkOpen, schema: Option<&str>) -> Result<Vec<String>, String> {
    let (f, p) = narrow("", schema, None);
    let sql = format!(
        "select schema_name, type_name, to_json(labels)::varchar from duckdb_types() where database_name = current_database() and logical_type = 'ENUM' and not internal{f} order by schema_name, type_name"
    );
    let rows = o.rows(&sql, &p).await?;
    Ok(rows
        .iter()
        .map(|r| {
            let labels: Vec<String> = serde_json::from_str(&col(r, 2)).unwrap_or_default();
            let labels: Vec<String> = labels.iter().map(|l| lit(l)).collect();
            format!("CREATE TYPE {}.{} AS ENUM ({});", q(&col(r, 0)), q(&col(r, 1)), labels.join(", "))
        })
        .collect())
}

/// CREATE MACRO s.name(a, b INTEGER) AS …, one statement per macro with each overload after a comma. A table macro's
/// body goes AS TABLE. duckdb_functions() doesn't give a parameter's default, so a defaulted one comes out plain.
async fn macros(o: &DkOpen, schema: Option<&str>, name: Option<&str>) -> Result<Vec<String>, String> {
    let (f, p) = narrow("function_name", schema, name);
    let sql = format!(
        "select schema_name, function_name, function_type, to_json(parameters)::varchar, to_json(parameter_types)::varchar, macro_definition \
         from duckdb_functions() where database_name = current_database() and not internal and function_type in ('macro', 'table_macro'){f} order by function_oid"
    );
    let rows = o.rows(&sql, &p).await?;
    // the overloads of one macro come as rows of their own: gathered under it, in the order they came
    let mut order: Vec<(String, String)> = vec![];
    let mut bodies: HashMap<(String, String), Vec<String>> = HashMap::new();
    for r in &rows {
        let names: Vec<String> = serde_json::from_str(&col(r, 3)).unwrap_or_default();
        let types: Vec<Value> = serde_json::from_str(&col(r, 4)).unwrap_or_default();
        let params: Vec<String> = names
            .iter()
            .enumerate()
            .map(|(i, n)| match types.get(i).and_then(Value::as_str) {
                Some(t) => format!("{} {t}", q(n)),
                None => q(n),
            })
            .collect();
        let table = if col(r, 2) == "table_macro" { "TABLE " } else { "" };
        let key = (col(r, 0), col(r, 1));
        if !bodies.contains_key(&key) {
            order.push(key.clone());
        }
        bodies.entry(key).or_default().push(format!("({}) AS {table}{}", params.join(", "), col(r, 5)));
    }
    Ok(order
        .into_iter()
        .map(|k| {
            let b = bodies.remove(&k).unwrap_or_default();
            format!("CREATE MACRO {}.{}{};", q(&k.0), q(&k.1), b.join(",\n    "))
        })
        .collect())
}

/// The tables in an order DuckDB can make them in: each after the ones its foreign keys point at (DuckDB names
/// the referenced table only, so it's looked for in the same schema). The tables caught in a loop keep their order
/// at the end and come back too, for the head line.
async fn referenced_first(o: &DkOpen, schema: Option<&str>, tables: Vec<Obj>) -> Result<(Vec<Obj>, Vec<String>), String> {
    let (f, p) = narrow("", schema, None);
    let sql = format!(
        "select schema_name, table_name, referenced_table from duckdb_constraints() where database_name = current_database() and constraint_type = 'FOREIGN KEY'{f}"
    );
    let rows = o.rows(&sql, &p).await?;
    let key = |s: &str, t: &str| format!("{s}\0{t}");
    let mut needs: HashMap<String, HashSet<String>> = HashMap::new();
    for r in &rows {
        let (s, t, to) = (col(r, 0), col(r, 1), col(r, 2));
        if t != to {
            needs.entry(key(&s, &t)).or_default().insert(key(&s, &to));
        }
    }
    let known: HashSet<String> = tables.iter().map(|t| key(&t.schema, &t.name)).collect();
    let mut placed: HashSet<String> = HashSet::new();
    let (mut out, mut left) = (vec![], tables);
    loop {
        let before = left.len();
        let (ready, rest): (Vec<Obj>, Vec<Obj>) = left.into_iter().partition(|t| {
            needs.get(&key(&t.schema, &t.name)).is_none_or(|n| n.iter().all(|d| placed.contains(d) || !known.contains(d)))
        });
        placed.extend(ready.iter().map(|t| key(&t.schema, &t.name)));
        out.extend(ready);
        left = rest;
        if left.is_empty() || left.len() == before {
            break;
        }
    }
    let looped = left.iter().map(|t| t.name.clone()).collect();
    out.extend(left);
    Ok((out, looped))
}

/// A schema's DDL, or every schema's (`schema` None): Types, Sequences, Tables (each with its indexes after it),
/// Views, Macros; the whole file starts with its schemas
async fn script(o: &DkOpen, conn: &Conn, schema: Option<&str>) -> Result<Ddl, String> {
    let mut head = vec![];
    let mut made = vec![];
    match schema {
        Some(s) => head.push(format!("{} / {s}", conn.name)),
        None => {
            let all = first_col(
                o.rows(
                    "select schema_name from duckdb_schemas() where database_name = current_database() and schema_name not in ('information_schema', 'pg_catalog') order by schema_name <> 'main', schema_name",
                    &[],
                )
                .await?,
            );
            head.push(format!("{}, schemas {}", conn.name, all.join(", ")));
            made = all.iter().filter(|s| *s != "main").map(|s| format!("CREATE SCHEMA {};", q(s))).collect();
        }
    }
    let types = enums(o, schema).await?;
    let seqs: Vec<String> = sequences(o, schema).await?.into_iter().map(|s| s.sql).collect();
    let (tabs, looped) = referenced_first(o, schema, tables(o, schema, None).await?).await?;
    let mut idx: HashMap<(String, String), Vec<String>> = HashMap::new();
    for i in indexes(o, schema, None).await? {
        idx.entry((i.schema, i.name)).or_default().push(i.sql);
    }
    // a table and its indexes go as one statement, so the script keeps them together
    let tabs: Vec<String> = tabs
        .into_iter()
        .map(|t| {
            let mut s = t.sql;
            for i in idx.remove(&(t.schema, t.name)).unwrap_or_default() {
                s.push('\n');
                s.push_str(&i);
            }
            s
        })
        .collect();
    let vs: Vec<String> = views(o, schema, None).await?.into_iter().map(|v| v.sql).collect();
    let ms = macros(o, schema, None).await?;
    if !looped.is_empty() {
        head.push(format!("{} point at each other in a loop, so they're in name order: DuckDB can't add a foreign key afterwards.", looped.join(", ")));
    }
    let mut out = Script::new(&head);
    out.part("Schemas", &made);
    out.part("Types", &types);
    out.part("Sequences", &seqs);
    out.part("Tables", &tabs);
    out.part("Views", &vs);
    out.part("Macros", &ms);
    if out.is_empty() {
        return Err(match schema {
            Some(s) => format!("There's nothing in {s} yet."),
            None => "There's nothing in this file yet.".into(),
        });
    }
    Ok(out.finish(SOURCE))
}

/// The DDL of a table (its indexes after it; a view the tree lists with the tables is its view), a view, a macro, a
/// schema or the whole file
pub(super) async fn ddl(state: &DbState, conn: &Conn, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let o = state.open::<DkOpen>(conn, "").await?;
    let s = Some(schema);
    match target {
        DdlTarget::Table { name } => {
            let mut stmts: Vec<String> = tables(&o, s, Some(name)).await?.into_iter().map(|t| t.sql).collect();
            if stmts.is_empty() {
                stmts = views(&o, s, Some(name)).await?.into_iter().map(|v| v.sql).collect();
                if stmts.is_empty() {
                    return Err(format!("There's no table {name} in {schema}."));
                }
            } else {
                stmts.extend(indexes(&o, s, Some(name)).await?.into_iter().map(|i| i.sql));
            }
            Ok(one(&stmts, SOURCE))
        }
        DdlTarget::View { name } => {
            let v: Vec<String> = views(&o, s, Some(name)).await?.into_iter().map(|v| v.sql).collect();
            if v.is_empty() {
                return Err(format!("There's no view {name} in {schema}."));
            }
            Ok(one(&v, SOURCE))
        }
        DdlTarget::Routine { name } => {
            let m = macros(&o, s, Some(name)).await?;
            if m.is_empty() {
                return Err(format!("There's no macro {name} in {schema}."));
            }
            Ok(one(&m, SOURCE))
        }
        DdlTarget::Schema => script(&o, conn, s).await,
        DdlTarget::Database => script(&o, conn, None).await,
    }
}

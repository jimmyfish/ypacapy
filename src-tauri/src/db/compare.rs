//! Schema compare (T34): one schema's structure read off the catalog, so the app can lay two of them side by side and
//! write the script that makes one match the other. Rust only reads; comparing and writing the script is the app's
//! (src/lib/compare.ts), where the column editor's ALTERs already live.
//!
//! Generic over the driver: the tree's list, then each table's info and DDL, each view's and routine's DDL, through
//! the same reads Show DDL and the table tab use. Only the enums are the engine's own (the PostgreSQL family's
//! pg_enum), as no other read lists them. Catalog only, never a row, and only when the person asks (Compare, Refresh).

use futures_util::stream::{self, StreamExt, TryStreamExt};
use serde::Serialize;

use super::*;

/// How many objects are read at once: enough that a schema of a few hundred tables doesn't crawl, few enough that
/// one Compare doesn't take every connection of the pool (the tree and a running query still get theirs)
const READS: usize = 4;

/// One schema as Compare reads it, every list in name order
#[derive(Serialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SchemaSnapshot {
    /// what the tree lists with the tables, views left out: tables, foreign tables, dictionaries…
    pub(in crate::db) tables: Vec<SnapTable>,
    /// views and materialized views
    pub(in crate::db) views: Vec<SnapObject>,
    /// functions, procedures and packages, by name: one entry covers every overload
    pub(in crate::db) routines: Vec<SnapObject>,
    /// PostgreSQL, Supabase and CockroachDB only; empty elsewhere
    pub(in crate::db) enums: Vec<SnapEnum>,
}

/// One table: what the column editor reads, and the DDL Show DDL gives
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SnapTable {
    pub(in crate::db) name: String,
    /// the tree's kind: table, foreign, dictionary…
    pub(in crate::db) kind: String,
    pub(in crate::db) info: TableInfo,
    /// Show DDL's text, the heading comment that names the connection left out (it would differ on every pair)
    pub(in crate::db) ddl: String,
}

/// A view or a routine: its DDL is all Compare looks at
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SnapObject {
    pub(in crate::db) name: String,
    /// Show DDL's text, the heading comment that names the connection left out
    pub(in crate::db) ddl: String,
}

/// An enum type and its values
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SnapEnum {
    /// as the DDL names it: schema-qualified and quoted where it needs to be (public.order_status)
    pub(in crate::db) name: String,
    /// in declared order (enumsortorder): an added value's place is part of the type
    pub(in crate::db) values: Vec<String>,
}

/// What a snapshot reads, from the tree's list: tables and views apart, each with its tree kind, and routines by name
#[derive(Debug, Default, PartialEq)]
pub(in crate::db) struct Plan {
    /// (name, tree kind), name order
    pub(in crate::db) tables: Vec<(String, String)>,
    /// (name, tree kind: view or matview), name order
    pub(in crate::db) views: Vec<(String, String)>,
    /// functions, procedures and packages together, name order, each name once (overloads share one DDL read)
    pub(in crate::db) routines: Vec<String>,
}

/// Split the tree's list into what Compare reads. A view or materialized view goes with the views whatever group the
/// tree shows it in; everything else the tree lists with the tables (foreign tables, dictionaries) is a table.
pub(in crate::db) fn plan(objs: &SchemaObjects) -> Plan {
    let (mut views, mut tables): (Vec<_>, Vec<_>) =
        objs.tables.iter().map(|t| (t.name.clone(), t.kind.clone())).partition(|(_, k)| k == "view" || k == "matview");
    tables.sort();
    views.sort();
    let mut routines: Vec<String> = objs.functions.iter().chain(objs.procedures.iter().flatten()).chain(objs.packages.iter().flatten()).cloned().collect();
    routines.sort();
    routines.dedup();
    Plan { tables, views, routines }
}

/// Show DDL's text without the comment lines before its first statement: they name the connection and database
/// ("-- shop_prod / shop / public.orders"), which would make every object differ from its twin
pub(in crate::db) fn ddl_body(text: &str) -> String {
    let body: Vec<&str> = text.lines().skip_while(|l| l.trim_start().starts_with("--") || l.trim().is_empty()).collect();
    if body.is_empty() {
        return String::new();
    }
    let mut out = body.join("\n");
    out.push('\n');
    out
}

/// One object to read
enum Job {
    Table(String, String),
    View(String, String),
    Routine(String),
}

/// What reading it gave
enum Got {
    Table(SnapTable),
    View(SnapObject),
    Routine(SnapObject),
}

/// One schema's snapshot: the tree's list, then every object READS at a time. One object that doesn't read fails the
/// whole snapshot: a compare that silently skipped a table would write a script that drops or recreates it.
pub(in crate::db) async fn snapshot(state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaSnapshot, String> {
    let d = driver(conn.engine);
    let enums_fut = async {
        match conn.engine {
            Engine::Postgres | Engine::Supabase | Engine::Cockroach => pg_enums(state, conn, database, schema).await,
            _ => Ok(vec![]),
        }
    };
    let (objs, enums) = tokio::try_join!(d.schema_objects(state, conn, database, schema), enums_fut)?;
    let plan = plan(&objs);
    let jobs = plan
        .tables
        .into_iter()
        .map(|(n, k)| Job::Table(n, k))
        .chain(plan.views.into_iter().map(|(n, k)| Job::View(n, k)))
        .chain(plan.routines.into_iter().map(Job::Routine));
    let got: Vec<Got> = stream::iter(jobs).map(|job| read(state, conn, database, schema, job)).buffer_unordered(READS).try_collect().await?;
    let mut snap = SchemaSnapshot { enums, ..Default::default() };
    for g in got {
        match g {
            Got::Table(t) => snap.tables.push(t),
            Got::View(v) => snap.views.push(v),
            Got::Routine(r) => snap.routines.push(r),
        }
    }
    // the reads finish in any order
    snap.tables.sort_by(|a, b| a.name.cmp(&b.name));
    snap.views.sort_by(|a, b| a.name.cmp(&b.name));
    snap.routines.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(snap)
}

/// One object's reads, through the same driver calls as the table tab and Show DDL
async fn read(state: &DbState, conn: &Conn, database: &str, schema: &str, job: Job) -> Result<Got, String> {
    let d = driver(conn.engine);
    let failed = |name: &str, e: String| format!("Couldn't read {name}: {e}");
    let read_ddl = |target: DdlTarget| async move { d.ddl(state, conn, database, schema, &target).await.map(|x| ddl_body(&x.text)) };
    Ok(match job {
        Job::Table(name, kind) => {
            let (info, ddl) = tokio::try_join!(
                d.table_info(state, conn, database, schema, &name),
                read_ddl(DdlTarget::Table { name: name.clone() }),
            )
            .map_err(|e| failed(&name, e))?;
            Got::Table(SnapTable { name, kind, info, ddl })
        }
        Job::View(name, kind) => {
            // a materialized view's DDL is Show DDL's table read on every engine that has one (Oracle's view read
            // looks at plain views only)
            let target = if kind == "matview" { DdlTarget::Table { name: name.clone() } } else { DdlTarget::View { name: name.clone() } };
            let ddl = read_ddl(target).await.map_err(|e| failed(&name, e))?;
            Got::View(SnapObject { name, ddl })
        }
        Job::Routine(name) => {
            let ddl = read_ddl(DdlTarget::Routine { name: name.clone() }).await.map_err(|e| failed(&name, e))?;
            Got::Routine(SnapObject { name, ddl })
        }
    })
}

/// The PostgreSQL family's enums of one schema, values in declared order. CockroachDB answers pg_type and pg_enum too.
const PG_ENUMS: &str = "select quote_ident(n.nspname) || '.' || quote_ident(t.typname), \
     (select json_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = t.oid)::text \
     from pg_type t join pg_namespace n on n.oid = t.typnamespace \
     where n.nspname = $1 and t.typtype = 'e' order by t.typname";

async fn pg_enums(state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<Vec<SnapEnum>, String> {
    let open = state.open::<Open>(conn, database).await?;
    let rows = catalog(&open.pool, PG_ENUMS, &[schema]).await.map_err(|e| format!("Couldn't read the enums: {}", err_text(&e)))?;
    let mut enums: Vec<SnapEnum> = rows.iter().map(|r| SnapEnum { name: col(r, 0), values: serde_json::from_str(&col(r, 1)).unwrap_or_default() }).collect();
    enums.sort_by(|a, b| a.name.cmp(&b.name));
    Ok(enums)
}

#[cfg(test)]
#[path = "compare_tests.rs"]
mod tests;

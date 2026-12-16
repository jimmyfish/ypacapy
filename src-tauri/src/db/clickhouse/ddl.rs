//! DDL (T28) for ClickHouse: system.tables' create_table_query, the statement as ClickHouse keeps it (one line, as
//! it gives it), for tables, views, materialized views and dictionaries; system.functions' create_query for the
//! person's own SQL functions. A database is the schema. Catalog reads only.

use super::*;
use crate::db::ddl::{one, with_semicolon, Script};

const SOURCE: &str = "As ClickHouse keeps it in system.tables.";

/// The database's tables, views, materialized views and dictionaries, by name, each as engine and create; a
/// materialized view's own `.inner.` / `.inner_id.` table is left out (its CREATE makes it)
async fn creates(o: &CHOpen, db: &str, name: Option<&str>) -> Result<Vec<(String, String)>, String> {
    let mut p = vec![("db", db)];
    let mut sql =
        "select engine, create_table_query from system.tables where database = {db:String} and not is_temporary and not startsWith(name, '.inner')".to_string();
    if let Some(n) = name {
        p.push(("t", n));
        sql.push_str(" and name = {t:String}");
    }
    sql.push_str(" order by name");
    let rows = o.rows(&sql, &p).await?;
    Ok(rows.iter().filter(|r| !col(r, 1).is_empty()).map(|r| (col(r, 0), with_semicolon(&col(r, 1)))).collect())
}

/// A database's DDL: tables first, then dictionaries and views, and materialized views last as they read tables
async fn script(o: &CHOpen, conn: &Conn, db: &str) -> Result<Ddl, String> {
    let (mut tables, mut dicts, mut views, mut matviews) = (vec![], vec![], vec![], vec![]);
    for (engine, create) in creates(o, db, None).await? {
        match engine.as_str() {
            "Dictionary" => dicts.push(create),
            "View" | "LiveView" | "WindowView" => views.push(create),
            "MaterializedView" => matviews.push(create),
            _ => tables.push(create),
        }
    }
    let mut out = Script::new(&[format!("{} / {db}", conn.name)]);
    out.part("Tables", &tables);
    out.part("Dictionaries", &dicts);
    out.part("Views", &views);
    out.part("Materialized views", &matviews);
    if out.is_empty() {
        return Err(format!("There's nothing in {db} yet."));
    }
    Ok(out.finish(SOURCE))
}

/// The DDL of a table, view, materialized view or dictionary, a SQL function (the server's, whichever database
/// asks), or a database
pub(super) async fn ddl(state: &DbState, conn: &Conn, db: &str, target: &DdlTarget) -> Result<Ddl, String> {
    let o = state.open::<CHOpen>(conn, "").await?;
    match target {
        DdlTarget::Table { name } | DdlTarget::View { name } => {
            let found: Vec<String> = creates(&o, db, Some(name)).await?.into_iter().map(|(_, c)| c).collect();
            if found.is_empty() {
                return Err(format!("There's no table {name} in {db}."));
            }
            Ok(one(&found, SOURCE))
        }
        DdlTarget::Routine { name } => {
            // origin and create_query came in ClickHouse 22.x: before them, no SQL functions to show
            let rows = unless_missing(
                o.rows("select create_query from system.functions where origin = 'SQLUserDefined' and name = {f:String}", &[("f", name)]).await,
            )?;
            let found: Vec<String> = rows.iter().map(|r| with_semicolon(&col(r, 0))).filter(|c| c != ";").collect();
            if found.is_empty() {
                return Err(format!("There's no SQL function {name} on this server."));
            }
            Ok(one(&found, "As ClickHouse keeps it in system.functions."))
        }
        DdlTarget::Schema | DdlTarget::Database => script(&o, conn, db).await,
    }
}

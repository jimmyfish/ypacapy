//! Explain (T30): the plan of the one statement at the cursor, in the query tab's Plan view. Plain EXPLAIN only plans:
//! nothing runs, no rows are read. Run with ANALYZE runs the statement to time each step, so a write's ANALYZE goes
//! inside a transaction rolled back after, where the engine can roll it back. Either way it is a run like ⌘↵'s: the
//! driver's own run, so the guard, Cancel, the statement timeout and History work as they do there.
//!
//! What the guard reads is the text sent. sqlparser reads `EXPLAIN (ANALYZE, …)` as a plan only and can't parse
//! MariaDB's `ANALYZE FORMAT=JSON`, so where that reading misses the statement's writes, Explain asks about the
//! statement itself first (`explain_in`): one ask either way, never two.

use std::ops::ControlFlow;

use serde::{Deserialize, Serialize};
use sqlparser::dialect::MySqlDialect;
use sqlparser::parser::Parser;

use super::*;
use crate::guard::{Classified, Kind};

/// The one statement Explain plans, from the query tab
#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ExplainRequest {
    pub(in crate::db) run_id: String,
    pub(in crate::db) conn_id: String,
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) database: Option<String>,
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) schema: Option<String>,
    /// the statement at the cursor (or the selection), as written
    pub(in crate::db) sql: String,
    pub(in crate::db) analyze: bool,
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) approval: Option<Approval>,
}

/// How the plan's rows read, for the frontend's parser (src/lib/plan.ts)
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub enum PlanForm {
    /// one cell of JSON: `[{"Plan": {…}, "Planning Time", "Execution Time"}]` (PostgreSQL, Supabase)
    PgJson,
    /// rows of tree text in one column (CockroachDB has no FORMAT JSON)
    CrdbText,
    /// one cell of `-> …` tree text (MySQL's FORMAT=TREE, and what its ANALYZE gives)
    MysqlTree,
    /// one cell of JSON with a query_block (MariaDB has no TREE)
    MariaJson,
    /// EXPLAIN QUERY PLAN's rows: id, parent, notused, detail
    SqliteEqp,
    /// the explain_value cell of DuckDB's JSON renderer
    DuckJson,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct ExplainOutcome {
    /// the run's outcome as run_query gives it: done (the plan's rows), error, or ask (the guard wants approval)
    pub outcome: RunOutcome,
    /// the exact text sent, the BEGIN/ROLLBACK wrap included (the ask shows it)
    pub sent: String,
    /// ANALYZE of a write ran (or will run, once approved) inside a transaction rolled back after
    pub rolled_back: bool,
    pub form: PlanForm,
}

/// The kinds a plan can be made of: a query's, and the DML each engine has (CockroachDB's UPSERT is an INSERT to the
/// guard). DDL is left out on purpose: MySQL commits before it, so no wrap could take it back.
const DML: &[Kind] = &[Kind::Insert, Kind::Update, Kind::Delete, Kind::Replace, Kind::Merge];

/// The statement's first word, upper case ("" when it opens with something else, a parenthesis)
fn first_word(stmt: &str, c: &Classified) -> String {
    let from = c.cuts.first().map_or(0, |cut| cut.first);
    stmt[from..].chars().take_while(|ch| ch.is_alphanumeric() || *ch == '_').collect::<String>().to_uppercase()
}

/// The engine's EXPLAIN of `stmt` (its trailing semicolons and whitespace dropped), and how its rows read
pub(in crate::db) fn explain_sql(engine: Engine, stmt: &str, analyze: bool) -> Result<(String, PlanForm), String> {
    use Engine::*;
    if !matches!(engine, Postgres | Supabase | Cockroach | Mysql | Mariadb | Sqlite | Duckdb) {
        return Err("Plans are for PostgreSQL, Supabase, CockroachDB, MySQL, MariaDB, SQLite and DuckDB".into());
    }
    let c = guard::classify(stmt, engine);
    let Some(st) = c.stmts.first().filter(|_| !c.cuts.is_empty()) else { return Err("There's nothing to plan".into()) };
    if c.cuts.len() > 1 {
        return Err("Explain plans one statement at a time. Select just the one".into());
    }
    let word = first_word(stmt, &c);
    // MariaDB's ANALYZE is its EXPLAIN ANALYZE
    if word == "EXPLAIN" || (engine == Mariadb && word == "ANALYZE") {
        return Err("It's already an EXPLAIN. Run it to see its text.".into());
    }
    if analyze && engine == Sqlite {
        return Err("SQLite has no EXPLAIN ANALYZE".into());
    }
    let dml = !st.kinds.is_empty() && st.kinds.iter().all(|k| DML.contains(k));
    // COPY and LOAD DATA load rows (INSERT to the guard), but no engine here plans them
    let plannable = (dml || (st.query.is_some() && st.kinds.is_empty())) && !c.unreadable && !matches!(word.as_str(), "COPY" | "LOAD" | "IMPORT");
    if !plannable {
        return Err(match word.as_str() {
            "" => "There's no plan for this statement".into(),
            w => format!("There's no plan for {w}"),
        });
    }
    // the statement up to its own end: a trailing semicolon or comment would end the EXPLAIN (or hide the wrap's `;`)
    let body = stmt.get(..c.end).unwrap_or(stmt).trim();
    Ok(match (engine, analyze) {
        (Postgres | Supabase, false) => (format!("EXPLAIN (FORMAT JSON) {body}"), PlanForm::PgJson),
        (Postgres | Supabase, true) => (format!("EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) {body}"), PlanForm::PgJson),
        (Cockroach, false) => (format!("EXPLAIN {body}"), PlanForm::CrdbText),
        (Cockroach, true) => (format!("EXPLAIN ANALYZE {body}"), PlanForm::CrdbText),
        (Mysql, false) => (format!("EXPLAIN FORMAT=TREE {body}"), PlanForm::MysqlTree),
        (Mysql, true) => (format!("EXPLAIN ANALYZE {body}"), PlanForm::MysqlTree),
        (Mariadb, false) => (format!("EXPLAIN FORMAT=JSON {body}"), PlanForm::MariaJson),
        (Mariadb, true) => (format!("ANALYZE FORMAT=JSON {body}"), PlanForm::MariaJson),
        (Sqlite, _) => (format!("EXPLAIN QUERY PLAN {body}"), PlanForm::SqliteEqp),
        (Duckdb, false) => (format!("EXPLAIN (FORMAT JSON) {body}"), PlanForm::DuckJson),
        (Duckdb, true) => (format!("EXPLAIN (ANALYZE, FORMAT JSON) {body}"), PlanForm::DuckJson),
        _ => unreachable!("checked above"),
    })
}

/// `explain` inside a transaction rolled back after: BEGIN/ROLLBACK, START TRANSACTION/ROLLBACK on MySQL and MariaDB
/// (their BEGIN can open a stored program's block). A statement that fails inside it can't leave the session in the
/// transaction: a failed or stopped run closes its connection (pools/run.rs), and DuckDB's run has a session of its own.
pub(in crate::db) fn wrap_rollback(engine: Engine, explain: &str) -> String {
    let begin = if engine.my() { "START TRANSACTION" } else { "BEGIN" };
    format!("{begin};\n{explain};\nROLLBACK;")
}

/// A MySQL/MariaDB table engine (information_schema.TABLES.ENGINE, any case) that can roll back
pub(in crate::db) fn transactional(table_engine: &str) -> bool {
    matches!(table_engine.trim().to_ascii_lowercase().as_str(), "innodb" | "ndb" | "ndbcluster" | "tokudb" | "rocksdb")
}

/// Every table `stmt` names, (database, table), as MySQL's dialect parses it; None when it doesn't parse
fn tables_named(stmt: &str) -> Option<Vec<(Option<String>, String)>> {
    let parsed = Parser::parse_sql(&MySqlDialect {}, stmt).ok()?;
    let mut out = vec![];
    let _ = sqlparser::ast::visit_relations(&parsed, |name| {
        let parts: Vec<String> = name.0.iter().filter_map(|p| p.as_ident()).map(|i| i.value.clone()).collect();
        if let [.., db, table] = parts.as_slice() {
            out.push((Some(db.clone()), table.clone()));
        } else if let [table] = parts.as_slice() {
            out.push((None, table.clone()));
        }
        ControlFlow::<()>::Continue(())
    });
    out.sort();
    out.dedup();
    Some(out)
}

/// Whether every table a MySQL/MariaDB write names can roll back, by its ENGINE in information_schema (a catalog read
/// on the run's pool; unqualified names are the run's database). A view (no ENGINE), a statement that doesn't parse or
/// a read that fails counts as one that can't: the run then goes unwrapped, and the ask says it's for real.
async fn my_rolls_back(db: &DbState, conn: &Conn, database: &str, stmt: &str) -> bool {
    let Some(names) = tables_named(stmt) else { return false };
    if names.is_empty() {
        return true;
    }
    let Ok(open) = db.open::<Open>(conn, database).await else { return false };
    let mut binds: Vec<&str> = vec![];
    let mut each = vec![];
    for (schema, table) in &names {
        match schema {
            Some(s) => {
                each.push("(table_schema = ? and table_name = ?)");
                binds.push(s);
            }
            None => each.push("(table_schema = database() and table_name = ?)"),
        }
        binds.push(table);
    }
    let sql = format!("select engine from information_schema.tables where {}", each.join(" or "));
    match console::again("Explain · table engines", catalog(&open.pool, &sql, &binds)).await {
        Ok(rows) => rows.iter().all(|r| r.first().cloned().flatten().is_some_and(|e| transactional(&e))),
        Err(_) => false,
    }
}

/// The engine whose EXPLAIN the server speaks: a MySQL connection's server can be MariaDB (its dialect says so once
/// the pool is open). The connection's own when it doesn't open; the run then says why.
async fn plan_engine(db: &DbState, conn: &Conn, database: &str) -> Engine {
    if conn.engine != Engine::Mysql {
        return conn.engine;
    }
    db.open::<Open>(conn, database).await.map_or(conn.engine, |o| o.dialect.engine)
}

/// Plans the statement at the cursor: EXPLAIN, or with `analyze` EXPLAIN ANALYZE, which runs it (a write rolled back
/// after where it can be). Err: there's nothing to plan, in words the Plan tab shows as its title; nothing was sent.
#[tauri::command]
pub async fn explain_query(
    req: ExplainRequest,
    state: State<'_, DbState>,
    settings: State<'_, SettingsState>,
    guard_state: State<'_, GuardState>,
    store: State<'_, LocalStore>,
) -> Result<ExplainOutcome, String> {
    let conn = conns::find(&req.conn_id)?;
    let cx = Ctx { db: &state, settings: &settings, guard: &guard_state, store: &store };
    let id = req.conn_id.clone();
    console::scope(&id, Who::You, "Explain", explain_in(req, conn, cx)).await
}

async fn explain_in(req: ExplainRequest, conn: Conn, cx: Ctx<'_>) -> Result<ExplainOutcome, String> {
    let ExplainRequest { run_id, conn_id, database, schema, sql, analyze, approval } = req;
    let key = database.clone().unwrap_or_default();
    let engine = plan_engine(cx.db, &conn, &key).await;
    let (explain, form) = explain_sql(engine, &sql, analyze)?;
    // the statement as the guard reads it when it's typed: what ANALYZE runs
    let stmt = guard::classify(&sql, engine);
    let writes = analyze && !stmt.kinds.is_empty();
    let rolled_back = writes && (!engine.my() || my_rolls_back(cx.db, &conn, &key, &sql).await);
    // the run's guard reads what's sent: EXPLAIN ANALYZE (and MariaDB's ANALYZE) of a write asks about the write
    let sent = if rolled_back { wrap_rollback(engine, &explain) } else { explain };
    let run = RunRequest {
        run_id,
        conn_id,
        database,
        schema,
        sql: sent.clone(),
        rows: Rows::AsWritten,
        approval,
        history: true,
        label: Some("Explain".into()),
        strong: None,
        rowids: false,
    };
    let outcome = driver(conn.engine).run(run, conn, cx).await?;
    Ok(ExplainOutcome { outcome, sent, rolled_back, form })
}

#[cfg(test)]
#[path = "explain_tests.rs"]
mod tests;

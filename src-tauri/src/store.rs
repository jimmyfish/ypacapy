//! ypacapy.db: query history, saved queries and each connection's open tabs, in SQLite next to settings.toml.

use std::collections::BTreeMap;
use std::time::Duration;

use serde::{Deserialize, Serialize};
use sqlx::sqlite::{SqliteConnectOptions, SqliteJournalMode, SqlitePool, SqlitePoolOptions};
use sqlx::Row;
use tauri::State;
use tokio::sync::OnceCell;

use crate::conns::{new_id, now_ms, Engine};

/// History keeps this many runs; older ones are removed as new ones come in.
const HISTORY_MAX: i64 = 2000;

#[derive(Default)]
pub struct LocalStore(OnceCell<SqlitePool>);

const SCHEMA: &str = "
create table if not exists history (
  id integer primary key,
  conn_id text not null,
  conn_name text not null,
  engine text not null,
  database text not null default '',
  sql text not null,
  started_at integer not null,
  ms integer not null default 0,
  rows integer,
  status text not null,
  error text
);
create index if not exists history_started on history (started_at desc);
create index if not exists history_conn on history (conn_id, started_at desc);
create table if not exists saved (
  id text primary key,
  folder text not null default '',
  name text not null,
  sql text not null,
  conn_id text,
  created_at integer not null,
  updated_at integer not null,
  vars text
);
create table if not exists workspace (
  conn_id text primary key,
  data text not null,
  updated_at integer not null
);
";

impl LocalStore {
    async fn pool(&self) -> Result<&SqlitePool, String> {
        self.0
            .get_or_try_init(|| async {
                let path = crate::paths::config_dir()?.join("ypacapy.db");
                let opts = SqliteConnectOptions::new()
                    .filename(&path)
                    .create_if_missing(true)
                    .journal_mode(SqliteJournalMode::Wal)
                    .busy_timeout(Duration::from_secs(5));
                let pool =
                    SqlitePoolOptions::new().max_connections(2).connect_with(opts).await.map_err(|e| format!("Could not open {}: {e}", path.display()))?;
                sqlx::raw_sql(SCHEMA).execute(&pool).await.map_err(|e| e.to_string())?;
                // files from before saved queries kept their variables' values get the column once
                let has_vars: bool = sqlx::query_scalar("select count(*) > 0 from pragma_table_info('saved') where name = 'vars'")
                    .fetch_one(&pool)
                    .await
                    .map_err(|e| e.to_string())?;
                if !has_vars {
                    sqlx::query("alter table saved add column vars text").execute(&pool).await.map_err(|e| e.to_string())?;
                }
                Ok::<_, String>(pool)
            })
            .await
    }

    /// Removes history belonging to connections no longer in connections.toml. No-op when `ids` is empty so a bad or
    /// missing file never wipes history.
    pub async fn prune_history(&self, ids: &[String]) -> Result<(), String> {
        if ids.is_empty() {
            return Ok(());
        }
        let p = self.pool().await?;
        let json = serde_json::to_string(ids).map_err(|e| e.to_string())?;
        sqlx::query("delete from history where conn_id not in (select value from json_each(?))")
            .bind(json)
            .execute(p)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn add_history(&self, h: HistoryEntry) -> Result<(), String> {
        let p = self.pool().await?;
        let mut tx = p.begin().await.map_err(|e| e.to_string())?;
        sqlx::query(
            "insert into history (conn_id, conn_name, engine, database, sql, started_at, ms, rows, status, error) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        )
        .bind(h.conn_id)
        .bind(h.conn_name)
        .bind(serde_json::to_value(h.engine).ok().and_then(|v| v.as_str().map(str::to_string)).unwrap_or_default())
        .bind(h.database)
        .bind(h.sql)
        .bind(h.started_at)
        .bind(h.ms)
        .bind(h.rows)
        .bind(h.status)
        .bind(h.error)
        .execute(&mut *tx)
        .await
        .map_err(|e| e.to_string())?;
        sqlx::query("delete from history where id <= (select id from history order by id desc limit 1 offset ?)")
            .bind(HISTORY_MAX)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        tx.commit().await.map_err(|e| e.to_string())?;
        Ok(())
    }

    /// Removes one connection's history: Clear in the History panel, and removing the connection.
    pub async fn forget_history(&self, conn_id: &str) -> Result<(), String> {
        let p = self.pool().await?;
        sqlx::query("delete from history where conn_id = ?").bind(conn_id).execute(p).await.map_err(|e| e.to_string())?;
        Ok(())
    }
}

#[derive(Serialize, Deserialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct HistoryEntry {
    pub id: i64,
    pub conn_id: String,
    pub conn_name: String,
    pub engine: Engine,
    pub database: String,
    pub sql: String,
    pub started_at: i64,
    pub ms: i64,
    pub rows: Option<i64>,
    #[cfg_attr(test, ts(type = "\"ok\" | \"error\" | \"cancelled\""))]
    pub status: String,
    pub error: Option<String>,
}

/// One connection's history, newest first: the History panel shows only the open connection's runs.
#[tauri::command]
pub async fn list_history(conn_id: String, search: Option<String>, limit: Option<i64>, store: State<'_, LocalStore>) -> Result<Vec<HistoryEntry>, String> {
    let p = store.pool().await?;
    let like = format!("%{}%", search.unwrap_or_default().replace('\\', "\\\\").replace('%', "\\%").replace('_', "\\_"));
    let rows = sqlx::query(
        "select id, conn_id, conn_name, engine, database, sql, started_at, ms, rows, status, error from history \
         where conn_id = ? and sql like ? escape '\\' order by started_at desc limit ?",
    )
    .bind(conn_id)
    .bind(like)
    .bind(limit.unwrap_or(300))
    .fetch_all(p)
    .await
    .map_err(|e| e.to_string())?;
    Ok(rows
        .iter()
        .filter_map(|r| {
            Some(HistoryEntry {
                id: r.get(0),
                conn_id: r.get(1),
                conn_name: r.get(2),
                engine: serde_json::from_value(serde_json::Value::String(r.get::<String, _>(3))).ok()?,
                database: r.get(4),
                sql: r.get(5),
                started_at: r.get(6),
                ms: r.get(7),
                rows: r.get(8),
                status: r.get(9),
                error: r.get(10),
            })
        })
        .collect())
}

#[tauri::command]
pub async fn clear_history(conn_id: String, store: State<'_, LocalStore>) -> Result<(), String> {
    store.forget_history(&conn_id).await
}

/// one query variable's last value: as typed in the values form; as_typed puts it in without quotes
#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct SavedVar {
    pub value: String,
    #[serde(default)]
    pub as_typed: bool,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    #[serde(default)]
    pub id: String,
    #[serde(default)]
    pub folder: String,
    pub name: String,
    pub sql: String,
    #[serde(default)]
    #[cfg_attr(test, ts(optional = nullable))]
    pub conn_id: Option<String>,
    #[serde(default)]
    pub created_at: i64,
    #[serde(default)]
    pub updated_at: i64,
    /// the values its variables were last run with, by the variable as written (":status", "${order_by}")
    #[serde(default, skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub vars: Option<BTreeMap<String, SavedVar>>,
}

/// A saved query's vars column: JSON, None when empty or unreadable
fn vars_of(json: Option<String>) -> Option<BTreeMap<String, SavedVar>> {
    serde_json::from_str(&json?).ok()
}

#[tauri::command]
pub async fn list_saved(store: State<'_, LocalStore>) -> Result<Vec<Saved>, String> {
    let p = store.pool().await?;
    let rows = sqlx::query("select id, folder, name, sql, conn_id, created_at, updated_at, vars from saved order by folder, name")
        .fetch_all(p)
        .await
        .map_err(|e| e.to_string())?;
    Ok(rows
        .iter()
        .map(|r| Saved {
            id: r.get(0),
            folder: r.get(1),
            name: r.get(2),
            sql: r.get(3),
            conn_id: r.get(4),
            created_at: r.get(5),
            updated_at: r.get(6),
            vars: vars_of(r.get(7)),
        })
        .collect())
}

/// Adds a saved query (empty id) or updates one.
#[tauri::command]
pub async fn save_query(mut q: Saved, store: State<'_, LocalStore>) -> Result<Saved, String> {
    let p = store.pool().await?;
    q.name = q.name.trim().to_string();
    if q.name.is_empty() {
        return Err("Give the query a name".into());
    }
    q.folder = q.folder.trim().to_string();
    let now = now_ms();
    if q.id.is_empty() {
        q.id = new_id();
        q.created_at = now;
    }
    q.updated_at = now;
    let vars = q.vars.as_ref().map(serde_json::to_string).transpose().map_err(|e| e.to_string())?;
    // an edit without vars keeps the values its last run left, and hands them back
    let kept: Option<String> = sqlx::query_scalar(
        "insert into saved (id, folder, name, sql, conn_id, created_at, updated_at, vars) values (?, ?, ?, ?, ?, ?, ?, ?) \
         on conflict (id) do update set folder = excluded.folder, name = excluded.name, sql = excluded.sql, conn_id = excluded.conn_id, \
         updated_at = excluded.updated_at, vars = coalesce(excluded.vars, saved.vars) returning vars",
    )
    .bind(&q.id)
    .bind(&q.folder)
    .bind(&q.name)
    .bind(&q.sql)
    .bind(&q.conn_id)
    .bind(q.created_at)
    .bind(q.updated_at)
    .bind(vars)
    .fetch_one(p)
    .await
    .map_err(|e| e.to_string())?;
    q.vars = vars_of(kept);
    Ok(q)
}

/// Keeps the values a saved query's variables were run with. Only vars changes: a run isn't an edit.
#[tauri::command]
pub async fn save_query_vars(id: String, vars: BTreeMap<String, SavedVar>, store: State<'_, LocalStore>) -> Result<(), String> {
    let p = store.pool().await?;
    let json = serde_json::to_string(&vars).map_err(|e| e.to_string())?;
    sqlx::query("update saved set vars = ? where id = ?").bind(json).bind(id).execute(p).await.map_err(|e| e.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn delete_saved(id: String, store: State<'_, LocalStore>) -> Result<(), String> {
    let p = store.pool().await?;
    sqlx::query("delete from saved where id = ?").bind(id).execute(p).await.map_err(|e| e.to_string())?;
    Ok(())
}

/// The open tabs of one connection, as JSON written by the frontend; restored when it is opened again.
#[tauri::command]
pub async fn load_workspace(conn_id: String, store: State<'_, LocalStore>) -> Result<Option<String>, String> {
    let p = store.pool().await?;
    sqlx::query_scalar("select data from workspace where conn_id = ?").bind(conn_id).fetch_optional(p).await.map_err(|e| e.to_string())
}

/// Stores the open tabs of one connection; None removes them.
#[tauri::command]
pub async fn save_workspace(conn_id: String, data: Option<String>, store: State<'_, LocalStore>) -> Result<(), String> {
    let p = store.pool().await?;
    match data {
        Some(d) => sqlx::query(
            "insert into workspace (conn_id, data, updated_at) values (?, ?, ?) \
             on conflict (conn_id) do update set data = excluded.data, updated_at = excluded.updated_at",
        )
        .bind(conn_id)
        .bind(d)
        .bind(now_ms())
        .execute(p)
        .await
        .map_err(|e| e.to_string())?,
        None => sqlx::query("delete from workspace where conn_id = ?").bind(conn_id).execute(p).await.map_err(|e| e.to_string())?,
    };
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A saved query from before vars: no vars key reads as None, and none is written back
    #[test]
    fn saved_without_vars_stays_without() {
        let q: Saved = serde_json::from_str(r#"{"name":"q","sql":"select 1"}"#).unwrap();
        assert!(q.vars.is_none());
        let v = serde_json::to_value(&q).unwrap();
        assert!(v.get("vars").is_none());
    }

    /// A var's value with no asTyped is not as typed
    #[test]
    fn saved_var_as_typed_defaults_false() {
        let q: Saved = serde_json::from_str(r#"{"name":"q","sql":"select :status","vars":{":status":{"value":"paid"}}}"#).unwrap();
        let vars = q.vars.unwrap();
        let v = &vars[":status"];
        assert_eq!(v.value, "paid");
        assert!(!v.as_typed);
    }

    /// as_typed goes out as asTyped
    #[test]
    fn saved_var_is_camel_case() {
        let q: Saved = serde_json::from_str(r#"{"name":"q","sql":"select :since","vars":{":since":{"value":"now()","asTyped":true}}}"#).unwrap();
        assert!(q.vars.as_ref().unwrap()[":since"].as_typed);
        let v = serde_json::to_value(&q).unwrap();
        assert_eq!(v["vars"][":since"]["asTyped"], true);
        assert_eq!(v["vars"][":since"]["value"], "now()");
    }
}

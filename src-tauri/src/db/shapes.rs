//! What the commands hand the app and take from it: result sets, the tree's tables, a table's columns, indexes and
//! keys, Test's and Connect's answers, and a run's request. Re-exported from db.rs, so callers name them `db::…`.

use serde::{Deserialize, Serialize};
use sqlx::{Column, Row, TypeInfo};

use super::{Cells, SettingsState};
use crate::conns::{Conn, Engine};
use crate::console::Who;
use crate::guard::Approval;

#[derive(Serialize, Clone, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ColMeta {
    pub(in crate::db) name: String,
    /// lower case, from the result set's own metadata
    #[serde(rename = "type")]
    pub(in crate::db) ty: String,
    /// PostgreSQL enums: the labels in their declared order, for the cell editor's list
    #[serde(rename = "enumValues", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) enum_values: Option<Vec<String>>,
    /// PostgreSQL: the type OID, kept only to name an unnamed ("?") type after the run
    #[serde(skip)]
    pub(in crate::db) oid: Option<u32>,
    /// DynamoDB: "partition" or "sort", the table's key attributes
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    #[cfg_attr(test, ts(type = "\"partition\" | \"sort\""))]
    pub(in crate::db) key: Option<String>,
}

impl ColMeta {
    pub fn new(name: impl Into<String>, ty: impl Into<String>) -> Self {
        ColMeta { name: name.into(), ty: ty.into(), enum_values: None, oid: None, key: None }
    }
    /// The column as one of the table's key attributes: "partition" or "sort"
    pub fn keyed(mut self, key: &str) -> Self {
        self.key = Some(key.into());
        self
    }
}

#[derive(Serialize, Debug, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ResultSet {
    pub(in crate::db) columns: Vec<ColMeta>,
    pub(in crate::db) rows: Vec<Vec<Option<String>>>,
    pub(in crate::db) truncated: bool,
    /// MongoDB: the documents as canonical Extended JSON; columns and rows stay empty and the app draws them
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    #[cfg_attr(test, ts(type = "Array<unknown>"))]
    pub(in crate::db) docs: Option<Vec<serde_json::Value>>,
    /// Redis: the reply as redis-cli prints it, for the Raw view
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) raw: Option<String>,
    /// Elasticsearch: where the rows came from, when it isn't the hits (an aggregation's buckets, _cat without ?v)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) note: Option<String>,
    /// DynamoDB: an attribute this item doesn't have, by row then column (not NULL: absent)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) missing: Option<Vec<Vec<bool>>>,
    /// Oracle's table reads: each row's ROWID, by row, kept out of the columns; edits find the row by it
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) rowids: Option<Vec<String>>,
    /// The statement that gave these rows, as the guard cut the run (Oracle's `/`, T-SQL's GO, PL/SQL blocks too):
    /// the grid reads it for the table to edit. None when the run's result sets don't line up with its statements.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) statement: Option<String>,
}

impl ResultSet {
    pub(in crate::db) fn from_row<R: Row + Cells>(row: &R) -> Self {
        let columns = row
            .columns()
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let ty = c.type_info().name().to_lowercase();
                // SQLite expressions have no declared type: take the value's storage class
                let ty = if ty == "null" { row.value_type(i).unwrap_or(ty) } else { ty };
                let oid = if ty == "?" { row.type_oid(i) } else { None };
                ColMeta { name: c.name().to_string(), ty, enum_values: None, oid, key: None }
            })
            .collect();
        ResultSet { columns, ..Default::default() }
    }
}

#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TestResult {
    pub(in crate::db) server: String,
    pub(in crate::db) ms: u64,
    /// what else Test read, after the timing: "4 collections"
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) note: Option<String>,
    /// Test went through, but the dialog shows a mismatch line (the note is its text), not an ok one
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) mismatch: Option<Mismatch>,
}

/// What a Test found that isn't quite the connection asked for
#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase", tag = "kind")]
pub enum Mismatch {
    /// a DuckDB file that isn't there yet: Connect makes it, Test never does
    NoFile,
    /// the file is another engine's (an SQLite file picked as DuckDB): the dialog offers Switch to
    Engine { engine: Engine },
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct OpenInfo {
    pub(in crate::db) server: String,
    /// PostgreSQL and MySQL: the databases on the server; empty for SQLite
    pub(in crate::db) databases: Vec<String>,
    pub(in crate::db) database: String,
    /// PostgreSQL: schemas of the database; MySQL: its databases (a schema there); SQLite: main
    pub(in crate::db) schemas: Vec<String>,
    pub(in crate::db) default_schema: String,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TreeTable {
    pub(in crate::db) name: String,
    /// table, view, matview, foreign
    #[cfg_attr(test, ts(type = "\"table\" | \"view\" | \"matview\" | \"foreign\" | \"dictionary\" | \"collection\" | \"timeseries\""))]
    pub(in crate::db) kind: String,
    /// Planner statistics (pg_class.reltuples, information_schema.TABLES.TABLE_ROWS, CockroachDB's table
    /// statistics through SHOW TABLES); never counted
    pub(in crate::db) estimate: Option<i64>,
}

/// Build one with the groups the engine has: `SchemaObjects { tables, functions, ..Default::default() }`.
#[derive(Serialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct SchemaObjects {
    pub(in crate::db) tables: Vec<TreeTable>,
    pub(in crate::db) functions: Vec<String>,
    /// Stored procedures, their own group in the tree: None for engines that don't list them (SQL Server does)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) procedures: Option<Vec<String>>,
    /// Packages, their own group in the tree: None for engines that have none (Oracle has them)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) packages: Option<Vec<String>>,
    /// Sequences, their own group in the tree: None for engines that don't list them (Oracle does)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) sequences: Option<Vec<String>>,
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TableColumn {
    pub(in crate::db) name: String,
    #[serde(rename = "type")]
    pub(in crate::db) ty: String,
    pub(in crate::db) nullable: bool,
    pub(in crate::db) default: Option<String>,
    pub(in crate::db) primary: bool,
    pub(in crate::db) references: Option<String>,
    /// MySQL/MariaDB: what MODIFY COLUMN has to say again, or the column loses it
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) mysql: Option<MysqlCol>,
    /// an identity column (SQL Server's is_identity, PostgreSQL's attidentity): Import sets identity_insert or moves
    /// its sequence when the file feeds it. Left out when false.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(test, ts(as = "Option<bool>", optional))]
    pub(in crate::db) identity: bool,
}

/// A MySQL column's attributes beyond type, null and default. MODIFY / CHANGE COLUMN restate the whole column:
/// whatever the statement leaves out (comment, charset, auto_increment, on update) is dropped.
#[derive(Serialize, Clone, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct MysqlCol {
    /// information_schema EXTRA, lower case: auto_increment, on update current_timestamp, virtual generated …
    pub(in crate::db) extra: String,
    pub(in crate::db) comment: String,
    pub(in crate::db) charset: Option<String>,
    pub(in crate::db) collation: Option<String>,
}

#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TableIndex {
    pub(in crate::db) name: String,
    /// in key order; the Indexes tab shows them as one text, "a, b desc"
    #[serde(serialize_with = "joined")]
    #[cfg_attr(test, ts(type = "string"))]
    pub(in crate::db) columns: Vec<String>,
    pub(in crate::db) method: String,
    pub(in crate::db) unique: bool,
    pub(in crate::db) primary: bool,
}

#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TableKey {
    pub(in crate::db) name: String,
    /// the referencing columns, in key order; shown as one text, "a, b"
    #[serde(serialize_with = "joined")]
    #[cfg_attr(test, ts(type = "string"))]
    pub(in crate::db) column: Vec<String>,
    /// "other.x, y", as the tab shows it
    pub(in crate::db) references: String,
    pub(in crate::db) on_delete: String,
    /// the referencing columns, in key order, as a list (pairs with target.columns)
    pub(in crate::db) from: Vec<String>,
    /// the referenced table and columns, for following the key from a row
    pub(in crate::db) target: FkTarget,
}

/// Where a foreign key points, as names the app can query with (the references text differs per engine)
#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct FkTarget {
    /// the referenced table's schema, as the app names schemas for this engine (the value a table tab's `schema` holds):
    /// PostgreSQL/CockroachDB/Supabase the namespace, MySQL/MariaDB the database (REFERENCED_TABLE_SCHEMA),
    /// SQLite the same schema as the referencing table, DuckDB the same schema, Oracle the owner, SQL Server the schema
    pub(in crate::db) schema: String,
    /// the referenced table's own name, unquoted
    pub(in crate::db) table: String,
    /// the referenced columns, in key order, unquoted (pairs with TableKey.from)
    pub(in crate::db) columns: Vec<String>,
}

/// A list as the app shows it: "a, b"
fn joined<S: serde::Serializer>(v: &[String], s: S) -> Result<S::Ok, S::Error> {
    s.serialize_str(&v.join(", "))
}

#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TableInfo {
    pub(in crate::db) columns: Vec<TableColumn>,
    pub(in crate::db) indexes: Vec<TableIndex>,
    pub(in crate::db) foreign_keys: Vec<TableKey>,
    /// "table", "view" or "matview", when the engine says (Oracle does: a table without a key is read by ROWID)
    #[serde(skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    #[cfg_attr(test, ts(type = "\"table\" | \"view\" | \"matview\""))]
    pub(in crate::db) kind: Option<String>,
    /// MySQL/MariaDB: the table's storage engine can't roll back (MyISAM, MEMORY, ARCHIVE…). Left out when false.
    #[serde(rename = "noRollback", skip_serializing_if = "std::ops::Not::not")]
    #[cfg_attr(test, ts(rename = "noRollback", as = "Option<bool>", optional))]
    pub(in crate::db) no_rollback: bool,
}

/// One column for the editor's autocomplete: name, type and whether it is in the primary key.
#[derive(Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ColumnBrief {
    pub(in crate::db) name: String,
    #[serde(rename = "type")]
    pub(in crate::db) ty: String,
    pub(in crate::db) primary: bool,
    /// an enum column's labels in declared order (Postgres pg_enum, MySQL/MariaDB/DuckDB enum('a','b')); None otherwise
    #[serde(rename = "enumValues", skip_serializing_if = "Option::is_none")]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) enum_values: Option<Vec<String>>,
}

pub(in crate::db) type ColRow = (String, String, bool, Option<String>, Option<MysqlCol>);

impl TableIndex {
    pub(in crate::db) fn new(name: impl Into<String>, columns: Vec<String>, method: impl Into<String>, unique: bool, primary: bool) -> Self {
        TableIndex { name: name.into(), columns, method: method.into(), unique, primary }
    }
}

impl TableKey {
    pub(in crate::db) fn new(
        name: impl Into<String>,
        column: Vec<String>,
        references: impl Into<String>,
        on_delete: impl Into<String>,
        target: FkTarget,
    ) -> Self {
        TableKey { name: name.into(), from: column.clone(), column, references: references.into(), on_delete: on_delete.into(), target }
    }
}

/// Columns (name, type, nullable, default, MySQL's extras), indexes and foreign keys as one TableInfo: a column's
/// primary and references come from the indexes and keys.
pub(in crate::db) fn build_info(cols: Vec<ColRow>, indexes: Vec<TableIndex>, foreign_keys: Vec<TableKey>) -> TableInfo {
    let columns = cols
        .into_iter()
        .map(|(name, ty, nullable, default, mysql)| TableColumn {
            mysql,
            primary: indexes.iter().any(|i| i.primary && i.columns.contains(&name)),
            // a column in a composite key references it too
            references: foreign_keys.iter().find(|f| f.column.contains(&name)).map(|f| f.references.clone()),
            name,
            ty,
            nullable,
            default,
            identity: false,
        })
        .collect();
    TableInfo { columns, indexes, foreign_keys, kind: None, no_rollback: false }
}

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct RunRequest {
    pub(in crate::db) run_id: String,
    pub(in crate::db) conn_id: String,
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) database: Option<String>,
    /// PostgreSQL: the schema picked in the query line (search_path for this run)
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) schema: Option<String>,
    pub(in crate::db) sql: String,
    /// how the run reads rows; missing: as written
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<Rows>", optional))]
    pub(in crate::db) rows: Rows,
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) approval: Option<Approval>,
    /// record the run in history (the console does; table reads do not)
    pub(in crate::db) history: bool,
    /// the console history's label for this run ("orders · Rows" from a table tab); "Console" or "Query" when absent
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) label: Option<String>,
    /// DynamoDB: the query line's Reads, strongly consistent or not; missing = the connection's own (strong_reads)
    #[serde(default)]
    #[cfg_attr(test, ts(optional))]
    pub(in crate::db) strong: Option<bool>,
    /// a table tab's page whose first column is the hidden ROWID (Oracle, a table without a key): it goes to the
    /// result set's rowids, not its columns
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<bool>", optional))]
    pub(in crate::db) rowids: bool,
}

/// How a run reads rows. A later page is the same query run again: it neither warns about size again nor goes into
/// history.
#[derive(Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Rows {
    /// the text as written: a table tab's own select (its limit in the text), a delete, a count
    #[default]
    AsWritten,
    /// the console: Settings > Queries > Row limit added to a query without a limit of its own, `offset` rows on
    /// (its Next and Previous)
    Console { offset: u64 },
    /// a table tab whose text has no limit (Cassandra's, paged by paging state): `size` rows from `offset`
    Page { offset: u64, size: u32 },
}

impl Rows {
    /// ypacapy adds the row limit, where the query has none of its own
    pub fn adds(self) -> bool {
        self != Rows::AsWritten
    }
    /// rows to skip before the page
    pub fn offset(self) -> u64 {
        match self {
            Rows::AsWritten => 0,
            Rows::Console { offset } | Rows::Page { offset, .. } => offset,
        }
    }
    /// the console's first page: the one run that warns about size
    pub fn warns(self) -> bool {
        self == Rows::Console { offset: 0 }
    }
    /// rows per page: a page's own size, else the connection's row limit
    pub fn limit(self, conn: &Conn, settings: &SettingsState) -> usize {
        match self {
            Rows::Page { size, .. } if size > 0 => size as usize,
            _ => conn.row_limit(settings) as usize,
        }
    }
}

impl RunRequest {
    /// Who sent it and under what label, for the console history: a run kept in history is one the person
    /// typed; the rest (table tabs reading a page) the app sends.
    pub(in crate::db) fn console_label(&self) -> (Who, String) {
        let who = if self.history { Who::You } else { Who::App };
        let what = self.label.as_deref().map(str::trim).filter(|l| !l.is_empty()).map(String::from);
        (who, what.unwrap_or_else(|| if who == Who::You { "Console".into() } else { "Query".into() }))
    }
}

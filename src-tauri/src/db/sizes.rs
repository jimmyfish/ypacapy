//! Sizes on disk (T27): a table's data, indexes and the engine's third part (TOAST, LOBs), or every table of a schema
//! and the database's total. Read from the catalog only, on demand: never a count, never a scan.

use serde::Serialize;

/// Sizes on disk, from the catalog: never a count (T27)
#[derive(Serialize, Default, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Sizes {
    /// one row per table of the schema, biggest first; just the one when a table was asked for; empty on a file engine
    pub(in crate::db) tables: Vec<TableSize>,
    /// the asked table's indexes, biggest first; empty for a schema read
    pub(in crate::db) indexes: Vec<IndexSize>,
    /// the whole database (or file) in bytes, when the engine says; schema reads only
    pub(in crate::db) database: Option<i64>,
    /// what `other` is on this engine ("TOAST", "LOBs"); None: the engine has no third part
    pub(in crate::db) other_label: Option<String>,
}

#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct TableSize {
    pub(in crate::db) name: String,
    /// the table's own data, bytes
    pub(in crate::db) data: i64,
    /// all its indexes, bytes; None where the engine doesn't split them out
    pub(in crate::db) indexes: Option<i64>,
    /// the third part (TOAST, LOBs), bytes; None where the engine has none
    pub(in crate::db) other: Option<i64>,
    /// data + indexes + other
    pub(in crate::db) total: i64,
}

#[derive(Serialize, Debug)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct IndexSize {
    pub(in crate::db) name: String,
    pub(in crate::db) bytes: i64,
}

impl TableSize {
    /// total = data + indexes + other (None counts 0)
    pub(in crate::db) fn new(name: impl Into<String>, data: i64, indexes: Option<i64>, other: Option<i64>) -> Self {
        let total = data + indexes.unwrap_or(0) + other.unwrap_or(0);
        TableSize { name: name.into(), data, indexes, other, total }
    }
}

impl Sizes {
    /// tables by total descending, ties by name ascending; indexes by bytes descending, ties by name ascending
    pub(in crate::db) fn biggest_first(mut self) -> Self {
        self.tables.sort_by(|a, b| b.total.cmp(&a.total).then_with(|| a.name.cmp(&b.name)));
        self.indexes.sort_by(|a, b| b.bytes.cmp(&a.bytes).then_with(|| a.name.cmp(&b.name)));
        self
    }
}

#[cfg(test)]
#[path = "sizes_tests.rs"]
mod tests;

//! A DynamoDB table's shape, as DescribeTable reports it: its keys, attribute types, indexes, item count, size,
//! capacity and stream.

use aws_sdk_dynamodb::types::{BillingMode, KeyType, ProjectionType, TableDescription};

use crate::db::{capitalise, console};

/// One index of a table, from DescribeTable
#[derive(Debug, Clone, PartialEq)]
pub(in crate::db) struct Index {
    pub name: String,
    /// global (its own partition key) or local (the table's partition key, another sort key)
    pub global: bool,
    pub partition: String,
    pub sort: Option<String>,
    /// "all attributes", "keys only", "3 more attributes"
    pub projection: String,
    pub items: Option<i64>,
    /// "Active", "Creating"; local indexes have none
    pub status: Option<String>,
    /// IndexSizeBytes: DynamoDB's own, updated about every six hours
    pub bytes: Option<i64>,
}

/// What DescribeTable says about a table, as ypacapy uses it: its keys (name and type tag), the type of every
/// attribute a key is on, its indexes, its item count and its capacity
#[derive(Debug, Clone, PartialEq, Default)]
pub(in crate::db) struct Shape {
    pub table: String,
    pub partition: (String, String),
    pub sort: Option<(String, String)>,
    /// AttributeDefinitions: every attribute the table or an index keys on, with its type (S, N, B)
    pub types: Vec<(String, String)>,
    pub indexes: Vec<Index>,
    pub items: Option<i64>,
    /// TableSizeBytes, the table's own (its indexes not in it): updated about every six hours, as ItemCount
    pub bytes: Option<i64>,
    /// provisioned units; None on demand
    pub read_units: Option<i64>,
    pub write_units: Option<i64>,
    /// the stream's view, when one is on: "new and old images"
    pub stream: Option<String>,
}

/// "NEW_AND_OLD_IMAGES" as words: "new and old images"
fn spoken(s: &str) -> String {
    s.to_lowercase().replace('_', " ")
}

impl Shape {
    /// The table's keys, as `values::to_set` marks them
    pub fn keys(&self) -> Vec<(String, &'static str)> {
        let mut k = vec![(self.partition.0.clone(), "partition")];
        k.extend(self.sort.as_ref().map(|(n, _)| (n.clone(), "sort")));
        k
    }
    /// An attribute's key type: S, N or B ("" when no key is on it)
    pub fn type_of(&self, name: &str) -> String {
        self.types.iter().find(|(n, _)| n == name).map(|(_, t)| t.clone()).unwrap_or_default()
    }
    /// The global or local index of that name
    pub fn index(&self, name: &str) -> Option<&Index> {
        self.indexes.iter().find(|i| i.name == name)
    }
    /// The attributes an index keys on that the table's own key doesn't, in index order
    pub(super) fn index_keys(&self) -> Vec<String> {
        let own = [Some(&self.partition.0), self.sort.as_ref().map(|s| &s.0)];
        let mut out: Vec<String> = vec![];
        for i in &self.indexes {
            for k in std::iter::once(&i.partition).chain(i.sort.as_ref()) {
                if !own.contains(&Some(k)) && !out.contains(k) {
                    out.push(k.clone());
                }
            }
        }
        out
    }
}

/// The partition and sort key of a key schema
fn key_pair(ks: &[aws_sdk_dynamodb::types::KeySchemaElement]) -> (String, Option<String>) {
    let of = |t: KeyType| ks.iter().find(|k| *k.key_type() == t).map(|k| k.attribute_name().to_string());
    (of(KeyType::Hash).unwrap_or_default(), of(KeyType::Range))
}

/// What an index carries besides its keys
fn projection_words(p: Option<&aws_sdk_dynamodb::types::Projection>) -> String {
    match p.and_then(|p| p.projection_type().map(|t| (t, p.non_key_attributes().len()))) {
        Some((ProjectionType::All, _)) => "all attributes".into(),
        Some((ProjectionType::KeysOnly, _)) => "keys only".into(),
        Some((_, n)) => format!("{} more", console::count(n, "attribute")),
        None => "keys only".into(),
    }
}

/// A table's shape from its description
pub(super) fn shape_of(d: &TableDescription) -> Shape {
    let types: Vec<(String, String)> =
        d.attribute_definitions().iter().map(|a| (a.attribute_name().to_string(), a.attribute_type().as_str().to_string())).collect();
    let ty = |n: &str| types.iter().find(|(x, _)| x == n).map(|(_, t)| t.clone()).unwrap_or_default();
    let (pk, sk) = key_pair(d.key_schema());
    let mut indexes: Vec<Index> = d
        .global_secondary_indexes()
        .iter()
        .map(|g| {
            let (partition, sort) = key_pair(g.key_schema());
            Index {
                name: g.index_name().unwrap_or_default().to_string(),
                global: true,
                partition,
                sort,
                projection: projection_words(g.projection()),
                items: g.item_count(),
                status: g.index_status().map(|s| capitalise(&s.as_str().to_lowercase())),
                bytes: g.index_size_bytes(),
            }
        })
        .collect();
    indexes.extend(d.local_secondary_indexes().iter().map(|l| {
        let (partition, sort) = key_pair(l.key_schema());
        Index {
            name: l.index_name().unwrap_or_default().to_string(),
            global: false,
            partition,
            sort,
            projection: projection_words(l.projection()),
            items: l.item_count(),
            status: None,
            bytes: l.index_size_bytes(),
        }
    }));
    let on_demand = d.billing_mode_summary().and_then(|b| b.billing_mode()).is_some_and(|m| *m == BillingMode::PayPerRequest);
    let units = d.provisioned_throughput().filter(|_| !on_demand);
    // an on-demand table reports 0 read and write units
    let units_of = |n: Option<i64>| n.filter(|&n| n > 0);
    Shape {
        table: d.table_name().unwrap_or_default().to_string(),
        partition: (pk.clone(), ty(&pk)),
        sort: sk.map(|s| (s.clone(), ty(&s))),
        types,
        indexes,
        items: d.item_count(),
        bytes: d.table_size_bytes(),
        read_units: units.and_then(|u| units_of(u.read_capacity_units())),
        write_units: units.and_then(|u| units_of(u.write_capacity_units())),
        stream: d
            .stream_specification()
            .filter(|s| s.stream_enabled())
            .map(|s| s.stream_view_type().map(|v| spoken(v.as_str())).unwrap_or_else(|| "on".into())),
    }
}

//! sizes.rs's tests: a table's total is its parts added up (a part the engine doesn't give counts 0), biggest first
//! orders tables and indexes the same way every engine does, and the JSON the Sizes tab reads is camelCase with the
//! contract's field names (T27).

use serde_json::json;

use super::*;

fn index(name: &str, bytes: i64) -> IndexSize {
    IndexSize { name: name.into(), bytes }
}

#[test]
fn table_size_total_adds_data_indexes_and_other() {
    let t = TableSize::new("orders", 1000, Some(200), Some(30));
    assert_eq!((t.name.as_str(), t.data, t.indexes, t.other, t.total), ("orders", 1000, Some(200), Some(30), 1230));
}

#[test]
fn table_size_total_counts_a_missing_part_as_zero() {
    assert_eq!(TableSize::new("a", 1000, None, None).total, 1000);
    assert_eq!(TableSize::new("b", 1000, Some(24), None).total, 1024);
    assert_eq!(TableSize::new("c", 1000, None, Some(8)).total, 1008);
    // the parts stay as the engine gave them: None isn't turned into Some(0)
    let t = TableSize::new("d", 0, None, None);
    assert_eq!((t.indexes, t.other, t.total), (None, None, 0));
}

#[test]
fn biggest_first_orders_tables_by_total_then_name() {
    let s = Sizes {
        tables: vec![
            TableSize::new("small", 10, None, None),
            TableSize::new("zeta", 50, Some(50), None),
            TableSize::new("big", 500, None, None),
            TableSize::new("alpha", 80, None, Some(20)),
        ],
        ..Default::default()
    }
    .biggest_first();
    let names: Vec<_> = s.tables.iter().map(|t| t.name.as_str()).collect();
    // zeta and alpha tie at 100: by name
    assert_eq!(names, ["big", "alpha", "zeta", "small"]);
}

#[test]
fn biggest_first_orders_indexes_by_bytes_then_name() {
    let s = Sizes { indexes: vec![index("b_idx", 8), index("pkey", 64), index("a_idx", 8), index("c_idx", 16)], ..Default::default() }.biggest_first();
    let names: Vec<_> = s.indexes.iter().map(|i| i.name.as_str()).collect();
    assert_eq!(names, ["pkey", "c_idx", "a_idx", "b_idx"]);
}

#[test]
fn sizes_serialize_camel_case_with_nulls_for_missing_parts() {
    let s = Sizes {
        tables: vec![TableSize::new("orders", 1000, Some(200), Some(30)), TableSize::new("events", 500, None, None)],
        indexes: vec![index("orders_pkey", 200)],
        database: None,
        other_label: Some("TOAST".into()),
    };
    assert_eq!(
        serde_json::to_value(&s).unwrap(),
        json!({
            "tables": [
                { "name": "orders", "data": 1000, "indexes": 200, "other": 30, "total": 1230 },
                { "name": "events", "data": 500, "indexes": null, "other": null, "total": 500 },
            ],
            "indexes": [{ "name": "orders_pkey", "bytes": 200 }],
            "database": null,
            "otherLabel": "TOAST",
        })
    );
}

#[test]
fn empty_sizes_serialize_with_every_field() {
    // a file engine's schema read: no tables, the file's bytes, no third part
    let s = Sizes { database: Some(4096), ..Default::default() };
    assert_eq!(serde_json::to_value(&s).unwrap(), json!({ "tables": [], "indexes": [], "database": 4096, "otherLabel": null }));
}

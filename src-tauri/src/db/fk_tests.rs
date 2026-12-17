//! Following a foreign key (T31): a table's info keeps each key's referencing columns (`from`) and where it points
//! (`target`: schema, table and columns, in key order), on build_info and on SQLite's and DuckDB's catalogs read for
//! real (an in-memory SQLite database, a DuckDB file in a temp folder).

use super::*;

/// A column row as the catalog reads it: an int, not null, no default
fn col_row(name: &str) -> ColRow {
    (name.into(), "int".into(), false, None, None)
}

fn strs(n: &[&str]) -> Vec<String> {
    n.iter().map(|s| s.to_string()).collect()
}

fn target(schema: &str, table: &str, columns: &[&str]) -> FkTarget {
    FkTarget { schema: schema.into(), table: table.into(), columns: strs(columns) }
}

/// The key on these referencing columns, in key order
fn key_on<'a>(info: &'a TableInfo, from: &[&str]) -> &'a TableKey {
    info.foreign_keys.iter().find(|k| k.from == strs(from)).unwrap_or_else(|| panic!("no key on {from:?}: {:?}", info.foreign_keys))
}

/// A key's target as (schema, table, columns), to compare in one go
fn aim(k: &TableKey) -> (&str, &str, Vec<&str>) {
    (k.target.schema.as_str(), k.target.table.as_str(), k.target.columns.iter().map(|c| c.as_str()).collect())
}

// ---------- build_info ----------

/// A single-column key: the column references it, the key keeps from = its column and the target as given
#[test]
fn build_info_keeps_a_keys_from_and_target() {
    let info = build_info(
        vec![col_row("id"), col_row("customer_id")],
        vec![TableIndex::new("pk", strs(&["id"]), "btree", true, true)],
        vec![TableKey::new("orders_customer_id_fkey", strs(&["customer_id"]), "customers(id)", "NO ACTION", target("public", "customers", &["id"]))],
    );
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert_eq!(col("customer_id").references.as_deref(), Some("customers(id)"));
    assert_eq!(col("id").references, None);
    let k = &info.foreign_keys[0];
    assert_eq!(k.column, ["customer_id"]);
    assert_eq!(k.from, ["customer_id"]);
    assert_eq!(aim(k), ("public", "customers", vec!["id"]));
}

/// A composite key: every one of its columns references it, from and target.columns keep the key's order (not the
/// table's column order), and the app reads from and target as lists beside the display text
#[test]
fn build_info_keeps_a_composite_keys_order() {
    let info = build_info(
        vec![col_row("a"), col_row("b"), col_row("c")],
        vec![],
        vec![TableKey::new("fk_pair", strs(&["b", "a"]), "pair(y, x)", "CASCADE", target("sales", "pair", &["y", "x"]))],
    );
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert_eq!(col("a").references.as_deref(), Some("pair(y, x)"));
    assert_eq!(col("b").references.as_deref(), Some("pair(y, x)"));
    assert_eq!(col("c").references, None);
    let k = &info.foreign_keys[0];
    assert_eq!(k.from, ["b", "a"]);
    assert_eq!(aim(k), ("sales", "pair", vec!["y", "x"]));

    let json = serde_json::to_value(&info).unwrap();
    let fk = &json["foreignKeys"][0];
    assert_eq!(fk["column"], "b, a");
    assert_eq!(fk["references"], "pair(y, x)");
    assert_eq!(fk["onDelete"], "CASCADE");
    assert_eq!(fk["from"], serde_json::json!(["b", "a"]));
    assert_eq!(fk["target"], serde_json::json!({ "schema": "sales", "table": "pair", "columns": ["y", "x"] }));
}

/// A column in two keys references the first one listed; each key keeps its own from and target
#[test]
fn build_info_a_column_in_two_keys_takes_the_first() {
    let info = build_info(
        vec![col_row("order_id"), col_row("line_no")],
        vec![],
        vec![
            TableKey::new("fk_order", strs(&["order_id"]), "orders(id)", "NO ACTION", target("public", "orders", &["id"])),
            TableKey::new(
                "fk_item",
                strs(&["order_id", "line_no"]),
                "order_items(order_id, line_no)",
                "NO ACTION",
                target("public", "order_items", &["order_id", "line_no"]),
            ),
        ],
    );
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert_eq!(col("order_id").references.as_deref(), Some("orders(id)"));
    assert_eq!(col("line_no").references.as_deref(), Some("order_items(order_id, line_no)"));
    assert_eq!(aim(key_on(&info, &["order_id"])), ("public", "orders", vec!["id"]));
    assert_eq!(aim(key_on(&info, &["order_id", "line_no"])), ("public", "order_items", vec!["order_id", "line_no"]));
}

// ---------- SQLite: pragma_foreign_key_list on an in-memory database ----------

/// A key with its columns, a composite one in another order than the parent's primary key, and `references parent`
/// with no column list (pragma's "to" is null) resolved to the parent's primary key, single and composite. The
/// target's schema is the referencing table's (main).
#[tokio::test]
async fn sqlite_keys_say_where_they_point() {
    // one connection: each connection to :memory: is a database of its own
    let p = SqlitePoolOptions::new().max_connections(1).connect_with(SqliteConnectOptions::new().filename(":memory:")).await.unwrap();
    sqlx::raw_sql(
        "create table parent (id integer primary key, name text); \
         create table pair (x integer, y text, primary key (x, y), unique (y, x)); \
         create table child (id integer primary key, parent_id integer references parent (id) on delete cascade, \
           a integer, b text, foreign key (b, a) references pair (y, x)); \
         create table loose (id integer primary key, parent_id integer references parent, x integer, y text, \
           foreign key (x, y) references pair)",
    )
    .execute(&p)
    .await
    .unwrap();
    let pool = Pool::Lite(p);

    let info = lite_info(&pool, "main", "child").await.unwrap();
    assert_eq!(info.foreign_keys.len(), 2);
    let single = key_on(&info, &["parent_id"]);
    assert_eq!(single.column, ["parent_id"]);
    assert_eq!(aim(single), ("main", "parent", vec!["id"]));
    assert_eq!(single.references, "parent.id");
    assert_eq!(single.on_delete, "cascade");
    // key order, not the parent's primary key order
    let two = key_on(&info, &["b", "a"]);
    assert_eq!(aim(two), ("main", "pair", vec!["y", "x"]));
    assert_eq!(two.references, "pair.y, x");
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert_eq!(col("parent_id").references.as_deref(), Some("parent.id"));
    assert_eq!(col("a").references.as_deref(), Some("pair.y, x"));
    assert_eq!(col("b").references.as_deref(), Some("pair.y, x"));
    assert_eq!(col("id").references, None);

    // no column list: the parent's primary key, in its order
    let info = lite_info(&pool, "main", "loose").await.unwrap();
    let implicit = key_on(&info, &["parent_id"]);
    assert_eq!(aim(implicit), ("main", "parent", vec!["id"]));
    assert_eq!(implicit.references, "parent.id");
    let implicit_two = key_on(&info, &["x", "y"]);
    assert_eq!(aim(implicit_two), ("main", "pair", vec!["x", "y"]));
    assert_eq!(implicit_two.references, "pair.x, y");
    // from and target.columns pair up one to one
    for k in &info.foreign_keys {
        assert_eq!(k.from.len(), k.target.columns.len(), "{k:?}");
        assert!(k.target.columns.iter().all(|c| !c.is_empty()), "{k:?}");
    }

    // a table with no keys has none
    assert!(lite_info(&pool, "main", "parent").await.unwrap().foreign_keys.is_empty());
}

// ---------- DuckDB: duckdb_constraints on a file in a temp folder ----------

/// The DuckDB driver binary the tests start isn't built (drivers/duckdb's `cargo test` leaves it in target/debug):
/// the test skips, saying why. Never on CI (`CI` set), which builds it first: there it runs and fails as before.
pub(super) fn no_duckdb_driver(test: &str) -> bool {
    let path = crate::drivers::duckdb_path();
    if path.as_ref().is_ok_and(|p| p.is_file()) || std::env::var_os("CI").is_some() {
        return false;
    }
    let path = path.map_or_else(|e| e, |p| p.display().to_string());
    eprintln!("{test}: skipped, no DuckDB driver at {path} (run `cargo test` in drivers/duckdb to build it)");
    true
}

/// A single and a composite key read through the real DuckDB pool: the target's schema is the table's own (main),
/// its columns in key order, the display text as before
#[tokio::test]
async fn duckdb_keys_say_where_they_point() {
    if no_duckdb_driver("duckdb_keys_say_where_they_point") {
        return;
    }
    let dir = std::env::temp_dir().join(format!("ypacapy-fk-duckdb-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    let path = dir.join("fk.duckdb");
    // the fixture through the DuckDB driver, on a session of its own
    super::duckdb::test_exec(
        &path,
        "create table parent (id integer primary key, name varchar);\n\
         create table pair (x integer, y varchar, primary key (x, y));\n\
         create table child (id integer primary key, parent_id integer references parent(id), a integer, b varchar, \
           foreign key (a, b) references pair(x, y));",
    )
    .await
    .unwrap();
    let mut c = super::tests::conn(Engine::Duckdb);
    c.id = "dk-fk".into();
    c.file = Some(path.display().to_string());
    c.read_only = false;
    let state = DbState::default();

    let info = super::duckdb::table_info(&state, &c, "main", "child").await.unwrap();
    assert_eq!(info.foreign_keys.len(), 2);
    let single = key_on(&info, &["parent_id"]);
    assert_eq!(aim(single), ("main", "parent", vec!["id"]));
    assert_eq!(single.references, "parent(id)");
    let two = key_on(&info, &["a", "b"]);
    assert_eq!(aim(two), ("main", "pair", vec!["x", "y"]));
    assert_eq!(two.references, "pair(x, y)");
    let col = |n: &str| info.columns.iter().find(|c| c.name == n).unwrap_or_else(|| panic!("no column {n}"));
    assert_eq!(col("parent_id").references.as_deref(), Some("parent(id)"));
    assert_eq!(col("a").references.as_deref(), Some("pair(x, y)"));
    assert_eq!(col("b").references.as_deref(), Some("pair(x, y)"));
    assert!(super::duckdb::table_info(&state, &c, "main", "parent").await.unwrap().foreign_keys.is_empty());

    drop(state);
    let _ = std::fs::remove_dir_all(&dir);
}

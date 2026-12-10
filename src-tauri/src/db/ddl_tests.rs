//! Tests for ddl.rs: Script's layout, one(), with_semicolon, strip_auto_increment and strip_definer, the target the
//! app sends, the JSON it reads back, and the console history's label (T28).

use serde_json::json;

use super::*;

fn part(label: &str, count: u32, line: u32) -> DdlPart {
    DdlPart { label: label.into(), count, line }
}

const NONE: &[&str] = &[];

// ---- Script ----

#[test]
fn script_lays_out_head_parts_and_statements() {
    let mut s = Script::new(&["shop_prod / shop / public", "Rebuilt from the catalog"]);
    s.part("Types", NONE);
    s.part("Tables", &["create table a (\n  id int\n);", "create table b (\n  id int\n);"]);
    s.part("Indexes", &["create index a_idx on a (id);", "create index b_idx on b (id);"]);
    let d = s.finish("Rebuilt from the catalog.");
    assert_eq!(
        d.text,
        "-- shop_prod / shop / public\n\
         -- Rebuilt from the catalog\n\
         \n\
         -- Tables\n\
         create table a (\n\
         \x20 id int\n\
         );\n\
         \n\
         create table b (\n\
         \x20 id int\n\
         );\n\
         \n\
         -- Indexes\n\
         create index a_idx on a (id);\n\
         create index b_idx on b (id);\n"
    );
    // the empty Types part is left out: no chip, no heading
    assert_eq!(d.parts, vec![part("Tables", 2, 3), part("Indexes", 2, 12)]);
    assert_eq!(d.source, "Rebuilt from the catalog.");
}

#[test]
fn script_part_line_points_at_its_heading() {
    let mut s = Script::new(&["db / public"]);
    s.part("Types", &["create type mood as enum ('sad', 'ok');"]);
    s.part("Tables", &["create table t (\n  id int,\n  m mood\n);"]);
    s.part("Views", &["create view v as\n  select id from t;"]);
    let d = s.finish("");
    let lines: Vec<&str> = d.text.lines().collect();
    for p in &d.parts {
        assert_eq!(lines[p.line as usize], format!("-- {}", p.label), "part {}", p.label);
        // a blank line goes before each part's heading
        assert_eq!(lines[p.line as usize - 1], "", "part {}", p.label);
    }
    assert_eq!(d.parts.iter().map(|p| p.count).collect::<Vec<_>>(), [1, 1, 1]);
}

#[test]
fn script_leaves_out_a_part_of_only_blank_statements() {
    let mut s = Script::new(&["db / public"]);
    s.part("Tables", &["create table t (id int);"]);
    s.part("Foreign keys", &["", "   ", "\n\n"]);
    let d = s.finish("");
    assert_eq!(d.text, "-- db / public\n\n-- Tables\ncreate table t (id int);\n");
    assert_eq!(d.parts, vec![part("Tables", 1, 2)]);
}

#[test]
fn script_counts_only_the_statements_that_hold_something() {
    let mut s = Script::new(&["db / public"]);
    s.part("Indexes", &["create index a on t (a);", "  ", "create index b on t (b);"]);
    let d = s.finish("");
    assert_eq!(d.parts, vec![part("Indexes", 2, 2)]);
    assert_eq!(d.text, "-- db / public\n\n-- Indexes\ncreate index a on t (a);\ncreate index b on t (b);\n");
}

#[test]
fn script_puts_a_blank_line_around_a_statement_of_several_lines() {
    let mut s = Script::new(&["db / public"]);
    s.part("Mixed", &["create sequence s;", "create table t (\n  id int\n);", "comment on table t is 'x';", "comment on column t.id is 'y';"]);
    let d = s.finish("");
    assert_eq!(
        d.text,
        "-- db / public\n\n-- Mixed\ncreate sequence s;\n\ncreate table t (\n  id int\n);\n\ncomment on table t is 'x';\ncomment on column t.id is 'y';\n"
    );
}

#[test]
fn script_trims_each_statements_trailing_whitespace_and_ends_with_one_newline() {
    let mut s = Script::new(&["db / public"]);
    s.part("Tables", &["create table t (\n  id int\n);\n\n   "]);
    s.part("Indexes", &["create index i on t (id);   \n\n"]);
    let d = s.finish("");
    assert_eq!(d.text, "-- db / public\n\n-- Tables\ncreate table t (\n  id int\n);\n\n-- Indexes\ncreate index i on t (id);\n");
    assert!(d.text.ends_with(";\n") && !d.text.ends_with("\n\n"));
}

#[test]
fn script_takes_owned_strings_too() {
    let stmts: Vec<String> = vec!["create table t (id int);".into()];
    let mut s = Script::new(&[String::from("db / public")]);
    s.part("Tables", &stmts[..]);
    assert_eq!(s.finish("").text, "-- db / public\n\n-- Tables\ncreate table t (id int);\n");
}

#[test]
fn script_without_a_head_starts_at_its_first_heading() {
    let mut s = Script::new(NONE);
    s.part("Tables", &["create table t (id int);"]);
    let d = s.finish("");
    assert_eq!(d.text, "-- Tables\ncreate table t (id int);\n");
    assert_eq!(d.parts, vec![part("Tables", 1, 0)]);
}

#[test]
fn script_is_empty_until_a_part_holds_a_statement() {
    let mut s = Script::new(&["db / public"]);
    assert!(s.is_empty());
    s.part("Types", NONE);
    s.part("Views", &["  "]);
    assert!(s.is_empty());
    s.part("Tables", &["create table t (id int);"]);
    assert!(!s.is_empty());
}

#[test]
fn script_finish_keeps_the_source() {
    let s = Script::new(&["db / public"]);
    let d = s.finish("Rebuilt from the catalog: owners and grants left out.");
    assert_eq!(d.source, "Rebuilt from the catalog: owners and grants left out.");
    assert_eq!(d.text, "-- db / public\n");
    assert!(d.parts.is_empty());
}

// ---- one() ----

#[test]
fn one_has_no_heading_and_no_parts() {
    let d = one(&["create index i on t (id);", "create index j on t (name);"], "As the catalog gives it.");
    assert_eq!(d, Ddl { text: "create index i on t (id);\ncreate index j on t (name);\n".into(), parts: vec![], source: "As the catalog gives it.".into() });
}

#[test]
fn one_puts_a_blank_line_between_statements_of_several_lines() {
    let d = one(
        &["create table t (\n  id int\n);  \n", "comment on table t is 'x';", "create view v as\n  select id from t;"],
        "Rebuilt from the catalog.",
    );
    assert_eq!(d.text, "create table t (\n  id int\n);\n\ncomment on table t is 'x';\n\ncreate view v as\n  select id from t;\n");
    assert!(d.parts.is_empty());
    assert!(!d.text.starts_with("--"));
}

#[test]
fn one_leaves_out_blank_statements_and_ends_with_one_newline() {
    let d = one(&["create table t (id int);\n\n", "   "], "");
    assert_eq!(d.text, "create table t (id int);\n");
}

// ---- with_semicolon ----

#[test]
fn with_semicolon_adds_one() {
    assert_eq!(with_semicolon("create index i on t (id)"), "create index i on t (id);");
}

#[test]
fn with_semicolon_keeps_one_already_there() {
    assert_eq!(with_semicolon("create index i on t (id);"), "create index i on t (id);");
}

#[test]
fn with_semicolon_trims_trailing_whitespace_first() {
    assert_eq!(with_semicolon("create view v as\n  select 1\n\n  "), "create view v as\n  select 1;");
    assert_eq!(with_semicolon("create index i on t (id);  \n"), "create index i on t (id);");
}

// ---- strip_auto_increment ----

/// SHOW CREATE TABLE as MySQL gives it, with the next id in the table options
fn my_orders(opts: &str) -> String {
    [
        "CREATE TABLE `orders` (",
        "  `id` bigint NOT NULL AUTO_INCREMENT,",
        "  `customer_id` bigint NOT NULL,",
        "  `status` varchar(16) NOT NULL DEFAULT 'pending',",
        "  `total` decimal(12,2) NOT NULL,",
        "  `currency` char(3) NOT NULL DEFAULT 'USD',",
        "  `created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,",
        "  `shipped_at` datetime DEFAULT NULL,",
        "  `meta` json DEFAULT NULL,",
        "  PRIMARY KEY (`id`),",
        "  KEY `orders_customer_id_idx` (`customer_id`),",
        "  KEY `orders_status_created_at_idx` (`status`,`created_at` DESC),",
        "  CONSTRAINT `orders_customer_id_fkey` FOREIGN KEY (`customer_id`) REFERENCES `customers` (`id`)",
    ]
    .join("\n")
        + "\n) "
        + opts
}

#[test]
fn strip_auto_increment_drops_the_table_option() {
    let got = strip_auto_increment(&my_orders("ENGINE=InnoDB AUTO_INCREMENT=10483 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci"));
    assert_eq!(got, my_orders("ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci"));
    assert!(!got.contains("AUTO_INCREMENT=10483"));
}

#[test]
fn strip_auto_increment_keeps_the_columns_auto_increment() {
    let got = strip_auto_increment(&my_orders("ENGINE=InnoDB AUTO_INCREMENT=10483 DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci"));
    assert!(got.contains("  `id` bigint NOT NULL AUTO_INCREMENT,\n"));
    assert!(got.ends_with(") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci"));
}

#[test]
fn strip_auto_increment_without_the_option_changes_nothing() {
    let create = my_orders("ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci");
    assert_eq!(strip_auto_increment(&create), create);
    assert_eq!(strip_auto_increment("no parenthesis here"), "no parenthesis here");
}

#[test]
fn strip_auto_increment_at_the_end_of_the_options() {
    let got = strip_auto_increment("CREATE TABLE `t` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB AUTO_INCREMENT=7");
    assert_eq!(got, "CREATE TABLE `t` (\n  `id` int NOT NULL AUTO_INCREMENT,\n  PRIMARY KEY (`id`)\n) ENGINE=InnoDB");
}

// ---- strip_definer ----

#[test]
fn strip_definer_drops_a_views_definer_and_keeps_sql_security() {
    let create = "CREATE ALGORITHM=UNDEFINED DEFINER=`root`@`%` SQL SECURITY DEFINER VIEW `open_orders` AS select `orders`.`id` AS `id` from `orders` where (`orders`.`status` = 'pending')";
    assert_eq!(
        strip_definer(create),
        "CREATE ALGORITHM=UNDEFINED SQL SECURITY DEFINER VIEW `open_orders` AS select `orders`.`id` AS `id` from `orders` where (`orders`.`status` = 'pending')"
    );
}

#[test]
fn strip_definer_drops_a_functions_definer() {
    let create = "CREATE DEFINER=`root`@`localhost` FUNCTION `order_total`(o bigint) RETURNS decimal(12,2)\n    READS SQL DATA\nRETURN (select `total` from `orders` where `id` = o)";
    assert_eq!(
        strip_definer(create),
        "CREATE FUNCTION `order_total`(o bigint) RETURNS decimal(12,2)\n    READS SQL DATA\nRETURN (select `total` from `orders` where `id` = o)"
    );
}

#[test]
fn strip_definer_without_one_changes_nothing() {
    let create = "CREATE ALGORITHM=UNDEFINED SQL SECURITY INVOKER VIEW `v` AS select 1 AS `one`";
    assert_eq!(strip_definer(create), create);
}

// ---- DdlTarget, Ddl's JSON, ddl_label ----

#[test]
fn ddl_target_reads_the_apps_json() {
    let read = |v: serde_json::Value| serde_json::from_value::<DdlTarget>(v).unwrap();
    assert_eq!(read(json!({ "kind": "table", "name": "orders" })), DdlTarget::Table { name: "orders".into() });
    assert_eq!(read(json!({ "kind": "view", "name": "open_orders" })), DdlTarget::View { name: "open_orders".into() });
    assert_eq!(read(json!({ "kind": "routine", "name": "f" })), DdlTarget::Routine { name: "f".into() });
    assert_eq!(read(json!({ "kind": "schema" })), DdlTarget::Schema);
    assert_eq!(read(json!({ "kind": "database" })), DdlTarget::Database);
}

#[test]
fn ddl_target_refuses_an_unknown_kind_or_a_missing_name() {
    assert!(serde_json::from_value::<DdlTarget>(json!({ "kind": "index", "name": "i" })).is_err());
    assert!(serde_json::from_value::<DdlTarget>(json!({ "kind": "table" })).is_err());
}

#[test]
fn ddl_serializes_with_the_contracts_field_names() {
    let mut s = Script::new(&["shop_prod / shop / public"]);
    s.part("Tables", &["create table t (id int);"]);
    let d = s.finish("Rebuilt from the catalog.");
    assert_eq!(
        serde_json::to_value(&d).unwrap(),
        json!({
            "text": "-- shop_prod / shop / public\n\n-- Tables\ncreate table t (id int);\n",
            "parts": [{ "label": "Tables", "count": 1, "line": 2 }],
            "source": "Rebuilt from the catalog.",
        })
    );
}

#[test]
fn ddl_label_names_the_object_or_the_schema() {
    assert_eq!(ddl_label("public", &DdlTarget::Table { name: "orders".into() }), "orders · DDL");
    assert_eq!(ddl_label("public", &DdlTarget::View { name: "open_orders".into() }), "open_orders · DDL");
    assert_eq!(ddl_label("public", &DdlTarget::Routine { name: "f".into() }), "f · DDL");
    assert_eq!(ddl_label("public", &DdlTarget::Schema), "public · DDL");
    assert_eq!(ddl_label("public", &DdlTarget::Database), "Database · DDL");
}

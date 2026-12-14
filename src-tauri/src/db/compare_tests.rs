//! Tests for compare.rs (T34): plan(), which splits a schema's tree objects into what the snapshot reads: tree
//! tables by kind (view and matview to views, every other kind to tables), functions, procedures and packages to
//! routines, each list in name order; and ddl_body(), which drops the header lines before the first statement.

use super::*;
use crate::db::{SchemaObjects, TreeTable};

fn tree(name: &str, kind: &str) -> TreeTable {
    TreeTable { name: name.into(), kind: kind.into(), estimate: None }
}

fn strs(n: &[&str]) -> Vec<String> {
    n.iter().map(|s| s.to_string()).collect()
}

/// (name, kind) pairs, as the plan keeps tables and views
fn pairs(n: &[(&str, &str)]) -> Vec<(String, String)> {
    n.iter().map(|(a, b)| (a.to_string(), b.to_string())).collect()
}

/// tables in every kind the tree lists, plus views and materialized views, out of name order
fn mixed() -> SchemaObjects {
    SchemaObjects {
        tables: vec![
            tree("orders", "table"),
            tree("daily_revenue", "view"),
            tree("customers", "table"),
            tree("remote_events", "foreign"),
            tree("top_customers", "matview"),
            tree("country_dict", "dictionary"),
            tree("active_orders", "view"),
        ],
        functions: strs(&["refresh_totals", "add_tax"]),
        ..Default::default()
    }
}

// ---------- plan ----------

#[test]
fn views_and_matviews_go_to_views_with_their_kind() {
    let p = plan(&mixed());
    assert_eq!(p.views, pairs(&[("active_orders", "view"), ("daily_revenue", "view"), ("top_customers", "matview")]));
}

#[test]
fn every_other_tree_kind_goes_to_tables_with_its_kind() {
    let p = plan(&mixed());
    assert_eq!(p.tables, pairs(&[("country_dict", "dictionary"), ("customers", "table"), ("orders", "table"), ("remote_events", "foreign")]));
}

#[test]
fn functions_go_to_routines_sorted() {
    let p = plan(&mixed());
    assert_eq!(p.routines, ["add_tax", "refresh_totals"]);
}

/// SQL Server lists procedures, Oracle packages: they're routines too, one list in name order; sequences aren't compared
#[test]
fn procedures_and_packages_join_the_routines() {
    let objs = SchemaObjects {
        tables: vec![],
        functions: strs(&["fn_total"]),
        procedures: Some(strs(&["usp_archive", "close_month"])),
        packages: Some(strs(&["billing_pkg"])),
        sequences: Some(strs(&["orders_seq"])),
    };
    let p = plan(&objs);
    assert_eq!(p.routines, ["billing_pkg", "close_month", "fn_total", "usp_archive"]);
    assert!(p.tables.is_empty());
    assert!(p.views.is_empty());
}

/// Overloads list a name twice (and a name can be both a function and a procedure): one DDL read covers them, so
/// each name is there once
#[test]
fn a_routine_name_is_there_once() {
    let objs = SchemaObjects {
        tables: vec![],
        functions: strs(&["add_tax", "add_tax", "round_up"]),
        procedures: Some(strs(&["round_up"])),
        ..Default::default()
    };
    assert_eq!(plan(&objs).routines, ["add_tax", "round_up"]);
}

#[test]
fn an_empty_schema_plans_nothing() {
    assert_eq!(plan(&SchemaObjects::default()), Plan::default());
}

/// Only tables: no view or routine reads
#[test]
fn tables_only() {
    let objs = SchemaObjects { tables: vec![tree("b", "table"), tree("a", "table")], ..Default::default() };
    let p = plan(&objs);
    assert_eq!(p.tables, pairs(&[("a", "table"), ("b", "table")]));
    assert!(p.views.is_empty());
    assert!(p.routines.is_empty());
}

// ---------- ddl_body ----------

/// A Show DDL text starts with its header comments and a blank line: the snapshot keeps it from the first statement
#[test]
fn ddl_body_drops_the_header_before_the_first_statement() {
    let text = "-- shop_prod / shop / public\n-- Rebuilt from the catalog\n\ncreate table public.orders (\n  id bigint not null\n);\n";
    assert_eq!(ddl_body(text), "create table public.orders (\n  id bigint not null\n);\n");
}

/// Comments after the first statement are the DDL's own: they stay
#[test]
fn ddl_body_keeps_comments_after_the_first_statement() {
    let text = "-- header\ncreate view v as select 1;\n-- a note\ncomment on view v is 'x';\n";
    assert_eq!(ddl_body(text), "create view v as select 1;\n-- a note\ncomment on view v is 'x';\n");
}

#[test]
fn ddl_body_of_a_text_without_a_header_is_that_text() {
    assert_eq!(ddl_body("create table t (a int);\n"), "create table t (a int);\n");
}

#[test]
fn ddl_body_of_only_comments_is_empty() {
    assert_eq!(ddl_body("-- nothing here\n\n"), "");
    assert_eq!(ddl_body(""), "");
}

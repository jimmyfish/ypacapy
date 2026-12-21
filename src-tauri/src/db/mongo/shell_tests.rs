//! The mongosh method names, read once (the Method enum) instead of matched in three places: every name the shell
//! runs keeps the guard kind method_kind gave it, a name it doesn't know is refused with the words exec used, and a
//! parse error's box still points at its line and column with a caret. Expected values are the ones from before the
//! enum.
//!
//! The adapters at the top are the only place that names the shell's API: rename there if the shape moves.

use std::time::Duration;

use super::exec::plan;
use super::shell::{parse_command, parse_value, DbCall, Method, MongoGuard, Read};
use crate::db::kinds::{self, WriteKind};

// ---------- adapters ----------

/// The guard's (kind, what asks) for one statement, and whether it can't tell
fn guard(src: &str) -> (Vec<(&'static str, String)>, bool) {
    let cmd = parse_command(src).unwrap_or_else(|e| panic!("{src}: {}", e.message));
    let (ops, unknown) = kinds::ops_of::<MongoGuard>(&[cmd]);
    (ops.into_iter().map(|(k, o)| (k.name(), o)).collect(), unknown)
}

/// The one kind a statement asks about, None for a read
fn kind_of(src: &str) -> Option<&'static str> {
    let (ops, unknown) = guard(src);
    assert!(!unknown, "{src}: the shell can tell what it does");
    assert!(ops.len() <= 1, "{src}: {ops:?}");
    ops.first().map(|(k, _)| *k)
}

/// Why the shell won't run a statement: its words, whether it refuses while reading the text or when it would send.
/// Nothing reaches a server: the client below never connects.
async fn refusal(src: &str) -> String {
    let cmd = match parse_command(src) {
        Ok(c) => c,
        Err(e) => return e.message,
    };
    match plan(&cmd, 50, 0, Duration::from_secs(1)) {
        Err(m) => m,
        Ok(_) => panic!("{src}: planned without refusal"),
    }
}

// ---------- the guard kind of each method ----------

#[test]
fn collection_methods_keep_their_guard_kind() {
    let table: &[(&str, Option<&str>)] = &[
        ("find", None),
        ("findOne", None),
        ("countDocuments", None),
        ("estimatedDocumentCount", None),
        ("distinct", None),
        ("getIndexes", None),
        ("stats", None),
        ("aggregate", None),
        ("insertOne", Some("insert")),
        ("insertMany", Some("insert")),
        ("updateOne", Some("update")),
        ("updateMany", Some("update")),
        ("replaceOne", Some("update")),
        ("deleteOne", Some("delete")),
        ("deleteMany", Some("delete")),
        ("findOneAndUpdate", Some("findAndModify")),
        ("findOneAndReplace", Some("findAndModify")),
        ("findOneAndDelete", Some("findAndModify")),
        ("bulkWrite", Some("bulkWrite")),
        ("drop", Some("drop")),
        ("dropIndex", Some("drop")),
        ("createIndex", Some("create")),
        ("renameCollection", Some("rename")),
    ];
    for (m, want) in table {
        let src = format!("db.orders.{m}()");
        assert_eq!(kind_of(&src), *want, "{src}");
        // what asks is the method as written
        if let Some(k) = want {
            assert_eq!(guard(&src).0, vec![(*k, m.to_string())], "{src}");
        }
    }
}

#[test]
fn db_methods_keep_their_guard_kind() {
    let table: &[(&str, Option<&str>)] =
        &[("getCollectionNames()", None), ("stats()", None), ("getName()", None), ("createCollection('x')", Some("create")), ("dropDatabase()", Some("drop"))];
    for (call, want) in table {
        let src = format!("db.{call}");
        assert_eq!(kind_of(&src), *want, "{src}");
    }
}

#[test]
fn commands_and_pipelines_as_before() {
    assert_eq!(guard("db.runCommand({ dropDatabase: 1 })"), (vec![("drop", "dropDatabase".to_string())], false));
    assert_eq!(guard("db.adminCommand({ renameCollection: 'a.b', to: 'a.c' })"), (vec![("rename", "renameCollection".to_string())], false));
    assert_eq!(guard("db.runCommand({ ping: 1 })"), (vec![], false));
    assert_eq!(guard("db.runCommand({ profile: 1 })"), (vec![("create", "profile".to_string())], false));
    assert_eq!(guard("db.runCommand({ profile: -1 })"), (vec![], false));
    // one it doesn't know asks as unreadable
    assert_eq!(guard("db.runCommand({ frobnicate: 1 })"), (vec![], true));
    assert_eq!(guard("db.runCommand()"), (vec![], true));
    assert_eq!(guard("db.o.aggregate([{ $match: {} }, { $merge: { into: 'x' } }])"), (vec![("$out/$merge", "$merge".to_string())], false));
    assert_eq!(guard("db.o.aggregate([{ $out: 'x' }])"), (vec![("$out/$merge", "$out".to_string())], false));
    assert_eq!(guard("db.o.aggregate({ $match: {} }, { $out: 'x' })"), (vec![("$out/$merge", "$out".to_string())], false));
    assert_eq!(guard("db.o.aggregate([{ $match: {} }])"), (vec![], false));
}

#[test]
fn writes_the_shell_doesnt_run_still_ask_by_their_kind() {
    // method_kind knew these, exec never ran them: the guard asks first, the run then says it can't
    let table: &[(&str, &str)] = &[
        ("insert", "insert"),
        ("update", "update"),
        ("remove", "delete"),
        ("findAndModify", "findAndModify"),
        ("dropIndexes", "drop"),
        ("createIndexes", "create"),
        ("createView", "create"),
        ("createUser", "users"),
        ("dropUser", "users"),
        ("updateUser", "users"),
        ("grantRolesToUser", "users"),
        ("revokeRolesFromUser", "users"),
        ("dropAllUsersFromDatabase", "users"),
        ("createRole", "users"),
        ("dropRole", "users"),
    ];
    for (m, want) in table {
        let src = format!("db.orders.{m}()");
        assert_eq!(kind_of(&src), Some(*want), "{src}");
        assert_eq!(parse_command(&src).unwrap().method, Method::Unknown, "{src}");
    }
    // a collection's write called on db asks too, as method_kind did by name alone
    assert_eq!(kind_of("db.insertOne({})"), Some("insert"));
}

#[test]
fn the_name_is_read_once_on_db_or_on_a_collection() {
    let m = |src: &str| parse_command(src).unwrap().method;
    assert_eq!(m("db.orders.find()"), Method::Find);
    assert_eq!(m("db.orders.stats()"), Method::Read(Read::Stats));
    assert_eq!(m("db.stats()"), Method::Db(DbCall::Stats));
    assert_eq!(m("db.runCommand({ ping: 1 })"), Method::Db(DbCall::RunCommand));
    // db's calls on a collection, a collection's on db, and names nobody knows
    assert_eq!(m("db.orders.getName()"), Method::Unknown);
    assert_eq!(m("db.orders.runCommand({ ping: 1 })"), Method::Unknown);
    assert_eq!(m("db.insertOne({})"), Method::Unknown);
    assert_eq!(m("db.orders.frobnicate()"), Method::Unknown);
}

// ---------- names the shell doesn't run ----------

#[tokio::test]
#[ignore = "makes a MongoDB client, whose monitor dials 127.0.0.1:1"]
async fn an_unknown_method_is_refused_in_the_same_words() {
    assert_eq!(refusal("db.orders.frobnicate({})").await, "Capy doesn't know db.orders.frobnicate()");
    assert_eq!(refusal("db.system.profile.frobnicate()").await, "Capy doesn't know db.system.profile.frobnicate()");
    assert_eq!(refusal("db.frobnicate()").await, "Capy doesn't know db.frobnicate()");
    assert_eq!(refusal("db.orders.bulkWrite([])").await, "Capy can't run bulkWrite() yet. Run each write on its own.");
    assert_eq!(refusal("db.orders.insert({})").await, "Capy doesn't know db.orders.insert()");
    assert_eq!(refusal("db.orders.getName()").await, "Capy doesn't know db.orders.getName()");
    assert_eq!(refusal("db.orders.runCommand({ ping: 1 })").await, "Capy doesn't know db.orders.runCommand()");
    assert_eq!(refusal("db.insertOne({})").await, "Capy doesn't know db.insertOne()");
    assert_eq!(refusal("db.getName().foo()").await, "Capy doesn't run .foo() after db.getName()");
}

// ---------- a parse error's box (TextErr) ----------

#[test]
fn a_parse_error_says_where_with_a_caret() {
    let src = r#"{ status: { $in: ["paid" "shipped"] } }"#;
    let e = parse_value(src).unwrap_err();
    assert_eq!(e.message, "Expected , or ] after \"paid\"");
    assert_eq!(e.says(src), format!("Expected , or ] after \"paid\" at line 1, column 26\n{src}\n{}^", " ".repeat(25)));
}

#[test]
fn the_caret_counts_characters_on_the_line_it_is_on() {
    // line 3: the é two lines up doesn't move it
    let src = "{\n  a: 'é',\n  b: \"open\n}";
    let e = parse_value(src).unwrap_err();
    assert_eq!(e.says(src), "A string is not closed before the end of its line at line 3, column 6\n  b: \"open\n     ^");
    // the é and ü before it on its own line count one character each, not two bytes
    let src = r#"{ "é": "ü" 1 }"#;
    let e = parse_value(src).unwrap_err();
    assert_eq!(e.says(src), format!("Expected , or }} after the value of é at line 1, column 12\n{src}\n{}^", " ".repeat(11)));
}

#[test]
fn a_statement_error_at_the_start() {
    let src = "show dbs";
    let e = parse_command(src).unwrap_err();
    assert_eq!(e.says(src), "Capy doesn't run show. Pick the database in the query line, and see collections in the sidebar at line 1, column 1\nshow dbs\n^");
    let src = "// note\ndb.a.find(); db.b.find()";
    let e = parse_command(src).unwrap_err();
    assert_eq!(
        e.says(src),
        "Capy runs one statement at a time. Select the one to run, or remove the rest at line 2, column 14\ndb.a.find(); db.b.find()\n             ^"
    );
}

#[test]
fn isodate_non_ascii_returns_parse_error_without_panicking() {
    // >= 16 bytes with a multi-byte UTF-8 character straddling byte index 16
    assert!(parse_value(r#"ISODate("2026-01-01éééééé")"#).is_err());
    assert!(parse_value(r#"ISODate("日本語テスト文字列")"#).is_err());
}

#[test]
fn timestamp_out_of_range_returns_parse_error() {
    assert!(parse_value("Timestamp(-1, 0)").is_err());
    assert!(parse_value("Timestamp(5000000000, 0)").is_err());
    assert!(parse_value("Timestamp(0, -1)").is_err());
    assert!(parse_value("Timestamp(0, 5000000000)").is_err());
    assert!(parse_value("Timestamp({ t: -1, i: 0 })").is_err());
    assert!(parse_value("Timestamp({ t: 5000000000, i: 0 })").is_err());
    assert!(parse_value("Timestamp(0, 1)").is_ok());
    assert!(parse_value("Timestamp(4294967295, 1)").is_ok());
}

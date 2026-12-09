//! supabase.rs's tests: the engine on the PostgreSQL driver, which way a connection reaches Supabase (Session pooler,
//! Transaction pooler, direct), and the search_path helpers the transaction pooler's runs lean on

use super::supabase::{missing_relation, qualify_at, search_path_set, TxPooler};
use super::Dialect;
use crate::conns::{Conn, Engine, SupabaseWay};

/// A connection on `engine` to `host` and `port`, everything else at its default. Read from JSON so the fields this
/// test doesn't name keep their serde defaults, whatever fields Conn gains later.
fn conn_at(engine: Engine, host: Option<&str>, port: Option<u16>) -> Conn {
    serde_json::from_value(serde_json::json!({
        "id": "sb-test",
        "name": "test",
        "engine": engine,
        "host": host,
        "port": port,
        "database": "postgres",
        "user": "postgres.abcdefghijklmnop",
    }))
    .expect("a conn")
}

fn supabase(host: &str, port: Option<u16>) -> Conn {
    conn_at(Engine::Supabase, Some(host), port)
}

const POOLER: &str = "aws-0-us-east-1.pooler.supabase.com";
const DIRECT: &str = "db.abcdefghijklmnop.supabase.co";

#[test]
fn supabase_runs_on_the_postgres_driver() {
    assert_eq!(Dialect::of(Engine::Supabase).map(|d| d.engine), Some(Engine::Postgres));
    assert_eq!(Engine::Supabase.default_port(), 5432);
    assert_eq!(Engine::Supabase.label(), "Supabase");
}

#[test]
fn supabase_engine_round_trips_as_supabase() {
    assert_eq!(serde_json::to_value(Engine::Supabase).unwrap(), serde_json::json!("supabase"));
    assert_eq!(serde_json::from_str::<Engine>("\"supabase\"").unwrap(), Engine::Supabase);
    // a whole connection keeps its engine through a save and a read
    let c = supabase(POOLER, Some(6543));
    let v = serde_json::to_value(&c).unwrap();
    assert_eq!(v["engine"], "supabase");
    let back: Conn = serde_json::from_value(v).unwrap();
    assert_eq!(back.engine, Engine::Supabase);
    assert_eq!((back.host.as_deref(), back.port), (Some(POOLER), Some(6543)));
}

#[test]
fn way_labels() {
    assert_eq!(SupabaseWay::Session.label(), "Session pooler");
    assert_eq!(SupabaseWay::Transaction.label(), "Transaction pooler");
    assert_eq!(SupabaseWay::Direct.label(), "direct");
}

#[test]
fn pooler_on_5432_is_the_session_pooler() {
    assert_eq!(supabase(POOLER, Some(5432)).supabase_way(), Some(SupabaseWay::Session));
}

#[test]
fn pooler_on_6543_is_the_transaction_pooler() {
    assert_eq!(supabase(POOLER, Some(6543)).supabase_way(), Some(SupabaseWay::Transaction));
}

/// no port means 5432, so the session pooler
#[test]
fn pooler_without_a_port_is_the_session_pooler() {
    assert_eq!(supabase(POOLER, None).supabase_way(), Some(SupabaseWay::Session));
}

#[test]
fn pooler_host_matches_in_any_case_and_trimmed() {
    assert_eq!(supabase("AWS-0-US-EAST-1.POOLER.SUPABASE.COM", Some(6543)).supabase_way(), Some(SupabaseWay::Transaction));
    assert_eq!(supabase("Aws-0-Eu-West-2.Pooler.Supabase.Com", None).supabase_way(), Some(SupabaseWay::Session));
    assert_eq!(supabase("  aws-0-us-east-1.pooler.supabase.com  ", Some(6543)).supabase_way(), Some(SupabaseWay::Transaction));
}

#[test]
fn db_host_is_direct() {
    assert_eq!(supabase(DIRECT, None).supabase_way(), Some(SupabaseWay::Direct));
    assert_eq!(supabase(DIRECT, Some(5432)).supabase_way(), Some(SupabaseWay::Direct));
}

#[test]
fn other_hosts_are_no_way() {
    assert_eq!(supabase("localhost", Some(6543)).supabase_way(), None);
    assert_eq!(supabase("db.example.com", Some(5432)).supabase_way(), None);
    // a lookalike that only contains the pooler's name
    assert_eq!(supabase("pooler.supabase.com.example.com", Some(6543)).supabase_way(), None);
    assert_eq!(conn_at(Engine::Supabase, None, Some(6543)).supabase_way(), None);
}

/// the way belongs to the Supabase engine only: a PostgreSQL connection on the same host has none
#[test]
fn postgres_engine_on_a_supabase_host_is_no_way() {
    assert_eq!(conn_at(Engine::Postgres, Some(POOLER), Some(6543)).supabase_way(), None);
    assert_eq!(conn_at(Engine::Postgres, Some(POOLER), Some(5432)).supabase_way(), None);
    assert_eq!(conn_at(Engine::Postgres, Some(DIRECT), None).supabase_way(), None);
    assert!(!conn_at(Engine::Postgres, Some(POOLER), Some(6543)).tx_pooler());
}

#[test]
fn tx_pooler_only_on_the_transaction_pooler() {
    assert!(supabase(POOLER, Some(6543)).tx_pooler());
    assert!(supabase("AWS-0-US-EAST-1.POOLER.SUPABASE.COM", Some(6543)).tx_pooler());
    assert!(!supabase(POOLER, Some(5432)).tx_pooler());
    assert!(!supabase(POOLER, None).tx_pooler());
    assert!(!supabase(DIRECT, Some(6543)).tx_pooler());
    assert!(!supabase("localhost", Some(6543)).tx_pooler());
}

#[test]
fn search_path_set_reads_the_first_schema() {
    assert_eq!(search_path_set("set search_path to storage").as_deref(), Some("storage"));
    assert_eq!(search_path_set("set search_path to storage;").as_deref(), Some("storage"));
    assert_eq!(search_path_set("set search_path = storage, public").as_deref(), Some("storage"));
    assert_eq!(search_path_set("SET search_path = \"My Schema\", public;").as_deref(), Some("My Schema"));
    assert_eq!(search_path_set("SET SEARCH_PATH TO auth").as_deref(), Some("auth"));
    assert_eq!(search_path_set("set session search_path to auth").as_deref(), Some("auth"));
    assert_eq!(search_path_set("SET SESSION search_path = auth;").as_deref(), Some("auth"));
}

#[test]
fn search_path_set_ignores_anything_else() {
    // LOCAL ends with the transaction, which on the pooler is the run itself
    assert_eq!(search_path_set("set local search_path to storage"), None);
    assert_eq!(search_path_set("select 1"), None);
    assert_eq!(search_path_set("show search_path"), None);
    assert_eq!(search_path_set("set search_path to storage; select 1"), None);
    assert_eq!(search_path_set("select 1; set search_path to storage"), None);
    assert_eq!(search_path_set("set statement_timeout = 5"), None);
    assert_eq!(search_path_set(""), None);
}

#[test]
fn search_path_set_reads_past_comments_and_quotes() {
    // read from sqlparser's tokens: comments are no part of the SET, and a quote doubled inside is the quote
    assert_eq!(search_path_set("set search_path to storage -- for the bucket tables\n").as_deref(), Some("storage"));
    assert_eq!(search_path_set("/* here */ set search_path = 'auth';").as_deref(), Some("auth"));
    assert_eq!(search_path_set("set search_path to \"we\"\"re\", public").as_deref(), Some("we\"re"));
    assert_eq!(search_path_set("set search_path to \"$user\", storage").as_deref(), Some("storage"));
    // text that doesn't tokenize, and a qualified name, are no SET of search_path
    assert_eq!(search_path_set("set search_path to 'storage"), None);
    assert_eq!(search_path_set("set search_path to a.b"), None);
}

#[test]
fn only_the_lead_sets_completion_is_kept_out() {
    let pooler = TxPooler::default();
    let mut sent = pooler.start(Some("storage"));
    assert_eq!(sent.wrap("select 1"), "set local search_path to \"storage\"; select 1");
    let mut mark = crate::console::start();
    // the first CommandComplete is the lead SET's; the person's own come after it
    assert!(sent.lead_ends(&mut mark));
    assert!(!sent.lead_ends(&mut mark));
    // public, or no schema: nothing goes before the text, so every CommandComplete is the person's
    let mut plain = pooler.start(Some("public"));
    assert_eq!(plain.wrap("select 1"), "select 1");
    assert!(!plain.lead_ends(&mut mark));
}

#[test]
fn missing_relation_names_the_table() {
    assert_eq!(missing_relation("relation \"objects\" does not exist").as_deref(), Some("objects"));
    assert_eq!(missing_relation("relation \"storage.objects\" does not exist").as_deref(), Some("storage.objects"));
    assert_eq!(missing_relation("column \"name\" does not exist"), None);
    assert_eq!(missing_relation("permission denied for table objects"), None);
    assert_eq!(missing_relation(""), None);
}

#[test]
fn qualify_at_puts_the_schema_before_the_position() {
    assert_eq!(qualify_at("select name from objects;", 18, "storage"), "select name from storage.objects;");
    // position 1: the very start
    assert_eq!(qualify_at("objects", 1, "storage"), "storage.objects");
}

/// PostgreSQL's position counts characters: a multi-byte one earlier in the text must not shift it
#[test]
fn qualify_at_counts_characters_not_bytes() {
    let sql = "-- café\nselect name from objects;";
    // "-- café\n" is 8 characters (9 bytes), "select name from " 17 more: objects starts at character 26
    assert_eq!(qualify_at(sql, 26, "storage"), "-- café\nselect name from storage.objects;");
    let sql = "select 'ñandú' as x, name from objects";
    // the character position of "objects", 1-based, as the server would report it
    let pos = sql[..sql.find("objects").unwrap()].chars().count() + 1;
    assert_eq!(pos, 32);
    assert_eq!(qualify_at(sql, pos, "storage"), "select 'ñandú' as x, name from storage.objects");
}

#[test]
fn qualify_at_quotes_a_schema_that_needs_it() {
    assert_eq!(qualify_at("select name from objects;", 18, "My Schema"), "select name from \"My Schema\".objects;");
    assert_eq!(qualify_at("select name from objects;", 18, "auth"), "select name from auth.objects;");
}

// The transaction pooler's run (`set search_path to <schema>; <sql>` as one text, the SET's result dropped, and a
// 42P01 worded "There's no table … in …" with a Use <S>.<name> fix after an earlier run's SET) has no live test here:
// the run path reads the password from the keychain only (password_for), and where an earlier run's search_path is
// remembered isn't in the code yet, so wiring one would mean guessing at internals.

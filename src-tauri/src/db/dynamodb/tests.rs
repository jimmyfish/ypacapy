//! dynamodb.rs's tests: PartiQL cut into statements and read for its table, index and key; items as the grid shows
//! them; DynamoDB's errors in words. The live test runs on DynamoDB Local (ignored without it).

use std::collections::HashMap;

use aws_sdk_dynamodb::primitives::Blob;
use aws_sdk_dynamodb::types::AttributeValue;
use serde_json::json;

use super::errors::{cancel_index, sso_command, test_words, words, Code, DErr, DyDb, Said};
use super::partiql::{target, with_index, Target, Verb};
use super::values::{cell, join_types, to_set};
use super::*;
use crate::conns::{AwsAuth, Conn};
use crate::db::edits::EditRequest;
use crate::db::{Ctx, ResultSet, Rows, RunOutcome, RunRequest};
use crate::guard::{self, GuardState, PartiqlUnit};
use crate::settings::SettingsState;
use crate::store::LocalStore;

/// A DynamoDB connection with nothing set but its engine. Read from TOML, as connections.toml is, so it never misses
/// a field another engine adds.
fn dy_conn() -> Conn {
    toml::from_str("id = \"\"\nname = \"test\"\nengine = \"dynamodb\"\n").unwrap()
}

// ---------- PartiQL ----------

/// The statements the run sends, as written. They are the guard's own cut (`guard::script`), so the guard asks about
/// exactly these: every split here is also checked against the guard's reading of the same text.
fn split(text: &str) -> Vec<String> {
    let (units, c) = guard::script::<PartiqlUnit>(text);
    let sent: Vec<String> = units.iter().map(|u| text[u.range.clone()].to_string()).collect();
    let read: Vec<String> = c.cuts.iter().map(|x| text[x.text.clone()].to_string()).collect();
    assert_eq!(sent, read, "the run and the guard cut {text:?} differently");
    assert_eq!(c.stmts.len(), sent.len(), "the guard read {text:?} as {} statements", c.stmts.len());
    sent
}

/// The one statement of `text`, as the run reads it
fn unit(text: &str) -> PartiqlUnit {
    let (mut units, _) = guard::script::<PartiqlUnit>(text);
    assert_eq!(units.len(), 1, "{text:?} is one statement");
    units.remove(0)
}

#[test]
fn statements_split_at_top_level_semicolons() {
    assert_eq!(split(r#"select * from "orders"; select * from "items""#), [r#"select * from "orders""#, r#"select * from "items""#]);
    assert_eq!(
        split("select * from \"orders\";\nupdate \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1';\n"),
        ["select * from \"orders\"", "update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'",]
    );
    // one statement, no semicolon: as it is
    assert_eq!(split(r#"select * from "orders""#), [r#"select * from "orders""#]);
}

#[test]
fn semicolons_in_quotes_are_text() {
    // in a string
    let s = "update \"orders\" set \"note\" = 'ring twice; leave at door' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'";
    assert_eq!(split(s), [s]);
    // in a quoted name
    let s = r#"select "odd;name" from "orders""#;
    assert_eq!(split(s), [s]);
    // '' is a quote in the string, not its end: the semicolon after it is still inside
    let s = "update \"orders\" set \"note\" = 'it''s; fine' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'";
    assert_eq!(split(&format!("{s}; select * from \"orders\"")), [s, "select * from \"orders\""]);
    // "" in a quoted name likewise
    let s = r#"select "a"";b" from "orders""#;
    assert_eq!(split(&format!("{s};select 1 from \"orders\"")), [s, "select 1 from \"orders\""]);
    // in a comment, of either kind
    let s = "select * from \"orders\" -- one; or two\nwhere \"customer_id\" = 'C1'";
    assert_eq!(split(&format!("{s};\nselect * from \"items\"")), [s, "select * from \"items\""]);
    let s = "select * from \"orders\" /* not; here */ where \"customer_id\" = 'C1'";
    assert_eq!(split(s), [s]);
    // in a bag's strings and a tuple's
    let s = "select * from \"orders\" where \"status\" in <<'paid;packed', 'sent'>>";
    assert_eq!(split(&format!("{s}; select * from \"items\"")), [s, "select * from \"items\""]);
    let s = "insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O;9', 'tags': <<'a;b'>>}";
    assert_eq!(split(s), [s]);
}

#[test]
fn blank_and_comment_only_pieces_go() {
    assert_eq!(split("select * from \"orders\";\n\n;  ;\n"), ["select * from \"orders\""]);
    assert_eq!(split("select * from \"orders\";\n-- only a note\n"), ["select * from \"orders\""]);
    assert_eq!(split("select * from \"orders\"; /* only a note */ ;"), ["select * from \"orders\""]);
    assert!(split("").is_empty());
    assert!(split("  ;\n ;\t").is_empty());
    assert!(split("-- nothing to run\n").is_empty());
}

fn t(stmt: &str) -> Target {
    target(&unit(stmt)).unwrap_or_else(|| panic!("no target in {stmt}"))
}

/// `with_index` on the run's one statement
fn indexed(text: &str, table: &str, index: &str) -> String {
    with_index(text, &unit(text), table, index)
}

fn has(v: &[String], name: &str) -> bool {
    v.iter().any(|x| x == name)
}

#[test]
fn target_reads_the_table_and_the_index() {
    let x = t(r#"select * from "orders" where "customer_id" = 'C1'"#);
    assert!(matches!(x.verb, Verb::Select));
    assert_eq!(x.table, "orders");
    assert_eq!(x.index, None);
    let x = t(r#"select * from "orders"."by_status" where "status" = 'unpaid'"#);
    assert!(matches!(x.verb, Verb::Select));
    assert_eq!((x.table.as_str(), x.index.as_deref()), ("orders", Some("by_status")));
    // no where at all: nothing given, nothing filtered
    let x = t(r#"select * from "orders""#);
    assert_eq!(x.table, "orders");
    assert!(x.eq.is_empty() && x.filtered.is_empty());
}

#[test]
fn target_reads_the_equalities() {
    let x = t(r#"select * from "orders" where "customer_id" = 'X' and "order_id" = 'Y'"#);
    assert_eq!(x.eq.len(), 2, "{:?}", x.eq);
    assert!(has(&x.eq, "customer_id") && has(&x.eq, "order_id"), "{:?}", x.eq);
    assert!(has(&x.filtered, "customer_id") && has(&x.filtered, "order_id"), "{:?}", x.filtered);
    // IN gives the attribute too
    let x = t(r#"select * from "orders" where "status" IN ('a','b')"#);
    assert_eq!(x.eq, ["status"]);
    assert_eq!(x.filtered, ["status"]);
    // a comparison that isn't = filters but gives nothing
    let x = t(r#"select * from "orders" where "customer_id" = 'C1' and "total" > 10"#);
    assert_eq!(x.eq, ["customer_id"]);
    assert!(has(&x.filtered, "customer_id") && has(&x.filtered, "total"), "{:?}", x.filtered);
    // OR at the top: no attribute is given for every item
    let x = t(r#"select * from "orders" where "customer_id" = 'C1' or "status" = 'paid'"#);
    assert!(x.eq.is_empty(), "{:?}", x.eq);
    assert!(has(&x.filtered, "customer_id") && has(&x.filtered, "status"), "{:?}", x.filtered);
    // "and" in a string is no AND
    let x = t(r#"select * from "orders" where "status" = 'paid and packed'"#);
    assert_eq!(x.eq, ["status"]);
    assert_eq!(x.filtered, ["status"]);
}

#[test]
fn target_keywords_in_any_case() {
    let x = t(r#"SELECT * FROM "orders" WHERE "customer_id" = 'X' AND "order_id" = 'Y'"#);
    assert!(matches!(x.verb, Verb::Select));
    assert_eq!(x.table, "orders");
    assert_eq!(x.eq.len(), 2, "{:?}", x.eq);
    let x = t(r#"Select * From "orders"."by_status" Where "status" In ('unpaid')"#);
    assert_eq!((x.table.as_str(), x.index.as_deref()), ("orders", Some("by_status")));
    assert_eq!(x.eq, ["status"]);
    let x = t(r#"  exists(select * from "orders" where "customer_id" = 'C1' and "order_id" = 'O1')"#);
    assert!(matches!(x.verb, Verb::Exists));
}

#[test]
fn target_of_writes() {
    let x = t("insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O9', 'status': 'unpaid'}");
    assert!(matches!(x.verb, Verb::Insert));
    assert_eq!(x.table, "orders");
    let x = t(r#"INSERT INTO "orders" VALUE {'customer_id': 'C1', 'order_id': 'O9'}"#);
    assert!(matches!(x.verb, Verb::Insert));
    assert_eq!(x.table, "orders");
    // the where names the item; what SET writes isn't filtered on
    let x = t(r#"update "orders" set "status" = 'paid' where "customer_id" = 'C1' and "order_id" = 'O1'"#);
    assert!(matches!(x.verb, Verb::Update));
    assert_eq!(x.table, "orders");
    assert!(has(&x.eq, "customer_id") && has(&x.eq, "order_id"), "{:?}", x.eq);
    assert!(!has(&x.filtered, "status"), "{:?}", x.filtered);
    let x = t(r#"UPDATE "orders" REMOVE "coupon" WHERE "customer_id" = 'C1' AND "order_id" = 'O1' AND "coupon" = 'DEC-SALE'"#);
    assert!(matches!(x.verb, Verb::Update));
    assert_eq!(x.table, "orders");
    assert!(has(&x.filtered, "coupon"), "{:?}", x.filtered);
    let x = t(r#"delete from "orders" where "customer_id" = 'C1' and "order_id" = 'O1'"#);
    assert!(matches!(x.verb, Verb::Delete));
    assert_eq!(x.table, "orders");
    assert_eq!(x.eq.len(), 2, "{:?}", x.eq);
}

#[test]
fn with_index_rewrites_only_the_from_table() {
    assert_eq!(
        indexed(r#"select * from "orders" where "status" = 'unpaid'"#, "orders", "by_status"),
        r#"select * from "orders"."by_status" where "status" = 'unpaid'"#
    );
    // the rest of the statement byte for byte: case, spacing, line breaks, a trailing comment (a `;` in it is no cut)
    assert_eq!(
        indexed("SELECT  \"status\",\"total\"\nFROM   \"orders\"  WHERE \"status\" = 'unpaid' -- late ones;", "orders", "by_status"),
        "SELECT  \"status\",\"total\"\nFROM   \"orders\".\"by_status\"  WHERE \"status\" = 'unpaid' -- late ones;"
    );
    assert_eq!(
        with_index(
            "select 1 from \"items\";\nselect * from \"orders\" where \"status\" = 'unpaid';",
            &guard::script::<PartiqlUnit>("select 1 from \"items\";\nselect * from \"orders\" where \"status\" = 'unpaid';").0[1],
            "orders",
            "by_status"
        ),
        "select * from \"orders\".\"by_status\" where \"status\" = 'unpaid'"
    );
    // the table's name elsewhere (a string, an attribute) stays
    assert_eq!(
        indexed(r#"select "orders" from "orders" where "ref" = 'from "orders"'"#, "orders", "by_status"),
        r#"select "orders" from "orders"."by_status" where "ref" = 'from "orders"'"#
    );
}

// ---------- values ----------

fn s(v: &str) -> AttributeValue {
    AttributeValue::S(v.into())
}

fn n(v: &str) -> AttributeValue {
    AttributeValue::N(v.into())
}

fn item(pairs: &[(&str, AttributeValue)]) -> HashMap<String, AttributeValue> {
    pairs.iter().map(|(k, v)| (k.to_string(), v.clone())).collect()
}

/// A document cell's text as JSON (a map's keys come in no set order), with its tag
fn json_of(v: &AttributeValue) -> (serde_json::Value, &'static str) {
    let (text, tag) = cell(v);
    let text = text.unwrap_or_else(|| panic!("no text for {v:?}"));
    (serde_json::from_str(&text).unwrap_or_else(|e| panic!("{text}: {e}")), tag)
}

#[test]
fn scalars_read_as_sent() {
    assert_eq!(cell(&s("unpaid")), (Some("unpaid".to_string()), "S"));
    assert_eq!(cell(&s("")), (Some(String::new()), "S"));
    // the number text as DynamoDB sends it, trailing zero and all
    assert_eq!(cell(&n("24.90")), (Some("24.90".to_string()), "N"));
    assert_eq!(cell(&n("-3")), (Some("-3".to_string()), "N"));
    assert_eq!(cell(&AttributeValue::Bool(true)), (Some("true".to_string()), "BOOL"));
    assert_eq!(cell(&AttributeValue::Bool(false)), (Some("false".to_string()), "BOOL"));
    // NULL is the grid's null
    assert_eq!(cell(&AttributeValue::Null(true)), (None, "NULL"));
    // bytes as hex, as other engines show them
    assert_eq!(cell(&AttributeValue::B(Blob::new(vec![0xca, 0xfe]))), (Some("0xcafe".to_string()), "B"));
}

#[test]
fn documents_are_json() {
    let m = AttributeValue::M(item(&[
        ("sku", s("CAPY-MUG")),
        ("qty", n("2")),
        ("gift", AttributeValue::Bool(true)),
        ("note", AttributeValue::Null(true)),
        ("tags", AttributeValue::L(vec![s("a"), n("3")])),
        ("box", AttributeValue::M(item(&[("w", n("10"))]))),
    ]));
    assert_eq!(json_of(&m), (json!({"sku": "CAPY-MUG", "qty": 2, "gift": true, "note": null, "tags": ["a", 3], "box": {"w": 10}}), "M"));
    let l = AttributeValue::L(vec![n("1"), s("two"), AttributeValue::Bool(false), AttributeValue::Null(true), AttributeValue::M(item(&[("k", n("5"))]))]);
    assert_eq!(json_of(&l), (json!([1, "two", false, null, {"k": 5}]), "L"));
    // a decimal inside is a JSON number, not a string
    let (v, _) = json_of(&AttributeValue::L(vec![n("24.90")]));
    assert!(v[0].is_number(), "{v}");
    // bytes inside a document: base64
    let (v, _) = json_of(&AttributeValue::M(item(&[("raw", AttributeValue::B(Blob::new(vec![0xca, 0xfe])))])));
    assert_eq!(v, json!({"raw": "yv4="}));
    assert_eq!(json_of(&AttributeValue::M(HashMap::new())), (json!({}), "M"));
    assert_eq!(json_of(&AttributeValue::L(vec![])), (json!([]), "L"));
}

#[test]
fn sets_are_json_arrays() {
    assert_eq!(json_of(&AttributeValue::Ss(vec!["gift".into(), "sale".into()])), (json!(["gift", "sale"]), "SS"));
    let (v, tag) = json_of(&AttributeValue::Ns(vec!["1".into(), "2.5".into()]));
    assert_eq!(tag, "NS");
    assert_eq!(v[0], json!(1));
    assert!(v[1].is_number(), "{v}");
    assert_eq!(v.as_array().map(Vec::len), Some(2));
    assert_eq!(json_of(&AttributeValue::Bs(vec![Blob::new(vec![0xca, 0xfe])])), (json!(["yv4="]), "BS"));
}

#[test]
fn types_join_first_seen() {
    assert_eq!(join_types(&["S"]), "S");
    assert_eq!(join_types(&["S", "S", "S"]), "S");
    assert_eq!(join_types(&["S", "NULL", "S"]), "S, NULL");
    assert_eq!(join_types(&["NULL", "S", "NULL"]), "NULL, S");
    assert_eq!(join_types(&["N", "S", "M", "S", "N"]), "N, S, M");
    assert_eq!(join_types(&[]), "");
}

fn keys() -> Vec<(String, &'static str)> {
    vec![("customer_id".to_string(), "partition"), ("order_id".to_string(), "sort")]
}

fn col_at(set: &ResultSet, name: &str) -> usize {
    set.columns
        .iter()
        .position(|c| c.name == name)
        .unwrap_or_else(|| panic!("no column {name} in {:?}", set.columns.iter().map(|c| &c.name).collect::<Vec<_>>()))
}

#[test]
fn items_become_a_result_set() {
    let items = [
        item(&[("status", s("paid")), ("order_id", s("O1")), ("total", n("24.90")), ("customer_id", s("C1"))]),
        item(&[("customer_id", s("C1")), ("gift", AttributeValue::Bool(true)), ("order_id", s("O2")), ("status", AttributeValue::Null(true))]),
    ];
    let set = to_set(&items, &keys(), None);
    let names: Vec<&str> = set.columns.iter().map(|c| c.name.as_str()).collect();
    // the key first, partition then sort; then the attributes as first seen: the first item's (in whatever order its
    // map gives them), then what only the second has
    assert_eq!(&names[..2], ["customer_id", "order_id"]);
    assert_eq!(names.len(), 5, "{names:?}");
    let mut first: Vec<&str> = names[2..4].to_vec();
    first.sort();
    assert_eq!(first, ["status", "total"]);
    assert_eq!(names[4], "gift");

    // the key marks; other columns have none
    assert_eq!(set.columns[0].key.as_deref(), Some("partition"));
    assert_eq!(set.columns[1].key.as_deref(), Some("sort"));
    assert!(set.columns[2..].iter().all(|c| c.key.is_none()));

    // a column's type: its tag, or the tags its items have, first seen; an absent attribute adds none
    let (status, total, gift) = (col_at(&set, "status"), col_at(&set, "total"), col_at(&set, "gift"));
    assert_eq!(set.columns[0].ty, "S");
    assert_eq!(set.columns[status].ty, "S, NULL");
    assert_eq!(set.columns[total].ty, "N");
    assert_eq!(set.columns[gift].ty, "BOOL");

    // the cells
    assert_eq!(set.rows.len(), 2);
    assert_eq!(set.rows[0][0].as_deref(), Some("C1"));
    assert_eq!(set.rows[0][1].as_deref(), Some("O1"));
    assert_eq!(set.rows[0][total].as_deref(), Some("24.90"));
    assert_eq!(set.rows[1][1].as_deref(), Some("O2"));
    assert_eq!(set.rows[1][gift].as_deref(), Some("true"));

    // missing: the item lacks the attribute. NULL is a value: None in the cell but not missing
    let missing = set.missing.as_ref().expect("a missing matrix when an item lacks an attribute");
    assert_eq!(missing.len(), 2);
    assert!(missing.iter().all(|r| r.len() == 5));
    assert!(missing[0][gift]);
    assert!(missing[1][total]);
    assert!(!missing[1][status]);
    assert_eq!(set.rows[1][status], None);
    assert!(!missing[0][0] && !missing[0][1] && !missing[1][0] && !missing[1][1]);
    assert!(!missing[0][status] && !missing[0][total] && !missing[1][gift]);
}

#[test]
fn a_select_list_orders_the_columns() {
    let items = [
        item(&[("customer_id", s("C1")), ("order_id", s("O1")), ("status", s("paid")), ("total", n("5"))]),
        item(&[("customer_id", s("C2")), ("order_id", s("O1"))]),
    ];
    let select = ["status".to_string(), "customer_id".to_string(), "nope".to_string()];
    let set = to_set(&items, &keys(), Some(&select[..]));
    let names: Vec<&str> = set.columns.iter().map(|c| c.name.as_str()).collect();
    assert_eq!(names, ["status", "customer_id", "nope"]);
    assert_eq!(set.columns[1].key.as_deref(), Some("partition"));
    assert_eq!(set.columns[0].key, None);
    assert_eq!(set.rows[0], [Some("paid".to_string()), Some("C1".to_string()), None]);
    let missing = set.missing.as_ref().unwrap();
    // no item has it: missing everywhere
    assert!(missing[0][2] && missing[1][2]);
    assert!(missing[1][0]);
    assert!(!missing[0][0] && !missing[0][1] && !missing[1][1]);
}

#[test]
fn no_items_no_rows() {
    let set = to_set(&[], &keys(), None);
    assert!(set.rows.is_empty());
}

// ---------- errors ----------

#[test]
fn a_cancelled_transaction_names_its_statement() {
    let c = |v: &[Option<&str>]| v.iter().map(|x| x.map(str::to_string)).collect::<Vec<_>>();
    assert_eq!(cancel_index(&c(&[None, Some("None"), Some("ConditionalCheckFailed")])), Some(2));
    assert_eq!(cancel_index(&c(&[Some("ConditionalCheckFailed"), Some("None")])), Some(0));
    assert_eq!(cancel_index(&c(&[Some("None"), Some("DuplicateItem"), Some("ConditionalCheckFailed")])), Some(1));
    assert_eq!(cancel_index(&c(&[None, None])), None);
    assert_eq!(cancel_index(&c(&[Some("None"), Some("None")])), None);
    assert_eq!(cancel_index(&[]), None);
}

#[test]
fn error_codes_read_the_same_by_either_name() {
    // an exception's code and a cancelled transaction's reason name the same thing
    for (a, b) in [
        ("ValidationException", "ValidationError"),
        ("DuplicateItemException", "DuplicateItem"),
        ("ConditionalCheckFailedException", "ConditionalCheckFailed"),
        ("ProvisionedThroughputExceededException", "ThrottlingError"),
        ("TransactionConflictException", "TransactionConflict"),
        ("ExpiredTokenException", "ExpiredToken"),
        ("UnrecognizedClientException", "InvalidClientTokenId"),
        ("InvalidSignatureException", "SignatureDoesNotMatch"),
    ] {
        assert_eq!(Code::of(a), Code::of(b), "{a} and {b}");
        assert_ne!(Code::of(a), Code::Other, "{a}");
    }
    assert_eq!(Code::of("AccessDeniedException"), Code::AccessDenied);
    assert_eq!(Code::of("SomethingNew"), Code::Other);
}

#[test]
fn a_refused_key_reads_the_same_in_test_and_a_run() {
    let c = dy_conn();
    let e = DyDb::service("UnrecognizedClientException", "The security token included in the request is invalid.");
    let said = Said { conn: &c, region: None, table: None, verb: None, shape: None };
    let run = words(&e, &said);
    assert_eq!(run.title, "AWS doesn't know this access key");
    assert_eq!(run.hint.as_deref(), Some("Check the key ID and secret, and the session token if the key starts with ASIA."));
    assert_eq!(
        test_words(&DErr::Server(e), &c, "us-east-1", None, "test"),
        "AWS doesn't know this access key: UnrecognizedClientException, the security token included in the request is invalid. Check the key ID and secret, and the session token if the key starts with ASIA."
    );
    // a cancelled save's changed item, told apart from a failed condition by what failed, not by the code's spelling
    let changed = DyDb::Cancelled { code: "ConditionalCheckFailed".into(), kind: Code::ConditionFailed, message: String::new() };
    assert_eq!(words(&changed, &said).title, "Item changed since this page was read");
    assert_eq!(words(&DyDb::service("ConditionalCheckFailedException", ""), &said).title, "The item didn't match the condition");
}

#[test]
fn an_expired_sign_in_names_the_step_to_take_again() {
    let c: Conn = toml::from_str("id = \"\"\nname = \"test\"\nengine = \"dynamodb\"\nawsProfile = \"shop-prod\"\n").unwrap();
    let e = DErr::Server(DyDb::SignIn("the SSO token has expired and cannot be refreshed".into()));
    assert_eq!(
        test_words(&e, &c, "us-east-1", None, "test"),
        "The SSO sign-in for shop-prod has expired. Run aws sso login --profile shop-prod in a terminal, then test again."
    );
    assert_eq!(
        test_words(&e, &c, "us-east-1", None, "connect"),
        "The SSO sign-in for shop-prod has expired. Run aws sso login --profile shop-prod in a terminal, then connect again."
    );
}

#[test]
fn an_expired_sso_sign_in_gives_the_command() {
    let login = Some("aws sso login --profile shop-prod".to_string());
    // aws-config's own words, alone and as the SDK's error chain wraps them
    assert_eq!(sso_command("the SSO token has expired and cannot be refreshed", "shop-prod"), login);
    assert_eq!(
        sso_command("dispatch failure: other: an error occurred while loading credentials: the SSO token has expired and cannot be refreshed", "shop-prod"),
        login
    );
    assert_eq!(sso_command("the SSO token has expired and cannot be refreshed", "default"), Some("aws sso login --profile default".to_string()));
    // other credential and access errors are no SSO sign-in
    assert_eq!(sso_command("UnrecognizedClientException: The security token included in the request is invalid.", "shop-prod"), None);
    assert_eq!(sso_command("AccessDeniedException: User: arn:aws:iam::123456789012:user/rina is not authorized to perform: dynamodb:Scan", "shop-prod"), None);
    assert_eq!(sso_command("ResourceNotFoundException: Requested resource not found", "shop-prod"), None);
    assert_eq!(sso_command("", "shop-prod"), None);
}

// ---------- live, on DynamoDB Local ----------

/// DynamoDB Local's address: `docker run -d --name capy-dynamo -p 8000:8000 amazon/dynamodb-local`
/// (YPACAPY_TEST_DYNAMO=url, default http://localhost:8000). Keys "local"/"local" in us-east-1: Local takes any.
fn local_endpoint() -> String {
    std::env::var("YPACAPY_TEST_DYNAMO").unwrap_or_else(|_| "http://localhost:8000".into())
}

fn local_conn() -> Conn {
    let mut c = dy_conn();
    c.aws_auth = Some(AwsAuth::Keys);
    c.user = Some("local".into());
    c.region = Some("us-east-1".into());
    c.endpoint = Some(local_endpoint());
    c.connect_timeout = Some(5);
    c
}

/// The test's own client, apart from ypacapy's: it makes and drops the table, which ypacapy never does
fn sdk() -> aws_sdk_dynamodb::Client {
    use aws_sdk_dynamodb::config::{BehaviorVersion, Credentials, Region};
    use aws_smithy_http_client::tls::{rustls_provider::CryptoMode, Provider};
    let http = aws_smithy_http_client::Builder::new().tls_provider(Provider::Rustls(CryptoMode::Ring)).build_https();
    let conf = aws_sdk_dynamodb::Config::builder()
        .behavior_version(BehaviorVersion::latest())
        .region(Region::new("us-east-1"))
        .endpoint_url(local_endpoint())
        .credentials_provider(Credentials::new("local", "local", None, None, "ypacapy-test"))
        .http_client(http)
        .build();
    aws_sdk_dynamodb::Client::from_conf(conf)
}

const TABLE: &str = "capy_orders";

/// capy_orders: customer_id (S, partition), order_id (S, sort), on demand, a global index by_status on status
async fn make_table(db: &aws_sdk_dynamodb::Client) {
    use aws_sdk_dynamodb::types::{
        AttributeDefinition, BillingMode, GlobalSecondaryIndex, KeySchemaElement, KeyType, Projection, ProjectionType, ScalarAttributeType,
    };
    let _ = db.delete_table().table_name(TABLE).send().await;
    let attr = |n: &str| AttributeDefinition::builder().attribute_name(n).attribute_type(ScalarAttributeType::S).build().unwrap();
    let key = |n: &str, k: KeyType| KeySchemaElement::builder().attribute_name(n).key_type(k).build().unwrap();
    db.create_table()
        .table_name(TABLE)
        .billing_mode(BillingMode::PayPerRequest)
        .attribute_definitions(attr("customer_id"))
        .attribute_definitions(attr("order_id"))
        .attribute_definitions(attr("status"))
        .key_schema(key("customer_id", KeyType::Hash))
        .key_schema(key("order_id", KeyType::Range))
        .global_secondary_indexes(
            GlobalSecondaryIndex::builder()
                .index_name("by_status")
                .key_schema(key("status", KeyType::Hash))
                .projection(Projection::builder().projection_type(ProjectionType::All).build())
                .build()
                .unwrap(),
        )
        .send()
        .await
        .unwrap_or_else(|e| panic!("create {TABLE}: {}", aws_sdk_dynamodb::error::DisplayErrorContext(&e)));
}

async fn put(db: &aws_sdk_dynamodb::Client, pairs: &[(&str, AttributeValue)]) {
    db.put_item()
        .table_name(TABLE)
        .set_item(Some(item(pairs)))
        .send()
        .await
        .unwrap_or_else(|e| panic!("put: {}", aws_sdk_dynamodb::error::DisplayErrorContext(&e)));
}

/// What a run or a save said, title and message, for the checks on its words
fn words_of(o: &RunOutcome) -> String {
    match o {
        RunOutcome::Error(e) => format!("{} {} {}", e.title, e.message, e.says.as_deref().unwrap_or("")),
        o => panic!("not an error: {}", serde_json::to_value(o).unwrap()),
    }
}

/// Needs DynamoDB Local (see local_endpoint()): `cargo test dynamodb -- --ignored`. Makes capy_orders and drops it
/// at the end.
#[tokio::test]
#[ignore]
async fn dynamodb_runs() {
    let db = sdk();
    make_table(&db).await;
    // C1 has seven orders, their attributes differing; C2 one
    put(&db, &[("customer_id", s("C1")), ("order_id", s("O1")), ("status", s("unpaid")), ("total", n("24.90")), ("coupon", s("DEC-SALE"))]).await;
    put(&db, &[("customer_id", s("C1")), ("order_id", s("O2")), ("status", s("paid")), ("gift", AttributeValue::Bool(true))]).await;
    for o in ["O3", "O4", "O5", "O6", "O7"] {
        put(&db, &[("customer_id", s("C1")), ("order_id", s(o)), ("status", s("paid")), ("total", n("10"))]).await;
    }
    put(&db, &[("customer_id", s("C2")), ("order_id", s("O1")), ("status", s("delivered")), ("note", AttributeValue::Null(true))]).await;

    // Test: with an endpoint, ListTables only
    let c = local_conn();
    let tr = test(&c, Some("local".into())).await.unwrap();
    assert!(tr.server.starts_with("DynamoDB Local"), "{}", tr.server);
    assert!(tr.note.as_deref().unwrap_or("").contains("table"), "{:?}", tr.note);
    let mut closed = c.clone();
    closed.endpoint = Some("http://127.0.0.1:9".into());
    closed.connect_timeout = Some(3);
    assert!(test(&closed, Some("local".into())).await.is_err());

    // the client ypacapy keeps for the connection, opened with the test's secret (no keychain here)
    let state = crate::db::tests::opened::<DyOpen>(&c, Some("local".into())).await.unwrap();

    // the tree: the region, its tables, their keys and indexes
    let oi = open_info(&state, &c).await.unwrap();
    assert_eq!(oi.schemas, ["us-east-1"]);
    assert_eq!(oi.default_schema, "us-east-1");
    assert!(oi.databases.is_empty());
    let objs = schema_objects(&state, &c, "us-east-1").await.unwrap();
    let tt = objs.tables.iter().find(|t| t.name == TABLE).expect("capy_orders in the tree");
    assert_eq!(tt.kind, "table");
    assert!(objs.functions.is_empty());
    let info = table_info(&state, &c, TABLE).await.unwrap();
    assert_eq!(info.columns.iter().map(|c| (c.name.as_str(), c.primary)).collect::<Vec<_>>(), [("customer_id", true), ("order_id", true), ("status", false)]);
    let own = &info.indexes[0];
    assert_eq!((own.name.as_str(), own.primary), (TABLE, true));
    assert!(own.method.starts_with("Table, on demand"), "{}", own.method);
    assert_eq!(own.columns.join(", "), "customer_id (S), order_id (S)");
    let gsi = info.indexes.iter().find(|i| i.name == "by_status").expect("by_status");
    assert!(gsi.method.starts_with("Global"), "{}", gsi.method);
    assert_eq!(gsi.columns.join(", "), "status (S)");
    assert!(!gsi.primary && !gsi.unique);
    assert!(info.foreign_keys.is_empty());
    let cols = table_columns(&state, &c, TABLE).await.unwrap();
    assert_eq!(cols.iter().map(|c| (c.name.as_str(), c.primary)).collect::<Vec<_>>(), [("customer_id", true), ("order_id", true), ("status", false)]);

    // the run: pages by NextToken, the key marked, absent attributes marked
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let req = |sql: &str, rows: Rows, strong: Option<bool>| RunRequest {
        run_id: "dy-run".into(),
        conn_id: c.id.clone(),
        database: None,
        schema: None,
        sql: sql.into(),
        rows,
        approval: None,
        history: false,
        label: None,
        strong,
        rowids: false,
    };
    let go = |sql: &str, rows: Rows, strong: Option<bool>| {
        let r = req(sql, rows, strong);
        let c = c.clone();
        let cx = cx();
        async move { run(r, c, cx).await.unwrap() }
    };
    let done = |o: RunOutcome| match o {
        RunOutcome::Done(d) => d,
        o => panic!("{}", serde_json::to_value(&o).unwrap()),
    };
    let page = |offset: u64, size: u32| Rows::Page { offset, size };

    let by_c1 = r#"select * from "capy_orders" where "customer_id" = 'C1'"#;
    let d = done(go(by_c1, page(0, 5), None).await);
    let set = &d.sets[0];
    assert_eq!(set.rows.len(), 5);
    assert_eq!(d.more, Some(true));
    assert!(d.scan.is_none(), "a Query: the partition key is given");
    assert_eq!((set.columns[0].name.as_str(), set.columns[0].key.as_deref()), ("customer_id", Some("partition")));
    assert_eq!((set.columns[1].name.as_str(), set.columns[1].key.as_deref()), ("order_id", Some("sort")));
    assert_eq!(set.rows.iter().map(|r| r[1].clone().unwrap()).collect::<Vec<_>>(), ["O1", "O2", "O3", "O4", "O5"]);
    let (coupon, gift, total) = (col_at(set, "coupon"), col_at(set, "gift"), col_at(set, "total"));
    assert_eq!(set.columns[total].ty, "N");
    assert_eq!(set.rows[0][total].as_deref(), Some("24.90"));
    let missing = set.missing.as_ref().expect("absent attributes marked");
    assert!(!missing[0][coupon] && missing[1][coupon]);
    assert!(missing[0][gift] && !missing[1][gift]);
    assert!(missing[1][total]);
    assert!(d.messages.iter().any(|m| m.text.contains("eventually consistent")), "{:?}", d.messages.iter().map(|m| &m.text).collect::<Vec<_>>());
    // page 2 goes on from page 1's NextToken
    let d = done(go(by_c1, page(5, 5), None).await);
    assert_eq!(d.sets[0].rows.iter().map(|r| r[col_at(&d.sets[0], "order_id")].clone().unwrap()).collect::<Vec<_>>(), ["O6", "O7"]);
    assert!(!d.more.unwrap_or(false), "no NextToken after the last items");
    // strongly consistent, from the query line
    let d = done(go(by_c1, page(0, 5), Some(true)).await);
    assert!(d.messages.iter().any(|m| m.text.contains("strongly consistent")), "{:?}", d.messages.iter().map(|m| &m.text).collect::<Vec<_>>());

    // a select without the partition key is a scan: what it read, and the index a Query could use
    let by_status = r#"select * from "capy_orders" where "status" = 'paid'"#;
    let d = done(go(by_status, page(0, 100), None).await);
    let note = d.scan.clone().expect("a scan note");
    assert_eq!(note.table, TABLE);
    assert_eq!(note.filtered, ["status"]);
    assert!(!note.read_full);
    assert_eq!(note.index.as_deref(), Some("by_status"));
    assert_eq!(note.command.as_deref(), Some(r#"select * from "capy_orders"."by_status" where "status" = 'paid'"#));
    assert_eq!(d.sets[0].rows.len(), 6);
    // the suggestion runs as a Query on the index, and finds the same items
    let d = done(go(&note.command.unwrap(), page(0, 100), None).await);
    assert!(d.scan.is_none());
    assert_eq!(d.sets[0].rows.len(), 6);
    // a scan that read a page full says so
    let d = done(go(by_status, page(0, 3), None).await);
    assert!(d.scan.as_ref().expect("a scan note").read_full);
    assert_eq!(d.more, Some(true));

    // a write: one item, no rows
    let d = done(go(r#"update "capy_orders" set "status" = 'shipped' where "customer_id" = 'C1' and "order_id" = 'O3'"#, Rows::AsWritten, None).await);
    assert_eq!(d.affected, Some(1));
    assert!(!d.last_is_query);
    // DynamoDB's refusals, in words
    let e = go(r#"delete from "capy_orders" where "customer_id" = 'C1'"#, Rows::AsWritten, None).await;
    assert!(words_of(&e).contains("whole key"), "{}", words_of(&e));
    let e = go(r#"select * from "no_such_table""#, page(0, 5), None).await;
    assert!(words_of(&e).contains("No table"), "{}", words_of(&e));

    // the grid's save: one transaction, every change conditioned on what the page read
    let save = |stmts: &[&str]| EditRequest {
        conn_id: c.id.clone(),
        database: None,
        statements: stmts.iter().map(|s| s.to_string()).collect(),
        approval: None,
        ddl: false,
        table: TABLE.into(),
        ..Default::default()
    };
    let read_one = |o: &str| format!(r#"select * from "capy_orders" where "customer_id" = 'C1' and "order_id" = '{o}'"#);
    let out = apply_edits(
        save(&[
            r#"update "capy_orders" set "status" = 'paid' where "customer_id" = 'C1' and "order_id" = 'O1' and "status" = 'unpaid'"#,
            r#"update "capy_orders" remove "gift" where "customer_id" = 'C1' and "order_id" = 'O2' and "gift" = true"#,
            r#"delete from "capy_orders" where "customer_id" = 'C1' and "order_id" = 'O4' and "status" = 'paid' and "total" = 10"#,
            "insert into \"capy_orders\" value {'customer_id': 'C1', 'order_id': 'O9', 'status': 'unpaid'}",
        ]),
        &c,
        cx(),
    )
    .await
    .unwrap();
    let RunOutcome::Done(d) = out.outcome else { panic!("{}", serde_json::to_value(&out.outcome).unwrap()) };
    assert_eq!(d.affected, Some(4));
    assert_eq!(out.statement, None);
    let d = done(go(&read_one("O1"), Rows::AsWritten, None).await);
    let set = &d.sets[0];
    assert_eq!(set.rows[0][col_at(set, "status")].as_deref(), Some("paid"));
    assert_eq!(set.rows[0][col_at(set, "coupon")].as_deref(), Some("DEC-SALE"));
    let d = done(go(&read_one("O2"), Rows::AsWritten, None).await);
    assert_eq!(d.sets[0].rows.len(), 1);
    assert!(!d.sets[0].columns.iter().any(|c| c.name == "gift"), "gift removed");
    assert!(done(go(&read_one("O4"), Rows::AsWritten, None).await).sets[0].rows.is_empty());
    let d = done(go(&read_one("O9"), Rows::AsWritten, None).await);
    assert_eq!(d.sets[0].rows[0][col_at(&d.sets[0], "status")].as_deref(), Some("unpaid"));

    // a stale condition fails the whole save, naming its statement; nothing before it is kept
    let out = apply_edits(
        save(&[
            r#"update "capy_orders" set "status" = 'refunded' where "customer_id" = 'C1' and "order_id" = 'O5' and "status" = 'paid'"#,
            r#"update "capy_orders" set "status" = 'refunded' where "customer_id" = 'C1' and "order_id" = 'O1' and "status" = 'unpaid'"#,
        ]),
        &c,
        cx(),
    )
    .await
    .unwrap();
    assert_eq!(out.statement, Some(1));
    assert!(words_of(&out.outcome).contains("changed since"), "{}", words_of(&out.outcome));
    let d = done(go(&read_one("O5"), Rows::AsWritten, None).await);
    assert_eq!(d.sets[0].rows[0][col_at(&d.sets[0], "status")].as_deref(), Some("paid"));
    // an item that's there already
    let out = apply_edits(save(&["insert into \"capy_orders\" value {'customer_id': 'C1', 'order_id': 'O9', 'status': 'unpaid'}"]), &c, cx()).await.unwrap();
    assert!(matches!(out.outcome, RunOutcome::Error(_)), "{}", serde_json::to_value(&out.outcome).unwrap());
    assert_eq!(out.statement, Some(0));
    // more than one transaction holds: refused before anything goes
    let many: Vec<String> = (0..101).map(|i| format!("insert into \"capy_orders\" value {{'customer_id': 'C9', 'order_id': 'O{i}'}}")).collect();
    let many: Vec<&str> = many.iter().map(String::as_str).collect();
    let said = match apply_edits(save(&many), &c, cx()).await {
        Err(e) => e,
        Ok(o) => words_of(&o.outcome),
    };
    assert!(said.contains("at most 100"), "{said}");
    assert!(done(go(r#"select * from "capy_orders" where "customer_id" = 'C9'"#, page(0, 5), None).await).sets[0].rows.is_empty());

    db.delete_table().table_name(TABLE).send().await.unwrap();
}

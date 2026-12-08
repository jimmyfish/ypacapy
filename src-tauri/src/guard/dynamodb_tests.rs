//! guard/dynamodb.rs's tests: PartiQL read by each statement's first word, through the module's own `kinds` and
//! through the shared `classify` the run and the console call

use super::*;
use crate::conns::{Conn, Engine};
use crate::guard::{classify as classify_run, warnings, Warning};
use crate::settings::SettingsState;

#[test]
fn partiql_writes_by_kind() {
    assert_eq!(kinds("insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O1', 'status': 'unpaid'}"), ["INSERT"]);
    assert_eq!(kinds("update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'"), ["UPDATE"]);
    assert_eq!(kinds("update \"orders\" remove \"coupon\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'"), ["UPDATE"]);
    assert_eq!(kinds("delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'"), ["DELETE"]);
}

#[test]
fn any_case_and_leading_comments() {
    assert_eq!(kinds("INSERT INTO \"orders\" VALUE {'customer_id': 'C1', 'order_id': 'O1'}"), ["INSERT"]);
    assert_eq!(kinds("Update \"orders\" Set \"status\" = 'paid' Where \"customer_id\" = 'C1' And \"order_id\" = 'O1'"), ["UPDATE"]);
    assert_eq!(kinds("  \n\t-- tidy up the test order\n  DeLeTe FROM \"orders\" WHERE \"customer_id\" = 'C1' AND \"order_id\" = 'O1'"), ["DELETE"]);
    assert_eq!(kinds("/* from the grid */ update \"orders\" set \"gift\" = true where \"customer_id\" = 'C1' and \"order_id\" = 'O1'"), ["UPDATE"]);
}

#[test]
fn several_statements_each_count() {
    let run = "insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O9'};\n\
               update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1';\n\
               delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O2'";
    assert_eq!(kinds(run), ["INSERT", "UPDATE", "DELETE"]);
    // the kinds come in What to protect's order, whatever order the statements came in
    assert_eq!(kinds("delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O2'; insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O9'}"), ["INSERT", "DELETE"]);
    // a read among writes adds nothing
    assert_eq!(kinds("select * from \"orders\"; update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'"), ["UPDATE"]);
    let c = classify_run(run, Engine::Dynamodb);
    assert_eq!(c.count, 3);
}

#[test]
fn reads_never_ask() {
    assert!(kinds("select * from \"orders\" where \"customer_id\" = 'C1'").is_empty());
    assert!(kinds("SELECT \"status\" FROM \"orders\".\"by_status\" WHERE \"status\" = 'unpaid'").is_empty());
    assert!(kinds("exists(select * from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1')").is_empty());
    assert!(kinds("EXISTS (SELECT * FROM \"orders\" WHERE \"customer_id\" = 'C1' AND \"order_id\" = 'O1')").is_empty());
    // words inside strings and quoted names are no statements
    assert!(kinds("select * from \"orders\" where \"note\" = 'delete from orders; update it'").is_empty());
    assert!(kinds("select \"update\", \"delete\" from \"orders\"").is_empty());
    assert!(kinds("-- update \"orders\" set x = 1\nselect * from \"orders\"").is_empty());
}

#[test]
fn classified_through_the_shared_guard() {
    let dy = Engine::Dynamodb;
    assert_eq!(classify_run("update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", dy).names(), ["UPDATE"]);
    assert_eq!(classify_run("delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", dy).names(), ["DELETE"]);
    assert_eq!(classify_run("INSERT INTO \"orders\" VALUE {'customer_id': 'C1', 'order_id': 'O9'}", dy).names(), ["INSERT"]);

    // a select answers with rows and takes the row limit (DynamoDB's Limit), alone
    let c = classify_run("select * from \"orders\"", dy);
    assert!(c.names().is_empty());
    assert!(!c.unreadable);
    assert!(c.last_is_query);
    assert!(c.limitable);
    assert_eq!(c.count, 1);
    let c = classify_run("exists(select * from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1')", dy);
    assert!(c.names().is_empty());
    assert!(c.last_is_query);
    assert!(!c.limitable);
    // two statements: no one statement to put the limit on; a write last answers with no rows
    assert!(!classify_run("select * from \"orders\"; select * from \"items\"", dy).limitable);
    let c = classify_run("select * from \"orders\"; delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", dy);
    assert!(!c.last_is_query);
    assert_eq!(c.names(), ["DELETE"]);

    // a word PartiQL doesn't have never runs unasked
    assert!(classify_run("frobnicate \"orders\"", dy).unreadable);

    // a PartiQL update names one item by its whole key: no every-row warning
    assert!(!classify_run("update \"orders\" set \"status\" = 'paid'", dy).update_all);
}

#[test]
fn big_limits_warn_as_other_sql_engines() {
    let conn: Conn = toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"dynamodb\"\n").unwrap();
    let app = SettingsState::default();
    let c = classify_run("select * from \"orders\"", Engine::Dynamodb);
    // the row limit added (100) is no big limit; a raised one is
    assert!(warnings(&c, &conn, &app, true, Some(100)).is_empty());
    assert_eq!(warnings(&c, &conn, &app, true, Some(500)), vec![Warning::BigLimit { limit: Some(500), added: true }]);
    // table tabs never warn about size
    assert!(warnings(&c, &conn, &app, false, None).is_empty());
    // no UPDATE-without-WHERE warning
    let u = classify_run("update \"orders\" set \"status\" = 'paid'", Engine::Dynamodb);
    assert!(!warnings(&u, &conn, &app, true, None).contains(&Warning::UpdateAll));
}

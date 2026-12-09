//! DynamoDB: PartiQL read by each statement's first word, through the shared `classify` the run and the console call.
//! Its kinds are in `cases`.

use super::*;
use crate::settings::SettingsState;

const DY: Engine = Engine::Dynamodb;

#[test]
fn several_statements_each_count() {
    let run = "insert into \"orders\" value {'customer_id': 'C1', 'order_id': 'O9'};\n\
               update \"orders\" set \"status\" = 'paid' where \"customer_id\" = 'C1' and \"order_id\" = 'O1';\n\
               delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O2'";
    assert_eq!(classify(run, DY).count, 3);
}

#[test]
fn classified_through_the_shared_guard() {
    // a select answers with rows and takes the row limit (DynamoDB's Limit), alone
    let c = classify("select * from \"orders\"", DY);
    assert!(c.names().is_empty());
    assert!(!c.unreadable);
    assert!(c.last_is_query);
    assert!(c.limitable);
    assert_eq!(c.count, 1);
    let c = classify("exists(select * from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1')", DY);
    assert!(c.names().is_empty());
    assert!(c.last_is_query);
    assert!(!c.limitable);
    // two statements: no one statement to put the limit on; a write last answers with no rows
    assert!(!classify("select * from \"orders\"; select * from \"items\"", DY).limitable);
    let c = classify("select * from \"orders\"; delete from \"orders\" where \"customer_id\" = 'C1' and \"order_id\" = 'O1'", DY);
    assert!(!c.last_is_query);
    assert_eq!(c.names(), ["DELETE"]);

    // a word PartiQL doesn't have never runs unasked
    assert!(classify("frobnicate \"orders\"", DY).unreadable);

    // a PartiQL update names one item by its whole key: no every-row warning
    assert!(!classify("update \"orders\" set \"status\" = 'paid'", DY).update_all);
}

#[test]
fn big_limits_warn_as_other_sql_engines() {
    let conn = conn("dynamodb", false, false);
    let app = SettingsState::default();
    let c = classify("select * from \"orders\"", DY);
    // the row limit added (100) is no big limit; a raised one is
    assert!(warnings(&c, &conn, &app, true, Some(100)).is_empty());
    assert_eq!(warnings(&c, &conn, &app, true, Some(500)), vec![Warning::BigLimit { limit: Some(500), added: true }]);
    // table tabs never warn about size
    assert!(warnings(&c, &conn, &app, false, None).is_empty());
    // no UPDATE-without-WHERE warning
    let u = classify("update \"orders\" set \"status\" = 'paid'", DY);
    assert!(!warnings(&u, &conn, &app, true, None).contains(&Warning::UpdateAll));
}

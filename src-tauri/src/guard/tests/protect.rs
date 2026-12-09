//! What a connection asks about, and its What to protect's lock. The list only narrows the engine's own kinds: a kind
//! the engine's What to protect doesn't list always asks. Opening What to protect is per connection: the passphrase
//! typed in one connection's dialog opens that connection only, never every Strict connection at once. The ask names
//! what its one op acts on.

use super::*;
use crate::conns::SecurityLevel;
use crate::db::mongo::shell::MongoKind;

/// A connection of `engine` at `level` whose What to protect is `protect` (None: never changed)
fn guarded(engine: &str, level: SecurityLevel, protect: Option<&[&str]>) -> Conn {
    let mut c = conn(engine, false, false);
    c.level = level;
    c.protect = protect.map(|l| l.iter().map(|s| s.to_string()).collect());
    c
}

/// What `c` asks about in `sql`, in What to protect's order
fn asks(sql: &str, c: &Conn) -> Vec<&'static str> {
    asked(classify(sql, c.engine).kinds, c).iter().map(|k| k.name()).collect()
}

/// Unticking one kind used to stop every kind the engine doesn't list from asking: DynamoDB with INSERT unticked ran
/// a stray DROP unasked. A stray asks whatever the list says, Low and Strict alike.
#[test]
fn a_stray_kind_asks_whatever_the_list_says() {
    for level in [SecurityLevel::Low, SecurityLevel::Strict] {
        let dy = guarded("dynamodb", level, Some(&["UPDATE", "DELETE"]));
        assert_eq!(asks("drop table \"orders\"", &dy), ["DROP"], "{level:?}");
        assert_eq!(asks("replace into \"orders\" value {'k': 1}", &dy), ["REPLACE"], "{level:?}");
        // even with none of its own kinds ticked
        assert_eq!(asks("drop table \"orders\"", &guarded("dynamodb", level, Some(&[]))), ["DROP"], "{level:?}");
        // PostgreSQL has no REPLACE: a stray one asks beside the DROP its list keeps
        let pg = guarded("postgres", level, Some(&["DROP"]));
        assert_eq!(asks("replace into t values (1); drop table t", &pg), ["REPLACE", "DROP"], "{level:?}");
    }
}

#[test]
fn an_unticked_kind_of_its_own_doesnt_ask() {
    let dy = guarded("dynamodb", SecurityLevel::Low, Some(&["UPDATE", "DELETE"]));
    assert!(asks("insert into \"orders\" value {'k': 1}", &dy).is_empty());
    assert_eq!(asks("delete from \"orders\" where k = 1", &dy), ["DELETE"]);
    let pg = guarded("postgres", SecurityLevel::Low, Some(&["DROP"]));
    assert!(asks("delete from t where id = 1", &pg).is_empty());
    assert_eq!(asks("delete from t where id = 1; drop table t", &pg), ["DROP"]);
    // never changed: every kind of its own
    assert_eq!(asks("delete from t where id = 1; drop table t", &guarded("postgres", SecurityLevel::Low, None)), ["DELETE", "DROP"]);
}

/// The whole check at Low (Strict would ask the keychain): the stray's ask, and nothing for an unticked kind
#[tokio::test]
async fn check_asks_about_a_stray_at_low() {
    let dy = guarded("dynamodb", SecurityLevel::Low, Some(&["UPDATE", "DELETE"]));
    let g = GuardState::default();
    let ask = check(&classify("drop table \"orders\"", dy.engine), &dy, None, &g).await.unwrap().expect("a stray DROP asks");
    assert_eq!(ask.kinds, ["DROP"]);
    assert!(ask.final_);
    assert!(check(&classify("insert into \"orders\" value {'k': 1}", dy.engine), &dy, None, &g).await.unwrap().is_none());
}

/// An ops engine's kinds ask each once, in What to protect's order whatever the run's, as its list keeps them
#[test]
fn asked_follows_the_kinds_order() {
    use MongoKind::{Drop, Insert, Update};
    let mongo = guarded("mongo", SecurityLevel::Low, None);
    // duplicates collapse even when they are not next to each other
    assert_eq!(asked([Drop, Insert, Update, Insert], &mongo), [Insert, Update, Drop]);
    // reads only: nothing to ask about
    assert!(asked(Vec::<MongoKind>::new(), &mongo).is_empty());
    // every MongoDB kind is its own: the list narrows them all
    assert_eq!(asked([Drop, Insert], &guarded("mongo", SecurityLevel::Low, Some(&["drop"]))), [Drop]);
}

#[test]
fn fresh_state_has_nothing_unlocked() {
    let g = GuardState::default();
    assert!(!g.protect_unlocked_for("a"));
    assert!(!g.protect_unlocked_for("b"));
    assert!(!g.protect_unlocked_for(""));
}

#[test]
fn unlock_opens_that_connection_only() {
    let g = GuardState::default();
    g.unlock_protect_for("a");
    assert!(g.protect_unlocked_for("a"));
    // the bug: one unlock used to open every Strict connection
    assert!(!g.protect_unlocked_for("b"));
    assert!(!g.protect_unlocked_for(""));
}

#[test]
fn unlocking_another_connection_opens_it() {
    let g = GuardState::default();
    g.unlock_protect_for("a");
    g.unlock_protect_for("b");
    // whether "a" stays open (add) or closes (one dialog at a time) is left to the code
    assert!(g.protect_unlocked_for("b"));
    assert!(!g.protect_unlocked_for("c"));
}

#[test]
fn lock_protect_closes_every_connection() {
    let g = GuardState::default();
    g.unlock_protect_for("a");
    g.unlock_protect_for("b");
    g.lock_protect();
    assert!(!g.protect_unlocked_for("a"));
    assert!(!g.protect_unlocked_for("b"));
    // locking twice is harmless, and unlocking again works
    g.lock_protect();
    g.unlock_protect_for("a");
    assert!(g.protect_unlocked_for("a"));
    assert!(!g.protect_unlocked_for("b"));
}

#[test]
fn reset_closes_it_too() {
    let g = GuardState::default();
    g.unlock_protect_for("a");
    g.unlock_protect_for("b");
    g.reset();
    assert!(!g.protect_unlocked_for("a"));
    assert!(!g.protect_unlocked_for("b"));
}

#[test]
fn only_one_op_asked_about_gets_its_target() {
    let targets = vec![("DELETE logs".to_string(), Target::Index { name: "logs".into() })];
    assert_eq!(target_of(&["DELETE logs".into()], &targets), Some(Target::Index { name: "logs".into() }));
    assert_eq!(target_of(&["DELETE logs".into(), "_bulk".into()], &targets), None);
    assert_eq!(target_of(&["_bulk".into()], &targets), None);
    assert_eq!(target_of(&[], &targets), None);
}

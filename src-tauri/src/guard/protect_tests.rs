//! Opening What to protect is per connection: the passphrase typed in one connection's dialog
//! opens that connection only, never every Strict connection at once.

use super::*;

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

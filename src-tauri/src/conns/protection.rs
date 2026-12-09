//! Strict's lock: which changes to a connection lower its protection, and what disabling the passphrase does.

use super::file::{update, ConnLock};
use super::{Conn, SecurityLevel};

/// Whether going from `old` to `new` weakens a Strict connection: a lower level, dropping a statement,
/// letting Touch ID stand in, or staying unlocked longer. Only Strict is locked behind the passphrase; the
/// warnings (more than 100 rows, UPDATE without WHERE) are not part of it.
pub(super) fn lowers_protection(old: &Conn, new: &Conn) -> bool {
    if old.level != SecurityLevel::Strict {
        return false;
    }
    let kept = new.protect_list();
    new.level != SecurityLevel::Strict
        || old.protect_list().iter().any(|k| !kept.contains(k))
        || (new.touch_id && !old.touch_id)
        || new.unlock_window.unwrap_or(0) > old.unlock_window.unwrap_or(0)
}

/// Err when the change from `old` to `new` lowers a Strict connection that wasn't opened for it
pub(super) fn refuse_lowering(old: &Conn, new: &Conn) -> Result<(), String> {
    if lowers_protection(old, new) {
        return Err("Strict is locked. Enter the passphrase to lower the security level.".into());
    }
    Ok(())
}

/// The passphrase was disabled: Strict connections become Low, so they still ask before the same statements.
pub async fn strict_to_low(lock: &ConnLock) -> Result<(), String> {
    update(lock, |all| {
        for c in all.iter_mut().filter(|c| c.level == SecurityLevel::Strict) {
            c.level = SecurityLevel::Low;
        }
        Ok(())
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::conns::sample as conn;

    #[test]
    fn lowering_is_switching_off_or_dropping_a_kind() {
        let on_all = conn(true, None);
        assert!(lowers_protection(&on_all, &conn(false, None)));
        assert!(lowers_protection(&on_all, &conn(true, Some(&["DROP"]))));
        assert!(!lowers_protection(&conn(true, Some(&["DROP"])), &conn(true, Some(&["DROP", "DELETE"]))));
        assert!(!lowers_protection(&conn(false, None), &conn(true, None)));
        assert!(!lowers_protection(&conn(false, Some(&["DROP"])), &conn(false, None)));
    }

    #[test]
    fn lowering_is_also_touch_id_on_or_a_longer_unlock() {
        let strict = conn(true, None);
        let touch = Conn { touch_id: true, ..conn(true, None) };
        let longer = Conn { unlock_window: Some(300), ..conn(true, None) };
        assert!(lowers_protection(&strict, &touch));
        assert!(lowers_protection(&strict, &longer));
        assert!(!lowers_protection(&touch, &strict));
        assert!(!lowers_protection(&longer, &strict));
        // the warnings are not behind the passphrase
        let quiet = Conn { warn_update_all: Some(false), warn_big_limit: Some(false), ..conn(true, None) };
        assert!(!lowers_protection(&strict, &quiet));
    }
}

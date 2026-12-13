//! Regression tests for Save's keychain side: the accounts a connection owns, and a Save whose file write fails
//! leaving the keychain as it was (swap_secrets, then put_back).

use super::*;

#[test]
fn a_connection_owns_its_password_and_its_session_token() {
    let [password, session, _ssh] = keychain::secret_accounts("abc");
    // the order Save, Remove and Duplicate rely on: the password first
    assert_eq!(password, keychain::conn_account("abc"));
    assert_eq!(session, keychain::session_account("abc"));
    assert_ne!(password, session);
    // another connection's are its own
    assert!(keychain::secret_accounts("abd").iter().all(|a| a != &password && a != &session));
}

/// A Save that changes the password, then fails to write connections.toml: put_back leaves the previous password in
/// the keychain, and a session token that wasn't there before is gone again. Uses the real keychain (service
/// `ypacapy`, or `ypacapy_dev` with a CONFIG_DIR; an account no connection has), so it is opt-in: cargo test --lib save_tests -- --ignored
#[tokio::test]
#[ignore]
async fn a_failed_save_leaves_the_old_secrets() {
    let id = format!("test-{}", new_id());
    let [password, session, _ssh] = keychain::secret_accounts(&id);
    keychain::set(&password, b"old").await.unwrap();
    let _ = keychain::delete(&session).await;

    let held = swap_secrets(vec![(password.clone(), "new".into()), (session.clone(), "token".into())], false).await.unwrap();
    assert_eq!(keychain::get(&password).await.unwrap().as_deref(), Some(&b"new"[..]));
    // the file write failed: what Save does on the way out
    put_back(held).await;
    assert_eq!(keychain::get(&password).await.unwrap().as_deref(), Some(&b"old"[..]), "the previous password is back");
    assert_eq!(keychain::get(&session).await.unwrap(), None, "no session token where there was none");

    // an empty secret removes the item, and put_back restores it too
    let held = swap_secrets(vec![(password.clone(), String::new())], false).await.unwrap();
    assert_eq!(keychain::get(&password).await.unwrap(), None);
    put_back(held).await;
    assert_eq!(keychain::get(&password).await.unwrap().as_deref(), Some(&b"old"[..]));

    for a in keychain::secret_accounts(&id) {
        let _ = keychain::delete(&a).await;
    }
}

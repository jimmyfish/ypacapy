//! host_of: the Host field as the drivers dial it, trimmed, and localhost when it's empty or only spaces

use super::tests::conn;
use super::*;

/// The host a connection with the Host field `host` dials
fn host(host: Option<&str>) -> String {
    let mut c = conn(Engine::Postgres);
    c.host = host.map(String::from);
    super::host_of(&c)
}

#[test]
fn an_empty_host_is_localhost() {
    assert_eq!(host(None), "localhost");
    assert_eq!(host(Some("")), "localhost");
    assert_eq!(host(Some("   ")), "localhost");
    assert_eq!(host(Some("\t \n")), "localhost");
}

#[test]
fn a_host_is_trimmed() {
    assert_eq!(host(Some(" db.local ")), "db.local");
    assert_eq!(host(Some("db.local\t")), "db.local");
}

#[test]
fn a_clean_host_is_kept() {
    assert_eq!(host(Some("db.local")), "db.local");
    assert_eq!(host(Some("10.0.0.5")), "10.0.0.5");
}

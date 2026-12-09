//! Regression test: every client of a SQL Server connection staying busy is the run's error, not "Couldn't connect".
//! `lease_failed` is the one place a failed checkout becomes a run's failure (through `Checkout::into_failed`, as
//! Oracle's sessions do).

use super::*;
use crate::db::idle::Shut;
use crate::db::sql_run::Failed;

#[test]
fn every_client_busy_is_a_run_error_not_a_failed_connect() {
    let busy = lease_failed(Checkout::Shut(Shut::Busy), Duration::from_secs(15));
    assert!(matches!(&busy, Failed::Busy(w) if *w == format!("All {CLIENTS} connections stayed busy for 15 s.")), "busy must not read as Couldn't connect");
}

#[test]
fn a_client_that_cant_be_opened_is_a_failed_connect() {
    let refused = TError::Io { kind: std::io::ErrorKind::ConnectionRefused, message: "Connection refused".into() };
    let gone = lease_failed(Checkout::Dial(refused), Duration::from_secs(15));
    assert!(matches!(&gone, Failed::Connect(e) if e.lost), "nothing answering offers Reconnect");
    let closed = lease_failed(Checkout::Shut(Shut::Closed), Duration::from_secs(15));
    assert!(matches!(&closed, Failed::Connect(e) if e.lost && e.message == "The connection was closed."));
}

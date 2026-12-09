//! Regression test: every client of a SQL Server connection staying busy is the run's error, not "Couldn't connect".
//! Written against the typed checkout error the fix introduces: `LeaseErr` (what `SOpen::lease` fails with) and
//! `lease_failed`, the one place it becomes a run's failure (as Oracle's `session` does for OrErr::Busy).

use super::*;
use crate::db::sql_run::Failed;

#[test]
fn every_client_busy_is_a_run_error_not_a_failed_connect() {
    let busy = lease_failed(LeaseErr::Busy(format!("All {CLIENTS} connections stayed busy for 15 s.")));
    assert!(matches!(busy, Failed::Run(_)), "busy must not read as Couldn't connect");
}

#[test]
fn a_client_that_cant_be_opened_is_a_failed_connect() {
    let gone = lease_failed(LeaseErr::Open(io_err(std::io::ErrorKind::ConnectionRefused, "Connection refused".into())));
    assert!(matches!(&gone, Failed::Connect(e) if e.lost), "nothing answering offers Reconnect");
    let closed = lease_failed(LeaseErr::Open(io_err(std::io::ErrorKind::NotConnected, "The connection was closed.".into())));
    assert!(matches!(&closed, Failed::Connect(e) if e.lost));
}

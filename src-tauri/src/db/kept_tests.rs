//! Regression tests for keeping connections open (kept, close) and for how a failed connect is classified: lost
//! (nothing answered, Reconnect offered) or refused (reconnecting wouldn't change it).

use std::sync::atomic::{AtomicUsize, Ordering};

use super::*;
use crate::db::outcome::{Recover, RunError};

/// A connection at an address nothing listens on: port 1 on this Mac refuses at once
fn closed(engine: &str, extra: &str) -> Conn {
    toml::from_str(&format!("id = \"\"\nname = \"gone\"\nengine = \"{engine}\"\nhost = \"127.0.0.1\"\nport = 1\nconnectTimeout = 1\n{extra}")).unwrap()
}

// ---------- Keep: one open per key, and close wins over an open still in flight ----------

/// A close that lands while the key's open is still running leaves nothing kept: the open's caller gets its
/// connection, but the next use opens a fresh one.
#[tokio::test]
async fn close_during_an_open_keeps_nothing() {
    let keep: Keep<String, usize> = Default::default();
    let opened = AtomicUsize::new(0);
    let started = tokio::sync::Notify::new();
    let (go, wait) = tokio::sync::oneshot::channel::<()>();
    let opening = keep.get_or_open("c".to_string(), async {
        opened.fetch_add(1, Ordering::SeqCst);
        started.notify_one();
        let _ = wait.await;
        Ok::<_, String>(7usize)
    });
    let closing = async {
        // the open is mid-flight: close the connection now
        started.notified().await;
        assert!(keep.take(|k| k == "c").is_empty(), "nothing was open yet");
        let _ = go.send(());
    };
    let (got, ()) = tokio::join!(opening, closing);
    assert_eq!(*got.unwrap(), 7, "the open's own caller still gets what it opened");
    assert!(keep.get(&"c".to_string()).is_none(), "a close during the open must not be undone when the open finishes");
    assert!(keep.opened().is_empty());
    // the next use opens again, it doesn't find the closed one
    let again = keep.get_or_open("c".to_string(), async {
        opened.fetch_add(1, Ordering::SeqCst);
        Ok::<_, String>(8usize)
    });
    assert_eq!(*again.await.unwrap(), 8);
    assert_eq!(opened.load(Ordering::SeqCst), 2);
}

/// A close of one connection leaves another connection's open alone, and takes what it had open
#[tokio::test]
async fn close_takes_only_its_own_keys() {
    let keep: Keep<(String, String), usize> = Default::default();
    for (id, db, n) in [("a", "", 1usize), ("a", "sales", 2), ("b", "", 3)] {
        keep.get_or_open((id.to_string(), db.to_string()), async move { Ok::<_, String>(n) }).await.unwrap();
    }
    let mut gone: Vec<usize> = keep.take(|k| k.0 == "a").into_iter().map(|o| *o).collect();
    gone.sort();
    assert_eq!(gone, vec![1, 2]);
    let left: Vec<usize> = keep.opened().into_iter().map(|(_, o)| *o).collect();
    assert_eq!(left, vec![3]);
}

/// Two calls for one key while the first open is held mid-flight: the open future runs once, and both get it
#[tokio::test]
async fn two_opens_at_once_run_the_open_once() {
    let keep: Keep<String, usize> = Default::default();
    let opened = AtomicUsize::new(0);
    let gate = tokio::sync::Semaphore::new(0);
    let open = || async {
        opened.fetch_add(1, Ordering::SeqCst);
        // held until both calls are waiting on the key
        let _ = gate.acquire().await;
        Ok::<_, String>(7usize)
    };
    let release = async {
        for _ in 0..10 {
            tokio::task::yield_now().await;
        }
        gate.add_permits(2);
    };
    let (a, b, ()) = tokio::join!(keep.get_or_open("c".to_string(), open()), keep.get_or_open("c".to_string(), open()), release);
    let (a, b) = (a.unwrap(), b.unwrap());
    assert_eq!((*a, *b), (7, 7));
    assert!(Arc::ptr_eq(&a, &b), "both callers share the one connection");
    assert_eq!(opened.load(Ordering::SeqCst), 1);
}

/// A failed open keeps nothing: the error goes to its caller, and the key opens again next time
#[tokio::test]
async fn a_failed_open_is_tried_again() {
    let keep: Keep<String, usize> = Default::default();
    let e = keep.get_or_open("d".to_string(), async { Err::<usize, _>("no".to_string()) }).await;
    assert_eq!(e.err().as_deref(), Some("no"));
    assert!(keep.get(&"d".to_string()).is_none());
    assert_eq!(*keep.get_or_open("d".to_string(), async { Ok::<_, String>(3usize) }).await.unwrap(), 3);
}

/// What an engine's connect says when it fails, through the Kept trait every engine opens with
async fn connect_err<K: Kept>(conn: &Conn) -> OpenErr {
    let key = K::key(conn, "").unwrap();
    K::connect(conn, &key, None).await.err().expect("the connect should fail")
}

// ---------- A1: Couldn't connect offers Reconnect only when nothing answered ----------

#[test]
fn couldnt_connect_offers_reconnect_only_when_lost() {
    let c = closed("postgres", "");
    let lost = RunError::couldnt_connect(&c, "Connection refused".into(), 3, true);
    assert_eq!(lost.title, "Couldn't connect to gone");
    assert_eq!(lost.recover, Some(Recover::Reconnect));
    assert!(lost.lost());
    let refused = RunError::couldnt_connect(&c, "password authentication failed".into(), 3, false);
    assert_eq!(refused.title, "Couldn't connect to gone");
    assert_eq!(refused.recover, None, "a refused sign-in offers no Reconnect");
    assert!(!refused.lost());
}

/// Each engine's connect to an address nothing answers on is lost (Reconnect offered), not a refusal. Before the
/// fix these engines returned words, which `?` turned into lost: false.
#[tokio::test]
#[ignore = "opens a socket"]
async fn nothing_answering_is_lost_for_every_engine() {
    let mongo = closed("mongo", "");
    let e = connect_err::<crate::db::mongo::MOpen>(&mongo).await;
    assert!(e.lost, "MongoDB: {}", e.message);

    let redis = closed("redis", "");
    let e = connect_err::<crate::db::redis::ROpen>(&redis).await;
    assert!(e.lost, "Redis: {}", e.message);

    let es = closed("elasticsearch", "auth = \"none\"\n");
    let e = connect_err::<crate::db::elastic::EOpen>(&es).await;
    assert!(e.lost, "Elasticsearch: {}", e.message);

    let cass = closed("cassandra", "");
    let e = connect_err::<crate::db::cassandra::COpen>(&cass).await;
    assert!(e.lost, "Cassandra: {}", e.message);
}

/// A connect that fails before anything is asked of the server (a missing API key) is not lost: reconnecting
/// wouldn't change it
#[tokio::test]
async fn a_missing_key_is_not_lost() {
    let es = closed("elasticsearch", "auth = \"key\"\n");
    let e = connect_err::<crate::db::elastic::EOpen>(&es).await;
    assert!(!e.lost, "{}", e.message);
}

/// REST's lost(): a request nothing answers is lost; a request that never left (a bad URL) is not
#[tokio::test]
#[ignore = "opens a socket"]
async fn rest_lost_is_the_transport_not_the_request() {
    let client = reqwest::Client::builder().timeout(Duration::from_secs(2)).build().unwrap();
    let refused = client.get("http://127.0.0.1:1/").send().await.expect_err("nothing listens on port 1");
    assert!(crate::db::rest::lost(&refused));
    let bad = client.get("http://[not a host/").send().await.expect_err("not a URL");
    assert!(!crate::db::rest::lost(&bad));
}

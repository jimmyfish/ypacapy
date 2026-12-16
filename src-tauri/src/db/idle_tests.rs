//! Idle::checkout, the one checkout SQL Server's clients and Oracle's sessions share (each had its own copy): a
//! permit within the wait, then the idle connection put back last, pinged first when it sat past `stale`; one that
//! fails its ping is dropped (closed) and the next one tried; none left, a new one dialled. Every slot staying busy is
//! its own error (Busy), never the dial's, so the run says busy and not "Couldn't connect".
//!
//! Written before the code, against: `Idle::checkout(&self, wait, ping, dial) -> Result<Lease<C>, Checkout<E>>`,
//! `ping: AsyncFnMut(C) -> Option<C>` (Some: it answered, back to use), `dial: AsyncFnOnce(Permit) -> Result<(C, Permit),
//! E>` (the slot goes with the dial and comes back with the connection), and `enum Checkout<E> { Shut(Shut), Dial(E) }`
//! (`Shut::{Closed, Busy}`). The adapter below is the only place that names them. `Checkout::into_failed` makes a run's
//! failure of it, the same for both engines.

use std::sync::atomic::{AtomicUsize, Ordering};

use super::*;

/// A connection that records its number when it's dropped (closed)
struct Num(u32, Arc<Mutex<Vec<u32>>>);

impl Drop for Num {
    fn drop(&mut self) {
        self.1.lock().unwrap().push(self.0);
    }
}

type Closed = Arc<Mutex<Vec<u32>>>;

/// What a checkout did: the pings it sent (by number), and the dials
#[derive(Default)]
struct Calls {
    pinged: Mutex<Vec<u32>>,
    dials: AtomicUsize,
}

/// Puts `nums` idle in that order (the last is taken first), through leases that end
async fn idle_with(i: &Idle<Num>, closed: &Closed, nums: &[u32]) {
    let mut out = vec![];
    for n in nums {
        out.push(i.lease(i.permit(Duration::from_secs(1)).await.unwrap(), Num(*n, closed.clone())));
    }
    // dropped in order: the first back is the first put idle
    for l in out {
        drop(l);
    }
}

/// Waits for the drops on the blocking threads until `closed` holds `want` (in any order)
async fn closes(closed: &Closed, want: &[u32]) {
    let mut want = want.to_vec();
    want.sort();
    for _ in 0..400 {
        let mut now = closed.lock().unwrap().clone();
        now.sort();
        if now == want {
            return;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    panic!("closed {:?}, not {want:?}", closed.lock().unwrap());
}

// ---------- adapter ----------

/// A checkout where the connections numbered in `dead` fail their ping, and a dial gives `dialled` (Err: the dial's
/// error)
async fn checkout(
    i: &Idle<Num>,
    closed: &Closed,
    wait: Duration,
    dead: &[u32],
    dialled: Result<u32, &'static str>,
    calls: &Calls,
) -> Result<Lease<Num>, Checkout<&'static str>> {
    i.checkout(
        wait,
        async |c: Num| {
            calls.pinged.lock().unwrap().push(c.0);
            if dead.contains(&c.0) {
                None
            } else {
                Some(c)
            }
        },
        async |permit| {
            calls.dials.fetch_add(1, Ordering::SeqCst);
            dialled.map(|n| (Num(n, closed.clone()), permit))
        },
    )
    .await
}

// ---------- busy and closed ----------

#[tokio::test]
async fn every_slot_busy_after_the_wait_is_busy_not_a_dial_error() {
    let i: Idle<Num> = Idle::new(1, 1, Duration::from_secs(30));
    let closed = Closed::default();
    let _held = i.permit(Duration::from_secs(1)).await.unwrap();
    let calls = Calls::default();
    let r = checkout(&i, &closed, Duration::from_millis(20), &[], Err("refused"), &calls).await;
    assert!(matches!(r, Err(Checkout::Shut(Shut::Busy))), "busy, not the dial's error");
    assert_eq!(calls.dials.load(Ordering::SeqCst), 0, "nothing dialled without a slot");
}

#[tokio::test]
async fn a_closed_store_is_closed() {
    let i: Idle<Num> = Idle::new(1, 1, Duration::from_secs(30));
    let closed = Closed::default();
    i.close();
    let calls = Calls::default();
    assert!(matches!(checkout(&i, &closed, Duration::from_secs(1), &[], Ok(9), &calls).await, Err(Checkout::Shut(Shut::Closed))));
    assert_eq!(calls.dials.load(Ordering::SeqCst), 0);
}

// ---------- idle ones first ----------

#[tokio::test]
async fn a_fresh_idle_one_is_used_without_a_ping() {
    let i: Idle<Num> = Idle::new(4, 4, Duration::from_secs(30));
    let closed = Closed::default();
    idle_with(&i, &closed, &[1, 2]).await;
    let calls = Calls::default();
    let l = checkout(&i, &closed, Duration::from_secs(1), &[], Ok(9), &calls).await.expect("a lease");
    assert_eq!(l.0, 2, "the one put back last");
    assert!(calls.pinged.lock().unwrap().is_empty(), "not stale: no ping");
    assert_eq!(calls.dials.load(Ordering::SeqCst), 0);
}

#[tokio::test]
async fn a_stale_one_that_fails_its_ping_is_dropped_and_the_next_tried() {
    let i: Idle<Num> = Idle::new(4, 4, Duration::ZERO);
    let closed = Closed::default();
    idle_with(&i, &closed, &[1, 2, 3]).await;
    let calls = Calls::default();
    let l = checkout(&i, &closed, Duration::from_secs(1), &[3], Ok(9), &calls).await.expect("a lease");
    assert_eq!(l.0, 2, "3 didn't answer; 2 did");
    assert_eq!(*calls.pinged.lock().unwrap(), [3, 2]);
    assert_eq!(calls.dials.load(Ordering::SeqCst), 0, "no dial while an idle one answers");
    closes(&closed, &[3]).await;
    drop(l);
    // 1 was never touched, 2 went back idle
    let calls = Calls::default();
    assert_eq!(checkout(&i, &closed, Duration::from_secs(1), &[], Ok(9), &calls).await.expect("a lease").0, 2);
}

#[tokio::test]
async fn none_answering_dials_a_new_one() {
    let i: Idle<Num> = Idle::new(4, 4, Duration::ZERO);
    let closed = Closed::default();
    idle_with(&i, &closed, &[1, 2]).await;
    let calls = Calls::default();
    let l = checkout(&i, &closed, Duration::from_secs(1), &[1, 2], Ok(7), &calls).await.expect("a lease");
    assert_eq!(l.0, 7);
    assert_eq!(*calls.pinged.lock().unwrap(), [2, 1]);
    assert_eq!(calls.dials.load(Ordering::SeqCst), 1);
    closes(&closed, &[1, 2]).await;
}

#[tokio::test]
async fn a_failed_dial_is_the_dials_error_and_frees_its_slot() {
    let i: Idle<Num> = Idle::new(1, 1, Duration::from_secs(30));
    let closed = Closed::default();
    let calls = Calls::default();
    let r = checkout(&i, &closed, Duration::from_secs(1), &[], Err("Connection refused"), &calls).await;
    assert!(matches!(r, Err(Checkout::Dial("Connection refused"))));
    assert!(i.try_permit().is_some(), "the permit went with the failed dial");
}

#[tokio::test]
async fn the_lease_holds_the_slot_until_it_ends() {
    let i: Idle<Num> = Idle::new(1, 1, Duration::from_secs(30));
    let closed = Closed::default();
    let calls = Calls::default();
    let l = checkout(&i, &closed, Duration::from_secs(1), &[], Ok(5), &calls).await.expect("a lease");
    assert!(i.try_permit().is_none());
    drop(l);
    assert!(i.try_permit().is_some());
}

#[test]
fn a_failed_checkout_as_a_run_failure() {
    let failed = |c: Checkout<&'static str>| c.into_failed::<()>(|| "All 4 busy.".into(), |e| OpenErr::new(e, false));
    // busy is the run's own error, in the engine's words: never "Couldn't connect"
    assert!(matches!(failed(Checkout::Shut(Shut::Busy)), Failed::Busy(w) if w == "All 4 busy."));
    // closed reads as lost, so the outcome offers Reconnect
    assert!(matches!(failed(Checkout::Shut(Shut::Closed)), Failed::Connect(e) if e.lost && e.message == "The connection was closed."));
    assert!(matches!(failed(Checkout::Dial("Connection refused")), Failed::Connect(e) if !e.lost && e.message == "Connection refused"));
    // a catalog read's line
    assert_eq!(Checkout::<&str>::Shut(Shut::Busy).into_text(|| "All 4 busy.".into(), str::to_string), "All 4 busy.");
    assert_eq!(Checkout::<&str>::Shut(Shut::Closed).into_text(|| "All 4 busy.".into(), str::to_string), "The connection was closed.");
}

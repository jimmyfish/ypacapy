//! The idle connections an engine keeps between runs (SQL Server's clients, Oracle's sessions): up to `cap` live at
//! once, each held under a permit for as long as a run has it, and up to `keep` idle ones waiting for the next run.
//! The engine dials and pings them; this keeps count and order, hands them out as leases and takes them back.
//! - a connection closes by being dropped (the engine's `Drop` signs off), on a blocking thread since a sign-off can
//!   block; the lease's permit goes with it, so the slot stays taken until the drop is done
//! - a lease that ends goes back idle (not spoiled, the store open, fewer than `keep` idle), else it closes
//! - closing the store closes its semaphore: a run waiting for a slot gets Shut::Closed, nothing is taken after, the
//!   idle ones close now and the leases still out close when they end

use std::ops::{Deref, DerefMut};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use tokio::sync::{OwnedSemaphorePermit, Semaphore};

use super::sql_run::Failed;
use super::OpenErr;

/// One of the `cap` live connections, held while a lease has it and until its drop is done
pub(in crate::db) struct Permit {
    _slot: OwnedSemaphorePermit,
}

/// Why there's no permit
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(in crate::db) enum Shut {
    /// the connection was closed (before or while waiting)
    Closed,
    /// every slot stayed taken for the whole wait: the run's error, never a failed connect
    Busy,
}

/// Why a checkout gave no lease: no permit, or no connection under it
#[derive(Debug)]
pub(in crate::db) enum Checkout<E> {
    Shut(Shut),
    /// none idle answered and a new one didn't open: the engine's error
    Dial(E),
}

impl<E> From<Shut> for Checkout<E> {
    fn from(s: Shut) -> Self {
        Checkout::Shut(s)
    }
}

/// A closed connection, in a run's, a save's and a catalog read's words
const CLOSED: &str = "The connection was closed.";

impl<E> Checkout<E> {
    /// As a run's or a save's failure: every slot busy is the run's own error in the engine's words (`busy`), never
    /// "Couldn't connect"; a closed connection is a lost one (the outcome offers Reconnect); none dialled, a failed
    /// connect in the engine's words (`open_err`)
    pub fn into_failed<R>(self, busy: impl FnOnce() -> String, open_err: impl FnOnce(E) -> OpenErr) -> Failed<R> {
        match self {
            Checkout::Shut(Shut::Busy) => Failed::Busy(busy()),
            Checkout::Shut(Shut::Closed) => Failed::Connect(OpenErr::new(CLOSED, true)),
            Checkout::Dial(e) => Failed::Connect(open_err(e)),
        }
    }

    /// As a catalog read's error, in a line: `busy`'s words, the closed connection's, or the dial's (`dial`)
    pub fn into_text(self, busy: impl FnOnce() -> String, dial: impl FnOnce(E) -> String) -> String {
        match self {
            Checkout::Shut(Shut::Busy) => busy(),
            Checkout::Shut(Shut::Closed) => CLOSED.into(),
            Checkout::Dial(e) => dial(e),
        }
    }
}

/// Drops what closes (a connection, with its permit after it) on a blocking thread: a sign-off waits on the server.
/// Inline when there's no tokio runtime to hand it to.
pub(in crate::db) fn drop_off<T: Send + 'static>(gone: T) {
    match tokio::runtime::Handle::try_current() {
        Ok(rt) => drop(rt.spawn_blocking(move || drop(gone))),
        Err(_) => drop(gone),
    }
}

struct Store<C> {
    /// last in, first out: the one the previous run left (its session and whatever it left set on it) and the
    /// likeliest to still be up
    idle: Mutex<Vec<(C, Instant)>>,
    /// closed when the store is: nothing waits for a slot after that
    slots: Arc<Semaphore>,
    keep: usize,
    stale: Duration,
}

impl<C> Store<C> {
    fn list(&self) -> std::sync::MutexGuard<'_, Vec<(C, Instant)>> {
        self.idle.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// A connection back from a lease, or seeded: idle while the store is open and fewer than `keep` are. Some: not
    /// kept, the caller closes it.
    fn put(&self, c: C) -> Option<C> {
        let mut idle = self.list();
        // checked under the lock: close() closes the semaphore before it drains, so one put here is drained
        if !self.slots.is_closed() && idle.len() < self.keep {
            idle.push((c, Instant::now()));
            None
        } else {
            Some(c)
        }
    }
}

pub(in crate::db) struct Idle<C> {
    store: Arc<Store<C>>,
}

impl<C: Send + 'static> Idle<C> {
    /// `cap` connections live at once, `keep` of them idle; one idle longer than `stale` is pinged before it's used
    pub fn new(cap: usize, keep: usize, stale: Duration) -> Self {
        Idle { store: Arc::new(Store { idle: Mutex::new(vec![]), slots: Arc::new(Semaphore::new(cap)), keep, stale }) }
    }

    /// A connection dialled outside a lease (SQL Server's first client, the one that read the version), put idle
    /// without a permit: the next run picks it up. Closed instead when the store is, or enough are idle.
    pub fn seed(&self, c: C) {
        if let Some(c) = self.store.put(c) {
            drop_off(c);
        }
    }

    /// One of the `cap` live connections, waiting up to `wait` while all are out. Err: the connection was closed
    /// (before or while waiting), or every slot stayed taken.
    pub async fn permit(&self, wait: Duration) -> Result<Permit, Shut> {
        match tokio::time::timeout(wait, self.store.slots.clone().acquire_owned()).await {
            Ok(Ok(p)) => Ok(Permit { _slot: p }),
            Ok(Err(_)) => Err(Shut::Closed),
            Err(_) => Err(Shut::Busy),
        }
    }

    /// A permit if one is free now, for work that shouldn't wait on the runs (the heartbeat). None: all out, or the
    /// connection was closed.
    pub fn try_permit(&self) -> Option<Permit> {
        self.store.slots.clone().try_acquire_owned().ok().map(|p| Permit { _slot: p })
    }

    /// The idle connection put back last, and whether it sat longer than `stale` (ping it before use). None: none
    /// idle, or the store was closed.
    pub fn take(&self) -> Option<(C, bool)> {
        let mut idle = self.store.list();
        if self.store.slots.is_closed() {
            return None;
        }
        idle.pop().map(|(c, at)| (c, at.elapsed() >= self.store.stale))
    }

    /// A connection for one run, save or catalog read (SQL Server's clients and Oracle's sessions alike): once one of
    /// the `cap` slots is free (waiting up to `wait`), the idle one put back last, `ping`ed first when it sat longer
    /// than `stale` (Some: it answered; one that didn't is dropped, which closes it, and the next one tried); none
    /// left, a new one from `dial`. `dial` holds the slot and hands it back with the connection, so one that signs in
    /// after the caller gave up on it can keep the slot until it has closed (Oracle's, on its thread).
    pub async fn checkout<E>(
        &self,
        wait: Duration,
        mut ping: impl AsyncFnMut(C) -> Option<C>,
        dial: impl AsyncFnOnce(Permit) -> Result<(C, Permit), E>,
    ) -> Result<Lease<C>, Checkout<E>> {
        let permit = self.permit(wait).await?;
        while let Some((c, stale)) = self.take() {
            if !stale {
                return Ok(self.lease(permit, c));
            }
            if let Some(c) = ping(c).await {
                return Ok(self.lease(permit, c));
            }
        }
        let (c, permit) = dial(permit).await.map_err(Checkout::Dial)?;
        Ok(self.lease(permit, c))
    }

    /// The heartbeat under `permit` (try_permit's): `check` on the idle one put back last (Some: it answered, and goes
    /// back idle; one that didn't is dropped, which closes it); when none was idle or it didn't answer, `fresh` opens a
    /// new one and checks it, to tell a stale connection from a server that's gone (Ok(Some): it goes idle). Err: the
    /// new one's.
    pub async fn beat<E>(
        &self,
        permit: Permit,
        check: impl AsyncFnOnce(C) -> Option<C>,
        fresh: impl AsyncFnOnce(Permit) -> Result<(Option<C>, Permit), E>,
    ) -> Result<(), E> {
        if let Some((c, _)) = self.take() {
            if let Some(c) = check(c).await {
                // back idle as the lease ends
                drop(self.lease(permit, c));
                return Ok(());
            }
        }
        if let (Some(c), permit) = fresh(permit).await? {
            drop(self.lease(permit, c));
        }
        Ok(())
    }

    /// A connection handed out under `permit`: it comes back when the lease ends
    pub fn lease(&self, permit: Permit, c: C) -> Lease<C> {
        Lease { c: Some(c), permit: Some(permit), store: self.store.clone(), keep: AtomicBool::new(true) }
    }

    /// The connection was closed: a run waiting for a slot gets Shut::Closed, the idle ones close now, the leases still
    /// out close when they end
    pub fn close(&self) {
        self.store.slots.close();
        let gone: Vec<C> = self.store.list().drain(..).map(|(c, _)| c).collect();
        // idle ones hold no slot: nothing to keep taken while they drop
        for c in gone {
            drop_off(c);
        }
    }
}

/// One connection out of the store for one run, save or catalog read. Ended, it goes back idle, or closes when it
/// was spoiled, the store was closed or enough are idle; its slot stays taken until the drop is done.
pub(in crate::db) struct Lease<C: Send + 'static> {
    c: Option<C>,
    permit: Option<Permit>,
    store: Arc<Store<C>>,
    /// false once spoiled
    keep: AtomicBool,
}

impl<C: Send + 'static> Lease<C> {
    /// Never to be used again: it closes instead of going back (lost, cut off mid-reply, in a state nobody knows)
    pub fn spoil(&self) {
        self.keep.store(false, Ordering::SeqCst);
    }

    /// Not spoiled
    pub fn kept(&self) -> bool {
        self.keep.load(Ordering::SeqCst)
    }
}

impl<C: Send + 'static> Deref for Lease<C> {
    type Target = C;
    fn deref(&self) -> &C {
        self.c.as_ref().expect("a leased connection")
    }
}

impl<C: Send + 'static> DerefMut for Lease<C> {
    fn deref_mut(&mut self) -> &mut C {
        self.c.as_mut().expect("a leased connection")
    }
}

impl<C: Send + 'static> Drop for Lease<C> {
    fn drop(&mut self) {
        let (Some(c), Some(permit)) = (self.c.take(), self.permit.take()) else { return };
        let gone = if self.kept() { self.store.put(c) } else { Some(c) };
        match gone {
            // the connection drops first, then its permit
            Some(c) => drop_off((c, permit)),
            None => drop(permit),
        }
    }
}

#[cfg(test)]
#[path = "idle_tests.rs"]
mod idle_tests;

#[cfg(test)]
mod tests {
    use super::*;

    /// A connection that records its number when it's dropped (closed)
    struct Num(u32, Arc<Mutex<Vec<u32>>>);

    impl Drop for Num {
        fn drop(&mut self) {
            self.1.lock().unwrap().push(self.0);
        }
    }

    type Closed = Arc<Mutex<Vec<u32>>>;

    /// A store of numbers, and what it closed
    fn store(cap: usize, keep: usize, stale: Duration) -> (Idle<Num>, Closed) {
        (Idle::new(cap, keep, stale), Arc::new(Mutex::new(vec![])))
    }

    /// The idle one put back last, its number and staleness; taken out without closing it
    fn take(i: &Idle<Num>) -> Option<(u32, bool)> {
        i.take().map(|(c, stale)| {
            let n = c.0;
            std::mem::forget(c);
            (n, stale)
        })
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

    #[tokio::test]
    async fn last_in_first_out_up_to_keep() {
        let (i, closed) = store(4, 2, Duration::from_secs(30));
        let wait = Duration::from_secs(1);
        let n = |k| Num(k, closed.clone());
        let leases = [i.lease(i.permit(wait).await.unwrap(), n(1)), i.lease(i.permit(wait).await.unwrap(), n(2)), i.lease(i.permit(wait).await.unwrap(), n(3))];
        drop(leases);
        closes(&closed, &[3]).await;
        assert_eq!(take(&i), Some((2, false)));
        assert_eq!(take(&i), Some((1, false)));
        assert_eq!(take(&i), None);
    }

    #[tokio::test]
    async fn spoiled_and_closed_ones_close() {
        let (i, closed) = store(2, 2, Duration::ZERO);
        let wait = Duration::from_secs(1);
        let n = |k| Num(k, closed.clone());
        let l = i.lease(i.permit(wait).await.unwrap(), n(1));
        l.spoil();
        drop(l);
        closes(&closed, &[1]).await;
        drop(i.lease(i.permit(wait).await.unwrap(), n(2)));
        assert_eq!(take(&i), Some((2, true)));
        drop(i.lease(i.permit(wait).await.unwrap(), n(3)));
        let out = i.lease(i.permit(wait).await.unwrap(), n(4));
        i.close();
        closes(&closed, &[1, 3]).await;
        drop(out);
        closes(&closed, &[1, 3, 4]).await;
        assert_eq!(take(&i), None);
        assert_eq!(i.permit(wait).await.err(), Some(Shut::Closed));
        assert!(i.try_permit().is_none());
    }

    #[tokio::test]
    async fn permits_cap_the_live_ones() {
        let (i, _) = store(1, 1, Duration::from_secs(30));
        let p = i.permit(Duration::from_secs(1)).await.unwrap();
        assert!(i.try_permit().is_none());
        assert_eq!(i.permit(Duration::from_millis(10)).await.err(), Some(Shut::Busy));
        drop(p);
        assert!(i.try_permit().is_some());
    }

    /// A connection whose drop blocks until its sender says so (or is dropped): a slow sign-off
    struct Gate(std::sync::mpsc::Receiver<()>);

    impl Drop for Gate {
        fn drop(&mut self) {
            let _ = self.0.recv();
        }
    }

    #[tokio::test]
    async fn a_closing_connection_keeps_its_slot() {
        // the drop keeps the permit until it's done
        let i: Idle<Gate> = Idle::new(1, 1, Duration::from_secs(30));
        let (open, gate) = std::sync::mpsc::channel();
        let l = i.lease(i.permit(Duration::from_secs(1)).await.unwrap(), Gate(gate));
        l.spoil();
        drop(l);
        tokio::time::sleep(Duration::from_millis(20)).await;
        assert!(i.try_permit().is_none());
        open.send(()).unwrap();
        assert!(i.permit(Duration::from_secs(2)).await.is_ok());
    }

    #[tokio::test]
    async fn close_wakes_the_waiting() {
        let (i, _) = store(1, 1, Duration::from_secs(30));
        let i = Arc::new(i);
        let _p = i.permit(Duration::from_secs(1)).await.unwrap();
        let waiting = tokio::spawn({
            let i = i.clone();
            async move { i.permit(Duration::from_secs(30)).await.err() }
        });
        tokio::task::yield_now().await;
        i.close();
        assert_eq!(waiting.await.unwrap(), Some(Shut::Closed));
    }

    #[test]
    fn a_seeded_one_waits_idle_without_a_slot() {
        // no tokio runtime here: what closes drops inline
        let (i, closed) = store(1, 1, Duration::from_secs(30));
        i.seed(Num(1, closed.clone()));
        assert!(i.try_permit().is_some());
        i.seed(Num(2, closed.clone()));
        assert_eq!(*closed.lock().unwrap(), [2]);
        i.close();
        assert_eq!(*closed.lock().unwrap(), [2, 1]);
        i.seed(Num(3, closed.clone()));
        assert_eq!(*closed.lock().unwrap(), [2, 1, 3]);
    }
}

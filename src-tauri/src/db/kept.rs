//! What a driver keeps open per connection (a pool, a few clients, sessions, a file's database): opened on first
//! use with one open at a time per key, kept for the session, closed with its tab, opened again after a lost run and
//! pinged by the heartbeat. Each engine says only what is its own, through `Kept`; `Life` hands that to the driver.

use std::future::Future;
use std::hash::{Hash, Hasher};
use std::marker::PhantomData;
use std::sync::LazyLock;

use async_trait::async_trait;

use super::*;

/// Why a connection didn't open, already in words. `lost`: nothing answered (a run offers Reconnect); otherwise the
/// server or the file refused (a password, a lock), which reconnecting wouldn't change.
#[derive(Debug, Clone)]
pub(in crate::db) struct OpenErr {
    pub message: String,
    pub lost: bool,
}

impl OpenErr {
    pub fn new(message: impl Into<String>, lost: bool) -> Self {
        OpenErr { message: message.into(), lost }
    }
}

/// Words alone: a refusal, not a lost connection
impl From<String> for OpenErr {
    fn from(message: String) -> Self {
        OpenErr { message, lost: false }
    }
}

/// Where only words go (the tree, the query line), the error is its message
impl From<OpenErr> for String {
    fn from(e: OpenErr) -> String {
        e.message
    }
}

/// The opens waiting on one key: (the map's address, the key's hash) to the lock they queue on. Two keys that hash
/// alike only wait for each other; the map is read again under the lock.
type Gates = HashMap<(usize, u64), Arc<tokio::sync::Mutex<()>>>;
static GATES: LazyLock<std::sync::Mutex<Gates>> = LazyLock::new(Default::default);

/// One key's place in GATES, let go of when the last open waiting on it is done
struct Gate {
    at: (usize, u64),
    lock: Arc<tokio::sync::Mutex<()>>,
}

impl Gate {
    fn of<K: Hash, V>(map: &V, key: &K) -> Gate {
        let mut h = std::collections::hash_map::DefaultHasher::new();
        key.hash(&mut h);
        let at = (map as *const V as usize, h.finish());
        let lock = GATES.lock().map(|mut g| g.entry(at).or_default().clone()).unwrap_or_default();
        Gate { at, lock }
    }
}

impl Drop for Gate {
    fn drop(&mut self) {
        if let Ok(mut g) = GATES.lock() {
            // GATES's own and this one: nobody else waits on it
            if Arc::strong_count(&self.lock) <= 2 {
                g.remove(&self.at);
            }
        }
    }
}

/// A client kept per key (a connection, or a connection and database), opened on first use. One open runs at a time
/// per key: a second call waits for the first and takes what it kept, so nothing is opened twice and dropped.
pub(in crate::db) async fn kept<K: Eq + Hash, T, E>(
    map: &tokio::sync::Mutex<HashMap<K, Arc<T>>>,
    key: K,
    open: impl Future<Output = Result<T, E>>,
) -> Result<Arc<T>, E> {
    if let Some(o) = map.lock().await.get(&key) {
        return Ok(o.clone());
    }
    let gate = Gate::of(map, &key);
    let _turn = gate.lock.clone().lock_owned().await;
    // the open this one waited for may have kept it
    if let Some(o) = map.lock().await.get(&key) {
        return Ok(o.clone());
    }
    let open = Arc::new(open.await?);
    Ok(map.lock().await.entry(key).or_insert(open).clone())
}

/// How an engine's connection is opened, kept and pinged. Implemented by each engine's open type (the sqlx `Open`,
/// SQL Server's `SOpen`, …); every REST client is one through RestClient.
pub(in crate::db) trait Kept: Send + Sync + Sized + 'static {
    /// what one is kept under: the connection id, or the id and a database
    type Key: Eq + Hash + Clone + Send + Sync + 'static;
    /// the open ones, by key
    fn cache(state: &DbState) -> &tokio::sync::Mutex<HashMap<Self::Key, Arc<Self>>>;
    /// the key for a connection and a database ("": the connection's own); Err when the connection can't open it
    fn key(conn: &Conn, database: &str) -> Result<Self::Key, String>;
    /// the connection a key belongs to
    fn conn_id(key: &Self::Key) -> &str;
    /// opens one, signed in with the keychain's secret: what the server is is part of connecting
    fn connect(conn: &Conn, key: &Self::Key, secret: Option<String>) -> impl Future<Output = Result<Self, OpenErr>> + Send;
    /// the connection's own heartbeat choice; None follows Settings
    fn heartbeat(&self) -> Option<bool>;
    /// pinged at all: a file doesn't drop like a server does
    fn beats(&self) -> bool {
        true
    }
    /// one heartbeat check: Some(answered), None when there was nothing to ask (every client busy with a run)
    fn beat(&self) -> impl Future<Output = Option<bool>> + Send;
    /// opened again by the heartbeat after a run lost it (a file never is)
    fn reopens(_conn: &Conn) -> bool {
        true
    }
    /// what closing does besides forgetting them (a run still holding one keeps it until it ends)
    fn closed(_gone: Vec<Arc<Self>>) {}
}

/// A connection's open one for `database`, opened on demand and kept for the session
pub(in crate::db) async fn open<K: Kept>(state: &DbState, conn: &Conn, database: &str) -> Result<Arc<K>, OpenErr> {
    let key = K::key(conn, database)?;
    kept(K::cache(state), key.clone(), async {
        let secret = password_for(conn).await?;
        // whatever asked for it, opening is part of connecting
        console::again("Connect", K::connect(conn, &key, secret)).await
    })
    .await
}

/// Every open one of a connection, off the map: the next use opens a fresh one
pub(in crate::db) async fn close<K: Kept>(state: &DbState, id: &str) {
    let gone = {
        let mut map = K::cache(state).lock().await;
        let keys: Vec<K::Key> = map.keys().filter(|k| K::conn_id(k) == id).cloned().collect();
        keys.into_iter().filter_map(|k| map.remove(&k)).collect::<Vec<_>>()
    };
    if !gone.is_empty() {
        K::closed(gone);
    }
}

/// The optional heartbeat on each open one that has it on, by connection: every one a connection has open (one per
/// database) has to answer
pub(in crate::db) async fn heartbeat<K: Kept>(state: &DbState, global: bool, beat: &mut Beat<'_>) {
    let mut by_conn: Vec<(String, Vec<Arc<K>>)> = vec![];
    for (k, o) in K::cache(state).lock().await.iter().filter(|(_, o)| o.beats() && o.heartbeat().unwrap_or(global)) {
        let id = K::conn_id(k);
        match by_conn.iter_mut().find(|(x, _)| x == id) {
            Some((_, v)) => v.push(o.clone()),
            None => by_conn.push((id.to_string(), vec![o.clone()])),
        }
    }
    for (id, opens) in by_conn {
        beat.start(&id);
        let mut up = None;
        for o in opens {
            match console::scope(&id, Who::App, "Heartbeat", o.beat()).await {
                Some(false) => {
                    up = Some(false);
                    break;
                }
                Some(true) => up = Some(true),
                None => {}
            }
        }
        beat.done(&id, up);
    }
}

/// What a driver keeps per connection, as the session drives it: reopen after a lost run, close with the tab, the
/// heartbeat
#[async_trait]
pub(in crate::db) trait Lifecycle: Sync {
    /// open the connection again after a drop: its own database, client or console
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String>;
    /// drop what the connection has open; a run still holding it keeps it until it ends
    async fn close(&self, state: &DbState, id: &str);
    /// the optional heartbeat, on each open connection
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>);
}

/// A `Kept` type's lifecycle
pub(in crate::db) struct Life<K>(PhantomData<fn() -> K>);

impl<K> Life<K> {
    pub const NEW: Life<K> = Life(PhantomData);
}

#[async_trait]
impl<K: Kept> Lifecycle for Life<K> {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        if !K::reopens(conn) {
            return Ok(());
        }
        open::<K>(state, conn, "").await.map(|_| ()).map_err(String::from)
    }
    async fn close(&self, state: &DbState, id: &str) {
        close::<K>(state, id).await;
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        heartbeat::<K>(state, global, beat).await;
    }
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};

    use super::*;

    /// Two calls at once open once: the second waits for the first and takes what it kept
    #[tokio::test]
    async fn one_open_per_key() {
        let map: tokio::sync::Mutex<HashMap<String, Arc<usize>>> = Default::default();
        let opened = AtomicUsize::new(0);
        let open = || async {
            opened.fetch_add(1, Ordering::SeqCst);
            tokio::time::sleep(Duration::from_millis(20)).await;
            Ok::<_, String>(7)
        };
        let (a, b) = tokio::join!(kept(&map, "c".to_string(), open()), kept(&map, "c".to_string(), open()));
        assert_eq!((*a.unwrap(), *b.unwrap()), (7, 7));
        assert_eq!(opened.load(Ordering::SeqCst), 1);
        // a failed open keeps nothing: the next call opens again
        let e = kept(&map, "d".to_string(), async { Err::<usize, _>("no".to_string()) }).await;
        assert_eq!(e.err().as_deref(), Some("no"));
        assert_eq!(*kept(&map, "d".to_string(), open()).await.unwrap(), 7);
        assert_eq!(opened.load(Ordering::SeqCst), 2);
        // nothing left waiting
        assert!(GATES.lock().unwrap().keys().all(|(m, _)| *m != &map as *const _ as usize));
    }
}

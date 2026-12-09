//! What a driver keeps open per connection (a pool, a few clients, sessions, a file's database): opened on first
//! use with one open at a time per key, kept for the session, closed with its tab, opened again after a lost run and
//! pinged by the heartbeat. Each engine says only what is its own, through `Kept`; the driver (driver.rs) runs the
//! rest for every engine the same way.

use std::any::{Any, TypeId};
use std::future::Future;
use std::hash::Hash;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{MutexGuard, PoisonError};

use tokio::sync::OnceCell;

use super::*;

#[cfg(test)]
#[path = "kept_tests.rs"]
mod kept_tests;

/// Why a connection didn't open, already in words. `lost`: nothing answered (a run offers Reconnect); otherwise the
/// server or the file refused (a password, a lock), which reconnecting wouldn't change.
/// (pub: the REST clients' connect, a pub trait's, returns it)
#[derive(Debug, Clone)]
pub struct OpenErr {
    pub message: String,
    pub lost: bool,
}

impl OpenErr {
    pub fn new(message: impl Into<String>, lost: bool) -> Self {
        OpenErr { message: message.into(), lost }
    }

    /// Refused before anything answered or by what answered (a setting, a file, a password): reconnecting wouldn't
    /// change it
    pub fn refused(message: impl Into<String>) -> Self {
        OpenErr::new(message, false)
    }
}

/// Where only words go (the tree, the query line), the error is its message
impl From<OpenErr> for String {
    fn from(e: OpenErr) -> String {
        e.message
    }
}

/// What an open one is kept under: it names its connection, and a connection and database give it
pub(in crate::db) trait KeepKey: Eq + Hash + Clone + Send + Sync + 'static {
    /// the key for a connection and a database ("": the connection's own)
    fn of(conn: &Conn, database: &str) -> Self;
    /// the connection it belongs to
    fn conn_id(&self) -> &str;
}

/// One per connection, whatever database is asked for: the engines whose one client serves every database (or that
/// have one)
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub(in crate::db) struct PerConn(pub String);

impl KeepKey for PerConn {
    fn of(conn: &Conn, _database: &str) -> Self {
        PerConn(conn.id.clone())
    }
    fn conn_id(&self) -> &str {
        &self.0
    }
}

/// One per connection and database: (connection id, database; "" for the connection's own)
impl KeepKey for (String, String) {
    fn of(conn: &Conn, database: &str) -> Self {
        (conn.id.clone(), database.to_string())
    }
    fn conn_id(&self) -> &str {
        &self.0
    }
}

/// Clients kept per key, opened on first use. One open runs at a time per key: a second call waits on the key's cell
/// and takes what the first kept, so nothing is opened twice and dropped. Taking a key out (closing) while its open
/// is still running leaves that open an orphan cell: the caller gets its client for that one use, and it never lands
/// here, so a closed connection stays closed. The close that missed it is owed (`open_owed`).
pub(in crate::db) struct Keep<K, T> {
    cells: std::sync::Mutex<HashMap<K, Arc<Cell<T>>>>,
}

/// One key's open, once it's there
struct Cell<T> {
    open: OnceCell<Arc<T>>,
    /// taken out (closed) before its open landed: whichever call's open lands in it owes the close. Read and set
    /// under Keep's lock, with what `take` saw.
    owed: AtomicBool,
}

impl<T> Default for Cell<T> {
    fn default() -> Self {
        Cell { open: OnceCell::new(), owed: AtomicBool::new(false) }
    }
}

impl<K, T> Default for Keep<K, T> {
    fn default() -> Self {
        Keep { cells: Default::default() }
    }
}

impl<K: Eq + Hash + Clone, T> Keep<K, T> {
    /// Holding `value` under `key` already (what connecting opened on the way)
    pub fn holding(key: K, value: T) -> Self {
        let keep = Keep::default();
        keep.put(key, Arc::new(value));
        keep
    }

    /// `value` kept under `key`, as if opened there
    pub fn put(&self, key: K, value: Arc<T>) {
        self.cells().insert(key, Arc::new(Cell { open: OnceCell::new_with(Some(value)), owed: AtomicBool::new(false) }));
    }

    fn cells(&self) -> MutexGuard<'_, HashMap<K, Arc<Cell<T>>>> {
        self.cells.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// The one kept under `key`, else what `open` gives, kept. A failed open keeps nothing: the next call opens
    /// again (one already waiting on the key tries its own).
    pub async fn get_or_open<E>(&self, key: K, open: impl Future<Output = Result<T, E>>) -> Result<Arc<T>, E> {
        self.open_owed(key, open).await.map(|(o, _)| o)
    }

    /// The same, and whether the caller owes the open a close: its key was taken out (closed) while it was opening,
    /// so it isn't kept and the close never saw it. Only one call is told so per orphan.
    pub async fn open_owed<E>(&self, key: K, open: impl Future<Output = Result<T, E>>) -> Result<(Arc<T>, bool), E> {
        let cell = self.cells().entry(key.clone()).or_default().clone();
        let got = cell.open.get_or_try_init(|| async { open.await.map(Arc::new) }).await.cloned();
        let mut cells = self.cells();
        match got {
            // under the lock `take` read the cell with: it saw no open there, and this one landed since
            Ok(o) => Ok((o, cell.owed.swap(false, Ordering::SeqCst))),
            Err(e) => {
                // the map's and this call's: nobody else waits on it
                if cells.get(&key).is_some_and(|c| Arc::ptr_eq(c, &cell) && !c.open.initialized() && Arc::strong_count(c) == 2) {
                    cells.remove(&key);
                }
                Err(e)
            }
        }
    }

    /// The one kept under `key`, if it's open
    pub fn get(&self, key: &K) -> Option<Arc<T>> {
        self.cells().get(key).and_then(|c| c.open.get().cloned())
    }

    /// Every open one, with its key
    pub fn opened(&self) -> Vec<(K, Arc<T>)> {
        self.cells().iter().filter_map(|(k, c)| c.open.get().map(|o| (k.clone(), o.clone()))).collect()
    }

    /// Takes out every key `which` picks, opens still running on them included; what was open, for closing. An open
    /// still running is owed its close by whoever gets it (`open_owed`).
    pub fn take(&self, which: impl Fn(&K) -> bool) -> Vec<Arc<T>> {
        let mut cells = self.cells();
        let keys: Vec<K> = cells.keys().filter(|k| which(k)).cloned().collect();
        let taken: Vec<Arc<Cell<T>>> = keys.into_iter().filter_map(|k| cells.remove(&k)).collect();
        taken
            .into_iter()
            .filter_map(|c| {
                let open = c.open.get().cloned();
                if open.is_none() {
                    c.owed.store(true, Ordering::SeqCst);
                }
                open
            })
            .collect()
    }
}

/// Every engine's open ones, one `Keep` per `Kept` type (DbState.opens)
#[derive(Default)]
pub(in crate::db) struct Opens(std::sync::Mutex<HashMap<TypeId, Arc<dyn Any + Send + Sync>>>);

impl Opens {
    /// `K`'s open ones, made empty on first use
    fn of<K: Kept>(&self) -> Arc<Keep<K::Key, K>> {
        let any = self.0.lock().unwrap_or_else(PoisonError::into_inner).entry(TypeId::of::<K>()).or_insert_with(|| Arc::new(Keep::<K::Key, K>::default())).clone();
        any.downcast().expect("the Keep under K's type id is K's")
    }
}

#[cfg(test)]
impl DbState {
    /// `open` kept under `key`, as if the connection had opened it: the live tests sign in with their own secret, as
    /// there's no keychain there
    pub(in crate::db) fn keep<K: Kept>(&self, key: K::Key, open: Arc<K>) {
        self.opens.of::<K>().put(key, open);
    }
}

/// How an engine's connection is opened, kept and pinged. Implemented by each engine's open type (the sqlx `Open`,
/// SQL Server's `SOpen`, …); every REST client is one through RestClient.
pub(in crate::db) trait Kept: Send + Sync + Sized + 'static {
    /// what one is kept under: `PerConn`, or (connection id, database)
    type Key: KeepKey;
    /// the key for a connection and a database ("": the connection's own); Err when the connection can't open it
    fn key(conn: &Conn, database: &str) -> Result<Self::Key, String> {
        Ok(Self::Key::of(conn, database))
    }
    /// opens one, signed in with the keychain's secret: what the server is is part of connecting. The error says
    /// whether anything answered (OpenErr.lost), in the engine's own reading of its driver's error.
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

/// A connection's open one for `database`, opened on demand and kept for the session. One whose connection was
/// closed while it opened serves this one use, then gets the engine's close (`close_when_free`).
pub(in crate::db) async fn open<K: Kept>(state: &DbState, conn: &Conn, database: &str) -> Result<Arc<K>, OpenErr> {
    let key = K::key(conn, database).map_err(OpenErr::refused)?;
    let (open, owed) = state
        .opens
        .of::<K>()
        .open_owed(key.clone(), async {
            let secret = password_for(conn).await.map_err(OpenErr::refused)?;
            // whatever asked for it, opening is part of connecting
            console::again("Connect", K::connect(conn, &key, secret)).await
        })
        .await?;
    if owed {
        close_when_free(open.clone());
    }
    Ok(open)
}

/// How often an orphan open is looked at, until nothing but the close holds it
const FREE_CHECK: Duration = Duration::from_millis(250);

/// An open the connection's close missed (it landed after the close): the engine's `closed` once nothing else holds
/// it, the calls that got it done with their one use (at once, when nothing does). A run's own client isn't shut
/// under it (MongoDB's shutdown), and a pool or a session isn't left open (sqlx, SQL Server, Oracle).
fn close_when_free<K: Kept>(open: Arc<K>) {
    tauri::async_runtime::spawn(async move {
        while Arc::strong_count(&open) > 1 {
            tokio::time::sleep(FREE_CHECK).await;
        }
        K::closed(vec![open]);
    });
}

/// Open the connection again after a drop: its own database, client or console
pub(in crate::db) async fn reopen<K: Kept>(state: &DbState, conn: &Conn) -> Result<(), String> {
    if !K::reopens(conn) {
        return Ok(());
    }
    open::<K>(state, conn, "").await.map(|_| ()).map_err(String::from)
}

/// Every open one of a connection, off the map: the next use opens a fresh one
pub(in crate::db) fn close<K: Kept>(state: &DbState, id: &str) {
    let gone = state.opens.of::<K>().take(|k| k.conn_id() == id);
    if !gone.is_empty() {
        K::closed(gone);
    }
}

/// The optional heartbeat on each open one that has it on, by connection: every one a connection has open (one per
/// database) has to answer
pub(in crate::db) async fn heartbeat<K: Kept>(state: &DbState, global: bool, beat: &mut Beat<'_>) {
    let mut by_conn: Vec<(String, Vec<Arc<K>>)> = vec![];
    for (k, o) in state.opens.of::<K>().opened().into_iter().filter(|(_, o)| o.beats() && o.heartbeat().unwrap_or(global)) {
        let id = k.conn_id();
        match by_conn.iter_mut().find(|(x, _)| x == id) {
            Some((_, v)) => v.push(o),
            None => by_conn.push((id.to_string(), vec![o])),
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

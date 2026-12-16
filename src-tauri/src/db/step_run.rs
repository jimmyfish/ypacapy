//! The console's run on the engines whose guard reads kinds and that send a list, one item after another: Redis's
//! commands, and the requests of Elasticsearch, OpenSearch and Qdrant. Parse, each item classified once (its kind
//! decides the guard's ask, whether it wrote and whether the tree is stale), each item in order on the engine's
//! connection under Cancel and the timeout, the outcome and its history row. The engine says only what is its own,
//! through Steps.
//!
//! A MongoDB run is a list of one call: an item can be refused before it's sent (an argument ypacapy can't pass), the
//! server can stop it at the statement timeout itself (Fault::Stopped), and the client waits a little longer than the
//! server does.
//!
//! The run ends as every run does (sql_run::conclude): a connect that failed worded, a lost connection dropped, the
//! History row.

use std::future::Future;

use super::kinds::{self, Class, OpGuard, WriteKind};
use super::outcome::Finish;
use super::*;
pub(in crate::db) use sql_run::Fault;
use sql_run::{conclude, Entry};

/// The hint under a lost connection when nothing ran before the item that lost it
const RESEND: &str = "A read is safe to send again; Capy never resends a write on its own.";

/// A run's start: what it was asked with, and its clock
pub(in crate::db) struct Begun<'a> {
    pub req: RunRequest,
    conn: &'a Conn,
    cx: Ctx<'a>,
    t: Instant,
}

impl<'a> Begun<'a> {
    pub fn new(req: RunRequest, conn: &'a Conn, cx: Ctx<'a>) -> Self {
        Begun { req, conn, cx, t: Instant::now() }
    }

    /// ms since the run started
    pub fn ms(&self) -> u64 {
        self.t.elapsed().as_millis() as u64
    }

    /// The statement timeout, in seconds (0: none)
    pub fn timeout_s(&self) -> u64 {
        self.conn.timeout_s(self.cx.settings)
    }

    pub fn conn(&self) -> &Conn {
        self.conn
    }

    pub fn settings(&self) -> &SettingsState {
        self.cx.settings
    }

    /// The write guard on the run's ops (kind, what asks), the kinds being the engine's: Some(the ask) when it wants
    /// an approval first. The run's approval is spent here.
    /// `targets`: what the ops that name one act on, for the ask's words.
    pub async fn ask<K: WriteKind>(&mut self, ops: kinds::Ops<K>, targets: &[(String, guard::Target)], unknown: bool) -> Result<Option<RunOutcome>, String> {
        let ask = guard::check_ops(ops, targets, unknown, self.conn, self.req.approval.take(), self.cx.guard).await?;
        Ok(ask.map(RunOutcome::Ask))
    }
}

/// The document and key engines' count for History: what the run changed, else the last set's documents (its rows
/// when it has none)
pub(in crate::db) fn doc_rows(sets: &[ResultSet], affected: &Option<u64>) -> Option<i64> {
    affected.map(|a| a as i64).or(sets.last().map(|s| s.docs.as_ref().map_or(s.rows.len(), Vec::len) as i64))
}

/// What one reply shows: its set, and its lines in Messages
pub(in crate::db) struct Shown {
    /// None: nothing to show (a MongoDB call that answered without documents)
    pub set: Option<ResultSet>,
    pub messages: Vec<String>,
    /// the row limit ypacapy added to it; the run's is the last item's
    pub limit: Option<usize>,
}

/// How an item the server didn't carry out ends the run
pub(in crate::db) enum Ended {
    /// the server refused it: the engine's error box (the run sets its ms)
    Error(RunError),
    /// the engine wouldn't send it (an argument it can't pass): these words, and nothing was sent
    NotSent(String),
}

/// How a run of one request or command after another ended: every reply (the item, its reply, its ms); the replies
/// before the one that failed, its index and why; or Cancel or the timeout stopped it (or the server, for them)
enum Step<I, R, E> {
    Done(Vec<(I, R, u64)>),
    Failed(Vec<(I, R, u64)>, usize, E),
    Cancelled(Stop),
}

/// The kind an engine's guard reads its items as
pub(in crate::db) type KindOf<S> = <<S as Steps>::Guard as OpGuard>::Kind;

/// What an engine brings to the shared run
pub(in crate::db) trait Steps {
    /// the connection's open client, kept for the session: opened once the guard let the run through
    type Open: Kept;
    /// what one run sends on: Redis's console connection; nothing for HTTP
    type Session: Send;
    /// one request or command, as parsed
    type Item: Send + Sync;
    type Reply: Send + Sync;
    /// a refusal, as the server sent it (Fault::Server)
    type Refusal: Send;
    /// what each item is, for the guard: read once per item, after the parse
    type Guard: OpGuard;
    /// "request", "command": what the hint names
    const NOUN: &'static str;

    /// The text into items; or the error box that says why not (nothing was sent). The run sets its ms.
    fn parse(sql: &str, conn: &Conn) -> Result<Vec<Self::Item>, Box<RunError>>;
    /// what of an item the guard reads
    fn guarded(item: &Self::Item) -> &<Self::Guard as OpGuard>::Item;
    /// How long the run waits on the client for a statement timeout of `timeout_s` (0: none)
    fn wait_s(timeout_s: u64) -> u64 {
        timeout_s
    }
    fn session(open: &Self::Open, begun: &Begun<'_>) -> impl Future<Output = Result<Self::Session, Fault<Self::Refusal>>> + Send;
    /// sends one item, recorded in the console history as it replies; `write`: it's a write (the history's flag)
    fn send(
        open: &Self::Open,
        session: &mut Self::Session,
        item: &Self::Item,
        write: bool,
    ) -> impl Future<Output = Result<Self::Reply, Fault<Self::Refusal>>> + Send;
    /// Cancel, the timeout or a lost connection gave up on the run: Redis drops the console's connection, which may
    /// still have the command running
    fn given_up(_open: &Self::Open) -> impl Future<Output = ()> + Send {
        async {}
    }
    /// The error box when the connection went during an item (Fault::Lost, `message` the transport's words): "Lost
    /// the connection to …", what ran before it (`ran`) under it, else RESEND. `session`: the run's, when it opened
    /// (what an engine read on the way: MongoDB's server that never answered).
    fn lost(_session: Option<&Self::Session>, conn: &Conn, message: String, ran: Option<String>) -> RunError {
        RunError::connection_lost(conn, message, ran.unwrap_or_else(|| RESEND.into()), 0)
    }
    /// The server's refusal of `item`; `ran` says what ran before it
    fn refused(open: &Self::Open, sql: &str, item: &Self::Item, refusal: Self::Refusal, ran: Option<String>) -> impl Future<Output = Ended> + Send;
    fn shown(open: &Self::Open, conn: &Conn, item: &Self::Item, write: bool, reply: &Self::Reply, ms: u64) -> Shown;
    /// The reply left the tree stale (a create, a drop): told by the item's kind, unless the engine knows from the
    /// reply
    fn ddl(class: &Class<KindOf<Self>>, _reply: &Self::Reply) -> bool {
        matches!(class, Class::Write(k) if k.is_ddl())
    }
    /// The run ends with rows to show, by the last item: when it reads
    fn ends_with_rows(write: bool, _reply: &Self::Reply) -> bool {
        !write
    }
    /// a last line for Messages, after every reply's
    fn footer(_open: &Self::Open, _conn: &Conn) -> Option<String> {
        None
    }
    /// how many the last item changed, when it wrote and the server says
    fn affected(item: &Self::Item, reply: &Self::Reply) -> Option<u64>;
    /// what the history row names as the database (a run whose connection didn't open names the one it asked for)
    fn history_db(open: &Self::Open, begun: &Begun<'_>) -> String;
}

/// "The 3 requests before it ran.": what ran before the item that failed; None when it was the first
fn ran_before(n: usize, noun: &str) -> Option<String> {
    match n {
        0 => None,
        1 => Some(format!("The {noun} before it ran.")),
        n => Some(format!("The {n} {noun}s before it ran.")),
    }
}

/// A console run, item by item. The engine's client opens only once the guard let the run through.
pub(in crate::db) async fn run<S: Steps>(req: RunRequest, conn: &Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let mut begun = Begun::new(req, conn, cx);
    let items = match S::parse(&begun.req.sql, conn) {
        Ok(p) => p,
        Err(e) => return Ok(RunOutcome::Error(RunError { ms: begun.ms(), ..*e })),
    };
    // each item's kind, read once: the ask, what wrote and what left the tree stale all come from these
    let classes: Vec<Class<KindOf<S>>> = items.iter().map(|i| <S::Guard as OpGuard>::classify(S::guarded(i))).collect();
    if let Some((i, why)) = classes.iter().enumerate().find_map(|(i, c)| if let Class::Refused(why) = c { Some((i, *why)) } else { None }) {
        let title = format!("Capy won't send {}", <S::Guard as OpGuard>::name(S::guarded(&items[i])));
        return Ok(RunOutcome::Error(RunError {
            title,
            message: why.into(),
            hint: Some(format!("Nothing was sent to {}.", conn.name)),
            ms: begun.ms(),
            ..Default::default()
        }));
    }
    let ops = kinds::ops_by::<S::Guard>(items.iter().map(S::guarded).zip(&classes));
    let targets = kinds::targets_by::<S::Guard>(items.iter().map(S::guarded).zip(&classes));
    if let Some(ask) = begun.ask(ops, &targets, classes.contains(&Class::Unknown)).await? {
        return Ok(ask);
    }
    let (token, running) = cx.db.track(&begun.req.run_id);
    let started_at = conns::now_ms();
    let (ended, ms, database) = match cx.db.open::<S::Open>(conn, "").await {
        Ok(open) => {
            let (outcome, ms) = steps::<S>(&open, &begun, &items, &classes, &token).await;
            (Ok(outcome), ms, S::history_db(&open, &begun))
        }
        // nothing was sent: the History row names the database the run asked for
        Err(e) => (Err(e), begun.ms(), begun.req.database.clone().unwrap_or_default()),
    };
    drop(running);
    let entry = begun.req.history.then(|| Entry { database, text: begun.req.sql.clone(), started_at, rows: doc_rows });
    Ok(conclude(cx, conn, ms, ended, entry).await)
}

/// The items in order on the engine's open client, under Cancel and the timeout: the outcome they make, and the
/// run's ms when they ended
async fn steps<S: Steps>(open: &S::Open, begun: &Begun<'_>, items: &[S::Item], classes: &[Class<KindOf<S>>], token: &CancellationToken) -> (RunOutcome, u64) {
    let conn = begun.conn();
    let wrote = |i: usize| matches!(classes[i], Class::Write(_));
    // console history: one entry per item, as each replies; the one in flight when Cancel or the timeout drops the
    // work is told by race. Step holds each reply by its item's index. The session outlives the work, for the words
    // of a lost connection.
    let mut session = None;
    let work = async {
        let session = match S::session(open, begun).await {
            Ok(s) => session.insert(s),
            Err(f) => return Step::Failed(vec![], 0, f),
        };
        let mut done = vec![];
        for (i, item) in items.iter().enumerate() {
            let t1 = Instant::now();
            match S::send(open, session, item, wrote(i)).await {
                Ok(r) => done.push((i, r, t1.elapsed().as_millis() as u64)),
                // the server stopped it itself, as the timeout would have
                Err(Fault::Stopped(why)) => return Step::Cancelled(Stop::new(why)),
                Err(f) => return Step::Failed(done, i, f),
            }
        }
        Step::Done(done)
    };
    let step = race(work, token, S::wait_s(begun.timeout_s())).await.unwrap_or_else(Step::Cancelled);
    let elapsed = begun.ms();
    let outcome = match step {
        Step::Cancelled(stop) => {
            S::given_up(open).await;
            RunOutcome::cancelled(elapsed, stop)
        }
        Step::Failed(before, i, fault) => {
            let ran = ran_before(before.len(), S::NOUN);
            let e = match fault {
                // dropped by the run's end (conclude), for the heartbeat to open again
                Fault::Lost(message) => {
                    S::given_up(open).await;
                    S::lost(session.as_ref(), conn, message, ran)
                }
                Fault::Other(message) => RunError { title: format!("The {} didn't get an answer", S::NOUN), message, hint: ran, ..Default::default() },
                Fault::Server(r) => match S::refused(open, &begun.req.sql, &items[i], r, ran.clone()).await {
                    Ended::Error(e) => e,
                    Ended::NotSent(message) => not_sent(conn, message, ran),
                },
                // the work ends a stop as Cancelled before it gets here
                Fault::Stopped(why) => return (RunOutcome::cancelled(elapsed, Stop::new(why)), elapsed),
            };
            RunOutcome::Error(RunError { ms: elapsed, ..e })
        }
        Step::Done(replies) => {
            let mut messages = vec![];
            let mut sets = vec![];
            let (mut ddl, mut limit) = (false, None);
            for (i, r, t1) in &replies {
                let shown = S::shown(open, conn, &items[*i], wrote(*i), r, *t1);
                messages.extend(shown.messages);
                ddl |= S::ddl(&classes[*i], r);
                limit = shown.limit;
                sets.extend(shown.set);
            }
            messages.extend(S::footer(open, conn));
            let (last, last_reply, _) = replies.last().expect("at least one item");
            let wrote = wrote(*last);
            let affected = if wrote { S::affected(&items[*last], last_reply) } else { None };
            RunOutcome::Done(RunDone {
                affected,
                last_is_query: S::ends_with_rows(wrote, last_reply),
                sets,
                messages: infos(messages),
                ms: elapsed,
                ddl,
                server: open.server().to_string(),
                finish: Finish { limit, ..Default::default() },
            })
        }
    };
    (outcome, elapsed)
}

/// An item the engine wouldn't send (Ended::NotSent): its words as the title and the message, and what ran before it
/// (else that nothing was sent)
fn not_sent(conn: &Conn, message: String, ran: Option<String>) -> RunError {
    RunError { title: message.clone(), message, hint: Some(ran.unwrap_or_else(|| format!("Nothing was sent to {}.", conn.name))), ..Default::default() }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_hint_counts_what_ran_before() {
        assert_eq!(ran_before(0, "request"), None);
        assert_eq!(ran_before(1, "command").as_deref(), Some("The command before it ran."));
        assert_eq!(ran_before(3, "request").as_deref(), Some("The 3 requests before it ran."));
    }

    #[test]
    fn history_counts_changes_then_documents() {
        let set = |rows: usize, docs: Option<usize>| ResultSet {
            rows: vec![vec![]; rows],
            docs: docs.map(|n| vec![serde_json::Value::Null; n]),
            ..Default::default()
        };
        assert_eq!(doc_rows(&[set(2, None)], &Some(5)), Some(5));
        assert_eq!(doc_rows(&[set(2, Some(7))], &None), Some(7));
        assert_eq!(doc_rows(&[set(2, None)], &None), Some(2));
        assert_eq!(doc_rows(&[], &None), None);
    }
}

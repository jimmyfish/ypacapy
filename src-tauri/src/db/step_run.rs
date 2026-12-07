//! The console's run on the engines whose guard reads kinds and that send a list, one item after another: Redis's
//! commands, and the requests of Elasticsearch, OpenSearch and Qdrant. Parse, the write guard, each item in order on
//! the engine's connection under Cancel and the timeout, the outcome and its history row. The engine says only what
//! is its own, through Steps.
//!
//! MongoDB's run is one statement, not a list: it shares the start, the guard and the history row (Begun).

use std::future::Future;

use super::*;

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

    /// The write guard on the run's ops (kind, what asks), in the engine's Vocab: Some(the ask) when it wants an
    /// approval first. The run's approval is spent here.
    pub async fn ask(&mut self, ops: Ops, unknown: bool) -> Result<Option<RunOutcome>, String> {
        let ask = guard::check_ops(ops, unknown, self.conn, self.req.approval.take(), self.cx.guard).await?;
        Ok(ask.map(RunOutcome::Ask))
    }

    /// The run's row in History, when the run and the connection keep one
    pub async fn remember(&self, database: String, started_at: i64, ms: u64, outcome: &RunOutcome) {
        if self.req.history && self.conn.keeps_history(self.cx.settings) {
            remember(self.cx.store, self.conn, database, self.req.sql.clone(), started_at, ms, outcome, doc_rows).await;
        }
    }
}

/// The guard's ops: (kind, what asks)
pub(in crate::db) type Ops = Vec<(&'static str, String)>;

/// The document and key engines' count for History: what the run changed, else the last set's documents (its rows
/// when it has none)
pub(in crate::db) fn doc_rows(sets: &[ResultSet], affected: &Option<u64>) -> Option<i64> {
    affected.map(|a| a as i64).or(sets.last().map(|s| s.docs.as_ref().map_or(s.rows.len(), Vec::len) as i64))
}

/// The text, read: its items, and what the guard asks about
pub(in crate::db) struct Parsed<I> {
    pub items: Vec<I>,
    pub ops: Ops,
    /// an item the guard can't read (asked about as unreadable)
    pub unknown: bool,
}

/// Why an item didn't come back fine
pub(in crate::db) enum Fault<R> {
    /// the connection is gone: the transport's words
    Lost(String),
    /// no answer, and the connection isn't gone (HTTP: the request couldn't be sent)
    NoAnswer(String),
    /// the server answered with a refusal, which the engine words
    Refused(R),
}

/// What one reply shows: its set, its lines in Messages, and whether it changed the tree (a create, a drop)
pub(in crate::db) struct Shown {
    pub set: ResultSet,
    pub messages: Vec<String>,
    pub ddl: bool,
}

/// What an engine brings to the shared run
pub(in crate::db) trait Steps {
    /// the connection's open client, kept for the session
    type Open: Send + Sync;
    /// what one run sends on: Redis's console connection; nothing for HTTP
    type Session: Send;
    /// one request or command, as parsed
    type Item: Send + Sync;
    type Reply: Send + Sync;
    /// a refusal, as the server sent it
    type Refusal: Send;
    /// "request", "command": what the hint names
    const NOUN: &'static str;

    /// The text into items and the guard's ops; or the error box that says why not (nothing was sent). The run sets
    /// its ms.
    fn parse(sql: &str, conn: &Conn) -> Result<Parsed<Self::Item>, Box<RunError>>;
    /// the connection's client, opened once the guard let the run through
    fn open(state: &DbState, conn: &Conn) -> impl Future<Output = Result<Arc<Self::Open>, String>> + Send;
    fn session(open: &Self::Open) -> impl Future<Output = Result<Self::Session, Fault<Self::Refusal>>> + Send;
    /// sends one item, recorded in the console history as it replies
    fn send(open: &Self::Open, session: &mut Self::Session, item: &Self::Item) -> impl Future<Output = Result<Self::Reply, Fault<Self::Refusal>>> + Send;
    /// the item is a write: the last one's reply says what it changed
    fn wrote(item: &Self::Item) -> bool;
    /// Cancel, the timeout or a lost connection gave up on the run: Redis drops the console's connection, which may
    /// still have the command running
    fn given_up(_open: &Self::Open) -> impl Future<Output = ()> + Send {
        async {}
    }
    /// The server's refusal of `item` as an error box; `ran` says what ran before it. The run sets its ms.
    fn refused(open: &Self::Open, sql: &str, item: &Self::Item, refusal: Self::Refusal, ran: Option<String>) -> impl Future<Output = RunError> + Send;
    fn shown(open: &Self::Open, conn: &Conn, item: &Self::Item, reply: &Self::Reply, ms: u64) -> Shown;
    /// a last line for Messages, after every reply's
    fn footer(_open: &Self::Open, _conn: &Conn) -> Option<String> {
        None
    }
    /// how many the last item changed, when it wrote and the server says
    fn affected(item: &Self::Item, reply: &Self::Reply) -> Option<u64>;
    fn server(open: &Self::Open) -> String;
    /// what the history row names as the database
    fn history_db(open: &Self::Open) -> String;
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
    let Parsed { items, ops, unknown } = match S::parse(&begun.req.sql, conn) {
        Ok(p) => p,
        Err(e) => return Ok(RunOutcome::Error(RunError { ms: begun.ms(), ..*e })),
    };
    if let Some(ask) = begun.ask(ops, unknown).await? {
        return Ok(ask);
    }
    let (token, running) = cx.db.track(&begun.req.run_id);
    let started_at = conns::now_ms();
    let open = match S::open(cx.db, conn).await {
        Ok(o) => o,
        Err(e) => return Ok(RunOutcome::Error(RunError::no_connect(conn, e, begun.ms()))),
    };
    // console history: one entry per item, as each replies; the one in flight when Cancel or the timeout drops the
    // work is told by race. Step holds each reply by its item's index.
    let work = async {
        let mut session = match S::session(&open).await {
            Ok(s) => s,
            Err(f) => return Step::Failed(vec![], 0, f),
        };
        let mut done = vec![];
        for (i, item) in items.iter().enumerate() {
            let t1 = Instant::now();
            match S::send(&open, &mut session, item).await {
                Ok(r) => done.push((i, r, t1.elapsed().as_millis() as u64)),
                Err(f) => return Step::Failed(done, i, f),
            }
        }
        Step::Done(done)
    };
    let step = race(work, &token, begun.timeout_s()).await.unwrap_or_else(Step::Cancelled);
    drop(running);
    let elapsed = begun.ms();
    let outcome = match step {
        Step::Cancelled(timeout) => {
            S::given_up(&open).await;
            RunOutcome::Cancelled { ms: elapsed, timeout }
        }
        Step::Failed(before, i, fault) => {
            let ran = ran_before(before.len(), S::NOUN);
            let e = match fault {
                Fault::Lost(message) => {
                    S::given_up(&open).await;
                    cx.db.lose(conn).await;
                    RunError::connection_lost(conn, message, ran.unwrap_or_else(|| RESEND.into()), elapsed)
                }
                Fault::NoAnswer(message) => RunError { title: format!("The {} didn't get an answer", S::NOUN), message, hint: ran, ..Default::default() },
                Fault::Refused(r) => S::refused(&open, &begun.req.sql, &items[i], r, ran).await,
            };
            RunOutcome::Error(RunError { ms: elapsed, ..e })
        }
        Step::Done(replies) => {
            let mut messages = vec![];
            let mut sets = vec![];
            let mut ddl = false;
            for (i, r, t1) in &replies {
                let shown = S::shown(&open, conn, &items[*i], r, *t1);
                messages.extend(shown.messages);
                ddl |= shown.ddl;
                sets.push(shown.set);
            }
            messages.extend(S::footer(&open, conn));
            let (last, last_reply, _) = replies.last().expect("at least one item");
            let wrote = S::wrote(&items[*last]);
            let affected = if wrote { S::affected(&items[*last], last_reply) } else { None };
            RunOutcome::Done(RunDone { affected, last_is_query: !wrote, sets, messages: infos(messages), ms: elapsed, limit: None, ddl, server: S::server(&open), ..Default::default() })
        }
    };
    begun.remember(S::history_db(&open), started_at, elapsed, &outcome).await;
    Ok(outcome)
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
        let set = |rows: usize, docs: Option<usize>| ResultSet { rows: vec![vec![]; rows], docs: docs.map(|n| vec![serde_json::Value::Null; n]), ..Default::default() };
        assert_eq!(doc_rows(&[set(2, None)], &Some(5)), Some(5));
        assert_eq!(doc_rows(&[set(2, Some(7))], &None), Some(7));
        assert_eq!(doc_rows(&[set(2, None)], &None), Some(2));
        assert_eq!(doc_rows(&[], &None), None);
    }
}

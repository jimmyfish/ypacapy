//! What a SQL console run does the same way on each engine (the sqlx pools, SQL Server, ClickHouse, Cassandra,
//! DuckDB): the statement kinds, the row limit and timeout it goes by, the guard, a run id Cancel can find, what
//! it gathered, a failed connect, the console history, the outcome and History. The engine brings how it splits the
//! text, adds the row limit, sends the statements and words its errors.

use std::future::Future;

use super::*;
use crate::guard::{Ask, Classified};

/// How a run's statements ended: Ok(None) all ran; Ok(Some(stop)) Cancel or the timeout stopped them; Err the
/// engine's error
pub(in crate::db) type Ran<E> = Result<Option<Stop>, E>;

/// Why a run failed: it couldn't open the connection, or the engine's error once it was open
pub(in crate::db) enum Failed<E> {
    /// the words; `lost`: nothing answered (the outcome offers Reconnect)
    Connect(OpenErr),
    Run(E),
}

/// The engine's error, as `?` hands it on inside a run
impl<E> From<E> for Failed<E> {
    fn from(e: E) -> Self {
        Failed::Run(e)
    }
}

/// What went wrong on an engine whose errors come in three kinds (ClickHouse's, Cassandra's): the server's own
/// (`S`), a connection that's gone, or anything else on the way
#[derive(Debug)]
pub(in crate::db) enum EngineErr<S> {
    Server(S),
    /// the request didn't get an answer: the server is gone
    Lost(String),
    Other(String),
}

/// Where an engine's error came from, as a run's outcome words it
pub(in crate::db) enum Fault {
    /// the connection went: its words
    Lost(String),
    /// something on the way, not the server: its words
    Other(String),
    /// the server's error: the engine words it
    Server,
}

/// An engine's error, as a run's outcome reads it
pub(in crate::db) trait RunErr {
    /// the error in a line, for the console history
    fn text(&self) -> String;
    fn fault(&self) -> Fault;
    /// the hint under "Lost the connection to …"
    fn lost_hint(conn: &Conn) -> String;
    /// the title of an error on the way: what didn't run
    const DID_NOT_RUN: &'static str = "The query did not run";
    /// the server's error as Messages lines, after the ones the run gave before it
    fn said(&self) -> Vec<String>;
}

impl<S: RunErr> RunErr for EngineErr<S> {
    fn text(&self) -> String {
        match self {
            EngineErr::Server(s) => s.text(),
            EngineErr::Lost(t) | EngineErr::Other(t) => t.clone(),
        }
    }
    fn fault(&self) -> Fault {
        match self {
            EngineErr::Server(_) => Fault::Server,
            EngineErr::Lost(t) => Fault::Lost(t.clone()),
            EngineErr::Other(t) => Fault::Other(t.clone()),
        }
    }
    fn lost_hint(conn: &Conn) -> String {
        S::lost_hint(conn)
    }
    const DID_NOT_RUN: &'static str = S::DID_NOT_RUN;
    fn said(&self) -> Vec<String> {
        match self {
            EngineErr::Server(s) => s.said(),
            EngineErr::Lost(_) | EngineErr::Other(_) => vec![],
        }
    }
}

/// A run's error: a lost connection and an error on the way in the shared words, the server's in the engine's
/// (`word`). Messages: the lines the run gave before it, then the server's error.
pub(in crate::db) fn error_of<E: RunErr>(e: &E, conn: &Conn, ms: u64, before: &[Note], word: impl FnOnce(&E) -> RunError) -> RunError {
    let (mut out, said) = match e.fault() {
        Fault::Lost(message) => (RunError::connection_lost(conn, message, E::lost_hint(conn), ms), vec![]),
        Fault::Other(message) => (RunError { title: E::DID_NOT_RUN.into(), message, ms, ..Default::default() }, vec![]),
        Fault::Server => (RunError { ms, ..word(e) }, e.said()),
    };
    out.messages = before.iter().cloned().chain(said.into_iter().map(|l| Note::new(NoteKind::Err, l))).collect();
    out
}

/// What an open connection says it is, for the outcome: "PostgreSQL 16.4"
pub(in crate::db) trait Served {
    fn server(&self) -> &str;
}

/// What a run gathered, kept outside its future so a stopped or failed run still has it: the result sets, ypacapy's
/// notes and the server's lines for Messages in order, and the engine's own `X` (SQL Server's batch, ClickHouse's
/// read stats)
pub(in crate::db) struct Gathered<X = ()> {
    pub col: Collected,
    pub notes: Vec<Note>,
    pub own: X,
}

impl<X: Default> Gathered<X> {
    pub fn new(notes: Vec<Note>) -> Self {
        Gathered { col: Collected::new(), notes, own: X::default() }
    }
}

/// A run that finished, beside what it gathered: what the engine adds to the outcome
#[derive(Default)]
pub(in crate::db) struct Finish {
    /// the row limit added, if it was
    pub limit: Option<usize>,
    pub no_paging: Option<String>,
    /// whether a page follows, when the engine knows
    pub more: Option<bool>,
    pub read: Option<ReadStats>,
    /// where it ran, beside the server: "service ERPPDB1, schema FINANCE"
    pub at: Option<String>,
    /// how the row limit added reads, when it isn't "limit n": "fetch first 20", "offset 20"
    pub limit_says: Option<String>,
    /// whether the last statement is a query; None: the guard reads it as one, or it gave a result set
    pub last_is_query: Option<bool>,
}

/// Whether ypacapy writes its row limit into the run: a console or page run (`adds`) of one query it can limit
pub(in crate::db) fn adds_limit(adds: bool, c: &Classified, row_limit: usize) -> bool {
    adds && c.limitable && row_limit > 0
}

/// The text with ypacapy's row limit written in, after the statement's own end (its trailing semicolon and comments
/// cut): "… \nlimit 100 offset 200". PostgreSQL's way, which MySQL, SQLite and DuckDB read too.
pub(in crate::db) fn limited(sql: &str, c: &Classified, row_limit: usize, offset: u64) -> String {
    let tail = if offset > 0 { format!(" offset {offset}") } else { String::new() };
    format!("{}\nlimit {row_limit}{tail}", &sql[..c.end])
}

/// A later page through `offset … fetch`, after the query's own order by (`body`, its end cut): SQL Server's and
/// Oracle's way. "… \noffset 200 rows fetch next 100 rows only"
pub(in crate::db) fn offset_fetch(body: &str, offset: usize, rows: usize) -> String {
    format!("{body}\noffset {offset} rows fetch next {rows} rows only")
}

/// The note for a later page: "Page 3: ypacapy ran it again with …". `how`: what it ran it with, in the engine's
/// words.
pub fn page_note(offset: usize, row_limit: usize, how: &str) -> String {
    format!("Page {}: ypacapy ran it again with {how}.", offset / row_limit + 1)
}

/// The note for a run that would take the row limit but limits itself: "It has a limit of its own, …". `word`: the
/// engine's name for it (limit, top).
pub(in crate::db) fn as_written(adds: bool, c: &Classified, word: &str) -> Option<Note> {
    (adds && c.count == 1 && c.last_is_query && !c.limits.is_empty()).then(|| Note::new(NoteKind::Note, format!("It has a {word} of its own, so ypacapy sent it as written.")))
}

/// What the row limit does to a run: whether ypacapy adds it (a console or page run, `add_limit`, of one query it can
/// limit), and its note. `first`: the first page's note in the engine's words, a later page's being "Page n: ypacapy
/// ran it again with offset …, limit …"; None: the engine words its pages itself. A query that limits itself gets
/// as_written's note, in the engine's `word` for a limit.
pub(in crate::db) fn plan_limit(c: &Classified, add_limit: bool, offset: u64, row_limit: usize, word: &str, first: Option<String>) -> (bool, Vec<Note>) {
    if !adds_limit(add_limit, c, row_limit) {
        return (false, as_written(add_limit, c, word).into_iter().collect());
    }
    let note = first.map(|first| match offset {
        0 => first,
        _ => page_note(offset as usize, row_limit, &format!("offset {offset}, limit {row_limit}")),
    });
    (true, note.map(|n| Note::new(NoteKind::Note, n)).into_iter().collect())
}

/// A later page asked of a query without an order by: offset … fetch needs one. The text is the engine's why, as
/// Next's tooltip gives it (Finish.no_paging).
#[derive(Debug)]
pub(in crate::db) struct NoNextPage(pub &'static str);

impl From<NoNextPage> for RunOutcome {
    fn from(NoNextPage(why): NoNextPage) -> Self {
        RunOutcome::Error(RunError { title: "No next page without an order by".into(), message: format!("{why}."), hint: Some("Add an order by to page past the first rows.".into()), ms: 0, ..Default::default() })
    }
}

/// What the row limit does to a run, on an engine that writes it in itself (SQL Server, Oracle)
#[derive(Debug, Default)]
pub(in crate::db) struct Page {
    /// the row limit applies: the guard reads it as the run's limit
    pub adds: bool,
    /// the limit ypacapy wrote into the text, if it did
    pub limit: Option<usize>,
    /// why Next has no page after this one
    pub no_paging: Option<String>,
    /// ypacapy's notes on it, for Messages
    pub notes: Vec<Note>,
}

pub(in crate::db) struct SqlRun<'a> {
    pub engine: Engine,
    pub conn: &'a Conn,
    /// what the text holds, as the guard reads it
    pub c: Classified,
    pub text: String,
    /// how it reads rows
    pub rows: Rows,
    /// the database picked in the query line; empty: the connection's own
    pub database: String,
    /// rows per page, where ypacapy adds the limit
    pub row_limit: usize,
    pub timeout_s: u64,
    pub run_id: String,
    approval: Option<Approval>,
    history: bool,
    cx: Ctx<'a>,
    /// set by `start`: wall clock for History, monotonic for the run's ms
    started_at: i64,
    t: Instant,
}

impl<'a> SqlRun<'a> {
    pub fn new(req: RunRequest, engine: Engine, conn: &'a Conn, cx: Ctx<'a>) -> Self {
        let c = guard::classify(&req.sql, engine);
        Self::classified(req, engine, conn, cx, c)
    }

    /// The same, with the guard's reading already made (Oracle cuts its script once and folds the pieces itself)
    pub fn classified(req: RunRequest, engine: Engine, conn: &'a Conn, cx: Ctx<'a>, c: Classified) -> Self {
        let RunRequest { run_id, sql: text, rows, approval, history, database, .. } = req;
        SqlRun {
            engine,
            conn,
            c,
            text,
            rows,
            database: database.unwrap_or_default(),
            row_limit: rows.limit(conn, cx.settings),
            timeout_s: conn.timeout_s(cx.settings),
            run_id,
            approval,
            history,
            cx,
            started_at: 0,
            t: Instant::now(),
        }
    }

    /// The guard's question, if it has one. `adds`: this run adds the row limit. The console's first page warns
    /// about size; table tabs and the console's later pages read a page at a time. Text with nothing but whitespace
    /// in it is no run: every engine's split gives it no statement, so it ends here, before the guard reads it.
    pub async fn ask(&mut self, adds: bool) -> Result<Option<Ask>, String> {
        if self.text.trim().is_empty() {
            return Err("Nothing to run.".into());
        }
        let added = adds.then_some(self.row_limit as u64);
        guard::check_sql(&self.c, self.conn, self.cx.settings, self.rows.warns(), added, self.approval.take(), self.cx.guard).await
    }

    /// The run starts: its cancel token, kept where Cancel finds it until the guard drops, and its clock
    pub fn start(&mut self) -> (CancellationToken, Running<'a>) {
        self.started_at = conns::now_ms();
        self.t = Instant::now();
        self.cx.db.track(&self.run_id)
    }

    /// The run once the guard let it through: its cancel token and clock, the connection (`open`; one that doesn't
    /// open is Failed::Connect), the statements on it (`run_on`, under the token), then `finish`. `then` reads what
    /// the engine adds to the outcome off the run; the server's version is always the open connection's (the
    /// engine's name when it never opened). `word` words the server's errors, given the engine's own part of what
    /// the run gathered.
    #[allow(clippy::too_many_arguments)]
    pub async fn execute<O: Served, E: RunErr, X>(
        mut self,
        sent: Option<&str>,
        mut g: Gathered<X>,
        open: impl Future<Output = Result<Arc<O>, OpenErr>>,
        run_on: impl AsyncFnOnce(&O, &SqlRun<'a>, CancellationToken, &mut Gathered<X>) -> Ran<Failed<E>>,
        then: impl FnOnce(&Ran<Failed<E>>, &mut Gathered<X>) -> Finish,
        word: impl FnOnce(&E, &X) -> RunError,
    ) -> RunOutcome {
        let (token, running) = self.start();
        let open = open.await;
        let ran = match &open {
            Ok(o) => run_on(o, &self, token, &mut g).await,
            Err(e) => Err(Failed::Connect(e.clone())),
        };
        drop(running);
        let f = then(&ran, &mut g);
        let server = open.ok().map(|o| o.server().to_string());
        self.finish(sent, ran, g, f, server, word).await
    }

    /// After the statements (the guard from `start` dropped): the console history of what was `sent` (None: the
    /// text as written), the outcome and History. `server`: what the open connection says it is (None: it never
    /// opened, the engine's name). A failed connect and a lost connection are worded here, and Messages gets the
    /// lines the run gave before an error; `word` words the server's errors.
    #[allow(clippy::too_many_arguments)]
    pub async fn finish<E: RunErr, X>(self, sent: Option<&str>, ran: Ran<Failed<E>>, g: Gathered<X>, f: Finish, server: Option<String>, word: impl FnOnce(&E, &X) -> RunError) -> RunOutcome {
        let ms = self.t.elapsed().as_millis() as u64;
        let Gathered { col, notes, own } = g;
        if console::on() {
            let end = match &ran {
                Ok(None) => End::Done,
                Ok(Some(stop)) => End::Cancelled { timeout: stop.timed_out() },
                Err(Failed::Connect(e)) => End::Failed(e.message.clone()),
                Err(Failed::Run(e)) => End::Failed(e.text()),
            };
            for l in run_log::entries(self.engine, sent.unwrap_or(&self.text), &col, end) {
                l.send();
            }
        }
        let outcome = match ran {
            Ok(None) => RunOutcome::Done(RunDone {
                messages: notes,
                affected: col.affected(),
                last_is_query: f.last_is_query.unwrap_or(self.c.last_is_query || !col.sets.is_empty()),
                sets: col.sets,
                ms,
                limit: f.limit,
                ddl: self.c.ddl(),
                server: server.unwrap_or_else(|| self.engine.label().into()),
                no_paging: f.no_paging,
                more: f.more,
                read: f.read,
                at: f.at,
                limit_says: f.limit_says,
                ..Default::default()
            }),
            Ok(Some(stop)) => RunOutcome::cancelled(ms, stop),
            Err(e) => {
                let out = match e {
                    Failed::Connect(e) => RunError::couldnt_connect(self.conn, e.message, ms, e.lost),
                    Failed::Run(e) => error_of(&e, self.conn, ms, &notes, |e| word(e, &own)),
                };
                if out.lost() {
                    self.cx.db.lose(self.conn).await;
                }
                RunOutcome::Error(out)
            }
        };
        if self.history && self.conn.keeps_history(self.cx.settings) {
            remember(self.cx.store, self.conn, self.database, self.text, self.started_at, ms, &outcome, sql_rows).await;
        }
        outcome
    }
}

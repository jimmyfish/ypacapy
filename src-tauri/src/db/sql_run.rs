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

/// Where a run's or a request's error came from, as the outcome words it: the connection went, something on the way
/// that isn't the server (HTTP: the request couldn't be sent), or the server's own error `S`, which the engine words.
/// An engine whose errors come in these three kinds (ClickHouse's, Cassandra's, DynamoDB's) uses it as its error type;
/// the console runs (step_run) hand each item's failure back in it.
#[derive(Debug)]
pub(in crate::db) enum Fault<S> {
    /// the connection is gone: the transport's words
    Lost(String),
    /// something on the way, not the server, and the connection isn't gone: its words
    Other(String),
    /// the server's own error
    Server(S),
}

/// An engine's error, as a run's outcome reads it
pub(in crate::db) trait RunErr {
    /// the server's own error, which the engine words (`error_of`'s `word`): the error itself when it's only ever
    /// the server's, else the part of it that is (unsized allowed: `dyn DatabaseError`)
    type Server: ?Sized;
    /// the error in a line, for the console history
    fn text(&self) -> String;
    /// where it came from, the server's error borrowed
    fn fault(&self) -> Fault<&Self::Server>;
    /// the hint under "Lost the connection to …"
    fn lost_hint(conn: &Conn) -> String;
    /// the title of an error on the way: what didn't run
    const DID_NOT_RUN: &'static str = "The query did not run";
    /// the server's error as Messages lines, after the ones the run gave before it
    fn said(&self) -> Vec<String>;
}

/// An engine error of the three kinds, its server part `S` being an error that is only ever the server's
impl<S: RunErr<Server = S>> RunErr for Fault<S> {
    type Server = S;
    fn text(&self) -> String {
        match self {
            Fault::Server(s) => s.text(),
            Fault::Lost(t) | Fault::Other(t) => t.clone(),
        }
    }
    fn fault(&self) -> Fault<&S> {
        match self {
            Fault::Server(s) => Fault::Server(s),
            Fault::Lost(t) => Fault::Lost(t.clone()),
            Fault::Other(t) => Fault::Other(t.clone()),
        }
    }
    fn lost_hint(conn: &Conn) -> String {
        S::lost_hint(conn)
    }
    const DID_NOT_RUN: &'static str = S::DID_NOT_RUN;
    fn said(&self) -> Vec<String> {
        match self {
            Fault::Server(s) => s.said(),
            Fault::Lost(_) | Fault::Other(_) => vec![],
        }
    }
}

/// A run's error: a lost connection and an error on the way in the shared words, the server's in the engine's
/// (`word`). Messages: the lines the run gave before it, then the server's error.
pub(in crate::db) fn error_of<E: RunErr>(e: &E, conn: &Conn, ms: u64, before: &[Note], word: impl FnOnce(&E::Server) -> RunError) -> RunError {
    let (mut out, said) = match e.fault() {
        Fault::Lost(message) => (RunError::connection_lost(conn, message, E::lost_hint(conn), ms), vec![]),
        Fault::Other(message) => (RunError { title: E::DID_NOT_RUN.into(), message, ms, ..Default::default() }, vec![]),
        Fault::Server(s) => (RunError { ms, ..word(s) }, e.said()),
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

/// One statement's answer, on an engine that sends a script's statements one by one itself (Oracle, DuckDB)
pub(in crate::db) enum Answer {
    /// its result set
    Rows(ResultSet),
    /// rows a write changed
    Count(u64),
    /// it ran, with nothing to count (DDL, SET …): its line in Messages, "Done" when None
    Done(Option<String>),
}

impl<X> Gathered<X> {
    /// A statement's answer: its result set kept, or its line in Messages and what it did
    pub fn answer(&mut self, a: Answer) {
        let (what, line) = match a {
            Answer::Rows(set) => {
                self.col.finish_set(set);
                return;
            }
            Answer::Count(n) => (run_log::Outcome::Affected(n), None),
            Answer::Done(line) => (run_log::Outcome::Done, line),
        };
        self.notes.push(Note::new(NoteKind::Info, line.unwrap_or_else(|| what.message())));
        self.col.finish(what);
    }
}

impl<X: Default + Send + 'static> Gathered<X> {
    /// `work` on a blocking thread with what the run gathered moved there, put back when it's done (Oracle's and
    /// DuckDB's statements). Dropped before it's back (a stop that didn't wait for it), the run keeps an empty one.
    pub async fn off_thread<R: Send + 'static>(&mut self, work: impl FnOnce(&mut Self) -> R + Send + 'static) -> Result<R, tokio::task::JoinError> {
        let mut taken = std::mem::replace(self, Gathered::new(vec![]));
        let (back, r) = tokio::task::spawn_blocking(move || {
            let r = work(&mut taken);
            (taken, r)
        })
        .await?;
        *self = back;
        Ok(r)
    }
}

/// Blocking work (`job`: statements on a blocking thread, a save's calls) against Cancel and the statement timeout
/// (`race`), on the engines whose driver blocks (Oracle, DuckDB). Ok: it came back first. Err: the stop came first;
/// `stop` is set (no statement starts after it), `interrupt` stops the one running and says how long the job gets to
/// come back (None: only a job that's back already counts), and Err holds the stop, what `interrupt` said, and what the
/// job gave if it came back in time (one that came back Ok ran to its end: a normal finish).
pub(in crate::db) async fn stop_blocking<T, H>(
    job: impl Future<Output = T>,
    stop: &std::sync::atomic::AtomicBool,
    token: &CancellationToken,
    timeout_s: u64,
    interrupt: impl AsyncFnOnce() -> (H, Option<Duration>),
) -> Result<T, (Stop, H, Option<T>)> {
    tokio::pin!(job);
    let stopped = match race(&mut job, token, timeout_s).await {
        Ok(t) => return Ok(t),
        Err(st) => st,
    };
    stop.store(true, std::sync::atomic::Ordering::SeqCst);
    let (how, wait) = interrupt().await;
    let out = match wait {
        Some(wait) => tokio::time::timeout(wait, &mut job).await.ok(),
        None => futures_util::FutureExt::now_or_never(&mut job),
    };
    Err((stopped, how, out))
}

/// A run that finished, beside what it gathered: what the engine adds to the outcome (RunDone's own part)
pub(in crate::db) use super::outcome::Finish;

/// A run's row in History: what ran, where and when. The rows it shows come from `rows` (SQL: the last set's rows
/// first; the document and key engines: what they changed first).
pub(in crate::db) struct Entry {
    /// the database picked; empty: the connection's own
    pub database: String,
    pub text: String,
    pub started_at: i64,
    pub rows: fn(&[ResultSet], &Option<u64>) -> Option<i64>,
}

/// How a run, a console run or a save ends, the same way on every engine: a connect that failed (`Err`) worded as
/// "Couldn't connect to …"; a connection the outcome says is gone dropped (the heartbeat opens it again); the
/// History row (`entry`; None: the run keeps none), when the connection keeps one. `ms`: how long it took.
pub(in crate::db) async fn conclude(cx: Ctx<'_>, conn: &Conn, ms: u64, ended: Result<RunOutcome, OpenErr>, entry: Option<Entry>) -> RunOutcome {
    let outcome = ended.unwrap_or_else(|e| RunOutcome::Error(RunError::couldnt_connect(conn, e.message, ms, e.lost)));
    if outcome.lost() {
        cx.db.lose(conn).await;
    }
    if let Some(Entry { database, text, started_at, rows }) = entry.filter(|_| conn.keeps_history(cx.settings)) {
        remember(cx.store, conn, database, text, started_at, ms, &outcome, rows).await;
    }
    outcome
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
    /// how the limit it wrote reads, when it did: "top 20", "fetch first 20", "offset 40" (Finish.limit_says)
    pub limit_says: Option<String>,
}

/// How an engine that writes the row limit into a query itself (SQL Server, Oracle) limits its first page; a later page
/// is `offset … fetch next …` on both (`plan_offset_page`). Each engine's own is an associated const where it runs:
/// `OffsetLimit::TOP` (mssql/run.rs), `OffsetLimit::FETCH_FIRST` (oracle/run.rs).
pub(in crate::db) struct OffsetLimit {
    /// its word for a limit, as the notes say it: "top", "fetch first"
    pub word: &'static str,
    /// the first page's limit as written, for that many rows: "top (20)", "fetch first 20 rows only"
    pub added: fn(usize) -> String,
    /// writes it into the query (its text, where the query ends in it, the rows); false when there's nowhere to write it
    pub write: fn(&mut String, usize, usize) -> bool,
    /// what the first page's note adds when the query has no order by ("" for nothing)
    pub unordered: &'static str,
    /// why Next has no page after this one without an order by (NoNextPage's, Finish.no_paging's)
    pub no_order: &'static str,
}

/// The row limit on a query `text` (`end`: where the query ends in it, before a trailing semicolon and comments) for
/// an engine that writes it in itself (`how`): whether it applies and as_written's note (plan_limit, in `how.word`);
/// the first page writes the engine's limit, with no next page without an order by; a later page runs it again with
/// offset … fetch next after the query's own order by (without one: Err, there's no next page).
pub(in crate::db) fn plan_offset_page(c: &Classified, text: &mut String, end: usize, add_limit: bool, offset: u64, row_limit: usize, how: &OffsetLimit) -> Result<Page, NoNextPage> {
    let (adds, mut notes) = plan_limit(c, add_limit, offset, row_limit, how.word, None);
    if !adds {
        return Ok(Page { notes, ..Default::default() });
    }
    let note = |text: String| Note::new(NoteKind::Note, text);
    let mut p = Page { adds: true, ..Default::default() };
    if offset == 0 {
        if (how.write)(text, end, row_limit) {
            p.limit = Some(row_limit);
            p.limit_says = Some(format!("{} {row_limit}", how.word));
            let more = if c.ordered { "" } else { how.unordered };
            notes.push(note(format!("No {} or offset of its own, so ypacapy added {}.{more}", how.word, (how.added)(row_limit))));
        }
        if !c.ordered {
            p.no_paging = Some(how.no_order.to_string());
        }
    } else if c.ordered {
        *text = offset_fetch(&text[..end.min(text.len())], offset as usize, row_limit);
        p.limit = Some(row_limit);
        p.limit_says = Some(format!("offset {offset}"));
        notes.push(note(page_note(offset as usize, row_limit, &format!("offset {offset} rows fetch next {row_limit} rows only, after your order by"))));
    } else {
        return Err(NoNextPage(how.no_order));
    }
    p.notes = notes;
    Ok(p)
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
    /// whether the last statement is a query; None: the guard reads it as one, or it gave a result set
    pub last_is_query: Option<bool>,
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
            last_is_query: None,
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
        word: impl FnOnce(&E::Server, &X) -> RunError,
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
    pub async fn finish<E: RunErr, X>(self, sent: Option<&str>, ran: Ran<Failed<E>>, g: Gathered<X>, f: Finish, server: Option<String>, word: impl FnOnce(&E::Server, &X) -> RunError) -> RunOutcome {
        let ms = self.t.elapsed().as_millis() as u64;
        let Gathered { col, notes, own } = g;
        if console::on() {
            let end = match &ran {
                Ok(None) => End::Done,
                Ok(Some(stop)) => End::Cancelled { timeout: stop.timed_out() },
                Err(Failed::Connect(e)) => End::Failed(e.message.clone()),
                Err(Failed::Run(e)) => End::Failed(e.text()),
            };
            for l in run_log::entries(self.engine, &self.text, &self.c, sent, &col, end) {
                l.send();
            }
        }
        let ended = match ran {
            Ok(None) => Ok(RunOutcome::Done(RunDone {
                messages: notes,
                affected: col.affected(),
                last_is_query: self.last_is_query.unwrap_or(self.c.last_is_query || !col.sets.is_empty()),
                sets: with_statements(col.sets, self.c.row_texts(&self.text)),
                ms,
                ddl: self.c.ddl(),
                server: server.unwrap_or_else(|| self.engine.label().into()),
                finish: f,
            })),
            Ok(Some(stop)) => Ok(RunOutcome::cancelled(ms, stop)),
            Err(Failed::Connect(e)) => Err(e),
            Err(Failed::Run(e)) => Ok(RunOutcome::Error(error_of(&e, self.conn, ms, &notes, |s| word(s, &own)))),
        };
        let entry = self.history.then_some(Entry { database: self.database, text: self.text, started_at: self.started_at, rows: sql_rows });
        conclude(self.cx, self.conn, ms, ended, entry).await
    }
}

/// Each result set with the statement that gave it (`texts`: the run's statements that answer with rows, in order),
/// when there's one set per statement; else none of them, rather than a guess
pub(in crate::db) fn with_statements(mut sets: Vec<ResultSet>, texts: Vec<&str>) -> Vec<ResultSet> {
    if sets.len() == texts.len() {
        for (set, text) in sets.iter_mut().zip(texts) {
            set.statement = Some(text.to_string());
        }
    }
    sets
}

impl SqlRun<'_> {
    /// "Nothing to run." when the guard's cut found no statement in the text (only comments and blanks): the engines
    /// that send statements one by one (Oracle, DuckDB) send nothing then
    pub fn nothing_to_run(&self) -> Result<(), String> {
        if self.c.cuts.iter().all(|c| c.text.is_empty()) {
            return Err("Nothing to run.".into());
        }
        Ok(())
    }
}

#[cfg(test)]
#[path = "sql_run_tests.rs"]
mod sql_run_tests;

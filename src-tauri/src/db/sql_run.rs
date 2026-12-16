//! What a SQL console run does the same way on each engine (the sqlx pools, SQL Server, ClickHouse, Cassandra,
//! DuckDB): the statement kinds, the row limit and timeout it goes by, the guard, a run id Cancel can find, what
//! it gathered, a failed connect, the console history, the outcome and History. The engine brings how it splits the
//! text, adds the row limit, sends the statements and words its errors.

use std::future::Future;

use super::*;
use crate::guard::Classified;

/// How a run's statements ended: Ok(None) all ran; Ok(Some(stop)) Cancel or the timeout stopped them; Err the
/// engine's error
pub(in crate::db) type Ran<E> = Result<Option<Stop>, E>;

/// Why a run failed: it couldn't open the connection, every connection it could have stayed busy, or the engine's
/// error once it was open
pub(in crate::db) enum Failed<E> {
    /// the words; `lost`: nothing answered (the outcome offers Reconnect)
    Connect(OpenErr),
    /// every connection of an engine that leases them (Oracle's sessions, SQL Server's clients) stayed out on other
    /// runs for the whole wait (idle::Checkout): the words. The run's own error, never a failed connect: the
    /// connection and the runs on it stay.
    Busy(String),
    Run(E),
}

/// Every connection busy as a run's or a save's error: nothing ran. Messages keeps the lines the run gave before it.
pub(in crate::db) fn busy_error(words: String, ms: u64, before: &[Note]) -> RunError {
    RunError { title: "The query did not run".into(), message: words, ms, messages: before.to_vec(), ..Default::default() }
}

/// The engine's error, as `?` hands it on inside a run
impl<E> From<E> for Failed<E> {
    fn from(e: E) -> Self {
        Failed::Run(e)
    }
}

/// Where a run's or a request's error came from, as the outcome words it: the connection went, something on the way
/// that isn't the server (HTTP: the request couldn't be sent), the server's own error `S`, which the engine words, or
/// the server stopped it itself (MongoDB's maxTimeMS). An engine whose errors come in these kinds (ClickHouse's,
/// Cassandra's, DynamoDB's) uses it as its error type; the console runs (step_run) hand each item's failure back in it.
#[derive(Debug)]
pub(in crate::db) enum Fault<S> {
    /// the connection is gone: the transport's words
    Lost(String),
    /// something on the way, not the server, and the connection isn't gone: its words
    Other(String),
    /// the server's own error
    Server(S),
    /// the server stopped it, as Cancel or the statement timeout would have: a console run ends cancelled
    Stopped(Why),
}

/// How a stop reads where only words go (the console history, an error's line)
fn stopped_text(why: Why) -> String {
    match why {
        Why::Timeout => "Stopped at the statement timeout".into(),
        Why::Cancel => "Cancelled".into(),
    }
}

/// An engine's error, as a run's outcome reads it. Where the run was when the connection went, and the title of an
/// error on the way, are the engine's (Driver::lost_hint, Driver::did_not_run), not the error's.
pub(in crate::db) trait RunErr {
    /// the server's own error, which the engine words (`error_of`'s `word`): the error itself when it's only ever
    /// the server's, else the part of it that is (unsized allowed: `dyn DatabaseError`)
    type Server: ?Sized;
    /// the error in a line, for the console history
    fn text(&self) -> String;
    /// where it came from, the server's error borrowed
    fn fault(&self) -> Fault<&Self::Server>;
    /// the server's error as Messages lines, after the ones the run gave before it
    fn said(&self) -> Vec<String>;
}

/// An error that is only ever the server's (ClickHouse's, Cassandra's, DuckDB's, DynamoDB's own): its line and its
/// Messages lines. It's a RunErr whose fault is always the server's; Fault<S> adds the connection going and an error
/// on the way.
pub(in crate::db) trait ServerErr {
    /// the error in a line, for the console history
    fn text(&self) -> String;
    /// the error as Messages lines
    fn said(&self) -> Vec<String>;
}

impl<S: ServerErr> RunErr for S {
    type Server = S;
    fn text(&self) -> String {
        ServerErr::text(self)
    }
    fn fault(&self) -> Fault<&S> {
        Fault::Server(self)
    }
    fn said(&self) -> Vec<String> {
        ServerErr::said(self)
    }
}

/// An engine error of the kinds above, its server part `S` being an error that is only ever the server's
impl<S: ServerErr> RunErr for Fault<S> {
    type Server = S;
    fn text(&self) -> String {
        match self {
            Fault::Server(s) => ServerErr::text(s),
            Fault::Lost(t) | Fault::Other(t) => t.clone(),
            Fault::Stopped(why) => stopped_text(*why),
        }
    }
    fn fault(&self) -> Fault<&S> {
        match self {
            Fault::Server(s) => Fault::Server(s),
            Fault::Lost(t) => Fault::Lost(t.clone()),
            Fault::Other(t) => Fault::Other(t.clone()),
            Fault::Stopped(why) => Fault::Stopped(*why),
        }
    }
    fn said(&self) -> Vec<String> {
        match self {
            Fault::Server(s) => ServerErr::said(s),
            Fault::Lost(_) | Fault::Other(_) | Fault::Stopped(_) => vec![],
        }
    }
}

/// A run's error: a lost connection and an error on the way in the shared words (the engine's hint and title: Driver),
/// the server's in the engine's (`word`). Messages: the lines the run gave before it, then the server's error.
pub(in crate::db) fn error_of<E: RunErr>(e: &E, conn: &Conn, ms: u64, before: &[Note], word: impl FnOnce(&E::Server) -> RunError) -> RunError {
    let d = driver(conn.engine);
    let (mut out, said) = match e.fault() {
        Fault::Lost(message) => (RunError::connection_lost(conn, message, d.lost_hint(conn), ms), vec![]),
        Fault::Other(message) => (RunError { title: d.did_not_run().into(), message, ms, ..Default::default() }, vec![]),
        // a SQL run's stop comes back as Ran's Some(stop); a server's own stop that gets here is told in words
        Fault::Stopped(why) => (RunError { title: stopped_text(why), message: stopped_text(why), ms, ..Default::default() }, vec![]),
        Fault::Server(s) => (RunError { ms, ..word(s) }, e.said()),
    };
    out.messages = before.iter().cloned().chain(said.into_iter().map(|l| Note::new(NoteKind::Err, l))).collect();
    out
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

/// One statement's answer, on an engine that sends a script's statements one by one itself (Oracle, DuckDB,
/// ClickHouse, Cassandra)
pub(in crate::db) enum Answer {
    /// its result set
    Rows(ResultSet),
    /// rows a write changed
    Count(u64),
    /// rows a write changed, its line in Messages in the engine's words (ClickHouse: "3 rows written", "Ok.")
    Wrote(u64, String),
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
            Answer::Wrote(n, line) => (run_log::Outcome::Affected(n), Some(line)),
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

/// How a run, a console run, a tab's find or a save ends, the same way on every engine: a connect that failed (`Err`)
/// worded as "Couldn't connect to …"; a connection the outcome says is gone dropped (the heartbeat opens it again).
/// `ms`: how long it took. `conclude` adds the History row.
pub(in crate::db) fn settle(db: &DbState, conn: &Conn, ms: u64, ended: Result<RunOutcome, OpenErr>) -> RunOutcome {
    let outcome = ended.unwrap_or_else(|e| RunOutcome::Error(RunError::couldnt_connect(conn, e.message, ms, e.lost)));
    if outcome.lost() {
        db.lose(conn);
    }
    outcome
}

/// How a run, a console run or a save ends (`settle`), then its History row (`entry`; None: the run keeps none),
/// when the connection keeps one
pub(in crate::db) async fn conclude(cx: Ctx<'_>, conn: &Conn, ms: u64, ended: Result<RunOutcome, OpenErr>, entry: Option<Entry>) -> RunOutcome {
    let outcome = settle(cx.db, conn, ms, ended);
    if let Some(Entry { database, text, started_at, rows }) = entry.filter(|_| conn.keeps_history(cx.settings)) {
        remember(cx.store, conn, database, text, started_at, ms, &outcome, rows).await;
    }
    outcome
}

/// Whether ypacapy writes its row limit into the run: a console or page run (`adds`) of one query it can limit
fn adds_limit(adds: bool, c: &Classified, row_limit: usize) -> bool {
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
fn as_written(adds: bool, c: &Classified, word: &str) -> Option<Note> {
    (adds && c.count == 1 && c.last_is_query && !c.limits.is_empty())
        .then(|| Note::new(NoteKind::Note, format!("It has a {word} of its own, so ypacapy sent it as written.")))
}

/// What the row limit does to a run: whether ypacapy adds it (a console or page run, `add_limit`, of one query it can
/// limit; SqlRun.adds, the same rule), and its note. `first`: the first page's note in the engine's words, a later page's being "Page n: ypacapy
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
        RunOutcome::Error(RunError {
            title: "No next page without an order by".into(),
            message: format!("{why}."),
            hint: Some("Add an order by to page past the first rows.".into()),
            ms: 0,
            ..Default::default()
        })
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
pub(in crate::db) fn plan_offset_page(
    c: &Classified,
    text: &mut String,
    end: usize,
    add_limit: bool,
    offset: u64,
    row_limit: usize,
    how: &OffsetLimit,
) -> Result<Page, NoNextPage> {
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
    /// the row limit applies: a console or page run of one query it can limit (plan_limit's rule). The guard reads it
    /// as the run's limit; the engine writes the limit in, or pages, by it.
    pub adds: bool,
    pub timeout_s: u64,
    pub run_id: String,
    /// whether the last statement is a query; None: the guard reads it as one, or it gave a result set
    pub last_is_query: Option<bool>,
    /// the schema picked in the query line, trimmed; None: none picked
    pub schema: Option<String>,
    approval: Option<Approval>,
    history: bool,
    cx: Ctx<'a>,
    /// set by `start`: wall clock for History, monotonic for the run's ms
    started_at: i64,
    t: Instant,
}

impl<'a> SqlRun<'a> {
    /// The run, its text read by the guard. Err "Nothing to run." when the engine's cut finds no statement in it (only
    /// whitespace and comments, `go` lines alone): every engine ends it here, before the guard reads it.
    pub fn new(req: RunRequest, engine: Engine, conn: &'a Conn, cx: Ctx<'a>) -> Result<Self, String> {
        let c = guard::classify(&req.sql, engine);
        Self::classified(req, engine, conn, cx, c)
    }

    /// The same, with the guard's reading already made (SQL Server and Oracle cut their script once and send the
    /// pieces themselves)
    pub fn classified(req: RunRequest, engine: Engine, conn: &'a Conn, cx: Ctx<'a>, c: Classified) -> Result<Self, String> {
        if c.cuts.iter().all(|c| c.text.is_empty()) {
            return Err("Nothing to run.".into());
        }
        let RunRequest { run_id, sql: text, rows, approval, history, database, schema, .. } = req;
        let row_limit = rows.limit(conn, cx.settings);
        Ok(SqlRun {
            engine,
            conn,
            adds: adds_limit(rows.adds(), &c, row_limit),
            c,
            text,
            rows,
            database: database.unwrap_or_default(),
            row_limit,
            timeout_s: conn.timeout_s(cx.settings),
            run_id,
            last_is_query: None,
            schema: trimmed(&schema),
            approval,
            history,
            cx,
            started_at: 0,
            t: Instant::now(),
        })
    }

    /// What the row limit does to this run, in the engine's `word` for a limit (plan_limit): its notes, `first` the
    /// first page's when it adds the limit (None: the engine words its pages itself). Whether it adds it is `adds`.
    pub fn limit_notes(&self, word: &str, first: Option<String>) -> Vec<Note> {
        plan_limit(&self.c, self.rows.adds(), self.rows.offset(), self.row_limit, word, first).1
    }

    /// The row limit ypacapy adds to this run, when it `adds` it (Finish.limit on the engines that add it as it is)
    pub fn limit(&self) -> Option<usize> {
        self.adds.then_some(self.row_limit)
    }

    /// The run starts: its cancel token, kept where Cancel finds it until the guard drops, and its clock
    pub fn start(&mut self) -> (CancellationToken, Running<'a>) {
        self.started_at = conns::now_ms();
        self.t = Instant::now();
        self.cx.db.track(&self.run_id)
    }

    /// The run: first the guard's question, if it has one (the outcome is that Ask, and nothing runs); the row limit it
    /// reads is the run's when it `adds` it. The console's first page warns about size; table tabs and the console's
    /// later pages read a page at a time. Once the guard lets it through: its cancel token and clock, the connection
    /// (the open `O` kept under `key`, the database picked or "" for the connection's own; one that doesn't open is
    /// Failed::Connect), the statements on it (`run_on`, under the token; the first statement's clock starts as it's
    /// called), then `finish`. `then` reads what the engine adds to the outcome off the run; the server's version is
    /// always the open connection's (the engine's name when it never opened). `word` words the server's errors, given
    /// the engine's own part of what the run gathered.
    #[allow(clippy::too_many_arguments)]
    pub async fn execute<O: Kept, E: RunErr, X>(
        mut self,
        sent: Option<&str>,
        mut g: Gathered<X>,
        key: &str,
        run_on: impl AsyncFnOnce(&O, &SqlRun<'a>, CancellationToken, &mut Gathered<X>) -> Ran<Failed<E>>,
        then: impl FnOnce(&Ran<Failed<E>>, &mut Gathered<X>) -> Finish,
        word: impl FnOnce(&E::Server, &X) -> RunError,
    ) -> Result<RunOutcome, String> {
        let added = self.limit().map(|l| l as u64);
        if let Some(ask) = guard::check_sql(&self.c, self.conn, self.cx.settings, self.rows.warns(), added, self.approval.take(), self.cx.guard).await? {
            return Ok(RunOutcome::Ask(ask));
        }
        let (token, running) = self.start();
        let open = self.cx.db.open::<O>(self.conn, key).await;
        let ran = match &open {
            Ok(o) => {
                g.col.mark = console::start();
                run_on(o, &self, token, &mut g).await
            }
            Err(e) => Err(Failed::Connect(e.clone())),
        };
        drop(running);
        let f = then(&ran, &mut g);
        let server = open.ok().map(|o| o.server().to_string());
        Ok(self.finish(sent, ran, g, f, server, word).await)
    }

    /// After the statements (the guard from `start` dropped): the console history of what was `sent` (None: the
    /// text as written), the outcome and History. `server`: what the open connection says it is (None: it never
    /// opened, the engine's name). A failed connect and a lost connection are worded here, and Messages gets the
    /// lines the run gave before an error; `word` words the server's errors.
    #[allow(clippy::too_many_arguments)]
    pub async fn finish<E: RunErr, X>(
        self,
        sent: Option<&str>,
        ran: Ran<Failed<E>>,
        g: Gathered<X>,
        f: Finish,
        server: Option<String>,
        word: impl FnOnce(&E::Server, &X) -> RunError,
    ) -> RunOutcome {
        let ms = self.t.elapsed().as_millis() as u64;
        let Gathered { col, notes, own } = g;
        if console::on() {
            let end = match &ran {
                Ok(None) => End::Done,
                Ok(Some(stop)) => End::Cancelled { timeout: stop.timed_out() },
                Err(Failed::Connect(e)) => End::Failed(e.message.clone()),
                Err(Failed::Busy(words)) => End::Failed(words.clone()),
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
            Err(Failed::Busy(words)) => Ok(RunOutcome::Error(busy_error(words, ms, &notes))),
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

#[cfg(test)]
#[path = "sql_run_tests.rs"]
mod sql_run_tests;

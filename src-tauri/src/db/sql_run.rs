//! What a SQL console run does the same way on each engine (the sqlx pools, SQL Server, ClickHouse, Cassandra,
//! DuckDB): the statement kinds, the row limit and timeout it goes by, the guard, a run id Cancel can find, what
//! it gathered, a failed connect, the console history, the outcome and History. The engine brings how it splits the
//! text, adds the row limit, sends the statements and words its errors.

use super::*;
use crate::guard::{Ask, Classified};

/// How a run's statements ended: Ok(None) all ran; Ok(Some(timeout)) Cancel (false) or the timeout (true)
/// stopped them; Err the engine's error
pub(in crate::db) type Ran<E> = Result<Option<bool>, E>;

/// Why a run failed: it couldn't open the connection, or the engine's error once it was open
pub(in crate::db) enum Failed<E> {
    /// the words; `lost`: the connection went (the outcome offers Reconnect)
    Connect { message: String, lost: bool },
    Run(E),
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
    /// the server's version; None: the engine's name (it never connected)
    pub server: Option<String>,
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
        let RunRequest { run_id, sql: text, rows, approval, history, database, .. } = req;
        SqlRun {
            engine,
            conn,
            c: guard::classify(&text, engine),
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

    /// After the statements (the guard from `start` dropped): the console history of what was `sent` (None: the
    /// text as written), the outcome and History. A failed connect is worded here; `error` words the engine's error,
    /// with the run's ms and the notes the run gave before it.
    pub async fn finish<E, X>(
        self,
        sent: Option<&str>,
        ran: Ran<Failed<E>>,
        g: Gathered<X>,
        f: Finish,
        err_text: impl Fn(&E) -> String,
        error: impl FnOnce(&E, u64, &[Note]) -> RunOutcome,
    ) -> RunOutcome {
        let ms = self.t.elapsed().as_millis() as u64;
        let Gathered { col, notes, .. } = g;
        if console::on() {
            let end = match &ran {
                Ok(None) => End::Done,
                Ok(Some(timeout)) => End::Cancelled { timeout: *timeout },
                Err(Failed::Connect { message, .. }) => End::Failed(message.clone()),
                Err(Failed::Run(e)) => End::Failed(err_text(e)),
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
                server: f.server.unwrap_or_else(|| self.engine.label().into()),
                no_paging: f.no_paging,
                more: f.more,
                read: f.read,
            }),
            Ok(Some(timeout)) => RunOutcome::Cancelled { ms, timeout },
            Err(e) => {
                let out = match e {
                    Failed::Connect { message, lost } => RunOutcome::Error(RunError { recover: lost.then_some(Recover::Reconnect), ..RunError::no_connect(self.conn, message, ms) }),
                    Failed::Run(e) => error(&e, ms, &notes),
                };
                if out.lost() {
                    self.cx.db.lose(self.conn).await;
                }
                out
            }
        };
        if self.history && self.conn.keeps_history(self.cx.settings) {
            remember(self.cx.store, self.conn, self.database, self.text, self.started_at, ms, &outcome, sql_rows).await;
        }
        outcome
    }
}

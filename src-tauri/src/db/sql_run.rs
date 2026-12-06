//! What a SQL console run does the same way on each engine with a runner of its own (SQL Server, ClickHouse,
//! Cassandra): the statement kinds, the row limit and timeout it goes by, the guard, a run id Cancel can find, what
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
    state: &'a DbState,
    settings: &'a SettingsState,
    guard_state: &'a GuardState,
    store: &'a LocalStore,
    /// set by `start`: wall clock for History, monotonic for the run's ms
    started_at: i64,
    t: Instant,
}

impl<'a> SqlRun<'a> {
    pub fn new(req: RunRequest, engine: Engine, conn: &'a Conn, state: &'a DbState, settings: &'a SettingsState, guard_state: &'a GuardState, store: &'a LocalStore) -> Self {
        let RunRequest { run_id, sql: text, rows, approval, history, database, .. } = req;
        SqlRun {
            engine,
            conn,
            c: guard::classify(&text, engine),
            text,
            rows,
            database: database.unwrap_or_default(),
            row_limit: rows.limit(conn, settings),
            timeout_s: conn.timeout_s(settings),
            run_id,
            approval,
            history,
            state,
            settings,
            guard_state,
            store,
            started_at: 0,
            t: Instant::now(),
        }
    }

    /// The guard's question, if it has one. `adds`: this run adds the row limit. The console's first page warns
    /// about size; table tabs and the console's later pages read a page at a time.
    pub async fn ask(&mut self, adds: bool) -> Result<Option<Ask>, String> {
        let added = adds.then_some(self.row_limit as u64);
        guard::check_sql(&self.c, self.conn, self.settings, self.rows.warns(), added, self.approval.take(), self.guard_state).await
    }

    /// The run starts: its cancel token, kept where Cancel finds it until the guard drops, and its clock
    pub fn start(&mut self) -> (CancellationToken, Running<'a>) {
        self.started_at = conns::now_ms();
        self.t = Instant::now();
        self.state.track(&self.run_id)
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
                last_is_query: self.c.last_is_query || !col.sets.is_empty(),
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
                    Failed::Connect { message, lost } => {
                        RunOutcome::Error(RunError { title: format!("Couldn't connect to {}", self.conn.name), message, ms, recover: lost.then_some(Recover::Reconnect), ..Default::default() })
                    }
                    Failed::Run(e) => error(&e, ms, &notes),
                };
                if out.lost() {
                    self.state.lose(self.conn).await;
                }
                out
            }
        };
        if self.history && self.conn.keeps_history(self.settings) {
            remember(self.store, self.conn, self.database, self.text, self.started_at, ms, &outcome, sql_rows).await;
        }
        outcome
    }
}

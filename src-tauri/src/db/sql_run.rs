//! What a SQL console run does the same way on each engine with a runner of its own (SQL Server, ClickHouse): the
//! statement kinds, the row limit and timeout it goes by, the guard, a run id Cancel can find, the console
//! history, the outcome and History. The engine brings how it splits the text, adds the row limit, sends the
//! statements and words its errors.

use super::*;
use crate::guard::{Ask, Classified};

/// How a run's statements ended: Ok(None) all ran; Ok(Some(timeout)) Cancel (false) or the timeout (true)
/// stopped them; Err the engine's error
pub(in crate::db) type Ran<E> = Result<Option<bool>, E>;

/// A run that finished, beside its result sets: what the engine adds to the outcome
#[derive(Default)]
pub(in crate::db) struct Finish {
    /// ypacapy's notes for Messages, and the server's lines, in order
    pub notes: Vec<Note>,
    /// the row limit added, if it was
    pub limit: Option<usize>,
    pub no_paging: Option<String>,
    pub read: Option<ReadStats>,
    pub server: String,
}

pub(in crate::db) struct SqlRun<'a> {
    pub engine: Engine,
    pub conn: &'a Conn,
    /// what the text holds, as the guard reads it
    pub c: Classified,
    pub text: String,
    pub add_limit: bool,
    pub offset: u64,
    /// the database picked in the query line; empty: the connection's own
    pub database: String,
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
        let RunRequest { run_id, sql: text, add_limit, offset, approval, history, database, .. } = req;
        SqlRun {
            engine,
            conn,
            c: guard::classify(&text, engine),
            text,
            add_limit,
            offset,
            database: database.unwrap_or_default(),
            row_limit: conn.row_limit(settings) as usize,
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
        let console_run = self.add_limit && self.offset == 0;
        let added = adds.then_some(self.row_limit as u64);
        guard::check_sql(&self.c, self.conn, self.settings, console_run, added, self.approval.take(), self.guard_state).await
    }

    /// The run starts: its cancel token, kept where Cancel finds it until the guard drops, and its clock
    pub fn start(&mut self) -> (CancellationToken, Running<'a>) {
        self.started_at = conns::now_ms();
        self.t = Instant::now();
        self.state.track(&self.run_id)
    }

    /// After the statements (the guard from `start` dropped): the console history of what was `sent` (None: the
    /// text as written), the outcome and History. `error` words the engine's error, with the run's ms and the notes
    /// the run gave before it.
    pub async fn finish<E>(self, sent: Option<&str>, ran: Ran<E>, col: Collected, f: Finish, err_text: impl Fn(&E) -> String, error: impl FnOnce(&E, u64, &[Note]) -> RunOutcome) -> RunOutcome {
        let ms = self.t.elapsed().as_millis() as u64;
        if console::on() {
            let end = match &ran {
                Ok(None) => End::Done,
                Ok(Some(timeout)) => End::Cancelled { timeout: *timeout },
                Err(e) => End::Failed(err_text(e)),
            };
            for l in run_log::entries(self.engine, sent.unwrap_or(&self.text), &col, end) {
                l.send();
            }
        }
        let outcome = match ran {
            Ok(None) => RunOutcome::Done(RunDone {
                messages: f.notes,
                affected: col.affected(),
                last_is_query: self.c.last_is_query || !col.sets.is_empty(),
                sets: col.sets,
                ms,
                limit: f.limit,
                ddl: self.c.ddl(),
                server: f.server,
                no_paging: f.no_paging,
                read: f.read,
            }),
            Ok(Some(timeout)) => RunOutcome::Cancelled { ms, timeout },
            Err(e) => {
                let out = error(&e, ms, &f.notes);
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

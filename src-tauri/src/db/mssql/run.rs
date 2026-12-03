//! SQL Server's console runs: GO batches in turn, the row limit as top or offset … fetch, PRINT lines and row
//! counts in Messages, and TDS attention on Cancel and the statement timeout.

use super::schema::{refine, row_cells, type_name};
use super::*;

/// "(1 row affected)", as SQL Server's clients print a DONE count
pub(super) fn affected_line(n: u64) -> String {
    format!("({n} row{} affected)", if n == 1 { "" } else { "s" })
}

/// What a run gathered, kept outside its future so a failed or stopped run still has it
pub(super) struct Gathered {
    pub(super) col: Collected,
    pub(super) notes: Vec<Note>,
    /// the batch running (index into the run's batches)
    pub(super) batch: usize,
    /// rows were left unread when a result set reached the cap
    pub(super) cut: bool,
}

impl Gathered {
    /// SQL Server's messages and counts, in the order they came. A count closes the open result set (its rows
    /// are done); a count with none open is a statement's rows affected.
    pub(super) fn take(&mut self, notes: Vec<StreamNote>, cur: &mut Option<ResultSet>) {
        for n in notes {
            match n {
                StreamNote::RowCount(k) => {
                    match cur.take() {
                        Some(set) => self.col.finish_set(set),
                        None => self.col.finish(run_log::Outcome::Affected(k)),
                    }
                    self.notes.push(Note::new(NoteKind::Info, affected_line(k)));
                }
                StreamNote::Info { number: 0, message, .. } => self.notes.push(Note::new(NoteKind::Print, message)),
                StreamNote::Info { message, .. } => self.notes.push(Note::new(NoteKind::Info, message)),
            }
        }
    }
}

/// A result set's columns, by the type names the grid shows
fn columns_of(cols: &[tiberius::Column]) -> Vec<ColMeta> {
    cols.iter().map(|c| ColMeta::new(c.name(), type_name(c.column_type()))).collect()
}

/// The batches in turn, each GO count times. Stops at the first error, or when a result set reaches `cap`.
pub(super) async fn run_batches(c: &mut MsClient, batches: &[Batch], cap: usize, g: &mut Gathered) -> Result<(), TError> {
    for (i, b) in batches.iter().enumerate() {
        g.batch = i;
        if batches.len() > 1 {
            g.notes.push(Note::new(NoteKind::Note, format!("Batch {} of {}", i + 1, batches.len())));
        }
        for _ in 0..b.repeat.max(1) {
            let mut stream = c.simple_query(b.text.as_str()).await?;
            let mut cur: Option<ResultSet> = None;
            while let Some(item) = stream.try_next().await? {
                let notes = stream.take_notes();
                g.take(notes, &mut cur);
                match item {
                    QueryItem::Metadata(m) => {
                        if let Some(set) = cur.take() {
                            g.col.finish_set(set);
                        }
                        cur = Some(ResultSet { columns: columns_of(m.columns()), ..Default::default() });
                    }
                    QueryItem::Row(r) => {
                        let set = cur.get_or_insert_with(|| ResultSet { columns: columns_of(r.columns()), ..Default::default() });
                        if set.rows.len() >= cap {
                            set.truncated = true;
                            g.cut = true;
                            drop(stream);
                            if let Some(set) = cur.take() {
                                g.col.finish_set(set);
                            }
                            return Ok(());
                        }
                        if set.rows.is_empty() {
                            for (m, (_, d)) in set.columns.iter_mut().zip(r.cells()) {
                                if let Some(t) = refine(&m.ty, d) {
                                    m.ty = t.into();
                                }
                            }
                        }
                        set.rows.push(row_cells(&r));
                    }
                }
            }
            let notes = stream.take_notes();
            g.take(notes, &mut cur);
            if let Some(set) = cur.take() {
                g.col.finish_set(set);
            }
        }
    }
    Ok(())
}

/// The run's error, in SQL Server's words: "Msg 208, Level 16, State 1, Line 2" and the message. Messages keeps
/// the lines the run gave before it, then the error's. The hint gives the line in the whole script.
pub(super) fn run_error(e: &TError, conn: &Conn, ms: u64, before: &[Note], batch: Option<(usize, &Batch)>, batches: usize) -> RunOutcome {
    if is_lost(e) {
        let where_ = format!("{}:{}", host_of(conn), conn.port.unwrap_or(1433));
        return RunOutcome::Error {
            title: format!("Lost the connection to {}", conn.name),
            says: None,
            message: ms_err(e),
            hint: Some(format!("{where_} stopped answering while the query ran.")),
            lost: true,
            ms,
            fix: None, messages: vec![],
        };
    }
    let TError::Server(t) = e else {
        return RunOutcome::Error { title: "The query did not run".into(), says: None, message: ms_err(e), hint: None, lost: false, ms, fix: None, messages: vec![] };
    };
    let says = format!("{}\n{}", msg_head(t), t.message());
    let mut messages = before.to_vec();
    messages.extend(says.lines().map(|l| Note::new(NoteKind::Err, l)));
    let hint = match batch {
        _ if !t.procedure().is_empty() => Some(format!("SQL Server stopped at line {} of {}.", t.line(), t.procedure())),
        Some((i, b)) if t.line() > 0 => {
            let line = b.line + t.line() as usize - 1;
            Some(if batches > 1 { format!("SQL Server stopped at line {line} of the script, in batch {}.", i + 1) } else { format!("SQL Server stopped at line {line}.") })
        }
        _ => None,
    };
    RunOutcome::Error { title: capitalise(t.message().lines().next().unwrap_or("")), says: Some(says), message: t.message().to_string(), hint, lost: false, ms, fix: None, messages }
}

/// Why Next has no page after this one
const NO_ORDER: &str = "No order by, so there's no next page: SQL Server pages with offset, which needs one";

/// A later page asked of a query without an order by: SQL Server's offset needs one
#[derive(Debug)]
pub(super) struct NoNextPage;

impl From<NoNextPage> for RunOutcome {
    fn from(_: NoNextPage) -> Self {
        RunOutcome::Error { title: "No next page without an order by".into(), says: None, message: format!("{NO_ORDER}."), hint: Some("Add an order by to page past the first rows.".into()), lost: false, ms: 0, fix: None, messages: vec![] }
    }
}

/// What the row limit does to a run
#[derive(Debug, Default)]
pub(super) struct Page {
    /// the row limit applies: the guard reads it as the run's limit
    pub(super) adds: bool,
    /// the limit ypacapy wrote into the text, if it did
    pub(super) limit: Option<usize>,
    /// why Next has no page after this one
    pub(super) no_paging: Option<String>,
    /// ypacapy's notes on it, for Messages
    pub(super) notes: Vec<Note>,
}

/// The row limit on SQL Server, written into the first batch. The first page adds `top (n)` after the query's
/// own SELECT; a later page runs it again with `offset … fetch`, which needs the query's own ORDER BY (without
/// one: Err, there's no next page). A query with a top of its own, or an EXEC, runs as written.
pub(super) fn plan_page(c: &guard::Classified, batches: &mut [Batch], add_limit: bool, offset: u64, row_limit: usize) -> Result<Page, NoNextPage> {
    let note = |text: String| Note::new(NoteKind::Note, text);
    let mut p = Page { adds: add_limit && c.limitable && row_limit > 0, ..Default::default() };
    if p.adds {
        let b = &mut batches[0];
        if offset == 0 {
            if let Some(at) = guard::top_at(&b.text) {
                b.text = format!("{} top ({row_limit}){}", &b.text[..at], &b.text[at..]);
                p.limit = Some(row_limit);
                let more = if c.ordered { "" } else { " There's no order by, so it can't page past these." };
                p.notes.push(note(format!("No top or offset of its own, so ypacapy added top ({row_limit}).{more}")));
            }
            if !c.ordered {
                p.no_paging = Some(NO_ORDER.to_string());
            }
        } else if c.ordered {
            let end = c.end.saturating_sub(b.start).min(b.text.len());
            b.text = format!("{}\noffset {offset} rows fetch next {row_limit} rows only", &b.text[..end]);
            p.limit = Some(row_limit);
            p.notes.push(note(format!("Page {}: ypacapy ran it again with offset {offset} rows fetch next {row_limit} rows only, after your order by.", offset as usize / row_limit + 1)));
        } else {
            return Err(NoNextPage);
        }
    } else if add_limit && c.count == 1 && c.last_is_query && !c.limits.is_empty() {
        p.notes.push(note("It has a top of its own, so ypacapy sent it as written.".into()));
    } else if add_limit && c.kinds.contains(&guard::EXEC) {
        p.notes.push(note(format!("An exec runs as written: ypacapy adds no top to a procedure. It keeps up to {} rows of each result set.", console::thousands(HARD_CAP as u64))));
    }
    Ok(p)
}

/// The console's run: the guard, GO batches, the row limit, attention on Cancel and the timeout, history.
pub async fn run(req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
    let RunRequest { run_id, sql: text, add_limit, offset, approval, history, database, .. } = req;
    let c = guard::classify(&text, Engine::Mssql);
    let row_limit = conn.row_limit.map(u64::from).unwrap_or_else(|| settings.u64("rowLimit", 100)) as usize;
    let mut batches = guard::go_batches(&text);
    if batches.is_empty() {
        return Err("Nothing to run.".into());
    }
    let page = match plan_page(&c, &mut batches, add_limit, offset, row_limit) {
        Ok(p) => p,
        Err(no_page) => return Ok(no_page.into()),
    };
    // the console's runs warn about size; table tabs and the console's later pages read a page at a time
    let console_run = add_limit && offset == 0;
    if let Some(ask) = guard::check_sql(&c, &conn, settings, console_run, page.adds.then_some(row_limit as u64), approval, guard_state).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let Page { limit, no_paging, notes, .. } = page;
    let cap = limit.unwrap_or(HARD_CAP);
    let (token, running) = state.track(&run_id);
    let started_at = conns::now_ms();
    let t = Instant::now();
    let database = database.unwrap_or_default();
    let timeout_s = conn.statement_timeout.map(u64::from).unwrap_or_else(|| settings.u64("statementTimeout", 30));
    let mut g = Gathered { col: Collected::new(), notes, batch: 0, cut: false };
    let res = run_on(state, &conn, &database, &batches, cap, token, timeout_s, &mut g).await;
    drop(running);
    let ms = t.elapsed().as_millis() as u64;
    if console::on() {
        let sent: String = batches.iter().map(|b| b.text.as_str()).collect::<Vec<_>>().join("\ngo\n");
        let end = match &res {
            Ok(None) => End::Done,
            Ok(Some(timeout)) => End::Cancelled { timeout: *timeout },
            Err((e, _)) => End::Failed(ms_err(e)),
        };
        for l in run_log::entries(Engine::Mssql, &sent, &g.col, end) {
            l.send();
        }
    }
    if batches.len() > 1 && res.is_ok() {
        g.notes.push(Note::new(NoteKind::Note, format!("Split at go into {} batches.", batches.len())));
    }
    let outcome = match res {
        Ok(None) => RunOutcome::Done {
            messages: g.notes,
            affected: g.col.affected(),
            last_is_query: c.last_is_query || !g.col.sets.is_empty(),
            sets: g.col.sets,
            ms,
            limit,
            ddl: c.ddl(),
            server: state.mssql.lock().await.get(&(conn.id.clone(), pinned(&conn).unwrap_or(&database).to_string())).map(|o| o.server.clone()).unwrap_or_else(|| "SQL Server".into()),
            no_paging,
        },
        Ok(Some(timeout)) => RunOutcome::Cancelled { ms, timeout },
        Err((e, connecting)) => {
            let out = if connecting { RunOutcome::Error { title: format!("Couldn't connect to {}", conn.name), says: None, message: connect_err(&e), hint: None, lost: is_lost(&e), ms, fix: None, messages: vec![] } } else { run_error(&e, &conn, ms, &g.notes, batches.get(g.batch).map(|b| (g.batch, b)), batches.len()) };
            if let RunOutcome::Error { lost: true, .. } = out {
                state.lose(&conn).await;
            }
            out
        }
    };
    if history && conn.keeps_history(settings) {
        remember(store, &conn, database, text, started_at, ms, &outcome, sql_rows).await;
    }
    Ok(outcome)
}

/// Runs the batches on one leased client. Ok(None): done; Ok(Some(timeout)): Cancel (false) or the timeout
/// (true) stopped it; Err((error, while connecting)).
#[allow(clippy::too_many_arguments)]
async fn run_on(state: &DbState, conn: &Conn, database: &str, batches: &[Batch], cap: usize, token: CancellationToken, timeout_s: u64, g: &mut Gathered) -> Result<Option<bool>, (TError, bool)> {
    let open = state.mssql(conn, database).await.map_err(|e| (e, true))?;
    let mut lease = open.lease().await.map_err(|e| (e, true))?;
    g.col.mark = console::start();
    let outcome = {
        let fut = run_batches(lease.client(), batches, cap, g);
        tokio::pin!(fut);
        let sleep = async {
            if timeout_s > 0 {
                tokio::time::sleep(Duration::from_secs(timeout_s)).await
            } else {
                std::future::pending::<()>().await
            }
        };
        tokio::select! {
            r = &mut fut => Ok(r),
            _ = token.cancelled() => Err(false),
            _ = sleep => Err(true),
        }
    };
    if batches.iter().any(|b| b.uses_database) {
        lease.keep = false;
    }
    match outcome {
        Ok(Ok(())) => {
            // rows left unread: attention stops the rest, so the client can run again
            if g.cut && !attention(&mut lease).await {
                lease.keep = false;
            }
            Ok(None)
        }
        Ok(Err(e)) => {
            if is_lost(&e) {
                lease.keep = false;
            }
            Err((e, false))
        }
        Err(timeout) => {
            let stopped = console::again("Cancel", console::sent("-- attention (TDS cancel)").flag(Flag::Cancel).run_with(attention(&mut lease), |l, ok| if *ok { l } else { l.err("No answer: closed the connection, which ends the batch") })).await;
            if !stopped {
                lease.keep = false;
            }
            Ok(Some(timeout))
        }
    }
}

/// TDS attention: SQL Server stops the request and acknowledges. false when it didn't in time (the caller
/// closes the connection, which ends the batch on the server and rolls back what it had open).
async fn attention(lease: &mut Lease<'_>) -> bool {
    matches!(tokio::time::timeout(ATTENTION_WAIT, lease.client().cancel_query()).await, Ok(Ok(())))
}

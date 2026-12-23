//! SQL Server's console runs: GO batches in turn, the row limit as top or offset … fetch, PRINT lines and row
//! counts in Messages, and TDS attention on Cancel and the statement timeout.

use super::schema::{query_rows, refine, row_cells, type_name};
use super::*;
use crate::db::sql_run::{self, Failed, Fault, NoNextPage, OffsetLimit, Page, Ran, RunErr};
use tiberius::error::TokenError;

/// "(1 row affected)", as SQL Server's clients print a DONE count
pub(super) fn affected_line(n: u64) -> String {
    format!("({n} row{} affected)", if n == 1 { "" } else { "s" })
}

/// SQL Server's own part of what a run gathered
#[derive(Default)]
pub(super) struct Batches {
    /// the batch running (index into the run's batches)
    pub(super) batch: usize,
    /// rows were left unread on the wire: a result set reached the cap and the run stopped there
    pub(super) cut: bool,
}

pub(super) type Gathered = sql_run::Gathered<Batches>;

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

/// The batches in turn, each GO count times. Stops at the first error.
/// `cap`: the rows a set keeps. `stop_at_cap` (one_read): the run is one statement that only reads, so a set past `cap`
/// ends it there; any other run reads every set to its end, keeping `cap` rows of each, so the statements and batches
/// after it (a commit) run as written.
pub(super) async fn run_batches(c: &mut MsClient, batches: &[Batch], cap: usize, stop_at_cap: bool, g: &mut Gathered) -> Result<(), TError> {
    for (i, b) in batches.iter().enumerate() {
        g.own.batch = i;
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
                            if !stop_at_cap {
                                // the rest of this set is read and dropped: what comes after it has to run
                                continue;
                            }
                            g.own.cut = true;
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

/// SQL Server's errors: a lost connection, the server's own (Msg …), anything else on the way
impl RunErr for TError {
    type Server = TokenError;
    fn text(&self) -> String {
        ms_err(self)
    }
    fn fault(&self) -> Fault<&TokenError> {
        match self {
            e if is_lost(e) => Fault::Lost(ms_err(e)),
            TError::Server(t) => Fault::Server(t),
            e => Fault::Other(ms_err(e)),
        }
    }
    /// "Msg 208, Level 16, State 1, Line 2" and the message, a Messages line each
    fn said(&self) -> Vec<String> {
        match self {
            TError::Server(t) => format!("{}\n{}", msg_head(t), t.message()).lines().map(String::from).collect(),
            _ => vec![],
        }
    }
}

/// The server's error in SQL Server's words. The hint gives the line in the whole script.
fn words(t: &TokenError, batch: Option<(usize, &Batch)>, batches: usize) -> RunError {
    let hint = match batch {
        _ if !t.procedure().is_empty() => Some(format!("SQL Server stopped at line {} of {}.", t.line(), t.procedure())),
        Some((i, b)) if t.line() > 0 => {
            let line = b.line + t.line() as usize - 1;
            Some(if batches > 1 {
                format!("SQL Server stopped at line {line} of the script, in batch {}.", i + 1)
            } else {
                format!("SQL Server stopped at line {line}.")
            })
        }
        _ => None,
    };
    RunError {
        title: capitalise(t.message().lines().next().unwrap_or("")),
        says: Some(format!("{}\n{}", msg_head(t), t.message())),
        message: t.message().to_string(),
        hint,
        ..Default::default()
    }
}

/// The run's error, in SQL Server's words: "Msg 208, Level 16, State 1, Line 2" and the message. Messages keeps
/// the lines the run gave before it, then the error's.
pub(super) fn run_error(e: &TError, conn: &Conn, ms: u64, before: &[Note], batch: Option<(usize, &Batch)>, batches: usize) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, before, |t| words(t, batch, batches)))
}

impl OffsetLimit {
    /// SQL Server's: `top (n)` after the query's own SELECT (and DISTINCT or ALL); a query where there's no such place
    /// gets none. Paging past the first page needs the query's own ORDER BY (offset … fetch).
    pub(in crate::db) const TOP: OffsetLimit = OffsetLimit {
        word: "top",
        added: |n| format!("top ({n})"),
        write: |text, _, n| match guard::top_at(text) {
            Some(at) => {
                *text = format!("{} top ({n}){}", &text[..at], &text[at..]);
                true
            }
            None => false,
        },
        unordered: " There's no order by, so it can't page past these.",
        no_order: "No order by, so there's no next page: SQL Server pages with offset, which needs one",
    };
}

/// The row limit on SQL Server, written into the first batch (sql_run::plan_offset_page, OffsetLimit::TOP). A query
/// with a top of its own, or an EXEC, runs as written.
pub(super) fn plan_page(run: &SqlRun<'_>, batches: &mut [Batch]) -> Result<Page, NoNextPage> {
    let (c, add_limit) = (&run.c, run.rows.adds());
    let b = &mut batches[0];
    let end = c.end.saturating_sub(b.start).min(b.text.len());
    let mut p = sql_run::plan_offset_page(c, &mut b.text, end, add_limit, run.rows.offset(), run.row_limit, &OffsetLimit::TOP)?;
    if !p.adds && p.notes.is_empty() && add_limit && c.kinds.contains(&guard::Kind::Exec) {
        p.notes.push(Note::new(
            NoteKind::Note,
            format!(
                "An exec runs as written: ypacapy adds no top to a procedure. It keeps up to {} rows of each result set.",
                console::thousands(HARD_CAP as u64)
            ),
        ));
    }
    Ok(p)
}

/// The console's run: the guard, GO batches, the row limit, attention on Cancel and the timeout, history.
pub(super) async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let (mut batches, c) = guard::script::<guard::Batch>(&req.sql);
    let run = SqlRun::classified(req, Engine::Mssql, &conn, cx, c)?;
    let page = match plan_page(&run, &mut batches) {
        Ok(p) => p,
        Err(no_page) => return Ok(no_page.into()),
    };
    let Page { limit, no_paging, notes, limit_says, .. } = page;
    let sent: String = batches.iter().map(|b| b.text.as_str()).collect::<Vec<_>>().join("\ngo\n");
    let database = run.database.clone();
    // a batch sent more than once (GO 3) has its other turns still to run after a set past the cap
    let stop_at_cap = one_read(&run.c) && batches.iter().all(|b| b.repeat <= 1);
    let run_on =
        async |o: &SOpen, r: &SqlRun<'_>, token, g: &mut Gathered| run_on(o, &batches, limit.unwrap_or(HARD_CAP), stop_at_cap, token, r.timeout_s, g).await;
    let then = |ran: &Ran<Failed<TError>>, g: &mut Gathered| {
        if batches.len() > 1 && ran.is_ok() {
            g.notes.push(Note::new(NoteKind::Note, format!("Split at go into {} batches.", batches.len())));
        }
        Finish { limit, no_paging, limit_says, ..Default::default() }
    };
    let word = |t: &TokenError, own: &Batches| words(t, batches.get(own.batch).map(|b| (own.batch, b)), batches.len());
    run.execute(Some(&sent), Gathered::new(notes), &database, run_on, then, word).await
}

/// Runs the batches on one leased client. Ok(None): done; Ok(Some(stop)): Cancel or the timeout stopped it, `closed`
/// when SQL Server didn't acknowledge the attention and the connection was dropped. A client that can't be opened is
/// a failed connect, every client busy the run's error (SOpen::lease): the run never sent a batch.
/// A run that leaves a transaction open (begin tran with no commit) has its client closed, which rolls it back, and a
/// note says so when the run went through: the next lease gets that client, and a grid save's own transaction would nest
/// in the one left open, its commit committing nothing.
pub(super) async fn run_on(
    open: &SOpen,
    batches: &[Batch],
    cap: usize,
    stop_at_cap: bool,
    token: CancellationToken,
    timeout_s: u64,
    g: &mut Gathered,
) -> Ran<Failed<TError>> {
    // Cancel while it waits for a client: nothing ran
    let mut lease = tokio::select! {
        l = open.lease() => l?,
        _ = token.cancelled() => return Ok(Some(Stop::new(Why::Cancel))),
    };
    let outcome = race(run_batches(&mut lease, batches, cap, stop_at_cap, g), &token, timeout_s).await;
    let ran = match outcome {
        Ok(Ok(())) => {
            // rows left unread: attention stops the rest, so the client can run again
            if g.own.cut && !attention(&mut lease).await {
                lease.spoil();
            }
            Ok(None)
        }
        Ok(Err(e)) => {
            if is_lost(&e) {
                lease.spoil();
            }
            Err(Failed::Run(e))
        }
        Err(stop) => {
            let stopped = console::again(
                "Cancel",
                console::sent("-- attention (TDS cancel)").flag(Flag::Cancel).run_with(attention(&mut lease), |l, ok| {
                    if *ok {
                        l
                    } else {
                        l.err("No answer: closed the connection, which ends the batch")
                    }
                }),
            )
            .await;
            if !stopped {
                lease.spoil();
            }
            Ok(Some(if stopped { stop } else { stop.closing() }))
        }
    };
    // a USE closes the client whatever the check finds: only a run that went through has a note to give
    let done = matches!(ran, Ok(None));
    let switched = batches.iter().any(|b| b.uses_database);
    if lease.kept() && (done || !switched) {
        // a check that fails or hangs closes the client too, without the note: nobody knows what it holds
        let open = left_open(&mut lease).await;
        if open != Some(false) {
            lease.spoil();
        }
        if done && open == Some(true) {
            g.notes.push(Note::new(NoteKind::Note, LEFT_OPEN));
        }
    }
    if switched {
        lease.spoil();
    }
    ran
}

/// Whether the client's session has a transaction open; None when it didn't say in time. ypacapy's own check: it goes
/// straight to the client, so neither the run's results and Messages nor the console history show it.
async fn left_open(lease: &mut Lease) -> Option<bool> {
    let rows = tokio::time::timeout(BEAT_WAIT, query_rows(lease, "select @@trancount", &[])).await.ok()?.ok()?;
    let n: u32 = rows.first()?.first()?.as_deref()?.parse().ok()?;
    Some(n > 0)
}

/// TDS attention: SQL Server stops the request and acknowledges. false when it didn't in time (the caller
/// closes the connection, which ends the batch on the server and rolls back what it had open).
async fn attention(lease: &mut Lease) -> bool {
    matches!(tokio::time::timeout(ATTENTION_WAIT, lease.cancel_query()).await, Ok(Ok(())))
}

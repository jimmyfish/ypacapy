//! The console's run: the guard, each statement in turn (USE switching sessions), the row limit as the page size,
//! paging states, Cancel and the timeout as stopping the wait, history.

use scylla::client::session::Session;
use scylla::errors::DbError;
use scylla::response::query_result::QueryResult;
use scylla::response::{PagingState, PagingStateResponse};
use scylla::statement::Statement;

use super::super::sql_run::{self, Failed, Ran};
use super::errors::says;
use super::values::rows_of;
use super::*;

/// Pages read again to reach one whose state wasn't kept, at most
const WALK_PAGES: u64 = 50;

/// `USE ks` (or `use "Ks"`): the keyspace as Cassandra names it
pub(super) fn use_of(sql: &str) -> Option<String> {
    let t = sql.trim().trim_end_matches(';').trim();
    let (head, rest) = t.split_at(t.find(char::is_whitespace)?);
    if !head.eq_ignore_ascii_case("use") {
        return None;
    }
    let ks = rest.trim();
    if let Some(q) = ks.strip_prefix('"').and_then(|k| k.strip_suffix('"')) {
        return Some(q.replace("\"\"", "\""));
    }
    (!ks.is_empty() && ks.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')).then(|| ks.to_ascii_lowercase())
}

/// The statement with ALLOW FILTERING added at its end, where CQL wants it
pub(super) fn with_allow_filtering(sql: &str) -> String {
    let t = sql.trim_end();
    let (body, semi) = match t.strip_suffix(';') {
        Some(b) => (b.trim_end(), ";"),
        None => (t, ""),
    };
    format!("{body} allow filtering{semi}")
}

/// What the run's error says, in Cassandra's words, with what to try
pub(super) fn run_error(e: &CErr, conn: &Conn, ms: u64, before: &[Note], text: &str, one: bool) -> RunOutcome {
    match e {
        CErr::Lost(m) => RunOutcome::Error(RunError {
            title: format!("Lost the connection to {}", conn.name),
            message: m.clone(),
            hint: Some("Cassandra stopped answering while the statement ran. A write may still have landed.".into()),
            ms,
            recover: Some(Recover::Reconnect),
            messages: before.to_vec(),
            ..Default::default()
        }),
        CErr::Other(m) => RunOutcome::Error(RunError { title: "The statement did not run".into(), message: m.clone(), ms, messages: before.to_vec(), ..Default::default() }),
        CErr::Db { e: db, msg } => {
            let mut messages = before.to_vec();
            messages.push(Note::new(NoteKind::Err, says(db, msg)));
            let mut recover = None;
            let (title, hint) = match db {
                DbError::Invalid if msg.contains("ALLOW FILTERING") => {
                    // the fix is the person's to take: only when the run is that one statement
                    if one {
                        recover = Some(Recover::Fix { command: with_allow_filtering(text), label: "Add allow filtering and run".into() });
                    }
                    (
                        "Cassandra won't filter this without allow filtering".to_string(),
                        Some("The filter isn't on the partition key, so every node would read the whole table to answer it. Filter on the partition key, or add allow filtering if a full read is what you mean.".into()),
                    )
                }
                DbError::Unavailable { consistency, required, alive } => (
                    format!("Not enough replicas up for {}", cl_name(*consistency)),
                    Some(format!("{} needs {required} replicas to answer and {alive} {} up. Nothing was read or written. Lower Consistency in this connection's Options, or bring the nodes back.", cl_name(*consistency), if *alive == 1 { "is" } else { "are" })),
                ),
                DbError::ReadTimeout { consistency, received, required, data_present } => (
                    "The replicas didn't answer in time".to_string(),
                    Some(format!(
                        "{received} of the {required} replicas {} needs answered before Cassandra's read timeout{}. Often it's a read over many tombstones or a wide partition: narrow it.",
                        cl_name(*consistency),
                        if *data_present { "" } else { ", and the one asked for the data didn't" }
                    )),
                ),
                DbError::WriteTimeout { consistency, received, required, .. } => (
                    "The write timed out on the replicas".to_string(),
                    Some(format!("{received} of the {required} replicas {} needs said yes in time. The write may still land on the others: run it again only if it's safe to apply twice.", cl_name(*consistency))),
                ),
                DbError::Unauthorized => ("Not allowed".to_string(), Some("This role lacks the permission. A superuser can GRANT it.".into())),
                DbError::SyntaxError => ("Syntax error".to_string(), None),
                DbError::Overloaded => ("Cassandra is overloaded".to_string(), Some("The coordinator refused the request. Try again in a moment.".into())),
                DbError::AlreadyExists { .. } => ("Already exists".to_string(), Some("Add if not exists to make it a no-op when it's there.".into())),
                _ => (capitalise(msg.trim_end_matches('.')), None),
            };
            RunOutcome::Error(RunError { title, says: Some(says(db, msg)), message: msg.clone(), hint, ms, messages, recover })
        }
    }
}

/// One statement's page: `size` rows at most, from `state`
pub(super) async fn page(s: &Session, sql: &str, size: usize, state: PagingState) -> Result<(QueryResult, PagingStateResponse), CErr> {
    let mut st = Statement::new(sql.to_string());
    st.set_page_size(size.clamp(1, i32::MAX as usize) as i32);
    Ok(s.query_single_page(st, (), state).await?)
}

/// What a run gathered: Cassandra has nothing of its own to add
pub(super) type Gathered = sql_run::Gathered;

/// The console's run: the guard, each statement in turn (USE switching sessions), the row limit as the page size,
/// paging states, Cancel and the timeout as stopping the wait, history.
pub async fn run(req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
    let mut run = SqlRun::new(req, Engine::Cassandra, &conn, state, settings, guard_state, store);
    let stmts = guard::split(&run.text, Engine::Cassandra);
    if stmts.iter().all(|s| s.trim().is_empty()) {
        return Err("Nothing to run.".into());
    }
    // the console's row limit, or a table tab's page: one SELECT without a LIMIT reads one page by paging state
    let paged = run.rows.adds() && run.c.limitable && run.row_limit > 0;
    let mut notes = vec![];
    if run.rows.adds() && !paged && run.c.count == 1 && run.c.last_is_query && !run.c.limits.is_empty() {
        notes.push(Note::new(NoteKind::Note, "It has a limit of its own, so ypacapy sent it as written."));
    }
    if let Some(ask) = run.ask(paged).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let (token, running) = run.start();
    let mut g = Gathered::new(notes);
    let open = state.cassandra(&conn).await;
    let ran = match &open {
        Ok(o) => run_on(o, &run, &stmts, paged, token, &mut g).await.map_err(Failed::Run),
        Err(m) => Err(Failed::Connect { message: m.clone(), lost: false }),
    };
    drop(running);
    let (text, one) = (run.text.clone(), stmts.len() == 1);
    // a next page only while Cassandra gave back a paging state for one
    let more = paged.then(|| g.col.sets.last().is_some_and(|s| s.truncated));
    let f = Finish { limit: paged.then_some(run.row_limit), more, server: open.ok().map(|o| o.server.clone()), ..Default::default() };
    Ok(run.finish(None, ran, g, f, CErr::text, |e, ms, before| run_error(e, &conn, ms, before, &text, one)).await)
}

/// The statements in turn. The paged one (the run's only statement, a SELECT without a LIMIT) reads the page at the
/// run's offset; the rest read up to HARD_CAP rows.
async fn run_on(o: &COpen, run: &SqlRun<'_>, stmts: &[String], paged: bool, token: CancellationToken, g: &mut Gathered) -> Ran<CErr> {
    let mut ks = run.database.clone();
    g.col.mark = console::start();
    for sql in stmts {
        if let Some(to) = use_of(sql) {
            match race(o.session(&to), &token, run.timeout_s).await {
                Ok(r) => r?,
                Err(timeout) => return Ok(Some(timeout)),
            };
            g.notes.push(Note::new(NoteKind::Note, format!("Now in keyspace {to}, for the rest of this run. The query line's keyspace is unchanged.")));
            ks = to;
            g.col.finish(run_log::Outcome::Done);
            continue;
        }
        let work = async {
            let s = o.session(&ks).await?;
            if paged {
                let (r, more, note) = read_page(o, &s, &ks, sql, run.row_limit, run.rows.offset()).await?;
                Ok::<_, CErr>((r, more, Some(note)))
            } else {
                let (r, more) = page(&s, sql, HARD_CAP, PagingState::start()).await?;
                Ok((r, matches!(more, PagingStateResponse::HasMorePages { .. }), None))
            }
        };
        let (r, more, note) = match race(work, &token, run.timeout_s).await {
            Ok(r) => r?,
            Err(timeout) => return Ok(Some(timeout)),
        };
        g.notes.extend(note);
        for w in r.warnings() {
            g.notes.push(Note::new(NoteKind::Info, format!("Warning: {w}")));
        }
        match rows_of(r)? {
            Some((columns, rows)) => {
                g.notes.extend(applied_note(&columns, &rows));
                g.col.finish_set(ResultSet { columns, rows, truncated: more, ..Default::default() });
            }
            None => {
                g.notes.extend(logged_batch_note(sql));
                g.notes.push(Note::new(NoteKind::Info, "Done."));
                g.col.finish(run_log::Outcome::Done);
            }
        }
    }
    Ok(None)
}

/// A lightweight transaction (an IF) answers with [applied] first: whether its write went in
fn applied_note(columns: &[ColMeta], rows: &values::Rows) -> Option<Note> {
    if columns.first()?.name != "[applied]" {
        return None;
    }
    let applied = rows.first().and_then(|r| r.first().cloned().flatten()).is_some_and(|v| v == "true");
    Some(Note::new(
        NoteKind::Note,
        if applied {
            "A lightweight transaction (its IF): Cassandra checked at SERIAL first. [applied] is true, so the write went in."
        } else {
            "A lightweight transaction (its IF): Cassandra checked at SERIAL first. [applied] is false, so nothing was written. The row shown is the one already there."
        },
    ))
}

/// BEGIN BATCH (not UNLOGGED or COUNTER): Cassandra's batch log makes it all land
fn logged_batch_note(sql: &str) -> Option<Note> {
    let mut w = sql.split_whitespace();
    let logged = w.next().is_some_and(|x| x.eq_ignore_ascii_case("BEGIN")) && w.next().is_some_and(|x| x.eq_ignore_ascii_case("BATCH"));
    logged.then(|| Note::new(NoteKind::Note, "A logged batch: Cassandra writes it to its batch log first, so it all lands even if a node fails mid-way."))
}

/// The paged query's page at `offset`, from the paging state kept for it; one that wasn't kept is reached by
/// reading the pages before it again. Its note says which, and whether a page follows.
pub(super) async fn read_page(o: &COpen, s: &Session, ks: &str, sql: &str, size: usize, offset: u64) -> Result<(QueryResult, bool, Note), CErr> {
    let key = |at: u64| (ks.to_string(), sql.to_string(), size, at);
    let page_no = offset / size as u64 + 1;
    let (state, walked) = if offset == 0 {
        (PagingState::start(), false)
    } else if let Some(st) = o.page_state(&key(offset)) {
        (st, false)
    } else {
        if page_no - 1 > WALK_PAGES {
            return Err(CErr::Other(format!("ypacapy no longer has Cassandra's paging state for page {page_no}. Run the query again from the first page.")));
        }
        // page by page from the start, keeping each state
        let mut st = PagingState::start();
        let mut at = 0;
        while at < offset {
            let (_, more) = page(s, sql, size, st).await?;
            at += size as u64;
            match more {
                PagingStateResponse::HasMorePages { state } => {
                    o.keep_page(key(at), state.clone());
                    st = state;
                }
                PagingStateResponse::NoMorePages => return Err(CErr::Other("There are no more pages: the rows changed since the last one.".into())),
            }
        }
        (st, true)
    };
    let (r, more) = page(s, sql, size, state).await?;
    let more = match more {
        PagingStateResponse::HasMorePages { state } => {
            o.keep_page(key(offset + size as u64), state);
            true
        }
        PagingStateResponse::NoMorePages => false,
    };
    let text = match (offset, walked) {
        (0, _) => format!("No limit of its own, so ypacapy read one page of {size}. Next page sends Cassandra's paging state back, not an offset."),
        (_, false) => format!("Page {page_no}, from the paging state of page {}.", page_no - 1),
        (_, true) => format!("Page {page_no}: ypacapy no longer had its paging state, so it read pages 1 to {} again to reach it.", page_no - 1),
    };
    let note = Note::new(NoteKind::Note, if more { text } else { format!("{text} That's the last page.") });
    Ok((r, more, note))
}

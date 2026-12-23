//! The console's run: the guard, each statement in turn (USE switching sessions), the row limit as the page size,
//! paging states, Cancel and the timeout as stopping the wait, history.

use scylla::client::session::Session;
use scylla::errors::DbError;
use scylla::response::query_result::QueryResult;
use scylla::response::{PagingState, PagingStateResponse};
use scylla::statement::Statement;

use super::super::page_memo;
use super::super::sql_run::{self, Answer, Failed, Ran};
use super::errors::says;
use super::errors::CDb;
use super::values::rows_of;
use super::*;

/// `USE ks` (or `use "Ks"`), maybe with a comment after it: the keyspace as Cassandra names it. `sql` starts at the
/// statement's first word (Cut::first), past any comment before it.
pub(super) fn use_of(sql: &str) -> Option<String> {
    let t = sql.trim().trim_end_matches(';').trim();
    let (head, rest) = t.split_at(t.find(char::is_whitespace)?);
    if !head.eq_ignore_ascii_case("use") {
        return None;
    }
    let ks = rest.trim_start();
    let (name, after) = match ks.strip_prefix('"') {
        Some(q) => {
            // the closing quote is the first one that isn't half of a doubled pair
            let mut end = q.find('"')?;
            while q[end + 1..].starts_with('"') {
                end += 2 + q[end + 2..].find('"')?;
            }
            (q[..end].replace("\"\"", "\""), &q[end + 1..])
        }
        None => {
            let end = ks.find(|c: char| !(c.is_ascii_alphanumeric() || c == '_')).unwrap_or(ks.len());
            if end == 0 {
                return None;
            }
            (ks[..end].to_ascii_lowercase(), &ks[end..])
        }
    };
    let after = after.trim_start();
    (after.is_empty() || ["--", "//", "/*"].iter().any(|c| after.starts_with(c))).then_some(name)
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

/// Cassandra's error in its words, with what to try. `one`: the run is that one statement (`text`), so the fix
/// can be offered.
pub(super) fn words(e: &CDb, text: &str, one: bool) -> RunError {
    let CDb { e: db, msg } = e;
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
    RunError { title, says: Some(says(db, msg)), message: msg.clone(), hint, recover, ..Default::default() }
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
pub(super) async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let run = SqlRun::new(req, Engine::Cassandra, &conn, cx)?;
    // the console's row limit, or a table tab's page: one SELECT without a LIMIT reads one page by paging state (whose
    // note read_page words)
    let (paged, limit) = (run.adds, run.limit());
    let notes = run.limit_notes("limit", None);
    let (text, one) = (run.text.clone(), run.c.cut_texts(&run.text).len() == 1);
    let run_on = async |o: &COpen, r: &SqlRun<'_>, token, g: &mut Gathered| run_on(o, r, paged, token, g).await;
    // a next page only while Cassandra gave back a paging state for one
    let then =
        |_: &Ran<Failed<CErr>>, g: &mut Gathered| Finish { limit, more: paged.then(|| g.col.sets.last().is_some_and(|s| s.truncated)), ..Default::default() };
    let word = |d: &CDb, _: &()| words(d, &text, one);
    run.execute(None, Gathered::new(notes), "", run_on, then, word).await
}

/// The statements in turn. The paged one (the run's only statement, a SELECT without a LIMIT) reads the page at the
/// run's offset; the rest read up to HARD_CAP rows.
async fn run_on(o: &COpen, run: &SqlRun<'_>, paged: bool, token: CancellationToken, g: &mut Gathered) -> Ran<Failed<CErr>> {
    let mut ks = run.database.clone();
    for cut in run.c.cuts.iter().filter(|c| !c.text.is_empty()) {
        let sql = &run.text[cut.text.clone()];
        // read past a comment before it: a USE that was sent would switch the kept session's keyspace for every tab
        if let Some(to) = use_of(&run.text[cut.first..cut.text.end]) {
            match race(o.session(&to), &token, run.timeout_s).await {
                Ok(r) => r?,
                Err(stop) => return Ok(Some(stop)),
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
            Err(stop) => return Ok(Some(stop)),
        };
        g.notes.extend(note);
        for w in r.warnings() {
            g.notes.push(Note::new(NoteKind::Info, format!("Warning: {w}")));
        }
        match rows_of(r)? {
            Some((columns, rows)) => {
                g.notes.extend(applied_note(&columns, &rows));
                g.answer(Answer::Rows(ResultSet { columns, rows, truncated: more, ..Default::default() }));
            }
            None => {
                g.notes.extend(logged_batch_note(sql));
                g.answer(Answer::Done(Some("Done.".into())));
            }
        }
    }
    Ok(None)
}

/// A lightweight transaction (an IF) answers with [applied] first: whether its write went in
fn applied_note(columns: &[ColMeta], rows: &TextRows) -> Option<Note> {
    if columns.first()?.name != "[applied]" {
        return None;
    }
    let applied = first(rows) == "true";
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

/// How the walk back to a page names what it's missing
const WALK: page_memo::Words = page_memo::Words {
    token: "Cassandra's paging state",
    things: "rows",
    from: |n| format!("the paging state of page {n}"),
    lost: |_| "its paging state".into(),
};

/// The paged query's page at `offset`, from the paging state kept for it; one that wasn't kept is reached by
/// reading the pages before it again. Its note says which, and whether a page follows.
pub(super) async fn read_page(o: &COpen, s: &Session, ks: &str, sql: &str, size: usize, offset: u64) -> Result<(QueryResult, bool, Note), CErr> {
    let place = (ks.to_string(), sql.to_string(), size);
    let page_no = page_memo::page_no(size, offset);
    let walk = |st: Option<PagingState>| async move {
        let more = match page(s, sql, size, st.unwrap_or_else(PagingState::start)).await?.1 {
            PagingStateResponse::HasMorePages { state } => Some(state),
            PagingStateResponse::NoMorePages => None,
        };
        Ok::<_, CErr>((more, ()))
    };
    let (state, walked) = o.pages.walk_to(&place, size, offset, &WALK, CErr::Other, walk).await?;
    let walked = !walked.is_empty();
    let state = state.unwrap_or_else(PagingState::start);
    let (r, more) = page(s, sql, size, state).await?;
    let more = match more {
        PagingStateResponse::HasMorePages { state } => {
            o.pages.keep(&place, offset + size as u64, state);
            true
        }
        PagingStateResponse::NoMorePages => false,
    };
    let text = match (offset, walked) {
        (0, _) => format!("No limit of its own, so ypacapy read one page of {size}. Next page sends Cassandra's paging state back, not an offset."),
        (_, walked) => WALK.later(page_no, walked),
    };
    let note = Note::new(NoteKind::Note, if more { text } else { format!("{text} That's the last page.") });
    Ok((r, more, note))
}

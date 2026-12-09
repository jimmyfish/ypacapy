//! The console's run: the guard, each statement in turn on a connection of the run's own, the row limit written into
//! the text, DuckDB's progress estimate while a statement runs, Cancel and the timeout as an interrupt, history.

use std::sync::atomic::{AtomicBool, Ordering};

use ::duckdb::Connection;

use super::super::run_log::Outcome;
use super::super::sql_run::{Failed, Fault, Gathered, Ran, RunErr};
use super::*;

/// How long a run waits for DuckDB to stop after the interrupt before it reports the stop anyway
const STOP_WAIT: Duration = Duration::from_secs(3);
/// How often the window gets a running statement's progress
const TICK: Duration = Duration::from_millis(100);

/// What went wrong, in DuckDB's words ("Catalog Error: Table with name x does not exist!")
#[derive(Debug)]
pub(in crate::db) struct DkErr(pub String);

impl DkErr {
    pub(in crate::db) fn text(&self) -> String {
        self.0.clone()
    }
}

/// DuckDB runs in-process: every error is DuckDB's own, never a lost connection
impl RunErr for DkErr {
    fn text(&self) -> String {
        self.0.clone()
    }
    fn fault(&self) -> Fault {
        Fault::Server
    }
    fn lost_hint(_: &Conn) -> String {
        String::new()
    }
    fn said(&self) -> Vec<String> {
        vec![self.0.clone()]
    }
}

impl From<::duckdb::Error> for DkErr {
    fn from(e: ::duckdb::Error) -> Self {
        DkErr(e.to_string())
    }
}

/// One statement's answer
enum Answer {
    Rows(ResultSet),
    /// rows a write changed (or a COPY wrote), as DuckDB counts them in its Count column
    Count(u64),
    /// a statement with nothing to count: CREATE, SET, ATTACH, INSTALL …
    Done,
}

/// The message without DuckDB's "Catalog Error: " head, its first line only
fn bare(text: &str) -> String {
    let line = text.trim().lines().next().unwrap_or("");
    let line = match line.split_once(" Error: ") {
        Some((head, rest)) if !head.contains(' ') || head.split(' ').all(|w| w.chars().next().is_some_and(char::is_uppercase)) => rest,
        _ => line,
    };
    line.trim().to_string()
}

/// The error's title: its message, without the closing ! or .
fn title_of(text: &str) -> String {
    capitalise(bare(text).trim_end_matches(['!', '.']))
}

/// The extension a Missing Extension Error asks for: "INSTALL httpfs;" in DuckDB's own advice
pub(super) fn missing_extension(text: &str) -> Option<String> {
    if !text.contains("Missing Extension Error") && !text.contains("requires the extension") {
        return None;
    }
    let after = text.split("INSTALL ").nth(1).or_else(|| text.split("requires the extension ").nth(1))?;
    let name: String = after.chars().take_while(|c| c.is_ascii_alphanumeric() || *c == '_').collect();
    (!name.is_empty()).then_some(name)
}

/// The error in DuckDB's words, with what to try
fn words(e: &DkErr, conn: &Conn) -> RunError {
    let text = e.0.clone();
    let file = file_of(conn).map(|p| short(&p)).unwrap_or_default();
    let mut recover = None;
    let (title, hint) = if text.contains("read-only mode") {
        (
            "This connection opens the file read only".to_string(),
            Some(format!("So nothing here writes to {file}. To change it, turn off Read only in the connection's settings. Other programs can't open the file while ypacapy writes to it.")),
        )
    } else if let Some(ext) = missing_extension(&text) {
        recover = Some(Recover::Fix { command: format!("install {ext};\nload {ext};"), label: format!("Install {ext}") });
        let hint = if conn.extensions {
            format!("DuckDB didn't install it on its own here. Run install {ext}; to see why.")
        } else {
            format!("ypacapy never downloads an extension on its own. Run install {ext}; once (the guard asks first), or let this connection install the ones a query needs, in its Advanced tab.")
        };
        (format!("This query needs the {ext} extension"), Some(hint))
    } else if text.contains("Dependency Error") && text.contains("depend on it") {
        (
            title_of(&text),
            Some("An index made with CREATE INDEX, or another table's foreign key, points at this table. DuckDB only adds columns to it while that's there: drop the index (or the other table's key) first.".into()),
        )
    } else {
        (title_of(&text), None)
    };
    RunError { title, message: bare(&text), says: Some(text), hint, recover, ..Default::default() }
}

/// The run's error, in DuckDB's words, with what to try. Messages keeps the lines the run gave before it.
pub(super) fn run_error(e: &DkErr, conn: &Conn, ms: u64, before: &[Note]) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, before, |e| words(e, conn)))
}

/// `run:progress`: DuckDB's estimate for a run's statement, in percent, and the rows it has processed of the rows it
/// expects to
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct Progress<'a> {
    run_id: &'a str,
    read: u64,
    total: u64,
    bytes: u64,
    percent: f64,
}

/// The console's run: the guard, the statements in turn on a connection of the run's own, the row limit written
/// into the one query without a limit, progress, the interrupt on Cancel and the timeout, history
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let schema = req.schema.clone().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let mut run = SqlRun::new(req, Engine::Duckdb, &conn, cx);
    let mut stmts = guard::split(&run.text, Engine::Duckdb);
    // only comments: nothing to send
    if stmts.is_empty() {
        return Err("Nothing to run.".into());
    }
    let first = format!("No limit of its own, so ypacapy added limit {}.", run.row_limit);
    let (adds, notes) = sql_run::plan_limit(&run.c, run.rows.adds(), run.rows.offset(), run.row_limit, "limit", Some(first));
    if adds {
        stmts = vec![sql_run::limited(&run.text, &run.c, run.row_limit, run.rows.offset())];
    }
    if let Some(ask) = run.ask(adds).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let (cap, row_limit) = (if adds { run.row_limit } else { HARD_CAP }, run.row_limit);
    let sent = adds.then(|| stmts.join(";\n"));
    let open = cx.db.open::<DkOpen>(&conn, "");
    let run_on = async |o: &DkOpen, r: &SqlRun<'_>, token, g: &mut Gathered| run_on(o, r, schema.as_deref(), stmts.clone(), cap, token, g).await;
    let then = |_: &Ran<Failed<DkErr>>, _: &mut Gathered| Finish { limit: adds.then_some(row_limit), ..Default::default() };
    Ok(run.execute(sent.as_deref(), Gathered::new(notes), open, run_on, then, |e, _| words(e, &conn)).await)
}

/// A connection of the run's own, in the schema picked in the query line, with progress tracking on
fn session(o: &DkOpen, schema: Option<&str>) -> Result<Connection, DkErr> {
    let c = o.db.session().map_err(DkErr)?;
    c.set_query_progress_tracking(true)?;
    if let Some(s) = schema.filter(|s| *s != "main") {
        c.execute_batch(&format!("set schema = '{}'", s.replace('\'', "''")))?;
    }
    Ok(c)
}

/// The statements in turn, off the async threads; progress to the window meanwhile, the interrupt when Cancel or the
/// timeout stops one
async fn run_on(o: &DkOpen, run: &SqlRun<'_>, schema: Option<&str>, stmts: Vec<String>, cap: usize, token: CancellationToken, g: &mut Gathered) -> Ran<Failed<DkErr>> {
    let c = session(o, schema)?;
    let (progress, interrupt) = (c.progress_handle(), c.interrupt_handle());
    let stop = Arc::new(AtomicBool::new(false));
    let col = std::mem::replace(&mut g.col, Collected::new());
    let notes = std::mem::take(&mut g.notes);
    let mut job = tokio::task::spawn_blocking({
        let stop = stop.clone();
        move || statements(&c, &stmts, cap, &stop, col, notes)
    });
    // their progress every tick while they run
    let ticking = async {
        let mut every = tokio::time::interval(TICK);
        loop {
            every.tick().await;
            let p = progress.query_progress();
            if let Some(percent) = p.percentage() {
                console::emit("run:progress", Progress { run_id: &run.run_id, read: p.rows_processed(), total: p.total_rows_to_process(), bytes: 0, percent });
            }
        }
    };
    let running = async {
        tokio::select! {
            r = &mut job => r,
            _ = ticking => unreachable!("ticking never ends"),
        }
    };
    let (stopped, back) = match race(running, &token, run.timeout_s).await {
        Ok(back) => (None, Some(back)),
        Err(s) => {
            // the flag stops a run between statements; DuckDB checks the interrupt between chunks
            stop.store(true, Ordering::SeqCst);
            interrupt.interrupt();
            (Some(s), tokio::time::timeout(STOP_WAIT, &mut job).await.ok())
        }
    };
    match back {
        Some(Ok((col, notes, res))) => {
            g.col = col;
            g.notes = notes;
            match res {
                // every statement ran, even when the last one ended after the stop: a normal finish
                Ok(true) => Ok(None),
                Err(e) if stopped.is_none() => Err(Failed::Run(e)),
                _ => Ok(stopped),
            }
        }
        Some(Err(e)) if stopped.is_none() => Err(Failed::Run(DkErr(e.to_string()))),
        // not back within the wait, or gone (the thread panicked) after the stop
        _ => Ok(stopped),
    }
}

/// Each statement in turn, until one fails or `stop` is set: what each gave to `col`, its line to `notes`; Ok(false)
/// when `stop` came before the last one. Blocking.
fn statements(c: &Connection, stmts: &[String], cap: usize, stop: &AtomicBool, mut col: Collected, mut notes: Vec<Note>) -> (Collected, Vec<Note>, Result<bool, DkErr>) {
    col.mark = console::start();
    for sql in stmts {
        if stop.load(Ordering::Relaxed) {
            return (col, notes, Ok(false));
        }
        let kind = guard::classify(sql, Engine::Duckdb);
        let what = match one(c, sql, cap, kind.last_is_query) {
            Ok(Answer::Rows(set)) => {
                col.finish_set(set);
                continue;
            }
            Ok(Answer::Count(n)) if kind.kinds.contains(&guard::Kind::CopyTo) => {
                notes.push(Note::new(NoteKind::Info, format!("{} copied", console::count(n as usize, "row"))));
                Outcome::Done
            }
            Ok(Answer::Count(n)) => Outcome::Affected(n),
            Ok(Answer::Done) => Outcome::Done,
            Err(e) => return (col, notes, Err(e)),
        };
        notes.push(Note::new(NoteKind::Info, what.message()));
        col.finish(what);
    }
    (col, notes, Ok(true))
}

/// One statement, read to its end or to `cap` rows. `query`: the guard reads it as one, so its rows are shown even
/// when they look like a write's count.
fn one(c: &Connection, sql: &str, cap: usize, query: bool) -> Result<Answer, DkErr> {
    let mut st = c.prepare(sql)?;
    let types: Vec<String> = (0..st.column_count()).map(|i| values::type_name(&st.column_logical_type(i))).collect();
    let stream = st.stream_arrow([])?;
    let schema = stream.get_schema();
    let names: Vec<String> = schema.fields().iter().map(|f| f.name().clone()).collect();
    let mut set = ResultSet { columns: names.iter().zip(&types).map(|(n, t)| ColMeta::new(n.clone(), t.clone())).collect(), ..Default::default() };
    for b in stream {
        let b = b?;
        if set.rows.len() >= cap {
            if b.num_rows() > 0 {
                set.truncated = true;
                break;
            }
            continue;
        }
        let room = cap - set.rows.len();
        values::rows_into(&b, room, &mut set.rows);
        if b.num_rows() > room {
            set.truncated = true;
            break;
        }
    }
    if !query {
        match (names.as_slice(), types.as_slice()) {
            // a write: DuckDB answers with the rows it changed; DDL with the same column and no row
            ([n], [t]) if n == "Count" && t == "bigint" => {
                return Ok(match set.rows.first().and_then(|r| r.first().cloned().flatten()).and_then(|v| v.parse().ok()) {
                    Some(n) => Answer::Count(n),
                    None => Answer::Done,
                })
            }
            // SET, ATTACH, INSTALL …
            ([n], [t]) if n == "Success" && t == "boolean" && set.rows.is_empty() => return Ok(Answer::Done),
            _ => {}
        }
    }
    Ok(Answer::Rows(set))
}

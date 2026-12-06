//! The console's run: the guard, each statement in turn on a connection of the run's own, the row limit written into
//! the text, DuckDB's progress estimate while a statement runs, Cancel and the timeout as an interrupt, history.

use std::sync::atomic::{AtomicBool, Ordering};

use ::duckdb::Connection;

use super::super::run_log::Outcome;
use super::super::sql_run::{self, Failed, Gathered, Ran};
use super::*;

/// How long a run waits for DuckDB to stop after the interrupt before it reports the stop anyway
const STOP_WAIT: Duration = Duration::from_secs(3);

/// What went wrong, in DuckDB's words ("Catalog Error: Table with name x does not exist!")
#[derive(Debug)]
pub(in crate::db) struct DkErr(pub String);

impl DkErr {
    pub(in crate::db) fn text(&self) -> String {
        self.0.clone()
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

/// The run's error, in DuckDB's words, with what to try. Messages keeps the lines the run gave before it.
pub(super) fn run_error(e: &DkErr, conn: &Conn, ms: u64, before: &[Note]) -> RunOutcome {
    let text = e.0.clone();
    let mut messages = before.to_vec();
    messages.push(Note::new(NoteKind::Err, text.clone()));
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
    RunOutcome::Error(RunError { title, message: bare(&text), says: Some(text), hint, ms, recover, messages })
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
    if stmts.iter().all(|s| s.trim().is_empty()) {
        return Err("Nothing to run.".into());
    }
    let adds = sql_run::adds_limit(run.rows.adds(), &run.c, run.row_limit);
    let mut notes = vec![];
    if adds {
        let offset = run.rows.offset();
        stmts = vec![sql_run::limited(&run.text, &run.c, run.row_limit, offset)];
        notes.push(Note::new(
            NoteKind::Note,
            if offset == 0 {
                format!("No limit of its own, so ypacapy added limit {}.", run.row_limit)
            } else {
                format!("Page {}: ypacapy ran it again with offset {offset}, limit {}.", offset as usize / run.row_limit + 1, run.row_limit)
            },
        ));
    } else {
        notes.extend(sql_run::as_written(run.rows.adds(), &run.c, "limit"));
    }
    if let Some(ask) = run.ask(adds).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let (token, running) = run.start();
    let mut g: Gathered = Gathered::new(notes);
    let open = cx.db.duckdb(&conn).await;
    let cap = if adds { run.row_limit } else { HARD_CAP };
    let ran = match &open {
        Ok(o) => run_on(o, &run, schema.as_deref(), stmts.clone(), cap, token, &mut g).await.map_err(Failed::Run),
        Err(m) => Err(Failed::Connect { message: m.clone(), lost: false }),
    };
    drop(running);
    let f = Finish { limit: adds.then_some(run.row_limit), server: open.ok().map(|o| o.server.clone()), ..Default::default() };
    let sent = adds.then(|| stmts.join(";\n"));
    Ok(run.finish(sent.as_deref(), ran, g, f, DkErr::text, |e, ms, before| run_error(e, &conn, ms, before)).await)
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
async fn run_on(o: &DkOpen, run: &SqlRun<'_>, schema: Option<&str>, stmts: Vec<String>, cap: usize, token: CancellationToken, g: &mut Gathered) -> Ran<DkErr> {
    let c = session(o, schema)?;
    let (progress, interrupt) = (c.progress_handle(), c.interrupt_handle());
    let stop = Arc::new(AtomicBool::new(false));
    let col = std::mem::replace(&mut g.col, Collected::new());
    let notes = std::mem::take(&mut g.notes);
    let job = tokio::task::spawn_blocking({
        let stop = stop.clone();
        move || statements(&c, &stmts, cap, &stop, col, notes)
    });
    tokio::pin!(job);
    let sleep = async {
        match run.timeout_s {
            0 => std::future::pending::<()>().await,
            s => tokio::time::sleep(Duration::from_secs(s)).await,
        }
    };
    tokio::pin!(sleep);
    let mut tick = tokio::time::interval(Duration::from_millis(100));
    let timeout = loop {
        tokio::select! {
            r = &mut job => {
                let (col, notes, res) = r.map_err(|e| DkErr(e.to_string()))?;
                g.col = col;
                g.notes = notes;
                return res.map(|_| None);
            }
            _ = token.cancelled() => break false,
            _ = &mut sleep => break true,
            _ = tick.tick() => {
                let p = progress.query_progress();
                if let Some(percent) = p.percentage() {
                    console::emit("run:progress", Progress { run_id: &run.run_id, read: p.rows_processed(), total: p.total_rows_to_process(), bytes: 0, percent });
                }
            }
        }
    };
    // DuckDB checks the interrupt between chunks; the flag stops a run between statements
    stop.store(true, Ordering::Relaxed);
    interrupt.interrupt();
    if let Ok(Ok((col, notes, _))) = tokio::time::timeout(STOP_WAIT, &mut job).await {
        g.col = col;
        g.notes = notes;
    }
    Ok(Some(timeout))
}

/// Each statement in turn, until one fails or `stop` is set: what each gave to `col`, its line to `notes`. Blocking.
fn statements(c: &Connection, stmts: &[String], cap: usize, stop: &AtomicBool, mut col: Collected, mut notes: Vec<Note>) -> (Collected, Vec<Note>, Result<(), DkErr>) {
    col.mark = console::start();
    for sql in stmts {
        if stop.load(Ordering::Relaxed) {
            break;
        }
        let kind = guard::classify(sql, Engine::Duckdb);
        let what = match one(c, sql, cap, kind.last_is_query) {
            Ok(Answer::Rows(set)) => {
                col.finish_set(set);
                continue;
            }
            Ok(Answer::Count(n)) if kind.kinds.contains(&guard::COPY_TO) => {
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
    (col, notes, Ok(()))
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

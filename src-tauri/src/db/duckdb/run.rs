//! The console's run: the guard, each statement in turn on a session of the run's own in the helper, the row limit
//! written into the text, DuckDB's progress estimate while a statement runs, Cancel and the timeout as an interrupt,
//! history. A helper that quits mid-run ends it as DuckDB stopped, with Reconnect.

use std::sync::atomic::{AtomicBool, Ordering};

use super::super::outcome::ProgressEvent;
use super::super::sql_run::{self, Answer, Failed, Gathered, Ran, ServerErr};
use super::*;

/// How long a run waits for DuckDB to stop after the interrupt before it reports the stop anyway
const STOP_WAIT: Duration = Duration::from_secs(3);
/// How often the window gets a running statement's progress
const TICK: Duration = Duration::from_millis(100);

/// What went wrong, in DuckDB's words ("Catalog Error: Table with name x does not exist!")
#[derive(Debug)]
pub(in crate::db) struct DkErr(pub String);

impl DkErr {
    /// The helper quit (a crash, or it was stopped): the connection is gone with it
    pub(super) fn lost(&self) -> bool {
        self.0.starts_with(DUCKDB_QUIT)
    }
}

/// Every error is DuckDB's own, or the helper quitting, which `words` tells as a lost connection
impl ServerErr for DkErr {
    fn text(&self) -> String {
        self.0.clone()
    }
    fn said(&self) -> Vec<String> {
        vec![self.0.clone()]
    }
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
    if e.lost() {
        // lost, so the run's end drops the connection and the next use starts a fresh helper
        let hint =
            "The DuckDB driver quit while this query ran. ypacapy is fine and the query is still in the editor. Nothing this query changed was committed.";
        let mut out = RunError::connection_lost(conn, text.clone(), hint.into(), 0);
        out.title = "DuckDB stopped".into();
        out.says = Some(text);
        return out;
    }
    let file = file_of(conn).map(|p| short(&p)).unwrap_or_default();
    // the title: its message, without the closing ! or .
    let mut out = RunError::said(bare(&text), text.clone(), &['!', '.']);
    if text.contains("read-only mode") {
        out.title = "This connection opens the file read only".to_string();
        out.hint = Some(format!("So nothing here writes to {file}. To change it, turn off Read only in the connection's settings. Other programs can't open the file while ypacapy writes to it."));
    } else if let Some(ext) = missing_extension(&text) {
        out.recover = Some(Recover::Fix { command: format!("install {ext};\nload {ext};"), label: format!("Install {ext}") });
        out.hint = Some(if conn.extensions {
            format!("DuckDB didn't install it on its own here. Run install {ext}; to see why.")
        } else {
            format!("ypacapy never downloads an extension on its own. Run install {ext}; once (the guard asks first), or let this connection install the ones a query needs, in its Advanced tab.")
        });
        out.title = format!("This query needs the {ext} extension");
    } else if text.contains("Dependency Error") && text.contains("depend on it") {
        out.hint = Some("An index made with CREATE INDEX, or another table's foreign key, points at this table. DuckDB only adds columns to it while that's there: drop the index (or the other table's key) first.".into());
    }
    out
}

/// The run's error, in DuckDB's words, with what to try. Messages keeps the lines the run gave before it.
pub(super) fn run_error(e: &DkErr, conn: &Conn, ms: u64, before: &[Note]) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, before, |e| words(e, conn)))
}

/// The console's run: the guard, the statements in turn on a connection of the run's own, the row limit written
/// into the one query without a limit, progress, the interrupt on Cancel and the timeout, history
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let run = SqlRun::new(req, Engine::Duckdb, &conn, cx)?;
    let mut stmts = guard::split(&run.text, Engine::Duckdb);
    let first = format!("No limit of its own, so ypacapy added limit {}.", run.row_limit);
    let (limit, notes) = (run.limit(), run.limit_notes("limit", Some(first)));
    if run.adds {
        stmts = vec![sql_run::limited(&run.text, &run.c, run.row_limit, run.rows.offset())];
    }
    let cap = limit.unwrap_or(HARD_CAP);
    let sent = run.adds.then(|| stmts.join(";\n"));
    let run_on = async |o: &DkOpen, r: &SqlRun<'_>, token, g: &mut Gathered| run_on(o, r, stmts.clone(), cap, token, g).await;
    let then = |_: &Ran<Failed<DkErr>>, _: &mut Gathered| Finish { limit, ..Default::default() };
    run.execute(sent.as_deref(), Gathered::new(notes), "", run_on, then, |e, _| words(e, &conn)).await
}

/// A session of the run's own, in the schema picked in the query line, with progress tracking on
async fn session(o: &DkOpen, schema: Option<&str>) -> Result<u64, DkErr> {
    let schema = schema.filter(|s| *s != "main").map(String::from);
    match o.db.call(Op::Session { schema, progress: true }).await.map_err(DkErr)? {
        Reply::Session { sid } => Ok(sid),
        _ => Err(DkErr(unexpected())),
    }
}

/// The statements in turn; progress to the window meanwhile, the interrupt when Cancel or the timeout stops one. The
/// session closes after, once the helper is done with what it still runs.
async fn run_on(o: &DkOpen, run: &SqlRun<'_>, stmts: Vec<String>, cap: usize, token: CancellationToken, g: &mut Gathered) -> Ran<Failed<DkErr>> {
    let sid = session(o, run.schema.as_deref()).await?;
    let stop = AtomicBool::new(false);
    let job = statements(&o.db, sid, &stmts, cap, &stop, g);
    // their progress every tick while they run
    let ticking = async {
        let mut every = tokio::time::interval(TICK);
        loop {
            every.tick().await;
            if let Ok(Reply::Progress { percent: Some(percent), rows, total }) = o.db.call(Op::Progress { sid }).await {
                // `run:progress`: DuckDB's estimate in percent, and the rows processed of the rows it expects to
                ProgressEvent { run_id: &run.run_id, read: rows, total, bytes: 0, percent: Some(percent) }.emit();
            }
        }
    };
    let running = async {
        tokio::pin!(job);
        tokio::select! {
            r = &mut job => r,
            _ = ticking => unreachable!("ticking never ends"),
        }
    };
    // the flag stops a run between statements; DuckDB checks the interrupt between chunks. The helper answers an
    // interrupt at once; one that doesn't still gets its STOP_WAIT.
    let interrupt = || async move {
        let _ = tokio::time::timeout(STOP_WAIT, o.db.call(Op::Interrupt { sid })).await;
        ((), Some(STOP_WAIT))
    };
    let out = match sql_run::stop_blocking(running, &stop, &token, run.timeout_s, interrupt).await {
        Ok(Ok(_)) => Ok(None),
        Ok(Err(e)) => Err(Failed::Run(e)),
        // every statement ran, even when the last one ended after the stop: a normal finish
        Err((_, (), Some(Ok(true)))) => Ok(None),
        // not back within the wait, or failed (the interrupt's own error) after the stop
        Err((stopped, (), _)) => Ok(Some(stopped)),
    };
    o.db.tell(Op::Close { sid });
    out
}

/// Each statement in turn, until one fails or `stop` is set: what each gave to `g.col`, its line to `g.notes`;
/// Ok(false) when `stop` came before the last one
async fn statements(db: &Db, sid: u64, stmts: &[String], cap: usize, stop: &AtomicBool, g: &mut Gathered) -> Result<bool, DkErr> {
    for sql in stmts {
        if stop.load(Ordering::Relaxed) {
            return Ok(false);
        }
        let kind = guard::classify(sql, Engine::Duckdb);
        let answer = match one(db, sid, sql, cap, kind.last_is_query).await? {
            // a COPY … TO counts the rows it wrote
            Answer::Count(n) if kind.kinds.contains(&guard::Kind::CopyTo) => {
                g.notes.push(Note::new(NoteKind::Info, format!("{} copied", console::count(n as usize, "row"))));
                Answer::Done(None)
            }
            a => a,
        };
        g.answer(answer);
    }
    Ok(true)
}

/// One statement, read to its end or to `cap` rows (the helper cuts it there). `query`: the guard reads it as one, so
/// its rows are shown even when they look like a write's count. A write answers with the rows it changed (or a COPY
/// wrote), as DuckDB counts them in its Count column; CREATE, SET, ATTACH, INSTALL … with nothing to count.
async fn one(db: &Db, sid: u64, sql: &str, cap: usize, query: bool) -> Result<Answer, DkErr> {
    let Reply::Table { columns, rows, truncated } = db.call(Op::Query { sid, sql: sql.to_string(), cap }).await.map_err(DkErr)? else {
        return Err(DkErr(unexpected()));
    };
    let set = ResultSet { columns: columns.iter().map(|c| ColMeta::new(c.name.clone(), c.ty.clone())).collect(), rows, truncated, ..Default::default() };
    if !query {
        match columns.as_slice() {
            // a write: DuckDB answers with the rows it changed; DDL with the same column and no row
            [c] if c.name == "Count" && c.ty == "bigint" => {
                return Ok(match first(&set.rows).parse().ok() {
                    Some(n) => Answer::Count(n),
                    None => Answer::Done(None),
                })
            }
            // SET, ATTACH, INSTALL …
            [c] if c.name == "Success" && c.ty == "boolean" && set.rows.is_empty() => return Ok(Answer::Done(None)),
            _ => {}
        }
    }
    Ok(Answer::Rows(set))
}

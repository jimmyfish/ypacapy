//! The console's run on a sqlx pool: the statement stream, the server asked to stop on Cancel, and errors in
//! the engine's words

use super::*;
use crate::db::sql_run::{self, Failed, Fault, Gathered, Ran, RunErr};
use crate::db::supabase::{PooledRun, TxPooler, TxSent};
use crate::text_pos;

/// How a pool's runs reach the server's session behind their connection, chosen once when the Open is made
pub(in crate::db) enum Backend {
    /// each connection keeps its own session while it's open: Cancel asks the server to stop the statement on it, by
    /// the session id the run read first (the dialect's Cancel; None: the engine has no way to, as SQLite)
    Pinned { cancel: Option<&'static Cancel> },
    /// Supabase's Transaction pooler (Conn::tx_pooler): the session behind a connection changes from run to run, so
    /// there's none to ask to stop, and the tab's schema goes in the run's own text (TxPooler)
    Pooled(TxPooler),
}

impl Backend {
    /// The way `conn` goes in, on the dialect `d` its server speaks
    pub fn of(conn: &Conn, d: &'static Dialect) -> Backend {
        if conn.tx_pooler() {
            Backend::Pooled(TxPooler::default())
        } else {
            Backend::Pinned { cancel: d.cancel.as_ref() }
        }
    }
}

#[cfg(test)]
pub(in crate::db) enum Exec {
    Done(Collected),
    Cancelled { timeout: bool },
}

/// `execute_into` with a Gathered of its own, for the tests
#[cfg(test)]
pub(in crate::db) async fn execute(
    open: &Open,
    schema: Option<&str>,
    sql: &str,
    cap: usize,
    token: CancellationToken,
    timeout_s: u64,
) -> Result<Exec, sqlx::Error> {
    let mut g = Gathered::new(vec![]);
    let c = crate::guard::classify(sql, open.dialect.engine);
    Ok(match execute_into(open, schema, sql, cap, one_read(&c), token, timeout_s, &mut g).await? {
        Some(stop) => Exec::Cancelled { timeout: stop.timed_out() },
        None => Exec::Done(g.col),
    })
}

/// Runs the SQL on one pooled connection. Cancel and the statement timeout drop the run, close that
/// connection and ask the server to stop the statement (PostgreSQL pg_cancel_backend, MySQL KILL QUERY,
/// CockroachDB CANCEL QUERIES for the session: it has no pg_cancel_backend).
/// `g.col` gets each statement as the server finishes it, kept outside the run so a cancelled run still tells what had
/// finished.
/// Supabase's Transaction pooler (Backend::Pooled): the run is the pooler's (`g.own`, from TxPooler::start, which the
/// run's error reads too); the tab's schema is set in the run's own text (TxSent::wrap), its SET kept out of
/// `g.col`; there's no session id to ask for, since the backend behind the pooler changes, so Cancel and the timeout
/// only close the connection.
/// `cap`: the rows a set keeps. `stop_at_cap` (one_read): the run is one statement that only reads, so a set past `cap`
/// ends it there; any other run reads every set to its end, keeping `cap` rows of each, so the statements after it and
/// a commit run as written and the run tells honestly how they went.
/// A run that leaves a transaction open (begin with no commit) has its connection closed, which rolls it back, and a
/// note says so: the pool hands that connection to whatever asks next, which would end the person's transaction for
/// them or carry on inside it.
#[allow(clippy::too_many_arguments)]
pub(in crate::db) async fn execute_into(
    open: &Open,
    schema: Option<&str>,
    sql: &str,
    cap: usize,
    stop_at_cap: bool,
    token: CancellationToken,
    timeout_s: u64,
    g: &mut Gathered<Option<TxSent>>,
) -> Ran<sqlx::Error> {
    let d = open.dialect;
    // PostgreSQL and CockroachDB run in the schema picked for the tab
    let pg_schema = schema.filter(|s| open.pool.pg() && !s.is_empty());
    let (cancel, pooler) = match &open.backend {
        Backend::Pinned { cancel } => (*cancel, None),
        Backend::Pooled(t) => (None, Some(t)),
    };
    g.own = pooler.map(|t| t.start(schema));
    let Gathered { col: c, own: tx, notes } = g;
    let setup = cancel.map(|cancel| match pg_schema {
        Some(s) => format!("set search_path to {}; {}", quote_ident(d.engine, s), cancel.session_id),
        None => cancel.session_id.to_string(),
    });
    let sent = tx.as_ref().map_or_else(|| sql.to_string(), |t| t.wrap(sql));
    // res: whether the timeout (true) or Cancel stopped it
    let (res, pid) = on_pool!(&open.pool, p => {
        // the wait for a pool slot and the setup race Cancel and the timeout too: Stop pressed while every
        // connection is busy ends the run now, not when connect_wait runs out
        let ready = async {
            let mut pc = p.acquire().await?;
            let pid = match &setup {
                Some(s) => console::again("Connect", console::sent(s.as_str()).run(pc.rows(s), rows_text, err_text)).await?.first().and_then(|r| r.cells().into_iter().next().flatten()),
                None => None,
            };
            Ok::<_, sqlx::Error>((pc, pid))
        };
        let (mut pc, pid) = match race(ready, &token, timeout_s).await {
            Ok(r) => r?,
            // nothing ran yet: no session to cancel on the server
            Err(stop) => return Ok(Some(stop)),
        };
        c.mark = console::start();
        let outcome = {
            let fut = async {
                let mut stream = pc.stream(&sent);
                let mut cur: Option<ResultSet> = None;
                let mut cut = false;
                while let Some(item) = stream.try_next().await? {
                    match item {
                        // the lead SET's, on the pooler: not one of the person's statements
                        Either::Left(_) if tx.as_mut().is_some_and(|t| t.lead_ends(&mut c.mark)) => {}
                        Either::Left(done) => match cur.take() {
                            Some(set) => c.finish_set(set),
                            None => c.finish(Outcome::Affected(done.affected())),
                        },
                        Either::Right(row) => {
                            let set = cur.get_or_insert_with(|| ResultSet::from_row(&row));
                            if set.rows.len() >= cap {
                                set.truncated = true;
                                if stop_at_cap {
                                    cut = true;
                                    break;
                                }
                                // the rest of this set is read and dropped: what comes after it has to run
                                continue;
                            }
                            set.rows.push(row.cells());
                        }
                    }
                }
                drop(stream);
                if let Some(set) = cur.take() {
                    c.finish_set(set);
                }
                Ok::<_, sqlx::Error>(cut)
            };
            race(fut, &token, timeout_s).await
        };
        match outcome {
            Ok(Ok(cut)) => {
                // rows left unread on the wire: do not hand this connection to the next run
                if cut {
                    pc.close_on_drop();
                } else {
                    // a transaction the run left open: closed, so nothing else on the pool commits or rolls it back.
                    // A check that fails or hangs closes it too, without the note: the run itself went through.
                    match tokio::time::timeout(BEAT_WAIT, pc.left_open()).await {
                        Ok(Ok(false)) => {}
                        Ok(Ok(true)) => {
                            pc.close_on_drop();
                            notes.push(Note::new(NoteKind::Note, LEFT_OPEN));
                        }
                        _ => pc.close_on_drop(),
                    }
                }
                (Ok(None), None)
            }
            // a failed statement can leave the session in a transaction (an explicit begin, or CockroachDB's
            // 40001 inside one): closing the connection ends it, so the next run starts clean
            Ok(Err(e)) => {
                pc.close_on_drop();
                (Err(e), None)
            }
            Err(stop) => {
                pc.close_on_drop();
                (Ok(Some(stop)), pid)
            }
        }
    });
    if let Some(t) = tx.as_ref() {
        t.log_lead().await;
    }
    if let Some(stop) = pid.as_deref().zip(cancel).and_then(|(p, cancel)| (cancel.stop)(p.trim())) {
        let _ = console::again("Cancel", console::sent(stop.as_str()).flag(Flag::Cancel).run(fetch_raw(&open.pool, &stop), console::ok, err_text)).await;
    }
    let res = res?;
    if let Some(t) = pooler.filter(|_| res.is_none()) {
        t.after(sql);
    }
    if res.is_none() && open.pool.pg() {
        pg_types::name(&open.pool, &mut c.sets).await;
    }
    Ok(res)
}

/// The note for a run that left its transaction open
pub(in crate::db) const LEFT_OPEN: &str = "The run left a transaction open, so ypacapy rolled it back. Begin and commit have to be in the same run.";

/// Whether a set past the row cap may end the run (execute_into's `stop_at_cap`): it's one statement and the guard
/// read no write in it. Anything else reads to the end, so a write after the set, or the set's own (delete … returning),
/// isn't cut off.
pub(in crate::db) fn one_read(c: &crate::guard::Classified) -> bool {
    c.count == 1 && c.kinds.is_empty() && !c.unreadable
}

/// What stops the statement on the session `id`, on the engine's dialect (see Cancel::stop)
#[cfg(test)]
pub(in crate::db) fn cancel_sql(engine: Engine, id: &str) -> Option<String> {
    (Dialect::of(engine)?.cancel.as_ref()?.stop)(id)
}

/// psql's LINE n: … and the caret under the position the server reported (1-based, in characters).
pub(in crate::db) fn pg_position(sql: &str, pos: usize) -> (usize, String) {
    let (line, col) = text_pos::line_col(sql, text_pos::char_offset(sql, pos.saturating_sub(1)));
    let line_no = line + 1;
    let line = sql.lines().nth(line).unwrap_or("");
    let lead = format!("LINE {line_no}: ");
    (line_no, format!("{lead}{line}\n{}^", " ".repeat(lead.len() + col)))
}

/// sqlx's errors: a lost connection, the server's error (by the type its driver gives), anything else on the way
impl RunErr for sqlx::Error {
    type Server = dyn sqlx::error::DatabaseError;
    fn text(&self) -> String {
        err_text(self)
    }
    fn fault(&self) -> Fault<&Self::Server> {
        match self {
            e if is_lost(e) => Fault::Lost(err_text(e)),
            sqlx::Error::Database(db) => Fault::Server(&**db),
            e => Fault::Other(err_text(e)),
        }
    }
    /// the server's words are in the error's `says`
    fn said(&self) -> Vec<String> {
        vec![]
    }
}

/// The error's own type says which server wrote it: psql's, mysql's or sqlite3's words for it. `tx`: a run on
/// Supabase's Transaction pooler, whose position counts the SET sent before `sql` and whose missing table is worded
/// for it (PooledRun::word).
fn words(db: &(dyn sqlx::error::DatabaseError + 'static), sql: &str, d: &Dialect, tx: Option<&PooledRun>) -> RunError {
    let mut hint = None;
    // where in `sql` it stopped; None when it was in the SET before it
    let mut at = None;
    let says = if let Some(pg) = db.try_downcast_ref::<PgDatabaseError>() {
        Some({
            let sev = format!("{:?}", pg.severity()).to_uppercase();
            let mut out = format!("{sev}:  {}", pg.message());
            let lead = tx.map_or(0, |t| t.sent.lead_len());
            if let Some(pos) = pg.position().and_then(|p| match p {
                PgErrorPosition::Original(pos) => pos.checked_sub(lead).filter(|p| *p > 0),
                _ => None,
            }) {
                at = Some(pos);
                let (line, text) = pg_position(sql, pos);
                out += &format!("\n{text}");
                hint = Some(format!("{} stopped at line {line}.", d.engine.label()));
            }
            if let Some(d) = pg.detail() {
                out += &format!("\nDETAIL:  {d}");
            }
            if let Some(h) = pg.hint() {
                out += &format!("\nHINT:  {h}");
            }
            out
        })
    } else if let Some(my) = db.try_downcast_ref::<MySqlDatabaseError>() {
        Some(format!("ERROR {} ({}): {}", my.number(), my.code().unwrap_or("HY000"), my.message()))
    } else {
        db.try_downcast_ref::<SqliteError>().map(|_| format!("Error: {}", db.message()))
    };
    let mut out = RunError {
        title: capitalise(db.message().lines().next().unwrap_or("")),
        says,
        message: db.message().to_string(),
        hint,
        at: at.map(|p| p - 1),
        ..Default::default()
    };
    if d.retry.is_some() && db.code().as_deref() == d.retry {
        crdb::retry(&mut out);
    }
    if let Some(t) = tx.filter(|_| db.code().as_deref() == Some(UNDEFINED_TABLE)) {
        t.word(&mut out, db.message(), at);
    }
    out
}

/// PostgreSQL's SQLSTATE for a table that isn't there
const UNDEFINED_TABLE: &str = "42P01";

/// A run's or a save's error on a sqlx pool, in the words of the engine's dialect `d`; `sql`: what ran, for the
/// position it stopped at
pub(in crate::db) fn run_error(e: &sqlx::Error, sql: &str, d: &Dialect, conn: &Conn, ms: u64) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, &[], |e| words(e, sql, d, None)))
}

/// A run on a sqlx pool (PostgreSQL, MySQL, SQLite, CockroachDB): the row limit written into the text, one statement
/// stream, the server asked to stop the statement on Cancel
pub(in crate::db) async fn sqlx_run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let d = Dialect::of_conn(&conn)?;
    let schema = req.schema.clone();
    let mut run = SqlRun::new(req, conn.engine, &conn, cx)?;
    let limit = run.limit();
    let sql = if run.adds { sql_run::limited(&run.text, &run.c, run.row_limit, run.rows.offset()) } else { run.text.clone() };
    // whether the last statement is a query: the guard's reading alone, not the sets it gave
    run.last_is_query = Some(run.c.last_is_query);
    let database = run.database.clone();
    let typed = run.text.clone();
    let stop_at_cap = one_read(&run.c);
    // Gathered's own: the run on Supabase's Transaction pooler (its lead SET, an earlier run's), made as it starts
    let run_on = async |o: &Open, r: &SqlRun<'_>, token, g: &mut Gathered<Option<TxSent>>| {
        execute_into(o, schema.as_deref(), &sql, limit.unwrap_or(HARD_CAP), stop_at_cap, token, r.timeout_s, g).await.map_err(|e| failed(&o.pool, e))
    };
    let then = |ran: &Ran<Failed<sqlx::Error>>, g: &mut Gathered<Option<TxSent>>| {
        // Messages: what each statement did, as the server counted it (an error keeps none, as before), then the
        // run's own notes (a transaction it left open)
        if ran.is_ok() {
            g.notes.splice(0..0, infos(g.col.messages()));
        }
        Finish { limit, ..Default::default() }
    };
    let word = |e: &(dyn sqlx::error::DatabaseError + 'static), tx: &Option<TxSent>| {
        let pooled = tx.as_ref().map(|sent| PooledRun { sent, schema: schema.as_deref(), typed: &typed });
        words(e, &sql, d, pooled.as_ref())
    };
    run.execute(Some(sql.as_str()), Gathered::new(vec![]), &database, run_on, then, word).await
}

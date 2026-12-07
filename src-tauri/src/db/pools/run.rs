//! The console's run on a sqlx pool: the statement stream, the server asked to stop on Cancel, and errors in
//! the engine's words

use super::*;
use crate::db::sql_run::{self, Failed, Fault, Gathered, Ran, RunErr};

#[cfg(test)]
pub(in crate::db) enum Exec {
    Done(Collected),
    Cancelled { timeout: bool },
}

/// `execute_into` with a Collected of its own, for the tests
#[cfg(test)]
pub(in crate::db) async fn execute(open: &Open, schema: Option<&str>, sql: &str, cap: usize, token: CancellationToken, timeout_s: u64) -> Result<Exec, sqlx::Error> {
    let mut c = Collected::new();
    Ok(match execute_into(open, schema, sql, cap, token, timeout_s, &mut c).await? {
        Some(timeout) => Exec::Cancelled { timeout },
        None => Exec::Done(c),
    })
}

/// Runs the SQL on one pooled connection. Cancel and the statement timeout drop the run, close that
/// connection and ask the server to stop the statement (PostgreSQL pg_cancel_backend, MySQL KILL QUERY,
/// CockroachDB CANCEL QUERIES for the session: it has no pg_cancel_backend).
/// `c` gets each statement as the server finishes it, kept outside the run so a cancelled run still tells what had
/// finished.
pub(in crate::db) async fn execute_into(open: &Open, schema: Option<&str>, sql: &str, cap: usize, token: CancellationToken, timeout_s: u64, c: &mut Collected) -> Ran<sqlx::Error> {
    let d = open.pool.dialect();
    // PostgreSQL and CockroachDB run in the schema picked for the tab
    let setup = d.session_id.map(|id| match schema.filter(|s| open.pool.kind().pg() && !s.is_empty()) {
        Some(s) => format!("set search_path to {}; {id}", quote_ident(d.engine, s)),
        None => id.to_string(),
    });
    // res: whether the timeout (true) or Cancel stopped it
    let (res, pid) = on_pool!(&open.pool, p => {
        let mut pc = p.acquire().await?;
        let pid = match &setup {
            Some(s) => console::again("Connect", console::sent(s.as_str()).run(pc.rows(s), rows_text, err_text)).await?.first().and_then(|r| r.cells().into_iter().next().flatten()),
            None => None,
        };
        c.mark = console::start();
        let outcome = {
            let fut = async {
                let mut stream = pc.stream(sql);
                let mut cur: Option<ResultSet> = None;
                let mut cut = false;
                while let Some(item) = stream.try_next().await? {
                    match item {
                        Either::Left(done) => match cur.take() {
                            Some(set) => c.finish_set(set),
                            None => c.finish(Outcome::Affected(done.affected())),
                        },
                        Either::Right(row) => {
                            let set = cur.get_or_insert_with(|| ResultSet::from_row(&row));
                            if set.rows.len() >= cap {
                                set.truncated = true;
                                cut = true;
                                break;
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
                }
                (Ok(None), None)
            }
            // a failed statement can leave the session in a transaction (an explicit begin, or CockroachDB's
            // 40001 inside one): closing the connection ends it, so the next run starts clean
            Ok(Err(e)) => {
                pc.close_on_drop();
                (Err(e), None)
            }
            Err(timeout) => {
                pc.close_on_drop();
                (Ok(Some(timeout)), pid)
            }
        }
    });
    if let Some(stop) = pid.as_deref().and_then(|p| (d.cancel)(p.trim())) {
        let _ = console::again("Cancel", console::sent(stop.as_str()).flag(Flag::Cancel).run(fetch_raw(&open.pool, &stop), console::ok, err_text)).await;
    }
    let res = res?;
    if res.is_none() && open.pool.kind().pg() {
        pg_types::name(&open.pool, &mut c.sets).await;
    }
    Ok(res)
}

/// What stops the statement on the session `id`, on the engine's dialect (see Dialect::cancel)
#[cfg(test)]
pub(in crate::db) fn cancel_sql(kind: Sqlx, id: &str) -> Option<String> {
    (Dialect::of(kind).cancel)(id)
}

/// psql's LINE n: … and the caret under the position the server reported (1-based, in characters).
pub(in crate::db) fn pg_position(sql: &str, pos: usize) -> (usize, String) {
    let before: String = sql.chars().take(pos.saturating_sub(1)).collect();
    let line_no = before.matches('\n').count() + 1;
    let col = before.rsplit('\n').next().map(|l| l.chars().count()).unwrap_or(0);
    let line = sql.lines().nth(line_no - 1).unwrap_or("");
    let lead = format!("LINE {line_no}: ");
    (line_no, format!("{lead}{line}\n{}^", " ".repeat(lead.len() + col)))
}

/// sqlx's errors: a lost connection, the server's error (by the type its driver gives), anything else on the way
impl RunErr for sqlx::Error {
    fn text(&self) -> String {
        err_text(self)
    }
    fn fault(&self) -> Fault {
        match self {
            e if is_lost(e) => Fault::Lost(err_text(e)),
            sqlx::Error::Database(_) => Fault::Server,
            e => Fault::Other(err_text(e)),
        }
    }
    fn lost_hint(conn: &Conn) -> String {
        let where_ = if conn.engine.file_based() { conn.file.clone().unwrap_or_default() } else { format!("{}:{}", host_of(conn), port_of(conn)) };
        format!("{where_} stopped answering while the query ran.")
    }
    /// the server's words are in the error's `says`
    fn said(&self) -> Vec<String> {
        vec![]
    }
}

/// The error's own type says which server wrote it: psql's, mysql's or sqlite3's words for it
fn words(e: &sqlx::Error, sql: &str, conn: &Conn) -> RunError {
    let sqlx::Error::Database(db) = e else { return RunError::default() };
    let d = Dialect::of_conn(conn);
    let mut hint = None;
    let says = if let Some(pg) = db.try_downcast_ref::<PgDatabaseError>() {
        Some({
            let sev = format!("{:?}", pg.severity()).to_uppercase();
            let mut out = format!("{sev}:  {}", pg.message());
            if let Some(PgErrorPosition::Original(pos)) = pg.position() {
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
    let mut out = RunError { title: capitalise(db.message().lines().next().unwrap_or("")), says, message: db.message().to_string(), hint, ..Default::default() };
    if d.retry.is_some() && db.code().as_deref() == d.retry {
        crdb::retry(&mut out);
    }
    out
}

/// A run's or a save's error on a sqlx pool, in the engine's words; `sql`: what ran, for the position it stopped at
pub(in crate::db) fn run_error(e: &sqlx::Error, sql: &str, conn: &Conn, ms: u64) -> RunOutcome {
    RunOutcome::Error(sql_run::error_of(e, conn, ms, &[], |e| words(e, sql, conn)))
}

/// A run on a sqlx pool (PostgreSQL, MySQL, SQLite, CockroachDB): the row limit written into the text, one statement
/// stream, the server asked to stop the statement on Cancel
pub(in crate::db) async fn sqlx_run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let schema = req.schema.clone();
    let mut run = SqlRun::new(req, conn.engine, &conn, cx);
    let adds = sql_run::adds_limit(run.rows.adds(), &run.c, run.row_limit);
    if let Some(ask) = run.ask(adds).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let (sql, limit) = if adds {
        (sql_run::limited(&run.text, &run.c, run.row_limit, run.rows.offset()), Some(run.row_limit))
    } else {
        (run.text.clone(), None)
    };
    // whether the last statement is a query: the guard's reading alone, not the sets it gave
    let last_is_query = Some(run.c.last_is_query);
    let database = run.database.clone();
    let open = cx.db.open::<Open>(&conn, &database);
    let run_on = async |o: &Open, r: &SqlRun<'_>, token, g: &mut Gathered| execute_into(o, schema.as_deref(), &sql, limit.unwrap_or(HARD_CAP), token, r.timeout_s, &mut g.col).await.map_err(Failed::Run);
    let then = |ran: &Ran<Failed<sqlx::Error>>, g: &mut Gathered| {
        // Messages: what each statement did, as the server counted it (an error keeps none, as before)
        if ran.is_ok() {
            g.notes = infos(g.col.messages());
        }
        Finish { limit, last_is_query, ..Default::default() }
    };
    Ok(run.execute(Some(sql.as_str()), Gathered::new(vec![]), open, run_on, then, |e, _| words(e, &sql, &conn)).await)
}

//! The console's run on a sqlx pool: the statement stream, the server asked to stop on Cancel, and errors in
//! the engine's words

use super::*;
use crate::db::sql_run::{self, Failed, Gathered, Ran};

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
    let kind = open.pool.kind();
    // PostgreSQL and CockroachDB run in the schema picked for the tab
    let setup = session_id_sql(kind).map(|id| match schema.filter(|s| kind.pg() && !s.is_empty()) {
        Some(s) => format!("set search_path to {}; {id}", quote_ident(kind.into(), s)),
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
    if let Some(stop) = pid.as_deref().and_then(|p| cancel_sql(open.pool.kind(), p.trim())) {
        let _ = console::again("Cancel", console::sent(stop.as_str()).flag(Flag::Cancel).run(fetch_raw(&open.pool, &stop), console::ok, err_text)).await;
    }
    let res = res?;
    if res.is_none() && open.pool.kind().pg() {
        pg_types::name(&open.pool, &mut c.sets).await;
    }
    Ok(res)
}

/// What execute_into's setup asks for: the id of the run's session, which cancel_sql stops the statement on
pub(in crate::db) fn session_id_sql(kind: Sqlx) -> Option<&'static str> {
    match kind {
        Sqlx::Postgres => Some("select pg_backend_pid()::text"),
        Sqlx::Cockroach => Some(crdb::SESSION_ID),
        Sqlx::Mysql => Some("select cast(connection_id() as char)"),
        // TODO: SQLite has no server to ask; a cancelled run stops at the worker's next row step
        // (sqlite3_interrupt through the raw handle would stop a long single step too).
        Sqlx::Sqlite => None,
    }
}

/// What stops the statement on the session `id` (from session_id_sql), sent on another connection. None when the id
/// isn't the shape the server gives, so nothing but a number or a hex session id is ever written into SQL.
pub(in crate::db) fn cancel_sql(kind: Sqlx, id: &str) -> Option<String> {
    match kind {
        Sqlx::Postgres => id.parse::<i64>().ok().map(|pid| format!("select pg_cancel_backend({pid})")),
        Sqlx::Mysql | Sqlx::Sqlite => id.parse::<i64>().ok().map(|pid| format!("kill query {pid}")),
        Sqlx::Cockroach => crdb::cancel(id),
    }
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

pub(in crate::db) fn run_error(e: &sqlx::Error, engine: Engine, sql: &str, conn: &Conn, ms: u64) -> RunOutcome {
    let lost = matches!(e, sqlx::Error::Io(_) | sqlx::Error::Tls(_) | sqlx::Error::Protocol(_) | sqlx::Error::PoolTimedOut | sqlx::Error::PoolClosed | sqlx::Error::WorkerCrashed);
    if lost {
        let where_ = match engine {
            Engine::Sqlite => conn.file.clone().unwrap_or_default(),
            _ => format!("{}:{}", host_of(conn), port_of(conn)),
        };
        return RunOutcome::Error(RunError::connection_lost(conn, err_text(e), format!("{where_} stopped answering while the query ran."), ms));
    }
    let sqlx::Error::Database(db) = e else {
        return RunOutcome::Error(RunError { title: "The query did not run".into(), message: err_text(e), ms, ..Default::default() });
    };
    let mut hint = None;
    // the error's own type says which server wrote it
    let says = if let Some(pg) = db.try_downcast_ref::<PgDatabaseError>() {
        Some({
            let sev = format!("{:?}", pg.severity()).to_uppercase();
            let mut out = format!("{sev}:  {}", pg.message());
            if let Some(PgErrorPosition::Original(pos)) = pg.position() {
                let (line, text) = pg_position(sql, pos);
                out += &format!("\n{text}");
                hint = Some(format!("{} stopped at line {line}.", engine.label()));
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
    let mut out = RunError { title: capitalise(db.message().lines().next().unwrap_or("")), says, message: db.message().to_string(), hint, ms, ..Default::default() };
    if engine == Engine::Cockroach && db.code().as_deref() == Some(crdb::RETRY) {
        crdb::retry(&mut out);
    }
    RunOutcome::Error(out)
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
    let (token, running) = run.start();
    let mut g: Gathered = Gathered::new(vec![]);
    let (ran, server) = match cx.db.get(&conn, &run.database).await {
        Ok(open) => (execute_into(&open, schema.as_deref(), &sql, limit.unwrap_or(HARD_CAP), token, run.timeout_s, &mut g.col).await, Some(open.server.clone())),
        Err(e) => (Err(e), None),
    };
    drop(running);
    // Messages: what each statement did, as the server counted it
    g.notes = infos(g.col.messages());
    // whether the last statement is a query: the guard's reading alone, not the sets it gave
    let f = Finish { limit, server, last_is_query: Some(run.c.last_is_query), ..Default::default() };
    Ok(run.finish(Some(sql.as_str()), ran.map_err(Failed::Run), g, f, err_text, |e, ms, _| run_error(e, conn.engine, &sql, &conn, ms)).await)
}

//! The console's run on a sqlx pool: the statement stream, the server asked to stop on Cancel, and errors in
//! the engine's words

use super::*;

pub(in crate::db) enum Exec {
    Done(Collected),
    Cancelled { timeout: bool },
}

/// Runs the SQL on one pooled connection. Cancel and the statement timeout drop the run, close that
/// connection and ask the server to stop the statement (PostgreSQL pg_cancel_backend, MySQL KILL QUERY,
/// CockroachDB CANCEL QUERIES for the session: it has no pg_cancel_backend).
pub(in crate::db) async fn execute(open: &Open, schema: Option<&str>, sql: &str, cap: usize, token: CancellationToken, timeout_s: u64) -> Result<Exec, sqlx::Error> {
    let kind = open.pool.kind();
    // PostgreSQL and CockroachDB run in the schema picked for the tab
    let setup = session_id_sql(kind).map(|id| match schema.filter(|s| kind.pg() && !s.is_empty()) {
        Some(s) => format!("set search_path to {}; {id}", quote_ident(kind.into(), s)),
        None => id.to_string(),
    });
    // each statement as the server finishes it, kept outside the run so a cancelled run still tells what had
    // finished; res: whether the timeout (true) or Cancel stopped it
    let mut c = Collected::new();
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
    if console::on() {
        let end = match &res {
            Ok(None) => End::Done,
            Ok(Some(timeout)) => End::Cancelled { timeout: *timeout },
            Err(e) => End::Failed(err_text(e)),
        };
        for l in run_log::entries(open.pool.kind().into(), sql, &c, end) {
            l.send();
        }
    }
    if let Some(stop) = pid.as_deref().and_then(|p| cancel_sql(open.pool.kind(), p.trim())) {
        let _ = console::again("Cancel", console::sent(stop.as_str()).flag(Flag::Cancel).run(fetch_raw(&open.pool, &stop), console::ok, err_text)).await;
    }
    match res? {
        Some(timeout) => Ok(Exec::Cancelled { timeout }),
        None => {
            if open.pool.kind().pg() {
                pg_types::name(&open.pool, &mut c.sets).await;
            }
            Ok(Exec::Done(c))
        }
    }
}

/// What execute's setup asks for: the id of the run's session, which cancel_sql stops the statement on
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
        return RunOutcome::Error(RunError {
            title: format!("Lost the connection to {}", conn.name),
            message: err_text(e),
            hint: Some(format!("{where_} stopped answering while the query ran.")),
            ms,
            recover: Some(Recover::Reconnect),
            ..Default::default()
        });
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
    let Ctx { db: state, settings, guard: guard_state, store } = cx;
    let c = guard::classify(&req.sql, conn.engine);
    let row_limit = req.rows.limit(&conn, settings);
    let adds_limit = sql_run::adds_limit(req.rows.adds(), &c, row_limit);
    if let Some(ask) = guard::check_sql(&c, &conn, settings, req.rows.warns(), adds_limit.then_some(row_limit as u64), req.approval, guard_state).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let (sql, limit) = if adds_limit {
        let offset = match req.rows.offset() {
            0 => String::new(),
            n => format!(" offset {n}"),
        };
        (format!("{}\nlimit {row_limit}{offset}", &req.sql[..c.end]), Some(row_limit))
    } else {
        (req.sql.clone(), None)
    };
    let cap = limit.unwrap_or(HARD_CAP);
    let (token, running) = state.track(&req.run_id);
    let started_at = conns::now_ms();
    let t = Instant::now();
    let database = req.database.clone().unwrap_or_default();
    let res = match state.get(&conn, &database).await {
        Ok(open) => execute(&open, req.schema.as_deref(), &sql, cap, token, conn.timeout_s(settings)).await.map(|e| (e, open.server.clone())),
        Err(e) => Err(e),
    };
    drop(running);
    let ms = t.elapsed().as_millis() as u64;
    let outcome = match res {
        Ok((Exec::Done(col), server)) => RunOutcome::Done(RunDone {
            messages: infos(col.messages()),
            affected: col.affected(),
            sets: col.sets,
            ms,
            limit,
            ddl: c.ddl(),
            last_is_query: c.last_is_query,
            server,
            ..Default::default()
        }),
        Ok((Exec::Cancelled { timeout }, _)) => RunOutcome::Cancelled { ms, timeout },
        Err(e) => {
            let out = run_error(&e, conn.engine, &sql, &conn, ms);
            if out.lost() {
                state.lose(&conn).await;
            }
            out
        }
    };
    if req.history && conn.keeps_history(settings) {
        remember(store, &conn, database, req.sql.clone(), started_at, ms, &outcome, sql_rows).await;
    }
    Ok(outcome)
}

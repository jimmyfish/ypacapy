//! The console's run, on the shared step run as a list of one call, and the collection tab's find. Both read a call
//! the server didn't carry out the same way: the statement timeout, a lost connection (`lost_box`), the server's
//! error (`server_box`).

use super::exec::{collect, exec, plan, plural_docs, Out};
use super::find::Find;
use super::shell::{Command, MongoGuard, MongoKind};
use super::*;
use crate::db::kinds::Class;
use crate::db::sql_run::settle;
use crate::db::step_run::{self, Begun, Ended, Fault, Shown, Steps};

/// The console's run: parse, ask the guard, run with maxTimeMS, record it in history (step_run).
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    step_run::run::<MongoSteps>(req, &conn, cx).await
}

/// One mongosh call: the console's text is a list of one
struct MongoSteps;

/// What the call runs on: its database and the run's limits, the text as typed (its console history entry), and
/// whether no server answered it and whether it writes (the lost box says so)
struct Session {
    db: Database,
    row_limit: usize,
    offset: u64,
    max_time: Duration,
    text: String,
    no_server: bool,
    write: bool,
}

/// Why a call didn't run: an argument Capy can't pass, or the server's error
enum Refusal {
    Usage(String),
    Mongo(MError),
}

impl Steps for MongoSteps {
    type Open = MOpen;
    type Session = Session;
    type Item = Command;
    type Reply = Out;
    type Refusal = Refusal;
    type Guard = MongoGuard;
    const NOUN: &'static str = "call";

    fn parse(sql: &str, conn: &Conn) -> Result<Vec<Command>, Box<RunError>> {
        match shell::parse_command(sql) {
            Ok(c) => Ok(vec![c]),
            Err(e) => Err(Box::new(RunError::unread(conn, "Capy couldn't make sense of the query", Some(e.says(sql)), e.message.clone(), 0))),
        }
    }
    fn guarded(cmd: &Command) -> &Command {
        cmd
    }
    /// The server stops at maxTimeMS; the wait here stops a little later, or on Cancel
    fn wait_s(timeout_s: u64) -> u64 {
        if timeout_s > 0 {
            timeout_s + 2
        } else {
            0
        }
    }
    async fn session(open: &MOpen, begun: &Begun<'_>) -> Result<Session, Fault<Refusal>> {
        let (req, conn) = (&begun.req, begun.conn());
        Ok(Session {
            db: open.client.database(&database_of(conn, req.database.as_deref())),
            row_limit: if req.rows.adds() { req.rows.limit(conn, begun.settings()) } else { 0 },
            offset: req.rows.offset(),
            max_time: max_time(begun.timeout_s()),
            text: req.sql.trim().to_string(),
            no_server: false,
            write: false,
        })
    }
    /// Console history: the text as typed, one entry. A call Capy refuses is refused synchronously by `plan()` before
    /// anything is sent or logged, as for the parse and the guard.
    async fn send(open: &MOpen, s: &mut Session, cmd: &Command, write: bool) -> Result<Out, Fault<Refusal>> {
        let p = plan(cmd, s.row_limit, s.offset, s.max_time).map_err(|m| Fault::Server(Refusal::Usage(m)))?;
        let l = console::sent(s.text.clone()).flag_if(write, console::Flag::Write);
        l.run_with(exec(&s.db, &open.client, p), logged).await.map_err(|e| {
            if timed_out(&e) {
                Fault::Stopped(Why::Timeout)
            } else if lost(&e) {
                s.no_server = no_server(&e);
                s.write = write;
                Fault::Lost(said(&e))
            } else {
                Fault::Server(Refusal::Mongo(e))
            }
        })
    }
    fn lost(session: Option<&Session>, conn: &Conn, message: String, _ran: Option<String>) -> RunError {
        lost_box(conn, message, session.is_some_and(|s| s.no_server), session.is_some_and(|s| s.write))
    }
    async fn refused(_open: &MOpen, _sql: &str, _cmd: &Command, refusal: Refusal, _ran: Option<String>) -> Ended {
        match refusal {
            Refusal::Usage(m) => Ended::NotSent(m),
            Refusal::Mongo(e) => Ended::Error(server_box(&e)),
        }
    }
    fn shown(_open: &MOpen, _conn: &Conn, _cmd: &Command, _write: bool, out: &Out, _ms: u64) -> Shown {
        Shown { set: out.docs.clone().map(|(d, cut)| docs_set(d, cut)), messages: out.messages.clone(), limit: out.limit }
    }
    /// told by what ran: a runCommand's drop, a $merge, a createCollection
    fn ddl(_class: &Class<MongoKind>, out: &Out) -> bool {
        out.ddl
    }
    fn ends_with_rows(_write: bool, out: &Out) -> bool {
        out.docs.is_some()
    }
    fn affected(_cmd: &Command, out: &Out) -> Option<u64> {
        out.affected
    }
    fn history_db(_open: &MOpen, begun: &Begun<'_>) -> String {
        database_of(begun.conn(), begun.req.database.as_deref())
    }
}

/// A call's console history entry, once the server answered
fn logged(l: console::Log, r: &Result<Out, MError>) -> console::Log {
    match r {
        Ok(out) => l.result(match (out.affected, &out.docs) {
            (Some(n), _) => format!("{n} affected"),
            (None, Some((docs, _))) => console::count(docs.len(), "doc"),
            _ => out.messages.first().cloned().unwrap_or_else(|| "ok".into()),
        }),
        Err(e) if timed_out(e) => l.cancelled(true),
        Err(e) => l.err(said(e)),
    }
}

/// The server stopped the call at maxTimeMS: the statement timeout
fn timed_out(e: &MError) -> bool {
    code_name(e) == Some("MaxTimeMSExpired")
}

/// Server selection found no server to send the call to
fn no_server(e: &MError) -> bool {
    matches!(e.kind.as_ref(), ErrorKind::ServerSelection { .. })
}

/// A call that lost the connection (the driver's words): "No server answered for …" when no server was found for it,
/// else "Lost the connection to …". A `write` that found its server may have reached it before the answer was lost.
fn lost_box(conn: &Conn, message: String, no_server: bool, write: bool) -> RunError {
    let hint = if write && !no_server { "MongoDB stopped answering while the call ran. A write may still have landed." } else { "Nothing was changed." };
    let gone = RunError::connection_lost(conn, message, hint.into(), 0);
    if no_server {
        return RunError { title: format!("No server answered for {}", conn.name), ..gone };
    }
    gone
}

/// The server's error box, in its words
fn server_box(e: &MError) -> RunError {
    let msg = said(e);
    RunError { title: capitalise(msg.lines().next().unwrap_or("")), says: says(e), message: msg, ..Default::default() }
}

/// The collection tab's find. Not a step_run: no guard (it reads), no history row, and the boxes are read here.
pub(super) async fn mongo_find_in(req: FindRequest, state: State<'_, DbState>, settings: State<'_, SettingsState>) -> Result<RunOutcome, String> {
    let conn = conns::find(&req.conn_id)?;
    let t = Instant::now();
    let mut parsed = vec![];
    for (label, text) in [("Filter", &req.filter), ("Project", &req.projection), ("Sort", &req.sort)] {
        match shell::parse_doc(text, label) {
            Ok(d) => parsed.push(d),
            Err(e) => {
                return Ok(RunOutcome::Error(RunError::unread(
                    &conn,
                    format!("The {} is not valid", label.to_lowercase()),
                    Some(e.says(text)),
                    e.message.clone(),
                    t.elapsed().as_millis() as u64,
                )))
            }
        }
    }
    let limit = req.limit.filter(|l| *l > 0).unwrap_or_else(|| conn.row_limit(&settings) as i64);
    let find = Find {
        filter: parsed[0].take().unwrap_or_default(),
        projection: parsed[1].take(),
        sort: parsed[2].take(),
        skip: req.skip.filter(|s| *s > 0),
        limit: Some(limit),
        hint: None,
        max_time: None,
    };
    let timeout_s = conn.timeout_s(&settings);
    let (token, running) = state.track(&req.run_id);
    // console history: the find as sent, in mongosh's words
    let text = console::on().then(|| find.text(&req.collection));
    let st = console::start();
    let open = match state.open::<MOpen>(&conn, "").await {
        Ok(o) => o,
        // could not open: the connect entries say why, and the find was never sent
        Err(e) => return Ok(settle(&state, &conn, t.elapsed().as_millis() as u64, Err(e))),
    };
    let coll = open.client.database(&database_of(&conn, req.database.as_deref())).collection::<Document>(&req.collection);
    let f = find.on(&coll, max_time(timeout_s));
    let res = race(async { collect(f.await?, limit as usize).await }, &token, MongoSteps::wait_s(timeout_s)).await;
    drop(running);
    let ms = t.elapsed().as_millis() as u64;
    if let Some(text) = text {
        let l = console::log(&st, text);
        match &res {
            Err(stop) => l.cancelled(stop.timed_out()).send(),
            Ok(Err(e)) if timed_out(e) => l.cancelled(true).send(),
            Ok(Err(e)) => l.err(err_text(e)).send(),
            Ok(Ok((docs, cut))) => l.result(format!("{}{}", console::count(docs.len(), "doc"), if *cut { "+" } else { "" })).send(),
        }
    }
    let ended = match res {
        Err(stop) => RunOutcome::cancelled(ms, stop),
        Ok(Err(e)) if timed_out(&e) => RunOutcome::cancelled(ms, Stop::new(Why::Timeout)),
        // dropped by settle, for the heartbeat to open again
        Ok(Err(e)) if lost(&e) => RunOutcome::Error(RunError { ms, ..lost_box(&conn, said(&e), no_server(&e), false) }),
        Ok(Err(e)) => RunOutcome::Error(RunError { ms, ..server_box(&e) }),
        Ok(Ok((docs, cut))) => RunOutcome::Done(RunDone {
            messages: vec![format!("{} returned", plural_docs(docs.len() as u64)).into()],
            sets: vec![docs_set(docs, cut)],
            ms,
            affected: None,
            ddl: false,
            last_is_query: true,
            server: open.server.clone(),
            finish: Finish { limit: Some(limit as usize), ..Default::default() },
        }),
    };
    Ok(settle(&state, &conn, ms, Ok(ended)))
}

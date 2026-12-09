//! The console's run, on the shared step run as a list of one call, and the collection tab's find. Both end a call
//! the server didn't carry out the same way (`ended`).

use std::future::Future;
use std::pin::pin;
use std::task::Poll;

use super::exec::{collect, exec, plural_docs, ExecErr, Out};
use super::find::Find;
use super::shell::{Command, MongoGuard, MongoKind};
use super::*;
use crate::db::kinds::Class;
use crate::db::step_run::{self, Begun, Ended, Fault, Shown, Steps};

/// The console's run: parse, ask the guard, run with maxTimeMS, record it in history (step_run).
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    step_run::run::<MongoSteps>(req, &conn, cx).await
}

/// One mongosh call: the console's text is a list of one
struct MongoSteps;

/// What the call runs on: its database and the run's limits, the text as typed (its console history entry), and the
/// connection (the words of an error name it)
struct Session {
    db: Database,
    row_limit: usize,
    offset: u64,
    max_time: Duration,
    text: String,
    conn: Conn,
}

impl Steps for MongoSteps {
    type Open = MOpen;
    type Session = Session;
    type Item = Command;
    type Reply = Out;
    /// how the call ended, read in `send`, where the connection is at hand
    type Refusal = Ended;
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
    async fn session(open: &MOpen, begun: &Begun<'_>) -> Result<Session, Fault<Ended>> {
        let (req, conn) = (&begun.req, begun.conn());
        Ok(Session {
            db: open.client.database(&database_of(conn, req.database.as_deref())),
            row_limit: if req.rows.adds() { req.rows.limit(conn, begun.settings()) } else { 0 },
            offset: req.rows.offset(),
            max_time: max_time(begun.timeout_s()),
            text: req.sql.trim().to_string(),
            conn: conn.clone(),
        })
    }
    /// Console history: the text as typed, one entry. A call Capy refuses is refused before anything is sent, before
    /// the call first waits: no entry for it, as for the parse and the guard.
    async fn send(open: &MOpen, s: &mut Session, cmd: &Command, write: bool) -> Result<Out, Fault<Ended>> {
        let l = console::sent(s.text.clone()).flag_if(write, console::Flag::Write);
        let mut work = pin!(exec(&s.db, &open.client, cmd, s.row_limit, s.offset, s.max_time));
        let r = match std::future::poll_fn(|cx| Poll::Ready(work.as_mut().poll(cx))).await {
            Poll::Ready(Err(ExecErr::Usage(m))) => return Err(Fault::Server(Ended::NotSent(m))),
            Poll::Ready(r) => {
                logged(l, &r).send();
                r
            }
            Poll::Pending => l.run_with(work, logged).await,
        };
        r.map_err(|e| {
            Fault::Server(match e {
                ExecErr::Usage(m) => Ended::NotSent(m),
                ExecErr::Mongo(e) => ended(&e, &s.conn),
            })
        })
    }
    async fn refused(_open: &MOpen, _sql: &str, _cmd: &Command, refusal: Ended, _ran: Option<String>) -> Ended {
        refusal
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
    fn server(open: &MOpen) -> String {
        open.server.clone()
    }
    fn history_db(_open: &MOpen, begun: &Begun<'_>) -> String {
        database_of(begun.conn(), begun.req.database.as_deref())
    }
}

/// A call's console history entry, once the server answered
fn logged(l: console::Log, r: &Result<Out, ExecErr>) -> console::Log {
    match r {
        Ok(out) => l.result(match (out.affected, &out.docs) {
            (Some(n), _) => format!("{n} affected"),
            (None, Some((docs, _))) => console::count(docs.len(), "doc"),
            _ => out.messages.first().cloned().unwrap_or_else(|| "ok".into()),
        }),
        Err(ExecErr::Mongo(e)) if code_name(e) == Some("MaxTimeMSExpired") => l.cancelled(true),
        Err(ExecErr::Mongo(e)) => l.err(said(e)),
        Err(ExecErr::Usage(m)) => l.err(m.clone()),
    }
}

/// How a call the server didn't carry out ends: MaxTimeMSExpired is the statement timeout; lost when nothing
/// answered; else the server's error in its words
fn ended(e: &MError, conn: &Conn) -> Ended {
    if code_name(e) == Some("MaxTimeMSExpired") {
        return Ended::Stopped(Why::Timeout);
    }
    let msg = said(e);
    if lost(e) {
        let gone = RunError::connection_lost(conn, msg, "Nothing was changed.".into(), 0);
        if matches!(e.kind.as_ref(), ErrorKind::ServerSelection { .. }) {
            return Ended::Lost(RunError { title: format!("No server answered for {}", conn.name), ..gone });
        }
        return Ended::Lost(gone);
    }
    Ended::Error(RunError { title: capitalise(msg.lines().next().unwrap_or("")), says: says(e), message: msg, ..Default::default() })
}

/// The client didn't open: "Couldn't connect", with Reconnect when nothing answered, and then the connection is
/// dropped like a lost run's, for the heartbeat to open again
async fn no_connect(state: &DbState, conn: &Conn, e: OpenErr, ms: u64) -> RunOutcome {
    let e = RunError::couldnt_connect(conn, e.message, ms, e.lost);
    if e.lost() {
        state.lose(conn).await;
    }
    RunOutcome::Error(e)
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
                return Ok(RunOutcome::Error(RunError::unread(&conn, format!("The {} is not valid", label.to_lowercase()), Some(e.says(text)), e.message.clone(), t.elapsed().as_millis() as u64)))
            }
        }
    }
    let limit = req.limit.filter(|l| *l > 0).unwrap_or_else(|| conn.row_limit(&settings) as i64);
    let find = Find { filter: parsed[0].take().unwrap_or_default(), projection: parsed[1].take(), sort: parsed[2].take(), skip: req.skip.filter(|s| *s > 0), limit: Some(limit), hint: None, max_time: None };
    let timeout_s = conn.timeout_s(&settings);
    let (token, running) = state.track(&req.run_id);
    // console history: the find as sent, in mongosh's words
    let text = console::on().then(|| find.text(&req.collection));
    let st = console::start();
    let open = match state.open::<MOpen>(&conn, "").await {
        Ok(o) => o,
        // could not open: the connect entries say why, and the find was never sent
        Err(e) => return Ok(no_connect(&state, &conn, e, t.elapsed().as_millis() as u64).await),
    };
    let coll = open.client.database(&database_of(&conn, req.database.as_deref())).collection::<Document>(&req.collection);
    let f = find.on(&coll, max_time(timeout_s));
    let res = race(async { collect(f.await?, limit as usize).await }, &token, 0).await;
    drop(running);
    let ms = t.elapsed().as_millis() as u64;
    if let Some(text) = text {
        let l = console::log(&st, text);
        match &res {
            Err(stop) => l.cancelled(stop.timed_out()).send(),
            Ok(Err(e)) if code_name(e) == Some("MaxTimeMSExpired") => l.cancelled(true).send(),
            Ok(Err(e)) => l.err(err_text(e)).send(),
            Ok(Ok((docs, cut))) => l.result(format!("{}{}", console::count(docs.len(), "doc"), if *cut { "+" } else { "" })).send(),
        }
    }
    Ok(match res {
        Err(stop) => RunOutcome::cancelled(ms, stop),
        Ok(Err(e)) => match ended(&e, &conn) {
            Ended::Stopped(why) => RunOutcome::cancelled(ms, Stop::new(why)),
            Ended::Lost(e) => {
                state.lose(&conn).await;
                RunOutcome::Error(RunError { ms, ..e })
            }
            Ended::Error(e) => RunOutcome::Error(RunError { ms, ..e }),
            Ended::NotSent(m) => RunOutcome::Error(RunError { title: m.clone(), message: m, hint: Some(format!("Nothing was sent to {}.", conn.name)), ms, ..Default::default() }),
        },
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
    })
}

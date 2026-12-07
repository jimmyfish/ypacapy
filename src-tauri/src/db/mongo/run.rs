//! The console's run and the collection tab's find: parse, the guard, the run under Cancel and maxTimeMS, the
//! outcome and its history row.

use super::exec::{collect, exec, plural_docs, ExecErr, Out};
use super::find::Find;
use super::*;
use crate::db::step_run::Begun;
use crate::mongo_shell;

enum Got {
    Done(Out, String),
    /// ypacapy did not send it (an argument it cannot pass)
    Refused(String),
    Failed(MError),
    NoConn(String),
    Cancelled(bool),
}

/// The console's run: parse, ask the guard, run with maxTimeMS, record it in history.
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let state = cx.db;
    let mut begun = Begun::new(req, &conn, cx);
    let cmd = match mongo_shell::parse_command(&begun.req.sql) {
        Ok(c) => c,
        Err(e) => {
            return Ok(RunOutcome::Error(RunError::unread(&conn, "Capy couldn't make sense of the query", Some(e.says(&begun.req.sql)), e.message.clone(), begun.ms())))
        }
    };
    let (ops, unreadable) = mongo_shell::kinds(&cmd);
    // console history: a run with a write method in it is flagged write when it works
    let wrote = !ops.is_empty();
    if let Some(ask) = begun.ask(ops, unreadable).await? {
        return Ok(ask);
    }
    let req = &begun.req;
    let row_limit = if req.rows.adds() { req.rows.limit(&conn, cx.settings) } else { 0 };
    let timeout_s = begun.timeout_s();
    let database = database_of(&conn, req.database.as_deref());
    let (token, running) = state.track(&req.run_id);
    let started_at = conns::now_ms();
    let st = console::start();
    let res = match state.open::<MOpen>(&conn, "").await.map_err(String::from) {
        Ok(open) => {
            let db = open.client.database(&database);
            let fut = exec(&db, &open.client, &cmd, row_limit, req.rows.offset(), max_time(timeout_s));
            // the server stops at maxTimeMS; the wait here stops a little later, or on Cancel
            match race(fut, &token, if timeout_s > 0 { timeout_s + 2 } else { 0 }).await {
                Ok(Ok(out)) => Got::Done(out, open.server.clone()),
                Ok(Err(ExecErr::Usage(msg))) => Got::Refused(msg),
                Ok(Err(ExecErr::Mongo(e))) => Got::Failed(e),
                Err(timeout) => Got::Cancelled(timeout),
            }
        }
        Err(e) => Got::NoConn(e),
    };
    drop(running);
    let ms = begun.ms();
    // nothing reached the server: no console history entry
    let refused = matches!(res, Got::Refused(_) | Got::NoConn(_));
    let outcome = match res {
        Got::Cancelled(timeout) => RunOutcome::Cancelled { ms, timeout },
        Got::Failed(e) => failed(state, &conn, &e, ms).await,
        Got::NoConn(msg) => RunOutcome::Error(RunError::no_connect(&conn, msg, ms)),
        Got::Refused(msg) => RunOutcome::Error(RunError { title: msg.clone(), message: msg, hint: Some(format!("Nothing was sent to {}.", conn.name)), ms, ..Default::default() }),
        Got::Done(out, server) => {
            let docs = out.docs;
            RunOutcome::Done(RunDone {
                last_is_query: docs.is_some(),
                sets: docs.map(|(d, cut)| vec![docs_set(d, cut)]).unwrap_or_default(),
                messages: infos(out.messages),
                ms,
                limit: out.limit,
                affected: out.affected,
                ddl: out.ddl,
                server,
                ..Default::default()
            })
        }
    };
    // console history: the text as typed, one entry (the parse and the guard sent nothing; a refusal neither)
    if !refused {
        let l = console::log(&st, req.sql.trim());
        match &outcome {
            RunOutcome::Done(RunDone { sets, affected, messages, .. }) => {
                let docs = sets.last().and_then(|s| s.docs.as_ref()).map(|d| d.len());
                let result = match (affected, docs) {
                    (Some(n), _) => format!("{n} affected"),
                    (None, Some(n)) => console::count(n, "doc"),
                    _ => messages.first().map(|m| m.text.clone()).unwrap_or_else(|| "ok".into()),
                };
                l.result(result).flag_if(wrote, console::Flag::Write).send()
            }
            RunOutcome::Error(e) => l.err(e.message.clone()).send(),
            RunOutcome::Cancelled { timeout, .. } => l.cancelled(*timeout).send(),
            RunOutcome::Ask(_) => {}
        }
    }
    begun.remember(database, started_at, ms, &outcome).await;
    Ok(outcome)
}

pub(super) async fn mongo_find_in(req: FindRequest, state: State<'_, DbState>, settings: State<'_, SettingsState>) -> Result<RunOutcome, String> {
    let conn = conns::find(&req.conn_id)?;
    let t = Instant::now();
    let mut parsed = vec![];
    for (label, text) in [("Filter", &req.filter), ("Project", &req.projection), ("Sort", &req.sort)] {
        match mongo_shell::parse_doc(text, label) {
            Ok(d) => parsed.push(d),
            Err(e) => {
                return Ok(RunOutcome::Error(RunError::unread(&conn, format!("The {} is not valid", label.to_lowercase()), Some(e.says(text)), e.message.clone(), t.elapsed().as_millis() as u64)))
            }
        }
    }
    let limit = req.limit.filter(|l| *l > 0).unwrap_or_else(|| conn.row_limit(&settings) as i64);
    let find = Find { filter: parsed[0].take().unwrap_or_default(), projection: parsed[1].take(), sort: parsed[2].take(), skip: req.skip.filter(|s| *s > 0), limit: Some(limit), hint: None };
    let timeout_s = conn.timeout_s(&settings);
    let (token, running) = state.track(&req.run_id);
    // console history: the find as sent, in mongosh's words
    let text = console::on().then(|| find.text(&req.collection));
    let st = console::start();
    let open = match state.open::<MOpen>(&conn, "").await.map_err(String::from) {
        Ok(o) => o,
        // could not open: the connect entries say why, and the find was never sent
        Err(message) => return Ok(RunOutcome::Error(RunError::no_connect(&conn, message, t.elapsed().as_millis() as u64))),
    };
    let coll = open.client.database(&database_of(&conn, req.database.as_deref())).collection::<Document>(&req.collection);
    let f = find.on(&coll, max_time(timeout_s));
    let res = race(async { collect(f.await?, limit as usize).await }, &token, 0).await;
    drop(running);
    let ms = t.elapsed().as_millis() as u64;
    if let Some(text) = text {
        let l = console::log(&st, text);
        match &res {
            Err(timeout) => l.cancelled(*timeout).send(),
            Ok(Err(e)) if code_name(e) == Some("MaxTimeMSExpired") => l.cancelled(true).send(),
            Ok(Err(e)) => l.err(err_text(e)).send(),
            Ok(Ok((docs, cut))) => l.result(format!("{}{}", console::count(docs.len(), "doc"), if *cut { "+" } else { "" })).send(),
        }
    }
    Ok(match res {
        Err(timeout) => RunOutcome::Cancelled { ms, timeout },
        Ok(Err(e)) => failed(&state, &conn, &e, ms).await,
        Ok(Ok((docs, cut))) => RunOutcome::Done(RunDone {
            messages: vec![format!("{} returned", plural_docs(docs.len() as u64)).into()],
            sets: vec![docs_set(docs, cut)],
            ms,
            limit: Some(limit as usize),
            affected: None,
            ddl: false,
            last_is_query: true,
            server: open.server.clone(),
            ..Default::default()
        }),
    })
}

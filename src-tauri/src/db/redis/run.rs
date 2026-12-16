//! The console's run: each command in turn on the console's connection, through the shared runner (step_run).
//! Here: the parse, the WRONGTYPE fix and how a reply shows; the guard's kinds are cli.rs's.

use super::cli::{self, Cmd, RedisGuard};
use super::types::RedisType;
use super::values::{query, summary, table};
use super::*;
use crate::db::step_run::{self, Begun, Ended, Fault, Shown, Steps};

/// Redis's part of the shared run
struct RedisSteps;

/// A lost connection, or the server's error
fn fault(e: RedisError) -> Fault<RedisError> {
    if lost(&e) {
        Fault::Lost(err_text(&e))
    } else {
        Fault::Server(e)
    }
}

impl Steps for RedisSteps {
    type Open = ROpen;
    type Session = MultiplexedConnection;
    type Item = Cmd;
    type Reply = Value;
    type Refusal = RedisError;
    type Guard = RedisGuard;
    const NOUN: &'static str = "command";

    fn parse(sql: &str, conn: &Conn) -> Result<Vec<Cmd>, Box<RunError>> {
        cli::parse(sql).map_err(|e| Box::new(RunError::unread(conn, "Capy couldn't make sense of the command", Some(e.says(sql)), e.message.clone(), 0)))
    }
    fn guarded(c: &Cmd) -> &Cmd {
        c
    }
    async fn session(open: &ROpen, _begun: &Begun<'_>) -> Result<MultiplexedConnection, Fault<RedisError>> {
        open.console().await.map_err(fault)
    }
    async fn send(_open: &ROpen, con: &mut MultiplexedConnection, c: &Cmd, write: bool) -> Result<Value, Fault<RedisError>> {
        console::sent(line_text(&c.args))
            .flag_if(write, console::Flag::Write)
            .run(query(c).query_async::<Value>(con), Value::short, err_text)
            .await
            .map_err(fault)
    }
    /// the command may still be running on the server; this connection is not used again
    async fn given_up(open: &ROpen) {
        open.drop_console().await;
    }
    async fn refused(open: &ROpen, _sql: &str, c: &Cmd, e: RedisError, ran: Option<String>) -> Ended {
        let msg = err_text(&e);
        let (mut title, mut hint, mut fix) = (capitalise(msg.lines().next().unwrap_or("")), ran.clone(), None);
        if e.code() == Some("WRONGTYPE") && c.args.len() > 1 {
            let key = text(&c.args[1]);
            let mut b = open.browse();
            // the app asks this, not the person: under the key's own label
            let mut ty = ::redis::cmd("TYPE");
            ty.arg(&c.args[1]);
            let ask = console::sent(format!("TYPE {}", arg_text(&c.args[1]))).run(ty.query_async::<String>(&mut b), String::clone, err_text);
            let real = console::again(&format!("{key} · Info"), ask).await.ok();
            if let Some(ty) = real.as_deref().and_then(RedisType::of) {
                let words = ty.words();
                title = format!("{key} is {words}, and {} does not read {}", c.name(), if ty == RedisType::String { "strings" } else { "that type" });
                let reader = ty.reader(&c.args[1]);
                hint = Some(format!(
                    "Redis checked the key's type and read nothing. {} reads {words} whole.{}",
                    reader.split(' ').next().unwrap_or(""),
                    ran.map(|r| format!(" {r}")).unwrap_or_default()
                ));
                fix = Some(reader);
            }
        }
        Ended::Error(RunError {
            title,
            says: Some(format!("(error) {msg}")),
            message: msg,
            hint,
            recover: fix.map(|command| Recover::use_and_run(command, None)),
            ..Default::default()
        })
    }
    fn shown(_open: &ROpen, _conn: &Conn, c: &Cmd, _write: bool, v: &Value, ms: u64) -> Shown {
        let mut messages = vec![format!("{} replied {} in {ms} ms", c.name(), summary(v))];
        let (columns, mut rows, note) = table(c, v);
        messages.extend(note);
        let truncated = rows.len() > HARD_CAP;
        rows.truncate(HARD_CAP);
        Shown { set: Some(ResultSet { columns, rows, truncated, raw: Some(raw(v)), ..Default::default() }), messages, limit: None }
    }
    fn footer(open: &ROpen, conn: &Conn) -> Option<String> {
        Some(format!("From {}, db{} ({})", conn.name, open.db, open.server))
    }
    fn affected(_c: &Cmd, v: &Value) -> Option<u64> {
        match v {
            Value::Int(n) if *n >= 0 => Some(*n as u64),
            _ => None,
        }
    }
    fn history_db(open: &ROpen, _begun: &Begun<'_>) -> String {
        open.db.to_string()
    }
}

/// The console's run: parse, the guard, each command on the console's connection under Cancel and the timeout,
/// the outcome and its history row
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    step_run::run::<RedisSteps>(req, &conn, cx).await
}

#[cfg(test)]
#[path = "steps_tests.rs"]
mod steps_tests;

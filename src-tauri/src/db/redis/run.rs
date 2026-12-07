//! The console's run: parse, the guard, each command in turn on the console's connection under Cancel and the
//! timeout, the outcome and its history row.

use super::values::{quoted, query, summary, table};
use super::*;
use crate::redis_cli::{self, Kind};

/// For WRONGTYPE: the command that reads the key's real type whole
fn reader(kind: &str, key: &str) -> Option<String> {
    let k = if key.chars().any(|c| c.is_whitespace() || c == '"' || c == '\'') { quoted(key.as_bytes()) } else { key.to_string() };
    Some(match kind {
        "string" => format!("GET {k}"),
        "hash" => format!("HGETALL {k}"),
        "list" => format!("LRANGE {k} 0 -1"),
        "set" => format!("SMEMBERS {k}"),
        "zset" => format!("ZRANGE {k} 0 -1 WITHSCORES"),
        "stream" => format!("XRANGE {k} - +"),
        _ => return None,
    })
}

const TYPE_WORDS: &[(&str, &str)] = &[("string", "a string"), ("hash", "a hash"), ("list", "a list"), ("set", "a set"), ("zset", "a sorted set"), ("stream", "a stream")];

pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let Ctx { db: state, settings, guard: guard_state, store } = cx;
    let t = Instant::now();
    let ms = |t: &Instant| t.elapsed().as_millis() as u64;
    let cmds = match redis_cli::parse(&req.sql) {
        Ok(c) => c,
        Err(e) => {
            return Ok(RunOutcome::Error(RunError::unread(&conn, "Capy couldn't make sense of the command", Some(e.says(&req.sql)), e.message.clone(), ms(&t))))
        }
    };
    let (ops, unknown) = match redis_cli::kinds(&cmds) {
        Ok(k) => k,
        Err((i, why)) => {
            return Ok(RunOutcome::Error(RunError { title: format!("Capy won't send {}", cmds[i].name()), message: why.into(), hint: Some(format!("Nothing was sent to {}.", conn.name)), ms: ms(&t), ..Default::default() }))
        }
    };
    let writes = guard::writes_in(&ops, &redis_cli::KINDS);
    if let Some(ask) = guard::check_kinds(writes, unknown, Some(ops), &conn, req.approval, guard_state).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let timeout_s = conn.timeout_s(settings);
    let (token, running) = state.track(&req.run_id);
    let started_at = conns::now_ms();
    let open = match state.redis(&conn).await {
        Ok(o) => o,
        Err(e) => {
            return Ok(RunOutcome::Error(RunError::no_connect(&conn, e, ms(&t))));
        }
    };
    // console history: one entry per command, as each replies; the one in flight when Cancel or the timeout
    // drops the work is told after (console::stopped)
    let work = async {
        let mut con = match open.console().await {
            Ok(c) => c,
            Err(e) => return Step::Failed(vec![], 0, e),
        };
        let mut done = vec![];
        for (i, c) in cmds.iter().enumerate() {
            let t1 = Instant::now();
            let got = console::sent(line_text(&c.args))
                .flag_if(matches!(redis_cli::kind(c), Kind::Write(_)), console::Flag::Write)
                .run(query(c).query_async::<Value>(&mut con), Value::short, err_text)
                .await;
            match got {
                Ok(v) => done.push((c.clone(), v, t1.elapsed().as_millis() as u64)),
                Err(e) => return Step::Failed(done, i, e),
            }
        }
        Step::Done(done)
    };
    let step = race(work, &token, timeout_s).await.unwrap_or_else(Step::Cancelled);
    drop(running);
    let elapsed = ms(&t);
    if let Step::Cancelled(timeout) = step {
        console::stopped(timeout);
    }
    let outcome = match step {
        Step::Cancelled(timeout) => {
            // the command may still be running on the server; this connection is not used again
            open.drop_console().await;
            RunOutcome::Cancelled { ms: elapsed, timeout }
        }
        Step::Failed(before, i, e) => {
            let ran = if before.is_empty() { None } else { Some(format!("The {} before it ran.", if before.len() == 1 { "command".to_string() } else { format!("{} commands", before.len()) })) };
            if lost(&e) {
                open.drop_console().await;
                state.lose(&conn).await;
                RunOutcome::Error(RunError::connection_lost(&conn, err_text(&e), ran.unwrap_or_else(|| "A read is safe to send again; Capy never resends a write on its own.".into()), elapsed))
            } else {
                let c = &cmds[i];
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
                    if let Some((ty, words)) = real.as_deref().and_then(|r| TYPE_WORDS.iter().find(|(k, _)| *k == r)) {
                        title = format!("{key} is {words}, and {} does not read {}", c.name(), if *ty == "string" { "strings" } else { "that type" });
                        fix = reader(ty, &key);
                        hint = Some(format!("Redis checked the key's type and read nothing.{}{}", fix.as_ref().map(|f| format!(" {} reads {words} whole.", f.split(' ').next().unwrap_or(""))).unwrap_or_default(), ran.map(|r| format!(" {r}")).unwrap_or_default()));
                    }
                }
                RunOutcome::Error(RunError { title, says: Some(format!("(error) {msg}")), message: msg, hint, ms: elapsed, recover: fix.map(|command| Recover::use_and_run(command, None)), ..Default::default() })
            }
        }
        Step::Done(replies) => {
            let mut messages = vec![];
            let mut sets = vec![];
            let mut ddl = false;
            for (c, v, t1) in &replies {
                messages.push(format!("{} replied {} in {t1} ms", c.name(), summary(v)));
                let (columns, mut rows, note) = table(c, v);
                if let Some(note) = note {
                    messages.push(note);
                }
                if matches!(redis_cli::kind(c), Kind::Write("keys" | "flush")) {
                    ddl = true;
                }
                let truncated = rows.len() > HARD_CAP;
                rows.truncate(HARD_CAP);
                sets.push(ResultSet { columns, rows, truncated, raw: Some(raw(v)), ..Default::default() });
            }
            messages.push(format!("From {}, db{} ({})", conn.name, open.db, open.server));
            let (last_c, last_v, _) = replies.last().expect("at least one command");
            let wrote = matches!(redis_cli::kind(last_c), Kind::Write(_));
            RunOutcome::Done(RunDone {
                affected: match (wrote, last_v) {
                    (true, Value::Int(n)) if *n >= 0 => Some(*n as u64),
                    _ => None,
                },
                last_is_query: !wrote,
                sets,
                messages: infos(messages),
                ms: elapsed,
                limit: None,
                ddl,
                server: open.server.clone(),
                ..Default::default()
            })
        }
    };
    if req.history && conn.keeps_history(settings) {
        remember(store, &conn, open.db.to_string(), req.sql.clone(), started_at, elapsed, &outcome, |sets, affected| affected.map(|a| a as i64).or(sets.last().map(|s| s.rows.len() as i64))).await;
    }
    Ok(outcome)
}

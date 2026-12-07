//! The tree's SCAN, a key tab's page and its Info: each read on the browse connection, in the console history as
//! sent.

use super::values::{cell, col, entries, pairs};
use super::*;

pub(super) async fn redis_scan_in(id: &str, cursor: String, pattern: Option<String>, state: &DbState) -> Result<ScanPage, String> {
    let conn = conns::find(id)?;
    let open = state.redis(&conn).await?;
    let mut c = open.browse();
    let count = conn.scan_count.filter(|n| *n > 0).unwrap_or(1000);
    let mut q = ::redis::cmd("SCAN");
    let from = cursor.trim().parse::<u64>().unwrap_or(0);
    q.arg(from);
    let mut line = format!("SCAN {from}");
    if let Some(p) = pattern.as_deref().map(str::trim).filter(|p| !p.is_empty()) {
        q.arg("MATCH").arg(p);
        line += &format!(" MATCH {}", arg_text(p.as_bytes()));
    }
    q.arg("COUNT").arg(count);
    line += &format!(" COUNT {count}");
    let res = async {
        let (next, keys) = console::sent(line).run(q.query_async::<(String, Vec<Vec<u8>>)>(&mut c), |(_, keys)| console::count(keys.len(), "key"), err_text).await?;
        let mut p = ::redis::pipe();
        p.ignore_errors();
        for k in &keys {
            p.cmd("TYPE").arg(k.as_slice()).cmd("PTTL").arg(k.as_slice());
        }
        p.cmd("DBSIZE");
        let line = if keys.is_empty() { "DBSIZE".to_string() } else { format!("TYPE/PTTL ×{} + DBSIZE (pipeline)", keys.len()) };
        let got = console::sent(line).run(p.query_async::<Vec<Value>>(&mut c), replies, err_text).await?;
        Ok::<_, RedisError>((next, keys, got))
    }
    .await;
    let (next, keys, got) = match res {
        Ok(r) => r,
        Err(e) => {
            if lost(&e) {
                state.lose(&conn).await;
            }
            return Err(err_text(&e));
        }
    };
    let int = |v: Option<&Value>| match v {
        Some(Value::Int(n)) => *n,
        _ => -1,
    };
    let keys = keys
        .iter()
        .enumerate()
        .map(|(i, k)| ScanKey {
            key: text(k),
            kind: match got.get(i * 2) {
                Some(Value::SimpleString(s)) => s.clone(),
                Some(Value::Okay) => "string".into(),
                _ => "none".into(),
            },
            ttl_ms: int(got.get(i * 2 + 1)),
        })
        .filter(|k| k.kind != "none")
        .collect();
    Ok(ScanPage { cursor: next, keys, total: int(got.last()).max(0) })
}

pub(super) async fn read_key(c: &mut MultiplexedConnection, r: &KeyRequest, page: i64) -> Result<KeyPage, RedisError> {
    let key = r.key.as_bytes();
    // console history: each command as sent, the key as redis-cli would take it
    let k = arg_text(key);
    let (kind, ttl) = console::sent(format!("TYPE {k}; PTTL {k} (pipeline)")).run(::redis::pipe().cmd("TYPE").arg(key).cmd("PTTL").arg(key).query_async::<(String, i64)>(c), |(t, _)| t.clone(), err_text).await?;
    let mut p = KeyPage { kind: kind.clone(), ttl_ms: ttl, ..Default::default() };
    let len_cmd = match kind.as_str() {
        "string" => "STRLEN",
        "hash" => "HLEN",
        "list" => "LLEN",
        "set" => "SCARD",
        "zset" => "ZCARD",
        "stream" => "XLEN",
        _ => return Ok(p),
    };
    let len = console::sent(format!("{len_cmd} {k}")).run(::redis::cmd(len_cmd).arg(key).query_async::<i64>(c), |n| format!("(integer) {n}"), err_text).await;
    p.len = len.ok();
    let pattern = r.pattern.as_deref().map(str::trim).filter(|x| !x.is_empty() && *x != "*");
    let cursor = r.cursor.as_deref().and_then(|x| x.parse::<u64>().ok()).unwrap_or(0);
    let offset = r.offset.unwrap_or(0).max(0);
    let next_offset = |n: usize| if (n as i64) < page { None } else { Some((offset + page).to_string()) };
    match kind.as_str() {
        "string" => {
            let v = console::sent(format!("GETRANGE {k} 0 {}", STRING_CAP - 1))
                .run(::redis::cmd("GETRANGE").arg(key).arg(0).arg(STRING_CAP - 1).query_async::<Vec<u8>>(c), |v| console::count(v.len(), "byte"), err_text)
                .await?;
            p.binary = std::str::from_utf8(&v).is_err();
            p.cut = p.len.is_some_and(|l| l > STRING_CAP);
            p.value = Some(text(&v));
        }
        "hash" | "set" => {
            let name = if kind == "hash" { "HSCAN" } else { "SSCAN" };
            let mut q = ::redis::cmd(name);
            q.arg(key).arg(cursor);
            let mut line = format!("{name} {k} {cursor}");
            if let Some(m) = pattern {
                q.arg("MATCH").arg(m);
                line += &format!(" MATCH {}", arg_text(m.as_bytes()));
            }
            q.arg("COUNT").arg(page);
            line += &format!(" COUNT {page}");
            let what = if kind == "hash" { "field" } else { "member" };
            let (next, list) = console::sent(line).run(q.query_async::<(String, Vec<Value>)>(c), |(_, l)| console::count(if kind == "hash" { l.len() / 2 } else { l.len() }, what), err_text).await?;
            let (cols, rows) = if kind == "hash" { pairs(&list, "field", ("value", "string")) } else { (vec![col("member", "string")], list.iter().map(|x| vec![cell(x)]).collect()) };
            (p.columns, p.rows) = (cols, rows);
            p.next = Some(next).filter(|n| n != "0");
        }
        "list" => {
            let list = console::sent(format!("LRANGE {k} {offset} {}", offset + page - 1))
                .run(::redis::cmd("LRANGE").arg(key).arg(offset).arg(offset + page - 1).query_async::<Vec<Value>>(c), |l| console::count(l.len(), "element"), err_text)
                .await?;
            p.columns = vec![col("index", "integer"), col("value", "string")];
            p.rows = list.iter().enumerate().map(|(i, x)| vec![Some((offset + i as i64).to_string()), cell(x)]).collect();
            p.next = next_offset(list.len());
        }
        "zset" => {
            let mut q = ::redis::cmd("ZRANGE");
            q.arg(key).arg(offset).arg(offset + page - 1);
            if !r.ascending {
                q.arg("REV");
            }
            let list = console::sent(format!("ZRANGE {k} {offset} {}{} WITHSCORES", offset + page - 1, if r.ascending { "" } else { " REV" }))
                .run(q.arg("WITHSCORES").query_async::<Vec<Value>>(c), |l| console::count(l.len() / 2, "member"), err_text)
                .await?;
            p.columns = vec![col("rank", "integer"), col("member", "string"), col("score", "double")];
            p.rows = list.chunks(2).enumerate().map(|(i, x)| vec![Some((offset + i as i64 + 1).to_string()), cell(&x[0]), x.get(1).and_then(cell)]).collect();
            p.next = next_offset(list.len() / 2);
        }
        "stream" => {
            let start = r.after.as_deref().map(|id| format!("({id}")).unwrap_or_else(|| "+".into());
            let line = format!("XREVRANGE {k} {} - COUNT {page}", arg_text(start.as_bytes()));
            let list = console::sent(line)
                .run(::redis::cmd("XREVRANGE").arg(key).arg(start).arg("-").arg("COUNT").arg(page).query_async::<Vec<Value>>(c), |l| format!("{} entr{}", l.len(), if l.len() == 1 { "y" } else { "ies" }), err_text)
                .await?;
            let (cols, rows) = entries(&list).unwrap_or_default();
            p.next = if (rows.len() as i64) < page { None } else { rows.last().and_then(|r| r[0].clone()) };
            (p.columns, p.rows) = (cols, rows);
        }
        _ => {}
    }
    Ok(p)
}

pub(super) async fn redis_key_in(req: KeyRequest, state: State<'_, DbState>, settings: State<'_, SettingsState>) -> Result<KeyPage, String> {
    let conn = conns::find(&req.conn_id)?;
    let t = Instant::now();
    let open = state.redis(&conn).await?;
    let page = (conn.row_limit(&settings) as i64).clamp(1, 10_000);
    let (token, running) = state.track(&req.run_id);
    let mut c = open.browse();
    let out = race(read_key(&mut c, &req, page), &token, 0).await;
    drop(running);
    match out {
        Err(_) => Err("Stopped reading the key.".into()),
        Ok(Ok(mut p)) => {
            p.ms = t.elapsed().as_millis() as u64;
            Ok(p)
        }
        Ok(Err(e)) => {
            if lost(&e) {
                state.lose(&conn).await;
            }
            Err(err_text(&e))
        }
    }
}

pub(super) async fn redis_key_info_in(id: &str, key: &str, state: &DbState) -> Result<KeyInfo, String> {
    let conn = conns::find(id)?;
    let open = state.redis(&conn).await?;
    let mut c = open.browse();
    let k = key.as_bytes();
    let kt = arg_text(k);
    let kind = console::sent(format!("TYPE {kt}")).run(::redis::cmd("TYPE").arg(k).query_async::<String>(&mut c), String::short, err_text).await.map_err(|e| err_text(&e))?;
    let len_cmd = match kind.as_str() {
        "string" => Some("STRLEN"),
        "hash" => Some("HLEN"),
        "list" => Some("LLEN"),
        "set" => Some("SCARD"),
        "zset" => Some("ZCARD"),
        "stream" => Some("XLEN"),
        _ => None,
    };
    let mut p = ::redis::pipe();
    p.ignore_errors();
    p.cmd("OBJECT").arg("ENCODING").arg(k).cmd("PTTL").arg(k).cmd("MEMORY").arg("USAGE").arg(k).arg("SAMPLES").arg(5).cmd("OBJECT").arg("IDLETIME").arg(k);
    if let Some(l) = len_cmd {
        p.cmd(l).arg(k);
    }
    let len_text = len_cmd.map(|l| format!("; {l} {kt}")).unwrap_or_default();
    let got = console::sent(format!("OBJECT ENCODING {kt}; PTTL {kt}; MEMORY USAGE {kt} SAMPLES 5; OBJECT IDLETIME {kt}{len_text} (pipeline)"))
        .run(p.query_async::<Vec<Value>>(&mut c), replies, err_text)
        .await
        .map_err(|e| err_text(&e))?;
    let int = |i: usize| match got.get(i) {
        Some(Value::Int(n)) => Some(*n),
        _ => None,
    };
    Ok(KeyInfo {
        encoding: match got.first() {
            Some(Value::BulkString(b)) => Some(text(b)),
            Some(Value::SimpleString(s)) => Some(s.clone()),
            _ => None,
        },
        ttl_ms: int(1).unwrap_or(-2),
        memory: int(2),
        idle: int(3),
        len: if len_cmd.is_some() { int(4) } else { None },
        kind,
        read_at: conns::now_ms(),
    })
}

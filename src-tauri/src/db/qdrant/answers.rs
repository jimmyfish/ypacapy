//! The console's answers: what Qdrant's answers show, its errors' titles, and its words for the shared run

use super::points::{dim_of, point_rows, size_title};
use super::*;

/// A run's points, when the result is points: result.points (query, scroll), or result itself (search, retrieve,
/// recommend)
pub(super) fn points_of(v: &Value) -> Option<&Vec<Value>> {
    let res = v.get("result")?;
    match res.get("points") {
        Some(Value::Array(p)) => Some(p),
        _ => res.as_array().filter(|a| !a.is_empty() && a.iter().all(|x| x.get("id").is_some())),
    }
}

/// What a response shows: points as cards and a table, else the result as a table; and the body as sent for
/// Response. The note says what isn't plain.
pub(super) fn shown(r: &Resp) -> ResultSet {
    let raw = r.pretty();
    let Some(v) = r.value() else {
        return ResultSet { raw: Some(raw), ..Default::default() };
    };
    if let Some(points) = points_of(v) {
        let (columns, rows) = rows_of(&point_rows(points));
        let note = match v.pointer("/result/next_page_offset") {
            Some(Value::Null) => Some("next_page_offset is null: that's the last page.".to_string()),
            Some(n) => Some(format!("More points follow: send the same scroll with \"offset\": {n}.")),
            None => None,
        };
        return ResultSet { columns, rows, truncated: false, docs: Some(points.clone()), raw: Some(raw), note, ..Default::default() };
    }
    let res = v.get("result").unwrap_or(v);
    // { "collections": [ … ] }: the list is the table
    let res = match res {
        Value::Object(o) if o.len() == 1 && o.values().next().is_some_and(|x| x.as_array().is_some_and(|a| a.iter().all(Value::is_object))) => o.values().next().unwrap_or(res),
        r => r,
    };
    let (_, (columns, rows)) = rows_or_one(res, "result");
    ResultSet { columns, rows, truncated: false, docs: None, raw: Some(raw), ..Default::default() }
}

/// An error's title. A vector of the wrong size says both sizes; anything else is Qdrant's reason, capitalised.
pub(super) fn titled(reason: &str) -> (String, Option<String>) {
    let r = reason.strip_prefix("Wrong input: ").unwrap_or(reason);
    if let Some((want, got)) = dim_of(r) {
        return (
            size_title(want, got, None),
            Some("ypacapy can't turn words into a vector. Paste a whole one, or search by a point's id: Qdrant then uses that point's own vector.".into()),
        );
    }
    (capitalise(r.lines().next().unwrap_or("")), None)
}

/// What a write did, for Messages: Qdrant says completed or acknowledged, not how many points
pub(super) fn wrote_line(v: &Value) -> Option<String> {
    let s = v.pointer("/result/status").and_then(Value::as_str)?;
    let op = v.pointer("/result/operation_id").and_then(Value::as_u64).map(|n| format!(" (operation {n})")).unwrap_or_default();
    Some(format!("Qdrant says {s}{op}. It doesn't say how many points changed."))
}

impl Console for QOpen {
    /// A Qdrant server has no databases to pick: its version (and its peers) stands in for one
    fn stand_in(&self) -> String {
        server_line(self)
    }
    const EXAMPLES: &'static es_req::Examples = &qd_req::EXAMPLES;
    fn kind(r: &Req) -> Kind {
        qd_req::kind(r)
    }
    fn ops(reqs: &[Req]) -> es_req::Ops {
        qd_req::kinds(reqs)
    }
    /// Qdrant's error: 400 Bad Request: Wrong input: Vector dimension error: expected dim: 768, got 4. The reason is
    /// Qdrant's own words, after the status.
    fn says(r: &Resp) -> Said {
        let v = r.value();
        let what = v
            .as_ref()
            .and_then(|v| v.pointer("/status/error").and_then(Value::as_str).map(String::from).or_else(|| v.get("error").and_then(Value::as_str).map(String::from)))
            .unwrap_or_else(|| r.body.lines().next().unwrap_or("").chars().take(300).collect());
        let text = if what.is_empty() { r.line() } else { format!("{}: {what}", r.line()) };
        Said::new(text, what)
    }
    /// A reply in a few words for the console history: 10 points, 24,812, completed, 4 collections
    fn short(r: &Resp) -> String {
        if !r.ok() {
            return r.line();
        }
        let Some(v) = r.value() else {
            return if r.body.is_empty() { r.line() } else { console::count(r.body.len(), "byte") };
        };
        let res = v.get("result").unwrap_or(v);
        if let Some(p) = res.get("points").and_then(Value::as_array) {
            return console::count(p.len(), "point");
        }
        if let Some(c) = res.get("collections").and_then(Value::as_array) {
            return console::count(c.len(), "collection");
        }
        if let Some(n) = res.get("count").and_then(Value::as_u64) {
            return console::thousands(n);
        }
        if let Some(s) = res.get("status").and_then(Value::as_str) {
            return s.to_string();
        }
        match res {
            Value::Array(a) if a.iter().all(|x| x.get("id").is_some()) => console::count(a.len(), "point"),
            Value::Array(a) => console::count(a.len(), "item"),
            Value::Bool(true) => "done".into(),
            _ => r.line(),
        }
    }
    fn server(&self) -> String {
        self.server.clone()
    }
    fn product(&self) -> &'static str {
        "Qdrant"
    }
    fn from(&self, conn: &Conn) -> String {
        format!("from {} ({})", conn.name, server_line(self))
    }
    fn history_db(&self) -> String {
        self.server.clone()
    }
    fn refused(&self, _src: &str, reason: &str) -> Refused {
        let (title, hint) = titled(reason);
        Refused { title, hint, fix: None }
    }
    fn reply(r: &Req, resp: &Resp, ms: u64) -> Reply {
        let mut set = shown(resp);
        let mut notes: Vec<String> = set.note.iter().cloned().collect();
        let v = resp.value();
        let took = v.as_ref().and_then(|v| v.get("time").and_then(Value::as_f64)).map(|s| format!(" ({} ms Qdrant's own time)", (s * 1000.0).round())).unwrap_or_default();
        let mut ddl = false;
        if let (Kind::Write(k), Some(v)) = (qd_req::kind(r), &v) {
            notes.extend(wrote_line(v));
            ddl = qd_req::VOCAB.is_ddl(k);
        }
        if set.columns.is_empty() && set.docs.is_none() {
            set.note = None;
        }
        Reply { set, line: format!("{} in {ms} ms{took}", Self::short(resp)), notes, ddl }
    }
}

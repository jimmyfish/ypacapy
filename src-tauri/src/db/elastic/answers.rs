//! The console's answers: what a response shows, its errors' titles and fixes, and Elasticsearch's words for the
//! shared run

use super::search::hits_table;
use super::*;

/// The first aggregation with buckets, by name, in the response's own order
pub(super) fn buckets(v: &Value) -> Option<(String, Vec<Value>)> {
    let aggs = v.get("aggregations")?.as_object()?;
    aggs.iter().find_map(|(name, a)| match a.get("buckets") {
        Some(Value::Array(b)) => Some((name.clone(), b.clone())),
        // filters aggregations keyed by name
        Some(Value::Object(m)) => Some((
            name.clone(),
            m.iter()
                .map(|(k, b)| {
                    let mut b = b.clone();
                    if let Some(o) = b.as_object_mut() {
                        o.insert("key".into(), json!(k));
                    }
                    b
                })
                .collect(),
        )),
        _ => None,
    })
}

/// _cat's text as a table: with ?v the first line names the columns, else they're numbered
pub(super) fn cat_table(text: &str, header: bool) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>) {
    let mut lines = text.lines().filter(|l| !l.trim().is_empty());
    let head: Vec<String> = if header { lines.next().map(|l| l.split_whitespace().map(String::from).collect()).unwrap_or_default() } else { vec![] };
    let rows: Vec<Vec<Option<String>>> = lines.map(|l| l.split_whitespace().map(|w| Some(w.to_string())).collect()).collect();
    let n = rows.iter().map(Vec::len).max().unwrap_or(0).max(head.len());
    let cols = (0..n)
        .map(|i| {
            ColMeta::new(
                head.get(i).cloned().unwrap_or_else(|| format!("column {}", i + 1)),
                if rows.iter().all(|r| r.get(i).and_then(|c| c.as_deref()).is_none_or(|c| c.parse::<f64>().is_ok())) { "number" } else { "string" },
            )
        })
        .collect();
    let rows = rows
        .into_iter()
        .map(|mut r| {
            r.resize(n, None);
            r
        })
        .collect();
    (cols, rows)
}

/// What a response shows: hits as documents, else an aggregation's buckets, else the body itself; the same as a
/// table; and the body as sent for Response. The note says which, when it isn't plain.
pub(super) fn shown(req: &Req, r: &Resp) -> (ResultSet, Option<String>) {
    let raw = r.pretty();
    let set = |docs: Vec<Value>, (columns, rows): (Vec<ColMeta>, Vec<Vec<Option<String>>>)| ResultSet {
        columns,
        rows,
        truncated: false,
        docs: Some(docs),
        raw: Some(raw.clone()),
        ..Default::default()
    };
    let Some(v) = r.value() else {
        if r.body.trim().is_empty() {
            return (ResultSet { raw: Some(raw), ..Default::default() }, None);
        }
        let header = req.path.split_once('?').is_some_and(|(_, q)| q.split('&').any(|p| p == "v" || p.starts_with("v=")));
        let t = cat_table(&r.body, header);
        return (
            ResultSet { columns: t.0, rows: t.1, truncated: false, docs: None, raw: Some(raw), ..Default::default() },
            (!header && req.bare().starts_with("_cat")).then(|| "Without ?v, _cat sends no header row, so the columns are numbered.".to_string()),
        );
    };
    if let Some(hits) = v.pointer("/hits/hits").and_then(Value::as_array) {
        if hits.is_empty() {
            if let Some((name, b)) = buckets(v) {
                let flat: Vec<Vec<(String, Value)>> = b
                    .iter()
                    .map(|x| {
                        let mut out = vec![];
                        // a sub-aggregation's value reads as its name: revenue, not revenue.value
                        if let Some(m) = x.as_object() {
                            for (k, y) in m {
                                match y.get("value") {
                                    Some(val) if y.as_object().is_some_and(|o| o.len() <= 2) => out.push((k.clone(), val.clone())),
                                    _ => out.extend(flatten(k, y)),
                                }
                            }
                        }
                        out
                    })
                    .collect();
                let note = format!("Buckets of aggregations.{name}. The search asked for no hits (size 0).");
                return (set(b.clone(), rows_of(&flat)), Some(note));
            }
        }
        let note = v.get("aggregations").map(|_| "The response has aggregations too: Response shows them.".to_string());
        return (set(hits.clone(), hits_table(hits)), note);
    }
    let (items, table) = rows_or_one(v, "");
    (set(items, table), None)
}

/// An error's title: "unknown query [match_phrse] did you mean …" reads "Elasticsearch doesn't know the query match_phrse";
/// anything else is the server's reason, capitalised
pub(super) fn titled(reason: &str, product: &str) -> String {
    let unknown = reason.strip_prefix("unknown ").and_then(|r| {
        let (what, rest) = r.split_once(" [")?;
        let name = rest.split(']').next()?;
        (!what.is_empty() && what.len() < 40 && !name.is_empty()).then(|| format!("{product} doesn't know the {what} {name}"))
    });
    unknown.unwrap_or_else(|| capitalise(reason))
}

/// "unknown query [match_phrse] did you mean [match_phrase]?", or "did you mean any of [match_phrase, match_none]?":
/// the request with the server's first suggestion in place of the typo, and that suggestion
pub(super) fn suggested(src: &str, reason: &str) -> Option<(String, String)> {
    let after = reason.split("did you mean ").nth(1)?;
    let mean = after.strip_prefix("any of ").unwrap_or(after).strip_prefix('[')?.split(']').next()?;
    let wrong = reason.split('[').nth(1)?.split(']').next()?;
    if wrong.is_empty() || wrong == mean || !src.contains(&format!("\"{wrong}\"")) {
        return None;
    }
    let mean = mean.split(',').next()?.trim();
    Some((src.replacen(&format!("\"{wrong}\""), &format!("\"{mean}\""), 1), mean.to_string()))
}

impl Console for EOpen {
    type Guard = super::guard::EsGuard;
    /// A cluster has no databases to pick: the cluster's name stands in for one
    fn stand_in(&self) -> String {
        self.cluster.clone()
    }
    fn body_type(r: &Req) -> &'static str {
        if r.ndjson() {
            NDJSON
        } else {
            JSON
        }
    }
    /// The server's error, as Dev Tools would show it: 400 parsing_exception: unknown query [x]. The reason is what
    /// follows the type, or the server's own words when it sent no error object.
    fn says(r: &Resp) -> Said {
        let v = r.value();
        let e = v.as_ref().and_then(|v| v.get("error"));
        let (what, reason) = match e {
            Some(Value::String(s)) => (s.clone(), s.clone()),
            Some(e) => {
                let root = e.get("root_cause").and_then(|r| r.get(0)).unwrap_or(e);
                let ty = root.get("type").and_then(Value::as_str).or(e.get("type").and_then(Value::as_str)).unwrap_or("");
                let reason = root.get("reason").and_then(Value::as_str).or(e.get("reason").and_then(Value::as_str)).unwrap_or("");
                // a search's failure says little at the top: the shard's cause says what was wrong
                let cause = e.get("caused_by").and_then(|c| c.get("reason")).and_then(Value::as_str).filter(|c| *c != reason);
                let reason = match cause {
                    Some(c) if ty == "search_phase_execution_exception" => c,
                    _ => reason,
                };
                (format!("{ty}: {reason}"), reason.to_string())
            }
            None if r.body.trim().is_empty() => (String::new(), String::new()),
            None => {
                let line: String = r.body.lines().next().unwrap_or("").chars().take(300).collect();
                (line.clone(), line)
            }
        };
        Said::new(format!("{} {what}", r.status).trim().to_string(), reason)
    }
    /// A reply in a few words for the console history: 8 hits, 10 buckets, 3,120 deleted, green, 6 lines
    fn short(r: &Resp) -> String {
        if !r.ok() {
            return r.line();
        }
        let Some(v) = r.value() else {
            let n = r.body.lines().filter(|l| !l.trim().is_empty()).count();
            return if r.body.is_empty() { r.line() } else { console::count(n, "line") };
        };
        if let Some(h) = v.pointer("/hits/hits").and_then(Value::as_array) {
            if h.is_empty() {
                if let Some((_, b)) = buckets(v) {
                    return console::count(b.len(), "bucket");
                }
            }
            return console::count(h.len(), "hit");
        }
        for k in ["deleted", "updated", "created"] {
            if let (Some(n), true) = (v.get(k).and_then(Value::as_u64), v.get("total").is_some()) {
                return format!("{} {k}", console::thousands(n));
            }
        }
        if let Some(n) = v.get("count").and_then(Value::as_u64) {
            return console::thousands(n);
        }
        if let Some(s) = v.get("result").and_then(Value::as_str) {
            return s.to_string();
        }
        if v.get("items").and_then(Value::as_array).is_some() {
            return console::count(v["items"].as_array().map_or(0, Vec::len), "item");
        }
        if v.get("acknowledged").and_then(Value::as_bool) == Some(true) {
            return "acknowledged".into();
        }
        if let Some(s) = v.get("status").and_then(Value::as_str) {
            return s.to_string();
        }
        match &v {
            Value::Array(a) => console::count(a.len(), "item"),
            _ => console::count(r.body.len(), "byte"),
        }
    }
    fn product(&self) -> &'static str {
        self.product
    }
    fn from(&self, conn: &Conn) -> String {
        format!("from {} ({}, cluster {})", conn.name, self.server, self.cluster)
    }
    fn history_db(&self) -> String {
        self.cluster.clone()
    }
    fn refused(&self, src: &str, reason: &str) -> Refused {
        let product = self.product;
        let fix = suggested(src, reason);
        Refused {
            title: titled(reason.lines().next().unwrap_or(""), product),
            hint: fix.as_ref().map(|_| format!("{product} read the request and ran nothing.")),
            fix,
        }
    }
    fn reply(r: &Req, _write: bool, resp: &Resp, ms: u64) -> Reply {
        let (mut set, note) = shown(r, resp);
        set.note = note.clone();
        let took = resp.value().and_then(|v| v.get("took").and_then(Value::as_u64));
        Reply {
            set,
            line: format!("{} in {}", Self::short(resp), took.map(|t| format!("{t} ms (took)")).unwrap_or(format!("{ms} ms"))),
            notes: note.into_iter().collect(),
        }
    }
    fn affected(resp: &Resp) -> Option<u64> {
        let v = resp.value()?;
        ["deleted", "updated", "created"].iter().map(|k| v.get(*k).and_then(Value::as_u64).unwrap_or(0)).reduce(|a, b| a + b).filter(|n| *n > 0)
    }
}

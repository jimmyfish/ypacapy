//! Values, as redis-cli shows them: text, quoted strings and nested replies, and a reply as a table shaped by the
//! command that asked.

use super::cli::Cmd;
use super::*;

/// A value as text: itself when it is UTF-8, else redis-cli's escapes (\x00)
pub fn text(b: &[u8]) -> String {
    match std::str::from_utf8(b) {
        Ok(s) => s.to_string(),
        Err(_) => escaped(b),
    }
}

fn escaped(b: &[u8]) -> String {
    let mut s = String::new();
    for ch in String::from_utf8_lossy(b).chars() {
        if ch == char::REPLACEMENT_CHARACTER {
            // the bytes behind it are not UTF-8: show them one by one
            break;
        }
        s.push(ch);
    }
    if s.len() == b.len() || std::str::from_utf8(b).is_ok() {
        return s;
    }
    b.iter().map(|&c| if c.is_ascii_graphic() || c == b' ' { (c as char).to_string() } else { format!("\\x{c:02x}") }).collect()
}

/// redis-cli's quoted string: "a\"b\n"
pub(super) fn quoted(b: &[u8]) -> String {
    let mut s = String::from("\"");
    let t = std::str::from_utf8(b);
    match t {
        Ok(t) => {
            for ch in t.chars() {
                match ch {
                    '"' => s += "\\\"",
                    '\\' => s += "\\\\",
                    '\n' => s += "\\n",
                    '\r' => s += "\\r",
                    '\t' => s += "\\t",
                    '\u{7}' => s += "\\a",
                    '\u{8}' => s += "\\b",
                    c if c.is_control() => s += &format!("\\x{:02x}", c as u32),
                    c => s.push(c),
                }
            }
        }
        Err(_) => {
            for &c in b {
                match c {
                    b'"' => s += "\\\"",
                    b'\\' => s += "\\\\",
                    c if c.is_ascii_graphic() || c == b' ' => s.push(c as char),
                    c => s += &format!("\\x{c:02x}"),
                }
            }
        }
    }
    s.push('"');
    s
}

/// The reply as redis-cli prints it, one line per entry, nested arrays indented under their number
fn raw_lines(v: &Value) -> Vec<String> {
    match v {
        Value::Nil => vec!["(nil)".into()],
        Value::Int(n) => vec![format!("(integer) {n}")],
        Value::BulkString(b) => vec![quoted(b)],
        Value::SimpleString(s) => vec![s.clone()],
        Value::Okay => vec!["OK".into()],
        Value::Double(d) => vec![format!("(double) {d}")],
        Value::Boolean(b) => vec![format!("({b})")],
        Value::VerbatimString { text, .. } => text.lines().map(String::from).collect(),
        Value::ServerError(e) => vec![format!("(error) {} {}", e.code(), e.details().unwrap_or(""))],
        Value::Attribute { data, .. } => raw_lines(data),
        Value::Array(a) | Value::Set(a) | Value::Push { data: a, .. } => numbered(a.iter().map(raw_lines).collect(), ")"),
        Value::Map(m) => numbered(
            m.iter()
                .map(|(k, v)| {
                    let mut l = raw_lines(k);
                    let r = raw_lines(v);
                    let last = l.pop().unwrap_or_default();
                    l.push(format!("{last} => {}", r.first().cloned().unwrap_or_default()));
                    l.extend(r.into_iter().skip(1));
                    l
                })
                .collect(),
            "#",
        ),
        other => vec![format!("{other:?}")],
    }
}

fn numbered(items: Vec<Vec<String>>, mark: &str) -> Vec<String> {
    if items.is_empty() {
        return vec!["(empty array)".into()];
    }
    let w = items.len().to_string().len();
    let mut out = vec![];
    for (i, lines) in items.into_iter().enumerate() {
        let p = format!("{:>w$}{mark} ", i + 1);
        for (j, l) in lines.into_iter().enumerate() {
            out.push(if j == 0 { format!("{p}{l}") } else { format!("{}{l}", " ".repeat(p.len())) });
        }
    }
    out
}

pub fn raw(v: &Value) -> String {
    raw_lines(v).join("\n")
}

/// One value for a table cell: text as it is; a nested reply on one line
pub(super) fn cell(v: &Value) -> Option<String> {
    match v {
        Value::Nil => None,
        Value::Int(n) => Some(n.to_string()),
        Value::BulkString(b) => Some(text(b)),
        Value::SimpleString(s) => Some(s.clone()),
        Value::Okay => Some("OK".into()),
        Value::Double(d) => Some(d.to_string()),
        Value::Boolean(b) => Some(b.to_string()),
        Value::VerbatimString { text, .. } => Some(text.clone()),
        Value::Array(a) | Value::Set(a) => Some(format!(
            "[{}]",
            a.iter()
                .map(|x| match x {
                    Value::BulkString(b) => quoted(b),
                    o => cell(o).unwrap_or_else(|| "nil".into()),
                })
                .collect::<Vec<_>>()
                .join(", ")
        )),
        other => Some(raw(other).replace('\n', " ")),
    }
}

pub(super) fn col(name: &str, ty: &str) -> ColMeta {
    ColMeta::new(name, ty)
}

fn items(v: &Value) -> Option<&Vec<Value>> {
    match v {
        Value::Array(a) | Value::Set(a) => Some(a),
        _ => None,
    }
}

/// pairs of a flat array: field value field value …
pub(super) fn pairs(a: &[Value], left: &str, right: (&str, &str)) -> Table {
    (vec![col(left, "string"), col(right.0, right.1)], a.chunks(2).map(|p| vec![cell(&p[0]), p.get(1).and_then(cell)]).collect())
}

/// A stream's entries ([id, [field, value, …]] each): the id, then a column per field in first-seen order
/// columns and rows of a table
pub(super) type Table = (Vec<ColMeta>, Vec<Vec<Option<String>>>);

pub(super) fn entries(a: &[Value]) -> Option<Table> {
    let mut fields: Vec<String> = vec![];
    let mut parsed = vec![];
    for e in a {
        let pair = items(e)?;
        let (id, kv) = (pair.first().and_then(cell)?, items(pair.get(1)?)?);
        let kv: Vec<(String, Option<String>)> = kv.chunks(2).map(|p| (cell(&p[0]).unwrap_or_default(), p.get(1).and_then(cell))).collect();
        for (k, _) in &kv {
            if !fields.contains(k) {
                fields.push(k.clone());
            }
        }
        parsed.push((id, kv));
    }
    let mut cols = vec![col("id", "stream id")];
    cols.extend(fields.iter().map(|f| col(f, "string")));
    let rows = parsed
        .into_iter()
        .map(|(id, kv)| std::iter::once(Some(id)).chain(fields.iter().map(|f| kv.iter().find(|(k, _)| k == f).and_then(|(_, v)| v.clone()))).collect())
        .collect();
    Some((cols, rows))
}

/// The table for one reply, shaped by the command that asked: pairs for HGETALL and WITHSCORES, the items of a
/// SCAN, the fields of INFO, a column per field for stream entries, else one row per element. Also a note.
pub(super) fn table(c: &Cmd, v: &Value) -> (Vec<ColMeta>, Vec<Vec<Option<String>>>, Option<String>) {
    let name = c.name();
    let n = name.as_str();
    let scalar = |ty: &str| (vec![col("value", ty)], vec![vec![cell(v)]], None);
    match v {
        Value::Int(_) => return (vec![col("integer", "integer")], vec![vec![cell(v)]], None),
        Value::Double(_) => return scalar("double"),
        Value::BulkString(b) if n == "INFO" || (n == "CLIENT" && c.upper(1).as_deref() == Some("LIST")) => {
            let t = text(b);
            if n == "INFO" {
                let rows = t.lines().filter_map(|l| l.split_once(':')).map(|(k, x)| vec![Some(k.to_string()), Some(x.trim().to_string())]).collect();
                return (vec![col("field", "string"), col("value", "string")], rows, None);
            }
            return (vec![col("client", "string")], t.lines().map(|l| vec![Some(l.to_string())]).collect(), None);
        }
        Value::Array(_) | Value::Set(_) => {}
        _ => return scalar("string"),
    }
    let a = items(v).unwrap();
    // SCAN family: [cursor, [items]]
    if matches!(n, "SCAN" | "HSCAN" | "SSCAN" | "ZSCAN") && a.len() == 2 {
        let cursor = cell(&a[0]).unwrap_or_default();
        let note = Some(if cursor == "0" {
            "Cursor 0, so the scan is done".to_string()
        } else {
            format!("Next cursor {cursor}. Run again with it for the next batch")
        });
        let list = items(&a[1]).cloned().unwrap_or_default();
        let (cols, rows) = match n {
            "HSCAN" if !c.has("NOVALUES") => pairs(&list, "field", ("value", "string")),
            "ZSCAN" => pairs(&list, "member", ("score", "double")),
            "SCAN" => (vec![col("key", "string")], list.iter().map(|x| vec![cell(x)]).collect()),
            _ => (vec![col("member", "string")], list.iter().map(|x| vec![cell(x)]).collect()),
        };
        return (cols, rows, note);
    }
    let with_scores = c.has("WITHSCORES") || matches!(n, "ZPOPMIN" | "ZPOPMAX");
    if n.starts_with('Z') && with_scores && a.iter().all(|x| !matches!(x, Value::Array(_))) {
        let (c, r) = pairs(a, "member", ("score", "double"));
        return (c, r, None);
    }
    if matches!(n, "HGETALL" | "CONFIG") || (n == "HRANDFIELD" && c.has("WITHVALUES")) {
        let (c, r) = pairs(a, "field", ("value", "string"));
        return (c, r, None);
    }
    if matches!(n, "XRANGE" | "XREVRANGE") {
        if let Some((c, r)) = entries(a) {
            return (c, r, None);
        }
    }
    let head = match n {
        "KEYS" => "key",
        "SMEMBERS" | "SRANDMEMBER" | "SINTER" | "SUNION" | "SDIFF" | "ZRANGE" | "ZREVRANGE" | "ZRANGEBYSCORE" | "ZREVRANGEBYSCORE" | "ZRANGEBYLEX"
        | "ZREVRANGEBYLEX" => "member",
        "HKEYS" => "field",
        _ => "value",
    };
    (vec![col(head, "string")], a.iter().map(|x| vec![cell(x)]).collect(), None)
}

pub(super) fn summary(v: &Value) -> String {
    match v {
        Value::Nil => "(nil)".into(),
        Value::Int(n) => format!("(integer) {n}"),
        Value::Okay => "OK".into(),
        Value::SimpleString(s) => s.clone(),
        Value::BulkString(b) => format!("a string of {} byte{}", b.len(), if b.len() == 1 { "" } else { "s" }),
        Value::Array(a) | Value::Set(a) => console::count(a.len(), "element"),
        Value::Double(d) => format!("(double) {d}"),
        _ => "a reply".into(),
    }
}

pub(super) fn query(c: &Cmd) -> ::redis::Cmd {
    let mut q = ::redis::cmd(&String::from_utf8_lossy(&c.args[0]));
    for a in &c.args[1..] {
        q.arg(a.as_slice());
    }
    q
}

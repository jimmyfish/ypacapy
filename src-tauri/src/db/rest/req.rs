//! The Elasticsearch and OpenSearch console's text, read the way Kibana Dev Tools reads it: a request is a method
//! line (`GET orders/_search`), then its body up to the next method line. `#` and `//` lines are comments. A body
//! is JSON, or one JSON object per line for _bulk and _msearch. `"""` strings (Dev Tools' triple quotes) become JSON
//! strings. Nothing is evaluated: each request goes to the server as its method, path and body.
//!
//! What each request does, for the write guard, is the engine's own: elastic/guard.rs, qdrant/guard.rs.

use crate::db::text_err::TextErr;

/// One request of the console text
#[derive(Debug, Clone, PartialEq)]
pub struct Req {
    /// GET, POST, PUT, DELETE, HEAD, PATCH
    pub method: String,
    /// without the leading slash, query string included: orders/_search?size=5
    pub path: String,
    /// the body as sent: JSON, or NDJSON lines ending in a newline
    pub body: Option<String>,
    /// 0-based line of the method line
    pub line: usize,
}

impl Req {
    /// The path without its query string
    pub fn bare(&self) -> &str {
        self.path.split('?').next().unwrap_or("")
    }
    /// The path's segments, without empty ones
    pub fn segs(&self) -> Vec<&str> {
        self.bare().split('/').filter(|s| !s.is_empty()).collect()
    }
    /// The request line only: GET orders/_search
    pub fn head(&self) -> String {
        format!("{} {}", self.method, self.path)
    }
    /// _bulk, _msearch and their kin take one JSON object per line
    pub fn ndjson(&self) -> bool {
        self.segs().iter().any(|s| matches!(*s, "_bulk" | "_msearch")) || self.bare().ends_with("_msearch/template")
    }
}

/// PATCH for Qdrant (PATCH collections/<name>), which reads its console text the same way
const METHODS: [&str; 6] = ["GET", "POST", "PUT", "DELETE", "HEAD", "PATCH"];

/// A method line: the method (any case), spaces, the path, nothing after it but spaces
fn method_line(line: &str) -> Option<(String, String)> {
    let t = line.trim();
    let (m, rest) = t.split_once(char::is_whitespace).unwrap_or((t, ""));
    let m = m.to_ascii_uppercase();
    if !METHODS.contains(&m.as_str()) {
        return None;
    }
    let path = rest.trim();
    if path.contains(char::is_whitespace) {
        return None;
    }
    Some((m, path.trim_start_matches('/').to_string()))
}

fn comment(line: &str) -> bool {
    let t = line.trim_start();
    t.starts_with('#') || t.starts_with("//")
}

/// Dev Tools' """triple quoted""" strings as JSON strings
fn triple_quotes(body: &str, line: usize) -> Result<String, TextErr> {
    if !body.contains("\"\"\"") {
        return Ok(body.to_string());
    }
    let mut out = String::new();
    let mut rest = body;
    while let Some(i) = rest.find("\"\"\"") {
        out.push_str(&rest[..i]);
        let after = &rest[i + 3..];
        let Some(j) = after.find("\"\"\"") else {
            return Err(TextErr::new("A \"\"\" string is not closed", line, None));
        };
        out.push_str(&serde_json::to_string(&after[..j]).unwrap_or_default());
        rest = &after[j + 3..];
    }
    out.push_str(rest);
    Ok(out)
}

/// The examples a parse error gives: for a stray line before the first request, and for text with no request
pub struct Examples {
    pub request: &'static str,
    pub first: &'static str,
}

/// Elasticsearch's examples. Other engines on this text (Qdrant) give their own.
pub const ES_EXAMPLES: Examples = Examples { request: "GET orders/_search", first: "GET _cat/indices?v" };

/// The text into its requests, with Elasticsearch's examples in its errors (the tests' way in; a run gives its
/// engine's examples)
#[cfg(test)]
pub fn parse(src: &str) -> Result<Vec<Req>, TextErr> {
    parse_with(src, &ES_EXAMPLES)
}

/// The text into its requests. Text before the first method line that isn't blank or a comment is an error.
pub fn parse_with(src: &str, ex: &Examples) -> Result<Vec<Req>, TextErr> {
    let mut out: Vec<Req> = vec![];
    let mut body: Vec<&str> = vec![];
    let finish = |out: &mut Vec<Req>, body: &mut Vec<&str>| -> Result<(), TextErr> {
        let Some(r) = out.last_mut() else { return Ok(()) };
        let text = body.drain(..).collect::<Vec<_>>().join("\n");
        if text.trim().is_empty() {
            return Ok(());
        }
        let text = triple_quotes(&text, r.line + 1)?;
        if r.ndjson() {
            // one object per line: each JSON value on one line, whatever the typing spread over several
            let mut parts = vec![];
            for v in serde_json::Deserializer::from_str(&text).into_iter::<serde_json::Value>() {
                let v = v.map_err(|e| TextErr::new(format!("The body isn't JSON: {e}"), r.line + e.line(), None))?;
                parts.push(v.to_string());
            }
            r.body = Some(parts.join("\n") + "\n");
        } else {
            let v: serde_json::Value = serde_json::from_str(&text).map_err(|e| TextErr::new(format!("The body isn't JSON: {e}"), r.line + e.line(), None))?;
            r.body = Some(serde_json::to_string_pretty(&v).unwrap_or(text));
        }
        Ok(())
    };
    let mut in_triple = false;
    for (n, line) in src.lines().enumerate() {
        if !in_triple {
            if let Some((method, path)) = method_line(line) {
                finish(&mut out, &mut body)?;
                out.push(Req { method, path, body: None, line: n });
                continue;
            }
            if out.is_empty() {
                if line.trim().is_empty() || comment(line) {
                    continue;
                }
                return Err(TextErr::new(format!("A request starts with a method and a path, such as {}", ex.request), n, None));
            }
            if comment(line) {
                continue;
            }
        }
        body.push(line);
        if line.matches("\"\"\"").count() % 2 == 1 {
            in_triple = !in_triple;
        }
    }
    finish(&mut out, &mut body)?;
    if out.is_empty() {
        return Err(TextErr::new(format!("There is no request to send. Start with a method and a path, such as {}", ex.first), 0, None));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn one(src: &str) -> Req {
        parse(src).unwrap().remove(0)
    }

    #[test]
    fn reads_requests_and_bodies() {
        let r = parse("# big orders\nGET orders/_search\n{\n  \"size\": 2\n}\n\nget /_cat/indices?v\n").unwrap();
        assert_eq!(r.len(), 2);
        assert_eq!((r[0].method.as_str(), r[0].path.as_str(), r[0].line), ("GET", "orders/_search", 1));
        assert_eq!(serde_json::from_str::<serde_json::Value>(r[0].body.as_deref().unwrap()).unwrap()["size"], 2);
        assert_eq!((r[1].method.as_str(), r[1].path.as_str(), r[1].body.as_deref()), ("GET", "_cat/indices?v", None));
    }

    #[test]
    fn bulk_bodies_are_one_object_per_line() {
        let r = one("POST _bulk\n{ \"index\": { \"_index\": \"t\" } }\n{\n  \"a\": 1\n}\n");
        assert_eq!(r.body.as_deref(), Some("{\"index\":{\"_index\":\"t\"}}\n{\"a\":1}\n"));
    }

    #[test]
    fn triple_quotes_become_strings() {
        let r = one("POST _sql\n{ \"query\": \"\"\"select \"a\" from t\"\"\" }");
        assert_eq!(serde_json::from_str::<serde_json::Value>(r.body.as_deref().unwrap()).unwrap()["query"], "select \"a\" from t");
    }

    #[test]
    fn bad_json_and_stray_text_are_errors() {
        assert_eq!(parse("GET x/_search\n{ \"a\" 1 }").unwrap_err().line, 1);
        assert!(parse("orders/_search").is_err());
        assert!(parse("  \n# nothing").is_err());
    }
}

//! PartiQL as ypacapy reads it, with no I/O: the run cut into statements, and what one statement reads or writes
//! (its table, the index it names, the attributes its where gives with = and the ones it filters on). Read from
//! tokens, never a regex: quotes, `<<…>>` bags and `{'k': v}` tuples are taken whole. DynamoDB parses the text
//! itself; this is only enough to say whether a select is a Query or a scan, and to name the index that would make
//! it one.

/// What a statement does, by its first word
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verb {
    Select,
    Insert,
    Update,
    Delete,
    Exists,
    Other,
}

/// What one statement reads or writes
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Target {
    pub verb: Verb,
    /// the table, as the statement names it (quotes taken off)
    pub table: String,
    /// `"table"."index"`: the index it reads
    pub index: Option<String>,
    /// attributes the where gives with `=` (or `IN`), in its top-level ANDs
    pub eq: Vec<String>,
    /// every attribute the where names, in the order it names them
    pub filtered: Vec<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Kind {
    /// a bare word: a keyword, a name, a function
    Word,
    /// "name"
    Quoted,
    /// 'text'
    Str,
    Num,
    /// = < > <= >= <> != << >>
    Op,
    /// ( [ {
    Open,
    /// ) ] }
    Close,
    Semi,
    /// anything else, one character: , . ? * :
    Punct,
}

#[derive(Debug, Clone)]
struct Tok {
    kind: Kind,
    /// the word, the name or the text without its quotes; a punctuation mark as itself
    text: String,
    /// where it is in the statement, in bytes
    start: usize,
    end: usize,
    /// how many brackets it is inside
    depth: usize,
}

impl Tok {
    /// This bare word, in any case
    fn is(&self, word: &str) -> bool {
        self.kind == Kind::Word && self.text.eq_ignore_ascii_case(word)
    }
    fn punct(&self, c: &str) -> bool {
        self.kind == Kind::Punct && self.text == c
    }
    /// A name: a quoted one, or a bare word
    fn name(&self) -> bool {
        matches!(self.kind, Kind::Word | Kind::Quoted)
    }
}

/// A quoted run ('…' or "…", the quote doubled inside): its text, and where it ends
fn quoted(s: &str, from: usize, q: char) -> (String, usize) {
    let mut text = String::new();
    let mut it = s[from + 1..].char_indices().peekable();
    while let Some((i, c)) = it.next() {
        if c == q {
            if it.peek().is_some_and(|&(_, n)| n == q) {
                it.next();
                text.push(q);
                continue;
            }
            return (text, from + 1 + i + 1);
        }
        text.push(c);
    }
    // never closed: the rest is the text
    (text, s.len())
}

/// The statement's tokens, comments (-- and /* */) left out
fn tokens(s: &str) -> Vec<Tok> {
    let mut out = vec![];
    let mut depth = 0usize;
    let b = s.as_bytes();
    let mut i = 0;
    while i < s.len() {
        let c = s[i..].chars().next().unwrap_or(' ');
        let n = c.len_utf8();
        let next = b.get(i + 1).copied().map(char::from);
        if c.is_whitespace() {
            i += n;
            continue;
        }
        if c == '-' && next == Some('-') {
            i = s[i..].find('\n').map_or(s.len(), |e| i + e);
            continue;
        }
        if c == '/' && next == Some('*') {
            i = s[i + 2..].find("*/").map_or(s.len(), |e| i + 2 + e + 2);
            continue;
        }
        let mut push = |kind: Kind, text: String, end: usize, depth: usize| out.push(Tok { kind, text, start: i, end, depth });
        if c == '\'' || c == '"' {
            let (text, end) = quoted(s, i, c);
            push(if c == '\'' { Kind::Str } else { Kind::Quoted }, text, end, depth);
            i = end;
        } else if c.is_alphabetic() || c == '_' {
            let end = s[i..].find(|x: char| !(x.is_alphanumeric() || x == '_' || x == '$')).map_or(s.len(), |e| i + e);
            push(Kind::Word, s[i..end].to_string(), end, depth);
            i = end;
        } else if c.is_ascii_digit() {
            let end = s[i..].find(|x: char| !(x.is_ascii_alphanumeric() || x == '.')).map_or(s.len(), |e| i + e);
            push(Kind::Num, s[i..end].to_string(), end, depth);
            i = end;
        } else if matches!((c, next), ('<', Some('<' | '=' | '>')) | ('>', Some('>' | '=')) | ('!', Some('='))) {
            push(Kind::Op, s[i..i + 2].to_string(), i + 2, depth);
            i += 2;
        } else if matches!(c, '=' | '<' | '>') {
            push(Kind::Op, c.to_string(), i + 1, depth);
            i += 1;
        } else if matches!(c, '(' | '[' | '{') {
            push(Kind::Open, c.to_string(), i + 1, depth);
            depth += 1;
            i += 1;
        } else if matches!(c, ')' | ']' | '}') {
            depth = depth.saturating_sub(1);
            push(Kind::Close, c.to_string(), i + 1, depth);
            i += 1;
        } else if c == ';' {
            push(Kind::Semi, ";".into(), i + 1, depth);
            i += 1;
        } else {
            push(Kind::Punct, c.to_string(), i + n, depth);
            i += n;
        }
    }
    out
}

/// The run's statements: cut at each `;` outside quotes, trimmed, blank ones (and ones of comments only) dropped
pub fn statements(text: &str) -> Vec<String> {
    let mut out = vec![];
    let mut from = 0;
    let mut piece = |a: usize, b: usize| {
        let p = text[a..b].trim();
        if !tokens(p).is_empty() {
            out.push(p.to_string());
        }
    };
    for t in tokens(text).iter().filter(|t| t.kind == Kind::Semi) {
        piece(from, t.start);
        from = t.end;
    }
    piece(from, text.len());
    out
}

/// The verb a first word gives
fn verb_of(t: Option<&Tok>) -> Verb {
    match t.filter(|t| t.kind == Kind::Word).map(|t| t.text.to_ascii_uppercase()).as_deref() {
        Some("SELECT") => Verb::Select,
        Some("INSERT") => Verb::Insert,
        Some("UPDATE") => Verb::Update,
        Some("DELETE") => Verb::Delete,
        Some("EXISTS") => Verb::Exists,
        _ => Verb::Other,
    }
}

/// The table (and index) named at `at`: `"orders"`, `orders`, `"orders"."by_status"`. Its tokens' span too.
fn name_at(t: &[Tok], at: usize) -> Option<(String, Option<String>, usize, usize)> {
    let first = t.get(at).filter(|x| x.name())?;
    match (t.get(at + 1), t.get(at + 2)) {
        (Some(dot), Some(ix)) if dot.punct(".") && ix.name() => Some((first.text.clone(), Some(ix.text.clone()), first.start, ix.end)),
        _ => Some((first.text.clone(), None, first.start, first.end)),
    }
}

/// The first bare `word` at `depth`, from `from` on
fn find(t: &[Tok], from: usize, depth: usize, word: &str) -> Option<usize> {
    (from..t.len()).find(|&i| t[i].depth == depth && t[i].is(word))
}

/// Words of PartiQL's where that are never attributes
const WHERE_WORDS: &[&str] = &["AND", "OR", "NOT", "IN", "BETWEEN", "IS", "MISSING", "NULL", "TRUE", "FALSE"];

/// What the where's tokens say: the attributes given with = (or IN) in its top-level ANDs, and every attribute it
/// names. `base`: the where's own depth.
fn read_where(w: &[Tok], base: usize) -> (Vec<String>, Vec<String>) {
    let mut filtered: Vec<String> = vec![];
    for (i, x) in w.iter().enumerate() {
        let after_dot = i > 0 && w[i - 1].punct(".");
        let call = w.get(i + 1).is_some_and(|n| n.kind == Kind::Open && n.text == "(");
        let keyword = x.kind == Kind::Word && WHERE_WORDS.iter().any(|k| x.is(k));
        if x.name() && !after_dot && !call && !keyword && !filtered.contains(&x.text) {
            filtered.push(x.text.clone());
        }
    }
    // the top-level conjuncts: cut at AND, except the one BETWEEN … AND … takes
    let mut parts: Vec<&[Tok]> = vec![];
    let (mut from, mut between) = (0, false);
    for (i, x) in w.iter().enumerate() {
        if x.depth != base {
            continue;
        }
        if x.is("BETWEEN") {
            between = true;
        } else if x.is("AND") {
            if between {
                between = false;
            } else {
                parts.push(&w[from..i]);
                from = i + 1;
            }
        }
    }
    parts.push(&w[from..]);
    // a top-level OR anywhere: no conjunct pins an attribute down
    if w.iter().any(|x| x.depth == base && x.is("OR")) {
        return (vec![], filtered);
    }
    let mut eq: Vec<String> = vec![];
    for p in parts {
        let attr = match p {
            [a, op, ..] if a.name() && !(a.kind == Kind::Word && WHERE_WORDS.iter().any(|k| a.is(k))) && ((op.kind == Kind::Op && op.text == "=") || op.is("IN")) => Some(&a.text),
            // 'C#1' = "customer_id"
            [v, op, a] if matches!(v.kind, Kind::Str | Kind::Num) || v.punct("?") => (op.kind == Kind::Op && op.text == "=" && a.kind == Kind::Quoted).then_some(&a.text),
            _ => None,
        };
        if let Some(a) = attr.filter(|a| !eq.contains(a)) {
            eq.push(a.clone());
        }
    }
    (eq, filtered)
}

/// What the statement reads or writes; None when it names no table
pub fn target(stmt: &str) -> Option<Target> {
    let t = tokens(stmt);
    let verb = verb_of(t.first());
    // EXISTS(SELECT …): the select inside is what it reads
    let start = match verb {
        Verb::Exists => t.iter().position(|x| x.is("SELECT"))?,
        _ => 0,
    };
    let base = t.get(start)?.depth;
    let at = match verb {
        Verb::Select | Verb::Exists | Verb::Delete => find(&t, start + 1, base, "FROM")? + 1,
        Verb::Insert => find(&t, start + 1, base, "INTO")? + 1,
        Verb::Update => start + 1,
        Verb::Other => return None,
    };
    let (table, index, _, _) = name_at(&t, at)?;
    let (eq, filtered) = match find(&t, at, base, "WHERE") {
        Some(w) => {
            // the where ends at RETURNING or ORDER BY, or where the EXISTS's bracket closes
            let end = (w + 1..t.len()).find(|&i| t[i].depth < base || (t[i].depth == base && (t[i].is("RETURNING") || t[i].is("ORDER")))).unwrap_or(t.len());
            read_where(&t[w + 1..end], base)
        }
        None => (vec![], vec![]),
    };
    Some(Target { verb, table, index, eq, filtered })
}

/// The attributes a select lists, in its order; None for `*`, or a list with more than plain names in it
pub fn projection(stmt: &str) -> Option<Vec<String>> {
    let t = tokens(stmt);
    if verb_of(t.first()) != Verb::Select {
        return None;
    }
    let from = find(&t, 1, 0, "FROM")?;
    let list = &t[1..from];
    let mut out = vec![];
    for item in list.split(|x| x.depth == 0 && x.punct(",")) {
        match item {
            [x] if x.name() => out.push(x.text.clone()),
            _ => return None,
        }
    }
    (!out.is_empty()).then_some(out)
}

/// A name as PartiQL quotes it
fn quote(name: &str) -> String {
    format!("\"{}\"", name.replace('"', "\"\""))
}

/// The statement reading `index` of `table` instead: the first FROM's `"orders"` becomes `"orders"."by_status"`.
/// The text is unchanged when it has no FROM.
pub fn with_index(stmt: &str, table: &str, index: &str) -> String {
    let t = tokens(stmt);
    let Some(from) = t.iter().position(|x| x.is("FROM")) else {
        return stmt.to_string();
    };
    match name_at(&t, from + 1) {
        Some((_, _, start, end)) => format!("{}{}.{}{}", &stmt[..start], quote(table), quote(index), &stmt[end..]),
        None => stmt.to_string(),
    }
}

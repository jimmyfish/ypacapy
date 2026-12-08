//! Supabase's Transaction pooler (Supavisor on 6543): each run can get another server connection, so the tab's schema
//! goes in the same text as the run, and a SET from an earlier run is gone by the next one. What's here reads a run's
//! text and its error for that: the SET a run made, the table an error names, the fix that names the schema.

use super::{quote_ident, Recover, RunError};
use crate::conns::Engine;

/// A run on the Transaction pooler, as its error needs it
pub(in crate::db) struct TxRun<'a> {
    /// characters sent before the person's text (tx_lead's SET), 0 when nothing was
    pub lead: usize,
    /// the schema picked for the tab, None for none
    pub schema: Option<&'a str>,
    /// the schema the last run's own SET named (Open::tx_path), when one did
    pub remembered: Option<&'a str>,
    /// the text as typed, without the row limit ypacapy adds: what the Fix rewrites
    pub typed: &'a str,
}

/// What goes before the run's text on the Transaction pooler: the tab's schema, set in the same text so it lands on
/// the same server connection as the run. `set local`: the server connection goes back to the pool after the run, and
/// a plain SET would stay on it for whoever gets it next. None without a schema, or for public (the server's own
/// search_path already finds it), so a plain run stays one statement: VACUUM and CREATE INDEX CONCURRENTLY can't run
/// in the transaction a second statement makes.
pub(in crate::db) fn tx_lead(schema: Option<&str>) -> Option<String> {
    schema.filter(|s| !s.is_empty() && *s != "public").map(|s| format!("set local search_path to {}; ", quote_ident(Engine::Postgres, s)))
}

/// A piece of a SET statement, as search_path_set reads it
#[derive(Debug, PartialEq)]
enum Piece {
    /// an unquoted word, lower-cased the way PostgreSQL folds it
    Word(String),
    /// a "quoted identifier" or a 'string', its inside as written
    Quoted(String),
    Comma,
    Equals,
    Semicolon,
}

/// The text cut into Pieces, comments dropped; None for anything a SET of search_path never holds
fn pieces(sql: &str) -> Option<Vec<Piece>> {
    let mut out = vec![];
    let mut it = sql.chars().peekable();
    while let Some(c) = it.next() {
        match c {
            c if c.is_whitespace() => {}
            '-' if it.peek() == Some(&'-') => {
                for c in it.by_ref() {
                    if c == '\n' {
                        break;
                    }
                }
            }
            '/' if it.peek() == Some(&'*') => {
                it.next();
                let mut prev = ' ';
                loop {
                    let c = it.next()?;
                    if prev == '*' && c == '/' {
                        break;
                    }
                    prev = c;
                }
            }
            '"' | '\'' => {
                let mut inside = String::new();
                loop {
                    match it.next()? {
                        // a doubled quote is the quote itself
                        q if q == c && it.peek() == Some(&c) => {
                            it.next();
                            inside.push(c);
                        }
                        q if q == c => break,
                        x => inside.push(x),
                    }
                }
                out.push(Piece::Quoted(inside));
            }
            ',' => out.push(Piece::Comma),
            '=' => out.push(Piece::Equals),
            ';' => out.push(Piece::Semicolon),
            c if c.is_alphanumeric() || c == '_' || c == '$' => {
                let mut w = c.to_lowercase().to_string();
                while let Some(&n) = it.peek().filter(|n| n.is_alphanumeric() || **n == '_' || **n == '$') {
                    w.extend(n.to_lowercase());
                    it.next();
                }
                out.push(Piece::Word(w));
            }
            _ => return None,
        }
    }
    Some(out)
}

/// A run whose only statement is `set [session] search_path to|= a[, b …][;]`: the first schema it names, unquoted
/// ("My Schema", storage). `set local` lasts only for its transaction, so it's None, as is any other text. "$user"
/// stands for the role's own schema, not a schema's name, so the one after it is taken.
pub(in crate::db) fn search_path_set(sql: &str) -> Option<String> {
    let p = pieces(sql)?;
    let word = |i: usize, w: &str| matches!(p.get(i), Some(Piece::Word(x)) if x == w);
    if !word(0, "set") {
        return None;
    }
    let mut i = 1 + usize::from(word(1, "session"));
    if !word(i, "search_path") {
        return None;
    }
    i += 1;
    if !(word(i, "to") || matches!(p.get(i), Some(Piece::Equals))) {
        return None;
    }
    i += 1;
    let mut names = vec![];
    loop {
        match p.get(i) {
            Some(Piece::Word(w)) if w != "default" => names.push(w.clone()),
            Some(Piece::Quoted(q)) => names.push(q.clone()),
            _ => return None,
        }
        i += 1;
        match p.get(i) {
            Some(Piece::Comma) => i += 1,
            _ => break,
        }
    }
    if matches!(p.get(i), Some(Piece::Semicolon)) {
        i += 1;
    }
    if i != p.len() {
        return None;
    }
    names.into_iter().find(|n| n != "$user")
}

/// The table in PostgreSQL's `relation "objects" does not exist`: objects. As the server wrote it, so a name the
/// run qualified comes back with its schema (storage.objects).
pub(in crate::db) fn missing_relation(message: &str) -> Option<String> {
    let rest = message.strip_prefix("relation \"")?;
    let (name, _) = rest.rsplit_once("\" does not exist")?;
    (!name.is_empty()).then(|| name.to_string())
}

/// PostgreSQL's reserved words, which can't name a schema unquoted
const RESERVED: &[&str] = &[
    "all", "analyse", "analyze", "and", "any", "array", "as", "asc", "asymmetric", "authorization", "binary", "both", "case", "cast", "check",
    "collate", "collation", "column", "concurrently", "constraint", "create", "cross", "current_catalog", "current_date", "current_role",
    "current_schema", "current_time", "current_timestamp", "current_user", "default", "deferrable", "desc", "distinct", "do", "else", "end",
    "except", "false", "fetch", "for", "foreign", "freeze", "from", "full", "grant", "group", "having", "ilike", "in", "initially", "inner",
    "intersect", "into", "is", "isnull", "join", "lateral", "leading", "left", "like", "limit", "localtime", "localtimestamp", "natural", "not",
    "notnull", "null", "offset", "on", "only", "or", "order", "outer", "overlaps", "placing", "primary", "references", "returning", "right",
    "select", "session_user", "similar", "some", "symmetric", "system_user", "table", "tablesample", "then", "to", "trailing", "true", "union",
    "unique", "user", "using", "variadic", "verbose", "when", "where", "window", "with",
];

/// The schema as SQL names it: bare when PostgreSQL reads it back the same (lower case letters, digits and _, not a
/// reserved word), else quoted
fn schema_sql(schema: &str) -> String {
    let mut chars = schema.chars();
    let plain = chars.next().is_some_and(|c| c.is_ascii_lowercase() || c == '_')
        && chars.all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_')
        && !RESERVED.contains(&schema);
    if plain {
        schema.to_string()
    } else {
        quote_ident(Engine::Postgres, schema)
    }
}

/// The text with `schema.` put before the character at `pos` (1-based, in characters, as PostgreSQL's error
/// position counts): the missing table, named with its schema
pub(in crate::db) fn qualify_at(sql: &str, pos: usize, schema: &str) -> String {
    let at = sql.char_indices().nth(pos.saturating_sub(1)).map_or(sql.len(), |(i, _)| i);
    format!("{}{}.{}", &sql[..at], schema_sql(schema), &sql[at..])
}

/// A missing table (42P01) on the Transaction pooler, worded for what usually causes it there: a SET in an earlier
/// run that didn't carry over. The server's own words stay. `pos`: where the error is in the run's text (the SET
/// before it taken off). With the earlier SET's schema and a position, the app offers the run with the table named
/// in it. A table the run named with its schema, or a run whose own SET named that schema already, keeps the
/// server's wording: the table just isn't there.
pub(in crate::db) fn undefined_table(e: &mut RunError, message: &str, pos: Option<usize>, tx: &TxRun) {
    let Some(name) = missing_relation(message).filter(|n| !n.contains('.')) else { return };
    let schema = tx.schema.filter(|s| !s.is_empty());
    if tx.remembered.is_some() && tx.remembered == schema {
        return;
    }
    e.title = format!("There's no table {name} in {}", schema.unwrap_or("public"));
    let why = "On the Transaction pooler each run can get another server connection, so a SET lasts only for the run it's in.";
    match tx.remembered {
        Some(s) => {
            e.hint = Some(format!("The set search_path from the run before didn't carry over. {why} Name the schema ({s}.{name}), or put the SET in this run."));
            if let Some(pos) = pos.filter(|p| *p <= tx.typed.chars().count()) {
                e.recover = Some(Recover::Fix { command: qualify_at(tx.typed, pos, s), label: format!("Use {s}.{name}") });
            }
        }
        None => e.hint = Some(format!("{why} Name the schema, or put the SET in this run.")),
    }
}

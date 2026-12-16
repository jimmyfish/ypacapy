//! Supabase's Transaction pooler (Supavisor on 6543): each run can get another server connection, so the tab's schema
//! goes in the same text as the run, and a SET from an earlier run is gone by the next one. What's here reads a run's
//! text and its error for that: the SET a run made, the table an error names, the fix that names the schema.
//! The sqlx run reaches all of it through an Open's Backend::Pooled, chosen once when the Open is made.

use std::sync::Mutex;

use sqlparser::dialect::PostgreSqlDialect;
use sqlparser::tokenizer::{Token, Tokenizer};
use sqlx::postgres::PgConnectOptions;

use super::{quote_ident, Recover, RunError};
use crate::conns::{Conn, Engine};
use crate::console;

/// Test's answer on Supabase: the server and which way it went in, "PostgreSQL 17.6 on Supabase, Session pooler";
/// any other engine's server as it is
pub(in crate::db) fn served(conn: &Conn, server: String) -> String {
    match conn.supabase_way() {
        Some(way) => format!("{server} on Supabase, {}", way.label()),
        None => server,
    }
}

/// The Transaction pooler's part of an Open whose connection goes through it (Conn::tx_pooler, Backend::Pooled): the
/// tab's schema goes in the run's own text, there's no backend to cancel, and a run that only set search_path is
/// remembered for the next run's missing table
#[derive(Default)]
pub(in crate::db) struct TxPooler {
    /// the schema the last run that was only a `set search_path` named, after it ran. The next run can't see that
    /// SET, so a missing table there names this schema in its hint and Fix.
    path: Mutex<Option<String>>,
}

impl TxPooler {
    /// A pool for a connection through it: Supavisor's Transaction pooler can't keep a prepared statement between
    /// transactions, so sqlx uses unnamed ones only
    pub fn options(o: PgConnectOptions) -> PgConnectOptions {
        o.statement_cache_capacity(0)
    }

    /// A run starts: the SET that goes before its text for the tab's `schema`, and the schema an earlier run's own SET
    /// named, read before this run
    pub fn start(&self, schema: Option<&str>) -> TxSent {
        TxSent { lead: tx_lead(schema), remembered: self.path.lock().ok().and_then(|p| p.clone()), lead_done: None }
    }

    /// A run that went through: the pooler forgets a SET by the next run, so the schema a run that was only a
    /// `set search_path` named is kept, for the next run's missing table
    pub fn after(&self, sql: &str) {
        if let Some(s) = search_path_set(sql) {
            if let Ok(mut p) = self.path.lock() {
                *p = Some(s);
            }
        }
    }
}

/// One run on the Transaction pooler, from TxPooler::start
pub(in crate::db) struct TxSent {
    /// tx_lead's SET, sent before the person's text
    lead: Option<String>,
    /// the schema the last run's own SET named (TxPooler::path), when one did
    remembered: Option<String>,
    /// the lead SET's own CommandComplete, which isn't one of the person's statements: when it came, and how long
    lead_done: Option<(console::Started, f64)>,
}

impl TxSent {
    /// One of the run's CommandCompletes came, the person's statement starting at `mark`: true when it's the lead
    /// SET's (the first, when one was sent), which isn't one of theirs. Its time is kept for the console history,
    /// and the person's first statement starts its clock now.
    pub fn lead_ends(&mut self, mark: &mut console::Started) -> bool {
        if self.lead.is_none() || self.lead_done.is_some() {
            return false;
        }
        self.lead_done = Some((*mark, mark.ms()));
        *mark = console::start();
        true
    }

    /// The lead SET in the console history, as part of connecting, once it went through
    pub async fn log_lead(&self) {
        if let (Some(l), Some((at, ms))) = (&self.lead, self.lead_done) {
            console::again("Connect", async { console::log(&at, l.trim()).took(ms).send() }).await;
        }
    }

    /// What goes to the server: the lead, then the run's text
    pub fn wrap(&self, sql: &str) -> String {
        match &self.lead {
            Some(l) => format!("{l}{sql}"),
            None => sql.to_string(),
        }
    }

    /// Characters sent before the person's text, 0 when nothing was: the server's error position counts them
    pub fn lead_len(&self) -> usize {
        self.lead.as_ref().map_or(0, |l| l.chars().count())
    }
}

/// A run on the Transaction pooler, as its error needs it
pub(in crate::db) struct PooledRun<'a> {
    /// what went to the server (the lead before the text) and what an earlier run's SET named
    pub sent: &'a TxSent,
    /// the schema picked for the tab, None for none
    pub schema: Option<&'a str>,
    /// the text as typed, without the row limit ypacapy adds: what the Fix rewrites
    pub typed: &'a str,
}

impl PooledRun<'_> {
    /// A missing table (42P01) in the run's error, worded for the pooler (undefined_table)
    pub fn word(&self, e: &mut RunError, message: &str, at: Option<usize>) {
        undefined_table(e, message, at, self);
    }
}

/// What goes before the run's text on the Transaction pooler: the tab's schema, set in the same text so it lands on
/// the same server connection as the run. `set local`: the server connection goes back to the pool after the run, and
/// a plain SET would stay on it for whoever gets it next. None without a schema, or for public (the server's own
/// search_path already finds it), so a plain run stays one statement: VACUUM and CREATE INDEX CONCURRENTLY can't run
/// in the transaction a second statement makes.
fn tx_lead(schema: Option<&str>) -> Option<String> {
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

/// The text as Pieces, from sqlparser's tokenizer (PostgreSQL dialect), comments dropped; None for text that doesn't
/// tokenize, or holds anything a SET of search_path never does
fn pieces(sql: &str) -> Option<Vec<Piece>> {
    let tokens = Tokenizer::new(&PostgreSqlDialect {}, sql).tokenize().ok()?;
    let mut out = vec![];
    for t in tokens {
        out.push(match t {
            Token::Whitespace(_) | Token::EOF => continue,
            Token::Word(w) if w.quote_style.is_none() => Piece::Word(w.value.to_lowercase()),
            Token::Word(w) if w.quote_style == Some('"') => Piece::Quoted(w.value),
            Token::SingleQuotedString(s) => Piece::Quoted(s),
            Token::Number(n, _) => Piece::Word(n.to_lowercase()),
            Token::Comma => Piece::Comma,
            Token::Eq => Piece::Equals,
            Token::SemiColon => Piece::Semicolon,
            _ => return None,
        });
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
    "all",
    "analyse",
    "analyze",
    "and",
    "any",
    "array",
    "as",
    "asc",
    "asymmetric",
    "authorization",
    "binary",
    "both",
    "case",
    "cast",
    "check",
    "collate",
    "collation",
    "column",
    "concurrently",
    "constraint",
    "create",
    "cross",
    "current_catalog",
    "current_date",
    "current_role",
    "current_schema",
    "current_time",
    "current_timestamp",
    "current_user",
    "default",
    "deferrable",
    "desc",
    "distinct",
    "do",
    "else",
    "end",
    "except",
    "false",
    "fetch",
    "for",
    "foreign",
    "freeze",
    "from",
    "full",
    "grant",
    "group",
    "having",
    "ilike",
    "in",
    "initially",
    "inner",
    "intersect",
    "into",
    "is",
    "isnull",
    "join",
    "lateral",
    "leading",
    "left",
    "like",
    "limit",
    "localtime",
    "localtimestamp",
    "natural",
    "not",
    "notnull",
    "null",
    "offset",
    "on",
    "only",
    "or",
    "order",
    "outer",
    "overlaps",
    "placing",
    "primary",
    "references",
    "returning",
    "right",
    "select",
    "session_user",
    "similar",
    "some",
    "symmetric",
    "system_user",
    "table",
    "tablesample",
    "then",
    "to",
    "trailing",
    "true",
    "union",
    "unique",
    "user",
    "using",
    "variadic",
    "verbose",
    "when",
    "where",
    "window",
    "with",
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
    let at = crate::text_pos::char_offset(sql, pos.saturating_sub(1));
    format!("{}{}.{}", &sql[..at], schema_sql(schema), &sql[at..])
}

/// A missing table (42P01) on the Transaction pooler, worded for what usually causes it there: a SET in an earlier
/// run that didn't carry over. The server's own words stay. `pos`: where the error is in the run's text (the SET
/// before it taken off). With the earlier SET's schema and a position, the app offers the run with the table named
/// in it. A table the run named with its schema, or a run whose own SET named that schema already, keeps the
/// server's wording: the table just isn't there.
fn undefined_table(e: &mut RunError, message: &str, pos: Option<usize>, tx: &PooledRun) {
    let Some(name) = missing_relation(message).filter(|n| !n.contains('.')) else { return };
    let schema = tx.schema.filter(|s| !s.is_empty());
    let remembered = tx.sent.remembered.as_deref();
    if remembered.is_some() && remembered == schema {
        return;
    }
    e.title = format!("There's no table {name} in {}", schema.unwrap_or("public"));
    let why = "On the Transaction pooler each run can get another server connection, so a SET lasts only for the run it's in.";
    match remembered {
        Some(s) => {
            e.hint =
                Some(format!("The set search_path from the run before didn't carry over. {why} Name the schema ({s}.{name}), or put the SET in this run."));
            if let Some(pos) = pos.filter(|p| *p <= tx.typed.chars().count()) {
                e.recover = Some(Recover::Fix { command: qualify_at(tx.typed, pos, s), label: format!("Use {s}.{name}") });
            }
        }
        None => e.hint = Some(format!("{why} Name the schema, or put the SET in this run.")),
    }
}

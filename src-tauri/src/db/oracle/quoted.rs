//! A "quoted" name that isn't there: ORA-00942 on a statement naming "invoices" when the table is INVOICES. Oracle
//! keeps a quoted name's case, so the fix is the statement with those quotes dropped. The names come from the guard's
//! tokenizer (sqlparser, Oracle dialect), so strings ('…', q'[…]') and comments never count.

use std::ops::Range;

use sqlparser::dialect::OracleDialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Location, Token, Tokenizer};

/// A "quoted" name in the text: where it is (quotes included), what's inside, and the name before a . in front of it
#[derive(Debug)]
pub(super) struct Quoted {
    pub at: Range<usize>,
    pub name: String,
    /// the schema it's qualified with, as Oracle stores it: finance."invoices" is FINANCE's
    pub owner: Option<String>,
    /// it follows `as`: a column alias, whose case is the person's choice
    pub alias: bool,
}

/// A token's location (1-based line, 1-based character column) as a byte offset into `sql`
fn offset_of(sql: &str, starts: &[usize], at: Location) -> usize {
    let Some(&start) = starts.get(at.line.saturating_sub(1) as usize) else { return sql.len() };
    sql[start..].char_indices().nth(at.column.saturating_sub(1) as usize).map_or(sql.len(), |(i, _)| start + i)
}

/// The double-quoted names of a statement; none when it doesn't tokenize
fn quoted_names(sql: &str) -> Vec<Quoted> {
    let Ok(tokens) = Tokenizer::new(&OracleDialect {}, sql).tokenize_with_location() else { return vec![] };
    let starts: Vec<usize> = std::iter::once(0).chain(sql.match_indices('\n').map(|(i, _)| i + 1)).collect();
    let toks: Vec<_> = tokens.iter().filter(|t| !matches!(t.token, Token::Whitespace(_))).collect();
    let mut out = vec![];
    for (i, t) in toks.iter().enumerate() {
        let Token::Word(w) = &t.token else { continue };
        if w.quote_style != Some('"') {
            continue;
        }
        let start = offset_of(sql, &starts, t.span.start);
        if !sql[start..].starts_with('"') {
            continue;
        }
        let end = (start + 1 + w.value.len() + 1).min(sql.len());
        let before = |k: usize| i.checked_sub(k).map(|j| &toks[j].token);
        let owner = match (before(1), before(2)) {
            (Some(Token::Period), Some(Token::Word(o))) => Some(if o.quote_style.is_some() { o.value.clone() } else { o.value.to_uppercase() }),
            _ => None,
        };
        let alias = matches!(before(1), Some(Token::Word(a)) if a.quote_style.is_none() && a.keyword == Keyword::AS);
        out.push(Quoted { at: start..end, name: w.value.clone(), owner, alias });
    }
    out
}

/// A quoted name that means something else without its quotes: it has a lower-case letter, and in upper case it's a
/// plain name (a letter, then letters, digits, _ $ #)
fn fixable(name: &str) -> bool {
    let mut cs = name.chars();
    name.chars().any(char::is_lowercase) && cs.next().is_some_and(char::is_alphabetic) && cs.all(|c| c.is_alphanumeric() || matches!(c, '_' | '$' | '#'))
}

/// The quoted names that may be the problem: not aliases, and fixable
fn suspects(sql: &str) -> Vec<Quoted> {
    quoted_names(sql).into_iter().filter(|q| !q.alias && fixable(&q.name)).collect()
}

/// A statement that failed with ORA-00942, with its quoted names that have lower-case letters in them unquoted, which
/// Oracle reads in upper case. None when no quote can be the problem.
pub(in crate::db) fn drop_quotes_fix(sql: &str) -> Option<String> {
    let qs = suspects(sql);
    if qs.is_empty() {
        return None;
    }
    let mut out = String::with_capacity(sql.len());
    let mut at = 0;
    for q in qs {
        out.push_str(&sql[at..q.at.start]);
        out.push_str(&q.name);
        at = q.at.end;
    }
    out.push_str(&sql[at..]);
    Some(out)
}

/// The quoted name Oracle stopped at (`offset`, in characters, from its error), else the statement's first fixable one
pub(super) fn quoted_at(sql: &str, offset: usize) -> Option<Quoted> {
    let byte = sql.char_indices().nth(offset).map_or(sql.len(), |(b, _)| b);
    let qs = suspects(sql);
    let i = qs.iter().position(|q| q.at.contains(&byte)).unwrap_or(0);
    qs.into_iter().nth(i)
}

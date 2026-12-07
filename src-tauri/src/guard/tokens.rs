//! Token helpers the guard and its engine parts share: the run cut at top-level semicolons, a statement's words, a
//! LIMIT of its own, and token locations as byte offsets.

use sqlparser::dialect::Dialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Token, Tokenizer};

use super::guard_of;
use crate::conns::Engine;

/// One statement of a run: where it sits in the text, trimmed, and its tokens, without whitespace and comments
pub(super) struct Piece {
    pub text: std::ops::Range<usize>,
    pub tokens: Vec<Token>,
}

/// A run tokenized once: its statements as `pieces` cuts them, and where its statement text ends
pub(super) struct Run {
    pub pieces: Vec<Piece>,
    /// Byte offset where the statement text ends: before a trailing semicolon and anything after it that is only
    /// whitespace or comments. Used to add the row limit after the query, not after a comment.
    pub end: usize,
}

/// The run's statements, cut at top-level semicolons (a semicolon in a string, identifier or comment is inside its
/// own token; one inside parentheses is no cut), each with its tokens. The console's split and the guard's keyword
/// scan both cut here, so they cut at the same places. None when the text doesn't tokenize.
pub(super) fn pieces(sql: &str, engine: Engine) -> Option<Vec<Piece>> {
    run(sql, guard_of(engine).dialect).map(|r| r.pieces)
}

/// The run tokenized with `d`: its pieces and its end. None when the text doesn't tokenize.
pub(super) fn run(sql: &str, d: &dyn Dialect) -> Option<Run> {
    let tokens = Tokenizer::new(d, sql).tokenize_with_location().ok()?;
    let offset = locator(sql);
    let significant = |t: &Token| !matches!(t, Token::Whitespace(_) | Token::SemiColon | Token::EOF);
    let end = match tokens.iter().rposition(|t| significant(&t.token)) {
        None => 0,
        // tokens are contiguous (whitespace and comments are tokens too): the last one ends where the next starts
        Some(last) => match tokens.get(last + 1) {
            Some(next) if next.token != Token::EOF => offset(next.span.start.line, next.span.start.column),
            _ => sql.len(),
        },
    };
    // the range without the whitespace at either end
    let trim = |from: usize, to: usize| {
        let part = &sql[from..to];
        let start = from + (part.len() - part.trim_start().len());
        start..start + part.trim().len()
    };
    let mut out = vec![];
    let (mut from, mut depth, mut cur) = (0, 0i32, vec![]);
    for t in tokens {
        match &t.token {
            Token::SemiColon if depth <= 0 => {
                let at = offset(t.span.start.line, t.span.start.column);
                if !cur.is_empty() {
                    out.push(Piece { text: trim(from, at.max(from)), tokens: std::mem::take(&mut cur) });
                }
                from = (at + 1).min(sql.len());
                continue;
            }
            Token::Whitespace(_) => continue,
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => {}
        }
        cur.push(t.token);
    }
    // the last statement, when no semicolon ends it (the tokenizer gives no EOF token)
    if !cur.is_empty() {
        out.push(Piece { text: trim(from, sql.len()), tokens: cur });
    }
    Some(Run { pieces: out, end })
}

/// The tokens' words, in capitals
pub(super) fn words<'a>(tokens: impl Iterator<Item = &'a Token> + 'a) -> impl Iterator<Item = String> + 'a {
    tokens.filter_map(|t| if let Token::Word(w) = t { Some(w.value.to_ascii_uppercase()) } else { None })
}

/// The tokens outside any parentheses
pub(super) fn top_level(s: &[Token]) -> impl Iterator<Item = &Token> {
    let mut depth = 0i32;
    s.iter().filter(move |t| {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => return depth == 0,
        }
        false
    })
}

/// The statement's words outside any parentheses, in capitals
pub(super) fn top_words(s: &[Token]) -> Vec<String> {
    words(top_level(s)).collect()
}

/// The words appear one after the other, at the top level
pub(super) fn has_words(s: &[Token], words: &[&str]) -> bool {
    top_words(s).windows(words.len()).any(|x| x.iter().zip(words).all(|(a, b)| a == b))
}

/// A LIMIT of the statement's own, outside parentheses: Some(rows it may return, None when not a plain number).
/// `per_group(before, after)` gets the tokens around `LIMIT n` outside parentheses: true when that LIMIT caps rows
/// per group (or partition), not the result, so it doesn't count.
pub(super) fn own_limit(s: &[Token], per_group: fn(Option<&Token>, Option<&Token>) -> bool) -> Option<Option<u64>> {
    let toks: Vec<&Token> = top_level(s).collect();
    let mut found = None;
    for (i, t) in toks.iter().enumerate() {
        let Token::Word(w) = t else { continue };
        if w.keyword != Keyword::LIMIT || per_group(i.checked_sub(1).map(|p| toks[p]), toks.get(i + 2).copied()) {
            continue;
        }
        found = Some(match toks.get(i + 1) {
            Some(Token::Number(n, _)) => n.parse::<u64>().ok(),
            _ => None,
        });
    }
    found
}

/// The byte offset each line of `sql` starts at, the first line's 0 included
pub(super) fn line_starts(sql: &str) -> Vec<usize> {
    std::iter::once(0).chain(sql.match_indices('\n').map(|(i, _)| i + 1)).collect()
}

/// A token's location (1-based line, 1-based character column) as a byte offset into `sql`; past the end: its length
pub(super) fn locator(sql: &str) -> impl Fn(u64, u64) -> usize + '_ {
    let line_starts = line_starts(sql);
    move |line, col| {
        let Some(&start) = line_starts.get(line.saturating_sub(1) as usize) else { return sql.len() };
        sql[start..].char_indices().nth(col.saturating_sub(1) as usize).map(|(i, _)| start + i).unwrap_or(sql.len())
    }
}

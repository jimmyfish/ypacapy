//! Token helpers the guard and its engine parts share: the run cut into statements (at top-level semicolons, or by
//! an engine's own rule), a statement's words, a LIMIT word of its own, and token locations as byte offsets.

use std::ops::Range;

use sqlparser::dialect::Dialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Token, TokenWithSpan, Tokenizer, Whitespace};

use super::{guard_of, Bound};
use crate::conns::Engine;

/// One statement of a run: where it sits in the text, trimmed, its tokens, without whitespace and comments, where
/// each of them sits (bytes), where its statement text ends (after its last token, before trailing comments), and what
/// the cutting rule made of it
pub(super) struct Piece<T = ()> {
    pub text: Range<usize>,
    pub tokens: Vec<Token>,
    pub spans: Vec<Range<usize>>,
    pub end: usize,
    pub tag: T,
}

/// A run tokenized once: its statements as its rule cuts them, and where its statement text ends
pub(super) struct Run<T = ()> {
    pub pieces: Vec<Piece<T>>,
    /// Byte offset where the statement text ends: before a trailing semicolon and anything after it that is only
    /// whitespace or comments. Used to add the row limit after the query, not after a comment.
    pub end: usize,
}

/// Where a run is cut into statements. `Semicolons` is the shared rule; Oracle has its own (guard/oracle.rs).
pub(super) trait Rule {
    /// What the rule tells about each statement it cut
    type Tag;
    /// True when the statement being gathered ends before token `i` of `all` (whitespace and comments included), and
    /// that token belongs to none (a `;`, a SQL*Plus line command's line end, Oracle's `/` line). `depth` is the
    /// parentheses open in the statement so far, `cur` its tokens so far (without whitespace and comments).
    fn cut(&mut self, all: &[TokenWithSpan], i: usize, depth: i32, cur: &[Token]) -> bool;
    /// The statement `cur` ends (it may be empty: nothing is kept then): its tag. Called once per cut, so the rule can
    /// start over for the next one.
    fn close(&mut self, cur: &[Token]) -> Self::Tag;
}

/// The shared rule: a semicolon outside parentheses ends a statement
pub(super) struct Semicolons;

impl Rule for Semicolons {
    type Tag = ();
    fn cut(&mut self, all: &[TokenWithSpan], i: usize, depth: i32, _: &[Token]) -> bool {
        depth <= 0 && all[i].token == Token::SemiColon
    }
    fn close(&mut self, _: &[Token]) {}
}

/// The run's statements, cut at top-level semicolons (a semicolon in a string, identifier or comment is inside its
/// own token; one inside parentheses is no cut), each with its tokens. The console's split and the guard's keyword
/// scan both cut here, so they cut at the same places. None when the text doesn't tokenize.
pub(super) fn pieces(sql: &str, engine: Engine) -> Option<Vec<Piece>> {
    run(sql, guard_of(engine).dialect, Semicolons).map(|r| r.pieces)
}

/// The run tokenized with `d` and cut by `rule`: its pieces and its end. A cut drops the token that made it, and
/// forgets the parentheses still open. Pieces with nothing but whitespace and comments are dropped. None when the
/// text doesn't tokenize.
pub(super) fn run<R: Rule>(sql: &str, d: &dyn Dialect, mut rule: R) -> Option<Run<R::Tag>> {
    let all = Tokenizer::new(d, sql).tokenize_with_location().ok()?;
    let starts = starts(sql, &all);
    // tokens are contiguous (whitespace and comments are tokens too): one ends where the next starts
    let end_of = |i: usize| starts.get(i + 1).copied().unwrap_or(sql.len());
    let significant = |t: &Token| !matches!(t, Token::Whitespace(_) | Token::SemiColon | Token::EOF);
    let end = all.iter().rposition(|t| significant(&t.token)).map_or(0, end_of);
    let mut g = Gather { sql, out: vec![], from: 0, cur: vec![], spans: vec![] };
    let mut depth = 0i32;
    for (i, t) in all.iter().enumerate() {
        if t.token == Token::EOF {
            break;
        }
        if rule.cut(&all, i, depth, &g.cur) {
            g.close(&mut rule, starts[i]);
            g.from = end_of(i);
            depth = 0;
            continue;
        }
        match &t.token {
            Token::Whitespace(_) => continue,
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => {}
        }
        g.cur.push(t.token.clone());
        g.spans.push(starts[i]..end_of(i));
    }
    // the last statement, when no cut ends it
    g.close(&mut rule, sql.len());
    Some(Run { pieces: g.out, end })
}

/// The statement being gathered, and the ones cut so far
struct Gather<'a, T> {
    sql: &'a str,
    out: Vec<Piece<T>>,
    /// where the statement being gathered starts: just past the last cut
    from: usize,
    /// its tokens, without whitespace and comments, and where each sits
    cur: Vec<Token>,
    spans: Vec<Range<usize>>,
}

impl<T> Gather<'_, T> {
    /// The statement gathered so far ends at `to` (the caller moves `from` past the cut)
    fn close<R: Rule<Tag = T>>(&mut self, rule: &mut R, to: usize) {
        let tag = rule.close(&self.cur);
        let tokens = std::mem::take(&mut self.cur);
        let spans = std::mem::take(&mut self.spans);
        let Some(end) = spans.last().map(|s| s.end) else { return };
        self.out.push(Piece { text: trim(self.sql, self.from, to.max(self.from)), tokens, spans, end, tag });
    }
}

/// Each token's start as a byte offset into `sql` (EOF: its length). The tokenizer says where a token starts as a
/// 1-based line and character column; tokens come in order, so one walk over the text finds them all.
pub(super) fn starts(sql: &str, all: &[TokenWithSpan]) -> Vec<usize> {
    let mut chars = sql.char_indices().peekable();
    let (mut line, mut col) = (1u64, 1u64);
    all.iter()
        .map(|t| {
            if t.token == Token::EOF {
                return sql.len();
            }
            let want = (t.span.start.line, t.span.start.column);
            while (line, col) < want {
                let Some((_, ch)) = chars.next() else { break };
                if ch == '\n' {
                    line += 1;
                    col = 1;
                } else {
                    col += 1;
                }
            }
            chars.peek().map_or(sql.len(), |&(i, _)| i)
        })
        .collect()
}

/// The range from..to of `sql` without the whitespace at either end
pub(super) fn trim(sql: &str, from: usize, to: usize) -> Range<usize> {
    let part = &sql[from..to];
    let start = from + (part.len() - part.trim_start().len());
    start..start + part.trim().len()
}

/// Token `i` opens its line (nothing but spaces and tabs before it on that line; a `--` comment before it holds the
/// line before's end, its newline is a token of its own): the tokens after it on that line, spaces and tabs left out.
/// None when something comes before it. Oracle's `/` wants nothing after it, SQL Server's GO a count or a comment.
pub(super) fn alone_on_line(all: &[TokenWithSpan], i: usize) -> Option<Vec<&Token>> {
    let blank = |t: &&Token| matches!(t, Token::Whitespace(Whitespace::Space | Whitespace::Tab));
    let before = all[..i].iter().rev().map(|t| &t.token).find(|t| !blank(t));
    if !matches!(before, None | Some(Token::Whitespace(Whitespace::Newline))) {
        return None;
    }
    let line = all[i + 1..].iter().map(|t| &t.token).take_while(|t| !matches!(t, Token::EOF | Token::Whitespace(Whitespace::Newline)));
    Some(line.filter(|t| !blank(t)).collect())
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

/// A LIMIT word of the statement's own, outside parentheses: the rows it may return (Unbounded when not a plain
/// number). `LIMIT m, n` (offset m) is n. `per_group(before, after)` gets the tokens around `LIMIT n` outside
/// parentheses: true when that LIMIT caps rows per group (or partition), not the result, so it doesn't count.
pub(super) fn limit_word(s: &[Token], per_group: fn(Option<&Token>, Option<&Token>) -> bool) -> Option<Bound> {
    let toks: Vec<&Token> = top_level(s).collect();
    let mut found = None;
    for (i, t) in toks.iter().enumerate() {
        let Token::Word(w) = t else { continue };
        if w.keyword != Keyword::LIMIT || per_group(i.checked_sub(1).map(|p| toks[p]), toks.get(i + 2).copied()) {
            continue;
        }
        let at = if toks.get(i + 2) == Some(&&Token::Comma) { i + 3 } else { i + 1 };
        found = Some(Bound::of(number_at(&toks, at)));
    }
    found
}

/// Token `i` is a plain number that stands alone: the next token ends it (`ends_number`), so `10 * 1000` isn't 10
pub(super) fn number_at(t: &[&Token], i: usize) -> Option<u64> {
    match t.get(i) {
        Some(Token::Number(n, _)) if ends_number(t.get(i + 1).copied()) => n.parse::<u64>().ok(),
        _ => None,
    }
}

/// What may follow a number that is the whole of its value: the statement's end, a `;`, or a word (AND, a clause word:
/// OFFSET, ORDER, BY, SETTINGS …), never an operator (`*`, `+`, `||`, DIV, MOD) or a comma
pub(super) fn ends_number(next: Option<&Token>) -> bool {
    match next {
        None | Some(Token::SemiColon | Token::EOF) => true,
        Some(Token::Word(w)) => !matches!(w.keyword, Keyword::DIV | Keyword::MOD),
        _ => false,
    }
}

/// The byte offset each line of `sql` starts at, the first line's 0 included
pub(super) fn line_starts(sql: &str) -> Vec<usize> {
    std::iter::once(0).chain(sql.match_indices('\n').map(|(i, _)| i + 1)).collect()
}

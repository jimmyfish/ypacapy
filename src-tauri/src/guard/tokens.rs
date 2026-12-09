//! Token helpers the guard and its engine parts share: the text tokenized once and cut into statements (at top-level
//! semicolons, or by an engine's own rule), the one word matcher (`is_word`), a query's FETCH, LIMIT and OFFSET of its
//! own, and token locations as byte offsets.

use std::ops::Range;

use sqlparser::dialect::Dialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Token, TokenWithSpan, Tokenizer, Whitespace};

use super::Bound;

/// One statement of a run: where it sits in the text, trimmed, its tokens, without whitespace and comments, where
/// each of them sits (bytes), where its statement text ends (after its last token, before trailing comments), and what
/// the cutting rule made of it
#[derive(Clone, Debug)]
pub(super) struct Piece<T = ()> {
    pub text: Range<usize>,
    pub tokens: Vec<Token>,
    pub spans: Vec<Range<usize>>,
    pub end: usize,
    pub tag: T,
}

impl<T> Piece<T> {
    /// The same piece with another tag
    pub fn tagged<U>(self, tag: U) -> Piece<U> {
        Piece { text: self.text, tokens: self.tokens, spans: self.spans, end: self.end, tag }
    }
    /// Where its first token starts (its text's start when it has none)
    pub fn first(&self) -> usize {
        self.spans.first().map_or(self.text.start, |s| s.start)
    }
}

/// A text tokenized once: every token (whitespace and comments too) and where each starts (bytes; EOF: the text's
/// length)
pub(super) struct Tokens {
    pub all: Vec<TokenWithSpan>,
    pub starts: Vec<usize>,
}

/// The text tokenized with `d`; None when it doesn't tokenize (an open string or comment)
pub(super) fn tokenize(sql: &str, d: &dyn Dialect) -> Option<Tokens> {
    let all = Tokenizer::new(d, sql).tokenize_with_location().ok()?;
    let starts = starts(sql, &all);
    Some(Tokens { all, starts })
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
/// own token; one inside parentheses is no cut), each with its tokens. The console's split and the guard's reading
/// both cut here, so they cut at the same places. None when the text doesn't tokenize.
pub(super) fn pieces(sql: &str, d: &dyn Dialect) -> Option<Vec<Piece>> {
    let t = tokenize(sql, d)?;
    Some(gather(sql, &t, 0..t.all.len(), 0..sql.len(), Semicolons))
}

/// Tokens `range` of the text (`t`, tokenized once), between bytes `bytes`, cut by `rule`. A cut drops the token that
/// made it, and forgets the parentheses still open. Pieces with nothing but whitespace and comments are dropped. Every
/// place is a byte offset into the whole text.
pub(super) fn gather<R: Rule>(sql: &str, t: &Tokens, range: Range<usize>, bytes: Range<usize>, mut rule: R) -> Vec<Piece<R::Tag>> {
    // tokens are contiguous (whitespace and comments are tokens too): one ends where the next starts
    let end_of = |i: usize| t.starts.get(i + 1).copied().unwrap_or(sql.len()).min(bytes.end);
    let mut g = Gather { sql, out: vec![], from: bytes.start, cur: vec![], spans: vec![] };
    let mut depth = 0i32;
    for i in range {
        let tok = &t.all[i];
        if tok.token == Token::EOF {
            break;
        }
        if rule.cut(&t.all, i, depth, &g.cur) {
            g.close(&mut rule, t.starts[i]);
            g.from = end_of(i);
            depth = 0;
            continue;
        }
        match &tok.token {
            Token::Whitespace(_) => continue,
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => {}
        }
        g.cur.push(tok.token.clone());
        g.spans.push(t.starts[i]..end_of(i));
    }
    // the last statement, when no cut ends it
    g.close(&mut rule, bytes.end);
    g.out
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

/// Pieces of a run joined into one statement (Cassandra's batch, a SQL Server module): from the first one's start to
/// the last one's end, a `;` token between their tokens, so a reading of the parts can cut it again
pub(super) fn joined<T>(parts: Vec<Piece<T>>) -> Option<Piece<T>> {
    let mut parts = parts.into_iter();
    let mut out = parts.next()?;
    for p in parts {
        out.tokens.push(Token::SemiColon);
        out.spans.push(out.end..out.end);
        out.tokens.extend(p.tokens);
        out.spans.extend(p.spans);
        out.text.end = p.text.end;
        out.end = p.end;
    }
    Some(out)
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

/// The byte offset of a 1-based line and character column in `sql` (as sqlparser's spans give them)
pub(super) fn offset_of(sql: &str, line: u64, column: u64) -> usize {
    let start = line_starts(sql).get(line.saturating_sub(1) as usize).copied().unwrap_or(sql.len());
    sql[start..].char_indices().nth(column.saturating_sub(1) as usize).map_or(sql.len(), |(i, _)| start + i)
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

/// The guard's one word matcher: the token is the unquoted word `w` (in capitals), in any case. `w` may name several,
/// `"A|B"`. A quoted name (`"update"`, `[go]`) is never a word.
pub(super) fn is_word(t: Option<&Token>, w: &str) -> bool {
    matches!(t, Some(Token::Word(x)) if x.quote_style.is_none() && w.split('|').any(|w| x.value.eq_ignore_ascii_case(w)))
}

/// The indices of the statement's tokens outside any parentheses (the parentheses themselves left out)
pub(super) fn top_level(s: &[Token]) -> impl Iterator<Item = usize> + '_ {
    let mut depth = 0i32;
    s.iter().enumerate().filter_map(move |(i, t)| {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => return (depth == 0).then_some(i),
        }
        None
    })
}

/// The words appear one after the other, outside parentheses
pub(super) fn has_words(s: &[Token], words: &[&str]) -> bool {
    let top: Vec<&Token> = top_level(s).map(|i| &s[i]).filter(|t| matches!(t, Token::Word(_))).collect();
    top.windows(words.len()).any(|x| x.iter().zip(words).all(|(t, w)| is_word(Some(t), w)))
}

// ---------- a query's own limit, by its words ----------

/// A query's own limit read the shared way, where the dialect couldn't parse it: FETCH FIRST|NEXT (`fetch_rows`), else
/// a LIMIT (`limit_word`), else an OFFSET with neither (`offset_word`). In that order, as the AST reads them.
pub(super) fn sql_limit(s: &[Token]) -> Option<Bound> {
    fetch_rows(s).or_else(|| limit_word(s, |_, _| false)).or_else(|| offset_word(s))
}

/// A LIMIT word of the statement's own, outside parentheses: the rows it may return (Unbounded when not a plain
/// number). `LIMIT m, n` (offset m) is n. `per_group(before, after)` gets the tokens around `LIMIT n`: true when that
/// LIMIT caps rows per group (or partition), not the result, so it doesn't count.
pub(super) fn limit_word(s: &[Token], per_group: fn(Option<&Token>, Option<&Token>) -> bool) -> Option<Bound> {
    let mut found = None;
    for i in top_level(s) {
        let Token::Word(w) = &s[i] else { continue };
        if w.keyword != Keyword::LIMIT || per_group(i.checked_sub(1).map(|p| &s[p]), s.get(i + 2)) {
            continue;
        }
        let at = if s.get(i + 2) == Some(&Token::Comma) { i + 3 } else { i + 1 };
        found = Some(Bound::of(number_at(s, at)));
    }
    found
}

/// FETCH FIRST|NEXT [n | (n)] [PERCENT] ROW|ROWS ONLY|WITH TIES outside parentheses: the rows, one when ROW or ROWS
/// follows FIRST|NEXT right away, Unbounded for PERCENT, WITH TIES, a bind or an expression. None when there's no
/// FETCH. Read from the tokens as written, so `fetch first (1000) rows only` is 1000, not the 1-row default.
pub(super) fn fetch_rows(s: &[Token]) -> Option<Bound> {
    let is = |i: usize, w: &str| is_word(s.get(i), w);
    let i = top_level(s).find(|&i| is(i, "FETCH") && is(i + 1, "FIRST|NEXT"))?;
    let (n, j) = match s.get(i + 2) {
        Some(Token::Number(..)) => (number(s.get(i + 2)), i + 3),
        Some(Token::LParen) if matches!(s.get(i + 3), Some(Token::Number(..))) && s.get(i + 4) == Some(&Token::RParen) => (number(s.get(i + 3)), i + 5),
        _ if is(i + 2, "ROW|ROWS") => (Some(1), i + 2),
        _ => return Some(Bound::Unbounded),
    };
    let plain = is(j, "ROW|ROWS") && !is(j + 1, "WITH");
    Some(if plain { Bound::of(n) } else { Bound::Unbounded })
}

/// An OFFSET outside parentheses (`offset 10`, `offset 10 rows`, `offset :n rows`): it bounds nothing, so Unbounded
pub(super) fn offset_word(s: &[Token]) -> Option<Bound> {
    top_level(s)
        .any(|i| is_word(s.get(i), "OFFSET") && (matches!(s.get(i + 1), Some(Token::Number(..) | Token::Placeholder(_))) || is_word(s.get(i + 2), "ROW|ROWS")))
        .then_some(Bound::Unbounded)
}

/// The token as a row count, if it is a plain number
fn number(t: Option<&Token>) -> Option<u64> {
    match t {
        Some(Token::Number(n, _)) => n.parse::<u64>().ok(),
        _ => None,
    }
}

/// Token `i` is a plain number that stands alone, maybe in parentheses: `10`, `(10)`. The next token ends it
/// (`ends_number`), so `10 * 1000` isn't 10.
pub(super) fn number_at(s: &[Token], i: usize) -> Option<u64> {
    match (s.get(i), s.get(i + 1), s.get(i + 2)) {
        (Some(Token::LParen), Some(Token::Number(..)), Some(Token::RParen)) if ends_number(s.get(i + 3)) => number(s.get(i + 1)),
        (Some(Token::Number(..)), next, _) if ends_number(next) => number(s.get(i)),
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

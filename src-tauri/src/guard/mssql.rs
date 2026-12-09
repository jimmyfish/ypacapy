//! SQL Server's part of the write guard: GO batches (the client's separator, not T-SQL), the keyword scan for
//! T-SQL sqlparser can't read (statements seldom end in a semicolon), EXEC, the session's own #temp tables and
//! @table variables, and where the row limit's `top (n)` goes. The script is tokenized and cut once (`cut`): the
//! batches the run sends, the statements `split` gives and the guard's reading all come from it.

use std::collections::BTreeSet;
use std::ops::Range;

use sqlparser::ast::{FromTable, OutputClause, Statement};
use sqlparser::dialect::MsSqlDialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Token, Tokenizer, Whitespace};

use super::read::{keywords, read, scan, Scan};
use super::tokens::{alone_on_line, gather, joined, line_starts, starts, tokenize, Piece, Semicolons, Tokens};
use super::{lead, lead_of, Classified, Cuts, EngineGuard, Kind, Lead, Read, Rows, Script, Stmt, MSSQL};

/// CREATE [OR ALTER] or ALTER of a procedure, function, trigger or view, by the batch's first words: it has its batch
/// to itself (T-SQL's rule), and none of its body runs now. The kinds it asks about when the dialect can't parse it.
const MODULES: &[Lead] = &[
    lead(&["CREATE", "OR", "ALTER", "PROCEDURE|PROC|FUNCTION|TRIGGER|VIEW"], &[Kind::Create, Kind::Alter], Rows::No),
    lead(&["CREATE", "PROCEDURE|PROC|FUNCTION|TRIGGER|VIEW"], &[Kind::Create], Rows::No),
    lead(&["ALTER", "PROCEDURE|PROC|FUNCTION|TRIGGER|VIEW"], &[Kind::Alter], Rows::No),
];

/// What the guard's visitor makes of a statement before the kinds every engine shares: EXEC is a kind of its
/// own, and a write to a #temp table or a @table variable belongs to the session, so it changes no data.
/// True when that write is all the statement is (the visitor adds nothing for it).
pub(super) fn own_kind(s: &Statement, out: &mut BTreeSet<Kind>) -> bool {
    if let Statement::Execute { .. } = s {
        out.insert(Kind::Exec);
    }
    // OUTPUT … INTO writes its rows to that table, whatever the statement's own target
    if output_into(s).iter().any(|t| !local(t.to_string())) {
        out.insert(Kind::Insert);
    }
    local_target(s)
}

/// A #temp table or a @table variable: the session's own
fn local(name: String) -> bool {
    name.starts_with('#') || name.starts_with('@')
}

/// The tables an INSERT, UPDATE, DELETE or MERGE sends its OUTPUT … INTO rows to
fn output_into(s: &Statement) -> Vec<&sqlparser::ast::Expr> {
    let output = match s {
        Statement::Insert(i) => i.output.as_ref(),
        Statement::Update(u) => u.output.as_ref(),
        Statement::Delete(d) => d.output.as_ref(),
        Statement::Merge(m) => m.output.as_ref(),
        _ => None,
    };
    match output {
        Some(OutputClause::Output { into_table: Some(t), .. }) => t.targets.iter().collect(),
        _ => vec![],
    }
}

/// A batch that opens with a name, not a statement, calls that procedure: T-SQL needs no EXEC there
/// (`sp_rename 'a', 'b'`, `dbo.close_month`). Any other place, a bare name is a syntax error.
fn calls_procedure(first: Option<&Token>) -> bool {
    match first {
        Some(Token::Word(w)) if w.quote_style.is_some() => true,
        Some(Token::Word(w)) => !STATEMENT_WORDS.contains(&w.value.to_ascii_uppercase().as_str()),
        _ => false,
    }
}

/// The words a T-SQL statement can open with. A batch opening with any other word runs a procedure.
const STATEMENT_WORDS: &[&str] = &[
    "ADD", "ALTER", "BACKUP", "BEGIN", "BREAK", "BULK", "CHECKPOINT", "CLOSE", "COMMIT", "CONTINUE", "CREATE", "DBCC", "DEALLOCATE", "DECLARE", "DELETE", "DENY", "DISABLE",
    "DROP", "ENABLE", "END", "EXEC", "EXECUTE", "FETCH", "GET", "GOTO", "GRANT", "IF", "INSERT", "KILL", "MERGE", "MOVE", "OPEN", "PRINT", "RAISERROR", "READTEXT", "RECEIVE",
    "RECONFIGURE", "RESTORE", "RETURN", "REVERT", "REVOKE", "ROLLBACK", "SAVE", "SELECT", "SEND", "SET", "SETUSER", "SHUTDOWN", "THROW", "TRUNCATE", "UPDATE", "UPDATETEXT", "USE",
    "WAITFOR", "WHILE", "WITH", "WRITETEXT",
];

/// An INSERT, UPDATE or DELETE whose target is a #temp table or a @table variable
fn local_target(s: &Statement) -> bool {
    match s {
        Statement::Insert(i) => local(i.table.to_string()),
        Statement::Update(u) => local(u.table.relation.to_string()),
        Statement::Delete(d) if d.tables.is_empty() => match &d.from {
            FromTable::WithFromKeyword(t) | FromTable::WithoutKeyword(t) => t.len() == 1 && local(t[0].relation.to_string()),
        },
        _ => false,
    }
}

/// SQL Server text sqlparser could not read (SqlGuard::read_words): T-SQL seldom ends statements with a semicolon, so
/// one piece can hold many statements, and a write can sit anywhere in it (inside IF, after DECLARE): every keyword
/// counts, EXEC and DENY with them. A batch defining a procedure, function, trigger or view is read by `MODULES`.
pub(super) fn read_words(s: &[Token], st: &mut Stmt) {
    scan(s, Scan::Every(own_word), st);
    st.rows = matches!(keywords(s).1, Keyword::SELECT | Keyword::WITH);
}

/// SQL Server's own words in the every-keyword scan: EXEC runs a procedure, DENY changes permissions as GRANT does
fn own_word(k: Keyword) -> &'static [Kind] {
    match k {
        Keyword::EXEC | Keyword::EXECUTE => &[Kind::Exec],
        Keyword::DENY => &[Kind::Grant],
        _ => &[],
    }
}

/// One GO batch of a SQL Server script: its text, where it starts in the whole text (bytes), its first line
/// (1-based), how many times GO said to run it (GO 3), and what its words say before it runs.
#[derive(Debug, Clone, PartialEq)]
pub struct Batch {
    pub text: String,
    pub start: usize,
    pub line: usize,
    pub repeat: u32,
    /// it opens with a procedure's name: an EXEC without the keyword
    pub calls_procedure: bool,
    /// it switches database (USE), so its client can't go back to a pool kept for another one. Text that
    /// can't be tokenized counts as switching.
    pub uses_database: bool,
}

/// The script's GO batches, as the run sends them
#[cfg(test)]
pub fn go_batches(sql: &str) -> Vec<Batch> {
    cut(sql).1
}

impl Script for Batch {
    /// The batches and the guard's reading of them, from one cut
    fn script(sql: &str) -> (Vec<Batch>, Classified) {
        let (cuts, batches) = cut(sql);
        (batches, read(sql, &MSSQL, cuts, false))
    }
}

/// The cut for the guard (EngineGuard::cut)
pub(super) fn cut_run(sql: &str, _: &EngineGuard) -> Cuts {
    cut(sql).0
}

/// The script tokenized once and cut: its GO batches, and each batch's statements, at its top-level semicolons, except
/// a batch that defines a procedure, function, trigger or view (`MODULES`): that's the batch's one statement,
/// semicolons and all. A GO line is always a cut, so no statement ever spans one; T-SQL seldom ends a statement with a
/// semicolon, so a batch is often one piece. Each batch is a group the dialect parses on its own. A batch that doesn't
/// tokenize is one statement nobody can read.
fn cut(sql: &str) -> (Cuts, Vec<Batch>) {
    let t = tokenize(sql, &MsSqlDialect {});
    let line_starts = line_starts(sql);
    let mut cuts = Cuts { pieces: vec![], groups: vec![] };
    let mut batches = vec![];
    for (from, to, repeat) in segments(sql, &line_starts, t.as_ref()) {
        let text = &sql[from..to];
        // the batch starts at its first non-blank line, for Line numbers that match the script's
        let lead = text.len() - text.trim_start_matches(['\n', '\r', ' ', '\t']).len();
        let lead = text[..lead].rfind('\n').map_or(0, |i| i + 1);
        let body = text[lead..].trim_end();
        let start = from + lead;
        let got = match &t {
            Some(t) => {
                let ix = t.starts.partition_point(|&s| s < from)..t.starts.partition_point(|&s| s < to);
                Some(batch(sql, t, ix, from..to))
            }
            // the whole text doesn't tokenize (an open string): each batch on its own
            None => tokenize(body, &MsSqlDialect {}).map(|bt| {
                let (pieces, calls, uses) = batch(body, &bt, 0..bt.all.len(), 0..body.len());
                (pieces.into_iter().map(|p| shift(p, start)).collect(), calls, uses)
            }),
        };
        let group = cuts.groups.len();
        cuts.groups.push(start..start + body.len());
        let (calls_procedure, uses_database) = match got {
            Some((pieces, calls, uses)) => {
                let module = pieces.first().and_then(|p| lead_of(MODULES, &p.tokens)).map(|r| r.kinds);
                let pieces = if module.is_some() { joined(pieces).into_iter().collect() } else { pieces };
                for (i, p) in pieces.into_iter().enumerate() {
                    let adds: &'static [Kind] = if i == 0 && calls { &[Kind::Exec] } else { &[] };
                    cuts.pieces.push(p.tagged(Read::Sql { group, adds, words: module }));
                }
                (calls, uses)
            }
            None => {
                cuts.pieces.extend(Cuts::unreadable(body).pieces.into_iter().map(|p| shift(p, start)));
                (false, true)
            }
        };
        batches.push(Batch { text: body.to_string(), start, line: line_starts.partition_point(|&s| s <= start), repeat, calls_procedure, uses_database });
    }
    (cuts, batches)
}

/// One batch's tokens (`ix` of `t`, between bytes `bytes` of `sql`): its statements at top-level semicolons, whether it
/// opens with a procedure's name, and whether it switches database
fn batch(sql: &str, t: &Tokens, ix: Range<usize>, bytes: Range<usize>) -> (Vec<Piece>, bool, bool) {
    let toks = || t.all[ix.clone()].iter().map(|t| &t.token);
    let calls = calls_procedure(toks().find(|t| !matches!(t, Token::Whitespace(_))));
    let uses = toks().any(|t| matches!(t, Token::Word(w) if w.keyword == Keyword::USE));
    (gather(sql, t, ix.clone(), bytes, Semicolons), calls, uses)
}

/// A piece read from a batch's own text, placed in the whole text (the batch starts at `by`)
fn shift<T>(mut p: Piece<T>, by: usize) -> Piece<T> {
    p.text = p.text.start + by..p.text.end + by;
    p.spans = p.spans.into_iter().map(|s| s.start + by..s.end + by).collect();
    p.end += by;
    p
}

/// The script's batches as text: (from, to, GO count) for each stretch between GO lines that holds more than
/// whitespace. SQL Server's batch separator: a line of its own holding GO, maybe a count and a -- comment. sqlcmd and
/// SSMS split there before anything reaches the server; ypacapy does the same. A GO inside a string or a comment, or
/// with anything else on its line, is not one.
fn segments(sql: &str, line_starts: &[usize], t: Option<&Tokens>) -> Vec<(usize, usize, u32)> {
    let mut cuts: Vec<(usize, usize, u32)> = vec![]; // (line start, next line start, count)
    let line_span = |line: usize| -> (usize, usize) {
        let start = line_starts.get(line - 1).copied().unwrap_or(sql.len());
        let next = line_starts.get(line).copied().unwrap_or(sql.len());
        (start, next)
    };
    match t {
        Some(t) => {
            for (i, tok) in t.all.iter().enumerate() {
                let Token::Word(w) = &tok.token else { continue };
                if w.quote_style.is_some() || !w.value.eq_ignore_ascii_case("go") {
                    continue;
                }
                // nothing but spaces before it on its line; after it maybe a count, then the line's end or a -- comment
                let Some(rest) = alone_on_line(&t.all, i) else { continue };
                let (count, rest) = match rest.split_first() {
                    Some((Token::Number(n, _), rest)) => match n.parse::<u32>() {
                        Ok(v) if v > 0 => (v, rest),
                        _ => continue,
                    },
                    _ => (1, &rest[..]),
                };
                if matches!(rest, [] | [Token::Whitespace(Whitespace::SingleLineComment { .. })]) {
                    let (start, next) = line_span(tok.span.start.line as usize);
                    cuts.push((start, next, count));
                }
            }
        }
        // untokenizable (an open string): GO alone on a line still splits, as sqlcmd would
        None => {
            for (n, l) in sql.split('\n').enumerate() {
                let t = l.trim();
                let mut parts = t.splitn(2, char::is_whitespace);
                if parts.next().is_some_and(|g| g.eq_ignore_ascii_case("go")) {
                    let count = match parts.next().map(str::trim) {
                        None | Some("") => 1,
                        Some(c) => match c.parse::<u32>() {
                            Ok(v) if v > 0 => v,
                            _ => continue,
                        },
                    };
                    let (start, next) = line_span(n + 1);
                    cuts.push((start, next, count));
                }
            }
        }
    }
    let mut out = vec![];
    let mut from = 0;
    for (start, next, count) in cuts.into_iter().chain([(sql.len(), sql.len(), 1)]) {
        if !sql[from..start].trim().is_empty() {
            out.push((from, start, count));
        }
        from = next;
    }
    out
}

/// SQL Server: where `top (n)` goes in a query without one, just after its own SELECT (and DISTINCT or ALL).
/// The first SELECT outside parentheses: a CTE's own selects are inside them.
pub fn top_at(sql: &str) -> Option<usize> {
    let tokens = Tokenizer::new(&MsSqlDialect {}, sql).tokenize_with_location().ok()?;
    let starts = starts(sql, &tokens);
    let end_of = |i: usize| starts.get(i + 1).copied().unwrap_or(sql.len());
    let mut depth = 0i32;
    for (i, t) in tokens.iter().enumerate() {
        match &t.token {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            Token::Word(w) if depth == 0 && w.keyword == Keyword::SELECT => {
                let next = tokens[i + 1..].iter().position(|x| !matches!(x.token, Token::Whitespace(_))).map(|p| i + 1 + p);
                return Some(match next.map(|n| (n, &tokens[n].token)) {
                    Some((n, Token::Word(w))) if matches!(w.keyword, Keyword::DISTINCT | Keyword::ALL) => end_of(n),
                    _ => end_of(i),
                });
            }
            _ => {}
        }
    }
    None
}

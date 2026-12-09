//! Oracle's part of the write guard. A script is cut the way SQL*Plus and SQL Developer cut it, from sqlparser's
//! tokenizer (Oracle dialect), never a regex: strings ('…', q'[…]'), quoted identifiers and comments are tokens of
//! their own, so nothing inside them cuts.
//! - A `/` alone on its line (spaces and tabs around it) ends the statement before it.
//! - Outside PL/SQL, a `;` outside parentheses ends a statement. The `;` isn't sent: Oracle refuses it after SQL.
//! - A PL/SQL unit opens with BEGIN, DECLARE or a `<<label>>`, or with CREATE [OR REPLACE] [EDITIONABLE |
//!   NONEDITIONABLE] PROCEDURE, FUNCTION, PACKAGE [BODY], TRIGGER, TYPE BODY or JAVA; a query opening with WITH
//!   FUNCTION or WITH PROCEDURE declares PL/SQL too. Inside one, `;` cuts nothing: the unit runs to the next `/` line
//!   or the end of the text, and keeps its final `end;` (a WITH FUNCTION query drops the `;` after its query).
//! - SQL*Plus's line commands (LINE_COMMANDS: EXEC, SET, PROMPT, DEFINE, `@` …) end at their line's end too, when no
//!   `;` ended them before.
//!
//! Each piece is read on its own (`oracle_units`), and `classify` folds over them (`oracle_fold`); `split` is the same
//! cut. A block, CALL and EXEC run code ypacapy can't see all of: PL/SQL block, and every kind the keywords in them
//! name (`begin delete from t; end;` asks DELETE too). Defining a procedure, function, package, trigger or type body
//! runs none of it: CREATE. SQL*Plus's own commands (SET SERVEROUTPUT, PROMPT …) are the client's, never sent to
//! Oracle: they ask nothing. The rest reads as every engine's SQL does (`classify_one`), with Oracle's own statements
//! by their leading words over the dialect's reading (LEAD): PURGE empties the recycle bin for good, FLASHBACK turns a
//! table back in time, RENAME is an ALTER. ALTER SESSION and COMMENT ON ask nothing (see LEAD).
//!
//! The row limit: when exactly one statement of the script answers with rows, and it's a query with no limit of its
//! own, it takes ` fetch first n rows only` at `end`. A FETCH FIRST|NEXT, an OFFSET … ROWS, or a WHERE on ROWNUM
//! (`rownum <= n`, `< n`, `= 1`, `n >= rownum`, `between 1 and n`, under ANDs only) is a limit of its own; FOR UPDATE
//! takes no limit (`limit_rule`).

use std::collections::BTreeSet;
use std::ops::Range;

use sqlparser::ast::{BinaryOperator, Expr, Query, SetExpr, Statement, Value};
use sqlparser::dialect::OracleDialect;
use sqlparser::tokenizer::{Token, TokenWithSpan, Whitespace};

use super::ast::number;
use super::split::unreadable;
use super::tokens::{alone_on_line, ends_number, has_words, run, top_level, trim, Piece, Rule};
use super::{classify_one, fold, guard_of, lead, lead_of, scan_every_keyword, words, Bound, Classified, Cut, EngineGuard, Kind, Lead, LimitVerdict, Read, Rows};
use crate::conns::Engine;

/// Oracle's own statements by their leading words: a rule that matches decides its statement in unparsed text, and
/// adds its kinds to what the dialect makes of a parsed one. Blocks, stored code, CALL and SQL*Plus's line commands
/// are told apart before this (`flavor`), so BEGIN, DECLARE, CALL, EXEC and SET … (but SET ROLE) aren't here. MERGE
/// reads as every engine's does (MERGE, and the INSERT, UPDATE and DELETE its WHEN clauses do).
/// - EXECUTE IMMEDIATE outside a block runs dynamic SQL: PL/SQL block, as a block does.
/// - PURGE TABLE/INDEX/RECYCLEBIN/DBA_RECYCLEBIN/TABLESPACE: PURGE. FLASHBACK TABLE (and DATABASE): FLASHBACK.
/// - RENAME a TO b renames a table, view or sequence: ALTER (MySQL's RENAME TABLE reads the same).
/// - ALTER SESSION sets this session's own settings (NLS formats, CURRENT_SCHEMA), as SET does on other engines: it
///   asks nothing (`own_kind` when the dialect parses it). SET ROLE neither. Both change the session's state.
///   ALTER SYSTEM is an ALTER (the shared scan reads it).
/// - COMMENT ON changes a table's or column's description, not its data or structure: it asks nothing, as on PostgreSQL.
/// - ANALYZE gathers or drops statistics, EXPLAIN PLAN only plans: neither asks.
pub(super) const LEAD: &[Lead] = &[
    lead(&["EXECUTE"], &[Kind::PlSql], Rows::No),
    lead(&["PURGE"], &[Kind::Purge], Rows::No),
    lead(&["FLASHBACK"], &[Kind::Flashback], Rows::No),
    lead(&["RENAME"], &[Kind::Alter], Rows::No),
    lead(&["ALTER", "SESSION"], &[], Rows::No).session(),
    lead(&["SET", "ROLE"], &[], Rows::No).session(),
    lead(&["COMMENT"], &[], Rows::No),
    lead(&["ANALYZE"], &[], Rows::No),
    lead(&["EXPLAIN", "PLAN"], &[], Rows::No),
];

/// A parsed statement of Oracle's own that asks nothing (SqlGuard::own_kind): ALTER SESSION, should the dialect
/// parse it
pub(super) fn own_kind(s: &Statement, _: &mut BTreeSet<Kind>) -> bool {
    matches!(s, Statement::AlterSession { .. })
}

/// How a statement of a script is cut and read
#[derive(Clone, PartialEq, Eq, Debug)]
pub enum OraFlavor {
    /// plain SQL: ends at a `;` outside parentheses
    Sql,
    /// an anonymous block (BEGIN, DECLARE, `<<label>>`): runs whatever it holds
    Block,
    /// CREATE of a procedure, function, package, trigger, type body or Java source: defines code, runs none of it
    Module,
    /// WITH FUNCTION / WITH PROCEDURE: a query with PL/SQL declared in front of it
    WithPlsql,
    /// CALL: runs a procedure. SQL to Oracle: ends at a `;`, which isn't sent.
    Call,
    /// SQL*Plus's EXEC (EXECUTE) line: runs a procedure, as `begin <call>; end;` does. Ends at a `;` or at its line's
    /// end. `call`: the procedure call after the EXEC word, in the run's text (bytes), from its first token to its last
    /// (comments after it left out); None for an EXEC with nothing after it.
    Exec { call: Option<Range<usize>> },
    /// One of SQL*Plus's own commands (SET SERVEROUTPUT ON, PROMPT, DEFINE, UNDEFINE, WHENEVER, SPOOL, `@script`):
    /// the client's, not Oracle's. Asks nothing and isn't sent. Ends at a `;` or at its line's end.
    Client,
}

impl OraFlavor {
    /// A `;` outside parentheses ends it (it isn't PL/SQL)
    fn ends_at_semicolon(&self) -> bool {
        matches!(self, OraFlavor::Sql | OraFlavor::Call | OraFlavor::Exec { .. } | OraFlavor::Client)
    }
}

/// One statement of an Oracle script, as `oracle_units` cuts it
#[derive(Debug)]
pub struct OraUnit {
    /// where it sits in the run's text (bytes), trimmed: plain SQL, CALL, EXEC and SQL*Plus commands without the `;`
    /// that ended them, a block or a stored unit with its `end;`
    pub range: Range<usize>,
    pub flavor: OraFlavor,
    /// a `/` line ended it
    pub by_slash: bool,
    /// its own reading; its `end` counts from the start of `range`
    pub classified: Classified,
    /// it can change the session's own state (settings, role, package state): ALTER SESSION, SET ROLE (LEAD's
    /// `session`), and any PL/SQL (a block, stored code, WITH FUNCTION, CALL, EXEC, EXECUTE IMMEDIATE)
    pub state: bool,
}

/// The script's statements, in order, as the person wrote them (see the module's rules), each read on its own.
/// Statements with nothing but whitespace and comments are dropped. Text that doesn't tokenize goes as one statement
/// nobody can read.
pub fn oracle_units(sql: &str) -> Vec<OraUnit> {
    units(sql, guard_of(Engine::Oracle))
}

/// `oracle_units`, read with Oracle's guard `g`
fn units(sql: &str, g: &EngineGuard) -> Vec<OraUnit> {
    let Some(pieces) = cut(sql) else {
        return unreadable(sql)
            .into_iter()
            .map(|c| {
                let classified = Classified { end: c.text.len(), count: 1, unreadable: true, ..Default::default() };
                OraUnit { range: c.text, flavor: OraFlavor::Sql, by_slash: false, classified, state: true }
            })
            .collect();
    };
    pieces
        .into_iter()
        .map(|p| {
            let (mut flavor, by_slash) = p.tag.clone();
            // EXEC p(1): the call is what follows the EXEC word, up to its last token (not a comment after it)
            if let OraFlavor::Exec { call } = &mut flavor {
                *call = p.spans.get(1).map(|s| s.start..p.end);
            }
            let classified = read(sql, &p, &flavor, g);
            let session = lead_of(g.lead, &p.tokens).is_some_and(|r| r.session);
            let state = !matches!(flavor, OraFlavor::Sql | OraFlavor::Client) || classified.kinds.contains(&Kind::PlSql) || session;
            OraUnit { range: p.text, flavor, by_slash, classified, state }
        })
        .collect()
}

/// Where each statement of the script sits, as `oracle_units` cuts it, without reading them
pub(super) fn split(sql: &str) -> Vec<Cut> {
    match cut(sql) {
        Some(p) => p.iter().map(Cut::of).collect(),
        None => unreadable(sql),
    }
}

/// The script read whole (`guard::classify`): the units folded
pub(super) fn classify(sql: &str, g: &EngineGuard) -> Classified {
    oracle_fold(&units(sql, g)).0
}

/// The script's units (`oracle_units`) read as one run: their kinds, counts and limits together, and the index of the
/// unit that takes the row limit. The row limit goes into one query only: when exactly one unit answers with rows and
/// it can take the limit (blocks and writes around it may run as they are). Its own `classified.end` (counted from
/// its range's start) is where the limit goes in it; the whole run's `end` is that place in the whole text, or where
/// the last unit ends when no unit takes it.
pub fn oracle_fold(units: &[OraUnit]) -> (Classified, Option<usize>) {
    let parts: Vec<(usize, &Classified)> = units.iter().map(|u| (u.range.start, &u.classified)).collect();
    let end = units.last().map_or(0, |u| u.range.start + u.classified.end);
    fold(&parts, end, |parts| {
        let mut queries = parts.iter().enumerate().filter(|(_, (_, c))| c.last_is_query);
        match (queries.next(), queries.next()) {
            (Some((i, _)), None) => Some(i),
            _ => None,
        }
    })
}

/// The script cut into its statements, each tagged with its flavor (an EXEC's call not filled in yet) and whether a
/// `/` line ended it; None when the text doesn't tokenize
fn cut(sql: &str) -> Option<Vec<Piece<(OraFlavor, bool)>>> {
    let mut pieces = run(sql, &OracleDialect {}, Script::default())?.pieces;
    for p in &mut pieces {
        // the query after WITH FUNCTION's declarations is SQL: the ; that ends it isn't sent
        if p.tag.0 == OraFlavor::WithPlsql && p.tokens.last() == Some(&Token::SemiColon) {
            p.tokens.pop();
            let Some(semi) = p.spans.pop() else { continue };
            p.text = trim(sql, p.text.start, semi.start.max(p.text.start));
            p.end = p.spans.last().map_or(p.text.end, |s| s.end);
        }
    }
    Some(pieces)
}

/// The cutting rule (see the module's rules). A statement's flavor is fixed at its first `;` outside parentheses (its
/// leading words are all in by then), or where it ends.
#[derive(Default)]
struct Script {
    flavor: Option<OraFlavor>,
    slash: bool,
}

impl Rule for Script {
    type Tag = (OraFlavor, bool);

    fn cut(&mut self, all: &[TokenWithSpan], i: usize, depth: i32, cur: &[Token]) -> bool {
        match &all[i].token {
            // alone on its line, so the statement ends where that line starts (only spaces and tabs before it)
            Token::Div if alone_on_line(all, i).is_some_and(|rest| rest.is_empty()) => {
                self.slash = true;
                true
            }
            Token::SemiColon if depth <= 0 => self.flavor.get_or_insert_with(|| flavor(cur)).ends_at_semicolon(),
            Token::Whitespace(Whitespace::Newline) => depth <= 0 && line_command(cur).is_some(),
            _ => false,
        }
    }

    fn close(&mut self, cur: &[Token]) -> (OraFlavor, bool) {
        let flavor = self.flavor.take().unwrap_or_else(|| flavor(cur));
        (flavor, std::mem::take(&mut self.slash))
    }
}

/// A statement's flavor by its leading words
fn flavor(tokens: &[Token]) -> OraFlavor {
    match line_command(tokens) {
        Some(Line::Exec) => return OraFlavor::Exec { call: None },
        Some(Line::Client) => return OraFlavor::Client,
        None => {}
    }
    if matches!(tokens.first(), Some(Token::ShiftLeft)) {
        return OraFlavor::Block;
    }
    let w: Vec<String> = words(tokens.iter()).take(10).collect();
    let w: Vec<&str> = w.iter().map(String::as_str).collect();
    match w.as_slice() {
        ["BEGIN" | "DECLARE", ..] => OraFlavor::Block,
        ["CREATE", rest @ ..] => {
            // CREATE [OR REPLACE] [EDITIONABLE | NONEDITIONABLE] …, CREATE [OR REPLACE] [AND RESOLVE | AND COMPILE] [NOFORCE] JAVA
            const SKIP: &[&str] = &["OR", "REPLACE", "EDITIONABLE", "NONEDITIONABLE", "AND", "RESOLVE", "COMPILE", "NOFORCE"];
            let what: Vec<&str> = rest.iter().copied().skip_while(|w| SKIP.contains(w)).collect();
            match what.as_slice() {
                ["PROCEDURE" | "FUNCTION" | "PACKAGE" | "TRIGGER" | "JAVA", ..] | ["TYPE", "BODY", ..] => OraFlavor::Module,
                _ => OraFlavor::Sql,
            }
        }
        ["WITH", ..] if with_plsql(tokens) => OraFlavor::WithPlsql,
        ["CALL", ..] => OraFlavor::Call,
        _ => OraFlavor::Sql,
    }
}

/// WITH FUNCTION f … / WITH PROCEDURE p …, read from the tokens themselves: the unquoted word FUNCTION or PROCEDURE
/// right after WITH, then a name. A CTE named function is no PL/SQL: `with function as (…)`, `with function (a) as (…)`.
fn with_plsql(tokens: &[Token]) -> bool {
    word(tokens.first(), &["WITH"]) && word(tokens.get(1), &["FUNCTION", "PROCEDURE"]) && matches!(tokens.get(2), Some(Token::Word(_))) && !word(tokens.get(2), &["AS"])
}

/// The token is one of the unquoted words `w` (in capitals), in any case
fn word(t: Option<&Token>, w: &[&str]) -> bool {
    matches!(t, Some(Token::Word(x)) if x.quote_style.is_none() && w.iter().any(|w| x.value.eq_ignore_ascii_case(w)))
}

/// What a SQL*Plus line command is to the guard
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Line {
    /// EXEC: runs a procedure on Oracle
    Exec,
    /// the client's own: never sent
    Client,
}

/// SQL*Plus's commands that end at their line's end (or a `;`), by their first word, unless the next word is one of
/// `not_before` (then it's SQL or PL/SQL of the same first word). `@script` and `@@script` too (`line_command`).
const LINE_COMMANDS: &[(&str, &[&str], Line)] = &[
    // not EXECUTE IMMEDIATE, PL/SQL's own
    ("EXEC", &["IMMEDIATE"], Line::Exec),
    ("EXECUTE", &["IMMEDIATE"], Line::Exec),
    // SET ROLE, SET TRANSACTION and SET CONSTRAINT(S) are Oracle's SQL; any other SET is SQL*Plus's (SERVEROUTPUT …)
    ("SET", &["ROLE", "TRANSACTION", "CONSTRAINT", "CONSTRAINTS"], Line::Client),
    ("PROMPT", &[], Line::Client),
    ("DEFINE", &[], Line::Client),
    ("UNDEFINE", &[], Line::Client),
    ("WHENEVER", &[], Line::Client),
    ("SPOOL", &[], Line::Client),
];

/// The statement so far (`cur`) is one of SQL*Plus's line commands (LINE_COMMANDS, `@`, `@@`)
fn line_command(cur: &[Token]) -> Option<Line> {
    if matches!(cur.first(), Some(Token::AtSign | Token::AtAt)) {
        return Some(Line::Client);
    }
    LINE_COMMANDS.iter().find(|(w, not_before, _)| word(cur.first(), &[w]) && !word(cur.get(1), not_before)).map(|&(_, _, line)| line)
}

/// One statement's reading. Plain SQL reads as every engine's does (`classify_one`: the AST where the Oracle dialect
/// parses it, the words where it doesn't, LEAD over both, and the row limit by `limit_rule`). PL/SQL that runs (a
/// block, CALL, EXEC, WITH FUNCTION) is a PL/SQL block, and every kind its keywords name besides.
fn read(sql: &str, p: &Piece<(OraFlavor, bool)>, flavor: &OraFlavor, g: &EngineGuard) -> Classified {
    let mut c = Classified { count: 1, end: p.end - p.text.start, ..Default::default() };
    match flavor {
        OraFlavor::Sql => return classify_one(&sql[p.text.clone()], g),
        // SQL*Plus's own: Oracle never sees it
        OraFlavor::Client => {}
        OraFlavor::Block | OraFlavor::Call | OraFlavor::Exec { .. } => {
            c.kinds.insert(Kind::PlSql);
            scan_every_keyword(&p.tokens, |_| &[], &mut c);
        }
        OraFlavor::Module => {
            c.kinds.insert(Kind::Create);
        }
        // a query, and PL/SQL in front of it that ypacapy can't vouch for; it takes no row limit
        OraFlavor::WithPlsql => {
            c.kinds.insert(Kind::PlSql);
            scan_every_keyword(&p.tokens, |_| &[], &mut c);
            c.last_is_query = true;
            match limit_words(&p.tokens) {
                Some(l) => c.limits.push(l.rows()),
                None => c.unlimited = 1,
            }
        }
    }
    c
}

/// Oracle's limit rule (SqlGuard::limit_rule), for one plain query, parsed or not. Parsed, the AST's own limit stands
/// (FETCH FIRST|NEXT, OFFSET … ROWS) and only ROWNUM in the WHERE is added (`rownum_ast`); unparsed, the words say it
/// all (`limit_words`). FOR UPDATE locks rows: it takes no limit.
pub(super) fn limit_rule(s: &[Token], read: Read<'_>) -> LimitVerdict {
    LimitVerdict {
        own: match read {
            Read::Parsed(q) => q.own.or_else(|| rownum_ast(q.query)),
            Read::Unparsed => limit_words(s),
        },
        veto: has_words(s, &["FOR", "UPDATE"]),
    }
}

/// ROWNUM bounded in a parsed query's WHERE: a conjunct (ANDs only, parentheses seen through) that compares ROWNUM
/// with a plain number or a bind (`rownum <= n`, `< n`, `= n`, `n >= rownum`, `n > rownum`, `rownum between a and n`).
/// Under an OR it bounds only some rows, an expression (`10 * 1000`) isn't read, and a query of several parts (UNION
/// …) isn't one select: no limit. The tightest one wins.
fn rownum_ast(q: &Query) -> Option<Bound> {
    let SetExpr::Select(s) = q.body.as_ref() else { return None };
    let mut all = vec![];
    conjuncts(s.selection.as_ref()?, &mut all);
    all.into_iter().filter_map(rownum_bound).reduce(tighter)
}

/// The expression's conjuncts: the parts ANDs join, through parentheses
fn conjuncts<'a>(e: &'a Expr, out: &mut Vec<&'a Expr>) {
    match e {
        Expr::BinaryOp { left, op: BinaryOperator::And, right } => {
            conjuncts(left, out);
            conjuncts(right, out);
        }
        Expr::Nested(e) => conjuncts(e, out),
        e => out.push(e),
    }
}

/// One conjunct's bound on ROWNUM, if it is a comparison of ROWNUM with a plain number or a bind
fn rownum_bound(e: &Expr) -> Option<Bound> {
    let is_rownum = |e: &Expr| matches!(e, Expr::Identifier(i) if i.quote_style.is_none() && i.value.eq_ignore_ascii_case("ROWNUM"));
    let bound = |e: &Expr| match e {
        Expr::Value(v) if matches!(v.value, Value::Placeholder(_)) => Some(Bound::Unbounded),
        // `rownum <= 10 * 1000`: a bound of its own, its size not read here (as fetch first (5 * 2))
        e => number(e).map(Bound::Rows).or_else(|| constant(e).then_some(Bound::Unbounded)),
    };
    match e {
        Expr::BinaryOp { left, op, right } if is_rownum(left) => match op {
            BinaryOperator::LtEq | BinaryOperator::Eq => bound(right),
            BinaryOperator::Lt => bound(right).map(below),
            _ => None,
        },
        Expr::BinaryOp { left, op, right } if is_rownum(right) => match op {
            BinaryOperator::GtEq | BinaryOperator::Eq => bound(left),
            BinaryOperator::Gt => bound(left).map(below),
            _ => None,
        },
        Expr::Between { expr, negated: false, high, .. } if is_rownum(expr) => bound(high),
        _ => None,
    }
}

/// An expression of literals only (no column, no call): the same for every row
fn constant(e: &Expr) -> bool {
    match e {
        Expr::Value(_) => true,
        Expr::Nested(e) | Expr::UnaryOp { expr: e, .. } => constant(e),
        Expr::BinaryOp { left, right, .. } => constant(left) && constant(right),
        _ => false,
    }
}

/// `rownum < n` is `rownum <= n - 1`
fn below(b: Bound) -> Bound {
    match b {
        Bound::Rows(n) => Bound::Rows(n.saturating_sub(1)),
        Bound::Unbounded => Bound::Unbounded,
    }
}

/// The tighter of two bounds: the smaller number, a number over a bind
fn tighter(a: Bound, b: Bound) -> Bound {
    match (a, b) {
        (Bound::Rows(x), Bound::Rows(y)) => Bound::Rows(x.min(y)),
        (Bound::Rows(x), Bound::Unbounded) | (Bound::Unbounded, Bound::Rows(x)) => Bound::Rows(x),
        (Bound::Unbounded, Bound::Unbounded) => Bound::Unbounded,
    }
}

/// A query's own limit by its words outside parentheses: FETCH FIRST|NEXT n ROW|ROWS ONLY (`fetch_rows`), an OFFSET …
/// ROWS with no FETCH (Unbounded), or ROWNUM bounded in the WHERE (`rownum_limit`). `tokens` without whitespace.
fn limit_words(tokens: &[Token]) -> Option<Bound> {
    if let Some(n) = fetch_rows(tokens) {
        return Some(n);
    }
    let t: Vec<&Token> = top_level(tokens).collect();
    let is = |i: usize, w: &str| is_word(&t, i, w);
    if (0..t.len()).any(|i| is(i, "OFFSET") && (is(i + 2, "ROW") || is(i + 2, "ROWS"))) {
        return Some(Bound::Unbounded);
    }
    rownum_limit(&t)
}

/// FETCH FIRST|NEXT [n | (n)] [PERCENT] ROW|ROWS ONLY|WITH TIES outside parentheses: the rows, one when ROW or ROWS
/// follows FIRST|NEXT right away, Unbounded for PERCENT, WITH TIES, a bind or an expression. None when there's no
/// FETCH. Read from the tokens as written, so `fetch first (1000) rows only` is 1000, not the 1-row default.
fn fetch_rows(tokens: &[Token]) -> Option<Bound> {
    let t: Vec<&Token> = tokens.iter().collect();
    let is = |i: usize, w: &str| is_word(&t, i, w);
    let mut depth = 0i32;
    let i = (0..t.len()).find(|&i| {
        match t[i] {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => {}
        }
        depth == 0 && is(i, "FETCH") && (is(i + 1, "FIRST") || is(i + 1, "NEXT"))
    })?;
    let num = |i: usize| match t.get(i) {
        Some(Token::Number(n, _)) => n.parse::<u64>().ok(),
        _ => None,
    };
    let (n, j) = match t.get(i + 2) {
        Some(Token::Number(..)) => (num(i + 2), i + 3),
        Some(Token::LParen) if matches!(t.get(i + 3), Some(Token::Number(..))) && t.get(i + 4) == Some(&&Token::RParen) => (num(i + 3), i + 5),
        _ if is(i + 2, "ROW") || is(i + 2, "ROWS") => (Some(1), i + 2),
        _ => return Some(Bound::Unbounded),
    };
    let plain = (is(j, "ROW") || is(j, "ROWS")) && !is(j + 1, "WITH");
    Some(if plain { Bound::of(n) } else { Bound::Unbounded })
}

/// ROWNUM bounded in the top-level WHERE of unparsed text: `rownum <= n`, `< n`, `= n`, `n >= rownum`, `between 1 and
/// n` (a bind: Unbounded), each a whole conjunct: after WHERE or AND, and the number followed by AND, a clause word or
/// the end (`ends_number`), so `rownum <= 10 * 1000` isn't 10. Compared with anything else (a column) it bounds
/// nothing. Under an OR at the WHERE's top level, or in a query of several parts (UNION …), it bounds only some of the
/// rows: no limit either. The tightest one wins.
fn rownum_limit(t: &[&Token]) -> Option<Bound> {
    let is = |i: usize, w: &str| is_word(t, i, w);
    let any = |i: usize, ws: &[&str]| ws.iter().any(|w| is(i, w));
    if (0..t.len()).any(|i| any(i, &["UNION", "INTERSECT", "MINUS", "EXCEPT"])) {
        return None;
    }
    let from = (0..t.len()).find(|&i| is(i, "WHERE"))? + 1;
    // the WHERE runs to the next clause
    let to = (from..t.len()).find(|&i| any(i, &["GROUP", "HAVING", "ORDER", "CONNECT", "START", "MODEL", "WINDOW", "OFFSET", "FETCH", "FOR"])).unwrap_or(t.len());
    if (from..to).any(|i| is(i, "OR")) {
        return None;
    }
    // a conjunct opens after WHERE or AND
    let opens = |i: Option<usize>| i.is_some_and(|i| any(i, &["WHERE", "AND"]));
    // token `i`, a number or a bind, when the token after it ends it
    let bound = |i: usize| match t.get(i) {
        _ if !ends_number(t.get(i + 1).copied()) => None,
        Some(Token::Number(n, _)) => Some(Bound::of(n.parse::<u64>().ok())),
        Some(Token::Placeholder(_)) => Some(Bound::Unbounded),
        _ => None,
    };
    // the same, followed by an operator (`n >= rownum`): its value alone, the caller checks what ends the conjunct
    let operand = |i: usize| match t.get(i) {
        Some(Token::Number(n, _)) => Some(Bound::of(n.parse::<u64>().ok())),
        Some(Token::Placeholder(_)) => Some(Bound::Unbounded),
        _ => None,
    };
    let mut found: Option<Bound> = None;
    for i in (from..to).filter(|&i| is(i, "ROWNUM")) {
        let ahead = match t.get(i + 1) {
            _ if !opens(i.checked_sub(1)) => None,
            Some(Token::LtEq | Token::Eq) => bound(i + 2),
            Some(Token::Lt) => bound(i + 2).map(below),
            _ if is(i + 1, "BETWEEN") && is(i + 3, "AND") => bound(i + 4),
            _ => None,
        };
        let behind = match i.checked_sub(1).map(|p| t[p]) {
            _ if i < 2 || !opens(i.checked_sub(3)) || !ends_number(t.get(i + 1).copied()) => None,
            Some(Token::GtEq | Token::Eq) => operand(i - 2),
            Some(Token::Gt) => operand(i - 2).map(below),
            _ => None,
        };
        if let Some(b) = ahead.or(behind) {
            found = Some(found.map_or(b, |f| tighter(f, b)));
        }
    }
    found
}

/// Token `i` is the unquoted word `w`
fn is_word(t: &[&Token], i: usize, w: &str) -> bool {
    matches!(t.get(i), Some(Token::Word(x)) if x.quote_style.is_none() && x.value.eq_ignore_ascii_case(w))
}

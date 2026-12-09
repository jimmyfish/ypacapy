//! Oracle's part of the write guard. A script is cut the way SQL*Plus and SQL Developer cut it, from sqlparser's
//! tokenizer (Oracle dialect), never a regex: strings ('…', q'[…]'), quoted identifiers and comments are tokens of
//! their own, so nothing inside them cuts.
//! - A `/` alone on its line (spaces and tabs around it) ends the statement before it.
//! - Outside PL/SQL, a `;` outside parentheses ends a statement. The `;` isn't sent: Oracle refuses it after SQL.
//! - A PL/SQL unit opens with BEGIN, DECLARE or a `<<label>>`, or with CREATE [OR REPLACE] [EDITIONABLE |
//!   NONEDITIONABLE] PROCEDURE, FUNCTION, PACKAGE [BODY], TRIGGER, TYPE BODY or JAVA; a query opening with WITH
//!   FUNCTION or WITH PROCEDURE declares PL/SQL too. Inside one, `;` cuts nothing: the unit runs to the next `/` line
//!   or the end of the text, and keeps its final `end;` (a WITH FUNCTION query drops the `;` after its query).
//! - SQL*Plus's line commands (EXEC, SET, PROMPT, DEFINE, `@` …: `FLAVORS`) end at their line's end too, when no `;`
//!   ended them before.
//!
//! The script is cut once (`cut`): its units (`OraUnit`, what the run sends), `split`'s statements and the guard's
//! reading all come from it. A block, CALL and EXEC run code ypacapy can't see all of: PL/SQL block, and every kind
//! the keywords in them name (`begin delete from t; end;` asks DELETE too). Defining a procedure, function, package,
//! trigger or type body runs none of it: CREATE. SQL*Plus's own commands (SET SERVEROUTPUT, PROMPT …) are the client's,
//! never sent to Oracle: they ask nothing. Each plain SQL unit reads as every engine's SQL does, parsed on its own,
//! with Oracle's own statements by their leading words over the dialect's reading (LEAD): PURGE empties the recycle
//! bin for good, FLASHBACK turns a table back in time, RENAME is an ALTER. ALTER SESSION and COMMENT ON ask nothing
//! (see LEAD).
//!
//! The row limit: when exactly one statement of the script answers with rows, and it's a query with no limit of its
//! own, it takes ` fetch first n rows only` at its `end`. A FETCH FIRST|NEXT, an OFFSET … ROWS, or a WHERE on ROWNUM
//! (`rownum <= n`, `< n`, `= 1`, `n >= rownum`, `between 1 and n`, under ANDs only) is a limit of its own, read by its
//! words whether the dialect parses the query or not (`limit`); FOR UPDATE takes no limit (`veto`).

use std::collections::BTreeSet;
use std::ops::Range;

use sqlparser::ast::Statement;
use sqlparser::dialect::OracleDialect;
use sqlparser::tokenizer::{Token, TokenWithSpan, Whitespace};

use super::read::read;
use super::tokens::{alone_on_line, ends_number, fetch_rows, gather, has_words, is_word, offset_word, tokenize, top_level, trim, Rule};
use super::{lead, lead_of, Bound, Classified, Cuts, EngineGuard, Kind, Lead, Read, Rows, Script, ORACLE};

/// Oracle's own statements by their leading words: a rule that matches decides its statement in unparsed text, and
/// adds its kinds to what the dialect makes of a parsed one. Blocks, stored code, CALL and SQL*Plus's line commands
/// are told apart before this (`FLAVORS`), so BEGIN, DECLARE, CALL, EXEC and SET … (but SET ROLE) aren't here. MERGE
/// reads as every engine's does (MERGE, and the INSERT, UPDATE and DELETE its WHEN clauses do).
/// - EXECUTE IMMEDIATE outside a block runs dynamic SQL: PL/SQL block, as a block does.
/// - PURGE TABLE/INDEX/RECYCLEBIN/DBA_RECYCLEBIN/TABLESPACE: PURGE. FLASHBACK TABLE (and DATABASE): FLASHBACK.
/// - RENAME a TO b renames a table, view or sequence: ALTER (MySQL's RENAME TABLE reads the same).
/// - ALTER SESSION sets this session's own settings (NLS formats, CURRENT_SCHEMA), as SET does on other engines: it
///   asks nothing (`own_kind` when the dialect parses it). SET ROLE neither. Both change the session's state.
///   ALTER SYSTEM is an ALTER (the shared reading reads it).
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

/// One statement of an Oracle script, as `cut` cuts it
#[derive(Debug)]
pub struct OraUnit {
    /// where it sits in the run's text (bytes), trimmed: plain SQL, CALL, EXEC and SQL*Plus commands without the `;`
    /// that ended them, a block or a stored unit with its `end;`
    pub range: Range<usize>,
    pub flavor: OraFlavor,
    /// a `/` line ended it
    pub by_slash: bool,
    /// where its statement text ends, counted from the start of `range` (before a trailing comment): where the row
    /// limit goes in it
    pub end: usize,
    /// it can change the session's own state (settings, role, package state): ALTER SESSION, SET ROLE (LEAD's
    /// `session`), and any PL/SQL (a block, stored code, WITH FUNCTION, CALL, EXEC, EXECUTE IMMEDIATE)
    pub state: bool,
}

impl Script for OraUnit {
    /// The script's statements, in order, as the person wrote them (see the module's rules), and the guard's reading
    /// of them, from one cut. Statements with nothing but whitespace and comments are dropped. Text that doesn't
    /// tokenize goes as one statement nobody can read. The run's `limit_at` is the unit that takes the row limit.
    fn script(sql: &str) -> (Vec<OraUnit>, Classified) {
        let (cuts, mut units) = cut(sql);
        let c = read(sql, &ORACLE, cuts, false);
        for s in &c.stmts {
            if s.kinds.contains(&Kind::PlSql) {
                units[s.cut].state = true;
            }
        }
        (units, c)
    }
}

/// The cut for the guard (EngineGuard::cut)
pub(super) fn cut_run(sql: &str, _: &EngineGuard) -> Cuts {
    cut(sql).0
}

/// The script cut into its statements, each with how the guard reads it (a plain SQL unit is a group of its own: the
/// dialect parses it alone) and its unit (`state` from its words only: the reading adds PL/SQL's)
fn cut(sql: &str) -> (Cuts, Vec<OraUnit>) {
    let Some(t) = tokenize(sql, &OracleDialect {}) else {
        let cuts = Cuts::unreadable(sql);
        let units = cuts.pieces.iter().map(|p| OraUnit { range: p.text.clone(), flavor: OraFlavor::Sql, by_slash: false, end: p.text.len(), state: true }).collect();
        return (cuts, units);
    };
    let mut cuts = Cuts { pieces: vec![], groups: vec![] };
    let mut units = vec![];
    for mut p in gather(sql, &t, 0..t.all.len(), 0..sql.len(), Plus::default()) {
        let (mut flavor, by_slash) = p.tag.clone();
        // the query after WITH FUNCTION's declarations is SQL: the ; that ends it isn't sent
        if flavor == OraFlavor::WithPlsql && p.tokens.last() == Some(&Token::SemiColon) {
            p.tokens.pop();
            if let Some(semi) = p.spans.pop() {
                p.text = trim(sql, p.text.start, semi.start.max(p.text.start));
                p.end = p.spans.last().map_or(p.text.end, |s| s.end);
            }
        }
        // EXEC p(1): the call is what follows the EXEC word, up to its last token (not a comment after it)
        if let OraFlavor::Exec { call } = &mut flavor {
            *call = p.spans.get(1).map(|s| s.start..p.end);
        }
        let read = match flavor {
            OraFlavor::Sql => {
                cuts.groups.push(p.text.clone());
                Read::Sql { group: cuts.groups.len() - 1, adds: &[], words: None }
            }
            OraFlavor::Block | OraFlavor::Call | OraFlavor::Exec { .. } => Read::Code { kinds: &[Kind::PlSql], query: false },
            OraFlavor::Module => Read::Fixed(&[Kind::Create]),
            // a query, and PL/SQL in front of it that ypacapy can't vouch for; it takes no row limit
            OraFlavor::WithPlsql => Read::Code { kinds: &[Kind::PlSql], query: true },
            // SQL*Plus's own: Oracle never sees it
            OraFlavor::Client => Read::Fixed(&[]),
        };
        let session = lead_of(LEAD, &p.tokens).is_some_and(|r| r.session);
        let state = !matches!(flavor, OraFlavor::Sql | OraFlavor::Client) || session;
        units.push(OraUnit { range: p.text.clone(), end: p.end - p.text.start, flavor, by_slash, state });
        cuts.pieces.push(p.tagged(read));
    }
    (cuts, units)
}

/// The cutting rule (see the module's rules). A statement's flavor is fixed at its first `;` outside parentheses (its
/// leading words are all in by then), or where it ends.
#[derive(Default)]
struct Plus {
    flavor: Option<Flavor>,
    slash: bool,
}

impl Rule for Plus {
    type Tag = (OraFlavor, bool);

    fn cut(&mut self, all: &[TokenWithSpan], i: usize, depth: i32, cur: &[Token]) -> bool {
        match &all[i].token {
            // alone on its line, so the statement ends where that line starts (only spaces and tabs before it)
            Token::Div if alone_on_line(all, i).is_some_and(|rest| rest.is_empty()) => {
                self.slash = true;
                true
            }
            Token::SemiColon if depth <= 0 => self.flavor.get_or_insert_with(|| flavor(cur)).of.ends_at_semicolon(),
            Token::Whitespace(Whitespace::Newline) => depth <= 0 && flavor(cur).line,
            _ => false,
        }
    }

    fn close(&mut self, cur: &[Token]) -> (OraFlavor, bool) {
        let flavor = self.flavor.take().unwrap_or_else(|| flavor(cur));
        (flavor.of, std::mem::take(&mut self.slash))
    }
}

/// A statement's flavor by its leading words (`FLAVORS`), and whether it's one of SQL*Plus's line commands: those end
/// at their line's end too
#[derive(Clone, Debug)]
struct Flavor {
    of: OraFlavor,
    line: bool,
}

const fn line(of: OraFlavor) -> Flavor {
    Flavor { of, line: true }
}

const fn unit(of: OraFlavor) -> Flavor {
    Flavor { of, line: false }
}

/// The flavors by their leading words. SQL*Plus's commands that end at their line's end (or a `;`) first, unless the
/// next word makes them SQL or PL/SQL of the same first word; `@script` and `@@script` too (`flavor`).
const FLAVORS: &[Lead<Flavor>] = &[
    // not EXECUTE IMMEDIATE, PL/SQL's own
    lead(&["EXEC|EXECUTE"], &[], Rows::No).unless("IMMEDIATE").tag(line(OraFlavor::Exec { call: None })),
    // SET ROLE, SET TRANSACTION and SET CONSTRAINT(S) are Oracle's SQL; any other SET is SQL*Plus's (SERVEROUTPUT …)
    lead(&["SET"], &[], Rows::No).unless("ROLE|TRANSACTION|CONSTRAINT|CONSTRAINTS").tag(line(OraFlavor::Client)),
    lead(&["PROMPT|DEFINE|UNDEFINE|WHENEVER|SPOOL"], &[], Rows::No).tag(line(OraFlavor::Client)),
    lead(&["BEGIN|DECLARE"], &[], Rows::No).tag(unit(OraFlavor::Block)),
    // CREATE [OR REPLACE] [EDITIONABLE | NONEDITIONABLE] …, CREATE [OR REPLACE] [AND RESOLVE | AND COMPILE] [NOFORCE] JAVA
    lead(&["CREATE", "OR|REPLACE|EDITIONABLE|NONEDITIONABLE|AND|RESOLVE|COMPILE|NOFORCE*", "PROCEDURE|FUNCTION|PACKAGE|TRIGGER|JAVA"], &[], Rows::No).tag(unit(OraFlavor::Module)),
    lead(&["CREATE", "OR|REPLACE|EDITIONABLE|NONEDITIONABLE|AND|RESOLVE|COMPILE|NOFORCE*", "TYPE", "BODY"], &[], Rows::No).tag(unit(OraFlavor::Module)),
    lead(&["CALL"], &[], Rows::No).tag(unit(OraFlavor::Call)),
];

/// A statement's flavor by its leading tokens
fn flavor(tokens: &[Token]) -> Flavor {
    match tokens.first() {
        Some(Token::AtSign | Token::AtAt) => return line(OraFlavor::Client),
        Some(Token::ShiftLeft) => return unit(OraFlavor::Block),
        _ => {}
    }
    match lead_of(FLAVORS, tokens) {
        Some(r) => r.tag.clone(),
        None if with_plsql(tokens) => unit(OraFlavor::WithPlsql),
        None => unit(OraFlavor::Sql),
    }
}

/// WITH FUNCTION f … / WITH PROCEDURE p …, read from the tokens themselves: the unquoted word FUNCTION or PROCEDURE
/// right after WITH, then a name. A CTE named function is no PL/SQL: `with function as (…)`, `with function (a) as (…)`.
fn with_plsql(tokens: &[Token]) -> bool {
    is_word(tokens.first(), "WITH") && is_word(tokens.get(1), "FUNCTION|PROCEDURE") && matches!(tokens.get(2), Some(Token::Word(_))) && !is_word(tokens.get(2), "AS")
}

// ---------- the row limit ----------

/// Oracle's own limit for a query (SqlGuard::own_limit), parsed or not, by its words: FETCH FIRST|NEXT, an OFFSET …
/// ROWS with no FETCH (Unbounded), or ROWNUM bounded in the WHERE (`rownum`)
pub(super) fn limit(s: &[Token]) -> Option<Bound> {
    fetch_rows(s).or_else(|| offset_word(s)).or_else(|| rownum(s))
}

/// FOR UPDATE locks the rows it reads: it takes no row limit (SqlGuard::veto)
pub(super) fn veto(s: &[Token]) -> bool {
    has_words(s, &["FOR", "UPDATE"])
}

/// ROWNUM bounded in the query's top-level WHERE: a conjunct (ANDs only, parentheses seen through) that compares
/// ROWNUM with a plain number, a bind or literals only (`rownum <= n`, `< n`, `= n`, `n >= rownum`, `n > rownum`,
/// `rownum between a and n`). Under an OR it bounds only some rows, compared with anything else (a column) it bounds
/// nothing, and a query of several parts (UNION …) isn't one select: no limit. The tightest one wins.
fn rownum(s: &[Token]) -> Option<Bound> {
    let top: Vec<usize> = top_level(s).collect();
    let at = |w: &'static str| top.iter().copied().filter(move |&i| is_word(s.get(i), w));
    if at("UNION|INTERSECT|MINUS|EXCEPT").next().is_some() {
        return None;
    }
    let from = at("WHERE").next()? + 1;
    // the WHERE runs to the next clause
    let to = at("GROUP|HAVING|ORDER|CONNECT|START|MODEL|WINDOW|OFFSET|FETCH|FOR").find(|&i| i > from).unwrap_or(s.len());
    bound_in(&s[from..to])
}

/// The tightest ROWNUM bound a condition's conjuncts give; None when an OR at its top lets other rows through
fn bound_in(c: &[Token]) -> Option<Bound> {
    let mut parts = vec![];
    let (mut depth, mut start, mut between) = (0i32, 0, false);
    for (i, t) in c.iter().enumerate() {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ if depth != 0 => {}
            _ if is_word(Some(t), "OR") => return None,
            _ if is_word(Some(t), "BETWEEN") => between = true,
            // BETWEEN's own AND joins no conjuncts
            _ if is_word(Some(t), "AND") && between => between = false,
            _ if is_word(Some(t), "AND") => {
                parts.push(&c[start..i]);
                start = i + 1;
            }
            _ => {}
        }
    }
    parts.push(&c[start..]);
    parts
        .into_iter()
        .filter_map(|p| match p {
            // a conjunct in parentheses: the ones inside it
            [Token::LParen, inner @ .., Token::RParen] if closes_last(p) => bound_in(inner),
            p => compared(p),
        })
        .reduce(tighter)
}

/// The `(` that opens `p` closes at its last token (`(a) and (b)` is no one conjunct in parentheses)
fn closes_last(p: &[Token]) -> bool {
    let mut depth = 0i32;
    for (i, t) in p.iter().enumerate() {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => {}
        }
        if depth == 0 {
            return i + 1 == p.len();
        }
    }
    false
}

/// One conjunct's bound on ROWNUM, if it compares ROWNUM with a plain number, a bind or literals only
fn compared(p: &[Token]) -> Option<Bound> {
    let is_rownum = |t: Option<&Token>| is_word(t, "ROWNUM");
    if is_rownum(p.first()) {
        return match p.get(1) {
            Some(Token::LtEq | Token::Eq) => operand(&p[2..]),
            Some(Token::Lt) => operand(&p[2..]).map(below),
            _ if is_word(p.get(1), "BETWEEN") => p.iter().rposition(|t| is_word(Some(t), "AND")).and_then(|a| operand(&p[a + 1..])),
            _ => None,
        };
    }
    // `n >= rownum`: ROWNUM after the operator, a word or nothing after it
    let r = p.iter().position(|t| is_rownum(Some(t)))?;
    if r < 2 || !ends_number(p.get(r + 1)) {
        return None;
    }
    match p[r - 1] {
        Token::GtEq | Token::Eq => operand(&p[..r - 1]),
        Token::Gt => operand(&p[..r - 1]).map(below),
        _ => None,
    }
}

/// What ROWNUM is compared with, as a bound: a plain number (in parentheses too) that the next token ends, a bind
/// (Unbounded), or literals only (`10 * 1000`: a bound of its own, its size not read here, as fetch first (5 * 2)).
/// Anything else (a column, a call) bounds nothing.
fn operand(o: &[Token]) -> Option<Bound> {
    let literal = |t: &Token| match t {
        Token::Number(..) | Token::SingleQuotedString(_) | Token::Placeholder(_) | Token::LParen | Token::RParen => true,
        Token::Plus | Token::Minus | Token::Mul | Token::Div | Token::Mod | Token::StringConcat => true,
        t => is_word(Some(t), "NULL|TRUE|FALSE"),
    };
    match o {
        [Token::Number(n, _), rest @ ..] if ends_number(rest.first()) => Some(Bound::of(n.parse::<u64>().ok())),
        [Token::LParen, Token::Number(n, _), Token::RParen, rest @ ..] if ends_number(rest.first()) => Some(Bound::of(n.parse::<u64>().ok())),
        [Token::Placeholder(_), rest @ ..] if ends_number(rest.first()) => Some(Bound::Unbounded),
        o if !o.is_empty() && o.iter().all(literal) => Some(Bound::Unbounded),
        _ => None,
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

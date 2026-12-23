//! The guard's reading of a run its engine has cut (`Cuts`): each group the dialect parses at once read from the AST
//! (guard/ast.rs), the rest by its words, each piece's own kinds besides (`Read`). One `Stmt` per statement; the run as
//! a whole is derived from them (`Classified::of`).

use sqlparser::ast::Statement;
use sqlparser::keywords::Keyword;
use sqlparser::parser::{Parser, ParserOptions};
use sqlparser::tokenizer::Token;

use super::tokens::{has_words, sql_limit, Piece};
use super::{ast, lead_of, Classified, Cut, Cuts, EngineGuard, Kind, Lead, QueryLimit, Read, Reading, Rows, Stmt};

/// The run cut by its engine (`cuts`), read. `words_only`: every statement read by its words, as text the dialect
/// can't parse (the tests compare both readings).
pub(super) fn read(sql: &str, g: &EngineGuard, cuts: Cuts, words_only: bool) -> Classified {
    let Cuts { pieces, groups } = cuts;
    let mut stmts = vec![];
    let mut i = 0;
    while i < pieces.len() {
        // the pieces of one group are read together
        let n = match pieces[i].tag {
            Read::Sql { group, .. } => pieces[i..].iter().take_while(|p| matches!(p.tag, Read::Sql { group: x, .. } if x == group)).count(),
            _ => 1,
        };
        let run = &pieces[i..i + n];
        match &run[0].tag {
            Read::Sql { group, .. } => read_sql(sql, g, run, i, groups[*group].clone(), words_only, &mut stmts),
            Read::Code { kinds, query } => stmts.push(code(&run[0], i, g, kinds, *query)),
            Read::Fixed(kinds) => stmts.push(Stmt { kinds: kinds.iter().copied().collect(), ..blank(&run[0], i) }),
            Read::Unreadable => stmts.push(Stmt { unreadable: true, ..blank(&run[0], i) }),
        }
        i += n;
    }
    // CQL and PartiQL name the row by its key: an UPDATE never reaches every row
    if g.sql.reading == Reading::WordsOnly {
        for s in &mut stmts {
            s.update_all = false;
        }
    }
    Classified::of(stmts, pieces.iter().map(Cut::of).collect(), g.limit_into)
}

/// A statement of cut `cut` (piece `p`) that says nothing yet
fn blank<T>(p: &Piece<T>, cut: usize) -> Stmt {
    Stmt { cut, end: p.end, ..Default::default() }
}

/// The last statement read of cut `cut` among `out[from..]`, a blank one put in its place when none was (the dialect
/// read the group into fewer statements than it has cuts)
pub(super) fn stmt_of(out: &mut Vec<Stmt>, from: usize, cut: usize, end: usize) -> &mut Stmt {
    let at = match out[from..].iter().rposition(|s| s.cut == cut) {
        Some(i) => from + i,
        None => {
            let at = from + out[from..].iter().take_while(|s| s.cut < cut).count();
            out.insert(at, Stmt { cut, end, ..Default::default() });
            at
        }
    };
    &mut out[at]
}

/// One group of SQL pieces (`pieces`, the first being cut `first`; their text `range` of the run): the AST's reading
/// where the dialect parses the group, else each piece's words; then each piece's own kinds (`Read::Sql::adds`)
fn read_sql(sql: &str, g: &EngineGuard, pieces: &[Piece<Read>], first: usize, range: std::ops::Range<usize>, words_only: bool, out: &mut Vec<Stmt>) {
    let from = out.len();
    let text = &sql[range.clone()];
    match (g.sql.reading == Reading::Parsed && !words_only).then(|| parse(text, g).ok()).flatten() {
        Some(parsed) => ast::read(&parsed, text, range.start, pieces, first, g, out),
        None => {
            for (j, p) in pieces.iter().enumerate() {
                let mut st = blank(p, first + j);
                match p.tag {
                    Read::Sql { words: Some(kinds), .. } => st.kinds.extend(kinds),
                    _ => read_words(&p.tokens, g, &mut st),
                }
                out.push(st);
            }
        }
    }
    for (j, p) in pieces.iter().enumerate() {
        if let Read::Sql { adds, .. } = p.tag {
            if !adds.is_empty() {
                stmt_of(out, from, first + j, p.end).kinds.extend(adds);
            }
        }
    }
}

fn parse(sql: &str, g: &EngineGuard) -> Result<Vec<Statement>, sqlparser::parser::ParserError> {
    let mut p = Parser::new(g.dialect);
    if g.sql.no_semicolons {
        let mut o = ParserOptions::new();
        o.require_semicolon_stmt_delimiter = false;
        p = p.with_options(o);
    }
    p.try_with_sql(sql)?.parse_statements()
}

/// Code ypacapy can't see all of (PL/SQL that runs): its kinds, and every kind its keywords name; a query after it
/// (WITH FUNCTION) answers with rows and has its own limit by its words, and never takes the row limit
fn code(p: &Piece<Read>, cut: usize, g: &EngineGuard, kinds: &[Kind], query: bool) -> Stmt {
    let mut st = Stmt { kinds: kinds.iter().copied().collect(), ..blank(p, cut) };
    scan(&p.tokens, Scan::Every(&[]), &mut st);
    if query {
        st.rows = true;
        st.query = Some(QueryLimit { own: g.sql.own_limit.unwrap_or(sql_limit)(&p.tokens), fits: false, ordered: false });
    }
    st
}

// ---------- by the words ----------

/// One statement the dialect couldn't parse (`s`, its tokens), by its words: the engine's own words first (`g.lead`, a
/// rule that matches decides the statement), else the engine's own reading (SQL Server's), else its leading keyword.
pub(super) fn read_words(s: &[Token], g: &EngineGuard, st: &mut Stmt) {
    if let Some(r) = lead_of(g.lead, s) {
        apply(r, s, g, st);
        return;
    }
    if let Some(own) = g.sql.read_words {
        own(s, st);
        return;
    }
    let (words, first) = keywords(s);
    match first {
        Keyword::INSERT | Keyword::COPY | Keyword::LOAD => {
            st.kinds.insert(Kind::Insert);
        }
        Keyword::REPLACE => {
            st.kinds.insert(Kind::Replace);
        }
        Keyword::RENAME => {
            st.kinds.insert(Kind::Alter);
        }
        // MariaDB's ANALYZE [FORMAT=JSON] <statement> runs the statement, as EXPLAIN ANALYZE does; ANALYZE TABLE only
        // reads statistics
        Keyword::ANALYZE if !matches!(second_keyword(&words), Keyword::TABLE | Keyword::LOCAL | Keyword::NO_WRITE_TO_BINLOG) => {
            runs_under(s, g, st);
        }
        Keyword::WITH | Keyword::SELECT | Keyword::EXPLAIN | Keyword::VALUES | Keyword::TABLE => {
            // a data-modifying CTE or EXPLAIN ANALYZE of a write still writes
            if first != Keyword::EXPLAIN {
                scan(s, Scan::Writes, st);
            } else if words.contains(&Keyword::ANALYZE) {
                runs_under(s, g, st);
            }
            // EXPLAIN only plans: no rows of the query's
            if first != Keyword::EXPLAIN {
                query_by_words(s, g, st);
            }
        }
        // SHOW … returns rows
        Keyword::SHOW => st.rows = true,
        // the rest by KEYWORD_KINDS; unparsed: an UPDATE with no WHERE anywhere in the statement counts as every row
        k => scan_keyword(k, &words, st),
    }
    if g.sql.unknown_asks && st.kinds.is_empty() && !st.rows {
        st.unreadable = true;
    }
}

/// A lead rule's reading of statement `s`: its kinds, its code, whether it answers with rows
fn apply(r: &Lead, s: &[Token], g: &EngineGuard, st: &mut Stmt) {
    st.kinds.extend(r.kinds);
    if let Some(then) = r.then {
        then(s, st);
    }
    match r.rows {
        Rows::No => {}
        Rows::Yes => st.rows = true,
        Rows::Query => query_by_words(s, g, st),
    }
}

/// The kinds of the statement an unparsed EXPLAIN ANALYZE (MariaDB's ANALYZE) runs: its INSERT, DELETE and UPDATE,
/// the engine's own writes (CockroachDB's UPSERT) wherever their words start, and a REPLACE. A REPLACE before a ( is no
/// write: it's the REPLACE() function, or DuckDB's * REPLACE (…).
fn runs_under(s: &[Token], g: &EngineGuard, st: &mut Stmt) {
    scan(s, Scan::Writes, st);
    for i in (1..s.len()).filter(|&i| matches!(s[i], Token::Word(_))) {
        if matches!(&s[i], Token::Word(w) if w.keyword == Keyword::REPLACE) && s.get(i + 1) != Some(&Token::LParen) {
            st.kinds.insert(Kind::Replace);
        }
        if let Some(r) = lead_of(g.lead, &s[i..]) {
            st.kinds.extend(r.kinds);
            if let Some(then) = r.then {
                then(&s[i..], st);
            }
        }
    }
}

/// The statement's second keyword; NoKeyword when there's none
fn second_keyword(words: &[Keyword]) -> Keyword {
    words.iter().filter(|k| **k != Keyword::NoKeyword).nth(1).copied().unwrap_or(Keyword::NoKeyword)
}

/// A query read by its words: rows, its own limit (the engine's words, else the shared `sql_limit`), and whether the
/// row limit can go into it: a plain SELECT or WITH that writes nothing, on an engine that places the limit without
/// the AST, and nothing vetoes it. ORDER SIBLINGS BY is Oracle's (a hierarchical query).
fn query_by_words(s: &[Token], g: &EngineGuard, st: &mut Stmt) {
    let first = keywords(s).1;
    st.rows = true;
    st.query = Some(QueryLimit {
        own: g.sql.own_limit.unwrap_or(sql_limit)(s),
        fits: g.sql.own_limit.is_some() && st.kinds.is_empty() && matches!(first, Keyword::SELECT | Keyword::WITH) && !g.sql.veto.is_some_and(|v| v(s)),
        ordered: has_words(s, &["ORDER", "BY"]) || has_words(s, &["ORDER", "SIBLINGS", "BY"]),
    });
}

/// Keywords and the kinds each writes, in the shape of KEYWORD_KINDS: an engine's own words (SQL Server's EXEC and
/// DENY) are a table like it
pub(super) type Words = &'static [(Keyword, &'static [Kind])];

/// Which keywords `scan` reads
#[derive(Clone, Copy)]
pub(super) enum Scan {
    /// a query's data-modifying words only, wherever they sit in it: INSERT, DELETE and UPDATE (a data-modifying CTE,
    /// EXPLAIN ANALYZE of a write, DuckDB's FROM-first queries)
    Writes,
    /// every keyword, not only the first: SQL Server's unparsed T-SQL (statements seldom end in a semicolon, a write can
    /// sit inside IF or after DECLARE) and Oracle's PL/SQL (a block runs the statements in it). The engine's own words
    /// (this table) come first: SQL Server's EXEC and DENY.
    Every(Words),
}

/// The kinds a statement's keywords write (`which` of them): each keyword's own words, else KEYWORD_KINDS and what
/// scan_keyword reads after it, up to the next `;`. FOR UPDATE / FOR NO KEY UPDATE lock rows, they do not change them.
/// Asking once too often beats missing a write.
pub(super) fn scan(s: &[Token], which: Scan, st: &mut Stmt) {
    let (words, _) = keywords(s);
    for (i, &k) in words.iter().enumerate() {
        if k == Keyword::UPDATE && i > 0 && matches!(words[i - 1], Keyword::FOR | Keyword::KEY) {
            continue;
        }
        match which {
            Scan::Writes if !matches!(k, Keyword::INSERT | Keyword::DELETE | Keyword::UPDATE) => continue,
            Scan::Every(own) if !kinds_in(own, k).is_empty() => {
                st.kinds.extend(kinds_in(own, k));
                continue;
            }
            _ => {}
        }
        // the statement this keyword sits in ends at the next ;
        let stop = s[i..].iter().position(|t| *t == Token::SemiColon).map_or(s.len(), |p| i + p);
        scan_keyword(k, &words[i..stop], st);
    }
}

/// The kinds a keyword writes in every keyword scan: the shared reading reads a statement's first keyword, `scan`
/// every keyword (or a query's writes). Each engine adds its own words besides (COPY, REPLACE …; EXEC, DENY).
const KEYWORD_KINDS: Words = &[
    (Keyword::INSERT, &[Kind::Insert]),
    (Keyword::UPDATE, &[Kind::Update]),
    (Keyword::DELETE, &[Kind::Delete]),
    (Keyword::MERGE, &[Kind::Merge]),
    (Keyword::ALTER, &[Kind::Alter]),
    (Keyword::DROP, &[Kind::Drop]),
    (Keyword::TRUNCATE, &[Kind::Truncate]),
    (Keyword::CREATE, &[Kind::Create]),
    (Keyword::GRANT, &[Kind::Grant]),
    (Keyword::REVOKE, &[Kind::Revoke]),
];

/// The kinds keyword `k` writes by `table`; none when it isn't there
fn kinds_in(table: Words, k: Keyword) -> &'static [Kind] {
    table.iter().find(|(w, _)| *w == k).map_or(&[], |(_, kinds)| kinds)
}

/// What a MERGE's WHEN clauses do, by the word each names, read the same way from the AST (guard/ast.rs) and from
/// the words
pub(super) const MERGE_DOES: [(Keyword, Kind); 3] = [(Keyword::INSERT, Kind::Insert), (Keyword::UPDATE, Kind::Update), (Keyword::DELETE, Kind::Delete)];

/// One keyword of unparsed text: its kinds (KEYWORD_KINDS), and in `rest` (the statement from that keyword on): an
/// UPDATE with no WHERE anywhere changes every row; a MERGE does the INSERT, UPDATE and DELETE its words name, and all
/// three when it names none of them (it can't be told: ask about everything a MERGE can do)
fn scan_keyword(k: Keyword, rest: &[Keyword], st: &mut Stmt) {
    st.kinds.extend(kinds_in(KEYWORD_KINDS, k));
    if k == Keyword::UPDATE && !rest.contains(&Keyword::WHERE) {
        st.update_all = true;
    }
    if k == Keyword::MERGE {
        let named: Vec<Kind> = MERGE_DOES.iter().filter(|(w, _)| rest.contains(w)).map(|&(_, k)| k).collect();
        st.kinds.extend(if named.is_empty() { MERGE_DOES.map(|(_, k)| k).to_vec() } else { named });
    }
}

/// A statement's keywords, one per token (NoKeyword for the rest, so positions line up), and its first keyword
pub(super) fn keywords(s: &[Token]) -> (Vec<Keyword>, Keyword) {
    let words: Vec<Keyword> = s.iter().map(|t| if let Token::Word(w) = t { w.keyword } else { Keyword::NoKeyword }).collect();
    let first = words.iter().find(|k| **k != Keyword::NoKeyword).copied().unwrap_or(Keyword::NoKeyword);
    (words, first)
}

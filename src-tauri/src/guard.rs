//! The write guard. Statements are classified from sqlparser's AST (every statement of a run, and
//! statements nested in CTEs, EXPLAIN ANALYZE and the like); when the dialect cannot parse the text,
//! sqlparser's tokenizer splits it at top-level semicolons and the leading keywords decide. Never a
//! regex over the text. Text that cannot even be tokenized counts as unreadable, which asks too.

use std::collections::BTreeSet;
use std::ops::Range;

use sqlparser::ast::Statement;
use sqlparser::dialect::{ClickHouseDialect, Dialect, DuckDbDialect, GenericDialect, MsSqlDialect, MySqlDialect, OracleDialect, PostgreSqlDialect, SQLiteDialect};
use sqlparser::keywords::Keyword;
use sqlparser::parser::{Parser, ParserOptions};
use sqlparser::tokenizer::Token;

#[cfg(test)]
use crate::conns::Conn;
use crate::conns::Engine;

mod ask;
mod ast;
mod cassandra;
mod clickhouse;
mod duckdb;
mod dynamodb;
mod mssql;
mod oracle;
#[cfg(test)]
mod oracle_tests;
mod split;
mod tokens;
pub use ask::{check, check_ops, check_sql, Approval, Ask, GuardState};
#[cfg(test)]
use ask::{warnings, writes_in, Warning};
pub use mssql::{go_batches, top_at, Batch};
pub use oracle::{oracle_fold, oracle_units, OraFlavor, OraUnit};
pub use split::{split, statement_at};
use ast::QueryRead;
use tokens::{has_words, words, Semicolons};

/// Every statement kind that writes, in What to protect's order. Ask to confirm asks about all of them;
/// passphrase protection about the ones in a connection's What to protect. SELECT never asks.
/// EXEC is SQL Server's: a procedure runs whatever it holds, and ypacapy can't see inside it.
/// SET CLUSTER SETTING is CockroachDB's: it changes a setting for the whole cluster, every database and user.
/// OPTIMIZE and SYSTEM are ClickHouse's: OPTIMIZE … FINAL rewrites a whole table, SYSTEM runs the server itself.
/// COPY … TO, INSTALL and LOAD are DuckDB's: COPY … TO (and EXPORT DATABASE) writes files on this Mac, INSTALL
/// downloads an extension and LOAD runs one inside ypacapy.
/// PL/SQL block, PURGE and FLASHBACK are Oracle's: a block (begin, declare, call, exec) runs whatever it holds, PURGE
/// empties the recycle bin for good, FLASHBACK turns a table back in time. MERGE is every engine's that has it: it
/// inserts, updates and deletes in one statement, and asks as MERGE besides the INSERT, UPDATE and DELETE its WHEN
/// clauses do, so a connection guarding DELETE is still asked.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Kind {
    Insert,
    Update,
    Delete,
    Replace,
    Exec,
    PlSql,
    Merge,
    Purge,
    Flashback,
    ClusterSetting,
    Optimize,
    System,
    CopyTo,
    Install,
    Load,
    Alter,
    Drop,
    Truncate,
    Create,
    Grant,
    Revoke,
}

/// Every kind with what the ask shows and a connection's What to protect stores, in the enum's order (checked
/// below). Kind::ALL, Kind::name and STATEMENTS all come from this one list.
const NAMES: [(Kind, &str); 21] = [
    (Kind::Insert, "INSERT"),
    (Kind::Update, "UPDATE"),
    (Kind::Delete, "DELETE"),
    (Kind::Replace, "REPLACE"),
    (Kind::Exec, "EXEC"),
    (Kind::PlSql, "PL/SQL block"),
    (Kind::Merge, "MERGE"),
    (Kind::Purge, "PURGE"),
    (Kind::Flashback, "FLASHBACK"),
    (Kind::ClusterSetting, "SET CLUSTER SETTING"),
    (Kind::Optimize, "OPTIMIZE"),
    (Kind::System, "SYSTEM"),
    (Kind::CopyTo, "COPY … TO"),
    (Kind::Install, "INSTALL"),
    (Kind::Load, "LOAD"),
    (Kind::Alter, "ALTER"),
    (Kind::Drop, "DROP"),
    (Kind::Truncate, "TRUNCATE"),
    (Kind::Create, "CREATE"),
    (Kind::Grant, "GRANT"),
    (Kind::Revoke, "REVOKE"),
];

// a kind's place in NAMES is its discriminant, so Kind::name can index it
const _: () = {
    let mut i = 0;
    while i < NAMES.len() {
        assert!(NAMES[i].0 as usize == i, "NAMES must list the kinds in the enum's order");
        i += 1;
    }
};

impl Kind {
    /// Every kind, in the order above
    pub const ALL: [Kind; 21] = {
        let mut out = [Kind::Insert; 21];
        let mut i = 0;
        while i < out.len() {
            out[i] = NAMES[i].0;
            i += 1;
        }
        out
    };

    /// What the ask shows and a connection's What to protect stores
    pub const fn name(self) -> &'static str {
        NAMES[self as usize].1
    }

    /// It deletes or overwrites: the ask says it cannot be undone
    pub const fn is_final(self) -> bool {
        matches!(self, Kind::Update | Kind::Delete | Kind::Replace | Kind::Merge | Kind::Purge | Kind::Flashback | Kind::Alter | Kind::Drop | Kind::Truncate)
    }
}

/// Every kind's name, in What to protect's order
pub const STATEMENTS: [&str; 21] = {
    let mut out = [""; 21];
    let mut i = 0;
    while i < out.len() {
        out[i] = NAMES[i].1;
        i += 1;
    }
    out
};
/// MongoDB has no statements: what it asks about are kinds of write method, in Writes to ask about's order.
/// mongo_shell::kinds maps each method (and each runCommand) to one of these; reads never ask.
pub const MONGO_KINDS: [&str; 10] = ["insert", "update", "delete", "findAndModify", "bulkWrite", "$out/$merge", "drop", "create", "rename", "users"];

/// One engine's kinds of write (Engine::vocab): what its What to protect lists, and how the guard reads them.
pub struct Vocab {
    /// Every kind, in What to protect's order
    pub kinds: &'static [&'static str],
    /// Whether the kinds asked about (`asked`) delete or overwrite: the ask says it cannot be undone. Redis decides by
    /// command (`ops`), the others by kind. Text nobody can read says nothing either way.
    pub is_final: fn(asked: &[&str], ops: &[String]) -> bool,
    /// The kinds after which the schema tree is stale
    pub ddl: &'static [&'static str],
}

impl Vocab {
    pub fn is_ddl(&self, kind: &str) -> bool {
        self.ddl.contains(&kind)
    }
}

/// The SQL engines (CQL too): the statement kinds above
pub static SQL_VOCAB: Vocab = Vocab {
    kinds: &STATEMENTS,
    is_final: |asked, _| Kind::ALL.iter().any(|k| k.is_final() && asked.contains(&k.name())),
    // a PL/SQL block runs whatever it holds, DDL too (EXECUTE IMMEDIATE 'create …' hides it in a string)
    ddl: &[Kind::Create.name(), Kind::Alter.name(), Kind::Drop.name(), Kind::Purge.name(), Kind::Flashback.name(), Kind::PlSql.name()],
};

/// MongoDB's write methods. What a run drops or creates is told by what ran (db/mongo's ddl), not by kind.
pub static MONGO_VOCAB: Vocab = Vocab {
    kinds: &MONGO_KINDS,
    is_final: |asked, _| asked.iter().any(|k| matches!(*k, "update" | "delete" | "findAndModify" | "bulkWrite" | "$out/$merge" | "drop")),
    ddl: &[],
};

#[derive(Debug, Default)]
pub struct Classified {
    /// In What to protect's order.
    pub kinds: BTreeSet<Kind>,
    /// Statements in the run.
    pub count: usize,
    /// The text could not be tokenized: nobody can say what it does.
    pub unreadable: bool,
    /// The last statement is a query (rows expected).
    pub last_is_query: bool,
    /// One query, no LIMIT/FETCH/locking clause of its own: the row limit can be added to it.
    pub limitable: bool,
    /// Byte offset where the statement text ends (before a trailing semicolon and comments).
    pub end: usize,
    /// Each query in the run with a LIMIT, OFFSET or FETCH of its own: the rows it may return, None when that
    /// is not a plain number (LIMIT ALL, OFFSET without LIMIT, a parameter, FETCH … PERCENT).
    pub limits: Vec<Option<u64>>,
    /// Queries in the run with no LIMIT, OFFSET or FETCH of their own (the row limit may be added to one).
    pub unlimited: usize,
    /// An UPDATE in the run, nested ones too, has no WHERE: it changes every row it reaches.
    pub update_all: bool,
    /// The one limitable query has an ORDER BY of its own. SQL Server pages with OFFSET … FETCH, which needs one.
    pub ordered: bool,
}

impl Classified {
    pub fn names(&self) -> Vec<&'static str> {
        self.kinds.iter().map(|k| k.name()).collect()
    }
    /// CREATE, ALTER or DROP: the schema tree is stale afterwards.
    pub fn ddl(&self) -> bool {
        self.kinds.iter().any(|k| SQL_VOCAB.is_ddl(k.name()))
    }
    /// Adds one more part of the run (a GO batch, an Oracle statement), read on its own: its kinds, statements and
    /// limits, and the last part read says whether the run ends with rows. `limitable`, `ordered` and `end` are the
    /// caller's to say: only it knows where the row limit can go in the whole run.
    pub fn absorb(&mut self, one: &Classified) {
        self.kinds.extend(one.kinds.iter().copied());
        self.count += one.count;
        self.unreadable |= one.unreadable;
        self.update_all |= one.update_all;
        self.limits.extend(one.limits.iter().copied());
        self.unlimited += one.unlimited;
        self.last_is_query = one.last_is_query;
    }
}

// ---------- each engine's reading ----------

/// Whether a statement a lead rule knows answers with rows
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Rows {
    Yes,
    No,
}

/// What a statement's words alone can't say, for a lead rule (ClickHouse's ALTER … DELETE, DuckDB's COPY direction)
type Then = fn(&[Token], &mut Classified);

/// One of an engine's own statements, by the words it opens with (in capitals): the kinds it writes, whether it
/// answers with rows, and code only for what the words can't say. The first rule that matches is the one. In unparsed
/// text it replaces what the shared scan makes of its statement; over parsed text its kinds add to the AST's (a
/// parsed statement that asks nothing says so in SqlGuard::own_kind).
#[derive(Clone, Copy)]
struct Lead {
    words: &'static [&'static str],
    kinds: &'static [Kind],
    rows: Rows,
    then: Option<Then>,
    /// it changes the session's own state (Oracle's ALTER SESSION, SET ROLE): the session isn't kept for another run
    session: bool,
}

const fn lead(words: &'static [&'static str], kinds: &'static [Kind], rows: Rows) -> Lead {
    Lead { words, kinds, rows, then: None, session: false }
}

impl Lead {
    const fn then(self, f: Then) -> Lead {
        Lead { then: Some(f), ..self }
    }
    const fn session(self) -> Lead {
        Lead { session: true, ..self }
    }
}

/// The first of `rules` whose words the statement's words (in capitals) open with
fn lead_rule<'a>(rules: &'a [Lead], words: &[String]) -> Option<&'a Lead> {
    rules.iter().find(|r| words.len() >= r.words.len() && r.words.iter().zip(words).all(|(a, b)| a == b))
}

/// lead_rule for a statement's tokens
fn lead_of<'a>(rules: &'a [Lead], s: &[Token]) -> Option<&'a Lead> {
    let longest = rules.iter().map(|r| r.words.len()).max()?;
    lead_rule(rules, &words(s.iter()).take(longest).collect::<Vec<_>>())
}

/// A rule's reading of statement `s`: its kinds, its code, and, when `rows` (the statement whose rows count), whether
/// it answers with rows
fn apply(r: &Lead, s: &[Token], c: &mut Classified, rows: bool) {
    c.kinds.extend(r.kinds);
    if let Some(then) = r.then {
        then(s, c);
    }
    if rows {
        c.last_is_query = r.rows == Rows::Yes;
    }
}

/// An engine's own scan of a whole unparsed run (SqlGuard::scan_run)
type ScanRun = fn(&[Vec<Token>], &mut Classified);

/// A query's limit of its own: the rows it may return, or Unbounded when that isn't a plain number (LIMIT ALL, OFFSET
/// without a LIMIT, a bind, FETCH … PERCENT, an expression)
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub(crate) enum Bound {
    Rows(u64),
    Unbounded,
}

impl Bound {
    /// A count that may not be a plain number
    fn of(n: Option<u64>) -> Bound {
        n.map_or(Bound::Unbounded, Bound::Rows)
    }
    /// As Classified::limits keeps it
    fn rows(self) -> Option<u64> {
        match self {
            Bound::Rows(n) => Some(n),
            Bound::Unbounded => None,
        }
    }
}

/// What a limit rule reads one plain query from, besides its tokens: the dialect couldn't parse it, or the AST's
/// reading of it
#[derive(Clone, Copy)]
pub(crate) enum Read<'a> {
    Unparsed,
    Parsed(&'a QueryRead<'a>),
}

/// An engine's own reading of one plain query's row limit (SqlGuard::limit_rule), parsed or not: the query's tokens
/// (without whitespace), and the AST's reading when the dialect parsed it. Engine words (ClickHouse's INTO OUTFILE,
/// Oracle's FOR UPDATE) live in the rule.
type LimitRule = fn(&[Token], Read<'_>) -> LimitVerdict;

/// What an engine's limit rule makes of one plain query
pub(crate) struct LimitVerdict {
    /// its own limit; None when it has none
    pub own: Option<Bound>,
    /// it can't take the row limit whatever its shape: there's no result to limit (INTO OUTFILE), or it locks the
    /// rows it reads (FOR UPDATE)
    pub veto: bool,
}

/// One statement as an engine's cutter finds it: where it sits in the run's text (bytes, trimmed: comments before its
/// first word included), and where its first token starts
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Cut {
    pub text: Range<usize>,
    pub first: usize,
}

/// An engine's own statement cut: where each statement of the run sits
type Cutter = fn(&str) -> Vec<Cut>;

/// How the guard reads one engine's text: one per engine, found by guard_of.
struct EngineGuard {
    /// What sqlparser parses and tokenizes the text with
    dialect: &'static (dyn Dialect + Sync),
    /// The run read whole by the engine's own code (SQL Server's GO batches, CQL), in place of classify_one
    classify: Option<fn(&str, &EngineGuard) -> Classified>,
    /// Where each statement of the run sits, cut by the engine's own rule (Cassandra's batches, Oracle's script, SQL
    /// Server's GO lines), in place of split_plain
    split: Option<Cutter>,
    /// The engine's own statements by their leading words: a rule that matches decides its statement, in place of
    /// what sqlparser makes of it, parsed or not (in unparsed text, in place of the shared scan)
    lead: &'static [Lead],
    /// What the engine changes in the shared SQL reading
    sql: SqlGuard,
}

/// What an engine changes in the shared SQL reading (classify_one and what it calls). PLAIN changes nothing.
struct SqlGuard {
    /// statements needn't end in a semicolon
    no_semicolons: bool,
    /// the row limit goes into the select itself (SQL Server's top): a union's first part only would be wrong
    top_into_select: bool,
    /// parsed statements of its own that answer with rows, besides queries and SHOW
    returns_rows: Option<fn(&Statement) -> bool>,
    /// the visitor's reading of a statement before the kinds every engine shares; true: that was all of it (a
    /// statement of the engine's own that asks nothing returns true and adds no kind)
    own_kind: Option<fn(&Statement, &mut BTreeSet<Kind>) -> bool>,
    /// unparsed text: the whole run read by the engine's own scan, in place of the shared one
    scan_run: Option<ScanRun>,
    /// one plain query's row limit read by the engine, parsed or not, where the dialect misreads it or can't say it
    /// all: ClickHouse's LIMIT n BY caps rows per group and doesn't count, Oracle's ROWNUM in a WHERE does
    limit_rule: Option<LimitRule>,
}

const PLAIN: SqlGuard = SqlGuard { no_semicolons: false, top_into_select: false, returns_rows: None, own_kind: None, scan_run: None, limit_rule: None };

/// An engine read the shared way with `dialect`
const fn plain(dialect: &'static (dyn Dialect + Sync)) -> EngineGuard {
    EngineGuard { dialect, classify: None, split: None, lead: &[], sql: PLAIN }
}

static POSTGRES: EngineGuard = plain(&PostgreSqlDialect {});
static MYSQL: EngineGuard = plain(&MySqlDialect {});
static SQLITE: EngineGuard = plain(&SQLiteDialect {});
// CockroachDB's SQL is PostgreSQL's with additions (UPSERT, SHOW …, table@index): what the dialect can't parse goes to
// classify_tokens, which knows those
static COCKROACH: EngineGuard = EngineGuard { lead: CRDB_LEAD, ..plain(&PostgreSqlDialect {}) };
// T-SQL rarely ends a statement with a semicolon
static MSSQL: EngineGuard = EngineGuard {
    classify: Some(mssql::classify),
    split: Some(mssql::split),
    sql: SqlGuard { no_semicolons: true, top_into_select: true, own_kind: Some(mssql::own_kind), scan_run: Some(mssql::scan), ..PLAIN },
    ..plain(&MsSqlDialect {})
};
// ClickHouse's SQL has much the dialect can't parse (parametric aggregates, SYSTEM, ALTER … DELETE): guard/clickhouse.rs
// reads those by their words
static CLICKHOUSE: EngineGuard = EngineGuard { lead: clickhouse::LEAD, sql: SqlGuard { limit_rule: Some(clickhouse::limit_rule), ..PLAIN }, ..plain(&ClickHouseDialect {}) };
// DuckDB's own statements (COPY … TO, INSTALL, LOAD, FROM-first, SUMMARIZE …): guard/duckdb.rs
static DUCKDB: EngineGuard = EngineGuard { lead: duckdb::LEAD, sql: SqlGuard { returns_rows: Some(duckdb::returns_rows), own_kind: Some(duckdb::own_kind), ..PLAIN }, ..plain(&DuckDbDialect) };
// Cassandra: CQL is read by its words (guard/cassandra.rs); the generic dialect only tokenizes it
static CASSANDRA: EngineGuard = EngineGuard { classify: Some(cassandra::classify), split: Some(cassandra::split), lead: cassandra::LEAD, ..plain(&GenericDialect) };
// DynamoDB: PartiQL is read by its words (guard/dynamodb.rs); the generic dialect only tokenizes it and cuts the run
static DYNAMODB: EngineGuard = EngineGuard { classify: Some(dynamodb::classify), lead: dynamodb::LEAD, ..plain(&GenericDialect) };
// Oracle: a script splits at a / on its own line (and at ; outside PL/SQL blocks), blocks and Oracle's own writes are
// read by their words (guard/oracle.rs); the rest parses with sqlparser's Oracle dialect
static ORACLE: EngineGuard = EngineGuard {
    classify: Some(oracle::classify),
    split: Some(oracle::split),
    lead: oracle::LEAD,
    sql: SqlGuard { limit_rule: Some(oracle::limit_rule), own_kind: Some(oracle::own_kind), ..PLAIN },
    ..plain(&OracleDialect {})
};
// MongoDB text never reaches sqlparser (mongo_shell parses it), nor do Redis's commands or the HTTP engines' requests:
// a guard only to keep the match whole
static OTHER: EngineGuard = plain(&GenericDialect);

fn guard_of(engine: Engine) -> &'static EngineGuard {
    match engine {
        Engine::Postgres | Engine::Supabase => &POSTGRES,
        Engine::Cockroach => &COCKROACH,
        Engine::Mysql | Engine::Mariadb => &MYSQL,
        Engine::Sqlite => &SQLITE,
        Engine::Mssql => &MSSQL,
        Engine::Clickhouse => &CLICKHOUSE,
        Engine::Duckdb => &DUCKDB,
        Engine::Cassandra => &CASSANDRA,
        Engine::Dynamodb => &DYNAMODB,
        Engine::Oracle => &ORACLE,
        Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Qdrant => &OTHER,
    }
}

/// CockroachDB's own writes, which PostgreSQL's dialect can't parse, by their first words: UPSERT and IMPORT INTO
/// write rows, SET and RESET CLUSTER SETTING change a setting for the whole cluster. The rest reads as PostgreSQL.
const CRDB_LEAD: &[Lead] = &[
    lead(&["UPSERT"], &[Kind::Insert], Rows::No),
    lead(&["IMPORT", "INTO"], &[Kind::Insert], Rows::No),
    lead(&["SET", "CLUSTER", "SETTING"], &[Kind::ClusterSetting], Rows::No),
    lead(&["RESET", "CLUSTER", "SETTING"], &[Kind::ClusterSetting], Rows::No),
];

// ---------- classifying ----------

pub fn classify(sql: &str, engine: Engine) -> Classified {
    let g = guard_of(engine);
    match g.classify {
        Some(own) => own(sql, g),
        None => classify_one(sql, g),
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

fn classify_one(sql: &str, g: &EngineGuard) -> Classified {
    // tokenized once: where the statement text ends, and the statements the words are read from
    let run = tokens::run(sql, g.dialect, Semicolons);
    let mut c = Classified { end: run.as_ref().map_or_else(|| sql.trim_end().len(), |r| r.end), ..Default::default() };
    let stmts: Option<Vec<Vec<Token>>> = run.map(|r| r.pieces.into_iter().map(|p| p.tokens).collect());
    let parsed = parse(sql, g);
    // the AST's reading of the last statement, when the dialect parsed the run and it ends with a query
    let query = match &parsed {
        Ok(parsed) => ast::classify_parsed(parsed, stmts.as_deref().unwrap_or_default(), g, &mut c),
        Err(_) => {
            classify_tokens(stmts.as_deref(), g, &mut c);
            None
        }
    };
    if let Some(q) = &query {
        c.limitable = q.shape && q.own.is_none();
        c.ordered = q.ordered;
    }
    // the row limit by the engine's own rule, for parsed and unparsed text alike: one plain query, nothing it writes
    if let (Some(rule), Some([s])) = (g.sql.limit_rule, stmts.as_deref()) {
        let first = s.iter().find_map(|t| if let Token::Word(w) = t { Some(w.keyword) } else { None });
        // parsed, the rule reads a query only, with the AST's reading; unparsed, its words alone
        let read = match (&parsed, &query) {
            (Err(_), _) => Some(Read::Unparsed),
            (Ok(_), Some(q)) => Some(Read::Parsed(q)),
            (Ok(_), None) => None,
        };
        if let Some(read) = read.filter(|_| c.kinds.is_empty() && matches!(first, Some(Keyword::SELECT | Keyword::WITH))) {
            let shape = match read {
                Read::Parsed(q) => q.shape,
                // unparsed: its words say whether it's ordered; ORDER SIBLINGS BY is Oracle's (a hierarchical query)
                Read::Unparsed => {
                    c.ordered = has_words(s, &["ORDER", "BY"]) || has_words(s, &["ORDER", "SIBLINGS", "BY"]);
                    true
                }
            };
            by_rule(rule(s, read), shape, &mut c);
        }
    }
    c
}

/// One plain query's row limit as the engine's rule says (`v`): its own limit, or the row limit when it fits (`shape`,
/// the AST's word; unparsed text fits) and the rule doesn't veto it
fn by_rule(v: LimitVerdict, shape: bool, c: &mut Classified) {
    c.last_is_query = true;
    c.limits.clear();
    match v.own {
        Some(b) => {
            c.limits.push(b.rows());
            c.unlimited = 0;
            c.limitable = false;
        }
        None => {
            c.unlimited = 1;
            c.limitable = shape && !v.veto;
        }
    }
}

/// Parts of a run read on their own (SQL Server's GO batches, Oracle's units), each with where it starts in the run's
/// text, read as one run: their kinds, counts and limits together (Classified::absorb). `taker` picks the one part
/// the row limit may go into; it takes it when that part is limitable, and then the run's `limitable`, `ordered` and
/// `end` are that part's (its `end` counted from its start). Otherwise `end` is the caller's. Returns the part that
/// takes the row limit too.
fn fold(parts: &[(usize, &Classified)], end: usize, taker: impl FnOnce(&[(usize, &Classified)]) -> Option<usize>) -> (Classified, Option<usize>) {
    let mut c = Classified { end, ..Default::default() };
    let taken = taker(parts).filter(|&i| parts[i].1.limitable);
    if let Some(i) = taken {
        let (start, p) = parts[i];
        c.limitable = true;
        c.ordered = p.ordered;
        c.end = start + p.end;
    }
    for (_, p) in parts {
        c.absorb(p);
    }
    (c, taken)
}

/// The dialect could not parse the text: read the statements (`stmts`, split at top-level semicolons by the
/// tokenizer; None when it couldn't) by their leading keywords.
fn classify_tokens(stmts: Option<&[Vec<Token>]>, g: &EngineGuard, c: &mut Classified) {
    let Some(stmts) = stmts else {
        c.unreadable = true;
        c.count = 1;
        return;
    };
    c.count = stmts.len();
    if let Some(scan_run) = g.sql.scan_run {
        scan_run(stmts, c);
        return;
    }
    for s in stmts {
        // the engine's own words first: a rule that matches decides the statement
        if let Some(r) = lead_of(g.lead, s) {
            apply(r, s, c, true);
            continue;
        }
        let (words, first) = keywords(s);
        match first {
            Keyword::INSERT | Keyword::COPY | Keyword::LOAD => {
                c.kinds.insert(Kind::Insert);
            }
            Keyword::REPLACE => {
                c.kinds.insert(Kind::Replace);
            }
            Keyword::RENAME => {
                c.kinds.insert(Kind::Alter);
            }
            Keyword::WITH | Keyword::SELECT | Keyword::EXPLAIN | Keyword::VALUES | Keyword::TABLE => {
                // a data-modifying CTE or EXPLAIN ANALYZE of a write still writes
                let explain_only = first == Keyword::EXPLAIN && !words.contains(&Keyword::ANALYZE);
                if !explain_only {
                    scan_query(&words, c);
                }
                c.last_is_query = first != Keyword::EXPLAIN;
                continue;
            }
            // SHOW … returns rows
            Keyword::SHOW => {
                c.last_is_query = true;
                continue;
            }
            // the rest by keyword_kinds; unparsed: an UPDATE with no WHERE anywhere in the statement counts as every row
            k => scan_keyword(k, &words, c),
        }
        c.last_is_query = false;
    }
}

/// A query's data-modifying words, wherever they sit in it: INSERT, DELETE and UPDATE (a data-modifying CTE, EXPLAIN
/// ANALYZE of a write). The shared scan's and DuckDB's FROM-first queries.
fn scan_query(words: &[Keyword], c: &mut Classified) {
    for (i, &k) in words.iter().enumerate() {
        let prev = if i > 0 { words[i - 1] } else { Keyword::NoKeyword };
        match k {
            Keyword::INSERT | Keyword::DELETE => scan_keyword(k, &words[i..], c),
            // FOR UPDATE / FOR NO KEY UPDATE lock rows, they do not change them
            Keyword::UPDATE if !matches!(prev, Keyword::FOR | Keyword::KEY) => scan_keyword(k, &words[i..], c),
            _ => {}
        }
    }
}

/// The kinds a keyword writes in every keyword scan: the shared one reads a statement's first keyword,
/// scan_every_keyword every keyword (SQL Server's T-SQL, Oracle's PL/SQL). Each adds its own words besides (COPY,
/// REPLACE …; EXEC, DENY).
fn keyword_kinds(k: Keyword) -> &'static [Kind] {
    match k {
        Keyword::INSERT => &[Kind::Insert],
        Keyword::UPDATE => &[Kind::Update],
        Keyword::DELETE => &[Kind::Delete],
        Keyword::MERGE => &[Kind::Merge],
        Keyword::ALTER => &[Kind::Alter],
        Keyword::DROP => &[Kind::Drop],
        Keyword::TRUNCATE => &[Kind::Truncate],
        Keyword::CREATE => &[Kind::Create],
        Keyword::GRANT => &[Kind::Grant],
        Keyword::REVOKE => &[Kind::Revoke],
        _ => &[],
    }
}

/// One keyword of unparsed text: its kinds (keyword_kinds), and in `rest` (the statement from that keyword on): an
/// UPDATE with no WHERE anywhere changes every row; a MERGE does the INSERT, UPDATE and DELETE its words name, and all
/// three when it names none of them (it can't be told: ask about everything a MERGE can do)
fn scan_keyword(k: Keyword, rest: &[Keyword], c: &mut Classified) {
    c.kinds.extend(keyword_kinds(k));
    if k == Keyword::UPDATE && !rest.contains(&Keyword::WHERE) {
        c.update_all = true;
    }
    if k == Keyword::MERGE {
        let does = [(Keyword::INSERT, Kind::Insert), (Keyword::UPDATE, Kind::Update), (Keyword::DELETE, Kind::Delete)];
        let named: Vec<Kind> = does.iter().filter(|(w, _)| rest.contains(w)).map(|&(_, k)| k).collect();
        c.kinds.extend(if named.is_empty() { does.map(|(_, k)| k).to_vec() } else { named });
    }
}

/// Every keyword of a statement, not only its first: SQL Server's unparsed T-SQL (statements seldom end in a semicolon,
/// a write can sit inside IF or after DECLARE) and Oracle's PL/SQL (a block runs the statements in it). Each keyword's
/// kinds: the engine's own words first (`own`: SQL Server's EXEC and DENY), else keyword_kinds and what scan_keyword
/// reads after it, up to the next `;`. FOR UPDATE / FOR NO KEY UPDATE lock rows, they do not change them. Asking once
/// too often beats missing a write.
fn scan_every_keyword(s: &[Token], own: fn(Keyword) -> &'static [Kind], c: &mut Classified) {
    let (words, _) = keywords(s);
    for (i, &k) in words.iter().enumerate() {
        let prev = if i > 0 { words[i - 1] } else { Keyword::NoKeyword };
        if k == Keyword::UPDATE && matches!(prev, Keyword::FOR | Keyword::KEY) {
            continue;
        }
        let mine = own(k);
        if !mine.is_empty() {
            c.kinds.extend(mine);
            continue;
        }
        // the statement this keyword sits in ends at the next ;
        let stop = s[i..].iter().position(|t| *t == Token::SemiColon).map_or(s.len(), |p| i + p);
        scan_keyword(k, &words[i..stop], c);
    }
}

/// A statement's keywords, one per token (NoKeyword for the rest, so positions line up), and its first keyword
fn keywords(s: &[Token]) -> (Vec<Keyword>, Keyword) {
    let words: Vec<Keyword> = s.iter().map(|t| if let Token::Word(w) = t { w.keyword } else { Keyword::NoKeyword }).collect();
    let first = words.iter().find(|k| **k != Keyword::NoKeyword).copied().unwrap_or(Keyword::NoKeyword);
    (words, first)
}

/// The window's side of `statement_at`
pub mod commands {
    use crate::conns::Engine;

    /// ⌘↵ on every SQL engine: the statement around the cursor, cut as the guard cuts the run (Oracle's `/` lines and
    /// PL/SQL blocks, SQL Server's GO lines, Cassandra's batches), in UTF-16 offsets in and out
    #[tauri::command]
    pub fn statement_at(text: String, cursor: usize, engine: Engine) -> Option<(usize, usize)> {
        super::statement_at(&text, cursor, engine)
    }
}

/// The statement changes data or structure (any kind the guard knows as a write)
pub fn writes(sql: &str, engine: Engine) -> bool {
    !classify(sql, engine).kinds.is_empty()
}

/// The statement is a query: rows are expected, even none
pub fn is_query(sql: &str, engine: Engine) -> bool {
    classify(sql, engine).last_is_query
}

#[cfg(test)]
mod tests;

#[cfg(test)]
mod protect_tests;

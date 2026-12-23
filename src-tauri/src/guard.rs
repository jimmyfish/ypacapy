//! The write guard. Each engine cuts a run into its statements one way (`EngineGuard::cut`), and that one cut is what
//! the console's split, ⌘↵'s statement and the guard's reading all use. Statements are classified from sqlparser's AST
//! (every statement of a run, and statements nested in CTEs, EXPLAIN ANALYZE and the like); when the dialect cannot
//! parse the text, each statement's words decide, from sqlparser's tokenizer. Never a regex over the text. Text that
//! cannot even be tokenized counts as unreadable, which asks too.
//!
//! `classify` reads a run into one `Stmt` per statement; everything the run as a whole says (its kinds, whether it ends
//! with rows, where the row limit goes) is derived from that list (`Classified::of`).

use std::collections::BTreeSet;
use std::ops::Range;

use sqlparser::dialect::{
    ClickHouseDialect, Dialect, DuckDbDialect, GenericDialect, MsSqlDialect, MySqlDialect, OracleDialect, PostgreSqlDialect, SQLiteDialect,
};
use sqlparser::tokenizer::Token;

#[cfg(test)]
use crate::conns::Conn;
use crate::conns::Engine;
use crate::db::elastic::guard::EsKind;
use crate::db::mongo::shell::MongoKind;
use crate::db::qdrant::guard::QdKind;
use crate::db::redis::cli::RedisKind;

mod ask;
mod ast;
mod cassandra;
mod clickhouse;
mod duckdb;
mod dynamodb;
mod mssql;
pub(crate) mod ops;
mod oracle;
mod read;
mod split;
mod tokens;
pub(crate) use ask::check_ops;
#[cfg(test)]
use ask::{asked, target_of, warnings, Warning};
pub use ask::{check, check_sql, Approval, Ask, GuardState, Target};
pub use mssql::{top_at, Batch};
// the batches alone: the run takes them with the guard's reading (`script`)
pub use dynamodb::PartiqlUnit;
#[cfg(test)]
pub use mssql::go_batches;
use ops::{write_kinds, Row, WriteKind};
pub use oracle::{OraFlavor, OraUnit};
#[cfg(test)]
pub use split::split;
pub use split::{statement_at, statement_spans};
use tokens::{is_word, Piece};

write_kinds! {
    /// Every statement kind that writes, in What to protect's order. Ask to confirm asks about all of them;
    /// passphrase protection about the ones in a connection's What to protect. SELECT never asks.
    /// EXEC is SQL Server's: a procedure runs whatever it holds, and ypacapy can't see inside it. PostgreSQL's CALL and
    /// DO and MySQL's CALL read as EXEC too, though their What to protect doesn't list it: they always ask.
    /// SET CLUSTER SETTING is CockroachDB's: it changes a setting for the whole cluster, every database and user.
    /// OPTIMIZE and SYSTEM are ClickHouse's: OPTIMIZE … FINAL rewrites a whole table, SYSTEM runs the server itself.
    /// COPY … TO, INSTALL and LOAD are DuckDB's: COPY … TO (and EXPORT DATABASE) writes files on this Mac, INSTALL
    /// downloads an extension and LOAD runs one inside ypacapy.
    /// PL/SQL block, PURGE and FLASHBACK are Oracle's: a block (begin, declare, call, exec) runs whatever it holds, PURGE
    /// empties the recycle bin for good, FLASHBACK turns a table back in time. MERGE is every engine's that has it: it
    /// inserts, updates and deletes in one statement, and asks as MERGE besides the INSERT, UPDATE and DELETE its WHEN
    /// clauses do, so a connection guarding DELETE is still asked.
    ///
    /// Each row: what the ask shows and a connection's What to protect stores; final, it deletes or overwrites (the ask
    /// says it cannot be undone); ddl, the schema tree is stale after it: CREATE, ALTER, DROP, PURGE, FLASHBACK, and a
    /// PL/SQL block, which runs whatever it holds, DDL too (EXECUTE IMMEDIATE 'create …' hides it in a string).
    pub enum Kind {
        Insert => Row::of("INSERT"),
        Update => Row::of("UPDATE").final_(),
        Delete => Row::of("DELETE").final_(),
        Replace => Row::of("REPLACE").final_(),
        Exec => Row::of("EXEC"),
        PlSql => Row::of("PL/SQL block").ddl(),
        Merge => Row::of("MERGE").final_(),
        Purge => Row::of("PURGE").final_().ddl(),
        Flashback => Row::of("FLASHBACK").final_().ddl(),
        ClusterSetting => Row::of("SET CLUSTER SETTING"),
        Optimize => Row::of("OPTIMIZE"),
        System => Row::of("SYSTEM"),
        CopyTo => Row::of("COPY … TO"),
        Install => Row::of("INSTALL"),
        Load => Row::of("LOAD"),
        Alter => Row::of("ALTER").final_().ddl(),
        Drop => Row::of("DROP").final_().ddl(),
        Truncate => Row::of("TRUNCATE").final_(),
        Create => Row::of("CREATE").ddl(),
        Grant => Row::of("GRANT"),
        Revoke => Row::of("REVOKE"),
    }
}

// ---------- each engine's kinds: the one registry ----------

/// One engine's kinds of write (Engine::vocab): every kind its guard reads, and the ones its What to protect lists.
#[derive(Clone, Copy)]
pub struct Vocab {
    /// Every kind the engine's guard reads, its kind enum's rows: SQL's statement kinds, MongoDB's methods …
    rows: &'static [Row],
    /// A SQL engine's: the statement kinds its What to protect lists. None: every row (an engine read as ops lists
    /// each of its kinds).
    own: Option<&'static [Kind]>,
}

impl Vocab {
    /// An engine read as ops: What to protect lists each of its kinds
    fn every<K: WriteKind>() -> Vocab {
        Vocab { rows: K::ROWS, own: None }
    }

    /// A SQL engine whose What to protect lists `own`
    fn sql(own: &'static [Kind]) -> Vocab {
        Vocab { rows: Kind::ROWS, own: Some(own) }
    }

    /// The kind at row `at` is one What to protect lists
    fn owns(self, at: usize) -> bool {
        self.own.is_none_or(|l| l.iter().any(|k| k.at() == at))
    }

    /// Every kind What to protect lists, in its order: what the window shows and a connection's What to protect stores
    pub fn kinds(self) -> impl Iterator<Item = &'static str> {
        self.rows.iter().enumerate().filter(move |&(i, _)| self.owns(i)).map(|(_, r)| r.name)
    }

    /// Whether a connection whose What to protect is `protect` (as stored: None when never changed, every kind) asks
    /// about the kind at row `at`. The list only narrows the engine's own kinds: text that lands on a kind its What to
    /// protect doesn't list (a stray DROP in PartiQL, a REPLACE on PostgreSQL) always asks, Low and Strict alike,
    /// whatever the list says. Nothing in the window could untick it.
    fn asks(self, protect: Option<&[String]>, at: usize) -> bool {
        let Some(row) = self.rows.get(at).filter(|_| self.owns(at)) else { return true };
        protect.is_none_or(|l| l.iter().any(|x| x == row.name))
    }
}

/// What the guard knows of one engine (`spec`): its kinds of write, and for a SQL engine how its text is read
#[derive(Clone, Copy)]
pub struct GuardSpec {
    pub vocab: Vocab,
    /// How the guard reads a SQL engine's text; None for the others: MongoDB's text never reaches sqlparser
    /// (mongo_shell parses it), nor do Redis's commands or the HTTP engines' requests, which the guard reads as ops
    /// (check_ops)
    sql: Option<&'static EngineGuard>,
}

#[cfg(test)]
impl GuardSpec {
    /// The guard reads the engine's text by statement, as SQL (CQL and PartiQL too)
    pub fn reads_sql(&self) -> bool {
        self.sql.is_some()
    }
}

/// Each engine's guard, in one row per engine: its kinds of write (what its What to protect lists) and, for a SQL
/// engine, how its text is read. Engine::vocab and the guard's reading both come from here.
pub fn spec(engine: Engine) -> GuardSpec {
    let sql = |g: &'static EngineGuard, own: &'static [Kind]| GuardSpec { vocab: Vocab::sql(own), sql: Some(g) };
    let ops = |vocab: Vocab| GuardSpec { vocab, sql: None };
    match engine {
        Engine::Postgres | Engine::Supabase => sql(&POSTGRES, lists::SQL),
        Engine::Cockroach => sql(&COCKROACH, lists::COCKROACH),
        Engine::Mysql | Engine::Mariadb => sql(&MYSQL, lists::MYSQL),
        Engine::Sqlite => sql(&SQLITE, lists::SQLITE),
        Engine::Mssql => sql(&MSSQL, lists::MSSQL),
        Engine::Clickhouse => sql(&CLICKHOUSE, lists::CLICKHOUSE),
        Engine::Duckdb => sql(&DUCKDB, lists::DUCKDB),
        Engine::Cassandra => sql(&CASSANDRA, lists::CASSANDRA),
        Engine::Dynamodb => sql(&DYNAMODB, lists::DYNAMODB),
        Engine::Oracle => sql(&ORACLE, lists::ORACLE),
        Engine::Mongo => ops(Vocab::every::<MongoKind>()),
        Engine::Redis => ops(Vocab::every::<RedisKind>()),
        Engine::Elasticsearch | Engine::Opensearch => ops(Vocab::every::<EsKind>()),
        Engine::Qdrant => ops(Vocab::every::<QdKind>()),
    }
}

impl Engine {
    /// Its kinds of write: What to protect's list, and which kinds the guard asks about (guard::spec)
    pub fn vocab(self) -> Vocab {
        spec(self).vocab
    }
}

/// The guard of a SQL engine; None for the engines read as ops (GuardSpec::sql)
fn guard_of(engine: Engine) -> Option<&'static EngineGuard> {
    spec(engine).sql
}

// ---------- what the guard reads ----------

/// One statement of a run as the guard reads it. A statement the person wrote is usually one Stmt; T-SQL, which seldom
/// ends a statement with a semicolon, can hold several in one cut, and each the dialect parses is a Stmt of its own.
#[derive(Clone, Debug, Default)]
pub struct Stmt {
    /// The cut it sits in (an index into Classified::cuts)
    pub cut: usize,
    /// In What to protect's order.
    pub kinds: BTreeSet<Kind>,
    /// It answers with rows (a query, SHOW, DESCRIBE …)
    pub rows: bool,
    /// It's a query whose rows the row limit counts: its own limit and whether the limit can go into it
    pub query: Option<QueryLimit>,
    /// An UPDATE in it, nested ones too, has no WHERE: it changes every row it reaches.
    pub update_all: bool,
    /// Nobody can say what it does: its text doesn't tokenize, or the engine doesn't know its words.
    pub unreadable: bool,
    /// Byte offset where its text ends in the run (before a trailing semicolon and comments): where the row limit
    /// goes after it
    pub end: usize,
}

/// A query's rows as the row limit sees them
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct QueryLimit {
    /// Its own LIMIT, TOP, FETCH, OFFSET or ROWNUM; None when it has none
    pub own: Option<Bound>,
    /// The row limit can go into it as it's shaped (a plain body, no locking clause, nothing that vetoes it), if it has
    /// no limit of its own
    pub fits: bool,
    /// An ORDER BY of its own. SQL Server and Oracle page with OFFSET … FETCH, which needs one.
    pub ordered: bool,
}

/// A query's limit of its own: the rows it may return, or Unbounded when that isn't a plain number (LIMIT ALL, OFFSET
/// without a LIMIT, a bind, FETCH … PERCENT, an expression)
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Bound {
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

/// One statement as an engine's cut finds it: where it sits in the run's text (bytes, trimmed: comments before its
/// first word included), and where its first token starts
#[derive(Clone, Debug, PartialEq)]
pub struct Cut {
    pub text: Range<usize>,
    pub first: usize,
}

impl Cut {
    fn of<T>(p: &Piece<T>) -> Cut {
        Cut { text: p.text.clone(), first: p.first() }
    }
}

/// A run read by the guard: each statement (`stmts`), the cuts they sit in, and what the run as a whole says, derived
/// from the statements once (`Classified::of`)
#[derive(Debug, Default, Clone)]
pub struct Classified {
    pub stmts: Vec<Stmt>,
    /// The run's statements as the person wrote them (what `split` gives)
    pub cuts: Vec<Cut>,
    /// In What to protect's order.
    pub kinds: BTreeSet<Kind>,
    /// Statements in the run.
    pub count: usize,
    /// Some statement can't be read: nobody can say what it does.
    pub unreadable: bool,
    /// The last statement is a query (rows expected).
    pub last_is_query: bool,
    /// One query, no LIMIT/FETCH/locking clause of its own: the row limit can be added to it.
    pub limitable: bool,
    /// Byte offset where the statement text ends (before a trailing semicolon and comments): the limitable query's
    /// end when there is one.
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
    /// The cut the row limit goes into, when the run is limitable (an Oracle script's unit, by index)
    pub limit_at: Option<usize>,
}

/// One statement as the person wrote it (a cut), with what the guard read in it: what the console history shows
pub struct Part<'a> {
    pub text: &'a str,
    /// a statement in it writes
    pub writes: bool,
    /// its last statement answers with rows
    pub query: bool,
}

/// Which statement of a run the row limit may go into
#[derive(Clone, Copy)]
enum LimitInto {
    /// the run's only statement
    Only,
    /// the only statement of the run that answers with rows: blocks and writes around it run as they are (Oracle)
    OnlyRows,
}

impl Classified {
    /// The run as a whole, from its statements: their kinds and limits together, whether the last one answers with
    /// rows, and the one the row limit goes into (`into`), when it can take it
    fn of(stmts: Vec<Stmt>, cuts: Vec<Cut>, into: LimitInto) -> Classified {
        let mut c = Classified { count: stmts.len(), last_is_query: stmts.last().is_some_and(|s| s.rows), ..Default::default() };
        for s in &stmts {
            c.kinds.extend(s.kinds.iter().copied());
            c.unreadable |= s.unreadable;
            c.update_all |= s.update_all;
            match s.query.map(|q| q.own) {
                Some(Some(b)) => c.limits.push(b.rows()),
                Some(None) => c.unlimited += 1,
                None => {}
            }
        }
        let mut takers = (0..stmts.len()).filter(|&i| match into {
            LimitInto::Only => true,
            LimitInto::OnlyRows => stmts[i].rows,
        });
        let taker = match (takers.next(), takers.next()) {
            (Some(i), None) => Some(i),
            _ => None,
        };
        let taker = taker.filter(|&i| stmts[i].query.is_some_and(|q| q.own.is_none() && q.fits));
        match taker {
            Some(i) => {
                c.limitable = true;
                c.ordered = stmts[i].query.is_some_and(|q| q.ordered);
                c.end = stmts[i].end;
                c.limit_at = Some(stmts[i].cut);
            }
            None => c.end = stmts.last().map_or(0, |s| s.end),
        }
        c.stmts = stmts;
        c.cuts = cuts;
        c
    }

    /// The kinds' names, in What to protect's order: what the tests compare (the ask carries the kinds themselves)
    #[cfg(test)]
    pub fn names(&self) -> Vec<&'static str> {
        self.kinds.iter().map(|k| k.name()).collect()
    }
    /// CREATE, ALTER or DROP: the schema tree is stale afterwards.
    pub fn ddl(&self) -> bool {
        self.kinds.iter().any(|k| k.is_ddl())
    }
    /// The run's statements as the person wrote them (`sql`, the text it read), each with what its statements do
    pub fn parts<'a>(&'a self, sql: &'a str) -> Vec<Part<'a>> {
        self.cuts
            .iter()
            .enumerate()
            .map(|(i, cut)| {
                let mine = || self.stmts.iter().filter(move |s| s.cut == i);
                Part { text: &sql[cut.text.clone()], writes: mine().any(|s| !s.kinds.is_empty()), query: mine().next_back().is_some_and(|s| s.rows) }
            })
            .collect()
    }

    /// Each non-empty statement cut of `sql` (the same cuts `split` gives), without re-tokenizing
    pub fn cut_texts<'a>(&'a self, sql: &'a str) -> Vec<&'a str> {
        self.cuts.iter().filter(|c| !c.text.is_empty()).map(|c| &sql[c.text.clone()]).collect()
    }

    /// Each non-empty statement cut of `sql` with whether its last statement answers with rows and whether any
    /// statement in it is COPY … TO, without re-tokenizing or re-classifying
    pub fn cut_stmts<'a>(&'a self, sql: &'a str) -> Vec<(&'a str, bool, bool)> {
        self.cuts
            .iter()
            .enumerate()
            .filter(|(_, cut)| !cut.text.is_empty())
            .map(|(i, cut)| {
                let mine = || self.stmts.iter().filter(move |s| s.cut == i);
                (&sql[cut.text.clone()], mine().next_back().is_some_and(|s| s.rows), mine().any(|s| s.kinds.contains(&Kind::CopyTo)))
            })
            .collect()
    }

    /// The text of each statement that answers with rows, in run order: one per result set the run gives back. A
    /// statement runs from where the one before it in its cut ended (its cut's start for the first) to its own end,
    /// the semicolon and blanks before it left off.
    pub fn row_texts<'a>(&self, sql: &'a str) -> Vec<&'a str> {
        let (mut cut, mut from) = (usize::MAX, 0);
        let mut out = vec![];
        for s in &self.stmts {
            if s.cut != cut {
                cut = s.cut;
                from = self.cuts.get(cut).map_or(s.end, |c| c.text.start);
            }
            if s.rows {
                out.push(sql.get(from..s.end).unwrap_or("").trim_start_matches(|c: char| c == ';' || c.is_whitespace()));
            }
            from = s.end;
        }
        out
    }
}

// ---------- each engine's reading ----------

/// Whether a statement a lead rule knows answers with rows, and whether the row limit counts them
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Rows {
    No,
    /// rows, as SHOW's: no query the row limit counts
    Yes,
    /// a query: its own limit is read by its words
    Query,
}

/// What a statement's words alone can't say, for a lead rule (ClickHouse's ALTER … DELETE, DuckDB's COPY direction,
/// the statements in Cassandra's batch)
type Then = fn(&[Token], &mut Stmt);

/// One of an engine's own statements, by the words it opens with: the kinds it writes, whether it answers with rows,
/// and code only for what the words can't say. The first rule that matches is the one. In unparsed text it replaces
/// what the shared reading makes of its statement; over parsed text its kinds add to the AST's (a parsed statement that
/// asks nothing says so in SqlGuard::own_kind). The guard's one shape of word table: Oracle's flavors and SQL Server's
/// modules are lead rules too, told apart by their `tag`.
#[derive(Clone, Copy)]
struct Lead<T: 'static = ()> {
    /// the words it opens with, in capitals: `"A|B"` is either, a pattern ending in `*` any number of them (none too)
    words: &'static [&'static str],
    /// it isn't this rule when the word after `words` is one of these (`"A|B"`): EXECUTE IMMEDIATE is PL/SQL's
    unless: &'static str,
    kinds: &'static [Kind],
    rows: Rows,
    then: Option<Then>,
    /// it changes the session's own state (Oracle's ALTER SESSION, SET ROLE): the session isn't kept for another run
    session: bool,
    tag: T,
}

const fn lead(words: &'static [&'static str], kinds: &'static [Kind], rows: Rows) -> Lead {
    Lead { words, unless: "", kinds, rows, then: None, session: false, tag: () }
}

impl Lead {
    const fn then(self, f: Then) -> Lead {
        Lead { then: Some(f), ..self }
    }
    const fn session(self) -> Lead {
        Lead { session: true, ..self }
    }
    const fn unless(self, words: &'static str) -> Lead {
        Lead { unless: words, ..self }
    }
    const fn tag<U>(self, tag: U) -> Lead<U> {
        Lead { words: self.words, unless: self.unless, kinds: self.kinds, rows: self.rows, then: self.then, session: self.session, tag }
    }
}

impl<T> Lead<T> {
    /// The statement's words open with the rule's (`words`, then not one of `unless`)
    fn opens(&self, s: &[Token]) -> bool {
        let mut words = s.iter().filter(|t| matches!(t, Token::Word(_))).peekable();
        for p in self.words {
            match p.strip_suffix('*') {
                Some(any) => while words.next_if(|w| is_word(Some(w), any)).is_some() {},
                None if words.next().is_some_and(|w| is_word(Some(w), p)) => {}
                None => return false,
            }
        }
        self.unless.is_empty() || !is_word(words.next(), self.unless)
    }
}

/// The first of `rules` the statement's words open with
fn lead_of<'a, T>(rules: &'a [Lead<T>], s: &[Token]) -> Option<&'a Lead<T>> {
    rules.iter().find(|r| r.opens(s))
}

/// An engine's own reading of one plain query's row limit, by its words
type Limit = fn(&[Token]) -> Option<Bound>;

/// How the guard reads one engine's text: one per SQL engine, found by guard_of.
struct EngineGuard {
    /// What sqlparser parses and tokenizes the text with
    dialect: &'static (dyn Dialect + Sync),
    /// Where each statement of the run sits and how it's read: the engine's own rule (SQL Server's GO batches,
    /// Oracle's script, Cassandra's batches) or the shared cut at top-level semicolons (`split::plain`). The console's
    /// split, ⌘↵'s statement and the guard's reading all come from it.
    cut: fn(&str, &EngineGuard) -> Cuts,
    /// The engine's own statements by their leading words: a rule that matches decides its statement, in place of
    /// what sqlparser makes of it, parsed or not (in unparsed text, in place of the shared reading)
    lead: &'static [Lead],
    /// Which statement the row limit may go into
    limit_into: LimitInto,
    /// What the engine changes in the shared SQL reading
    sql: SqlGuard,
}

/// How the shared SQL reading takes an engine's text
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reading {
    /// The dialect parses what it can (the AST decides), and the words read the rest. An UPDATE without WHERE changes
    /// every row.
    Parsed,
    /// Only the words decide: CQL and PartiQL, which no dialect parses. An UPDATE never changes every row: both name
    /// the row by its key, or the engine refuses it.
    WordsOnly,
}

/// What an engine changes in the shared SQL reading (guard/read.rs and what it calls). PLAIN changes nothing.
struct SqlGuard {
    /// the dialect parses it, or only its words decide
    reading: Reading,
    /// statements needn't end in a semicolon
    no_semicolons: bool,
    /// the row limit goes into the select itself (SQL Server's top): a union's first part only would be wrong
    top_into_select: bool,
    /// parsed statements of its own that answer with rows, besides queries and SHOW
    returns_rows: Option<fn(&sqlparser::ast::Statement) -> bool>,
    /// the visitor's reading of a statement before the kinds every engine shares; true: that was all of it (a
    /// statement of the engine's own that asks nothing returns true and adds no kind)
    own_kind: Option<fn(&sqlparser::ast::Statement, &mut BTreeSet<Kind>) -> bool>,
    /// unparsed statements read by the engine's own scan, in place of the shared one (SQL Server's T-SQL)
    read_words: Option<Then>,
    /// a query's own limit by the engine's words, parsed or not, where the dialect misreads it or can't say it all:
    /// ClickHouse's LIMIT n BY caps rows per group and doesn't count, Oracle's ROWNUM in a WHERE does. None: the AST's
    /// reading for parsed text, `tokens::sql_limit` for the rest. Some also means an unparsed plain query can take the
    /// row limit: the engine doesn't write it into the text (Cassandra's page size, DynamoDB's Limit, ClickHouse's
    /// setting) or knows where it goes without the AST (Oracle's fetch first).
    own_limit: Option<Limit>,
    /// a query that can't take the row limit whatever its shape: there's no result to limit (INTO OUTFILE), or it
    /// locks the rows it reads (FOR UPDATE)
    veto: Option<fn(&[Token]) -> bool>,
    /// a statement nothing reads counts as unreadable: DynamoDB refuses what it doesn't know, but ypacapy can't say
    /// what it would do
    unknown_asks: bool,
}

const PLAIN: SqlGuard = SqlGuard {
    reading: Reading::Parsed,
    no_semicolons: false,
    top_into_select: false,
    returns_rows: None,
    own_kind: None,
    read_words: None,
    own_limit: None,
    veto: None,
    unknown_asks: false,
};

/// An engine read the shared way with `dialect`
const fn plain(dialect: &'static (dyn Dialect + Sync)) -> EngineGuard {
    EngineGuard { dialect, cut: split::plain, lead: &[], limit_into: LimitInto::Only, sql: PLAIN }
}

/// How the guard reads each piece of a cut
#[derive(Clone, Debug)]
enum Read {
    /// SQL, read with the other statements of its group (`group`, an index into Cuts::groups: the run, a GO batch, an
    /// Oracle unit): the AST where the dialect parses the group, else its words. `adds`: kinds it has either way (EXEC
    /// of a batch that opens with a procedure's name). `words`: kinds in place of its words' reading (a T-SQL batch
    /// defining a procedure, whose body doesn't run now).
    Sql { group: usize, adds: &'static [Kind], words: Option<&'static [Kind]> },
    /// Code ypacapy can't see all of (PL/SQL): `kinds`, and every kind its keywords name. `query`: a query follows the
    /// code (WITH FUNCTION): rows, its own limit by its words, never the row limit.
    Code { kinds: &'static [Kind], query: bool },
    /// These kinds, nothing more to read (a stored unit's CREATE; SQL*Plus's own commands, which ask nothing)
    Fixed(&'static [Kind]),
    /// Text that doesn't tokenize: nobody can say what it does
    Unreadable,
}

/// A run cut by its engine: each statement with how it's read, and the text of each group the dialect parses at once
struct Cuts {
    pieces: Vec<Piece<Read>>,
    groups: Vec<Range<usize>>,
}

impl Cuts {
    /// Text that doesn't tokenize: one statement nobody can read, the whole of it trimmed (none when that is empty)
    fn unreadable(sql: &str) -> Cuts {
        let text = tokens::trim(sql, 0, sql.len());
        let pieces = if text.is_empty() { vec![] } else { vec![Piece { end: text.end, text, tokens: vec![], spans: vec![], tag: Read::Unreadable }] };
        Cuts { pieces, groups: vec![] }
    }
}

/// Each SQL engine's What to protect (`spec`). Vocab lists them in What to protect's order, whatever order they're
/// written in here. A run's statements can land on a kind its engine's list doesn't have (a stray REPLACE on
/// PostgreSQL): that one always asks (Vocab::asks).
mod lists {
    use super::Kind::{self, *};

    /// The kinds every SQL engine's What to protect lists: what the shared reading can give. MERGE only where the
    /// engine has it (PostgreSQL 15+, SQL Server, Oracle, DuckDB); MySQL, MariaDB, SQLite, CockroachDB, ClickHouse,
    /// CQL and PartiQL don't
    pub(super) const SQL: &[Kind] = &[Insert, Update, Delete, Merge, Alter, Drop, Truncate, Create, Grant, Revoke];
    pub(super) const MYSQL: &[Kind] = &[Insert, Update, Delete, Replace, Alter, Drop, Truncate, Create, Grant, Revoke];
    /// SQLite empties a table with DELETE (no TRUNCATE), and a file has no users to grant to
    pub(super) const SQLITE: &[Kind] = &[Insert, Update, Delete, Alter, Drop, Create];
    pub(super) const COCKROACH: &[Kind] = &[Insert, Update, Delete, ClusterSetting, Alter, Drop, Truncate, Create, Grant, Revoke];
    pub(super) const MSSQL: &[Kind] = &[Insert, Update, Delete, Exec, Merge, Alter, Drop, Truncate, Create, Grant, Revoke];
    pub(super) const CLICKHOUSE: &[Kind] = &[Insert, Update, Delete, Replace, Optimize, System, Alter, Drop, Truncate, Create, Grant, Revoke];
    /// a file has no users to grant to
    pub(super) const DUCKDB: &[Kind] = &[Insert, Update, Delete, Merge, CopyTo, Install, Load, Alter, Drop, Truncate, Create];
    /// PartiQL only reads and writes items (IAM grants, not SQL)
    pub(super) const DYNAMODB: &[Kind] = &[Insert, Update, Delete];
    pub(super) const CASSANDRA: &[Kind] = &[Insert, Update, Delete, Alter, Drop, Truncate, Create, Grant, Revoke];
    pub(super) const ORACLE: &[Kind] = &[Insert, Update, Delete, PlSql, Merge, Purge, Flashback, Alter, Drop, Truncate, Create, Grant, Revoke];
}

static POSTGRES: EngineGuard = EngineGuard { lead: PG_LEAD, ..plain(&PostgreSqlDialect {}) };
static MYSQL: EngineGuard = EngineGuard { lead: MYSQL_LEAD, ..plain(&MySqlDialect {}) };
static SQLITE: EngineGuard = plain(&SQLiteDialect {});
// CockroachDB's SQL is PostgreSQL's with additions (UPSERT, SHOW …, table@index): what the dialect can't parse is read
// by its words, which know those
static COCKROACH: EngineGuard = EngineGuard { lead: CRDB_LEAD, ..plain(&PostgreSqlDialect {}) };
// T-SQL rarely ends a statement with a semicolon
static MSSQL: EngineGuard = EngineGuard {
    cut: mssql::cut_run,
    sql: SqlGuard { no_semicolons: true, top_into_select: true, own_kind: Some(mssql::own_kind), read_words: Some(mssql::read_words), ..PLAIN },
    ..plain(&MsSqlDialect {})
};
// ClickHouse's SQL has much the dialect can't parse (parametric aggregates, SYSTEM, ALTER … DELETE): guard/clickhouse.rs
// reads those by their words
static CLICKHOUSE: EngineGuard = EngineGuard {
    lead: clickhouse::LEAD,
    sql: SqlGuard { own_limit: Some(clickhouse::limit), veto: Some(clickhouse::veto), ..PLAIN },
    ..plain(&ClickHouseDialect {})
};
// DuckDB's own statements (COPY … TO, INSTALL, LOAD, FROM-first, SUMMARIZE …): guard/duckdb.rs
static DUCKDB: EngineGuard = EngineGuard { lead: duckdb::LEAD, sql: SqlGuard { returns_rows: Some(duckdb::returns_rows), ..PLAIN }, ..plain(&DuckDbDialect) };
// Cassandra: CQL is read by its words (guard/cassandra.rs); the generic dialect only tokenizes it
static CASSANDRA: EngineGuard = EngineGuard {
    cut: cassandra::cut,
    lead: cassandra::LEAD,
    sql: SqlGuard { reading: Reading::WordsOnly, own_limit: Some(cassandra::limit), ..PLAIN },
    ..plain(&GenericDialect)
};
// DynamoDB: PartiQL is read by its words (guard/dynamodb.rs); the generic dialect only tokenizes it and cuts the run
static DYNAMODB: EngineGuard = EngineGuard {
    lead: dynamodb::LEAD,
    sql: SqlGuard { reading: Reading::WordsOnly, own_limit: Some(dynamodb::limit), unknown_asks: true, ..PLAIN },
    ..plain(&GenericDialect)
};
// Oracle: a script splits at a / on its own line (and at ; outside PL/SQL blocks), blocks and Oracle's own writes are
// read by their words (guard/oracle.rs); the rest parses with sqlparser's Oracle dialect
static ORACLE: EngineGuard = EngineGuard {
    cut: oracle::cut_run,
    lead: oracle::LEAD,
    limit_into: LimitInto::OnlyRows,
    sql: SqlGuard { own_limit: Some(oracle::limit), veto: Some(oracle::veto), ..PLAIN },
    ..plain(&OracleDialect {})
};

/// CockroachDB's own writes, which PostgreSQL's dialect can't parse, by their first words: UPSERT and IMPORT INTO
/// write rows, SET and RESET CLUSTER SETTING change a setting for the whole cluster. The rest reads as PostgreSQL.
const CRDB_LEAD: &[Lead] = &[
    lead(&["CALL|DO"], &[Kind::Exec], Rows::No),
    lead(&["UPSERT"], &[Kind::Insert], Rows::No),
    lead(&["IMPORT", "INTO"], &[Kind::Insert], Rows::No),
    lead(&["SET|RESET", "CLUSTER", "SETTING"], &[Kind::ClusterSetting], Rows::No),
];

/// PostgreSQL's (and Supabase's) CALL runs a procedure and DO an anonymous block: either runs whatever it holds, which
/// ypacapy can't see (a DO body is one dollar-quoted string). EXEC, as SQL Server's: not in What to protect's list, so
/// it always asks (Vocab::asks). The dialect parses CALL but not DO; the rule reads both, parsed or not.
const PG_LEAD: &[Lead] = &[lead(&["CALL|DO"], &[Kind::Exec], Rows::No)];

/// MySQL's (and MariaDB's) CALL runs a procedure: EXEC, as PostgreSQL's. EXECUTE runs a prepared statement, or with
/// MariaDB's IMMEDIATE a string, and MariaDB's BEGIN NOT ATOMIC a block: ypacapy can't see all of what they run, so they
/// are EXEC too. PREPARE alone runs nothing and a plain BEGIN only opens a transaction: neither asks. MySQL's DO only
/// evaluates expressions, as a SELECT that returns nothing: it asks nothing, as SELECT doesn't.
const MYSQL_LEAD: &[Lead] = &[lead(&["CALL|EXECUTE"], &[Kind::Exec], Rows::No), lead(&["BEGIN", "NOT", "ATOMIC"], &[Kind::Exec], Rows::No)];

// ---------- classifying ----------

/// The run read by the guard: each statement, and the run as a whole. An engine the guard doesn't read as SQL gets
/// its whole text as one statement nobody can read.
pub fn classify(sql: &str, engine: Engine) -> Classified {
    match guard_of(engine) {
        Some(g) => read::read(sql, g, (g.cut)(sql, g), false),
        None => read::read(sql, &POSTGRES, Cuts::unreadable(sql), false),
    }
}

/// A script and the guard's reading of it from one cut: SQL Server's GO batches, Oracle's units. What the run sends
/// and what the guard asked about are the same pieces.
pub trait Script: Sized {
    fn script(sql: &str) -> (Vec<Self>, Classified);
}

/// `Script::script` for the parts `P`: `guard::script::<Batch>(sql)`, `guard::script::<OraUnit>(sql)`
pub fn script<P: Script>(sql: &str) -> (Vec<P>, Classified) {
    P::script(sql)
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

    /// The play buttons beside the query's lines: every statement as ⌘↵ cuts it, `(start, end, first)` each, where
    /// `first` is where its first token starts, all in UTF-16 offsets
    #[tauri::command]
    pub fn statement_spans(text: String, engine: Engine) -> Vec<(usize, usize, usize)> {
        super::statement_spans(&text, engine)
    }
}

#[cfg(test)]
mod tests;

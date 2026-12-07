//! The write guard. Statements are classified from sqlparser's AST (every statement of a run, and
//! statements nested in CTEs, EXPLAIN ANALYZE and the like); when the dialect cannot parse the text,
//! sqlparser's tokenizer splits it at top-level semicolons and the leading keywords decide. Never a
//! regex over the text. Text that cannot even be tokenized counts as unreadable, which asks too.

use std::collections::{BTreeSet, HashMap};
use std::ops::ControlFlow;
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use sqlparser::ast::{Expr, LimitClause, Query, SetExpr, Statement, TopQuantity, Value, Visit, Visitor};
use sqlparser::dialect::{ClickHouseDialect, Dialect, DuckDbDialect, MsSqlDialect, MySqlDialect, PostgreSqlDialect, SQLiteDialect};
use sqlparser::keywords::Keyword;
use sqlparser::parser::{Parser, ParserOptions};
use sqlparser::tokenizer::{Token, Tokenizer};

use crate::auth::Verdict;
use crate::conns::{Conn, Engine, SecurityLevel};

mod cassandra;
mod clickhouse;
mod duckdb;
mod mssql;
mod tokens;
pub use mssql::{go_batches, top_at, Batch};
use tokens::{locator, pieces, statements, words};

/// Every statement kind that writes, in What to protect's order. Ask to confirm asks about all of them;
/// passphrase protection about the ones in a connection's What to protect. SELECT never asks.
/// EXEC is SQL Server's: a procedure runs whatever it holds, and ypacapy can't see inside it.
/// SET CLUSTER SETTING is CockroachDB's: it changes a setting for the whole cluster, every database and user.
/// OPTIMIZE and SYSTEM are ClickHouse's: OPTIMIZE … FINAL rewrites a whole table, SYSTEM runs the server itself.
/// COPY … TO, INSTALL and LOAD are DuckDB's: COPY … TO (and EXPORT DATABASE) writes files on this Mac, INSTALL
/// downloads an extension and LOAD runs one inside ypacapy.
#[derive(Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Debug)]
pub enum Kind {
    Insert,
    Update,
    Delete,
    Replace,
    Exec,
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

impl Kind {
    /// Every kind, in the order above
    pub const ALL: [Kind; 17] = [
        Kind::Insert,
        Kind::Update,
        Kind::Delete,
        Kind::Replace,
        Kind::Exec,
        Kind::ClusterSetting,
        Kind::Optimize,
        Kind::System,
        Kind::CopyTo,
        Kind::Install,
        Kind::Load,
        Kind::Alter,
        Kind::Drop,
        Kind::Truncate,
        Kind::Create,
        Kind::Grant,
        Kind::Revoke,
    ];

    /// What the ask shows and a connection's What to protect stores
    pub const fn name(self) -> &'static str {
        match self {
            Kind::Insert => "INSERT",
            Kind::Update => "UPDATE",
            Kind::Delete => "DELETE",
            Kind::Replace => "REPLACE",
            Kind::Exec => "EXEC",
            Kind::ClusterSetting => "SET CLUSTER SETTING",
            Kind::Optimize => "OPTIMIZE",
            Kind::System => "SYSTEM",
            Kind::CopyTo => "COPY … TO",
            Kind::Install => "INSTALL",
            Kind::Load => "LOAD",
            Kind::Alter => "ALTER",
            Kind::Drop => "DROP",
            Kind::Truncate => "TRUNCATE",
            Kind::Create => "CREATE",
            Kind::Grant => "GRANT",
            Kind::Revoke => "REVOKE",
        }
    }

    /// It deletes or overwrites: the ask says it cannot be undone
    pub const fn is_final(self) -> bool {
        matches!(self, Kind::Update | Kind::Delete | Kind::Replace | Kind::Alter | Kind::Drop | Kind::Truncate)
    }
}

/// Every kind's name, in What to protect's order
pub const STATEMENTS: [&str; 17] = {
    let mut out = [""; 17];
    let mut i = 0;
    while i < out.len() {
        out[i] = Kind::ALL[i].name();
        i += 1;
    }
    out
};
/// MongoDB has no statements: what it asks about are kinds of write method, in Writes to ask about's order.
/// mongo_shell::kinds maps each method (and each runCommand) to one of these; reads never ask.
pub const MONGO_KINDS: [&str; 10] = ["insert", "update", "delete", "findAndModify", "bulkWrite", "$out/$merge", "drop", "create", "rename", "users"];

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
        [Kind::Create, Kind::Alter, Kind::Drop].iter().any(|k| self.kinds.contains(k))
    }
}

fn dialect(engine: Engine) -> Box<dyn Dialect> {
    match engine {
        // CockroachDB's SQL is PostgreSQL's with additions (UPSERT, SHOW …, table@index): what the dialect can't
        // parse goes to classify_tokens, which knows those
        Engine::Postgres | Engine::Cockroach => Box::new(PostgreSqlDialect {}),
        Engine::Mysql | Engine::Mariadb => Box::new(MySqlDialect {}),
        Engine::Sqlite => Box::new(SQLiteDialect {}),
        Engine::Mssql => Box::new(MsSqlDialect {}),
        // ClickHouse's SQL has much the dialect can't parse (parametric aggregates, SYSTEM, ALTER … DELETE):
        // guard/clickhouse.rs reads those by their words
        Engine::Clickhouse => Box::new(ClickHouseDialect {}),
        // DuckDB's own statements (COPY … TO, INSTALL, LOAD, FROM-first, SUMMARIZE …): guard/duckdb.rs
        Engine::Duckdb => Box::new(DuckDbDialect {}),
        // MongoDB text never reaches sqlparser (mongo_shell parses it); a dialect only to keep the match whole
        // Cassandra: CQL is read by its words (guard/cassandra.rs); the generic dialect only tokenizes it
        Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Qdrant | Engine::Cassandra => Box::new(sqlparser::dialect::GenericDialect {}),
    }
}

pub fn classify(sql: &str, engine: Engine) -> Classified {
    match engine {
        Engine::Mssql => mssql::classify(sql),
        Engine::Clickhouse => clickhouse::classify(sql),
        Engine::Cassandra => cassandra::classify(sql),
        _ => classify_one(sql, engine),
    }
}

/// An engine's own scan of a whole unparsed run (SqlGuard::scan_run)
type ScanRun = fn(&[Vec<Token>], &mut Classified);
/// An engine's own scan of one unparsed statement; true when its words decided it (SqlGuard::scan)
type Scan = fn(&[Token], &[Keyword], &mut Classified) -> bool;

/// What an engine changes in the shared SQL reading (classify_one and what it calls). PLAIN changes nothing.
struct SqlGuard {
    /// statements needn't end in a semicolon
    no_semicolons: bool,
    /// the row limit goes into the select itself (SQL Server's top): a union's first part only would be wrong
    top_into_select: bool,
    /// parsed statements of its own that answer with rows, besides queries and SHOW
    returns_rows: Option<fn(&Statement) -> bool>,
    /// the visitor's reading of a statement before the kinds every engine shares; true: that was all of it
    own_kind: Option<fn(&Statement, &mut BTreeSet<Kind>) -> bool>,
    /// unparsed text: the whole run read by the engine's own scan, in place of the shared one
    scan_run: Option<ScanRun>,
    /// unparsed text: each statement by the engine's own words first; true when they decided it
    scan: Option<Scan>,
}

fn sql_guard(engine: Engine) -> &'static SqlGuard {
    const PLAIN: SqlGuard = SqlGuard { no_semicolons: false, top_into_select: false, returns_rows: None, own_kind: None, scan_run: None, scan: None };
    // T-SQL rarely ends a statement with a semicolon
    const MSSQL: SqlGuard = SqlGuard { no_semicolons: true, top_into_select: true, own_kind: Some(mssql::own_kind), scan_run: Some(mssql::scan), ..PLAIN };
    const DUCKDB: SqlGuard = SqlGuard { returns_rows: Some(duckdb::returns_rows), own_kind: Some(duckdb::own_kind), scan: Some(duckdb::scan), ..PLAIN };
    const COCKROACH: SqlGuard = SqlGuard { scan: Some(crdb_scan), ..PLAIN };
    match engine {
        Engine::Mssql => &MSSQL,
        Engine::Duckdb => &DUCKDB,
        Engine::Cockroach => &COCKROACH,
        Engine::Postgres | Engine::Mysql | Engine::Mariadb | Engine::Sqlite | Engine::Clickhouse | Engine::Cassandra | Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Qdrant => &PLAIN,
    }
}

fn parse(sql: &str, g: &SqlGuard, d: &dyn Dialect) -> Result<Vec<Statement>, sqlparser::parser::ParserError> {
    let mut p = Parser::new(d);
    if g.no_semicolons {
        let mut o = ParserOptions::new();
        o.require_semicolon_stmt_delimiter = false;
        p = p.with_options(o);
    }
    p.try_with_sql(sql)?.parse_statements()
}

fn classify_one(sql: &str, engine: Engine) -> Classified {
    let d = dialect(engine);
    let g = sql_guard(engine);
    let mut c = Classified { end: statement_end(sql, &*d), ..Default::default() };
    match parse(sql, g, &*d) {
        Ok(stmts) => {
            c.count = stmts.len();
            for s in &stmts {
                classify_stmt(s, g, &mut c.kinds, &mut c.update_all);
                if let Statement::Query(q) = s {
                    match limit_of(q) {
                        Some(l) => c.limits.push(l),
                        None => c.unlimited += 1,
                    }
                }
            }
            if let Some(Statement::Query(q)) = stmts.last() {
                c.last_is_query = true;
                let plain_body = if g.top_into_select {
                    // top goes into the select itself: a union's first part only would be wrong
                    matches!(q.body.as_ref(), SetExpr::Select(s) if s.into.is_none() && s.top.is_none())
                } else {
                    matches!(q.body.as_ref(), SetExpr::Select(s) if s.into.is_none()) || matches!(q.body.as_ref(), SetExpr::SetOperation { .. } | SetExpr::Query(_))
                };
                c.limitable = stmts.len() == 1 && plain_body && q.limit_clause.is_none() && q.fetch.is_none() && q.locks.is_empty() && q.for_clause.is_none();
                c.ordered = q.order_by.is_some();
            }
            // SHOW returns rows (MySQL's SHOW TABLES, PostgreSQL's SHOW search_path, CockroachDB's SHOW RANGES …)
            if stmts.last().is_some_and(is_show) {
                c.last_is_query = true;
            }
            if stmts.last().is_some_and(|s| g.returns_rows.is_some_and(|rows| rows(s))) {
                c.last_is_query = true;
            }
        }
        Err(_) => classify_tokens(sql, engine, g, &mut c),
    }
    c
}

/// The statements sqlparser reads as a SHOW: each returns rows
fn is_show(s: &Statement) -> bool {
    matches!(
        s,
        Statement::ShowFunctions { .. }
            | Statement::ShowVariable { .. }
            | Statement::ShowStatus { .. }
            | Statement::ShowVariables { .. }
            | Statement::ShowCreate { .. }
            | Statement::ShowColumns { .. }
            | Statement::ShowCatalogs { .. }
            | Statement::ShowDatabases { .. }
            | Statement::ShowProcessList { .. }
            | Statement::ShowSchemas { .. }
            | Statement::ShowCharset(_)
            | Statement::ShowObjects(_)
            | Statement::ShowTables { .. }
            | Statement::ShowViews { .. }
            | Statement::ShowCollation { .. }
    )
}

/// The rows a top-level query may return, by its own LIMIT, OFFSET or FETCH; None when it has none of them.
fn limit_of(q: &Query) -> Option<Option<u64>> {
    let n = |e: &Expr| match e {
        Expr::Value(v) => match &v.value {
            Value::Number(s, _) => s.parse::<u64>().ok(),
            _ => None,
        },
        _ => None,
    };
    // SQL Server's TOP; TOP … PERCENT is no plain number
    if let SetExpr::Select(s) = q.body.as_ref() {
        if let Some(t) = &s.top {
            return Some(match &t.quantity {
                _ if t.percent => None,
                Some(TopQuantity::Constant(c)) => Some(*c),
                Some(TopQuantity::Expr(e)) => n(e),
                None => None,
            });
        }
    }
    match (&q.limit_clause, &q.fetch) {
        (Some(LimitClause::LimitOffset { limit, .. }), _) => Some(limit.as_ref().and_then(n)),
        (Some(LimitClause::OffsetCommaLimit { limit, .. }), _) => Some(n(limit)),
        // FETCH FIRST ROW ONLY is one row
        (None, Some(f)) if !f.percent => Some(f.quantity.as_ref().map_or(Some(1), n)),
        (None, Some(_)) => Some(None),
        (None, None) => None,
    }
}

fn classify_stmt(s: &Statement, g: &SqlGuard, out: &mut BTreeSet<Kind>, update_all: &mut bool) {
    // EXPLAIN without ANALYZE only plans: the statement under it does not run
    if matches!(s, Statement::Explain { analyze: false, .. } | Statement::ExplainTable { .. }) {
        return;
    }
    // defining a procedure, function or trigger runs none of its body (T-SQL's is parsed, not a string)
    if let Statement::CreateProcedure { .. } | Statement::CreateFunction(_) | Statement::CreateTrigger(_) | Statement::AlterTrigger(_) | Statement::AlterFunction(_) = s {
        kind_of(s, out);
        return;
    }
    struct V<'a>(&'a mut BTreeSet<Kind>, &'a mut bool, Option<fn(&Statement, &mut BTreeSet<Kind>) -> bool>);
    impl Visitor for V<'_> {
        type Break = ();
        fn pre_visit_statement(&mut self, s: &Statement) -> ControlFlow<()> {
            if self.2.is_some_and(|own| own(s, self.0)) {
                return ControlFlow::Continue(());
            }
            kind_of(s, self.0);
            if let Statement::Update(u) = s {
                if u.selection.is_none() {
                    *self.1 = true;
                }
            }
            ControlFlow::Continue(())
        }
        fn pre_visit_query(&mut self, q: &sqlparser::ast::Query) -> ControlFlow<()> {
            // PostgreSQL's SELECT … INTO new_table creates a table
            if let SetExpr::Select(sel) = q.body.as_ref() {
                if sel.into.is_some() {
                    self.0.insert(Kind::Create);
                }
            }
            ControlFlow::Continue(())
        }
    }
    let _ = s.visit(&mut V(out, update_all, g.own_kind));
}

fn kind_of(s: &Statement, out: &mut BTreeSet<Kind>) {
    match s {
        Statement::Insert(i) => {
            out.insert(if i.replace_into { Kind::Replace } else { Kind::Insert });
        }
        Statement::Update { .. } => {
            out.insert(Kind::Update);
        }
        Statement::Delete { .. } => {
            out.insert(Kind::Delete);
        }
        Statement::Merge { .. } => {
            out.extend([Kind::Insert, Kind::Update, Kind::Delete]);
        }
        Statement::Truncate { .. } => {
            out.insert(Kind::Truncate);
        }
        // SQL Server's DENY changes permissions as GRANT does
        Statement::Grant { .. } | Statement::GrantRole { .. } | Statement::Deny(_) => {
            out.insert(Kind::Grant);
        }
        Statement::Revoke { .. } | Statement::RevokeRole { .. } => {
            out.insert(Kind::Revoke);
        }
        Statement::Copy { to: false, .. } | Statement::LoadData { .. } => {
            out.insert(Kind::Insert);
        }
        Statement::RenameTable { .. } => {
            out.insert(Kind::Alter);
        }
        // a query writes nothing of its own (what it nests is visited too), and it's the commonest: no Debug text for it
        Statement::Query(_) => {}
        _ => {
            // the Create*, Alter* and Drop* families have dozens of AST variants: go by the variant's name
            let dbg = format!("{s:?}");
            let name: String = dbg.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
            if name.starts_with("Create") {
                out.insert(Kind::Create);
            } else if name.starts_with("Alter") {
                out.insert(Kind::Alter);
            } else if name.starts_with("Drop") {
                out.insert(Kind::Drop);
            }
        }
    }
}

/// The dialect could not parse the text: split it with the tokenizer and read the leading keywords.
fn classify_tokens(sql: &str, engine: Engine, g: &SqlGuard, c: &mut Classified) {
    let Some(stmts) = statements(sql, engine) else {
        c.unreadable = true;
        c.count = 1;
        return;
    };
    c.count = stmts.len();
    if let Some(scan_run) = g.scan_run {
        scan_run(&stmts, c);
        return;
    }
    for s in &stmts {
        let (words, first) = keywords(s);
        if g.scan.is_some_and(|scan| scan(s, &words, c)) {
            continue;
        }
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

/// The kinds a keyword writes in every keyword scan: the shared one and Cassandra's read a statement's first keyword,
/// SQL Server's every keyword. Each adds its own words besides (COPY, REPLACE …; EXEC, DENY).
fn keyword_kinds(k: Keyword) -> &'static [Kind] {
    match k {
        Keyword::INSERT => &[Kind::Insert],
        Keyword::UPDATE => &[Kind::Update],
        Keyword::DELETE => &[Kind::Delete],
        Keyword::MERGE => &[Kind::Insert, Kind::Update, Kind::Delete],
        Keyword::ALTER => &[Kind::Alter],
        Keyword::DROP => &[Kind::Drop],
        Keyword::TRUNCATE => &[Kind::Truncate],
        Keyword::CREATE => &[Kind::Create],
        Keyword::GRANT => &[Kind::Grant],
        Keyword::REVOKE => &[Kind::Revoke],
        _ => &[],
    }
}

/// One keyword of unparsed text: its kinds (keyword_kinds), and an UPDATE with no WHERE anywhere in `rest` (the
/// statement from that keyword on) changes every row
fn scan_keyword(k: Keyword, rest: &[Keyword], c: &mut Classified) {
    c.kinds.extend(keyword_kinds(k));
    if k == Keyword::UPDATE && !rest.contains(&Keyword::WHERE) {
        c.update_all = true;
    }
}

/// A statement's keywords, one per token (NoKeyword for the rest, so positions line up), and its first keyword
fn keywords(s: &[Token]) -> (Vec<Keyword>, Keyword) {
    let words: Vec<Keyword> = s.iter().map(|t| if let Token::Word(w) = t { w.keyword } else { Keyword::NoKeyword }).collect();
    let first = words.iter().find(|k| **k != Keyword::NoKeyword).copied().unwrap_or(Keyword::NoKeyword);
    (words, first)
}

/// CockroachDB's own writes, which PostgreSQL's dialect can't parse, by their first words: UPSERT and IMPORT INTO
/// write rows, SET and RESET CLUSTER SETTING change a setting for the whole cluster. False: read it as PostgreSQL.
fn crdb_scan(s: &[Token], _: &[Keyword], c: &mut Classified) -> bool {
    let mut w = words(s.iter());
    let (a, b, d) = (w.next().unwrap_or_default(), w.next().unwrap_or_default(), w.next().unwrap_or_default());
    let k = if a == "UPSERT" || (a == "IMPORT" && b == "INTO") {
        Kind::Insert
    } else if (a == "SET" || a == "RESET") && b == "CLUSTER" && d == "SETTING" {
        Kind::ClusterSetting
    } else {
        return false;
    };
    c.kinds.insert(k);
    c.last_is_query = false;
    true
}

/// Where the statement text ends: before a trailing semicolon and anything after it that is only
/// whitespace or comments. Used to add the row limit after the query, not after a comment.
fn statement_end(sql: &str, d: &dyn Dialect) -> usize {
    let Ok(tokens) = Tokenizer::new(d, sql).tokenize_with_location() else { return sql.trim_end().len() };
    let offset = locator(sql);
    let significant = |t: &Token| !matches!(t, Token::Whitespace(_) | Token::SemiColon | Token::EOF);
    let Some(last) = tokens.iter().rposition(|t| significant(&t.token)) else { return 0 };
    // tokens are contiguous (whitespace and comments are tokens too): the last one ends where the next starts
    match tokens.get(last + 1) {
        Some(next) if next.token != Token::EOF => offset(next.span.start.line, next.span.start.column),
        _ => sql.len(),
    }
}

// ---------- console history ----------

/// The statements of a run as the person wrote them, trimmed, empty ones dropped. A Cassandra batch
/// (BEGIN … APPLY BATCH) is one statement, semicolons and all; every other engine's run is cut by `split_plain`.
pub fn split(sql: &str, engine: Engine) -> Vec<String> {
    match engine {
        Engine::Cassandra => cassandra::split(sql),
        _ => split_plain(sql, engine),
    }
}

/// The run cut at top-level semicolons, as the guard reads it (`tokens::pieces`). Untokenizable text stays one piece.
fn split_plain(sql: &str, engine: Engine) -> Vec<String> {
    match pieces(sql, engine) {
        Some(p) if !p.is_empty() => p.iter().map(|p| sql[p.text.clone()].to_string()).collect(),
        _ => vec![sql.trim().to_string()],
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

// ---------- state ----------

#[derive(Default)]
struct Inner {
    /// Per connection id: after its passphrase or Touch ID, its protected statements run without
    /// asking until then. Unlocking one connection never unlocks another.
    unlocked_until: HashMap<String, Instant>,
    /// What to protect and passphrase protection, opened for changes until Settings or the
    /// connection dialog closes.
    protect_unlocked: bool,
}

#[derive(Default)]
pub struct GuardState(Mutex<Inner>);

impl GuardState {
    pub fn protect_unlocked(&self) -> bool {
        self.0.lock().map(|g| g.protect_unlocked).unwrap_or(false)
    }
    fn unlocked(&self, conn_id: &str) -> bool {
        self.0.lock().ok().and_then(|g| g.unlocked_until.get(conn_id).copied()).is_some_and(|t| Instant::now() < t)
    }
    fn note_unlock(&self, conn_id: &str, secs: u32) {
        if let Ok(mut g) = self.0.lock() {
            if secs > 0 {
                g.unlocked_until.insert(conn_id.to_string(), Instant::now() + Duration::from_secs(secs.into()));
            } else {
                g.unlocked_until.remove(conn_id);
            }
        }
    }
    pub fn reset(&self) {
        if let Ok(mut g) = self.0.lock() {
            *g = Inner::default();
        }
    }
    pub fn set_protect_unlocked(&self, on: bool) {
        if let Ok(mut g) = self.0.lock() {
            g.protect_unlocked = on;
        }
    }
}

/// What the person gave when ypacapy asked before a guarded run.
#[derive(Deserialize, Debug)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Approval {
    Confirm,
    Passphrase { passphrase: String },
    TouchId,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Ask {
    pub kinds: Vec<&'static str>,
    /// MongoDB: the methods the run calls that are asked about (deleteMany, $merge), shown in place of the kinds
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ops: Option<Vec<String>>,
    /// low (confirm) or strict (passphrase)
    pub level: SecurityLevel,
    pub touch_id: bool,
    pub unreadable: bool,
    /// a wrong passphrase on the previous try
    pub error: Option<String>,
    /// something asked about deletes or overwrites: the ask says it cannot be undone
    #[serde(rename = "final")]
    pub final_: bool,
    /// The connection's warnings that apply to this run. They ask whatever the security level; only the
    /// connection's own switches turn them off.
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<Warning>,
}

/// A run that may do more than was meant. SQL engines only (each run that goes through `check_sql`).
#[derive(Serialize, Debug, Clone, PartialEq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Warning {
    /// A query can return more than BIG_LIMIT rows. limit: its LIMIT, or the row limit ypacapy adds (added);
    /// None when nothing bounds it (LIMIT ALL, OFFSET only, a parameter, or no limit and none added).
    BigLimit { limit: Option<u64>, added: bool },
    /// An UPDATE without WHERE: every row of its table changes.
    UpdateAll,
}

/// More rows than this asks first. Fixed: a row limit raised in Settings or on the connection still warns.
pub const BIG_LIMIT: u64 = 100;

/// The connection's warnings for a classified run. `console`: typed in a query tab (table tabs read a page
/// at a time and never warn about size). `added`: the row limit ypacapy adds to this run's one query, if it does.
pub fn warnings(c: &Classified, conn: &Conn, settings: &crate::settings::SettingsState, console: bool, added: Option<u64>) -> Vec<Warning> {
    let mut out = vec![];
    if console && conn.warns_big_limit(settings) {
        // each query's bound: its own, else the added row limit, else none; the biggest one, unbounded first
        let own = c.limits.iter().map(|&l| (l, false));
        let rest = (c.unlimited > 0).then_some((added, added.is_some()));
        let big = own.chain(rest).filter(|(l, _)| l.is_none_or(|n| n > BIG_LIMIT)).max_by_key(|(l, _)| l.unwrap_or(u64::MAX));
        if let Some((limit, added)) = big {
            out.push(Warning::BigLimit { limit, added });
        }
    }
    if c.update_all && conn.warns_update_all(settings) {
        out.push(Warning::UpdateAll);
    }
    out
}

/// check() plus the connection's warnings, for the SQL console. The guard asks as before, with the warnings
/// added to its ask. When it would not ask (None, statements it leaves alone, Strict still unlocked), the
/// warnings still ask to confirm; any approval answers them.
pub async fn check_sql(c: &Classified, conn: &Conn, settings: &crate::settings::SettingsState, console: bool, added: Option<u64>, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    let warns = warnings(c, conn, settings, console, added);
    let approved = approval.is_some();
    if let Some(mut ask) = check(c, conn, approval, guard).await? {
        ask.warnings = warns;
        return Ok(Some(ask));
    }
    if warns.is_empty() || approved {
        return Ok(None);
    }
    // no kinds: nothing the security level asks about; the warnings say what this ask is for
    let update_all = warns.contains(&Warning::UpdateAll);
    Ok(Some(Ask {
        kinds: vec![],
        ops: None,
        level: SecurityLevel::Low,
        touch_id: false,
        unreadable: false,
        error: None,
        final_: update_all,
        warnings: warns,
    }))
}

/// Whether the kinds asked about delete or overwrite. Redis decides by command (ops), the others by kind.
/// Text nobody can read says nothing either way.
fn is_final(engine: Engine, asked: &[&'static str], ops: Option<&Vec<String>>) -> bool {
    match engine {
        Engine::Redis => ops.is_some_and(|o| crate::redis_cli::is_final(o)),
        Engine::Elasticsearch | Engine::Opensearch => crate::es_req::is_final(asked),
        Engine::Qdrant => crate::qd_req::is_final(asked),
        Engine::Mongo => asked.iter().any(|k| matches!(*k, "update" | "delete" | "findAndModify" | "bulkWrite" | "$out/$merge" | "drop")),
        _ => engine.is_sql() && Kind::ALL.iter().any(|k| k.is_final() && asked.contains(&k.name())),
    }
}

/// Whether a run may go ahead. Ok(None): run. Ok(Some(ask)): ask first, then call again with an approval.
///
/// By the connection's security level, for the statements it asks about (and SQL that cannot be read):
/// None runs; Low asks to confirm; Strict asks for the passphrase, or Touch ID when the connection allows
/// it, and the connection then stays unlocked for its own window. Other statements run.
pub async fn check(c: &Classified, conn: &Conn, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    check_kinds(c.names(), c.unreadable, None, conn, approval, guard).await
}

/// The kinds a run's ops (kind, what asks) write, each once, in `kinds`' order; a kind not in `kinds` goes last, in the
/// order it first appears. What check_kinds takes as `writes`.
pub fn writes_in(ops: &[(&'static str, String)], kinds: &[&str]) -> Vec<&'static str> {
    let mut out: Vec<&'static str> = vec![];
    for (k, _) in ops {
        if !out.contains(k) {
            out.push(k);
        }
    }
    // stable: kinds not in the list keep their order
    out.sort_by_key(|k| kinds.iter().position(|x| x == k).unwrap_or(kinds.len()));
    out
}

/// check() for any engine: `writes` are kinds (STATEMENTS, or MONGO_KINDS for MongoDB); `ops` the MongoDB
/// methods behind them, as (kind, method), shown in the ask for the kinds it asks about.
pub async fn check_kinds(writes: Vec<&'static str>, unreadable: bool, ops: Option<Vec<(&'static str, String)>>, conn: &Conn, approval: Option<Approval>, guard: &GuardState) -> Result<Option<Ask>, String> {
    if conn.level == SecurityLevel::None || (writes.is_empty() && !unreadable) {
        return Ok(None);
    }
    let list = conn.protect_list();
    let asked: Vec<&'static str> = writes.iter().copied().filter(|k| list.contains(k)).collect();
    if asked.is_empty() && !unreadable {
        return Ok(None);
    }
    let ops = ops.map(|o| o.into_iter().filter(|(k, _)| asked.contains(k)).map(|(_, m)| m).collect::<Vec<_>>());
    let final_ = is_final(conn.engine, &asked, ops.as_ref());
    let c = Classified { unreadable, ..Default::default() };
    // Strict without a passphrase (it was disabled meanwhile) asks as Low does
    let strict = conn.level == SecurityLevel::Strict && crate::keychain::has_passphrase().await?;
    if !strict {
        return Ok(match approval {
            Some(_) => None,
            None => Some(Ask { kinds: asked, ops, level: SecurityLevel::Low, touch_id: false, unreadable: c.unreadable, error: None, final_, warnings: vec![] }),
        });
    }
    let touch = conn.touch_id;
    let window = conn.unlock_window.unwrap_or(0);
    let ask = |error: Option<String>| Ask { kinds: asked.clone(), ops: ops.clone(), level: SecurityLevel::Strict, touch_id: touch, unreadable: c.unreadable, error, final_, warnings: vec![] };
    if guard.unlocked(&conn.id) {
        return Ok(None);
    }
    match crate::auth::verify(approval, touch.then_some("run a write")).await? {
        Verdict::Approved => {
            guard.note_unlock(&conn.id, window);
            Ok(None)
        }
        Verdict::Refused(why) => Ok(Some(ask(Some(why)))),
        Verdict::Missing => Ok(Some(ask(None))),
    }
}

#[cfg(test)]
mod tests;

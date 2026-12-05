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
use sqlparser::dialect::{Dialect, MsSqlDialect, MySqlDialect, PostgreSqlDialect, SQLiteDialect};
use sqlparser::keywords::Keyword;
use sqlparser::parser::{Parser, ParserOptions};
use sqlparser::tokenizer::{Token, Tokenizer};
use tauri::State;

use crate::conns::{Conn, Engine, SecurityLevel};

mod mssql;
pub use mssql::{go_batches, top_at, Batch};

/// Every statement kind that writes, in What to protect's order. Ask to confirm asks about all of them;
/// passphrase protection about the ones in a connection's What to protect. SELECT never asks.
/// EXEC is SQL Server's: a procedure runs whatever it holds, and ypacapy can't see inside it.
/// SET CLUSTER SETTING is CockroachDB's: it changes a setting for the whole cluster, every database and user.
pub const STATEMENTS: [&str; 12] = ["INSERT", "UPDATE", "DELETE", "REPLACE", "EXEC", "SET CLUSTER SETTING", "ALTER", "DROP", "TRUNCATE", "CREATE", "GRANT", "REVOKE"];
/// MongoDB has no statements: what it asks about are kinds of write method, in Writes to ask about's order.
/// mongo_shell::kinds maps each method (and each runCommand) to one of these; reads never ask.
pub const MONGO_KINDS: [&str; 10] = ["insert", "update", "delete", "findAndModify", "bulkWrite", "$out/$merge", "drop", "create", "rename", "users"];
const INSERT: usize = 0;
const UPDATE: usize = 1;
const DELETE: usize = 2;
const REPLACE: usize = 3;
pub const EXEC: usize = 4;
const CLUSTER_SETTING: usize = 5;
const ALTER: usize = 6;
const DROP: usize = 7;
const TRUNCATE: usize = 8;
const CREATE: usize = 9;
const GRANT: usize = 10;
const REVOKE: usize = 11;

#[derive(Debug, Default)]
pub struct Classified {
    /// Indexes into STATEMENTS, in that order.
    pub kinds: BTreeSet<usize>,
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
        self.kinds.iter().map(|&k| STATEMENTS[k]).collect()
    }
    /// CREATE, ALTER or DROP: the schema tree is stale afterwards.
    pub fn ddl(&self) -> bool {
        [CREATE, ALTER, DROP].iter().any(|k| self.kinds.contains(k))
    }
}

fn dialect(engine: Engine) -> Box<dyn Dialect> {
    match engine {
        // CockroachDB's SQL is PostgreSQL's with additions (UPSERT, SHOW …, table@index): what the dialect can't
        // parse goes to classify_tokens, which knows those
        Engine::Postgres | Engine::Cockroach => Box::new(PostgreSqlDialect {}),
        Engine::Mysql => Box::new(MySqlDialect {}),
        Engine::Sqlite => Box::new(SQLiteDialect {}),
        Engine::Mssql => Box::new(MsSqlDialect {}),
        // MongoDB text never reaches sqlparser (mongo_shell parses it); a dialect only to keep the match whole
        Engine::Mongo | Engine::Redis | Engine::Elasticsearch | Engine::Opensearch | Engine::Qdrant => Box::new(sqlparser::dialect::GenericDialect {}),
    }
}

pub fn classify(sql: &str, engine: Engine) -> Classified {
    if engine == Engine::Mssql {
        return mssql::classify(sql);
    }
    classify_one(sql, engine)
}

fn parse(sql: &str, engine: Engine, d: &dyn Dialect) -> Result<Vec<Statement>, sqlparser::parser::ParserError> {
    let mut p = Parser::new(d);
    // T-SQL rarely ends a statement with a semicolon
    if engine == Engine::Mssql {
        let mut o = ParserOptions::new();
        o.require_semicolon_stmt_delimiter = false;
        p = p.with_options(o);
    }
    p.try_with_sql(sql)?.parse_statements()
}

fn classify_one(sql: &str, engine: Engine) -> Classified {
    let d = dialect(engine);
    let mut c = Classified { end: statement_end(sql, &*d), ..Default::default() };
    match parse(sql, engine, &*d) {
        Ok(stmts) => {
            c.count = stmts.len();
            for s in &stmts {
                classify_stmt(s, engine, &mut c.kinds, &mut c.update_all);
                if let Statement::Query(q) = s {
                    match limit_of(q) {
                        Some(l) => c.limits.push(l),
                        None => c.unlimited += 1,
                    }
                }
            }
            if let Some(Statement::Query(q)) = stmts.last() {
                c.last_is_query = true;
                let plain_body = if engine == Engine::Mssql {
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
        }
        Err(_) => classify_tokens(sql, engine, &*d, &mut c),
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

fn classify_stmt(s: &Statement, engine: Engine, out: &mut BTreeSet<usize>, update_all: &mut bool) {
    // EXPLAIN without ANALYZE only plans: the statement under it does not run
    if matches!(s, Statement::Explain { analyze: false, .. } | Statement::ExplainTable { .. }) {
        return;
    }
    // defining a procedure, function or trigger runs none of its body (T-SQL's is parsed, not a string)
    if let Statement::CreateProcedure { .. } | Statement::CreateFunction(_) | Statement::CreateTrigger(_) | Statement::AlterTrigger(_) | Statement::AlterFunction(_) = s {
        kind_of(s, out);
        return;
    }
    struct V<'a>(&'a mut BTreeSet<usize>, &'a mut bool, Engine);
    impl Visitor for V<'_> {
        type Break = ();
        fn pre_visit_statement(&mut self, s: &Statement) -> ControlFlow<()> {
            if self.2 == Engine::Mssql && mssql::own_kind(s, self.0) {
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
                    self.0.insert(CREATE);
                }
            }
            ControlFlow::Continue(())
        }
    }
    let _ = s.visit(&mut V(out, update_all, engine));
}

fn kind_of(s: &Statement, out: &mut BTreeSet<usize>) {
    match s {
        Statement::Insert(i) => {
            out.insert(if i.replace_into { REPLACE } else { INSERT });
        }
        Statement::Update { .. } => {
            out.insert(UPDATE);
        }
        Statement::Delete { .. } => {
            out.insert(DELETE);
        }
        Statement::Merge { .. } => {
            out.extend([INSERT, UPDATE, DELETE]);
        }
        Statement::Truncate { .. } => {
            out.insert(TRUNCATE);
        }
        // SQL Server's DENY changes permissions as GRANT does
        Statement::Grant { .. } | Statement::GrantRole { .. } | Statement::Deny(_) => {
            out.insert(GRANT);
        }
        Statement::Revoke { .. } | Statement::RevokeRole { .. } => {
            out.insert(REVOKE);
        }
        Statement::Copy { to: false, .. } | Statement::LoadData { .. } => {
            out.insert(INSERT);
        }
        Statement::RenameTable { .. } => {
            out.insert(ALTER);
        }
        _ => {
            // the Create*, Alter* and Drop* families have dozens of AST variants: go by the variant's name
            let dbg = format!("{s:?}");
            let name: String = dbg.chars().take_while(|c| c.is_ascii_alphanumeric()).collect();
            if name.starts_with("Create") {
                out.insert(CREATE);
            } else if name.starts_with("Alter") {
                out.insert(ALTER);
            } else if name.starts_with("Drop") {
                out.insert(DROP);
            }
        }
    }
}

/// The dialect could not parse the text: split it with the tokenizer and read the leading keywords.
fn classify_tokens(sql: &str, engine: Engine, d: &dyn Dialect, c: &mut Classified) {
    let Ok(tokens) = Tokenizer::new(d, sql).tokenize() else {
        c.unreadable = true;
        c.count = 1;
        return;
    };
    let mut stmts: Vec<Vec<Token>> = vec![vec![]];
    let mut depth = 0i32;
    for t in tokens {
        match &t {
            Token::Whitespace(_) => continue,
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            Token::SemiColon if depth <= 0 => {
                stmts.push(vec![]);
                continue;
            }
            _ => {}
        }
        stmts.last_mut().unwrap().push(t);
    }
    stmts.retain(|s| !s.is_empty());
    c.count = stmts.len();
    if engine == Engine::Mssql {
        mssql::scan(&stmts, c);
        return;
    }
    for s in &stmts {
        let words: Vec<Keyword> = s.iter().map(|t| if let Token::Word(w) = t { w.keyword } else { Keyword::NoKeyword }).collect();
        let first = words.iter().find(|k| **k != Keyword::NoKeyword).copied().unwrap_or(Keyword::NoKeyword);
        if let Some(k) = (engine == Engine::Cockroach).then(|| crdb_kind(s)).flatten() {
            c.kinds.insert(k);
            c.last_is_query = false;
            continue;
        }
        match first {
            Keyword::INSERT | Keyword::COPY | Keyword::LOAD => {
                c.kinds.insert(INSERT);
            }
            Keyword::UPDATE => {
                c.kinds.insert(UPDATE);
                // unparsed: no WHERE anywhere in the statement counts as every row
                if !words.contains(&Keyword::WHERE) {
                    c.update_all = true;
                }
            }
            Keyword::DELETE => {
                c.kinds.insert(DELETE);
            }
            Keyword::REPLACE => {
                c.kinds.insert(REPLACE);
            }
            Keyword::MERGE => {
                c.kinds.extend([INSERT, UPDATE, DELETE]);
            }
            Keyword::ALTER | Keyword::RENAME => {
                c.kinds.insert(ALTER);
            }
            Keyword::DROP => {
                c.kinds.insert(DROP);
            }
            Keyword::TRUNCATE => {
                c.kinds.insert(TRUNCATE);
            }
            Keyword::CREATE => {
                c.kinds.insert(CREATE);
            }
            Keyword::GRANT => {
                c.kinds.insert(GRANT);
            }
            Keyword::REVOKE => {
                c.kinds.insert(REVOKE);
            }
            Keyword::WITH | Keyword::SELECT | Keyword::EXPLAIN | Keyword::VALUES | Keyword::TABLE => {
                // a data-modifying CTE or EXPLAIN ANALYZE of a write still writes
                let explain_only = first == Keyword::EXPLAIN && !words.contains(&Keyword::ANALYZE);
                if !explain_only {
                    for (i, k) in words.iter().enumerate() {
                        let prev = if i > 0 { words[i - 1] } else { Keyword::NoKeyword };
                        match k {
                            Keyword::INSERT => {
                                c.kinds.insert(INSERT);
                            }
                            Keyword::DELETE => {
                                c.kinds.insert(DELETE);
                            }
                            // FOR UPDATE / FOR NO KEY UPDATE lock rows, they do not change them
                            Keyword::UPDATE if !matches!(prev, Keyword::FOR | Keyword::KEY) => {
                                c.kinds.insert(UPDATE);
                                if !words[i..].contains(&Keyword::WHERE) {
                                    c.update_all = true;
                                }
                            }
                            _ => {}
                        }
                    }
                }
                c.last_is_query = first != Keyword::EXPLAIN;
                continue;
            }
            // SHOW … returns rows
            Keyword::SHOW => {
                c.last_is_query = true;
                continue;
            }
            _ => {}
        }
        c.last_is_query = false;
    }
}

/// CockroachDB's own writes, which PostgreSQL's dialect can't parse, by their first words: UPSERT and IMPORT INTO
/// write rows, SET and RESET CLUSTER SETTING change a setting for the whole cluster. None: read it as PostgreSQL.
fn crdb_kind(s: &[Token]) -> Option<usize> {
    let mut w = s.iter().filter_map(|t| if let Token::Word(w) = t { Some(w.value.as_str()) } else { None });
    let (a, b, c) = (w.next().unwrap_or(""), w.next().unwrap_or(""), w.next().unwrap_or(""));
    let is = |w: &str, k: &str| w.eq_ignore_ascii_case(k);
    if is(a, "UPSERT") || (is(a, "IMPORT") && is(b, "INTO")) {
        Some(INSERT)
    } else if (is(a, "SET") || is(a, "RESET")) && is(b, "CLUSTER") && is(c, "SETTING") {
        Some(CLUSTER_SETTING)
    } else {
        None
    }
}

/// Where the statement text ends: before a trailing semicolon and anything after it that is only
/// whitespace or comments. Used to add the row limit after the query, not after a comment.
fn statement_end(sql: &str, d: &dyn Dialect) -> usize {
    let Ok(tokens) = Tokenizer::new(d, sql).tokenize_with_location() else { return sql.trim_end().len() };
    let line_starts: Vec<usize> = std::iter::once(0).chain(sql.match_indices('\n').map(|(i, _)| i + 1)).collect();
    // locations are 1-based lines and 1-based character columns
    let offset = |line: u64, col: u64| -> usize {
        let Some(&start) = line_starts.get(line.saturating_sub(1) as usize) else { return sql.len() };
        sql[start..].char_indices().nth(col.saturating_sub(1) as usize).map(|(i, _)| start + i).unwrap_or(sql.len())
    };
    let significant = |t: &Token| !matches!(t, Token::Whitespace(_) | Token::SemiColon | Token::EOF);
    let Some(last) = tokens.iter().rposition(|t| significant(&t.token)) else { return 0 };
    // tokens are contiguous (whitespace and comments are tokens too): the last one ends where the next starts
    match tokens.get(last + 1) {
        Some(next) if next.token != Token::EOF => offset(next.span.start.line, next.span.start.column),
        _ => sql.len(),
    }
}

// ---------- console history ----------

/// The statements of a run as the person wrote them, cut at top-level semicolons (a semicolon in a string,
/// identifier or comment is inside its own token), trimmed, empty ones dropped. For the console history only:
/// the run itself still goes to the server as one text. Untokenizable text stays one piece.
pub fn split(sql: &str, engine: Engine) -> Vec<String> {
    let d = dialect(engine);
    let Ok(tokens) = Tokenizer::new(&*d, sql).tokenize_with_location() else { return vec![sql.trim().to_string()] };
    let line_starts: Vec<usize> = std::iter::once(0).chain(sql.match_indices('\n').map(|(i, _)| i + 1)).collect();
    let offset = |line: u64, col: u64| -> usize {
        let Some(&start) = line_starts.get(line.saturating_sub(1) as usize) else { return sql.len() };
        sql[start..].char_indices().nth(col.saturating_sub(1) as usize).map(|(i, _)| start + i).unwrap_or(sql.len())
    };
    let mut out = vec![];
    let (mut from, mut significant) = (0, false);
    for t in &tokens {
        match &t.token {
            Token::SemiColon => {
                let at = offset(t.span.start.line, t.span.start.column);
                if significant {
                    out.push(sql[from..at.max(from)].trim().to_string());
                }
                from = (at + 1).min(sql.len());
                significant = false;
            }
            Token::Whitespace(_) => {}
            _ => significant = true,
        }
    }
    // the last statement, when no semicolon ends it (the tokenizer gives no EOF token)
    if significant {
        out.push(sql[from..].trim().to_string());
    }
    if out.is_empty() {
        out.push(sql.trim().to_string());
    }
    out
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
    fn reset(&self) {
        if let Ok(mut g) = self.0.lock() {
            *g = Inner::default();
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

/// A run that may do more than was meant. SQL only (PostgreSQL, MySQL, SQLite).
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
        _ => asked.iter().any(|k| matches!(*k, "UPDATE" | "DELETE" | "REPLACE" | "ALTER" | "DROP" | "TRUNCATE")),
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
    let strict = conn.level == SecurityLevel::Strict && tokio::task::spawn_blocking(crate::keychain::has_passphrase).await.map_err(|e| e.to_string())??;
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
    match approval {
        Some(Approval::Passphrase { passphrase }) => {
            if tokio::task::spawn_blocking(move || crate::keychain::check_passphrase(&passphrase)).await.map_err(|e| e.to_string())?? {
                guard.note_unlock(&conn.id, window);
                Ok(None)
            } else {
                Ok(Some(ask(Some("That passphrase is not right.".into()))))
            }
        }
        Some(Approval::TouchId) if touch => match touchid::authenticate("run a write".into()).await {
            Ok(()) => {
                guard.note_unlock(&conn.id, window);
                Ok(None)
            }
            Err(e) => Ok(Some(ask(Some(e)))),
        },
        _ => Ok(Some(ask(None))),
    }
}

/// Lowering a connection from Strict: the passphrase, or Touch ID when that connection allows it.
pub async fn approve_lowering(conn: &Conn, approval: Option<Approval>) -> Result<(), String> {
    match approval {
        Some(Approval::TouchId) if conn.touch_id => touchid::authenticate("lower the security level".into()).await,
        Some(Approval::Passphrase { passphrase }) => verify(passphrase).await,
        _ => Err("Enter the passphrase to lower the security level.".into()),
    }
}

/// Lowering the default level for new connections from Strict: the passphrase.
pub async fn approve_default_lowering(approval: Option<Approval>) -> Result<(), String> {
    match approval {
        Some(Approval::Passphrase { passphrase }) => verify(passphrase).await,
        _ => Err("Enter the passphrase to lower the default security level.".into()),
    }
}

// ---------- commands ----------

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PassStatus {
    set: bool,
    touch_id_available: bool,
}

#[tauri::command]
pub async fn passphrase_status() -> Result<PassStatus, String> {
    let set = tokio::task::spawn_blocking(crate::keychain::has_passphrase).await.map_err(|e| e.to_string())??;
    Ok(PassStatus { set, touch_id_available: touchid::available() })
}

async fn verify(passphrase: String) -> Result<(), String> {
    let ok = tokio::task::spawn_blocking(move || crate::keychain::check_passphrase(&passphrase)).await.map_err(|e| e.to_string())??;
    if ok {
        Ok(())
    } else {
        Err("That passphrase is not right.".into())
    }
}

/// Set a passphrase, or change it (then `current` must match).
#[tauri::command]
pub async fn set_passphrase(new: String, current: Option<String>) -> Result<(), String> {
    if new.is_empty() {
        return Err("The passphrase cannot be empty.".into());
    }
    if tokio::task::spawn_blocking(crate::keychain::has_passphrase).await.map_err(|e| e.to_string())?? {
        verify(current.ok_or("Enter the current passphrase.")?).await?;
    }
    tokio::task::spawn_blocking(move || crate::keychain::set_passphrase(&new)).await.map_err(|e| e.to_string())?
}

/// Disable the passphrase: Strict connections become Low.
#[tauri::command]
pub async fn disable_passphrase(current: String, guard: State<'_, GuardState>) -> Result<(), String> {
    verify(current).await?;
    tokio::task::spawn_blocking(crate::keychain::clear_passphrase).await.map_err(|e| e.to_string())??;
    guard.reset();
    crate::conns::strict_to_low()
}

/// Forgot the passphrase: the Mac's owner (Touch ID or the login password) sets a new one. The old one
/// cannot be shown: the keychain holds only its hash. Connections keep their protection; any unlock and
/// open What to protect end, so the new passphrase is asked for from the next protected run.
#[tauri::command]
pub async fn reset_passphrase(new: String, guard: State<'_, GuardState>) -> Result<(), String> {
    if new.is_empty() {
        return Err("The passphrase cannot be empty.".into());
    }
    if !tokio::task::spawn_blocking(crate::keychain::has_passphrase).await.map_err(|e| e.to_string())?? {
        return Err("No passphrase is set. Use Set passphrase.".into());
    }
    touchid::authenticate_owner("reset the passphrase".into()).await?;
    tokio::task::spawn_blocking(move || crate::keychain::set_passphrase(&new)).await.map_err(|e| e.to_string())??;
    guard.reset();
    Ok(())
}

/// Opens a Strict connection for lowering changes until lock_protect (the connection dialog closes).
/// Touch ID only when that connection, as saved, allows it.
#[tauri::command]
pub async fn unlock_protect(conn_id: String, passphrase: Option<String>, touch_id: bool, guard: State<'_, GuardState>) -> Result<(), String> {
    let allows_touch = crate::conns::find(&conn_id).map(|c| c.touch_id).unwrap_or(false);
    if touch_id && allows_touch {
        touchid::authenticate("change a Strict connection's settings".into()).await?;
    } else {
        verify(passphrase.unwrap_or_default()).await?;
    }
    if let Ok(mut g) = guard.0.lock() {
        g.protect_unlocked = true;
    }
    Ok(())
}

#[tauri::command]
pub fn lock_protect(guard: State<'_, GuardState>) {
    if let Ok(mut g) = guard.0.lock() {
        g.protect_unlocked = false;
    }
}

/// Touch ID through LocalAuthentication's LAContext (biometrics only; the passphrase is the fallback).
mod touchid {
    #[cfg(target_os = "macos")]
    pub fn available() -> bool {
        use objc2_local_authentication::{LAContext, LAPolicy};
        let ctx = unsafe { LAContext::new() };
        unsafe { ctx.canEvaluatePolicy_error(LAPolicy::DeviceOwnerAuthenticationWithBiometrics) }.is_ok()
    }

    /// Touch ID only: approving a protected run, opening What to protect.
    #[cfg(target_os = "macos")]
    pub async fn authenticate(reason: String) -> Result<(), String> {
        evaluate(reason, false).await
    }

    /// The Mac's owner: Touch ID, or the login password when Touch ID is missing, off or locked out.
    /// Resetting a forgotten passphrase. No weaker than the passphrase's own keychain item, which the
    /// login password already controls.
    #[cfg(target_os = "macos")]
    pub async fn authenticate_owner(reason: String) -> Result<(), String> {
        evaluate(reason, true).await
    }

    #[cfg(target_os = "macos")]
    async fn evaluate(reason: String, owner: bool) -> Result<(), String> {
        tokio::task::spawn_blocking(move || {
            use block2::RcBlock;
            use objc2::runtime::Bool;
            use objc2_foundation::{NSError, NSString};
            use objc2_local_authentication::{LAContext, LAPolicy};

            let policy = if owner { LAPolicy::DeviceOwnerAuthentication } else { LAPolicy::DeviceOwnerAuthenticationWithBiometrics };
            let what = if owner { "macOS authentication" } else { "Touch ID" };
            let ctx = unsafe { LAContext::new() };
            if let Err(e) = unsafe { ctx.canEvaluatePolicy_error(policy) } {
                return Err(format!("{what} is not available: {}", e.localizedDescription()));
            }
            let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
            let reply = RcBlock::new(move |ok: Bool, err: *mut NSError| {
                let res = if ok.as_bool() {
                    Ok(())
                } else {
                    // SAFETY: LocalAuthentication passes a valid NSError or nil
                    Err(unsafe { err.as_ref() }.map(|e| e.localizedDescription().to_string()).unwrap_or_else(|| format!("{what} did not succeed")))
                };
                let _ = tx.send(res);
            });
            unsafe { ctx.evaluatePolicy_localizedReason_reply(policy, &NSString::from_str(&reason), &reply) };
            // the context must live until the reply arrives
            let res = rx.recv().map_err(|_| format!("{what} was interrupted"))?;
            drop(ctx);
            res
        })
        .await
        .map_err(|e| e.to_string())?
    }

    #[cfg(not(target_os = "macos"))]
    pub fn available() -> bool {
        false
    }

    #[cfg(not(target_os = "macos"))]
    pub async fn authenticate(_: String) -> Result<(), String> {
        Err("Touch ID is only available on macOS".into())
    }

    #[cfg(not(target_os = "macos"))]
    pub async fn authenticate_owner(_: String) -> Result<(), String> {
        Err("macOS authentication is only available on macOS".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn kinds(sql: &str, e: Engine) -> Vec<&'static str> {
        classify(sql, e).names()
    }

    #[test]
    fn cockroach_statements() {
        let cr = Engine::Cockroach;
        assert_eq!(kinds("upsert into customers (id, email) values (1, 'a@b.c')", cr), vec!["INSERT"]);
        assert_eq!(kinds("set cluster setting sql.defaults.statement_timeout = '30s'", cr), vec!["SET CLUSTER SETTING"]);
        assert_eq!(kinds("RESET CLUSTER SETTING sql.defaults.statement_timeout", cr), vec!["SET CLUSTER SETTING"]);
        assert_eq!(kinds("import into t (a) csv data ('nodelocal://1/t.csv')", cr), vec!["INSERT"]);
        // what PostgreSQL's dialect reads is read the same way
        assert_eq!(kinds("update orders set paid = true", cr), vec!["UPDATE"]);
        assert!(kinds("select * from orders", cr).is_empty());
        // SHOW, an index hint, and SHOW as a table: reads
        assert!(kinds("show ranges from table orders", cr).is_empty());
        assert!(classify("show ranges from table orders", cr).last_is_query);
        assert!(kinds("select * from orders@orders_by_customer where customer_id = 1", cr).is_empty());
        assert!(kinds("select job_id from [show jobs] where status = 'running'", cr).is_empty());
        // a session setting is no cluster setting
        assert!(kinds("set statement_timeout = '5s'", cr).is_empty());
        // the row limit goes on a plain select, as in PostgreSQL
        assert!(classify("select * from orders", cr).limitable);
        assert!(!classify("show tables", cr).limitable);
        // SHOW returns rows on every engine, parsed or not
        assert!(classify("show search_path", Engine::Postgres).last_is_query);
        assert!(classify("show tables", Engine::Mysql).last_is_query);
        assert!(classify("show jobs", cr).last_is_query);
    }

    #[test]
    fn console_history_splits_statements() {
        let pg = Engine::Postgres;
        assert_eq!(split("select 1", pg), vec!["select 1"]);
        assert_eq!(split("select 'a;b';\n-- note\nupdate t set x = 1 where id = 2;\n", pg), vec!["select 'a;b'", "-- note\nupdate t set x = 1 where id = 2"]);
        assert_eq!(split("select 1;; -- only a comment", pg), vec!["select 1"]);
        assert_eq!(split("select 1; select 2", pg), vec!["select 1", "select 2"]);
        assert!(writes("update t set x = 1 where id = 2", pg));
        assert!(!writes("select 1", pg));
        assert!(is_query("select * from t", pg));
    }

    fn warned(sql: &str, e: Engine, skip_limit: bool, skip_update: bool) -> Vec<Warning> {
        let mut conn: Conn = toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n").unwrap();
        conn.warn_big_limit = skip_limit.then_some(false);
        conn.warn_update_all = skip_update.then_some(false);
        let c = classify(sql, e);
        // as run_query: the row limit (100) is added to one query without a limit of its own
        warnings(&c, &conn, &crate::settings::SettingsState::default(), true, c.limitable.then_some(100))
    }

    #[test]
    fn big_limits_warn_above_100() {
        let big = |l: Option<u64>| vec![Warning::BigLimit { limit: l, added: false }];
        assert!(warned("select * from orders", Engine::Postgres, false, false).is_empty());
        assert!(warned("select * from orders limit 100", Engine::Postgres, false, false).is_empty());
        assert_eq!(warned("select * from orders limit 5000", Engine::Postgres, false, false), big(Some(5000)));
        assert_eq!(warned("select * from orders limit 10, 500", Engine::Mysql, false, false), big(Some(500)));
        assert_eq!(warned("select * from orders fetch first 1000 rows only", Engine::Postgres, false, false), big(Some(1000)));
        assert_eq!(warned("select * from orders offset 10", Engine::Postgres, false, false), big(None));
        assert_eq!(warned("select 1 limit 5; select * from orders limit 300", Engine::Postgres, false, false), big(Some(300)));
        // a subquery's LIMIT does not bound what comes back
        assert!(warned("select * from (select * from orders limit 5000) o limit 10", Engine::Postgres, false, false).is_empty());
        assert!(warned("select * from orders limit 5000", Engine::Postgres, true, false).is_empty());
        // a raised row limit still warns: 500 added is more than 100
        let conn: Conn = toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n").unwrap();
        let c = classify("select * from orders", Engine::Postgres);
        let app = crate::settings::SettingsState::default();
        assert_eq!(warnings(&c, &conn, &app, true, Some(500)), vec![Warning::BigLimit { limit: Some(500), added: true }]);
        // nothing added (two statements): nothing bounds the second
        assert_eq!(warned("select 1 limit 1; select * from orders", Engine::Postgres, false, false), big(None));
        // table tabs never warn about size
        assert!(warnings(&classify("select * from orders limit 500", Engine::Postgres), &conn, &app, false, None).is_empty());
        // Settings off: a connection that follows it does not warn, one set to On still does
        let off = crate::settings::SettingsState(std::sync::RwLock::new(serde_json::json!({ "warnBigLimit": false, "warnUpdateAll": false })));
        assert!(warnings(&c, &conn, &off, true, Some(500)).is_empty());
        let on = Conn { warn_big_limit: Some(true), ..toml::from_str("id = \"x\"\nname = \"x\"\nengine = \"sqlite\"\n").unwrap() };
        assert_eq!(warnings(&c, &on, &off, true, Some(500)).len(), 1);
    }

    #[test]
    fn update_without_where_warns() {
        let all = vec![Warning::UpdateAll];
        assert_eq!(warned("update orders set paid = true", Engine::Postgres, false, false), all);
        assert!(warned("update orders set paid = true where id = 1", Engine::Postgres, false, false).is_empty());
        assert_eq!(warned("with x as (update orders set paid = true returning id) select * from x", Engine::Postgres, false, false), all);
        // unparsed text: no WHERE token anywhere
        assert_eq!(warned("update orders set paid = true some nonsense ((", Engine::Postgres, false, false), all);
        assert!(warned("update orders set paid = true where id = 1 some nonsense ((", Engine::Postgres, false, false).is_empty());
        assert!(warned("update orders set paid = true", Engine::Postgres, false, true).is_empty());
        assert!(warned("delete from orders", Engine::Postgres, false, false).is_empty());
    }

    #[test]
    fn reads_never_ask() {
        assert!(kinds("select * from orders", Engine::Postgres).is_empty());
        assert!(kinds("select * from orders for update", Engine::Postgres).is_empty());
        assert!(kinds("explain update orders set x = 1", Engine::Postgres).is_empty());
        assert!(kinds("show tables", Engine::Mysql).is_empty());
    }

    #[test]
    fn writes_and_ddl() {
        assert_eq!(kinds("update orders set x = 1; delete from t", Engine::Postgres), vec!["UPDATE", "DELETE"]);
        assert_eq!(kinds("replace into t values (1)", Engine::Mysql), vec!["REPLACE"]);
        assert_eq!(kinds("create index i on t (a); drop table x", Engine::Sqlite), vec!["DROP", "CREATE"]);
        assert_eq!(kinds("truncate orders", Engine::Postgres), vec!["TRUNCATE"]);
        assert_eq!(kinds("grant select on t to bob", Engine::Postgres), vec!["GRANT"]);
        assert_eq!(kinds("alter table t add column c int", Engine::Mysql), vec!["ALTER"]);
        assert_eq!(kinds("explain analyze delete from t", Engine::Postgres), vec!["DELETE"]);
        assert_eq!(kinds("with d as (delete from t returning *) select * from d", Engine::Postgres), vec!["DELETE"]);
        assert_eq!(kinds("select * into t2 from t", Engine::Postgres), vec!["CREATE"]);
    }

    #[test]
    fn strings_and_comments_do_not_count() {
        assert!(kinds("select 'drop table x' -- delete from y", Engine::Postgres).is_empty());
    }

    #[test]
    fn fallback_tokenizer() {
        // not parseable by the dialect, still split and read by the tokenizer
        let c = classify("vacuum full; delete from t where frobnicate @@@ 1", Engine::Postgres);
        assert!(c.names().contains(&"DELETE"));
    }

    #[test]
    fn row_limit_target() {
        let c = classify("select 1 -- note\n; -- trailing", Engine::Postgres);
        assert!(c.limitable);
        assert_eq!(&"select 1 -- note\n; -- trailing"[..c.end], "select 1");
        let c = classify("select * from t limit 5", Engine::Postgres);
        assert!(!c.limitable);
        let c = classify("select 1; select 2", Engine::Postgres);
        assert!(!c.limitable);
        let c = classify("select 'a;b' from t", Engine::Postgres);
        assert_eq!(&"select 'a;b' from t"[..c.end], "select 'a;b' from t");
    }
}

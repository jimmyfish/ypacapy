//! SQL Server's part of the write guard: GO batches (the client's separator, not T-SQL), the keyword scan for
//! T-SQL sqlparser can't read (statements seldom end in a semicolon), EXEC, the session's own #temp tables and
//! @table variables, and where the row limit's `top (n)` goes.

use std::collections::BTreeSet;

use sqlparser::ast::{FromTable, OutputClause, Statement};
use sqlparser::dialect::MsSqlDialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Token, Tokenizer, Whitespace};

use super::split::split_plain;
use super::tokens::{alone_on_line, line_starts, pieces, starts};
use super::{classify_one, fold, keywords, scan_every_keyword, Classified, Cut, EngineGuard, Kind};
use crate::conns::Engine;

/// SQL Server: each GO batch on its own (GO is the client's separator, not T-SQL), then the run as a whole.
/// The row limit can go only into a run of one batch.
pub(super) fn classify(sql: &str, g: &EngineGuard) -> Classified {
    let batches = go_batches(sql);
    let read: Vec<Classified> = batches.iter().map(|b| one_batch(b, g)).collect();
    let parts: Vec<(usize, &Classified)> = batches.iter().map(|b| b.start).zip(&read).collect();
    let end = match parts.as_slice() {
        [(start, c)] => start + c.end,
        _ => sql.trim_end().len(),
    };
    fold(&parts, end, |p| (p.len() == 1).then_some(0)).0
}

/// Where each statement of the script sits (`guard::split`, and the piece ⌘↵ runs): each GO batch cut at its
/// top-level semicolons, except a batch that defines a procedure, function, trigger or view (`module`): that's the
/// batch's one statement, semicolons and all. A GO line is always a cut, so no statement ever spans one; T-SQL seldom
/// ends a statement with a semicolon, so a batch is often one piece. A batch that doesn't tokenize is one statement.
pub(super) fn split(sql: &str) -> Vec<Cut> {
    go_batches(sql)
        .iter()
        .flat_map(|b| {
            let shift = |c: Cut| Cut { text: b.start + c.text.start..b.start + c.text.end, first: b.start + c.first };
            let cuts = match pieces(&b.text, Engine::Mssql) {
                Some(p) if p.first().is_some_and(|p| module(&p.tokens).is_some()) => {
                    vec![Cut { text: p[0].text.start..p[p.len() - 1].text.end, ..Cut::of(&p[0]) }]
                }
                _ => split_plain(&b.text, Engine::Mssql),
            };
            cuts.into_iter().map(shift).collect::<Vec<_>>()
        })
        .collect()
}

/// CREATE [OR ALTER] or ALTER of a procedure, function, trigger or view, by the batch's first words: it has its batch
/// to itself (T-SQL's rule), and none of its body runs now. The kinds it asks about.
fn module(tokens: &[Token]) -> Option<&'static [Kind]> {
    let lead: Vec<Keyword> = tokens.iter().filter_map(|t| if let Token::Word(w) = t { Some(w.keyword) } else { None }).take(4).collect();
    let module = |k: &Keyword| matches!(k, Keyword::PROCEDURE | Keyword::PROC | Keyword::FUNCTION | Keyword::TRIGGER | Keyword::VIEW);
    match lead.as_slice() {
        [Keyword::CREATE, Keyword::OR, Keyword::ALTER, k, ..] if module(k) => Some(&[Kind::Create, Kind::Alter]),
        [Keyword::CREATE, k, ..] if module(k) => Some(&[Kind::Create]),
        [Keyword::ALTER, k, ..] if module(k) => Some(&[Kind::Alter]),
        _ => None,
    }
}

/// One GO batch, and the procedure it calls when it opens with a bare name
fn one_batch(b: &Batch, g: &EngineGuard) -> Classified {
    let mut c = classify_one(&b.text, g);
    if b.calls_procedure {
        c.kinds.insert(Kind::Exec);
    }
    c
}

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
fn calls_procedure(tokens: &[Token]) -> bool {
    match tokens.iter().find(|t| !matches!(t, Token::Whitespace(_))) {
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

/// SQL Server text sqlparser could not read: T-SQL seldom ends statements with a semicolon, so one piece can hold
/// many statements, and a write can sit anywhere in it (inside IF, after DECLARE): every keyword counts
/// (`scan_every_keyword`), EXEC and DENY with them. A batch defining a procedure, function, trigger or view (`module`)
/// runs none of its body now.
pub(super) fn scan(stmts: &[Vec<Token>], c: &mut Classified) {
    if let Some(kinds) = stmts.first().and_then(|s| module(s)) {
        c.kinds.extend(kinds);
        return;
    }
    for s in stmts {
        scan_every_keyword(s, own_word, c);
        c.last_is_query = matches!(keywords(s).1, Keyword::SELECT | Keyword::WITH);
    }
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

impl Batch {
    fn new(text: String, start: usize, line: usize, repeat: u32) -> Batch {
        let (calls_procedure, uses_database) = match Tokenizer::new(&MsSqlDialect {}, &text).tokenize() {
            Ok(t) => (calls_procedure(&t), t.iter().any(|t| matches!(t, Token::Word(w) if w.keyword == Keyword::USE))),
            Err(_) => (false, true),
        };
        Batch { text, start, line, repeat, calls_procedure, uses_database }
    }
}

/// SQL Server's batch separator: a line of its own holding GO, maybe a count and a -- comment. sqlcmd and SSMS
/// split there before anything reaches the server; ypacapy does the same. A GO inside a string or a comment,
/// or with anything else on its line, is not one. Batches with nothing but whitespace are dropped.
pub fn go_batches(sql: &str) -> Vec<Batch> {
    let mut cuts: Vec<(usize, usize, u32)> = vec![]; // (line start, next line start, count)
    let line_starts = line_starts(sql);
    let line_of = |at: usize| line_starts.partition_point(|&s| s <= at);
    let line_span = |line: usize| -> (usize, usize) {
        let start = line_starts.get(line - 1).copied().unwrap_or(sql.len());
        let next = line_starts.get(line).copied().unwrap_or(sql.len());
        (start, next)
    };
    match Tokenizer::new(&MsSqlDialect {}, sql).tokenize_with_location() {
        Ok(tokens) => {
            for (i, t) in tokens.iter().enumerate() {
                let Token::Word(w) = &t.token else { continue };
                if w.quote_style.is_some() || !w.value.eq_ignore_ascii_case("go") {
                    continue;
                }
                // nothing but spaces before it on its line; after it maybe a count, then the line's end or a -- comment
                let Some(rest) = alone_on_line(&tokens, i) else { continue };
                let (count, rest) = match rest.split_first() {
                    Some((Token::Number(n, _), rest)) => match n.parse::<u32>() {
                        Ok(v) if v > 0 => (v, rest),
                        _ => continue,
                    },
                    _ => (1, &rest[..]),
                };
                if matches!(rest, [] | [Token::Whitespace(Whitespace::SingleLineComment { .. })]) {
                    let (start, next) = line_span(t.span.start.line as usize);
                    cuts.push((start, next, count));
                }
            }
        }
        // untokenizable (an open string): GO alone on a line still splits, as sqlcmd would
        Err(_) => {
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
    let mut push = |from: usize, to: usize, repeat: u32| {
        let text = &sql[from..to];
        if !text.trim().is_empty() {
            // the batch starts at its first non-blank line, for Line numbers that match the script's
            let lead = text.len() - text.trim_start_matches(['\n', '\r', ' ', '\t']).len();
            let lead = text[..lead].rfind('\n').map_or(0, |i| i + 1);
            out.push(Batch::new(text[lead..].trim_end().to_string(), from + lead, line_of(from + lead), repeat));
        }
    };
    for (start, next, count) in cuts {
        push(from, start, count);
        from = next;
    }
    push(from, sql.len(), 1);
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

#[cfg(test)]
mod tests {
    use super::super::classify;
    use super::*;
    use crate::conns::Engine;

    fn kinds(sql: &str, e: Engine) -> Vec<&'static str> {
        classify(sql, e).names()
    }

    #[test]
    fn sql_server_splits_at_go() {
        let b = go_batches("select 1\nGO\n\nprint 'go'\n  go 3  -- three times\nselect 'x\ngo\ny'\n/* go */ select 2\ngo");
        let texts: Vec<_> = b.iter().map(|b| (b.text.as_str(), b.line, b.repeat)).collect();
        assert_eq!(texts, [("select 1", 1, 1), ("print 'go'", 4, 3), ("select 'x\ngo\ny'\n/* go */ select 2", 6, 1)]);
        assert_eq!(go_batches("select 1 as go").len(), 1);
        assert_eq!(go_batches("go\ngo").len(), 0);
        // an open string can't be tokenized: GO alone on a line still splits
        assert_eq!(go_batches("select 'oops\ngo\nselect 2").len(), 2);
    }

    #[test]
    fn sql_server_top_goes_after_select() {
        let at = |s: &str| top_at(s).map(|i| format!("{} top (20){}", &s[..i], &s[i..]));
        assert_eq!(at("select * from t").as_deref(), Some("select top (20) * from t"));
        assert_eq!(at("SELECT DISTINCT a from t").as_deref(), Some("SELECT DISTINCT top (20) a from t"));
        assert_eq!(at("with x as (select a from t) select * from x").as_deref(), Some("with x as (select a from t) select top (20) * from x"));
        assert_eq!(at("-- note\nselect a from t").as_deref(), Some("-- note\nselect top (20) a from t"));
    }

    #[test]
    fn sql_server_kinds() {
        let ms = Engine::Mssql;
        assert_eq!(kinds("exec dbo.close_month @month = '2026-11'", ms), ["EXEC"]);
        assert_eq!(kinds("EXECUTE sp_who2", ms), ["EXEC"]);
        // T-SQL without semicolons: every statement counts
        assert_eq!(kinds("declare @n int = 1\nselect @n\ndelete from dbo.t where id = @n", ms), ["DELETE"]);
        assert_eq!(kinds("select 1\ngo\ntruncate table dbo.t", ms), ["TRUNCATE"]);
        // #temp tables and @table variables are the session's own
        assert!(kinds("create table #t (id int)\ninsert into #t values (1)\nupdate #t set id = 2\ndelete from #t", ms) == ["CREATE"]);
        assert!(kinds("declare @t table (id int)\ninsert into @t values (1)", ms).is_empty());
        // a procedure's body doesn't run when it is created
        assert_eq!(kinds("create procedure dbo.p as begin delete from dbo.t end", ms), ["CREATE"]);
        // unparsed text is scanned keyword by keyword
        assert_eq!(kinds("select 1 frm t\nupdate dbo.t set a = 1\nexec dbo.p", ms), ["UPDATE", "EXEC"]);
        assert!(classify("select 1 frm t\nupdate dbo.t set a = 1", ms).update_all);
        // EXEC is SQL Server's alone
        assert!(kinds("execute p(1)", Engine::Postgres).is_empty());
    }

    /// Writes the guard once missed: each ran on a live server with no ask
    #[test]
    fn sql_server_hidden_writes_ask() {
        let ms = Engine::Mssql;
        // a procedure needs no EXEC when it opens a batch
        assert_eq!(kinds("dbo.purge_all", ms), ["EXEC"]);
        assert_eq!(kinds("sp_rename 'dbo.t', 'u'", ms), ["EXEC"]);
        assert_eq!(kinds("[dbo].[purge_all] 1", ms), ["EXEC"]);
        assert_eq!(kinds("/* note */ purge_all", ms), ["EXEC"]);
        assert_eq!(kinds("select 1\ngo\ndbo.purge_all", ms), ["EXEC"]);
        assert_eq!(kinds("create procedure p as select 1\ngo\ndbo.purge_all", ms), ["EXEC", "CREATE"]);
        // OUTPUT … INTO a real table writes to it, whatever the statement's own target
        assert_eq!(kinds("update #t set a = 1 output inserted.a into dbo.real", ms), ["INSERT"]);
        assert_eq!(kinds("delete from #t output deleted.a into dbo.real", ms), ["INSERT"]);
        assert_eq!(kinds("update dbo.a set x = 1 output inserted.x into dbo.b", ms), ["INSERT", "UPDATE"]);
        // DENY changes permissions as GRANT does
        assert_eq!(kinds("deny select on dbo.t to public", ms), ["GRANT"]);
    }

    /// Statements that open a batch and run no procedure stay quiet
    #[test]
    fn sql_server_statements_are_not_calls() {
        let ms = Engine::Mssql;
        for s in [
            "select 1",
            "print 'hi'",
            "waitfor delay '00:00:01'",
            "raiserror('x', 10, 1)",
            "throw 50000, 'x', 1",
            "declare @n int = 1",
            "set nocount on",
            "if 1 = 1 select 1",
            "begin tran\nrollback",
            "use capy",
            "with x as (select 1 a) select a from x",
            ";with x as (select 1 a) select a from x",
            "(select 1)",
            "update #t set a = 1 output inserted.a into #log",
            "delete from @t output deleted.a into @log",
            "update #t set a = 1 output inserted.a",
        ] {
            assert!(kinds(s, ms).is_empty(), "{s} asked: {:?}", kinds(s, ms));
        }
    }

    #[test]
    fn sql_server_row_limit() {
        let ms = Engine::Mssql;
        let c = classify("select * from dbo.invoices where paid = 0 order by due_at;", ms);
        assert!(c.limitable && c.ordered && c.last_is_query);
        assert_eq!(&"select * from dbo.invoices where paid = 0 order by due_at;"[..c.end], "select * from dbo.invoices where paid = 0 order by due_at");
        let c = classify("select * from t", ms);
        assert!(c.limitable && !c.ordered);
        // a top of its own: its count is the limit, the big-limit warning reads it
        let c = classify("select top (500) * from t", ms);
        assert!(!c.limitable);
        assert_eq!(c.limits, [Some(500)]);
        assert_eq!(classify("select top 10 percent * from t", ms).limits, [None]);
        assert!(!classify("select a from t union select a from u", ms).limitable);
        assert!(!classify("select 1\ngo\nselect 2", ms).limitable);
        // the batch's offset is kept, so end points into the whole text
        let text = "\n\nselect a from t order by a\ngo";
        let c = classify(text, ms);
        assert_eq!(&text[..c.end], "\n\nselect a from t order by a");
    }
}

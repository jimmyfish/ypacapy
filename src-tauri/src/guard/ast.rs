//! The guard's reading of sqlparser's AST: each parsed statement's kinds (nested ones too: CTEs, EXPLAIN ANALYZE, a
//! procedure's OUTPUT … INTO), whether it answers with rows, and a query's own limit and shape for the row limit.
//! guard/read.rs reads what the dialect can't parse by its words.

use std::collections::BTreeSet;
use std::ops::ControlFlow;

use sqlparser::ast::{Expr, LimitClause, MergeAction, Query, SetExpr, Spanned, Statement, TopQuantity, UtilityOption, Value, Visit, Visitor};
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::Token;

use super::read::{stmt_of, MERGE_DOES};
use super::tokens::{offset_of, Piece};
use super::{lead_of, Bound, EngineGuard, Kind, QueryLimit, Read, Rows, SqlGuard, Stmt};

/// The group's statements as the dialect parsed them (`parsed`, from `text`, which starts at byte `start` of the run),
/// one Stmt each, in the cut each sits in (`pieces`, the first being cut `first`). The engine's own statements by
/// their leading words (`g.lead`) add their kinds to the AST's, and say whether theirs answers with rows. A parsed
/// statement of the engine's own that asks nothing says so in `own_kind`.
pub(super) fn read(parsed: &[Statement], text: &str, start: usize, pieces: &[Piece<Read>], first: usize, g: &EngineGuard, out: &mut Vec<Stmt>) {
    if pieces.is_empty() {
        return;
    }
    let from = out.len();
    let mut j = 0;
    for (i, s) in parsed.iter().enumerate() {
        // one statement a cut, as the dialect and the cut mostly agree; else where the statement starts (T-SQL holds
        // several in one cut)
        j = if parsed.len() == pieces.len() { i } else { piece_of(s, text, start, pieces).unwrap_or(j).max(j) };
        let p = &pieces[j];
        let mut st = Stmt { cut: first + j, end: p.end, ..Default::default() };
        classify_stmt(s, &g.sql, &mut st.kinds, &mut st.update_all);
        // SHOW returns rows (MySQL's SHOW TABLES, PostgreSQL's SHOW search_path, CockroachDB's SHOW RANGES …), and so
        // do an engine's own statements it says return rows
        st.rows = matches!(s, Statement::Query(_)) || is_show(s) || g.sql.returns_rows.is_some_and(|rows| rows(s));
        if let Statement::Query(q) = s {
            st.query = Some(query_limit(q, &p.tokens, g));
        }
        out.push(st);
    }
    // the engine's own statements by their words, over what the AST says
    for (j, p) in pieces.iter().enumerate() {
        if let Some(r) = lead_of(g.lead, &p.tokens) {
            let st = stmt_of(out, from, first + j, p.end);
            st.kinds.extend(r.kinds);
            if let Some(then) = r.then {
                then(&p.tokens, st);
            }
            st.rows = r.rows != Rows::No;
        }
    }
}

/// The piece a parsed statement starts in, by its span; None when the AST doesn't say where it starts
fn piece_of(s: &Statement, text: &str, start: usize, pieces: &[Piece<Read>]) -> Option<usize> {
    let at = s.span().start;
    if at.line == 0 {
        return None;
    }
    let at = start + offset_of(text, at.line, at.column);
    pieces.iter().rposition(|p| p.first() <= at)
}

/// A parsed query's rows as the row limit sees them. Its own limit: the engine's words where they decide
/// (SqlGuard::own_limit), else its TOP, FETCH, LIMIT or OFFSET (`limit_of`). It fits when it's a plain body (a select
/// with no INTO; a union too, unless the limit goes into the select itself), no locking clause and no FOR XML/JSON, and
/// the engine doesn't veto it.
fn query_limit(q: &Query, tokens: &[Token], g: &EngineGuard) -> QueryLimit {
    let body = if g.sql.top_into_select {
        // top goes into the select itself: a union's first part only would be wrong
        matches!(q.body.as_ref(), SetExpr::Select(s) if s.into.is_none() && s.top.is_none())
    } else {
        matches!(q.body.as_ref(), SetExpr::Select(s) if s.into.is_none()) || matches!(q.body.as_ref(), SetExpr::SetOperation { .. } | SetExpr::Query(_))
    };
    QueryLimit {
        own: match g.sql.own_limit {
            Some(words) => words(tokens),
            None => limit_of(q),
        },
        fits: body && q.locks.is_empty() && q.for_clause.is_none() && !g.sql.veto.is_some_and(|v| v(tokens)),
        ordered: q.order_by.is_some(),
    }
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

/// A plain number, as a row count; in parentheses too (`fetch first (1000) rows only`)
fn number(e: &Expr) -> Option<u64> {
    match e {
        Expr::Value(v) => match &v.value {
            Value::Number(s, _) => s.parse::<u64>().ok(),
            _ => None,
        },
        Expr::Nested(e) => number(e),
        _ => None,
    }
}

/// The rows a top-level query may return, by its own TOP, FETCH, LIMIT or OFFSET; None when it has none of them.
fn limit_of(q: &Query) -> Option<Bound> {
    // SQL Server's TOP; TOP … PERCENT is no plain number
    if let SetExpr::Select(s) = q.body.as_ref() {
        if let Some(t) = &s.top {
            return Some(Bound::of(match &t.quantity {
                _ if t.percent => None,
                Some(TopQuantity::Constant(c)) => Some(*c),
                Some(TopQuantity::Expr(e)) => number(e),
                None => None,
            }));
        }
    }
    // FETCH before the OFFSET it may follow: OFFSET 10 ROWS FETCH NEXT 5 ROWS ONLY returns 5. FETCH FIRST ROW ONLY is
    // one row; PERCENT and WITH TIES may return more than a plain n.
    if let Some(f) = &q.fetch {
        return Some(Bound::of(if f.percent || f.with_ties { None } else { f.quantity.as_ref().map_or(Some(1), number) }));
    }
    match &q.limit_clause {
        Some(LimitClause::LimitOffset { limit, .. }) => Some(Bound::of(limit.as_ref().and_then(number))),
        Some(LimitClause::OffsetCommaLimit { limit, .. }) => Some(Bound::of(number(limit))),
        None => None,
    }
}

fn classify_stmt(s: &Statement, g: &SqlGuard, out: &mut BTreeSet<Kind>, update_all: &mut bool) {
    // EXPLAIN without ANALYZE only plans: the statement under it does not run. PostgreSQL's (ANALYZE, …) puts it in
    // the options, where sqlparser leaves `analyze` false.
    match s {
        Statement::Explain { analyze, options, .. } if !*analyze && !analyze_option(options.as_deref()) => return,
        Statement::ExplainTable { .. } => return,
        _ => {}
    }
    // defining a procedure, function or trigger runs none of its body (T-SQL's is parsed, not a string)
    if let Statement::CreateProcedure { .. }
    | Statement::CreateFunction(_)
    | Statement::CreateTrigger(_)
    | Statement::AlterTrigger(_)
    | Statement::AlterFunction(_) = s
    {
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

/// Whether EXPLAIN's options turn ANALYZE on: `ANALYZE`, `ANALYZE TRUE`, `ANALYZE 1`; not `ANALYZE FALSE`, `OFF` or `0`
fn analyze_option(options: Option<&[UtilityOption]>) -> bool {
    options.unwrap_or_default().iter().any(|o| {
        o.name.value.eq_ignore_ascii_case("analyze")
            && o.arg.as_ref().is_none_or(|a| !matches!(a.to_string().to_ascii_lowercase().trim_matches('\''), "false" | "off" | "0"))
    })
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
        Statement::Merge(m) => {
            out.insert(Kind::Merge);
            let does: Vec<Keyword> = m.clauses.iter().flat_map(|c| merge_action(&c.action)).copied().collect();
            out.extend(MERGE_DOES.iter().filter(|(w, _)| does.contains(w)).map(|&(_, k)| k));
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
        // the Create*, Alter* and Drop* families: every such variant sqlparser 0.64 has (check again on an upgrade)
        Statement::CreateAggregate { .. }
        | Statement::CreateCollation { .. }
        | Statement::CreateConnector { .. }
        | Statement::CreateDatabase { .. }
        | Statement::CreateDomain { .. }
        | Statement::CreateExtension { .. }
        | Statement::CreateFileFormat { .. }
        | Statement::CreateForeignDataWrapper { .. }
        | Statement::CreateForeignTable { .. }
        | Statement::CreateFunction { .. }
        | Statement::CreateIndex { .. }
        | Statement::CreateMacro { .. }
        | Statement::CreateOperator { .. }
        | Statement::CreateOperatorClass { .. }
        | Statement::CreateOperatorFamily { .. }
        | Statement::CreatePolicy { .. }
        | Statement::CreateProcedure { .. }
        | Statement::CreateRole { .. }
        | Statement::CreateRule { .. }
        | Statement::CreateSchema { .. }
        | Statement::CreateSecret { .. }
        | Statement::CreateSequence { .. }
        | Statement::CreateServer { .. }
        | Statement::CreateStage { .. }
        | Statement::CreateTable { .. }
        | Statement::CreateTextSearch { .. }
        | Statement::CreateTrigger { .. }
        | Statement::CreateType { .. }
        | Statement::CreateUser { .. }
        | Statement::CreateUserMapping { .. }
        | Statement::CreateView { .. }
        | Statement::CreateVirtualTable { .. }
        | Statement::CreateWarehouse { .. } => {
            out.insert(Kind::Create);
        }
        Statement::AlterCollation { .. }
        | Statement::AlterConnector { .. }
        | Statement::AlterDefaultPrivileges { .. }
        | Statement::AlterFunction { .. }
        | Statement::AlterIndex { .. }
        | Statement::AlterOperator { .. }
        | Statement::AlterOperatorClass { .. }
        | Statement::AlterOperatorFamily { .. }
        | Statement::AlterPolicy { .. }
        | Statement::AlterRole { .. }
        | Statement::AlterSchema { .. }
        | Statement::AlterSession { .. }
        | Statement::AlterTable { .. }
        | Statement::AlterTextSearch { .. }
        | Statement::AlterTrigger { .. }
        | Statement::AlterType { .. }
        | Statement::AlterUser { .. }
        | Statement::AlterView { .. } => {
            out.insert(Kind::Alter);
        }
        Statement::Drop { .. }
        | Statement::DropConnector { .. }
        | Statement::DropDomain { .. }
        | Statement::DropExtension { .. }
        | Statement::DropFunction { .. }
        | Statement::DropOperator { .. }
        | Statement::DropOperatorClass { .. }
        | Statement::DropOperatorFamily { .. }
        | Statement::DropPolicy { .. }
        | Statement::DropProcedure { .. }
        | Statement::DropRule { .. }
        | Statement::DropSecret { .. }
        | Statement::DropTrigger { .. } => {
            out.insert(Kind::Drop);
        }
        // a query writes nothing of its own (what it nests is visited too), and the rest asks about nothing
        _ => {}
    }
}

/// The word one WHEN clause of a MERGE does, as MERGE_DOES names it: INSERT, UPDATE (and the DELETE WHERE Oracle allows
/// inside it), or DELETE
fn merge_action(a: &MergeAction) -> &'static [Keyword] {
    match a {
        MergeAction::Insert(_) => &[Keyword::INSERT],
        MergeAction::Update(u) if u.delete_predicate.is_some() => &[Keyword::UPDATE, Keyword::DELETE],
        MergeAction::Update(_) => &[Keyword::UPDATE],
        MergeAction::Delete { .. } => &[Keyword::DELETE],
        MergeAction::DoNothing { .. } => &[],
    }
}

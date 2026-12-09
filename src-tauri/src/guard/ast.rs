//! The guard's reading of sqlparser's AST: each parsed statement's kinds (nested ones too: CTEs, EXPLAIN ANALYZE, a
//! procedure's OUTPUT … INTO), whether the run ends with rows, and the last query's own limit and shape for the row
//! limit. guard.rs reads what the dialect can't parse by its words, and decides the row limit (`classify_one`).

use std::collections::BTreeSet;
use std::ops::ControlFlow;

use sqlparser::ast::{Expr, LimitClause, MergeAction, Query, SetExpr, Statement, TopQuantity, Value, Visit, Visitor};
use sqlparser::tokenizer::Token;

use super::{apply, lead_of, Bound, Classified, EngineGuard, Kind, SqlGuard};

/// What the AST says of the run's last statement, when it's a query: the query itself (an engine's limit rule reads
/// more of it: Oracle's ROWNUM), its own limit, whether the row limit can go into it as it's shaped, and whether it's
/// ordered
pub(crate) struct QueryRead<'a> {
    pub query: &'a Query,
    /// its own TOP, FETCH, LIMIT or OFFSET (`limit_of`); None when it has none
    pub own: Option<Bound>,
    /// the run's one statement, a plain body (a select with no INTO; a union too, unless the limit goes into the select
    /// itself), no locking clause and no FOR XML/JSON: the row limit fits, if it has no limit of its own
    pub shape: bool,
    /// an ORDER BY of its own
    pub ordered: bool,
}

/// What the AST says: each statement's kinds, the queries' limits, and whether the last one answers with rows; and the
/// last statement's reading when it's a query. `words` are the same run's statements as the tokenizer cuts them: the
/// engine's own statements by their leading words (`g.lead`) add their kinds to the AST's, and the last one says
/// whether the run ends with rows. A parsed statement of the engine's own that asks nothing says so in `own_kind`.
pub(super) fn classify_parsed<'a>(stmts: &'a [Statement], words: &[Vec<Token>], g: &EngineGuard, c: &mut Classified) -> Option<QueryRead<'a>> {
    c.count = stmts.len();
    // SHOW returns rows (MySQL's SHOW TABLES, PostgreSQL's SHOW search_path, CockroachDB's SHOW RANGES …), and so do
    // an engine's own statements it says return rows
    c.last_is_query = stmts.last().is_some_and(|s| matches!(s, Statement::Query(_)) || is_show(s) || g.sql.returns_rows.is_some_and(|rows| rows(s)));
    for s in stmts {
        classify_stmt(s, &g.sql, &mut c.kinds, &mut c.update_all);
        if let Statement::Query(q) = s {
            match limit_of(q) {
                Some(l) => c.limits.push(l.rows()),
                None => c.unlimited += 1,
            }
        }
    }
    // the engine's own statements by their words, over what the AST says
    for (i, w) in words.iter().enumerate() {
        if let Some(r) = lead_of(g.lead, w) {
            apply(r, w, c, i + 1 == words.len());
        }
    }
    let Some(Statement::Query(q)) = stmts.last() else { return None };
    let body = if g.sql.top_into_select {
        // top goes into the select itself: a union's first part only would be wrong
        matches!(q.body.as_ref(), SetExpr::Select(s) if s.into.is_none() && s.top.is_none())
    } else {
        matches!(q.body.as_ref(), SetExpr::Select(s) if s.into.is_none()) || matches!(q.body.as_ref(), SetExpr::SetOperation { .. } | SetExpr::Query(_))
    };
    Some(QueryRead { query: q, own: limit_of(q), shape: stmts.len() == 1 && body && q.locks.is_empty() && q.for_clause.is_none(), ordered: q.order_by.is_some() })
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
pub(super) fn number(e: &Expr) -> Option<u64> {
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
        Statement::Merge(m) => {
            out.insert(Kind::Merge);
            out.extend(m.clauses.iter().flat_map(|c| merge_action(&c.action)));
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

/// What one WHEN clause of a MERGE does: INSERT, UPDATE (and the DELETE WHERE Oracle allows inside it), or DELETE
fn merge_action(a: &MergeAction) -> Vec<Kind> {
    match a {
        MergeAction::Insert(_) => vec![Kind::Insert],
        MergeAction::Update(u) if u.delete_predicate.is_some() => vec![Kind::Update, Kind::Delete],
        MergeAction::Update(_) => vec![Kind::Update],
        MergeAction::Delete { .. } => vec![Kind::Delete],
        MergeAction::DoNothing { .. } => vec![],
    }
}

//! DuckDB's part of the write guard. sqlparser's DuckDB dialect reads plain SQL; what it reads as a statement of
//! DuckDB's own is mapped here, and what it can't parse (FROM-first queries, SUMMARIZE, COPY with DuckDB's options …)
//! goes to the keyword scan every engine shares, with DuckDB's leading words read first:
//! - COPY … TO and EXPORT DATABASE write files on this Mac: COPY … TO, a kind of its own. COPY … FROM and IMPORT
//!   DATABASE load rows: INSERT (IMPORT DATABASE also CREATE, it makes the tables).
//! - INSTALL (and FORCE INSTALL) downloads an extension: INSTALL. LOAD runs one inside ypacapy: LOAD.
//! - FROM-first queries, DESCRIBE, SUMMARIZE, PIVOT, UNPIVOT, SHOW, CALL and PRAGMA return rows.
//! - ATTACH, DETACH, USE, SET, RESET and CHECKPOINT change nothing the guard asks about.

use std::collections::BTreeSet;

use sqlparser::ast::Statement;
use sqlparser::tokenizer::Token;

use super::read::{scan, Scan};
use super::tokens::{is_word, top_level};
use super::{lead, Kind, Lead, Rows, Stmt};

/// A parsed statement of DuckDB's own: true when it was one (its kind, if any, is in `out`)
pub(super) fn own_kind(s: &Statement, out: &mut BTreeSet<Kind>) -> bool {
    match s {
        Statement::Copy { to: true, .. } => {
            out.insert(Kind::CopyTo);
            true
        }
        Statement::Install { .. } => {
            out.insert(Kind::Install);
            true
        }
        Statement::Load { .. } => {
            out.insert(Kind::Load);
            true
        }
        // ATTACH opens another database file (making it when it isn't there), DETACH closes it: neither writes rows
        Statement::AttachDuckDBDatabase { .. } | Statement::DetachDuckDBDatabase { .. } => true,
        _ => false,
    }
}

/// DESCRIBE t, PRAGMA table_info(…) and CALL a_table_function() answer with rows too
pub(super) fn returns_rows(s: &Statement) -> bool {
    matches!(s, Statement::ExplainTable { .. } | Statement::Pragma { .. } | Statement::Call(_))
}

/// DuckDB's own statements by their leading words: the ones the dialect can't parse (a rule decides those), and the
/// same words in place of what it makes of the ones it can.
pub(super) const LEAD: &[Lead] = &[
    // COPY t TO 'f' / COPY (select …) TO 'f': the first TO outside parentheses; COPY t FROM 'f' loads rows
    lead(&["COPY"], &[], Rows::No).then(copy_kind),
    lead(&["EXPORT"], &[Kind::CopyTo], Rows::No),
    lead(&["IMPORT"], &[Kind::Create, Kind::Insert], Rows::No),
    lead(&["FORCE*", "INSTALL"], &[Kind::Install], Rows::No),
    lead(&["LOAD"], &[Kind::Load], Rows::No),
    // FROM t [SELECT …]: a query, its own limit by its words; a data-modifying word inside it still counts, as in a
    // query the shared reading reads
    lead(&["FROM"], &[], Rows::Query).then(from_first),
    lead(&["DESCRIBE|DESC|SUMMARIZE|PIVOT|UNPIVOT|SHOW|CALL|PRAGMA"], &[], Rows::Yes),
    lead(&["ATTACH|DETACH|USE|SET|RESET|CHECKPOINT|FORCE"], &[], Rows::No),
];

/// COPY's direction: COPY … TO writes a file, COPY … FROM loads rows (INSERT)
fn copy_kind(s: &[Token], st: &mut Stmt) {
    st.kinds.insert(if copies_out(s) { Kind::CopyTo } else { Kind::Insert });
}

/// A FROM-first query's data-modifying words, read as the shared scan reads a query's
fn from_first(s: &[Token], st: &mut Stmt) {
    scan(s, Scan::Writes, st);
}

/// A COPY statement's direction: TO at the top level (not inside the parenthesised query) writes a file
fn copies_out(s: &[Token]) -> bool {
    top_level(s).map(|i| &s[i]).find(|t| is_word(Some(t), "TO|FROM")).is_some_and(|t| is_word(Some(t), "TO"))
}

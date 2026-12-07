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
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::Token;

use super::{Classified, Kind};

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

/// One statement the dialect couldn't parse, by its leading words. True when DuckDB's words decided it; false
/// leaves it to the shared scan.
pub(super) fn scan(s: &[Token], words: &[Keyword], c: &mut Classified) -> bool {
    let lead: Vec<String> = super::words(s.iter()).take(2).collect();
    let first = lead.first().map(String::as_str).unwrap_or("");
    let second = lead.get(1).map(String::as_str).unwrap_or("");
    match first {
        "COPY" => {
            // COPY t TO 'f' / COPY (select …) TO 'f': the first TO outside parentheses; COPY t FROM 'f' loads rows
            c.kinds.insert(if copies_out(s) { Kind::CopyTo } else { Kind::Insert });
            c.last_is_query = false;
        }
        "EXPORT" => {
            c.kinds.insert(Kind::CopyTo);
            c.last_is_query = false;
        }
        "IMPORT" => {
            c.kinds.extend([Kind::Create, Kind::Insert]);
            c.last_is_query = false;
        }
        "INSTALL" => {
            c.kinds.insert(Kind::Install);
            c.last_is_query = false;
        }
        "FORCE" if second == "INSTALL" => {
            c.kinds.insert(Kind::Install);
            c.last_is_query = false;
        }
        "LOAD" => {
            c.kinds.insert(Kind::Load);
            c.last_is_query = false;
        }
        // FROM t [SELECT …]: a query; a data-modifying word inside it still counts, as in the shared scan
        "FROM" | "DESCRIBE" | "DESC" | "SUMMARIZE" | "PIVOT" | "UNPIVOT" | "SHOW" | "CALL" | "PRAGMA" => {
            if first == "FROM" && words.contains(&Keyword::UPDATE) {
                c.kinds.insert(Kind::Update);
            }
            c.last_is_query = true;
        }
        "ATTACH" | "DETACH" | "USE" | "SET" | "RESET" | "CHECKPOINT" | "FORCE" => c.last_is_query = false,
        _ => return false,
    }
    true
}

/// A COPY statement's direction: TO at the top level (not inside the parenthesised query) writes a file
fn copies_out(s: &[Token]) -> bool {
    let mut depth = 0i32;
    for t in s {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            Token::Word(w) if depth == 0 && w.keyword == Keyword::TO => return true,
            Token::Word(w) if depth == 0 && w.keyword == Keyword::FROM => return false,
            _ => {}
        }
    }
    false
}

#[cfg(test)]
mod tests {
    use super::super::{classify, split, Engine};

    fn kinds(sql: &str) -> Vec<&'static str> {
        classify(sql, Engine::Duckdb).names()
    }

    #[test]
    fn duckdb_statements() {
        // files written on this Mac, extensions downloaded and run
        assert_eq!(kinds("copy t to 'out.csv' (header)"), ["COPY … TO"]);
        assert_eq!(kinds("COPY (select * from t where day >= '2026-12-01') TO '~/Desktop/dec.csv' (HEADER)"), ["COPY … TO"]);
        assert_eq!(kinds("copy t from 'in.csv'"), ["INSERT"]);
        assert_eq!(kinds("export database 'backup'"), ["COPY … TO"]);
        assert_eq!(kinds("import database 'backup'"), ["INSERT", "CREATE"]);
        assert_eq!(kinds("install httpfs"), ["INSTALL"]);
        assert_eq!(kinds("force install spatial from core_nightly"), ["INSTALL"]);
        assert_eq!(kinds("load httpfs"), ["LOAD"]);
        assert_eq!(kinds("install httpfs;\nload httpfs;"), ["INSTALL", "LOAD"]);
        // reads: FROM-first, SUMMARIZE, DESCRIBE, PIVOT, files queried in place
        for q in ["from t", "from t select id where id > 2", "summarize t", "describe t", "show tables", "pivot t on country using sum(n)", "select * from read_parquet('x/*.parquet')", "select * from 'events.csv'", "pragma table_info('t')", "call duckdb_tables()"] {
            assert!(kinds(q).is_empty(), "{q}: {:?}", kinds(q));
            assert!(classify(q, Engine::Duckdb).last_is_query, "{q}");
        }
        // what changes nothing the guard asks about
        for q in ["attach 'other.duckdb' as o", "detach o", "use o", "set threads = 2", "reset threads", "checkpoint"] {
            assert!(kinds(q).is_empty(), "{q}: {:?}", kinds(q));
            assert!(!classify(q, Engine::Duckdb).last_is_query, "{q}");
        }
        // plain SQL reads as on PostgreSQL
        assert_eq!(kinds("update t set s = 'y' where id = 2"), ["UPDATE"]);
        assert_eq!(kinds("create macro twice(x) as x * 2"), ["CREATE"]);
        assert!(classify("select * from t", Engine::Duckdb).limitable);
        assert_eq!(split("install httpfs; load httpfs", Engine::Duckdb), ["install httpfs", "load httpfs"]);
    }
}

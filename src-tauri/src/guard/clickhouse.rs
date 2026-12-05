//! ClickHouse's part of the write guard. sqlparser's ClickHouse dialect reads plain SQL; much of what people
//! write in ClickHouse it can't (parametric aggregates like quantile(0.95)(x), SETTINGS, LIMIT BY, SYSTEM …),
//! and that goes to the keyword scan every engine shares. On top of either, ClickHouse's own statements by their
//! leading words: OPTIMIZE and SYSTEM are kinds of their own; ALTER TABLE … DELETE and … UPDATE are mutations,
//! asked about as DELETE and UPDATE besides ALTER; DETACH counts as DROP, ATTACH as CREATE, EXCHANGE as ALTER.
//! The row limit goes in as ClickHouse's `limit` setting, so any one query without a LIMIT of its own takes it,
//! whether or not the dialect could parse it.

use sqlparser::dialect::ClickHouseDialect;
use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::{Token, Tokenizer};

use super::{classify_one, statements, Classified, ALTER, CREATE, DELETE, DROP, OPTIMIZE, SYSTEM, UPDATE};
use crate::conns::Engine;

/// The shared reading (sqlparser, else the keyword scan), then what ClickHouse's own words change in it. The words
/// win on purpose: the dialect reads LIMIT n BY as the query's limit, and can't read SYSTEM or ALTER … DELETE.
pub(super) fn classify(sql: &str) -> Classified {
    let mut c = classify_one(sql, Engine::Clickhouse);
    let Ok(tokens) = Tokenizer::new(&ClickHouseDialect {}, sql).tokenize() else { return c };
    let stmts = statements(tokens);
    for s in &stmts {
        own_kinds(s, &mut c);
    }
    if let Some(last) = stmts.last() {
        match lead(last).as_str() {
            // DESCRIBE, EXISTS and CHECK TABLE return rows, as SHOW does
            "DESCRIBE" | "DESC" | "EXISTS" | "CHECK" => c.last_is_query = true,
            "OPTIMIZE" | "SYSTEM" | "DETACH" | "ATTACH" | "EXCHANGE" | "KILL" => c.last_is_query = false,
            _ => {}
        }
    }
    if let [s] = stmts.as_slice() {
        let first = s.iter().find_map(|t| if let Token::Word(w) = t { Some(w.keyword) } else { None });
        if c.kinds.is_empty() && matches!(first, Some(Keyword::SELECT | Keyword::WITH)) {
            limit_by_words(s, &mut c);
        }
    }
    c
}

/// One SELECT or WITH's row limit, by its words, parsed or not
fn limit_by_words(s: &[Token], c: &mut Classified) {
    c.last_is_query = true;
    c.limits.clear();
    match top_level_limit(s) {
        Some(n) => {
            c.limits.push(n);
            c.unlimited = 0;
            c.limitable = false;
        }
        None => {
            c.unlimited = 1;
            // INTO OUTFILE writes a file on the server's side: no result to limit
            c.limitable = !has_words(s, &["INTO", "OUTFILE"]);
        }
    }
}

/// The statement's first word, in capitals
fn lead(s: &[Token]) -> String {
    s.iter().find_map(|t| if let Token::Word(w) = t { Some(w.value.to_ascii_uppercase()) } else { None }).unwrap_or_default()
}

/// The statement's words outside any parentheses, in capitals
fn top_words(s: &[Token]) -> Vec<String> {
    top_level(s).filter_map(|t| if let Token::Word(w) = t { Some(w.value.to_ascii_uppercase()) } else { None }).collect()
}

/// The words appear one after the other, at the top level
fn has_words(s: &[Token], words: &[&str]) -> bool {
    top_words(s).windows(words.len()).any(|x| x.iter().zip(words).all(|(a, b)| a == b))
}

/// The tokens outside any parentheses
fn top_level(s: &[Token]) -> impl Iterator<Item = &Token> {
    let mut depth = 0i32;
    s.iter().filter(move |t| {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            _ => return depth == 0,
        }
        false
    })
}

/// A LIMIT of the query's own, outside parentheses: Some(rows it may return, None when not a plain number).
/// LIMIT n BY … caps rows per group, not the result: it doesn't count.
fn top_level_limit(s: &[Token]) -> Option<Option<u64>> {
    let toks: Vec<&Token> = top_level(s).collect();
    let mut found = None;
    for (i, t) in toks.iter().enumerate() {
        let Token::Word(w) = t else { continue };
        if w.keyword != Keyword::LIMIT {
            continue;
        }
        let n = match toks.get(i + 1) {
            Some(Token::Number(n, _)) => n.parse::<u64>().ok(),
            _ => None,
        };
        // LIMIT n BY: per group
        let by = matches!(toks.get(i + 2), Some(Token::Word(b)) if b.keyword == Keyword::BY);
        if !by {
            found = Some(n);
        }
    }
    found
}

/// ClickHouse's own statements, by their leading words
fn own_kinds(s: &[Token], c: &mut Classified) {
    let kinds: &[usize] = match lead(s).as_str() {
        "OPTIMIZE" => &[OPTIMIZE],
        "SYSTEM" => &[SYSTEM],
        "DETACH" => &[DROP],
        "ATTACH" => &[CREATE],
        "EXCHANGE" => &[ALTER],
        "ALTER" => {
            // ALTER TABLE t [ON CLUSTER c] DELETE WHERE … / UPDATE x = … WHERE …: a mutation
            let words = top_words(s);
            let delete = words.windows(2).any(|w| w[0] == "DELETE" && w[1] == "WHERE");
            let update = words.iter().any(|w| w == "UPDATE");
            c.kinds.extend(delete.then_some(DELETE).into_iter().chain(update.then_some(UPDATE)));
            &[ALTER]
        }
        _ => &[],
    };
    c.kinds.extend(kinds);
}

#[cfg(test)]
mod tests {
    use super::super::classify;
    use crate::conns::Engine;

    fn names(sql: &str) -> Vec<&'static str> {
        classify(sql, Engine::Clickhouse).names()
    }

    #[test]
    fn clickhouse_statements_by_kind() {
        assert_eq!(names("optimize table events final"), ["OPTIMIZE"]);
        assert_eq!(names("system stop merges events"), ["SYSTEM"]);
        assert_eq!(names("SYSTEM DROP MARK CACHE"), ["SYSTEM"]);
        assert_eq!(names("alter table events delete where user_id = 1"), ["DELETE", "ALTER"]);
        assert_eq!(names("alter table events on cluster c update path = '/' where id = 3"), ["UPDATE", "ALTER"]);
        assert_eq!(names("alter table events add column x UInt8"), ["ALTER"]);
        assert_eq!(names("delete from events where id = 1"), ["DELETE"]);
        assert_eq!(names("detach table events"), ["DROP"]);
        assert_eq!(names("attach table events"), ["CREATE"]);
        assert_eq!(names("exchange tables a and b"), ["ALTER"]);
        assert_eq!(names("insert into events select * from staging"), ["INSERT"]);
        assert_eq!(names("create table t (a UInt8) engine = MergeTree order by a"), ["CREATE"]);
        assert_eq!(names("truncate table events"), ["TRUNCATE"]);
        assert!(names("select path, count() from events group by path").is_empty());
        assert!(names("select quantile(0.95)(load_ms) from events settings max_threads = 4").is_empty());
    }

    #[test]
    fn the_row_limit_reaches_queries_the_dialect_cant_read() {
        let c = classify("select path, quantile(0.95)(load_ms) as p95 from events group by path order by p95 desc", Engine::Clickhouse);
        assert!(c.limitable && c.last_is_query);
        let c = classify("select * from events limit 10", Engine::Clickhouse);
        assert!(!c.limitable);
        assert_eq!(c.limits, [Some(10)]);
        // LIMIT n BY caps each group, not the result
        let c = classify("select path, user_id from events order by at desc limit 1 by user_id", Engine::Clickhouse);
        assert!(c.limitable, "{c:?}");
        // a LIMIT inside a subquery is the subquery's
        let c = classify("select count() from (select id from events limit 5)", Engine::Clickhouse);
        assert!(c.limitable);
        let c = classify("select * from events settings max_threads = 2", Engine::Clickhouse);
        assert!(c.limitable);
        assert!(!classify("optimize table events final", Engine::Clickhouse).last_is_query);
        assert!(classify("describe table events", Engine::Clickhouse).last_is_query);
        assert!(classify("show tables", Engine::Clickhouse).last_is_query);
        assert!(!classify("select 1; select 2", Engine::Clickhouse).limitable);
    }
}

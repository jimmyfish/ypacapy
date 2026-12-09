//! ClickHouse's part of the write guard. sqlparser's ClickHouse dialect reads plain SQL; much of what people
//! write in ClickHouse it can't (parametric aggregates like quantile(0.95)(x), SETTINGS, LIMIT BY, SYSTEM …),
//! and that goes to the keyword scan every engine shares. On top of either, ClickHouse's own statements by their
//! leading words: OPTIMIZE and SYSTEM are kinds of their own; ALTER TABLE … DELETE and … UPDATE are mutations,
//! asked about as DELETE and UPDATE besides ALTER; DETACH counts as DROP, ATTACH as CREATE, EXCHANGE as ALTER.
//! The row limit goes in as ClickHouse's `limit` setting, so any one query without a LIMIT of its own takes it,
//! whether or not the dialect could parse it (`limit_rule`).

use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::Token;

use super::tokens::{has_words, limit_word, top_words};
use super::{lead, Classified, Kind, Lead, LimitVerdict, Read, Rows};

/// ClickHouse's own statements, by their leading words, parsed or not. The words win on purpose: the dialect can't
/// read SYSTEM or ALTER … DELETE.
pub(super) const LEAD: &[Lead] = &[
    lead(&["OPTIMIZE"], &[Kind::Optimize], Rows::No),
    lead(&["SYSTEM"], &[Kind::System], Rows::No),
    lead(&["DETACH"], &[Kind::Drop], Rows::No),
    lead(&["ATTACH"], &[Kind::Create], Rows::No),
    lead(&["EXCHANGE"], &[Kind::Alter], Rows::No),
    lead(&["KILL"], &[], Rows::No),
    lead(&["ALTER"], &[Kind::Alter], Rows::No).then(mutation),
    // DESCRIBE, EXISTS and CHECK TABLE return rows, as SHOW does
    lead(&["DESCRIBE"], &[], Rows::Yes),
    lead(&["DESC"], &[], Rows::Yes),
    lead(&["EXISTS"], &[], Rows::Yes),
    lead(&["CHECK"], &[], Rows::Yes),
];

/// ALTER TABLE t [ON CLUSTER c] DELETE WHERE … / UPDATE x = … WHERE …: a mutation
fn mutation(s: &[Token], c: &mut Classified) {
    let words = top_words(s);
    let delete = words.windows(2).any(|w| w[0] == "DELETE" && w[1] == "WHERE");
    let update = words.iter().any(|w| w == "UPDATE");
    c.kinds.extend(delete.then_some(Kind::Delete).into_iter().chain(update.then_some(Kind::Update)));
}

/// ClickHouse's limit rule (SqlGuard::limit_rule), for one plain query, parsed or not. Its own LIMIT is read by its
/// words either way: the dialect reads LIMIT n BY as the query's limit, but it caps rows per group, not the result, so
/// it doesn't count. INTO OUTFILE writes a file on the server's side: no result to limit.
pub(super) fn limit_rule(s: &[Token], _: Read<'_>) -> LimitVerdict {
    LimitVerdict { own: limit_word(s, |_, after| matches!(after, Some(Token::Word(b)) if b.keyword == Keyword::BY)), veto: has_words(s, &["INTO", "OUTFILE"]) }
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

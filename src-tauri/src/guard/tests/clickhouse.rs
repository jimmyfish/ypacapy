//! ClickHouse: the row limit as its `limit` setting, whether or not the dialect parses the query. Its kinds are in
//! `cases`.

use super::*;

const CH: Engine = Engine::Clickhouse;

#[test]
fn the_row_limit_reaches_queries_the_dialect_cant_read() {
    let c = classify("select path, quantile(0.95)(load_ms) as p95 from events group by path order by p95 desc", CH);
    assert!(c.limitable && c.last_is_query);
    let c = classify("select * from events limit 10", CH);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(10)]);
    // LIMIT n BY caps each group, not the result
    let c = classify("select path, user_id from events order by at desc limit 1 by user_id", CH);
    assert!(c.limitable, "{c:?}");
    // a LIMIT inside a subquery is the subquery's
    let c = classify("select count() from (select id from events limit 5)", CH);
    assert!(c.limitable);
    let c = classify("select * from events settings max_threads = 2", CH);
    assert!(c.limitable);
    assert!(!classify("optimize table events final", CH).last_is_query);
    assert!(classify("describe table events", CH).last_is_query);
    assert!(classify("show tables", CH).last_is_query);
    assert!(!classify("select 1; select 2", CH).limitable);
    // INTO OUTFILE writes a file on the server's side: no result to limit, either way
    both_paths("select * from events into outfile 'e.csv'", CH, |c| assert!(!c.limitable));
}

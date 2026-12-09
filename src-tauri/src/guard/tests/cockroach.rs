//! CockroachDB: PostgreSQL's reading, plus its own writes the dialect can't parse (UPSERT, IMPORT INTO, SET CLUSTER
//! SETTING) and its own SHOW statements. Its kinds are in `cases`.

use super::*;

const CR: Engine = Engine::Cockroach;

#[test]
fn cockroach_reads() {
    assert!(classify("show ranges from table orders", CR).last_is_query);
    assert!(classify("set cluster setting sql.defaults.statement_timeout = '30s'", CR).kinds.contains(&Kind::ClusterSetting));
    // the row limit goes on a plain select, as in PostgreSQL
    assert!(classify("select * from orders", CR).limitable);
    assert!(!classify("show tables", CR).limitable);
}

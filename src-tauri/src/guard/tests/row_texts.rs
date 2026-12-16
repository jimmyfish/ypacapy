//! `Classified::row_texts`: the statement behind each result set, cut the way each engine's run is cut

use super::*;

fn texts(sql: &str, e: Engine) -> Vec<String> {
    classify(sql, e).row_texts(sql).into_iter().map(str::to_string).collect()
}

#[test]
fn one_select_is_its_own_text_on_every_sql_engine() {
    for e in [
        Engine::Postgres,
        Engine::Mysql,
        Engine::Sqlite,
        Engine::Mssql,
        Engine::Oracle,
        Engine::Duckdb,
        Engine::Cockroach,
        Engine::Mariadb,
        Engine::Clickhouse,
        Engine::Cassandra,
    ] {
        assert_eq!(texts("select * from orders", e), ["select * from orders"], "{e:?}");
    }
}

#[test]
fn writes_and_blanks_between_queries_are_left_out() {
    let sql = "select * from a;\ninsert into b values (1);\n\n  select id, name from c;";
    assert_eq!(texts(sql, Engine::Postgres), ["select * from a", "select id, name from c"]);
}

#[test]
fn an_oracle_script_cut_at_slashes_with_a_plsql_block() {
    let sql = "select * from emp\n/\nbegin\n  null;\nend;\n/\nselect * from dept\n/";
    assert_eq!(texts(sql, Engine::Oracle), ["select * from emp", "select * from dept"]);
}

#[test]
fn t_sql_batches_cut_at_go_and_their_statements() {
    let sql = "select * from a\nGO\nselect * from b; select name from c\nGO";
    assert_eq!(texts(sql, Engine::Mssql), ["select * from a", "select * from b", "select name from c"]);
}

#[test]
fn a_partiql_select() {
    assert_eq!(texts(r#"SELECT * FROM "orders" WHERE pk = 'a'"#, Engine::Dynamodb), [r#"SELECT * FROM "orders" WHERE pk = 'a'"#]);
}

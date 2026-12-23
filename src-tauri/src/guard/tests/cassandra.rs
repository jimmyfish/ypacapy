//! Cassandra: a batch is one statement, read inside and run whole by ⌘↵; the page size is the row limit. Its kinds are
//! in `cases`.

use super::*;

const CS: Engine = Engine::Cassandra;

#[test]
fn a_batch_is_one_statement_read_inside() {
    let sql = "begin batch\n  delete from orders where id = 1;\n  update customers set n = n - 1 where id = 2;\napply batch;";
    // one statement, sent as written but for the semicolon that ends it
    assert_eq!(split(sql, CS), [sql.trim_end_matches(';')]);
    let c = classify(&format!("{sql}\nselect * from orders"), CS);
    assert_eq!(c.count, 2);
    assert!(c.last_is_query);
}

#[test]
fn the_page_size_reaches_one_select_without_a_limit() {
    let c = classify("select * from orders where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21", CS);
    assert!(c.limitable && c.last_is_query);
    let c = classify("select * from orders limit 10", CS);
    assert!(!c.limitable);
    assert_eq!(c.limits, [Some(10)]);
    // PER PARTITION LIMIT caps each partition, not the result
    assert!(classify("select * from orders per partition limit 1", CS).limitable);
    assert!(!classify("select * from a; select * from b", CS).limitable);
    assert!(!classify("insert into a (k) values (1) if not exists", CS).last_is_query);
}

#[test]
fn statement_at_keeps_a_cassandra_batch_whole() {
    let batch = "begin batch\n  delete from orders where id = 1;\n  update customers set n = n - 1 where id = 2;\napply batch";
    let text = format!("{batch};\nselect * from orders");
    // anywhere in the batch, its own lines included: the whole batch
    for at in [u16("begin"), u16("begin batch\n  delete"), u16("begin batch\n  delete from orders where id = 1;\n  upd"), u16("begin batch\n")] {
        assert_eq!(picked(&text, at, CS).as_deref(), Some(batch), "{at}");
    }
    assert_eq!(picked(&text, u16(&text), CS).as_deref(), Some("select * from orders"));
}

#[test]
fn a_slash_comment_is_a_comment() {
    // above a batch: still one statement, read inside
    let sql = "// note\nbegin batch insert into t (id) values (1); delete from t where id = 2; apply batch;";
    let c = classify(sql, CS);
    assert_eq!((c.cuts.len(), c.count), (1, 1));
    assert_eq!(c.names(), ["INSERT", "DELETE"]);
    assert_eq!(c.cut_texts(sql), [sql.trim_end_matches(';')]);
    // in a string it's text
    let c = classify("select * from t where url = 'http://x'", CS);
    assert!(!c.unreadable && c.last_is_query && c.limitable);
    // characters of more than one byte in it move nothing after it
    let sql = "select 1;\n// é, don't; stop\nselect * from orders where id = 2; select 3";
    let c = classify(sql, CS);
    assert_eq!(c.cut_texts(sql), ["select 1", "// é, don't; stop\nselect * from orders where id = 2", "select 3"]);
    assert_eq!(&sql[c.cuts[1].first..c.cuts[1].text.end], "select * from orders where id = 2");
    // no comment on the others: the quote opens a string that never ends
    assert!(classify("// don't\ndelete from t where id = 1", Engine::Postgres).unreadable);
}

// ---------- statement_spans: every statement's span, for the editor's play buttons ----------

#[test]
fn statement_spans_keep_a_cassandra_batch_whole() {
    let batch = "begin batch\n  delete from orders where id = 1;\n  update customers set n = n - 1 where id = 2;\napply batch";
    let text = format!("{batch};\nselect * from orders");
    let second = u16(&format!("{batch};\n"));
    assert_eq!(statement_spans(&text, CS), [(0, u16(batch), 0), (second, u16(&text), second)]);
    shared::spans_agree(&text, CS);
    // a comment above the batch is in its span; the play sits on BEGIN
    let text = format!("-- sync\n{batch};");
    assert_eq!(statement_spans(&text, CS), [(0, u16(&format!("-- sync\n{batch}")), u16("-- sync\n"))]);
    shared::spans_agree(&text, CS);
    // two batches back to back, a select between
    let text = format!("{batch};\nselect * from orders;\n{batch};");
    assert_eq!(statement_spans(&text, CS).len(), 3);
    shared::spans_agree(&text, CS);
}

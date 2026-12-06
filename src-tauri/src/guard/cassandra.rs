//! Cassandra's part of the write guard. CQL looks like SQL but isn't (ALLOW FILTERING, USING TTL, IF NOT EXISTS on an
//! insert, uuid literals without quotes, BEGIN BATCH … APPLY BATCH), so sqlparser's dialects don't parse it: it is
//! read by its words, from sqlparser's tokenizer, never a regex. Each statement's first word gives its kind. A batch
//! is one statement to Cassandra, with semicolons inside: `split` keeps it whole, and the guard reads the statements
//! in it, so a DELETE inside a BATCH asks as a DELETE. Both read the same tokenizing (`batches`), so what the guard
//! checks is what runs.
//! The row limit is the page size the driver asks for, so any one SELECT without a LIMIT of its own takes it; the
//! text goes as written.

use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::Token;

use super::{pieces, Classified, Piece, ALTER, CREATE, DELETE, DROP, GRANT, INSERT, REVOKE, TRUNCATE, UPDATE};
use crate::conns::Engine;

/// The run's statements, in order, as the person wrote them: split at the semicolons outside parentheses, except
/// inside a BEGIN … APPLY BATCH, which goes to Cassandra as one statement, semicolons and all. Text that doesn't
/// tokenize goes as one statement.
pub(super) fn split(sql: &str) -> Vec<String> {
    match batches(sql) {
        Some(b) if !b.is_empty() => b.iter().map(|b| sql[b[0].text.start..b[b.len() - 1].text.end].to_string()).collect(),
        _ => vec![sql.trim().to_string()],
    }
}

/// The run's statements as Cassandra takes them, each the pieces it's made of; None when the text doesn't tokenize
fn batches(sql: &str) -> Option<Vec<Vec<Piece>>> {
    pieces(sql, Engine::Cassandra).map(batched)
}

/// The pieces as Cassandra takes them: a run of pieces from BEGIN to APPLY BATCH is one batch, every other piece is
/// a statement of its own. A batch that never says APPLY BATCH goes as it is: Cassandra says what's missing.
fn batched(parts: Vec<Piece>) -> Vec<Vec<Piece>> {
    let mut out: Vec<Vec<Piece>> = vec![];
    let mut in_batch = false;
    for part in parts {
        let w = words(&part.tokens);
        match out.last_mut() {
            Some(batch) if in_batch => batch.push(part),
            _ => {
                in_batch = w.first().is_some_and(|x| x == "BEGIN");
                out.push(vec![part]);
            }
        }
        if ends_batch(&w) {
            in_batch = false;
        }
    }
    out
}

/// The tokens' words, in capitals
fn words(tokens: &[Token]) -> Vec<String> {
    tokens.iter().filter_map(|t| if let Token::Word(w) = t { Some(w.value.to_ascii_uppercase()) } else { None }).collect()
}

/// The words end with APPLY BATCH
fn ends_batch(words: &[String]) -> bool {
    words.ends_with(&["APPLY".to_string(), "BATCH".to_string()])
}

/// A batch's first statement: its words after BEGIN [UNLOGGED | COUNTER] BATCH [USING TIMESTAMP n] (the number is
/// no word)
fn after_batch_head(words: &[String]) -> &[String] {
    let rest = words.iter().position(|w| w == "BATCH").map_or(words, |p| &words[p + 1..]);
    if rest.first().is_some_and(|w| w == "USING") {
        &rest[rest.len().min(2)..]
    } else {
        rest
    }
}

/// A statement's kind of write by its first word; None for reads and the rest (USE, LIST, DESCRIBE)
fn kind_of(lead: &str) -> Option<usize> {
    Some(match lead {
        "INSERT" => INSERT,
        "UPDATE" => UPDATE,
        "DELETE" => DELETE,
        "TRUNCATE" => TRUNCATE,
        "DROP" => DROP,
        "ALTER" => ALTER,
        "CREATE" => CREATE,
        "GRANT" => GRANT,
        "REVOKE" => REVOKE,
        _ => return None,
    })
}

/// The text read once: its statements (a batch is one, read inside, so a DELETE in a BATCH asks as a DELETE), the
/// kinds they write, and the SELECTs' limits
pub(super) fn classify(sql: &str) -> Classified {
    let mut c = Classified { end: sql.trim_end().len(), ..Default::default() };
    let Some(stmts) = batches(sql) else {
        c.count = 1;
        c.unreadable = true;
        return c;
    };
    c.count = stmts.len().max(1);
    for (i, group) in stmts.iter().enumerate() {
        let first = words(&group[0].tokens);
        let lead = first.first().map(String::as_str).unwrap_or("");
        if lead == "BEGIN" {
            for (j, s) in group.iter().enumerate() {
                let all = words(&s.tokens);
                let w = if j == 0 { after_batch_head(&all) } else { &all[..] };
                if let Some(k) = w.first().and_then(|l| kind_of(l)) {
                    c.kinds.insert(k);
                }
            }
            continue;
        }
        if let Some(k) = kind_of(lead) {
            c.kinds.insert(k);
        }
        if lead == "SELECT" {
            match select_limit(&group[0].tokens) {
                Some(n) => c.limits.push(n),
                None => c.unlimited += 1,
            }
        }
        if i + 1 == stmts.len() {
            c.last_is_query = matches!(lead, "SELECT" | "DESCRIBE" | "DESC" | "LIST");
            c.limitable = stmts.len() == 1 && lead == "SELECT" && c.unlimited == 1;
        }
    }
    c
}

/// A SELECT's LIMIT of its own: Some(rows it may return, None when not a plain number). PER PARTITION LIMIT caps
/// rows per partition, not the result: it doesn't count. `tokens` without whitespace, as `pieces` gives them.
fn select_limit(tokens: &[Token]) -> Option<Option<u64>> {
    let mut depth = 0i32;
    let mut found = None;
    for (i, t) in tokens.iter().enumerate() {
        match t {
            Token::LParen => depth += 1,
            Token::RParen => depth -= 1,
            Token::Word(w) if depth == 0 && w.keyword == Keyword::LIMIT => {
                let per_partition = i >= 1 && matches!(&tokens[i - 1], Token::Word(p) if p.value.eq_ignore_ascii_case("PARTITION"));
                if !per_partition {
                    found = Some(match tokens.get(i + 1) {
                        Some(Token::Number(n, _)) => n.parse::<u64>().ok(),
                        _ => None,
                    });
                }
            }
            _ => {}
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::super::classify;
    use super::split;
    use crate::conns::Engine;

    fn names(sql: &str) -> Vec<&'static str> {
        classify(sql, Engine::Cassandra).names()
    }

    #[test]
    fn cql_statements_by_kind() {
        assert_eq!(names("insert into orders (id, total) values (5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21, 24.90) if not exists"), ["INSERT"]);
        assert_eq!(names("update orders using ttl 60 set status = 'paid' where id = 1"), ["UPDATE"]);
        assert_eq!(names("delete from orders where id = 1"), ["DELETE"]);
        assert_eq!(names("truncate cart_items"), ["TRUNCATE"]);
        assert_eq!(names("drop keyspace shop"), ["DROP"]);
        assert_eq!(names("create table t (id uuid primary key) with gc_grace_seconds = 0"), ["CREATE"]);
        assert_eq!(names("alter role ops with password = 'x'"), ["ALTER"]);
        assert_eq!(names("grant select on keyspace shop to reader"), ["GRANT"]);
        assert!(names("select * from orders where id = 1 allow filtering").is_empty());
        assert!(names("use shop").is_empty());
        assert!(names("describe tables").is_empty());
    }

    #[test]
    fn a_batch_is_one_statement_read_inside() {
        let sql = "begin batch\n  delete from orders where id = 1;\n  update customers set n = n - 1 where id = 2;\napply batch;";
        // one statement, sent as written but for the semicolon that ends it
        assert_eq!(split(sql), [sql.trim_end_matches(';')]);
        assert_eq!(names(sql), ["UPDATE", "DELETE"]);
        let c = classify(&format!("{sql}\nselect * from orders"), Engine::Cassandra);
        assert_eq!(c.count, 2);
        assert!(c.last_is_query);
        assert_eq!(names("begin unlogged batch using timestamp 1700000000 insert into a (k) values (1); insert into b (k) values (2); apply batch"), ["INSERT"]);
    }

    #[test]
    fn the_page_size_reaches_one_select_without_a_limit() {
        let c = classify("select * from orders where customer_id = 5b6962dd-3f90-4b8f-a5f8-7d2cd2c43f21", Engine::Cassandra);
        assert!(c.limitable && c.last_is_query);
        let c = classify("select * from orders limit 10", Engine::Cassandra);
        assert!(!c.limitable);
        assert_eq!(c.limits, [Some(10)]);
        // PER PARTITION LIMIT caps each partition, not the result
        assert!(classify("select * from orders per partition limit 1", Engine::Cassandra).limitable);
        assert!(!classify("select * from a; select * from b", Engine::Cassandra).limitable);
        assert!(!classify("insert into a (k) values (1) if not exists", Engine::Cassandra).last_is_query);
    }
}

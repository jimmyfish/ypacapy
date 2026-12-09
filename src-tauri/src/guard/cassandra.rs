//! Cassandra's part of the write guard. CQL looks like SQL but isn't (ALLOW FILTERING, USING TTL, IF NOT EXISTS on an
//! insert, uuid literals without quotes, BEGIN BATCH … APPLY BATCH), so sqlparser's dialects don't parse it: it is
//! read by its words, from sqlparser's tokenizer, never a regex. Each statement's first word gives its kind, read the
//! shared way. A batch is one statement to Cassandra, with semicolons inside: the cut keeps it whole (`cut`), and the
//! guard reads the statements in it (`batch`), so a DELETE inside a BATCH asks as a DELETE. What the guard checks is
//! what runs.
//! The row limit is the page size the driver asks for, so any one SELECT without a LIMIT of its own takes it; the
//! text goes as written.

use sqlparser::tokenizer::Token;

use super::read::read_words;
use super::tokens::{is_word, joined, limit_word, pieces, Piece};
use super::{lead, Bound, Cuts, EngineGuard, Lead, Read, Rows, Stmt, CASSANDRA};

/// The run's statements, in order, as the person wrote them: split at the semicolons outside parentheses, except
/// inside a BEGIN … APPLY BATCH, which goes to Cassandra as one statement, semicolons and all. Text that doesn't
/// tokenize goes as one statement nobody can read.
pub(super) fn cut(sql: &str, g: &EngineGuard) -> Cuts {
    let Some(parts) = pieces(sql, g.dialect) else { return Cuts::unreadable(sql) };
    let pieces = batched(parts).into_iter().filter_map(joined).map(|p| p.tagged(Read::Sql { group: 0, adds: &[], words: None })).collect();
    Cuts { pieces, groups: std::iter::once(0..sql.len()).collect() }
}

/// The pieces as Cassandra takes them: a run of pieces from BEGIN to APPLY BATCH is one batch, every other piece is
/// a statement of its own. A batch that never says APPLY BATCH goes as it is: Cassandra says what's missing.
fn batched(parts: Vec<Piece>) -> Vec<Vec<Piece>> {
    let mut out: Vec<Vec<Piece>> = vec![];
    let mut in_batch = false;
    for part in parts {
        let ends = ends_batch(&part.tokens);
        match out.last_mut() {
            Some(batch) if in_batch => batch.push(part),
            _ => {
                in_batch = is_word(part.tokens.iter().find(|t| matches!(t, Token::Word(_))), "BEGIN");
                out.push(vec![part]);
            }
        }
        if ends {
            in_batch = false;
        }
    }
    out
}

/// The statement's words end with APPLY BATCH
fn ends_batch(tokens: &[Token]) -> bool {
    let mut words = tokens.iter().rev().filter(|t| matches!(t, Token::Word(_)));
    is_word(words.next(), "BATCH") && is_word(words.next(), "APPLY")
}

/// CQL's own statements by their first words: a batch, read inside, and the reads that answer with rows. The writes
/// read the shared way (as SQL's, but CQL has no MERGE); any other statement (USE) writes nothing and answers with none.
pub(super) const LEAD: &[Lead] = &[
    lead(&["BEGIN", "UNLOGGED|COUNTER*", "BATCH"], &[], Rows::No).then(batch),
    lead(&["DESCRIBE|DESC|LIST"], &[], Rows::Yes),
];

/// The statements in a batch, read the shared way: their kinds are the batch's. The first one follows the batch's
/// head, BEGIN [UNLOGGED | COUNTER] BATCH [USING TIMESTAMP n]; the last one ends with APPLY BATCH.
fn batch(s: &[Token], st: &mut Stmt) {
    let head = s.iter().position(|t| is_word(Some(t), "BATCH")).map_or(0, |b| b + 1);
    let head = if is_word(s.get(head), "USING") { (head + 3).min(s.len()) } else { head };
    for inner in s[head..].split(|t| *t == Token::SemiColon) {
        let mut one = Stmt::default();
        read_words(inner, &CASSANDRA, &mut one);
        st.kinds.extend(one.kinds);
    }
}

/// A SELECT's LIMIT of its own (SqlGuard::own_limit). PER PARTITION LIMIT caps rows per partition, not the result: it
/// doesn't count.
pub(super) fn limit(s: &[Token]) -> Option<Bound> {
    limit_word(s, |before, _| is_word(before, "PARTITION"))
}

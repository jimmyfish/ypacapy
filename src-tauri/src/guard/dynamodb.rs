//! DynamoDB's part of the write guard. PartiQL looks like SQL but isn't (document paths, `<<…>>` bags, `{'k': v}`
//! tuples, `IS MISSING`), so sqlparser's dialects don't parse it: it is read by its words, from sqlparser's tokenizer,
//! never a regex. Each statement's first word gives its kind: INSERT, UPDATE and DELETE write; SELECT and EXISTS
//! read. DynamoDB's PartiQL has nothing else, so any other word reads as the kind it names (a stray DROP asks as a
//! DROP), and a word the guard doesn't know at all counts as unreadable: it never runs unasked.
//! The row limit is DynamoDB's Limit (items read per page), so any one SELECT takes it; the text goes as written.
//! There's no UPDATE-without-WHERE warning: a PartiQL update names one item by its whole key, or DynamoDB refuses it.

use super::tokens::{limit_word, pieces};
use super::{apply, lead, lead_rule, Classified, EngineGuard, Kind, Lead, Rows};
use crate::conns::Engine;

/// PartiQL's statements by their first word: the writes DynamoDB has, the SQL words that read as their own kind,
/// and the reads that answer with rows.
pub(super) const LEAD: &[Lead] = &[
    lead(&["INSERT"], &[Kind::Insert], Rows::No),
    lead(&["UPDATE"], &[Kind::Update], Rows::No),
    lead(&["DELETE"], &[Kind::Delete], Rows::No),
    lead(&["ALTER"], &[Kind::Alter], Rows::No),
    lead(&["DROP"], &[Kind::Drop], Rows::No),
    lead(&["TRUNCATE"], &[Kind::Truncate], Rows::No),
    lead(&["CREATE"], &[Kind::Create], Rows::No),
    lead(&["GRANT"], &[Kind::Grant], Rows::No),
    lead(&["REVOKE"], &[Kind::Revoke], Rows::No),
    lead(&["REPLACE"], &[Kind::Replace], Rows::No),
    lead(&["SELECT"], &[], Rows::Yes),
    lead(&["EXISTS"], &[], Rows::Yes),
];

/// The text read once: its statements (cut at top-level semicolons, as the console splits them), the kinds they
/// write, and the SELECTs' limits
pub(super) fn classify(sql: &str, g: &EngineGuard) -> Classified {
    let mut c = Classified { end: sql.trim_end().len(), ..Default::default() };
    let Some(stmts) = pieces(sql, Engine::Dynamodb) else {
        c.count = 1;
        c.unreadable = true;
        return c;
    };
    c.count = stmts.len().max(1);
    for (i, s) in stmts.iter().enumerate() {
        let words: Vec<String> = super::words(s.tokens.iter()).take(1).collect();
        let first = words.first().map(String::as_str).unwrap_or("");
        let rule = lead_rule(g.lead, &words);
        match rule {
            Some(r) => apply(r, &s.tokens, &mut c, false),
            // DynamoDB refuses what it doesn't know, but ypacapy can't say what it would do: ask
            None => c.unreadable = true,
        }
        if first == "SELECT" {
            match limit_word(&s.tokens, |_, _| false) {
                Some(n) => c.limits.push(n.rows()),
                None => c.unlimited += 1,
            }
        }
        if i + 1 == stmts.len() {
            c.last_is_query = rule.is_some_and(|r| r.rows == Rows::Yes);
            c.limitable = stmts.len() == 1 && first == "SELECT" && c.unlimited == 1;
        }
    }
    c
}

/// The kinds a PartiQL run writes, in What to protect's order: what the tests check the guard by
#[cfg(test)]
pub(crate) fn kinds(sql: &str) -> Vec<&'static str> {
    super::classify(sql, Engine::Dynamodb).names()
}

#[cfg(test)]
#[path = "dynamodb_tests.rs"]
mod tests;

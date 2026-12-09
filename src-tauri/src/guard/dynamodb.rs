//! DynamoDB's part of the write guard. PartiQL looks like SQL but isn't (document paths, `<<…>>` bags, `{'k': v}`
//! tuples, `IS MISSING`), so sqlparser's dialects don't parse it: it is read by its words, from sqlparser's tokenizer,
//! never a regex. Each statement's first word gives its kind, read the shared way: INSERT, UPDATE and DELETE write;
//! SELECT and EXISTS read. DynamoDB's PartiQL has nothing else, so any other word reads as the kind it names (a stray
//! DROP asks as a DROP), and a word the guard doesn't know at all counts as unreadable (SqlGuard::unknown_asks): it
//! never runs unasked.
//! The row limit is DynamoDB's Limit (items read per page), so any one SELECT takes it; the text goes as written.
//! There's no UPDATE-without-WHERE warning: a PartiQL update names one item by its whole key, or DynamoDB refuses it.
//! The run sends the statements the guard read (`PartiqlUnit`, through `guard::script`), so the two never cut a run
//! in different places.

use std::ops::Range;

use sqlparser::tokenizer::Token;

use super::read::read;
use super::tokens::limit_word;
use super::{lead, Bound, Classified, Lead, Rows, Script, DYNAMODB};

/// PartiQL's own read: EXISTS answers with rows. The rest reads the shared way.
pub(super) const LEAD: &[Lead] = &[lead(&["EXISTS"], &[], Rows::Yes)];

/// A SELECT's LIMIT of its own (SqlGuard::own_limit)
pub(super) fn limit(s: &[Token]) -> Option<Bound> {
    limit_word(s, |_, _| false)
}

/// One PartiQL statement of a run, as the guard cut it: where it sits in the run's text (bytes, trimmed, without the
/// `;` that ended it), and its tokens (whitespace and comments left out), each with where it sits in the run's text.
/// Text that doesn't tokenize is one unit with no tokens.
#[derive(Debug, Clone)]
pub struct PartiqlUnit {
    pub range: Range<usize>,
    pub tokens: Vec<Token>,
    pub spans: Vec<Range<usize>>,
}

impl Script for PartiqlUnit {
    /// The run's statements and the guard's reading of them, from one cut (at top-level semicolons; a `;` in a string,
    /// a quoted name, a comment or a `<<…>>` bag's strings is inside its own token)
    fn script(sql: &str) -> (Vec<PartiqlUnit>, Classified) {
        let cuts = (DYNAMODB.cut)(sql, &DYNAMODB);
        let units = cuts.pieces.iter().map(|p| PartiqlUnit { range: p.text.clone(), tokens: p.tokens.clone(), spans: p.spans.clone() }).collect();
        (units, read(sql, &DYNAMODB, cuts, false))
    }
}

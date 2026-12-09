//! DynamoDB's part of the write guard. PartiQL looks like SQL but isn't (document paths, `<<…>>` bags, `{'k': v}`
//! tuples, `IS MISSING`), so sqlparser's dialects don't parse it: it is read by its words, from sqlparser's tokenizer,
//! never a regex. Each statement's first word gives its kind, read the shared way: INSERT, UPDATE and DELETE write;
//! SELECT and EXISTS read. DynamoDB's PartiQL has nothing else, so any other word reads as the kind it names (a stray
//! DROP asks as a DROP), and a word the guard doesn't know at all counts as unreadable (SqlGuard::unknown_asks): it
//! never runs unasked.
//! The row limit is DynamoDB's Limit (items read per page), so any one SELECT takes it; the text goes as written.
//! There's no UPDATE-without-WHERE warning: a PartiQL update names one item by its whole key, or DynamoDB refuses it.

use sqlparser::tokenizer::Token;

use super::tokens::limit_word;
use super::{lead, Bound, Lead, Rows};

/// PartiQL's own read: EXISTS answers with rows. The rest reads the shared way.
pub(super) const LEAD: &[Lead] = &[lead(&["EXISTS"], &[], Rows::Yes)];

/// A SELECT's LIMIT of its own (SqlGuard::own_limit)
pub(super) fn limit(s: &[Token]) -> Option<Bound> {
    limit_word(s, |_, _| false)
}

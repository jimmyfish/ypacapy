//! ClickHouse's part of the write guard. sqlparser's ClickHouse dialect reads plain SQL; much of what people
//! write in ClickHouse it can't (parametric aggregates like quantile(0.95)(x), SETTINGS, LIMIT BY, SYSTEM …),
//! and that goes to the reading by words every engine shares. On top of either, ClickHouse's own statements by their
//! leading words: OPTIMIZE and SYSTEM are kinds of their own; ALTER TABLE … DELETE and … UPDATE are mutations,
//! asked about as DELETE and UPDATE besides ALTER; DETACH counts as DROP, ATTACH as CREATE, EXCHANGE as ALTER.
//! The row limit goes in as ClickHouse's `limit` setting, so any one query without a LIMIT of its own takes it,
//! whether or not the dialect could parse it (`limit`, `veto`).

use sqlparser::keywords::Keyword;
use sqlparser::tokenizer::Token;

use super::tokens::{has_words, is_word, limit_word, top_level};
use super::{lead, Bound, Kind, Lead, Rows, Stmt};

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
    lead(&["DESCRIBE|DESC|EXISTS|CHECK"], &[], Rows::Yes),
];

/// ALTER TABLE t [ON CLUSTER c] DELETE [IN PARTITION p] WHERE … / UPDATE x = … [IN PARTITION p] WHERE …: a mutation
fn mutation(s: &[Token], st: &mut Stmt) {
    let words: Vec<&Token> = top_level(s).map(|i| &s[i]).filter(|t| matches!(t, Token::Word(_))).collect();
    if words.windows(2).any(|w| is_word(Some(w[0]), "DELETE") && is_word(Some(w[1]), "WHERE|IN")) {
        st.kinds.insert(Kind::Delete);
    }
    if words.iter().any(|w| is_word(Some(w), "UPDATE")) {
        st.kinds.insert(Kind::Update);
    }
}

/// A query's own LIMIT (SqlGuard::own_limit), parsed or not, read by its words either way: the dialect reads LIMIT n
/// BY as the query's limit, but it caps rows per group, not the result, so it doesn't count.
pub(super) fn limit(s: &[Token]) -> Option<Bound> {
    limit_word(s, |_, after| matches!(after, Some(Token::Word(b)) if b.keyword == Keyword::BY))
}

/// INTO OUTFILE writes a file on the server's side: no result to limit (SqlGuard::veto)
pub(super) fn veto(s: &[Token]) -> bool {
    has_words(s, &["INTO", "OUTFILE"])
}

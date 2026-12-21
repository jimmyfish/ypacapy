//! The guard's tests, one file per engine plus the shared reading (`shared`), the table-driven kinds of every engine
//! (`cases`), what a connection asks about and What to protect's lock (`protect`), and the window's kind lists
//! (`export`). The fixtures below are the only helpers they share.

use std::collections::BTreeSet;

use super::*;
// the editor's play buttons: every statement's span (also reachable by the glob when guard re-exports it)
#[allow(unused_imports)]
use super::split::statement_spans;

mod call_do;
mod cases;
mod cassandra;
mod clickhouse;
mod cockroach;
mod duckdb;
mod dynamodb;
mod export;
mod mssql;
mod oracle;
mod protect;
mod row_texts;
mod shared;

/// What the guard asks about in `sql` on engine `e`, in What to protect's order
fn kinds(sql: &str, e: Engine) -> Vec<&'static str> {
    classify(sql, e).names()
}

/// The kinds engine `e`'s What to protect lists, in its order
fn own(e: Engine) -> Vec<&'static str> {
    spec(e).vocab.kinds().collect()
}

/// The kinds as a set, where their order isn't the point
fn kind_set(sql: &str, e: Engine) -> BTreeSet<&'static str> {
    kinds(sql, e).into_iter().collect()
}

fn set(v: &[&'static str]) -> BTreeSet<&'static str> {
    v.iter().copied().collect()
}

/// A statement in the run writes
fn writes(sql: &str, e: Engine) -> bool {
    !classify(sql, e).kinds.is_empty()
}

/// The run ends with a statement that answers with rows
fn is_query(sql: &str, e: Engine) -> bool {
    classify(sql, e).last_is_query
}

/// The run read by its words only, as text the dialect can't parse: what `classify` falls back to
fn by_words(sql: &str, e: Engine) -> Classified {
    let g = guard_of(e).expect("a SQL engine");
    read::read(sql, g, (g.cut)(sql, g), true)
}

/// One rule, both ways it's read: the AST's (`classify`) and the words' (`by_words`). Each rule is written once, so
/// both readings must agree on what `check` looks at.
fn both_paths(sql: &str, e: Engine, check: impl Fn(&Classified)) {
    for (path, c) in [("parsed", classify(sql, e)), ("words", by_words(sql, e))] {
        eprintln!("both_paths: the {path} reading of {sql:?} on {e:?}");
        check(&c);
    }
}

/// UTF-16 code units, as JS counts a string
fn u16(s: &str) -> usize {
    s.encode_utf16().count()
}

/// The text `statement_at` picks
fn picked(text: &str, cursor: usize, e: Engine) -> Option<String> {
    statement_at(text, cursor, e).map(|(from, to)| String::from_utf16(&text.encode_utf16().collect::<Vec<_>>()[from..to]).unwrap())
}

/// A connection with the warnings on, unless skipped
fn conn(engine: &str, skip_limit: bool, skip_update: bool) -> Conn {
    let mut conn: Conn = toml::from_str(&format!("id = \"x\"\nname = \"x\"\nengine = \"{engine}\"\n")).unwrap();
    conn.warn_big_limit = skip_limit.then_some(false);
    conn.warn_update_all = skip_update.then_some(false);
    conn
}

/// The console's warnings for `sql`, as run_query asks: the row limit (100) added to one query without a limit of its
/// own
fn warned(sql: &str, e: Engine, skip_limit: bool, skip_update: bool) -> Vec<Warning> {
    let c = classify(sql, e);
    warnings(&c, &conn("sqlite", skip_limit, skip_update), &crate::settings::SettingsState::default(), true, c.limitable.then_some(100))
}

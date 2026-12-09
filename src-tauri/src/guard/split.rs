//! A run cut into its statements, as the person wrote them: the console's history (`split`) and the piece ⌘↵ runs
//! (`statement_at`). Every engine cuts where its guard reads: Oracle's script rule, Cassandra's batches, SQL Server's GO
//! lines, the rest at top-level semicolons (`split_plain`).

use super::tokens::{pieces, trim, Piece};
use super::{guard_of, Cut};
use crate::conns::Engine;

/// The statements of a run as the person wrote them, trimmed, empty ones dropped. A Cassandra batch
/// (BEGIN … APPLY BATCH) is one statement, semicolons and all; an Oracle script is cut as SQL*Plus cuts it (`/` lines,
/// PL/SQL blocks whole: `oracle_units`); a SQL Server script at its GO lines first; every other engine's run is cut by
/// `split_plain`. Every engine says "no statement" the same way: text that doesn't tokenize is one statement, the
/// whole of it trimmed (`unreadable`); text of only whitespace and comments (`-- hi`, `go\ngo`) holds none.
pub fn split(sql: &str, engine: Engine) -> Vec<String> {
    cuts(sql, engine).into_iter().map(|c| sql[c.text].to_string()).collect()
}

/// Where each statement `split` gives sits in the text (bytes), and where its first token starts
fn cuts(sql: &str, engine: Engine) -> Vec<Cut> {
    let out = match guard_of(engine).split {
        Some(own) => own(sql),
        None => split_plain(sql, engine),
    };
    out.into_iter().filter(|c| !c.text.is_empty()).collect()
}

impl Cut {
    /// A piece of a run, as a statement
    pub(super) fn of<T>(p: &Piece<T>) -> Cut {
        Cut { text: p.text.clone(), first: p.spans.first().map_or(p.text.start, |s| s.start) }
    }
}

/// Text that doesn't tokenize: one statement nobody can read, the whole of it trimmed (none when that is empty)
pub(super) fn unreadable(sql: &str) -> Vec<Cut> {
    let text = trim(sql, 0, sql.len());
    if text.is_empty() {
        vec![]
    } else {
        vec![Cut { first: text.start, text }]
    }
}

/// The run cut at top-level semicolons, as the guard reads it (`tokens::pieces`)
pub(super) fn split_plain(sql: &str, engine: Engine) -> Vec<Cut> {
    match pieces(sql, engine) {
        Some(p) => p.iter().map(Cut::of).collect(),
        None => unreadable(sql),
    }
}

/// The statement around the cursor, as `split` cuts the run: where it starts and ends. `cursor` and both ends count
/// UTF-16 code units (the editor's string indices), not bytes. Inside a statement (its ends included): that one.
/// Between two statements, only the gap's own text decides, never the next statement's: on the line where the one
/// before ends, up to the next one's first word, the one before (a note after its `;` too); on a later line, the one
/// before when the gap's part of that line holds something (its `;`, a `/` line, a GO line), else the one after.
/// Comments the next one opens with, on lines of their own, are its. Before the first statement the first, past the
/// last the last. None when the text holds no statement.
pub fn statement_at(text: &str, cursor: usize, engine: Engine) -> Option<(usize, usize)> {
    // the cursor as a byte offset: the first character with `cursor` units before it
    let mut units = 0;
    let at = text
        .char_indices()
        .find(|&(_, ch)| {
            let here = units >= cursor;
            units += ch.len_utf16();
            here
        })
        .map_or(text.len(), |(i, _)| i);
    let cuts = cuts(text, engine);
    let i = match cuts.iter().position(|c| at <= c.text.end) {
        None => cuts.len().checked_sub(1)?,
        Some(0) => 0,
        Some(i) => {
            let (before, after) = (&cuts[i - 1].text, &cuts[i]);
            if at < after.first && !text[before.end..at].contains('\n') {
                i - 1
            } else if at >= after.text.start {
                i
            } else {
                // the cursor's line, cut down to the gap: text of either statement never counts
                let from = text[..at].rfind('\n').map_or(0, |p| p + 1).max(before.end);
                let to = text[at..].find('\n').map_or(text.len(), |p| at + p).min(after.text.start);
                if text[from..to].trim().is_empty() {
                    i
                } else {
                    i - 1
                }
            }
        }
    };
    let units = |byte: usize| text[..byte].encode_utf16().count();
    Some((units(cuts[i].text.start), units(cuts[i].text.end)))
}

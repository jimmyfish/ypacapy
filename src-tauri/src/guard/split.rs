//! A run cut into its statements, as the person wrote them: the console's history (`split`) and the piece ⌘↵ runs
//! (`statement_at`). Both read the engine's one cut (`EngineGuard::cut`), the one the guard reads: Oracle's script
//! rule, Cassandra's batches, SQL Server's GO lines, the rest at top-level semicolons (`plain`).

use super::tokens::pieces;
use super::{guard_of, Cut, Cuts, EngineGuard, Read};
use crate::conns::Engine;

/// The shared cut: the run at its top-level semicolons, read as one group (the dialect parses the run whole); text
/// that doesn't tokenize is one statement nobody can read
pub(super) fn plain(sql: &str, g: &EngineGuard) -> Cuts {
    match pieces(sql, g.dialect) {
        Some(p) => Cuts {
            pieces: p.into_iter().map(|p| p.tagged(Read::Sql { group: 0, adds: &[], words: None })).collect(),
            groups: std::iter::once(0..sql.len()).collect(),
        },
        None => Cuts::unreadable(sql),
    }
}

/// The statements of a run as the person wrote them, trimmed, empty ones dropped. A Cassandra batch
/// (BEGIN … APPLY BATCH) is one statement, semicolons and all; an Oracle script is cut as SQL*Plus cuts it (`/` lines,
/// PL/SQL blocks whole); a SQL Server script at its GO lines first; every other engine's run at its top-level
/// semicolons. Every engine says "no statement" the same way: text that doesn't tokenize is one statement, the whole
/// of it trimmed; text of only whitespace and comments (`-- hi`, `go\ngo`) holds none.
#[cfg(test)]
pub fn split(sql: &str, engine: Engine) -> Vec<String> {
    cuts(sql, engine).into_iter().map(|c| sql[c.text].to_string()).collect()
}

/// Where each statement `split` gives sits in the text (bytes), and where its first token starts. An engine the guard
/// doesn't read as SQL: the whole text.
fn cuts(sql: &str, engine: Engine) -> Vec<Cut> {
    let cuts = match guard_of(engine) {
        Some(g) => (g.cut)(sql, g),
        None => Cuts::unreadable(sql),
    };
    cuts.pieces.iter().map(Cut::of).filter(|c| !c.text.is_empty()).collect()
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

/// Every statement of the text, in order, as `split` cuts the run: where it starts and ends (what `statement_at`
/// gives for it) and where its first token starts, for the play button beside its line. All three count UTF-16 code
/// units (the editor's string indices), not bytes, found in one walk over the text: a long script would pay for a
/// count from the start at every offset. Empty when the text holds no statement.
pub fn statement_spans(text: &str, engine: Engine) -> Vec<(usize, usize, usize)> {
    let cuts = cuts(text, engine);
    let mut bytes: Vec<usize> = cuts.iter().flat_map(|c| [c.text.start, c.text.end, c.first]).collect();
    bytes.sort_unstable();
    bytes.dedup();
    // each byte offset in units, in order: the units up to the last one plus the text between them
    let (mut from, mut n) = (0, 0);
    let units: Vec<usize> = bytes
        .iter()
        .map(|&b| {
            n += text[from..b].chars().map(char::len_utf16).sum::<usize>();
            from = b;
            n
        })
        .collect();
    let at = |byte: usize| bytes.binary_search(&byte).map_or(0, |i| units[i]);
    cuts.iter().map(|c| (at(c.text.start), at(c.text.end), at(c.first))).collect()
}

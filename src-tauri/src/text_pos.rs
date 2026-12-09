//! Places in a text: a byte offset as a line and a column, and back. A column counts characters, never bytes, as the
//! editor and the servers' messages do. The engines' errors and the guard's tokens all read places through here.

/// The byte offset each line of `text` starts at, the first line's 0 included
pub(crate) fn line_starts(text: &str) -> Vec<usize> {
    std::iter::once(0).chain(text.match_indices('\n').map(|(i, _)| i + 1)).collect()
}

/// The byte offset of a 1-based line and character column (as sqlparser's spans give them) in `text`, `starts` being
/// its `line_starts`. Past the last line or past the end of its line: the text's end.
pub(crate) fn offset_at(text: &str, starts: &[usize], line: u64, column: u64) -> usize {
    let Some(&start) = starts.get(line.saturating_sub(1) as usize) else { return text.len() };
    text[start..].char_indices().nth(column.saturating_sub(1) as usize).map_or(text.len(), |(i, _)| start + i)
}

/// The byte offset of the character `n` characters in (0-based); the text's end past its last
pub(crate) fn char_offset(text: &str, n: usize) -> usize {
    text.char_indices().nth(n).map_or(text.len(), |(i, _)| i)
}

/// Where byte `at` of `text` is: its 0-based line, and its 0-based column in characters. Inside a character, the
/// character's start; past the end, the end.
pub(crate) fn line_col(text: &str, at: usize) -> (usize, usize) {
    let mut at = at.min(text.len());
    while !text.is_char_boundary(at) {
        at -= 1;
    }
    let before = &text[..at];
    let line = before.matches('\n').count();
    let col = before.rsplit('\n').next().map_or(0, |l| l.chars().count());
    (line, col)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lines_and_columns_count_characters() {
        let t = "ab\nçé x\n\nz";
        assert_eq!(line_starts(t), [0, 3, 10, 11]);
        assert_eq!(line_col(t, 0), (0, 0));
        assert_eq!(line_col(t, 2), (0, 2));
        // after "çé ": three characters, five bytes
        assert_eq!(line_col(t, 8), (1, 3));
        // inside é: its start
        assert_eq!(line_col(t, 6), (1, 1));
        assert_eq!(line_col(t, 10), (2, 0));
        assert_eq!(line_col(t, 99), (3, 1));
    }

    #[test]
    fn a_line_and_column_back_to_bytes() {
        let t = "ab\nçé x\n\nz";
        let s = line_starts(t);
        assert_eq!(offset_at(t, &s, 1, 1), 0);
        assert_eq!(offset_at(t, &s, 2, 3), 7);
        assert_eq!(offset_at(t, &s, 4, 1), 11);
        // past the end of the text, or of the last line
        assert_eq!(offset_at(t, &s, 9, 1), t.len());
        assert_eq!(offset_at(t, &s, 4, 5), t.len());
        // and round again
        for at in [0, 3, 5, 8, 11] {
            let (l, c) = line_col(t, at);
            assert_eq!(offset_at(t, &s, l as u64 + 1, c as u64 + 1), at);
        }
        assert_eq!(char_offset(t, 4), 5);
        assert_eq!(char_offset(t, 99), t.len());
    }
}

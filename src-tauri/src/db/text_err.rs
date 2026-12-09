//! Why console text didn't parse, and where: one shape for every console that reads its text itself (Redis's
//! redis-cli lines, the REST engines' requests, MongoDB's mongosh calls), said the same way under the error box.

/// A parse error: what's wrong and where
#[derive(Debug, PartialEq)]
pub struct TextErr {
    pub message: String,
    /// 0-based line
    pub line: usize,
    /// 0-based column, in characters; None when the error is about the whole line (a request's body)
    pub col: Option<usize>,
}

impl TextErr {
    pub fn new(message: impl Into<String>, line: usize, col: Option<usize>) -> Self {
        TextErr { message: message.into(), line, col }
    }

    /// At a byte offset into `src`
    pub fn at(message: impl Into<String>, src: &str, pos: usize) -> Self {
        let before = &src[..floor_char(src, pos.min(src.len()))];
        let line = before.matches('\n').count();
        let col = before.rsplit('\n').next().map_or(0, |l| l.chars().count());
        TextErr::new(message, line, Some(col))
    }

    /// The error, then the line it is on, with a caret under the place when there is one: as the error box shows it
    pub fn says(&self, src: &str) -> String {
        let text = src.lines().nth(self.line).unwrap_or("");
        match self.col {
            Some(col) => format!("{} at line {}, column {}\n{text}\n{}^", self.message, self.line + 1, col + 1, " ".repeat(col)),
            None => format!("{} at line {}\n{text}", self.message, self.line + 1),
        }
    }
}

/// The nearest char boundary at or before `i`
fn floor_char(s: &str, mut i: usize) -> usize {
    while !s.is_char_boundary(i) {
        i -= 1;
    }
    i
}

#[cfg(test)]
#[path = "text_err_tests.rs"]
mod tests;

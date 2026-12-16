//! DDL (T28): the statements that make a table, a view, a function, a schema or a whole database again. Read from the
//! catalog only, on demand (the table tab's DDL view, Show DDL in the tree, the schema's DDL tab): never a row.
//! Each engine reads its own (EngineDriver::ddl); this file holds what they share: what the app asks for, what it
//! gets, and `Script`, which lays a schema's statements out in parts the app's chips jump to.

use serde::{Deserialize, Serialize};

/// What Show DDL asks for. A table covers what the tree lists with the tables (a materialized view, a foreign table
/// too); a routine is a function, procedure or macro by name: every overload of it.
#[derive(Deserialize, Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DdlTarget {
    Table {
        name: String,
    },
    View {
        name: String,
    },
    Routine {
        name: String,
    },
    /// every object of the schema
    Schema,
    /// every schema of the database, the system's left out (engines whose database holds several schemas)
    Database,
}

/// The DDL as the app shows it: the text, where it comes from, and (schema and database reads) its parts
#[derive(Serialize, Default, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Ddl {
    /// the statements, lines ending in \n, the text ending in one
    pub(in crate::db) text: String,
    /// a schema's or database's parts in the order they come (the chips); empty for one object
    pub(in crate::db) parts: Vec<DdlPart>,
    /// one sentence on where the text comes from, shown above it ("Rebuilt from the catalog: …", "As MySQL's SHOW
    /// CREATE TABLE gives it, …")
    pub(in crate::db) source: String,
}

/// One part of a script: its heading comment's line, what it holds and how many
#[derive(Serialize, Debug, PartialEq)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct DdlPart {
    /// "Types", "Tables", "Foreign keys", "Views", "Functions", … as the chip says it
    pub(in crate::db) label: String,
    /// how many statements it holds (objects, not lines)
    pub(in crate::db) count: u32,
    /// the 0-based line of its heading comment ("-- Tables") in `text`
    pub(in crate::db) line: u32,
}

/// The label the console history shows for a DDL read: the object's name, or the schema's
pub(in crate::db) fn ddl_label(schema: &str, target: &DdlTarget) -> String {
    match target {
        DdlTarget::Table { name } | DdlTarget::View { name } | DdlTarget::Routine { name } => format!("{name} · DDL"),
        DdlTarget::Schema => format!("{schema} · DDL"),
        DdlTarget::Database => "Database · DDL".into(),
    }
}

/// A schema's (or database's) script, built part by part. A part with no statements is left out. Statements are
/// given whole (several lines each where they span them); a blank line goes between two statements when either
/// spans more than one line, so a run of one-line statements (indexes, foreign keys) stays together.
///
/// ```text
/// -- head line 1            (Script::new)
/// -- head line 2
///                           (blank before each part)
/// -- Tables                 (part's heading: DdlPart.line points here)
/// create table …;
/// ```
#[derive(Default, Debug)]
pub(in crate::db) struct Script {
    lines: Vec<String>,
    parts: Vec<DdlPart>,
}

impl Script {
    /// A script that starts with these comment lines ("-- " is put in front of each)
    pub(in crate::db) fn new<S: AsRef<str>>(head: &[S]) -> Self {
        Script { lines: head.iter().map(|h| format!("-- {}", h.as_ref())).collect(), parts: vec![] }
    }

    /// A part: its heading and its statements, each trimmed of trailing blank lines. Nothing when `stmts` is empty.
    pub(in crate::db) fn part<S: AsRef<str>>(&mut self, label: &str, stmts: &[S]) {
        let stmts: Vec<&str> = stmts.iter().map(|s| s.as_ref().trim_end()).filter(|s| !s.is_empty()).collect();
        if stmts.is_empty() {
            return;
        }
        if !self.lines.is_empty() {
            self.lines.push(String::new());
        }
        self.parts.push(DdlPart { label: label.into(), count: stmts.len() as u32, line: self.lines.len() as u32 });
        self.lines.push(format!("-- {label}"));
        let mut prev_multi = false;
        for (i, s) in stmts.iter().enumerate() {
            let multi = s.contains('\n');
            if i > 0 && (multi || prev_multi) {
                self.lines.push(String::new());
            }
            self.lines.extend(s.lines().map(str::to_string));
            prev_multi = multi;
        }
    }

    /// The parts written so far
    pub(in crate::db) fn is_empty(&self) -> bool {
        self.parts.is_empty()
    }

    pub(in crate::db) fn finish(self, source: impl Into<String>) -> Ddl {
        Ddl { text: joined(&self.lines), parts: self.parts, source: source.into() }
    }
}

/// One object's DDL: its statements as they come, one blank line between two of them that span several lines
pub(in crate::db) fn one<S: AsRef<str>>(stmts: &[S], source: impl Into<String>) -> Ddl {
    let mut s = Script::default();
    s.part("", stmts);
    // drop the part's heading: one object has no parts
    let lines: Vec<String> = s.lines.into_iter().skip(1).collect();
    Ddl { text: joined(&lines), parts: vec![], source: source.into() }
}

fn joined(lines: &[String]) -> String {
    let mut t = lines.join("\n");
    t.push('\n');
    t
}

/// A statement ending in `;` (trailing whitespace trimmed first); `;` already there stays one
pub(in crate::db) fn with_semicolon(stmt: &str) -> String {
    let t = stmt.trim_end();
    if t.ends_with(';') {
        t.to_string()
    } else {
        format!("{t};")
    }
}

/// MySQL and MariaDB: SHOW CREATE TABLE's ` AUTO_INCREMENT=n` table option left out (the next id, not structure).
/// Only the table option after the column list's closing parenthesis (the first line that starts with `)`: a COMMENT
/// or a partition clause after it can hold parentheses of its own); a column's `AUTO_INCREMENT` stays.
pub(in crate::db) fn strip_auto_increment(create: &str) -> String {
    let Some(close) = create.find("\n)").map(|i| i + 1).or_else(|| create.rfind(')')) else { return create.to_string() };
    let (body, opts) = create.split_at(close);
    let mut out = String::with_capacity(opts.len());
    let mut rest = opts;
    while let Some(at) = rest.find(" AUTO_INCREMENT=") {
        out.push_str(&rest[..at]);
        let after = &rest[at + " AUTO_INCREMENT=".len()..];
        let digits = after.chars().take_while(|c| c.is_ascii_digit()).count();
        rest = &after[digits..];
    }
    out.push_str(rest);
    format!("{body}{out}")
}

/// MySQL and MariaDB: a view's, routine's or trigger's ` DEFINER=`user`@`host`` left out (who owns it, as with owners
/// and grants elsewhere); the statement otherwise as the server gives it
pub(in crate::db) fn strip_definer(create: &str) -> String {
    let Some(at) = create.find(" DEFINER=") else { return create.to_string() };
    let after = &create[at + " DEFINER=".len()..];
    // `user`@`host` or user@host: up to the next space
    let end = after.find(' ').unwrap_or(after.len());
    format!("{}{}", &create[..at], &after[end..])
}

#[cfg(test)]
#[path = "ddl_tests.rs"]
mod tests;

//! What a run's statements did, one record per statement the server finished: the run's messages and the
//! console history's entries are both read from it. Kept outside the run, so a cancelled or failed run still
//! tells what had finished before it stopped.

use super::ResultSet;
use crate::conns::Engine;
use crate::console::{self, Flag, Log, Started};
use crate::guard;

/// What one statement gave back
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// a result set; `more`: rows were left unread
    Rows {
        n: usize,
        more: bool,
    },
    Affected(u64),
    /// a write the server doesn't count rows for (Cassandra): it finished, that's all
    Done,
}

impl Outcome {
    /// "20 rows", "20+ rows", "1 affected"
    fn word(self) -> String {
        match self {
            Outcome::Rows { n, more: true } => format!("{n}+ rows"),
            Outcome::Rows { n, .. } => console::count(n, "row"),
            Outcome::Affected(n) => format!("{n} affected"),
            Outcome::Done => "ok".into(),
        }
    }
    /// The run's message: "20 rows returned", "1 row affected"
    pub(in crate::db) fn message(self) -> String {
        match self {
            Outcome::Rows { n, more } => format!("{} returned{}", console::count(n, "row"), if more { ", more were left unread" } else { "" }),
            Outcome::Affected(n) => format!("{} affected", console::count(n as usize, "row")),
            Outcome::Done => "Done".into(),
        }
    }
}

#[derive(Debug)]
pub struct Finished {
    pub what: Outcome,
    pub started: Started,
    pub ms: f64,
}

/// A run as the server answered it: its result sets and each statement it finished
pub struct Collected {
    pub sets: Vec<ResultSet>,
    pub done: Vec<Finished>,
    /// when the statement now running started
    pub mark: Started,
}

impl Collected {
    pub fn new() -> Self {
        Collected { sets: vec![], done: vec![], mark: console::start() }
    }
    /// The statement running since `mark` finished; the next one starts now
    pub fn finish(&mut self, what: Outcome) {
        let started = std::mem::replace(&mut self.mark, console::start());
        self.done.push(Finished { what, started, ms: started.ms() });
    }
    /// A statement that returned a result set
    pub fn finish_set(&mut self, set: ResultSet) {
        self.finish(Outcome::Rows { n: set.rows.len(), more: set.truncated });
        self.sets.push(set);
    }
    pub fn messages(&self) -> Vec<String> {
        self.done.iter().map(|f| f.what.message()).collect()
    }
    /// Rows the writes changed, summed; None when no statement wrote
    pub fn affected(&self) -> Option<u64> {
        self.done.iter().filter_map(|f| if let Outcome::Affected(n) = f.what { Some(n) } else { None }).reduce(|a, b| a + b)
    }
}

/// How a run ended, for its console history
pub enum End {
    Done,
    /// the error's text, as the console history shows it
    Failed(String),
    Cancelled {
        timeout: bool,
    },
}

/// The run's console history entries: one per statement when the statements written match what the server
/// finished, else one for the whole text. A failed or stopped run adds the statement it stopped on. `text`: the run's
/// text, as the guard read it (`c`); `sent`: what went to the server instead, when that differs (it's read once here).
/// What each entry says (a write, a query) comes from that one reading, never a reading of each piece again.
pub fn entries(engine: Engine, text: &str, c: &guard::Classified, sent: Option<&str>, col: &Collected, end: End) -> Vec<Log> {
    let own;
    let (sql, c) = match sent {
        Some(s) if s != text => {
            own = guard::classify(s, engine);
            (s, &own)
        }
        _ => (text, c),
    };
    // one entry for `text`, standing for these finished statements: `query`, it answers with rows; `writes`, a
    // statement in it writes
    let entry = |text: &str, query: bool, writes: bool, done: &[Finished], started: &Started| {
        let result = match done {
            // a query that returned no rows reports 0 affected: 0 rows
            [f] if f.what == Outcome::Affected(0) && query => "0 rows".into(),
            [f] => f.what.word(),
            [.., last] => format!("{} statements, last {}", done.len(), last.what.word()),
            [] => "ok".into(),
        };
        let wrote = done.iter().any(|f| matches!(f.what, Outcome::Affected(_) | Outcome::Done)) && writes;
        console::log(started, text).result(result).took(done.iter().map(|f| f.ms).sum()).flag_if(wrote, Flag::Write)
    };
    let stop_on = |text: &str, started: &Started| match &end {
        End::Failed(e) => Some(console::log(started, text).err(e.clone())),
        End::Cancelled { timeout } => Some(console::log(started, text).cancelled(*timeout)),
        End::Done => None,
    };
    let pieces: Vec<guard::Part> = c.parts(sql).into_iter().filter(|p| !p.text.is_empty()).collect();
    let stopped = !matches!(end, End::Done);
    let n = col.done.len();
    let mut out = vec![];
    if pieces.len() == n + usize::from(stopped) || (stopped && n < pieces.len()) {
        for (f, p) in col.done.iter().zip(&pieces) {
            out.push(entry(p.text, p.query, p.writes, std::slice::from_ref(f), &f.started));
        }
        if stopped {
            out.extend(stop_on(pieces[n].text, &col.mark));
        }
        return out;
    }
    // the server's count differs (a procedure body, a dialect quirk): the whole text as one entry
    let first = col.done.first().map(|f| f.started).unwrap_or(col.mark);
    if stopped {
        out.extend(stop_on(sql, &first));
    } else {
        out.push(entry(sql, c.last_is_query, !c.kinds.is_empty(), &col.done, &first));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ran(what: &[Outcome]) -> Collected {
        let mark = console::start();
        Collected { sets: vec![], done: what.iter().map(|&what| Finished { what, started: mark, ms: 1.0 }).collect(), mark }
    }

    fn peek(v: Vec<Log>) -> Vec<(String, String, Option<Flag>)> {
        v.iter().map(|l| l.peek()).collect()
    }

    #[test]
    fn one_entry_per_statement() {
        let pg = Engine::Postgres;
        let s = |x: &str| x.to_string();
        let sql = "select * from t;\nupdate t set a = 1 where id = 2;\nselect * from t where false";
        let c = ran(&[Outcome::Rows { n: 20, more: false }, Outcome::Affected(1), Outcome::Affected(0)]);
        let read = |sql: &str| guard::classify(sql, pg);
        assert_eq!(
            peek(entries(pg, sql, &read(sql), None, &c, End::Done)),
            vec![
                (s("select * from t"), s("20 rows"), None),
                (s("update t set a = 1 where id = 2"), s("1 affected"), Some(Flag::Write)),
                (s("select * from t where false"), s("0 rows"), None),
            ]
        );
        assert_eq!(c.messages(), ["20 rows returned", "1 row affected", "0 rows affected"]);
        assert_eq!(c.affected(), Some(1));
        assert_eq!(ran(&[Outcome::Rows { n: 1, more: true }]).affected(), None);
        // stopped on the second statement
        let c = ran(&[Outcome::Rows { n: 20, more: false }]);
        assert_eq!(
            peek(entries(pg, sql, &read(sql), None, &c, End::Cancelled { timeout: true }))[1],
            (s("update t set a = 1 where id = 2"), s("timed out"), Some(Flag::Cancel))
        );
        // the server finished more than were written: one entry for the whole text
        let c = ran(&[Outcome::Rows { n: 1, more: false }, Outcome::Rows { n: 1, more: false }]);
        assert_eq!(peek(entries(pg, "select 1", &read("select 1"), None, &c, End::Done)), vec![(s("select 1"), s("2 statements, last 1 row"), None)]);
        // what was sent differs from the text: that is what the entries show, read once
        let c = ran(&[Outcome::Affected(1)]);
        assert_eq!(
            peek(entries(pg, "select 1", &read("select 1"), Some("delete from t where id = 1"), &c, End::Done)),
            vec![(s("delete from t where id = 1"), s("1 affected"), Some(Flag::Write))]
        );
    }
}

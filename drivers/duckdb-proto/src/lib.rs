//! What ypacapy and its DuckDB driver say to each other. The driver, ypacapy-duckdb, is a program of its own (DuckDB's
//! C++ is too big to ship in everyone's copy of the app): the app starts one per DuckDB connection and talks over its
//! stdin and stdout, one JSON object a line. Both sides build from these types, so they can't drift apart; PROTOCOL
//! says which shape of them a driver speaks, and a driver that answers Hello with another number is updated first.
//!
//! On the wire (serde_json of the types below):
//!
//! ```text
//! app → driver   {"id":1,"op":"hello"}
//!                {"id":2,"op":"open","path":"/Users/x/funnels.duckdb","read_only":false,"extensions":false}
//!                {"id":3,"op":"session","schema":"main","progress":true}
//!                {"id":4,"op":"on","sid":1,"job":{"kind":"query","sql":"select 42 as n","cap":1000}}
//!                {"id":5,"op":"read","sql":"select view_name from duckdb_views() where schema_name = $1","params":["main"]}
//!                {"id":6,"op":"interrupt","sid":1}
//! driver → app   {"id":1,"ok":{"kind":"hello","protocol":1,"driver":"0.1.8","duckdb":"v2.0.1"}}
//!                {"id":2,"ok":{"kind":"done"}}
//!                {"id":3,"ok":{"kind":"session","sid":1}}
//!                {"id":4,"ok":{"kind":"table","columns":[{"name":"n","ty":"integer"}],"rows":[["42"]],"truncated":false}}
//!                {"id":5,"ok":{"kind":"rows","rows":[["v_daily"],[null]]}}
//!                {"id":4,"err":"INTERRUPT Error: Interrupted!"}
//! ```
//!
//! Every request gets exactly one response with its id. Responses come in the order the work finishes, not the order
//! asked: an Interrupt is answered while the Query it stops is still running.

use serde::{Deserialize, Serialize};

/// The shape of these messages. A change to any type here that an older side can't read means a new number.
pub const PROTOCOL: u32 = 1;

/// One request from the app, answered by one Response with the same id
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Request {
    pub id: u64,
    #[serde(flatten)]
    pub op: Op,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum Op {
    /// answered at once
    Hello,
    /// the process's one database; must come before any other op but Hello. Error text is DuckDB's own words.
    Open { path: String, read_only: bool, extensions: bool },
    /// a connection of its own (try_clone of the database's first one); progress tracking on when `progress`;
    /// `set schema = '<s>'` when schema is Some and not "main"
    Session { schema: Option<String>, progress: bool },
    /// a catalog read on a fresh session, every row as text, params bound positionally ($1, $2 …)
    Read { sql: String, params: Vec<String> },
    /// work on one session, run by its worker in the order it came
    On { sid: u64, job: Job },
    /// answered at once, even while a Query runs on that session
    Interrupt { sid: u64 },
    /// answered at once
    Progress { sid: u64 },
}

/// What an On runs on its session
#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Job {
    /// one statement on the session, read to its end or to `cap` rows
    Query {
        sql: String,
        cap: usize,
    },
    /// one statement, rows changed (Connection::execute)
    Execute {
        sql: String,
    },
    /// several statements (execute_batch); used by tests and setup
    Batch {
        sql: String,
    },
    Close,
}

/// A result column: its name, and its type as DuckDB writes it, lower case (integer, decimal(18,2), varchar[])
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Column {
    pub name: String,
    pub ty: String,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Reply {
    /// driver: the driver's own version (the app's it was built with); duckdb: "v2.0.1"
    Hello {
        protocol: u32,
        driver: String,
        duckdb: String,
    },
    Done,
    Session {
        sid: u64,
    },
    /// a Read's rows; a NULL is None
    Rows {
        rows: Vec<Vec<Option<String>>>,
    },
    /// a Query's answer, as DuckDB gave it: a write's "Count" column and a SET's "Success" column come as they are
    Table {
        columns: Vec<Column>,
        rows: Vec<Vec<Option<String>>>,
        truncated: bool,
    },
    Changed {
        n: u64,
    },
    /// DuckDB's estimate of the running statement: percent is None when it has none (or nothing runs)
    Progress {
        percent: Option<f64>,
        rows: u64,
        total: u64,
    },
}

/// The answer to the request with this id: `{"id":4,"ok":{…}}` or `{"id":4,"err":"…"}`
#[derive(Serialize, Deserialize, Debug, Clone)]
pub struct Response {
    pub id: u64,
    #[serde(flatten)]
    pub answer: Answer,
}

#[derive(Serialize, Deserialize, Debug, Clone)]
#[serde(rename_all = "snake_case")]
pub enum Answer {
    Ok(Reply),
    Err(String),
}

//! ypacapy's DuckDB driver: one DuckDB database, the file of one connection in the app, served over a pipe. DuckDB's
//! C++ is most of what the app weighed, so it lives here, in a program downloaded the first time a .duckdb connection
//! needs it. The app starts one of these per DuckDB connection and speaks ypacapy-duckdb-proto to it: one JSON request
//! a line on stdin, one JSON response a line on stdout.
//! - the reader (the thread `serve` runs on) never waits on DuckDB for long: Hello, Interrupt and Progress are
//!   answered on the spot, so Cancel reaches a statement while it runs. Open and Session are quick and run here too.
//! - each session is a connection of its own (`try_clone` of the database's first one) with a worker thread of its
//!   own: its Query, Execute, Batch and Close run in the order they came, while other sessions and the reader go on.
//!   Its interrupt and progress handles stay with the reader, which is why those answer at once.
//! - a Read (the tree's catalog reads) runs on a short-lived thread with a fresh connection, nothing capped.
//! - stdout carries responses only, one JSON line each through one lock, flushed; anything else goes to stderr.
//! - stdin closing means the app let go (it quit, or closed the connection): running statements are interrupted,
//!   every connection is dropped, and DuckDB checkpoints the file as the last one closes.
//!
//! What a write's answer means (a Count column, a Success column) is the app's call: a Query sends DuckDB's columns
//! and rows as they are. `values` turns DuckDB's Arrow batches into that text.

use std::collections::HashMap;
use std::io::{BufRead, Write};
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::sync::mpsc::{channel, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;

use duckdb::{AccessMode, Config, Connection, InterruptHandle, ProgressHandle};
use ypacapy_duckdb_proto::{Answer, Column, Op, Reply, Request, Response, PROTOCOL};

mod values;

/// This driver's id: a hash of its source (build.rs, ../fingerprint.rs), the same one the app was built against
pub const VERSION: &str = env!("YPACAPY_DRIVER_ID");
/// The ypacapy release this build ships in (release.yml sets it); None in a local build
pub const RELEASE: Option<&str> = option_env!("YPACAPY_RELEASE");

/// Where responses go: one writer, one line at a time, from whichever thread finished
type Out = Arc<Mutex<Box<dyn Write + Send>>>;

/// One response as one JSON line, flushed. A pipe the app closed is not an error here: stdin's end follows.
fn send(out: &Out, id: u64, answer: Answer) {
    let line = match serde_json::to_string(&Response { id, answer }) {
        Ok(l) => l,
        Err(e) => {
            eprintln!("ypacapy-duckdb: response {id} didn't serialize: {e}");
            return;
        }
    };
    let mut w = out.lock().unwrap_or_else(|e| e.into_inner());
    let _ = w.write_all(line.as_bytes()).and_then(|_| w.write_all(b"\n")).and_then(|_| w.flush());
}

fn text(e: duckdb::Error) -> String {
    e.to_string()
}

/// DuckDB's version, "v2.0.1", from a database in memory: nothing is opened or written anywhere
pub fn duckdb_version() -> Result<String, String> {
    let c = Connection::open_in_memory().map_err(text)?;
    c.query_row("select version()", [], |r| r.get(0)).map_err(text)
}

/// A session's way in from the reader: its job queue, and the handles that work while a statement runs
struct Session {
    jobs: Sender<(u64, Op)>,
    interrupt: Arc<InterruptHandle>,
    progress: ProgressHandle,
    worker: JoinHandle<()>,
}

struct Driver {
    out: Out,
    /// the database's first connection: sessions and reads are clones of it
    db: Option<Connection>,
    sessions: HashMap<u64, Session>,
    last_sid: u64,
    /// threads still finishing (closed sessions, reads), joined before the database is let go
    threads: Vec<JoinHandle<()>>,
}

/// Serves requests from `input` until it ends, answering on `output`. Returns once every connection is closed.
/// The binary runs it on stdin and stdout; tests can run it on anything that reads and writes.
pub fn serve(input: impl BufRead, output: impl Write + Send + 'static) {
    let out: Out = Arc::new(Mutex::new(Box::new(output)));
    let mut d = Driver { out, db: None, sessions: HashMap::new(), last_sid: 0, threads: vec![] };
    for line in input.lines() {
        // a read error is the pipe going away, as good as the end
        let Ok(line) = line else { break };
        if line.trim().is_empty() {
            continue;
        }
        match serde_json::from_str::<Request>(&line) {
            Ok(req) => d.handle(req),
            Err(e) => {
                // answered under its id when it has one, so the app isn't left waiting on it
                let id = serde_json::from_str::<serde_json::Value>(&line).ok().and_then(|v| v.get("id")?.as_u64()).unwrap_or(0);
                eprintln!("ypacapy-duckdb: not a request: {e}");
                send(&d.out, id, Answer::Err(format!("ypacapy-duckdb {VERSION} can't read this request: {e}")));
            }
        }
    }
    d.finish();
}

impl Driver {
    fn handle(&mut self, req: Request) {
        let id = req.id;
        let answer = |r: Result<Reply, String>| match r {
            Ok(r) => Answer::Ok(r),
            Err(e) => Answer::Err(e),
        };
        match req.op {
            Op::Hello => {
                let r = duckdb_version().map(|duckdb| Reply::Hello { protocol: PROTOCOL, driver: VERSION.into(), duckdb });
                send(&self.out, id, answer(r));
            }
            Op::Open { path, read_only, extensions } => {
                let r = self.open(&path, read_only, extensions);
                send(&self.out, id, answer(r));
            }
            Op::Session { schema, progress } => {
                let r = self.session(schema.as_deref(), progress);
                send(&self.out, id, answer(r));
            }
            Op::Read { sql, params } => {
                let c = match self.db().and_then(|db| db.try_clone().map_err(text)) {
                    Ok(c) => c,
                    Err(e) => return send(&self.out, id, Answer::Err(e)),
                };
                let out = self.out.clone();
                self.prune();
                self.threads.push(std::thread::spawn(move || {
                    let r = guarded(|| read(&c, &sql, &params));
                    drop(c);
                    send(&out, id, answer(r));
                }));
            }
            // nothing running there: nothing to stop. A Cancel can cross a Close on the way.
            Op::Interrupt { sid } => {
                if let Some(s) = self.sessions.get(&sid) {
                    s.interrupt.interrupt();
                }
                send(&self.out, id, Answer::Ok(Reply::Done));
            }
            Op::Progress { sid } => {
                let r = match self.sessions.get(&sid) {
                    Some(s) => {
                        let p = s.progress.query_progress();
                        Ok(Reply::Progress { percent: p.percentage(), rows: p.rows_processed(), total: p.total_rows_to_process() })
                    }
                    None => Err(no_session(sid)),
                };
                send(&self.out, id, answer(r));
            }
            // the worker answers it once what came before is done, and ends
            Op::Close { sid } => match self.sessions.remove(&sid) {
                Some(s) => {
                    if s.jobs.send((id, Op::Close { sid })).is_err() {
                        send(&self.out, id, Answer::Ok(Reply::Done));
                    }
                    self.prune();
                    self.threads.push(s.worker);
                }
                None => send(&self.out, id, Answer::Err(no_session(sid))),
            },
            op @ (Op::Query { .. } | Op::Execute { .. } | Op::Batch { .. }) => {
                let sid = match &op {
                    Op::Query { sid, .. } | Op::Execute { sid, .. } | Op::Batch { sid, .. } => *sid,
                    _ => unreachable!(),
                };
                let sent = match self.sessions.get(&sid) {
                    Some(s) => s.jobs.send((id, op)).map_err(|_| format!("Session {sid} is gone: its thread stopped.")),
                    None => Err(no_session(sid)),
                };
                if let Err(e) = sent {
                    send(&self.out, id, Answer::Err(e));
                }
            }
        }
    }

    fn db(&self) -> Result<&Connection, String> {
        self.db.as_ref().ok_or_else(|| "No database open yet: Open comes first.".to_string())
    }

    /// The process's one database. A file that isn't there is made (read-write); refusing that is the app's call.
    fn open(&mut self, path: &str, read_only: bool, extensions: bool) -> Result<Reply, String> {
        if self.db.is_some() {
            return Err("This driver already has a database open: one file per driver.".into());
        }
        let mode = if read_only { AccessMode::ReadOnly } else { AccessMode::ReadWrite };
        let config = Config::default().access_mode(mode).and_then(|c| c.enable_autoload_extension(extensions)).map_err(text)?;
        self.db = Some(Connection::open_with_flags(path, config).map_err(text)?);
        Ok(Reply::Done)
    }

    /// A connection of its own, in `schema`, with its worker started
    fn session(&mut self, schema: Option<&str>, progress: bool) -> Result<Reply, String> {
        let c = self.db()?.try_clone().map_err(text)?;
        if progress {
            c.set_query_progress_tracking(true).map_err(text)?;
        }
        if let Some(s) = schema.filter(|s| *s != "main") {
            c.execute_batch(&format!("set schema = '{}'", s.replace('\'', "''"))).map_err(text)?;
        }
        let (interrupt, progress) = (c.interrupt_handle(), c.progress_handle());
        let (jobs, queue) = channel::<(u64, Op)>();
        let out = self.out.clone();
        let worker = std::thread::spawn(move || {
            for (id, op) in queue {
                if let Op::Close { .. } = op {
                    // gone before the app hears so
                    drop(c);
                    send(&out, id, Answer::Ok(Reply::Done));
                    return;
                }
                let r = guarded(|| on_session(&c, op));
                send(
                    &out,
                    id,
                    match r {
                        Ok(r) => Answer::Ok(r),
                        Err(e) => Answer::Err(e),
                    },
                );
            }
        });
        self.last_sid += 1;
        self.sessions.insert(self.last_sid, Session { jobs, interrupt, progress, worker });
        Ok(Reply::Session { sid: self.last_sid })
    }

    /// Joined threads that are done, so a long session doesn't pile them up
    fn prune(&mut self) {
        let (done, running): (Vec<_>, Vec<_>) = std::mem::take(&mut self.threads).into_iter().partition(|t| t.is_finished());
        for t in done {
            let _ = t.join();
        }
        self.threads = running;
    }

    /// The app let go: stop what runs, let every worker drop its connection, then the database's own
    fn finish(mut self) {
        for (_, s) in self.sessions.drain() {
            s.interrupt.interrupt();
            // the queue's end ends the worker, after the statement the interrupt stops
            drop(s.jobs);
            self.threads.push(s.worker);
        }
        for t in self.threads.drain(..) {
            let _ = t.join();
        }
        drop(self.db.take());
    }
}

fn no_session(sid: u64) -> String {
    format!("No session {sid} in this driver.")
}

/// A panic answered as an error, so one bad statement doesn't take the session down. (The release build aborts on
/// panic, as the app does: there the process ends and the app sees the driver crash.)
fn guarded(f: impl FnOnce() -> Result<Reply, String>) -> Result<Reply, String> {
    catch_unwind(AssertUnwindSafe(f)).unwrap_or_else(|p| {
        let what = p.downcast_ref::<&str>().map(|s| s.to_string()).or_else(|| p.downcast_ref::<String>().cloned()).unwrap_or_default();
        eprintln!("ypacapy-duckdb: panicked: {what}");
        Err(format!("The DuckDB driver hit a bug: {what}"))
    })
}

fn on_session(c: &Connection, op: Op) -> Result<Reply, String> {
    match op {
        Op::Query { sql, cap, .. } => query(c, &sql, cap),
        Op::Execute { sql, .. } => c.execute(&sql, []).map(|n| Reply::Changed { n: n as u64 }).map_err(text),
        Op::Batch { sql, .. } => c.execute_batch(&sql).map(|_| Reply::Done).map_err(text),
        _ => Err("Not a session's request.".into()),
    }
}

/// A catalog read: every row as text, nothing capped, $1, $2 … bound in order
fn read(c: &Connection, sql: &str, params: &[String]) -> Result<Reply, String> {
    let mut st = c.prepare(sql).map_err(text)?;
    let stream = st.stream_arrow(duckdb::params_from_iter(params.iter())).map_err(text)?;
    let mut rows = vec![];
    for b in stream {
        values::rows_into(&b.map_err(text)?, usize::MAX, &mut rows);
    }
    Ok(Reply::Rows { rows })
}

/// One statement, read to its end or to `cap` rows: its columns with DuckDB's types, and whether rows were left over
fn query(c: &Connection, sql: &str, cap: usize) -> Result<Reply, String> {
    let mut st = c.prepare(sql).map_err(text)?;
    let types: Vec<String> = (0..st.column_count()).map(|i| values::type_name(&st.column_logical_type(i))).collect();
    let stream = st.stream_arrow([]).map_err(text)?;
    let schema = stream.get_schema();
    let columns: Vec<Column> = schema.fields().iter().zip(&types).map(|(f, t)| Column { name: f.name().clone(), ty: t.clone() }).collect();
    let (mut rows, mut truncated) = (vec![], false);
    for b in stream {
        let b = b.map_err(text)?;
        if rows.len() >= cap {
            if b.num_rows() > 0 {
                truncated = true;
                break;
            }
            continue;
        }
        let room = cap - rows.len();
        values::rows_into(&b, room, &mut rows);
        if b.num_rows() > room {
            truncated = true;
            break;
        }
    }
    Ok(Reply::Table { columns, rows, truncated })
}

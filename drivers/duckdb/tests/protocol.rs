//! The helper as the app sees it: the real ypacapy-duckdb binary, spoken to over its stdin and stdout one JSON line
//! at a time. Every file lives in a temp folder of its own, removed afterwards. `cargo test --manifest-path
//! drivers/duckdb/Cargo.toml`

use std::io::{BufRead, BufReader, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, Command, Stdio};
use std::sync::mpsc::{channel, Receiver};
use std::time::{Duration, Instant};

use ypacapy_duckdb_proto::{Answer, Job, Op, Reply, Request, Response, PROTOCOL};

const BIN: &str = env!("CARGO_BIN_EXE_ypacapy-duckdb");

/// How long any one answer may take before the test calls it hung
const WAIT: Duration = Duration::from_secs(30);

/// A folder of its own under the system's temp folder, empty, removed again when dropped
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let p = std::env::temp_dir().join(format!("ypacapy-duckdb-helper-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        Scratch(p)
    }
    fn file(&self, name: &str) -> String {
        self.0.join(name).display().to_string()
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

/// One helper process: requests go in on stdin, a thread reads its answers off stdout as they come
struct Helper {
    child: Child,
    stdin: Option<ChildStdin>,
    answers: Receiver<Response>,
    /// answers read while waiting for another id
    early: Vec<Response>,
    next: u64,
}

impl Helper {
    fn start() -> Self {
        let mut child = Command::new(BIN).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::inherit()).spawn().expect("start ypacapy-duckdb");
        let stdin = child.stdin.take();
        let out = BufReader::new(child.stdout.take().unwrap());
        let (tx, answers) = channel();
        std::thread::spawn(move || {
            for line in out.lines() {
                let Ok(line) = line else { break };
                if line.trim().is_empty() {
                    continue;
                }
                let r: Response = serde_json::from_str(&line).unwrap_or_else(|e| panic!("not a Response: {e}: {line}"));
                if tx.send(r).is_err() {
                    break;
                }
            }
        });
        Helper { child, stdin, answers, early: vec![], next: 1 }
    }

    /// Sends one request and returns its id, without waiting for the answer
    fn send(&mut self, op: Op) -> u64 {
        let id = self.next;
        self.next += 1;
        let mut line = serde_json::to_string(&Request { id, op }).unwrap();
        line.push('\n');
        let w = self.stdin.as_mut().expect("stdin still open");
        w.write_all(line.as_bytes()).unwrap();
        w.flush().unwrap();
        id
    }

    /// The answer to request `id`, whatever order the answers come in
    fn wait(&mut self, id: u64) -> Answer {
        if let Some(i) = self.early.iter().position(|r| r.id == id) {
            return self.early.remove(i).answer;
        }
        let t0 = Instant::now();
        loop {
            let left = WAIT.checked_sub(t0.elapsed()).unwrap_or_else(|| panic!("no answer to {id} in {WAIT:?}"));
            let r = self.answers.recv_timeout(left).unwrap_or_else(|e| panic!("no answer to {id}: {e}"));
            if r.id == id {
                return r.answer;
            }
            self.early.push(r);
        }
    }

    fn call(&mut self, op: Op) -> Answer {
        let id = self.send(op);
        self.wait(id)
    }

    /// The reply, or the test fails with the helper's error
    fn ok(&mut self, op: Op) -> Reply {
        match self.call(op) {
            Answer::Ok(r) => r,
            Answer::Err(e) => panic!("helper said: {e}"),
        }
    }

    fn err(&mut self, op: Op) -> String {
        match self.call(op) {
            Answer::Err(e) => e,
            Answer::Ok(r) => panic!("expected an error, got {r:?}"),
        }
    }

    fn open(&mut self, path: &str, read_only: bool) {
        assert!(matches!(self.ok(Op::Open { path: path.into(), read_only, extensions: false }), Reply::Done));
    }

    fn session(&mut self) -> u64 {
        let Reply::Session { sid } = self.ok(Op::Session { schema: None, progress: false }) else { panic!("not a Session") };
        sid
    }

    /// Closes stdin and waits for the process to exit, up to WAIT
    fn finish(mut self) -> std::process::ExitStatus {
        drop(self.stdin.take());
        let t0 = Instant::now();
        loop {
            if let Some(s) = self.child.try_wait().unwrap() {
                return s;
            }
            if t0.elapsed() > WAIT {
                let _ = self.child.kill();
                panic!("the helper didn't exit after stdin closed");
            }
            std::thread::sleep(Duration::from_millis(20));
        }
    }
}

impl Drop for Helper {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// rows as the protocol sends them: a NULL is None
type Rows = Vec<Vec<Option<String>>>;

fn table(r: Reply) -> (Vec<(String, String)>, Rows, bool) {
    let Reply::Table { columns, rows, truncated } = r else { panic!("not a Table: {r:?}") };
    (columns.into_iter().map(|c| (c.name, c.ty)).collect(), rows, truncated)
}

fn rows(r: Reply) -> Rows {
    let Reply::Rows { rows } = r else { panic!("not Rows: {r:?}") };
    rows
}

fn s(v: &str) -> Option<String> {
    Some(v.to_string())
}

/// `--version` prints one JSON line the app reads before it ever starts a session: the protocol, the driver's
/// version and DuckDB's
#[test]
fn version_is_json() {
    let out = Command::new(BIN).arg("--version").output().unwrap();
    assert!(out.status.success(), "{out:?}");
    let v: serde_json::Value = serde_json::from_slice(&out.stdout).unwrap_or_else(|e| panic!("{e}: {}", String::from_utf8_lossy(&out.stdout)));
    assert_eq!(v["protocol"], PROTOCOL);
    assert_eq!(v["driver"], ypacapy_duckdb::VERSION, "its id, the hash of its source");
    assert!(v["duckdb"].as_str().is_some_and(|d| !d.is_empty()), "{v}");
}

/// Hello names the protocol the app checks against, before anything is opened
#[test]
fn hello_says_protocol_one() {
    let mut h = Helper::start();
    let Reply::Hello { protocol, driver, duckdb } = h.ok(Op::Hello) else { panic!("not a Hello") };
    assert_eq!(protocol, 1);
    assert_eq!(protocol, PROTOCOL);
    assert_eq!(driver, ypacapy_duckdb::VERSION);
    assert!(!duckdb.is_empty());
    assert!(h.finish().success());
}

/// A file opened read-write and made, a batch, a query with DuckDB's types as text, the cap, an Execute's count,
/// a catalog Read with $1, and a session's own schema
#[test]
fn open_query_and_types() {
    let dir = Scratch::new("types");
    let path = dir.file("funnels.duckdb");
    let mut h = Helper::start();
    h.ok(Op::Hello);
    h.open(&path, false);
    assert!(Path::new(&path).exists(), "Open read-write made the file");
    let sid = h.session();

    assert!(matches!(
        h.ok(Op::On {
            sid,
            job: Job::Batch {
                sql: "create table t (id integer primary key, s varchar, l varchar[], st struct(a int, b varchar), d decimal(38,2), tz timestamptz);\n\
                      insert into t values (1, 'x', ['a', 'b'], {'a': 1, 'b': 'q'}, 1.5, '2026-12-05 14:02:11+07'), (2, null, [], null, null, null);\n\
                      create schema staging;\n\
                      create table staging.s (n integer);\n\
                      insert into staging.s values (7)"
                    .into()
            }
        }),
        Reply::Done
    ));

    let (cols, r, truncated) = table(h.ok(Op::On { sid, job: Job::Query { sql: "select * from t order by id".into(), cap: 100 } }));
    let types: Vec<&str> = cols.iter().map(|(_, t)| t.as_str()).collect();
    assert_eq!(types, ["integer", "varchar", "varchar[]", "struct(a integer, b varchar)", "decimal(38,2)", "timestamp with time zone"]);
    assert_eq!(cols[0].0, "id");
    assert_eq!(r[0], [s("1"), s("x"), s("[a, b]"), s("{a: 1, b: q}"), s("1.50"), s("2026-12-05 07:02:11+00:00")]);
    assert_eq!(r[1], [s("2"), None, s("[]"), None, None, None]);
    assert!(!truncated);

    // a sum is a hugeint, every digit kept
    let (cols, r, _) =
        table(h.ok(Op::On {
            sid,
            job: Job::Query { sql: "select sum(id) as n, 170141183460469231731687303715884105727::hugeint as big from t".into(), cap: 100 },
        }));
    assert_eq!(cols, [("n".to_string(), "hugeint".to_string()), ("big".to_string(), "hugeint".to_string())]);
    assert_eq!(r, [vec![s("3"), s("170141183460469231731687303715884105727")]]);

    // the cap: rows past it never come over, and the table says so
    let (_, r, truncated) = table(h.ok(Op::On { sid, job: Job::Query { sql: "select * from range(10)".into(), cap: 3 } }));
    assert_eq!((r.len(), truncated), (3, true));
    let (_, r, truncated) = table(h.ok(Op::On { sid, job: Job::Query { sql: "select * from range(3)".into(), cap: 3 } }));
    assert_eq!((r.len(), truncated), (3, false));

    // Execute counts what it changed
    let Reply::Changed { n } = h.ok(Op::On { sid, job: Job::Execute { sql: "update t set s = 'y'".into() } }) else { panic!("not Changed") };
    assert_eq!(n, 2);
    let Reply::Changed { n } = h.ok(Op::On { sid, job: Job::Execute { sql: "delete from t where id = 99".into() } }) else { panic!("not Changed") };
    assert_eq!(n, 0);

    // Read: the catalog, its $1 bound, rows as text
    let r =
        rows(h.ok(Op::Read { sql: "select table_name from duckdb_tables() where schema_name = $1 order by table_name".into(), params: vec!["main".into()] }));
    assert_eq!(r, [vec![s("t")]]);
    let r = rows(h.ok(Op::Read { sql: "select s from t where id = $1::integer".into(), params: vec!["1".into()] }));
    assert_eq!(r, [vec![s("y")]]);

    // an error is DuckDB's words, and the session carries on
    let e = h.err(Op::On { sid, job: Job::Query { sql: "select * from nope".into(), cap: 10 } });
    assert!(e.contains("nope"), "{e}");
    let (_, r, _) = table(h.ok(Op::On { sid, job: Job::Query { sql: "select 1".into(), cap: 10 } }));
    assert_eq!(r, [vec![s("1")]]);

    // a session opened on a schema reads its tables unqualified
    let Reply::Session { sid: sid2 } = h.ok(Op::Session { schema: Some("staging".into()), progress: false }) else { panic!() };
    let (_, r, _) = table(h.ok(Op::On { sid: sid2, job: Job::Query { sql: "select n from s".into(), cap: 10 } }));
    assert_eq!(r, [vec![s("7")]]);
    assert!(matches!(h.ok(Op::On { sid: sid2, job: Job::Close }), Reply::Done));
    assert!(matches!(h.ok(Op::On { sid, job: Job::Close }), Reply::Done));

    assert!(h.finish().success());
    drop(dir);
}

/// Read only never makes a file: one that isn't there is an error, and nothing is left behind
#[test]
fn read_only_on_a_missing_file_errors() {
    let dir = Scratch::new("ro");
    let path = dir.file("nothing.duckdb");
    let mut h = Helper::start();
    let e = h.err(Op::Open { path: path.clone(), read_only: true, extensions: false });
    assert!(!e.is_empty());
    assert!(!Path::new(&path).exists());
    drop(h);
    drop(dir);
}

/// Read only on a file that's there: reads go, writes are DuckDB's read-only error
#[test]
fn read_only_refuses_writes() {
    let dir = Scratch::new("ro-write");
    let path = dir.file("f.duckdb");
    {
        let mut h = Helper::start();
        h.open(&path, false);
        let sid = h.session();
        h.ok(Op::On { sid, job: Job::Batch { sql: "create table t (n integer); insert into t values (1)".into() } });
        assert!(h.finish().success());
    }
    let mut h = Helper::start();
    h.open(&path, true);
    let sid = h.session();
    let (_, r, _) = table(h.ok(Op::On { sid, job: Job::Query { sql: "select count(*) from t".into(), cap: 10 } }));
    assert_eq!(r, [vec![s("1")]]);
    let e = h.err(Op::On { sid, job: Job::Execute { sql: "insert into t values (2)".into() } });
    assert!(e.contains("read-only"), "{e}");
    drop(h);
    drop(dir);
}

/// Interrupt reaches a query that's running: stdin is still read while it runs, and the query ends in DuckDB's
/// interrupted error
#[test]
fn interrupt_stops_a_running_query() {
    let dir = Scratch::new("interrupt");
    let path = dir.file("slow.duckdb");
    let mut h = Helper::start();
    h.open(&path, false);
    let sid = h.session();
    let t0 = Instant::now();
    let q = h.send(Op::On { sid, job: Job::Query { sql: "select count(*) from range(10000000000)".into(), cap: 10 } });
    std::thread::sleep(Duration::from_millis(300));
    let i = h.send(Op::Interrupt { sid });
    assert!(matches!(h.wait(i), Answer::Ok(Reply::Done)));
    let Answer::Err(e) = h.wait(q) else { panic!("the query finished instead of stopping") };
    assert!(e.to_lowercase().contains("interrupt"), "{e}");
    assert!(t0.elapsed() < Duration::from_secs(10), "{:?}", t0.elapsed());
    // the session is still good afterwards
    let (_, r, _) = table(h.ok(Op::On { sid, job: Job::Query { sql: "select 42".into(), cap: 10 } }));
    assert_eq!(r, [vec![s("42")]]);
    assert!(h.finish().success());
    drop(dir);
}

/// Progress is answered while the session's query runs, with DuckDB's own estimate
#[test]
fn progress_answers_while_a_query_runs() {
    let dir = Scratch::new("progress");
    let path = dir.file("p.duckdb");
    let mut h = Helper::start();
    h.open(&path, false);
    let Reply::Session { sid } = h.ok(Op::Session { schema: None, progress: true }) else { panic!() };
    let q = h.send(Op::On { sid, job: Job::Query { sql: "select count(*) from range(10000000000)".into(), cap: 10 } });
    std::thread::sleep(Duration::from_millis(300));
    let t0 = Instant::now();
    let p = h.send(Op::Progress { sid });
    let Answer::Ok(Reply::Progress { percent, .. }) = h.wait(p) else { panic!("not a Progress") };
    assert!(t0.elapsed() < Duration::from_secs(5), "Progress waited for the query: {:?}", t0.elapsed());
    if let Some(p) = percent {
        assert!((0.0..=100.0).contains(&p), "{p}");
    }
    h.send(Op::Interrupt { sid });
    assert!(matches!(h.wait(q), Answer::Err(_)));
    drop(h);
    drop(dir);
}

/// The app going away closes stdin: the helper closes the file and exits 0, leaving no lock behind
#[test]
fn eof_on_stdin_exits_zero() {
    let dir = Scratch::new("eof");
    let path = dir.file("e.duckdb");
    let mut h = Helper::start();
    h.open(&path, false);
    let sid = h.session();
    h.ok(Op::On { sid, job: Job::Batch { sql: "create table t (n integer); insert into t values (5)".into() } });
    let status = h.finish();
    assert_eq!(status.code(), Some(0), "{status:?}");
    // the write lock went with it: another helper opens the file read-write and sees the row
    let mut again = Helper::start();
    again.open(&path, false);
    let sid = again.session();
    let (_, r, _) = table(again.ok(Op::On { sid, job: Job::Query { sql: "select n from t".into(), cap: 10 } }));
    assert_eq!(r, [vec![s("5")]]);
    assert!(again.finish().success());
    drop(dir);
}

/// A bare EOF before anything was asked is a clean exit too
#[test]
fn eof_right_away_exits_zero() {
    let h = Helper::start();
    assert_eq!(h.finish().code(), Some(0));
}

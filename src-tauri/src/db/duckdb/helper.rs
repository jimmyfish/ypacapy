//! The helper process and the messages to it: one request a line on its stdin, one answer a line on its stdout
//! (ypacapy_duckdb_proto), its stderr's last lines and its exit watched. Callers get typed answers: a catalog read's
//! rows, a session's tables and counts, never a Reply to match.

use std::collections::{HashMap, VecDeque};
use std::path::Path;
use std::process::{ExitStatus, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex as StdMutex, MutexGuard, PoisonError};

use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, ChildStderr, ChildStdout, Command};
use tokio::sync::{mpsc, oneshot, watch};
use ypacapy_duckdb_proto::{self as proto, Job, Op, Reply};

use super::*;

/// How every error of a helper that quit starts: "The DuckDB driver quit: signal 11 (SIGSEGV)"
pub const DUCKDB_QUIT: &str = "The DuckDB driver quit";

/// The helper installed speaks another version of the messages than this ypacapy
const DUCKDB_OUTDATED: &str = "The DuckDB driver is out of date.";

/// How many of the helper's last stderr lines a crash's message keeps: what it said on its way out
const STDERR_KEEP: usize = 5;

fn lock<T>(m: &StdMutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(PoisonError::into_inner)
}

/// What the helper owes answers to, by request id. `gone`: it quit, in words; every call after fails with them.
#[derive(Default)]
struct Waiting {
    calls: HashMap<u64, oneshot::Sender<proto::Answer>>,
    gone: Option<String>,
}

/// One helper, the database open in it shared by every connection on its file
pub(in crate::db) struct Db {
    /// lines to its stdin, written in order by a task of their own, so a call dropped halfway never leaves half a line.
    /// Dropped with the last connection: its stdin closes and it exits.
    lines: mpsc::UnboundedSender<String>,
    waiting: Arc<StdMutex<Waiting>>,
    next: AtomicU64,
    /// kills it (stop_all)
    kill: StdMutex<Option<oneshot::Sender<()>>>,
    /// true once it exited (its sender dropped: the runtime that watched it is gone, which counts too)
    pub(super) exited: watch::Receiver<bool>,
    pub(super) read_only: bool,
}

/// The helper answered with something its request doesn't answer with
fn unexpected() -> String {
    "The DuckDB driver gave an answer ypacapy didn't expect.".into()
}

impl Db {
    /// The helper started and past its hello, nothing open in it yet; with DuckDB's version as it says it. Err: not
    /// installed (DUCKDB_MISSING, as the frontend matches it), out of date, or it wouldn't start.
    pub(super) async fn start(read_only: bool) -> Result<(Db, String), String> {
        let path = crate::drivers::duckdb_path()?;
        let child = Command::new(&path)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .map_err(|e| format!("Couldn't start the DuckDB driver: {e}"))?;
        let db = Db::wire(child, read_only)?;
        match db.call(Op::Hello).await {
            Ok(Reply::Hello { protocol, duckdb, .. }) if protocol == proto::PROTOCOL => Ok((db, duckdb)),
            Err(e) if e.starts_with(DUCKDB_QUIT) => Err(e),
            // another version, or one too old to know hello
            _ => Err(DUCKDB_OUTDATED.into()),
        }
    }

    /// A started helper wired up: its stdin from a task of its own, its answers, stderr and exit watched. The tests
    /// wire a fake helper of their own the same way.
    pub(super) fn wire(mut child: Child, read_only: bool) -> Result<Db, String> {
        let (Some(mut stdin), Some(stdout), Some(stderr)) = (child.stdin.take(), child.stdout.take(), child.stderr.take()) else {
            return Err("Couldn't start the DuckDB driver: no pipes to it".into());
        };
        let (lines, mut out) = mpsc::unbounded_channel::<String>();
        tokio::spawn(async move {
            while let Some(l) = out.recv().await {
                // a pipe that broke: it's going, and the watch below tells everyone why
                if stdin.write_all(l.as_bytes()).await.is_err() {
                    break;
                }
            }
        });
        let waiting = Arc::new(StdMutex::new(Waiting::default()));
        let (kill, killed) = oneshot::channel();
        let (done, exited) = watch::channel(false);
        tokio::spawn(watch_over(child, stdout, stderr, killed, waiting.clone(), done));
        Ok(Db { lines, waiting, next: AtomicU64::new(1), kill: StdMutex::new(Some(kill)), exited, read_only })
    }

    /// One request and its answer: DuckDB's error as its words; a helper that quit as DUCKDB_QUIT's
    pub(super) async fn call(&self, op: Op) -> Result<Reply, String> {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        {
            let mut w = lock(&self.waiting);
            if let Some(gone) = &w.gone {
                return Err(gone.clone());
            }
            w.calls.insert(id, tx);
        }
        match serde_json::to_string(&proto::Request { id, op }) {
            // not sent (its writer is gone): it's quitting, and the watch fails this call with why
            Ok(line) => drop(self.lines.send(line + "\n")),
            Err(e) => {
                lock(&self.waiting).calls.remove(&id);
                return Err(e.to_string());
            }
        }
        match rx.await {
            Ok(proto::Answer::Ok(r)) => Ok(r),
            Ok(proto::Answer::Err(e)) => Err(e),
            Err(_) => Err(lock(&self.waiting).gone.clone().unwrap_or_else(|| format!("{DUCKDB_QUIT}."))),
        }
    }

    /// A request whose answer nobody waits for (closing a session, an interrupt from a stop that can't wait)
    fn tell(&self, op: Op) {
        let id = self.next.fetch_add(1, Ordering::Relaxed);
        if let Ok(line) = serde_json::to_string(&proto::Request { id, op }) {
            let _ = self.lines.send(line + "\n");
        }
    }

    /// Still running: it hasn't quit
    pub(super) fn alive(&self) -> bool {
        lock(&self.waiting).gone.is_none() && !*self.exited.borrow() && self.exited.has_changed().is_ok()
    }

    pub(super) fn kill(&self) {
        if let Some(k) = lock(&self.kill).take() {
            let _ = k.send(());
        }
    }

    /// The file opened in the helper, `read_only` or not, extensions loading on their own or not
    pub(super) async fn open(&self, path: &Path, read_only: bool, extensions: bool) -> Result<(), String> {
        self.call(Op::Open { path: path.to_string_lossy().into_owned(), read_only, extensions }).await.map(|_| ())
    }

    /// A catalog read on a session of its own: rows as text, nothing capped
    pub(super) async fn read(&self, sql: &str, params: &[&str]) -> Result<TextRows, String> {
        match self.call(Op::Read { sql: sql.to_string(), params: params.iter().map(|p| p.to_string()).collect() }).await? {
            Reply::Rows { rows } => Ok(rows),
            _ => Err(unexpected()),
        }
    }

    /// A session of its own (a DuckDB connection in the helper), in `schema` if one is given, progress tracking on or
    /// off. It closes when dropped.
    pub(super) async fn session(self: &Arc<Self>, schema: Option<&str>, progress: bool) -> Result<Session, String> {
        match self.call(Op::Session { schema: schema.map(String::from), progress }).await? {
            Reply::Session { sid } => Ok(Session { db: self.clone(), sid }),
            _ => Err(unexpected()),
        }
    }
}

/// A session in the helper: a run's or a save's. Dropping it closes it, after what it still runs, in the helper's
/// order: a transaction left open rolls back.
pub(super) struct Session {
    db: Arc<Db>,
    sid: u64,
}

impl Session {
    async fn on(&self, job: Job) -> Result<Reply, String> {
        self.db.call(Op::On { sid: self.sid, job }).await
    }

    /// One statement, read to its end or to `cap` rows (the helper cuts it there): its columns, its rows as text, and
    /// whether it was cut
    pub(super) async fn query(&self, sql: &str, cap: usize) -> Result<(Vec<proto::Column>, TextRows, bool), String> {
        match self.on(Job::Query { sql: sql.to_string(), cap }).await? {
            Reply::Table { columns, rows, truncated } => Ok((columns, rows, truncated)),
            _ => Err(unexpected()),
        }
    }

    /// One statement: the rows it changed (0 for DDL)
    pub(super) async fn execute(&self, sql: &str) -> Result<u64, String> {
        match self.on(Job::Execute { sql: sql.to_string() }).await? {
            Reply::Changed { n } => Ok(n),
            _ => Err(unexpected()),
        }
    }

    /// Statements run as one batch, nothing read back (the tests' fixtures)
    #[cfg(test)]
    pub(super) async fn batch(&self, sql: &str) -> Result<(), String> {
        self.on(Job::Batch { sql: sql.to_string() }).await.map(|_| ())
    }

    /// DuckDB's progress estimate for the statement running: percent, rows processed, rows it expects to. None when
    /// it has none (nothing running, or no estimate yet), or the ask failed.
    pub(super) async fn progress(&self) -> Option<(f64, u64, u64)> {
        match self.db.call(Op::Progress { sid: self.sid }).await {
            Ok(Reply::Progress { percent: Some(percent), rows, total }) => Some((percent, rows, total)),
            _ => None,
        }
    }

    /// Stops the statement running, between chunks; nobody waits for the answer
    pub(super) fn interrupt(&self) {
        self.db.tell(Op::Interrupt { sid: self.sid });
    }
}

impl Drop for Session {
    fn drop(&mut self) {
        self.db.tell(Op::On { sid: self.sid, job: Job::Close });
    }
}

/// The helper's answers to whoever waits on them, its last stderr lines, and its exit: once it's gone, every call
/// waiting and every one after fails with DUCKDB_QUIT's words, and `done` says it exited
async fn watch_over(
    mut child: Child,
    stdout: ChildStdout,
    stderr: ChildStderr,
    killed: oneshot::Receiver<()>,
    waiting: Arc<StdMutex<Waiting>>,
    done: watch::Sender<bool>,
) {
    let reading = async {
        let mut lines = BufReader::new(stdout).lines();
        while let Ok(Some(line)) = lines.next_line().await {
            // an answer nobody waits for any more (a closed session's, a run that stopped) is let go
            if let Ok(r) = serde_json::from_str::<proto::Response>(&line) {
                if let Some(tx) = lock(&waiting).calls.remove(&r.id) {
                    let _ = tx.send(r.answer);
                }
            }
        }
    };
    let mut tail = VecDeque::new();
    let errors = async {
        let mut lines = BufReader::new(stderr).lines();
        while let Ok(Some(l)) = lines.next_line().await {
            if tail.len() == STDERR_KEEP {
                tail.pop_front();
            }
            tail.push_back(l);
        }
    };
    let exit = async {
        // a dropped kill (the helper let go of the normal way) never kills it
        let status = tokio::select! {
            s = child.wait() => Some(s),
            Ok(()) = killed => None,
        };
        match status {
            Some(s) => s,
            None => {
                let _ = child.start_kill();
                child.wait().await
            }
        }
    };
    let ((), (), status) = tokio::join!(reading, errors, exit);
    let text = quit_words(status, &tail);
    {
        let mut w = lock(&waiting);
        for (_, tx) in w.calls.drain() {
            let _ = tx.send(proto::Answer::Err(text.clone()));
        }
        w.gone = Some(text);
    }
    let _ = done.send(true);
}

/// "The DuckDB driver quit: signal 11 (SIGSEGV)", and what it said on stderr last
pub(super) fn quit_words(status: std::io::Result<ExitStatus>, tail: &VecDeque<String>) -> String {
    let how = match status {
        Ok(s) => exit_words(s),
        Err(e) => e.to_string(),
    };
    let said: Vec<&str> = tail.iter().map(|l| l.trim()).filter(|l| !l.is_empty()).collect();
    if said.is_empty() {
        format!("{DUCKDB_QUIT}: {how}")
    } else {
        format!("{DUCKDB_QUIT}: {how}\n{}", said.join("\n"))
    }
}

/// "signal 11 (SIGSEGV)", "exit code 1"
fn exit_words(s: ExitStatus) -> String {
    #[cfg(unix)]
    {
        use std::os::unix::process::ExitStatusExt;
        if let Some(n) = s.signal() {
            return match signal_name(n) {
                Some(name) => format!("signal {n} ({name})"),
                None => format!("signal {n}"),
            };
        }
    }
    match s.code() {
        Some(c) => format!("exit code {c}"),
        None => s.to_string(),
    }
}

/// The signals a crash or a kill comes as
#[cfg(unix)]
fn signal_name(n: i32) -> Option<&'static str> {
    Some(match n {
        1 => "SIGHUP",
        2 => "SIGINT",
        3 => "SIGQUIT",
        4 => "SIGILL",
        5 => "SIGTRAP",
        6 => "SIGABRT",
        8 => "SIGFPE",
        9 => "SIGKILL",
        #[cfg(target_os = "macos")]
        10 => "SIGBUS",
        #[cfg(not(target_os = "macos"))]
        7 => "SIGBUS",
        11 => "SIGSEGV",
        13 => "SIGPIPE",
        15 => "SIGTERM",
        _ => return None,
    })
}

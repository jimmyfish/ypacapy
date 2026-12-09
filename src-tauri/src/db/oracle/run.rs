//! Oracle's console runs: the statements of a script in turn, as the guard cuts them (`guard::oracle_units`: at a /
//! alone on its line, and at ; outside PL/SQL), on a session of the run's own, committed at the end (Oracle commits
//! around each DDL on its own, so a script with DDL in it lands in pieces: see `work`); the row limit as fetch first
//! (offset … fetch next on later pages, after the query's own order by) where the guard puts it; DBMS_OUTPUT in
//! Messages after each piece of PL/SQL; Cancel and the statement timeout as `alter system cancel sql` from the control
//! session, or shutting the run's socket (its oracledb::Breaker) when that's refused.

use std::ops::Range;
use std::sync::atomic::{AtomicBool, Ordering};

use oracledb::{Connection, Metadata};

use super::output::{self, read_output};
use super::quoted::{drop_quotes_fix, quoted_at};
use super::*;
use crate::db::run_log::Outcome;
use crate::db::sql_run::{self, Failed, NoNextPage, Page, Ran};
use crate::guard::{oracle_fold, oracle_units, Classified, OraFlavor, OraUnit};

/// Why Next has no page after this one
const NO_ORDER: &str = "No order by, so there's no next page: without one, Oracle can hand back the rows in a different order each time";

/// Oracle's own line after an anonymous block, as SQL*Plus prints it
const BLOCK_DONE: &str = "PL/SQL procedure successfully completed.";

/// What a run gathered of Oracle's own, beside the shared part
#[derive(Default)]
pub(super) struct Own {
    /// the statement running (index into the run's statements)
    stmt: usize,
    /// ORA-00942 on a quoted name: the name as written, and whether the schema has it in upper case (None: not
    /// checked)
    quoted: Option<(String, Option<bool>)>,
    /// "service ERPPDB1, schema FINANCE": where it ran, for the outcome
    at: Option<String>,
    /// a statement changed rows since the last DDL (or since the start): a rollback undoes them
    changed: bool,
    /// a DDL statement ran, which committed what came before it
    ddl: bool,
}

type Gathered = sql_run::Gathered<Own>;

/// One statement of the run
#[derive(Clone, Debug)]
struct Stmt {
    /// as sent: the unit as written, with ypacapy's row limit when it took one; an EXEC line as the block it stands for
    text: String,
    /// where it sits in the run's text
    range: Range<usize>,
    flavor: OraFlavor,
    /// where `text` and the run's text line up: a byte of `text` and the byte of the run's text it is (the unit's
    /// start; an EXEC line's call, after the block's `begin `)
    map: (usize, usize),
}

impl Stmt {
    /// PL/SQL runs in it, which may write to DBMS_OUTPUT
    fn plsql(&self) -> bool {
        !matches!(self.flavor, OraFlavor::Sql | OraFlavor::Client)
    }

    /// One of SQL*Plus's own commands (SET SERVEROUTPUT ON, PROMPT, DEFINE …): the client's, never sent
    fn client(&self) -> bool {
        matches!(self.flavor, OraFlavor::Client)
    }

    /// It runs as an anonymous block: Oracle's line after it is BLOCK_DONE
    fn block(&self) -> bool {
        matches!(self.flavor, OraFlavor::Block | OraFlavor::Exec { .. })
    }

    /// Where Oracle stopped, as "line, column" of the run's text (1-based): `offset` is in characters of the statement
    /// as sent. None when Oracle didn't say (0).
    fn position(&self, text: &str, offset: usize) -> Option<(usize, usize)> {
        if offset == 0 {
            return None;
        }
        let in_sent = self.text.char_indices().nth(offset).map_or(self.text.len(), |(b, _)| b);
        let (sent, written) = self.map;
        let at = (written + in_sent.saturating_sub(sent)).clamp(self.range.start, self.range.end);
        let before = text.get(..at)?;
        let line = before.matches('\n').count() + 1;
        let col = before.rsplit('\n').next().unwrap_or("").chars().count() + 1;
        Some((line, col))
    }
}

/// The guard's units as the run's statements: each as written, except SQL*Plus's `exec p(1)` (or `execute`), which
/// runs as `begin p(1); end;`
fn statements_of(text: &str, units: &[OraUnit]) -> Vec<Stmt> {
    units
        .iter()
        .map(|u| {
            let st = Stmt { text: text[u.range.clone()].to_string(), range: u.range.clone(), flavor: u.flavor.clone(), map: (0, u.range.start) };
            match &u.flavor {
                OraFlavor::Exec { call: Some(call) } => {
                    let call_text = text[call.clone()].trim_end().trim_end_matches(';').trim_end();
                    Stmt { text: format!("begin {call_text}; end;"), map: ("begin ".len(), call.start), ..st }
                }
                _ => st,
            }
        })
        .collect()
}

/// The query with ypacapy's row limit after its own end (`end`: before a trailing semicolon and comments): ` fetch first
/// 20 rows only` on the first page, `offset 20 rows fetch next 20 rows only` on a later one
pub(super) fn limited(sql: &str, end: usize, rows: usize, offset: usize) -> String {
    let body = &sql[..end.min(sql.len())];
    if offset == 0 {
        format!("{body} fetch first {rows} rows only")
    } else {
        sql_run::offset_fetch(body, offset, rows)
    }
}

/// The row limit on Oracle, written into the unit the guard says takes it (`taker`, its `classified.end` in its own
/// text): the first page adds fetch first; a later page runs it again with offset … fetch next, only after the query's
/// own order by (without one: Err, there's no next page). A query with a limit of its own (fetch first, offset, rownum)
/// goes as written; so does a run of several queries.
fn plan_page(c: &Classified, taker: Option<usize>, units: &[OraUnit], stmts: &mut [Stmt], add_limit: bool, offset: usize, row_limit: usize) -> Result<Page, NoNextPage> {
    let (adds, mut notes) = sql_run::plan_limit(c, add_limit, offset as u64, row_limit, "fetch first", None);
    let (true, Some(i)) = (adds, taker) else { return Ok(Page { notes, ..Default::default() }) };
    let note = |text: String| Note::new(NoteKind::Note, text);
    let end = units[i].classified.end;
    let st = &mut stmts[i];
    let mut no_paging = None;
    if offset == 0 {
        st.text = limited(&st.text, end, row_limit, 0);
        notes.push(note(format!("No fetch first or offset of its own, so ypacapy added fetch first {row_limit} rows only.")));
        if !c.ordered {
            no_paging = Some(NO_ORDER.to_string());
        }
    } else if c.ordered {
        st.text = limited(&st.text, end, row_limit, offset);
        notes.push(note(sql_run::page_note(offset, row_limit, &format!("offset {offset} rows fetch next {row_limit} rows only, after your order by"))));
    } else {
        return Err(NoNextPage(NO_ORDER));
    }
    Ok(Page { adds: true, limit: Some(row_limit), no_paging, notes })
}

/// The split's note: "Split at / into 2 statements. A ; inside begin … end doesn't split."
fn split_note(units: &[OraUnit]) -> Option<String> {
    let n = units.len();
    if n < 2 {
        return None;
    }
    Some(if units.iter().any(|u| u.by_slash) {
        let blocks = if units.iter().any(|u| matches!(u.flavor, OraFlavor::Block | OraFlavor::Module)) { " A ; inside begin … end doesn't split." } else { "" };
        format!("Split at / into {n} statements.{blocks}")
    } else {
        format!("Split at ; into {n} statements.")
    })
}

// ---------- errors ----------

/// The error in Oracle's words (super::words), with the line and column of the run's text it stopped at. On ORA-00942
/// at a quoted name: the name and why, and the text without those quotes to run instead.
fn words(e: &OrErr, own: &Own, stmts: &[Stmt], text: &str) -> RunError {
    let mut out = super::words(e);
    let OrErr::Db { code, offset, .. } = e else { return out };
    if let Some((l, c)) = stmts.get(own.stmt).and_then(|s| s.position(text, *offset)) {
        out.says = out.says.map(|s| format!("{s}\nLine {l}, column {c}"));
    }
    if *code == 942 {
        if let Some((name, exists)) = &own.quoted {
            let up = name.to_uppercase();
            out.title = format!("There's no table called \"{name}\"");
            out.hint = Some(match exists {
                Some(true) => format!("Quoted names keep their case in Oracle, and this schema's table is {up}. Without the quotes, {name} means {up}."),
                _ => format!("Quoted names keep their case in Oracle, so \"{name}\" isn't {up}. Without the quotes, {name} means {up}."),
            });
            let fix = match stmts.get(own.stmt) {
                _ if stmts.len() == 1 => drop_quotes_fix(text),
                Some(st) => drop_quotes_fix(&text[st.range.clone()]).map(|f| format!("{}{f}{}", &text[..st.range.start], &text[st.range.end..])),
                None => None,
            };
            out.recover = fix.map(|command| Recover::Fix { command, label: "Drop the quotes and run".into() });
        }
    }
    out
}

// ---------- the run ----------

/// The query line's schema, when it isn't the one a session starts in: where the run moves its session, and where it
/// puts it back after
struct Move {
    to: String,
    back: String,
}

/// What the statements run with, on the blocking thread
struct Work {
    stmts: Vec<Stmt>,
    /// rows a result set keeps
    cap: usize,
    schema: Option<Move>,
    timeout_s: u64,
    /// a table tab's read: its first column is the hidden ROWID, which goes to the result set's rowids
    rowids: bool,
    /// a unit may change the session (ALTER SESSION, SET ROLE, any PL/SQL): it closes after the run, never reused
    state: bool,
}

/// The console's run: the guard, the statements in turn on a session of the run's own, the row limit, DBMS_OUTPUT,
/// Cancel and the timeout, history
pub async fn run(req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
    let schema = req.schema.clone().map(|s| s.trim().to_string()).filter(|s| !s.is_empty());
    let rowids = req.rowids;
    // the script cut once: the guard's reading and the run's statements come from the same units
    let units = oracle_units(&req.sql);
    if units.is_empty() {
        return Err("Nothing to run.".into());
    }
    let (c, taker) = oracle_fold(&units);
    let mut run = SqlRun::classified(req, Engine::Oracle, &conn, cx, c);
    let text = run.text.clone();
    let mut stmts = statements_of(&text, &units);
    let offset = run.rows.offset() as usize;
    let page = match plan_page(&run.c, taker, &units, &mut stmts, run.rows.adds(), offset, run.row_limit) {
        Ok(p) => p,
        Err(no_page) => return Ok(no_page.into()),
    };
    if let Some(ask) = run.ask(page.adds).await? {
        return Ok(RunOutcome::Ask(ask));
    }
    let Page { limit, no_paging, notes: page_notes, .. } = page;
    let limit_says = limit.map(|n| if offset == 0 { format!("fetch first {n}") } else { format!("offset {offset}") });
    // the console history shows what was sent when ypacapy changed it (the row limit, an EXEC as its block)
    // (SQL*Plus's own commands aren't sent at all)
    let changed = stmts.iter().any(|s| s.client() || s.text != text[s.range.clone()]);
    let sent = changed.then(|| stmts.iter().filter(|s| !s.client()).map(|s| s.text.as_str()).collect::<Vec<_>>().join("\n/\n"));
    let mut notes: Vec<Note> = split_note(&units).map(|n| Note::new(NoteKind::Note, n)).into_iter().collect();
    notes.extend(page_notes);
    let (cap, state, sending) = (limit.unwrap_or(HARD_CAP), units.iter().any(|u| u.state), stmts.clone());
    let open = cx.db.open::<OrOpen>(&conn, "");
    let run_on = async move |o: &OrOpen, r: &SqlRun<'_>, token: CancellationToken, g: &mut Gathered| {
        let schema = schema.filter(|s| *s != o.schema).map(|to| Move { to, back: o.schema.clone() });
        let w = Work { stmts: sending, cap, schema, timeout_s: r.timeout_s, rowids, state };
        run_on(o, r.conn, w, token, g).await
    };
    let then = |_: &Ran<Failed<OrErr>>, g: &mut Gathered| Finish { limit, no_paging, at: g.own.at.take(), limit_says, ..Default::default() };
    let word = |e: &OrErr, own: &Own| words(e, own, &stmts, &text);
    Ok(run.execute(sent.as_deref(), Gathered::new(notes), open, run_on, then, word).await)
}

/// "service ERPPDB1, schema FINANCE": where the run ran, beside the server
fn at_line(o: &OrOpen, schema: &str) -> Option<String> {
    let parts: Vec<String> = [("service", o.service.as_str()), ("schema", schema)].into_iter().filter(|(_, v)| !v.is_empty()).map(|(k, v)| format!("{k} {v}")).collect();
    (!parts.is_empty()).then(|| parts.join(", "))
}

/// How the statements stopped short
enum Halt {
    /// Oracle's error (or the driver's)
    Err(OrErr),
    /// ORA-01013: a cancel stopped it; or (`timeout`) the driver broke a call that waited past the statement timeout,
    /// which leaves the session in a state nobody knows
    Stopped { timeout: bool },
}

impl From<oracledb::Error> for Halt {
    fn from(e: oracledb::Error) -> Self {
        match OrErr::of(&e) {
            OrErr::Timeout => Halt::Stopped { timeout: true },
            OrErr::Db { code: 1013, .. } => Halt::Stopped { timeout: false },
            o => Halt::Err(o),
        }
    }
}

/// What the statements left when they ended: what they gathered, and how they ended
struct Job {
    g: Gathered,
    res: Result<(), Halt>,
}

/// The statements on a session of the run's own, off the async threads. Ok(None): done (also when they finished
/// before Cancel reached them); Ok(Some(stop)): Cancel or the timeout stopped them, `closed` when ypacapy shut the
/// session's socket to do it; Err(Stuck): Oracle refused the cancel and the socket couldn't be shut.
async fn run_on(o: &OrOpen, conn: &Conn, w: Work, token: CancellationToken, g: &mut Gathered) -> Ran<Failed<OrErr>> {
    g.own.at = at_line(o, w.schema.as_ref().map_or(&o.schema, |m| &m.to));
    // Cancel while it waits for a session: nothing ran
    let session = tokio::select! {
        s = o.session(conn) => Arc::new(s?),
        _ = token.cancelled() => return Ok(Some(Stop::new(Why::Cancel))),
    };
    let stop = Arc::new(AtomicBool::new(false));
    let timeout_s = w.timeout_s;
    let armed = timeout_s > 0;
    let taken = std::mem::replace(g, Gathered::new(vec![]));
    let job = tokio::task::spawn_blocking({
        let (s, stop) = (session.clone(), stop.clone());
        move || work(&s, &w, &stop, taken)
    });
    match stop_blocking(&o.sessions, &session, job, &stop, &token, timeout_s).await {
        Ok(Ok(Job { g: done, res })) => {
            *g = done;
            match res {
                Ok(()) => Ok(None),
                Err(Halt::Stopped { timeout }) => Ok(Some(Stop::new(if timeout { Why::Timeout } else { Why::Cancel }))),
                Err(Halt::Err(e)) => Err(Failed::Run(e)),
            }
        }
        Ok(Err(e)) => Err(Failed::Run(joined(e))),
        // back within STOP_WAIT: one that ran to its end (and committed) before the stop reached it is a normal finish
        Err((stop, how, Some(Ok(Job { g: done, res })))) => {
            *g = done;
            let stop = if how == Stopping::Shut { stop.closing() } else { stop };
            match res {
                Ok(()) => Ok(None),
                Err(Halt::Stopped { .. }) => Ok(Some(stop)),
                // the shut socket ends the call as a lost session
                Err(Halt::Err(e)) if how == Stopping::Shut && e.lost() => Ok(Some(stop)),
                Err(Halt::Err(e)) => Err(Failed::Run(e)),
            }
        }
        // not back in time: the session (spoiled by the interrupt) closes when its call comes back
        Err((stop, how, _)) => match how {
            Stopping::Shut => Ok(Some(stop.closing())),
            Stopping::Cancelled => Ok(Some(stop)),
            Stopping::Stuck => Err(Failed::Run(OrErr::Stuck(stuck_words(stop.timed_out(), armed)))),
        },
    }
}

/// What a stop that stopped nothing says. `armed`: the driver breaks the call itself, CALL_GRACE past the timeout.
fn stuck_words(timeout: bool, armed: bool) -> String {
    let what = if timeout { "The statement timeout passed" } else { "You cancelled" };
    let until = if armed {
        format!("the driver gives up on the call {} s past the statement timeout", CALL_GRACE.as_secs())
    } else {
        "the statement runs on the server until it ends".to_string()
    };
    format!("{what}, but Oracle refused alter system cancel sql and ypacapy couldn't close the query's connection, so {until}. Its session closes then, which rolls back what the run wrote.")
}

/// Before the first statement: the run's call timeout in place of the idle one (CALL_GRACE past the statement
/// timeout; none without one), and the query line's schema. Blocking.
fn setup(c: &Connection, w: &Work) -> Result<(), oracledb::Error> {
    c.set_call_timeout(call_wait(w.timeout_s))?;
    if let Some(m) = &w.schema {
        c.execute(&format!("alter session set current_schema = {}", quote_ident(Engine::Oracle, &m.to)), &[])?;
    }
    Ok(())
}

/// After the last statement, on a session the run didn't change: the idle call timeout again, and back in the schema
/// it starts in when the run moved it. Blocking.
fn tidy(c: &Connection, w: &Work) -> Result<(), oracledb::Error> {
    c.set_call_timeout(Some(IDLE_CALL))?;
    if let Some(m) = &w.schema {
        c.execute(&format!("alter session set current_schema = {}", quote_ident(Engine::Oracle, &m.back)), &[])?;
    }
    Ok(())
}

/// The statements in turn, until one fails or `stop` is set, on `s`; then the run's commit, or its rollback. A session
/// that can't be trusted after, or that the run may have changed, is spoiled (it closes instead of going back).
/// Blocking.
fn work(s: &Leased, w: &Work, stop: &AtomicBool, mut g: Gathered) -> Job {
    let c = &s.conn;
    let mut output = false;
    let res = setup(c, w).map_err(Halt::from).and_then(|()| statements(c, w, stop, &mut g, &mut output));
    // what the run wrote since its last DDL lands here, or not at all: Oracle commits around each DDL on its own, so
    // what ran before one already stayed
    let res = res.and_then(|()| c.commit().map_err(Halt::from));
    match &res {
        Ok(()) => {}
        Err(Halt::Err(e)) if e.lost() => s.spoil(),
        Err(Halt::Stopped { timeout: true }) => s.spoil(),
        Err(_) => {
            if c.rollback().is_err() {
                s.spoil();
            } else if g.own.changed {
                let text = if g.own.ddl {
                    "Rolled back: the rows changed after the last DDL didn't stay. Oracle committed what came before the DDL on its own."
                } else {
                    "Rolled back: the rows changed above didn't stay."
                };
                g.notes.push(Note::new(NoteKind::Note, text));
            }
        }
    }
    // ALTER SESSION, SET ROLE, a package's state, DBMS_OUTPUT left on: nothing of it reaches another run
    if w.state || output {
        s.spoil();
    }
    if s.kept() && tidy(c, w).is_err() {
        s.spoil();
    }
    Job { g, res }
}

/// One statement's answer
enum Answer {
    /// the result set (a table tab's ROWIDs already taken out of its columns); `lobs`: its CLOB, NCLOB and BLOB
    /// columns (indexes into its columns); `cut`: a LOB cell had more than 1 MB, and shows its first 1 MB
    Rows { set: ResultSet, lobs: Vec<usize>, cut: bool },
    /// rows a DML statement changed
    Count(u64),
    /// an anonymous block ran
    Block,
    /// DDL (`ddl`: it committed what came before it), alter session, call …
    Done { ddl: bool },
}

/// Each statement in turn: what it gave to `g.col`, its lines to `g.notes`. DBMS_OUTPUT goes on before the first piece
/// of PL/SQL and is read back after each. Blocking.
fn statements(c: &Connection, w: &Work, stop: &AtomicBool, g: &mut Gathered, output: &mut bool) -> Result<(), Halt> {
    g.col.mark = console::start();
    let n = w.stmts.len();
    let mut blocks = false;
    for (i, st) in w.stmts.iter().enumerate() {
        if stop.load(Ordering::SeqCst) {
            return Err(Halt::Stopped { timeout: false });
        }
        g.own.stmt = i;
        if n > 1 {
            g.notes.push(Note::new(NoteKind::Note, format!("Statement {} of {n}{}", i + 1, if matches!(st.flavor, OraFlavor::Block) { ": a PL/SQL block" } else { "" })));
        }
        if st.client() {
            g.notes.push(Note::new(NoteKind::Note, "That's SQL*Plus's own command, not Oracle's: ypacapy doesn't send it."));
            continue;
        }
        if st.plsql() && !*output {
            output::enable(c)?;
            *output = true;
        }
        let warned = c.last_warning().ok().flatten();
        let answer = match one(c, st, w, stop) {
            Ok(a) => a,
            Err(h) => {
                if let Halt::Err(e) = &h {
                    if e.code() == Some(942) {
                        g.own.quoted = quoted_at(&st.text, e.offset()).map(|q| {
                            let exists = exists_upper(c, q.owner.as_deref(), &q.name.to_uppercase());
                            (q.name, exists)
                        });
                    }
                    // what a failing block printed before it failed
                    if st.plsql() && !e.lost() {
                        let _ = read_output(c, &mut g.notes);
                    }
                }
                return Err(h);
            }
        };
        if st.plsql() {
            read_output(c, &mut g.notes)?;
        }
        let what = match answer {
            Answer::Rows { set, lobs, cut } => {
                lob_notes(&set, &lobs, cut, &mut g.notes);
                g.col.finish_set(set);
                continue;
            }
            Answer::Count(k) => {
                g.own.changed |= k > 0;
                g.notes.push(Note::new(NoteKind::Info, Outcome::Affected(k).message()));
                Outcome::Affected(k)
            }
            Answer::Block => {
                blocks = true;
                g.notes.push(Note::new(NoteKind::Info, BLOCK_DONE));
                Outcome::Done
            }
            Answer::Done { ddl } => {
                if ddl {
                    (g.own.changed, g.own.ddl) = (false, true);
                }
                g.notes.push(Note::new(NoteKind::Info, Outcome::Done.message()));
                Outcome::Done
            }
        };
        // a stored unit that didn't compile: Oracle creates it all the same and says so in a warning
        if let Some(w) = c.last_warning().ok().flatten().filter(|w| Some(w) != warned.as_ref()) {
            g.notes.push(Note::new(NoteKind::Err, format!("Warning: {}. user_errors says what didn't compile.", w.trim_end_matches('.'))));
        }
        g.col.finish(what);
    }
    if blocks {
        g.notes.push(Note::new(NoteKind::Note, "ypacapy turns DBMS_OUTPUT on for a run with PL/SQL in it and reads it back after each block."));
    }
    Ok(())
}

/// The LOB columns of a result set (`lobs`, indexes into its columns), and whether a cell was cut: "NOTE is a CLOB: a
/// cell reads up to 1 MB of it."
fn lob_notes(set: &ResultSet, lobs: &[usize], cut: bool, notes: &mut Vec<Note>) {
    for c in lobs.iter().filter_map(|&i| set.columns.get(i)) {
        notes.push(Note::new(NoteKind::Note, format!("{} is a {}: a cell reads up to 1 MB of it.", c.name, c.ty)));
    }
    if cut {
        notes.push(Note::new(NoteKind::Note, "Some cells hold more than 1 MB: the grid shows the first 1 MB of each, the rest stays on the server."));
    }
}

/// One statement, its rows read to the end or to the cap (one more tells whether there are more). A table tab's read
/// (`w.rowids`: the request says its first column is the hidden ROWID) has that column taken out: the rows' ROWIDs go
/// to the set's rowids, beside them. Blocking.
fn one(c: &Connection, st: &Stmt, w: &Work, stop: &AtomicBool) -> Result<Answer, Halt> {
    let cap = w.cap;
    let batch = (cap.saturating_add(1)).clamp(2, 1000) as u32;
    let mut s = c.statement(&st.text)?.fetch_lobs().prefetch_rows(batch).fetch_array_size(batch).build()?;
    if !s.is_query() {
        let (dml, ddl) = (s.is_dml(), s.is_ddl());
        let r = s.execute(&[])?;
        return Ok(if st.block() {
            Answer::Block
        } else if dml {
            Answer::Count(r.rows_affected())
        } else {
            Answer::Done { ddl }
        });
    }
    let mut cursor = s.query(&[])?;
    let cols: Vec<Metadata> = cursor.columns().to_vec();
    let rowid = w.rowids;
    if rowid && !cols.first().is_some_and(values::is_rowid) {
        return Err(Halt::Err(OrErr::Other("The table read asked for ROWIDs, but its first column isn't a ROWID.".into())));
    }
    let shown = if rowid { &cols[1..] } else { &cols[..] };
    let mut set = ResultSet { columns: shown.iter().map(|m| ColMeta::new(m.name(), values::type_name(m))).collect(), ..Default::default() };
    let lobs: Vec<usize> = shown.iter().enumerate().filter(|(_, m)| values::is_lob(m)).map(|(i, _)| i).collect();
    let mut ids = vec![];
    let mut cut = false;
    for row in &mut cursor {
        if stop.load(Ordering::SeqCst) {
            break;
        }
        let mut row = row?;
        if set.rows.len() >= cap {
            set.truncated = true;
            break;
        }
        let mut cells = values::row_cells(&mut row, &cols, &mut cut)?;
        if rowid {
            ids.push(cells.remove(0).unwrap_or_default());
        }
        set.rows.push(cells);
    }
    if rowid {
        set.rowids = Some(ids);
    }
    Ok(Answer::Rows { set, lobs, cut })
}

/// Whether the schema (`owner`, else the session's current one) has a table, view or synonym called `name`: one
/// catalog lookup by name that stops at the first match, after ORA-00942 on a quoted name. None when the lookup itself
/// fails. Blocking.
fn exists_upper(c: &Connection, owner: Option<&str>, name: &str) -> Option<bool> {
    let owner = owner.unwrap_or("").to_string();
    let name = name.to_string();
    let sql = "select 1 from all_objects where owner = nvl(:1, sys_context('userenv', 'current_schema')) and object_name = :2 \
               and object_type in ('TABLE', 'VIEW', 'SYNONYM', 'MATERIALIZED VIEW') and rownum = 1";
    let mut rows = c.query_named(sql, &[("1", &owner), ("2", &name)]).ok()?;
    match rows.next() {
        None => Some(false),
        Some(Ok(_)) => Some(true),
        Some(Err(_)) => None,
    }
}

/// "Oracle Database 19c Enterprise Edition (19.27.0.0.0)" as a run's outcome says it: "Oracle Database 19c, 19.27".
/// The edition and the patch digits are Test's to show; anything that doesn't read that way goes as it is
pub(super) fn short_server(full: &str) -> String {
    let Some((product, version)) = full.strip_suffix(')').and_then(|f| f.rsplit_once(" (")) else { return full.to_string() };
    let name = if product.starts_with("Oracle Database ") { product.split(' ').take(3).collect::<Vec<_>>().join(" ") } else { product.to_string() };
    let release = version.split('.').take(2).collect::<Vec<_>>().join(".");
    format!("{name}, {release}")
}

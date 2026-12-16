//! An Oracle connection's sessions: the ones runs, saves and catalog reads lease (db/idle.rs keeps the idle ones), the
//! control session Cancel sends `alter system cancel sql` from, and how a run's blocking calls stop.

use std::future::Future;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex as StdMutex;

use oracledb::{Breaker, Config, Connection};

use super::*;
use crate::db::idle::{Checkout, Idle, Lease, Permit};

/// One signed-in session as the idle store keeps it: the driver's connection, its SID and serial# (what `alter system
/// cancel sql` names), and its socket's breaker, which ends a call blocked on it from any thread
pub(in crate::db) struct Session {
    pub conn: Connection,
    /// SID, as v$session names it: 412
    pub sid: u64,
    /// serial#: 38117
    pub serial: u64,
    /// None only when the driver couldn't clone the socket: Cancel then has only `alter system cancel sql`
    breaker: Option<Breaker>,
}

/// A session leased for one run, save or catalog read: it goes back idle when the lease ends, or closes when it was
/// spoiled (cancelled, lost, cut off by the timeout, or the run may have changed it), holding its slot until it has
pub(in crate::db) type Leased = Lease<Session>;

impl Session {
    /// One session, signed in, with its SID, serial# and breaker; its calls give up after IDLE_CALL from here on.
    /// Blocking (see `dial` for the sign-in's bound).
    fn open(cfg: &Config) -> Result<Session, OrErr> {
        let conn = dial(cfg)?;
        // before any call: it may wait on the session's lock
        let breaker = conn.breaker();
        conn.set_call_timeout(Some(IDLE_CALL))?;
        let (sid, serial) = ids(&conn)?;
        Ok(Session { conn, sid, serial, breaker })
    }

    /// Shuts its socket, so the call waiting on it ends now (as a lost session). False when it has no breaker.
    pub(super) fn shut(&self) -> bool {
        self.breaker.as_ref().map(Breaker::shut).is_some()
    }
}

/// Sets a leased session's call timeout (None: none); one that won't take it is spoiled
fn call_timeout(s: &Leased, wait: Option<Duration>) {
    if s.conn.set_call_timeout(wait).is_err() {
        s.spoil();
    }
}

/// What a run, a save or a catalog read does with the session it leased, around its own calls
impl Lease<Session> {
    /// Its calls give up after `wait` (None: never) until the guard drops, then after IDLE_CALL again, if it's still
    /// kept (a spoiled one closes, and nothing waits on it). One that won't take either is spoiled. The driver only
    /// sets the timeout here: no call goes to Oracle.
    pub(super) fn calls_within(&self, wait: Option<Duration>) -> CallWait<'_> {
        call_timeout(self, wait);
        CallWait(self)
    }

    /// `r` as it came, the session spoiled when `r` says it's lost
    pub(super) fn spoil_lost<T>(&self, r: Result<T, OrErr>) -> Result<T, OrErr> {
        if matches!(&r, Err(e) if e.lost()) {
            self.spoil();
        }
        r
    }
}

/// A leased session's own call timeout, while it lives (Leased::calls_within)
pub(super) struct CallWait<'a>(&'a Leased);

impl Drop for CallWait<'_> {
    fn drop(&mut self) {
        if self.0.kept() {
            call_timeout(self.0, Some(IDLE_CALL));
        }
    }
}

/// A run's or a save's call timeout: CALL_GRACE past its statement timeout, none without one
pub(super) fn call_wait(timeout_s: u64) -> Option<Duration> {
    (timeout_s > 0).then(|| Duration::from_secs(timeout_s) + CALL_GRACE)
}

/// How Cancel (or the timeout) went at the statement running on a session
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Stopping {
    /// Oracle took `alter system cancel sql`: the statement ends with ORA-01013
    Cancelled,
    /// refused (or no answer in time, or taken but slow to stop), so ypacapy shut the session's socket: the call ends
    /// now, the session closes
    Shut,
    /// refused, and the socket couldn't be shut: the statement runs until it ends, then its session closes
    Stuck,
}

/// What the sessions of one connection share: how to sign one in, the idle ones and the leases, and the control
/// session
pub(super) struct Sessions {
    cfg: Config,
    /// how long a run waits for one of the LIVE sessions before it says they're all busy
    wait: Duration,
    pub(super) idle: Idle<Session>,
    /// Cancel's `alter system cancel sql`, and nothing else: locked for the call, on a blocking thread, so one Cancel
    /// waits for the other. None once it was lost (the next Cancel signs one in) or the connection closed.
    control: StdMutex<Option<Connection>>,
    /// the connection was closed: no control session is signed in again
    closed: AtomicBool,
}

impl Sessions {
    pub(super) fn new(cfg: Config, wait: Duration, control: Connection) -> Self {
        Sessions { cfg, wait, idle: Idle::new(LIVE, IDLE, STALE), control: StdMutex::new(Some(control)), closed: AtomicBool::new(false) }
    }

    /// A session of its own for one run, save or catalog read: once one of LIVE is free (waiting `wait` at most), an
    /// idle one that still answers, else a new one, with the error as it came (lost or not)
    pub(super) async fn session(&self) -> Result<Leased, Checkout<OrErr>> {
        // one idle past STALE answers a ping first, PING_WAIT at most (its IDLE_CALL ends the call about then too);
        // one that doesn't closes on its thread
        let answers = |s: Session| async move {
            let ping = tokio::task::spawn_blocking(move || s.conn.ping().is_ok().then_some(s));
            tokio::time::timeout(PING_WAIT, ping).await.ok()?.ok().flatten()
        };
        // a new one, given `wait` for all of its sign-in. One that signs in later closes on its thread, its slot held
        // until it has.
        let (cfg, wait) = (self.cfg.clone(), self.wait);
        let fresh = move |permit: Permit| async move {
            let open = tokio::task::spawn_blocking(move || (Session::open(&cfg), permit));
            match tokio::time::timeout(wait, open).await {
                Ok(Ok((Ok(s), permit))) => Ok((s, permit)),
                Ok(Ok((Err(e), _))) => Err(e),
                Ok(Err(e)) => Err(joined(e)),
                Err(_) => Err(OrErr::Timeout),
            }
        };
        self.idle.checkout(self.wait, answers, fresh).await
    }

    /// Every session staying out for the whole wait, in words (a checkout's Busy)
    pub(super) fn busy(&self) -> String {
        format!(
            "All {LIVE} of this connection's sessions stayed busy for {} s. A statement Oracle wouldn't cancel keeps its session until it ends.",
            self.wait.as_secs()
        )
    }

    /// The heartbeat under `permit`: `select 1 from dual` on an idle session; one that doesn't answer closes, and a
    /// new one is tried, to tell a stale session from a server that's gone. The one that answered goes back idle.
    /// Each call gives up after IDLE_CALL; the sessions close on their threads.
    pub(super) async fn beat(&self, permit: Permit) -> Result<(), OrErr> {
        let one = |c: &Connection| c.query_row("select 1 from dual", &[]).map(|_| ()).map_err(OrErr::from);
        let check = |s: Session| async move { tokio::task::spawn_blocking(move || one(&s.conn).is_ok().then_some(s)).await.ok().flatten() };
        let cfg = self.cfg.clone();
        let fresh = move |permit: Permit| async move {
            tokio::task::spawn_blocking(move || {
                let s = Session::open(&cfg)?;
                // one that doesn't answer closes here, then gives back its slot
                one(&s.conn)?;
                Ok((Some(s), permit))
            })
            .await
            .map_err(joined)?
        };
        self.idle.beat(permit, check, fresh).await
    }

    /// Closes the idle sessions and the control session; the leased ones close when they come back. A Cancel that has
    /// the control session meanwhile closes it when it's done.
    pub(super) fn close(&self) {
        self.closed.store(true, Ordering::SeqCst);
        self.idle.close();
        let control = self.control.try_lock().ok().and_then(|mut g| g.take());
        idle::drop_off(control);
    }

    /// Cancel: `alter system cancel sql 'SID, SERIAL'` on the control session, which stops the statement running in
    /// that session (ORA-01013 there) and leaves the session up. One kept from before that's lost (a server's idle
    /// limit, a firewall) is signed in again and the cancel sent once more. Err is Oracle's answer: ORA-01031 when the
    /// user may not, ORA-02065 before Oracle 18c. Blocking.
    pub(super) fn cancel_sql(&self, sid: u64, serial: u64) -> Result<(), String> {
        if sid == 0 || serial == 0 {
            return Err("There's no session to cancel.".into());
        }
        let sql = cancel_text(sid, serial);
        let send = |c: &Connection| c.execute(&sql, &[]).map(|_| ()).map_err(OrErr::from);
        let mut control = self.control.lock().unwrap_or_else(|e| e.into_inner());
        let (c, r) = match control.take() {
            Some(c) => match send(&c) {
                Err(e) if e.lost() => {
                    drop(c);
                    let c = self.control_dial().map_err(|e| e.to_string())?;
                    let r = send(&c);
                    (c, r)
                }
                r => (c, r),
            },
            None => {
                let c = self.control_dial().map_err(|e| e.to_string())?;
                let r = send(&c);
                (c, r)
            }
        };
        // kept for the next Cancel, unless it was lost or the connection closed meanwhile (dropping it closes it)
        if !matches!(&r, Err(e) if e.lost()) && !self.closed.load(Ordering::SeqCst) {
            *control = Some(c);
        }
        r.map_err(|e| e.to_string())
    }

    /// A control session, signed in now; its calls give up after CONTROL_WAIT. Blocking.
    fn control_dial(&self) -> Result<Connection, OrErr> {
        if self.closed.load(Ordering::SeqCst) {
            return Err(OrErr::Lost("The connection was closed.".into()));
        }
        let c = dial(&self.cfg)?;
        c.set_call_timeout(Some(CONTROL_WAIT))?;
        Ok(c)
    }

    /// Stops the statement running on `s` for Cancel or the timeout: `alter system cancel sql` from the control
    /// session, given CONTROL_WAIT; refused or not answered, its socket shut. In the console history as the cancel,
    /// with what happened. `s` is spoiled either way: a cancel may still be on its way to it.
    pub(super) async fn interrupt(self: &Arc<Self>, s: &Arc<Leased>) -> Stopping {
        s.spoil();
        let (sid, serial) = (s.sid, s.serial);
        let (sessions, held) = (self.clone(), s.clone());
        let call = async move {
            let cancel = tokio::task::spawn_blocking(move || sessions.cancel_sql(sid, serial));
            let refused = match tokio::time::timeout(CONTROL_WAIT, cancel).await {
                Ok(Ok(Ok(()))) => return Ok(()),
                Ok(Ok(Err(e))) => e,
                Ok(Err(e)) => format!("The Oracle driver stopped: {e}"),
                Err(_) => format!("Oracle didn't answer the cancel in {} s", CONTROL_WAIT.as_secs()),
            };
            Err((refused, held.shut()))
        };
        let said = console::sent(cancel_text(sid, serial)).flag(Flag::Cancel).run_with(call, |l, r| match r {
            Ok(()) => l,
            Err((e, true)) => l.err(format!("{}. ypacapy closed the query's connection instead.", e.trim_end_matches('.'))),
            Err((e, false)) => {
                l.err(format!("{}. ypacapy couldn't close the query's connection either: the statement runs until it ends.", e.trim_end_matches('.')))
            }
        });
        match console::again("Cancel", said).await {
            Ok(()) => Stopping::Cancelled,
            Err((_, true)) => Stopping::Shut,
            Err((_, false)) => Stopping::Stuck,
        }
    }
}

/// Closing the last handle closes what's left, as `close` does
impl Drop for Sessions {
    fn drop(&mut self) {
        self.close();
    }
}

/// A job on `s` (a run's statements on a blocking thread, a save's calls) against Cancel and the statement timeout
/// (sql_run::stop_blocking). Ok: it came back first. Err: the stop came first; `stop` is set (no statement starts after
/// it), the statement running gets `Sessions::interrupt`, and the job gets STOP_WAIT to come back: Err holds the stop,
/// how the interrupt went and what the job gave if it came back in time (one that came back Ok ran to its end: a normal
/// finish). When Oracle took the cancel but the job isn't back in time (a long rollback), the socket is shut too, so
/// the session gives back its slot now: that counts as Shut. When the statement runs on (Stuck), only a job that's
/// back already counts.
pub(super) async fn stop_blocking<T>(
    sessions: &Arc<Sessions>,
    s: &Arc<Leased>,
    job: impl Future<Output = T>,
    stop: &AtomicBool,
    token: &CancellationToken,
    timeout_s: u64,
) -> Result<T, (Stop, Stopping, Option<T>)> {
    let interrupt = async || {
        let how = sessions.interrupt(s).await;
        (how, (how != Stopping::Stuck).then_some(STOP_WAIT))
    };
    sql_run::stop_blocking(job, stop, token, timeout_s, interrupt).await.map_err(|(stopped, how, out)| {
        let how = if out.is_none() && how == Stopping::Cancelled && s.shut() { Stopping::Shut } else { how };
        (stopped, how, out)
    })
}

/// What Cancel sends for a session: `alter system cancel sql '412, 38117'`
pub(super) fn cancel_text(sid: u64, serial: u64) -> String {
    format!("alter system cancel sql '{sid}, {serial}'")
}

/// The session's SID and serial#, as alter system cancel sql names them: the driver's own, from signing in, else read
/// from the session (dbms_debug_jdwp needs no V$ privilege). 0 for one that can't be read. Blocking.
fn ids(c: &Connection) -> Result<(u64, u64), OrErr> {
    if let (Ok(sid), Ok(serial)) = (c.session_id(), c.serial_num()) {
        if sid > 0 && serial > 0 {
            return Ok((sid as u64, serial as u64));
        }
    }
    let r = c.query_row("select sys_context('USERENV', 'SID'), dbms_debug_jdwp.current_session_serial from dual", &[])?;
    let num = |i: usize| -> Result<u64, OrErr> { Ok(r.get::<Option<String>>(i)?.and_then(|v| v.trim().parse().ok()).unwrap_or(0)) };
    Ok((num(0)?, num(1)?))
}

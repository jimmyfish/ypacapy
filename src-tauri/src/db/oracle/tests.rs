//! Oracle driver tests: the connect string, the row limit written into the text, and the ORA-00942 quoted-name fix,
//! then live runs against a real server (#[ignore], YPACAPY_TEST_ORACLE; see oracle_target()): a run commits once at
//! its end, goes back to the connection's own schema, never leaks an ALTER SESSION into the next run, hands a table
//! read's ROWIDs apart from its columns when the request says so, never reports a run that finished as cancelled, a
//! cancel without ALTER SYSTEM shuts the session's socket (oracledb::Breaker) and comes back fast without using up the
//! sessions, on every session of a connection (YPACAPY_TEST_ORACLE_NOPRIV), and a block that deletes asks as one.

use super::connect::connect_string;
use super::quoted::drop_quotes_fix;
use super::run::limited;
use super::*;
use crate::conns::{Conn, Engine, OraclePrivilege, SecurityLevel, TlsMode};
use crate::db::edits::EditRequest;
use crate::db::{Ctx, DbState, NoteKind, Recover, Rows, RunDone, RunOutcome, RunRequest};
use crate::guard::GuardState;
use crate::settings::SettingsState;
use crate::store::LocalStore;
use std::time::{Duration, Instant};

/// A connection to service ERPPDB1 on erp-db.internal.shop.id:1521, by service name, no TLS
fn or_conn() -> Conn {
    let mut c = super::super::tests::conn(Engine::Oracle);
    c.host = Some("erp-db.internal.shop.id".into());
    c.port = Some(1521);
    c.user = Some("FINANCE".into());
    c.database = Some("ERPPDB1".into());
    c.file = None;
    c
}

// ---------- connect string ----------

#[test]
fn easy_connect_names_host_port_and_service() {
    let c = or_conn();
    assert_eq!(connect_string(&c, None).unwrap(), "erp-db.internal.shop.id:1521/ERPPDB1");
    let mut other = c.clone();
    other.port = Some(1522);
    assert_eq!(connect_string(&other, None).unwrap(), "erp-db.internal.shop.id:1522/ERPPDB1");
    // no port: Oracle's listener port
    let mut no_port = c.clone();
    no_port.port = None;
    assert_eq!(connect_string(&no_port, None).unwrap(), "erp-db.internal.shop.id:1521/ERPPDB1");
    // TLS Off is the same as none
    let mut off = c.clone();
    off.tls = Some(TlsMode::Off);
    assert_eq!(connect_string(&off, None).unwrap(), "erp-db.internal.shop.id:1521/ERPPDB1");
    // signing in as SYSDBA doesn't change where it goes
    let mut sys = c.clone();
    sys.privilege = Some(OraclePrivilege::Sysdba);
    assert_eq!(connect_string(&sys, None).unwrap(), "erp-db.internal.shop.id:1521/ERPPDB1");
}

#[test]
fn tls_goes_as_tcps() {
    let mut c = or_conn();
    c.port = Some(2484);
    c.tls = Some(TlsMode::On);
    assert_eq!(connect_string(&c, None).unwrap(), "tcps://erp-db.internal.shop.id:2484/ERPPDB1");
    c.tls = Some(TlsMode::Insecure);
    assert_eq!(connect_string(&c, None).unwrap(), "tcps://erp-db.internal.shop.id:2484/ERPPDB1");
}

#[test]
fn a_sid_goes_as_a_descriptor() {
    let mut c = or_conn();
    c.oracle_sid = true;
    c.database = Some("ORCL".into());
    assert_eq!(connect_string(&c, None).unwrap(), "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=erp-db.internal.shop.id)(PORT=1521))(CONNECT_DATA=(SID=ORCL)))");
    c.tls = Some(TlsMode::On);
    c.port = Some(2484);
    assert_eq!(connect_string(&c, None).unwrap(), "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCPS)(HOST=erp-db.internal.shop.id)(PORT=2484))(CONNECT_DATA=(SID=ORCL)))");
}

#[test]
fn a_pasted_descriptor_goes_as_written() {
    let d = "(DESCRIPTION=(RETRY_COUNT=3)(ADDRESS_LIST=(ADDRESS=(PROTOCOL=TCP)(HOST=db-a)(PORT=1521))(ADDRESS=(PROTOCOL=TCP)(HOST=db-b)(PORT=1521)))(CONNECT_DATA=(SERVICE_NAME=ERPPDB1)))";
    let mut c = or_conn();
    c.descriptor = Some(d.into());
    assert_eq!(connect_string(&c, None).unwrap(), d);
    // the host, service, SID and TLS fields don't touch it, and aren't needed
    c.tls = Some(TlsMode::On);
    c.oracle_sid = true;
    c.host = None;
    c.database = None;
    assert_eq!(connect_string(&c, None).unwrap(), d);
    // an empty one is no descriptor
    let mut empty = or_conn();
    empty.descriptor = Some(String::new());
    assert_eq!(connect_string(&empty, None).unwrap(), "erp-db.internal.shop.id:1521/ERPPDB1");
}

#[test]
fn a_missing_host_or_service_says_so() {
    let mut c = or_conn();
    c.host = None;
    assert!(connect_string(&c, None).is_err());
    let mut c = or_conn();
    c.database = None;
    assert!(connect_string(&c, None).is_err());
    let mut c = or_conn();
    c.oracle_sid = true;
    c.database = None;
    assert!(connect_string(&c, None).is_err());
}

#[test]
fn a_tunnel_dials_its_local_end_tcps_included() {
    let via = Some("127.0.0.1:49152".parse().unwrap());
    let mut c = or_conn();
    assert_eq!(connect_string(&c, via).unwrap(), "127.0.0.1:49152/ERPPDB1");
    // TCPS goes through too: the driver's patch leaves only the certificate's host name unchecked there
    c.tls = Some(TlsMode::On);
    assert_eq!(connect_string(&c, via).unwrap(), "tcps://127.0.0.1:49152/ERPPDB1");
    c.oracle_sid = true;
    c.database = Some("ORCL".into());
    assert_eq!(connect_string(&c, via).unwrap(), "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCPS)(HOST=127.0.0.1)(PORT=49152))(CONNECT_DATA=(SID=ORCL)))");
}

#[test]
fn the_service_label_is_the_service_or_sid() {
    assert_eq!(service_label(&or_conn()), "ERPPDB1");
    let mut c = or_conn();
    c.oracle_sid = true;
    c.database = Some("ORCL".into());
    assert_eq!(service_label(&c), "ORCL");
}

#[test]
fn the_service_label_takes_any_text() {
    let mut c = or_conn();
    c.database = Some("Café_PDB".into());
    assert_eq!(service_label(&c), "Café_PDB");
    // a descriptor whose text grows when upper-cased (ŉ is 2 bytes, ʼN 3) before a non-ASCII service: no panic, the
    // service as written
    let mut c = or_conn();
    c.descriptor = Some("(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=ŉode.internal)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=érp_pdb)))".into());
    assert_eq!(service_label(&c), "érp_pdb");
    // and one that shrinks (ﬁ is 3 bytes, FI 2), with a lower-case key
    c.descriptor = Some("(description=(address=(protocol=tcp)(host=ﬁn.internal)(port=1521))(connect_data=(sid=ÖRCL)))".into());
    assert_eq!(service_label(&c), "ÖRCL");
}

// ---------- the row limit ----------

#[test]
fn the_row_limit_goes_in_as_fetch_first() {
    let sql = "select * from invoices order by issued_on desc;";
    let end = sql.len() - 1;
    assert_eq!(limited(sql, end, 100), "select * from invoices order by issued_on desc fetch first 100 rows only");
    // what follows the statement's end (a comment) is left off
    let sql = "select * from invoices -- open ones";
    assert_eq!(limited(sql, "select * from invoices".len(), 20), "select * from invoices fetch first 20 rows only");
}

// ---------- ORA-00942 on a quoted name ----------

#[test]
fn a_quoted_lower_case_name_offers_its_unquoted_self() {
    // the caller already knows it's ORA-00942: only the text decides
    assert_eq!(
        drop_quotes_fix("select id, invoice_no, amount\nfrom \"invoices\"\nwhere status = 'OVERDUE'").as_deref(),
        Some("select id, invoice_no, amount\nfrom invoices\nwhere status = 'OVERDUE'")
    );
    // a schema before it, other quoted lower-case names with it
    assert_eq!(drop_quotes_fix("select * from finance.\"invoices\"").as_deref(), Some("select * from finance.invoices"));
    assert_eq!(drop_quotes_fix("select \"id\" from \"invoices\"").as_deref(), Some("select id from invoices"));
    // mixed case is not upper case
    assert_eq!(drop_quotes_fix("select * from \"Invoices\"").as_deref(), Some("select * from Invoices"));
}

#[test]
fn no_fix_when_the_quotes_arent_the_problem() {
    // already upper case: dropping the quotes changes nothing
    assert_eq!(drop_quotes_fix("select * from \"INVOICES\""), None);
    // nothing quoted
    assert_eq!(drop_quotes_fix("select * from invoicez"), None);
}

// ---------- live: a real Oracle ----------

/// The Oracle in YPACAPY_TEST_ORACLE, as `user/password@host:port/service` (port 1521 when left out), with its
/// password. None when the variable isn't set: the live tests then pass without doing anything.
/// gvenzl/oracle-free with dev/seed/oracle.sql loaded (dev/seed/README.md says how):
/// `YPACAPY_TEST_ORACLE='finance/capy@localhost:1521/FREEPDB1' cargo test --lib oracle -- --ignored`
fn oracle_target() -> Option<(Conn, String)> {
    target("YPACAPY_TEST_ORACLE")
}

/// The Oracle in env variable `var`, written as YPACAPY_TEST_ORACLE is (tests::live_login)
fn target(var: &str) -> Option<(Conn, String)> {
    let (mut c, pw) = super::super::tests::live_login(Engine::Oracle, var, "localhost:1521")?;
    c.id = "or-live".into();
    c.name = "or_live".into();
    c.file = None;
    c.connect_timeout = Some(10);
    Some((c, pw))
}

/// A DbState holding the connection's open one, opened with the test's password (no keychain here)
async fn opened(c: &Conn, pw: &str) -> Result<DbState, OpenErr> {
    super::super::tests::opened::<OrOpen>(c, Some(pw.to_string())).await
}

fn req(c: &Conn, run_id: &str, sql: &str, rows: Rows) -> RunRequest {
    RunRequest {
        run_id: run_id.into(),
        conn_id: c.id.clone(),
        database: None,
        schema: None,
        sql: sql.into(),
        rows,
        approval: None,
        history: false,
        label: None,
        strong: None,
        rowids: false,
    }
}

/// As `req`, a table tab's page read: its first column is the hidden ROWID
fn req_rowids(c: &Conn, run_id: &str, sql: &str) -> RunRequest {
    RunRequest { rowids: true, ..req(c, run_id, sql, Rows::AsWritten) }
}

/// As `req`, in the schema the query line picked
fn req_in(c: &Conn, run_id: &str, sql: &str, schema: &str) -> RunRequest {
    RunRequest { schema: Some(schema.into()), ..req(c, run_id, sql, Rows::AsWritten) }
}

fn done(o: RunOutcome) -> RunDone {
    match o {
        RunOutcome::Done(d) => d,
        o => panic!("{}", serde_json::to_value(&o).unwrap()),
    }
}

fn texts(d: &RunDone) -> Vec<&str> {
    d.messages.iter().map(|m| m.text.as_str()).collect()
}

/// Test, the tree's schemas, the row limit and its pages, a script with DBMS_OUTPUT, the quoted-name fix and
/// Oracle's values
#[tokio::test]
#[ignore]
async fn oracle_runs() {
    let Some((c, pw)) = oracle_target() else { return };
    let me = c.user.clone().unwrap().to_uppercase();

    // Test signs in and names the server
    let t = client::test::<OrOpen>(&c, Some(pw.clone())).await.unwrap();
    assert!(t.server.starts_with("Oracle"), "{}", t.server);
    assert!(client::test::<OrOpen>(&c, Some("not-the-password".into())).await.is_err());

    let state = opened(&c, &pw).await.unwrap();
    // the tree: the user's own schema is there, and the query line starts in it
    let oi = open_info(&state, &c, "").await.unwrap();
    assert!(oi.schemas.contains(&me), "{:?}", oi.schemas);
    assert_eq!(oi.default_schema, me);

    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let go = |sql: &str, rows: Rows| {
        let r = req(&c, "or-run", sql, rows);
        let c = c.clone();
        let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
        async move { run(r, c, cx).await.unwrap() }
    };
    let console = Rows::Console { offset: 0 };
    let limit = console.limit(&c, &settings);

    // a select with no limit of its own: fetch first added, and Messages says so
    let many = "select level as n from dual connect by level <= 250 order by n";
    let d = done(go(many, console).await);
    assert_eq!(d.limit, Some(limit));
    assert_eq!(d.sets[0].rows.len(), limit);
    assert!(d.last_is_query);
    assert!(d.messages.iter().any(|m| m.text.starts_with("No fetch first or offset of its own")), "{:?}", texts(&d));
    assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("1"));
    // how the added limit reads, and where it ran
    assert_eq!(d.limit_says.as_deref(), Some(format!("fetch first {limit}").as_str()));
    let at = d.at.clone().expect("where it ran");
    assert!(at.starts_with("service ") && at.ends_with(&format!("schema {me}")), "{at}");
    // the next page: offset … fetch next after the order by
    let d = done(go(many, Rows::Console { offset: limit as u64 }).await);
    assert_eq!(d.sets[0].rows[0][0].as_deref(), Some((limit + 1).to_string().as_str()));
    assert!(d.limit_says.as_deref().is_some_and(|s| s.starts_with(&format!("offset {limit}"))), "{:?}", d.limit_says);
    // a fetch first of its own goes as written
    let d = done(go("select level as n from dual connect by level <= 50 fetch first 5 rows only", console).await);
    assert_eq!(d.sets[0].rows.len(), 5);
    assert_eq!(d.limit, None);
    assert_eq!(d.limit_says, None);

    // a script: the block's DBMS_OUTPUT in Messages, then the select's one row
    let d = done(go("begin dbms_output.put_line('hi'); end;\n/\nselect 1 from dual", console).await);
    assert!(d.messages.iter().any(|m| m.kind == NoteKind::Print && m.text == "hi"), "{:?}", texts(&d));
    assert_eq!(d.sets.len(), 1);
    assert_eq!(d.sets[0].rows.len(), 1);
    assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("1"));

    // NUMBER to the digit, never through a float; DATE with its time
    let d = done(go("select 18446744073709.551615 as n, cast(0.1 as number) + cast(0.2 as number) as s, to_date('2026-12-08 10:06:07', 'YYYY-MM-DD HH24:MI:SS') as at, date '2026-12-08' as day from dual", console).await);
    let row: Vec<Option<&str>> = d.sets[0].rows[0].iter().map(|v| v.as_deref()).collect();
    assert_eq!(row[0], Some("18446744073709.551615"));
    assert!(matches!(row[1], Some("0.3" | ".3")), "{:?}", row[1]);
    assert_eq!(&row[2..], [Some("2026-12-08 10:06:07"), Some("2026-12-08 00:00:00")]);
    assert!(d.sets[0].columns[2].ty.eq_ignore_ascii_case("date"), "{}", d.sets[0].columns[2].ty);
    let d = done(go("select cast(null as varchar2(10)) as nothing from dual", console).await);
    assert_eq!(d.sets[0].rows[0][0], None);
}

/// ORA-00942 on a quoted lower-case name: the error offers the name without its quotes, which runs
#[tokio::test]
#[ignore]
async fn oracle_quoted_name_fix() {
    let Some((c, pw)) = oracle_target() else { return };
    let table = "YPACAPY_OR_FIX";
    drop_tables(&c, &pw, &[table]).await;
    let body = {
        let (c, pw) = (c.clone(), pw.clone());
        async move {
            let state = opened(&c, &pw).await.unwrap();
            let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
            let go = |sql: String| {
                let r = req(&c, "or-fix", &sql, Rows::Console { offset: 0 });
                let c = c.clone();
                let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
                async move { run(r, c, cx).await.unwrap() }
            };
            done(go(format!("create table {table} (id number(10) primary key, status varchar2(10))")).await);
            done(go(format!("insert into {table} values (1, 'OVERDUE');\ncommit")).await);
            let lower = table.to_lowercase();
            let RunOutcome::Error(e) = go(format!("select id, status from \"{lower}\" where status = 'OVERDUE'")).await else {
                panic!("the quoted lower-case name should fail")
            };
            assert!(e.says.as_deref().unwrap_or(&e.message).contains("ORA-00942"), "{e:?}");
            let Some(Recover::Fix { command, label }) = e.recover else { panic!("no fix offered: {e:?}") };
            assert_eq!(label, "Drop the quotes and run");
            assert_eq!(command, format!("select id, status from {lower} where status = 'OVERDUE'"));
            let d = done(go(command).await);
            assert_eq!(d.sets[0].rows.len(), 1);
        }
    };
    let out = tokio::spawn(body).await;
    drop_tables(&c, &pw, &[table]).await;
    if let Err(e) = out {
        std::panic::resume_unwind(e.into_panic());
    }
}

/// Cancel stops a sleeping block well before it ends, and the connection runs the next statement
#[tokio::test]
#[ignore]
async fn oracle_cancel() {
    let Some((c, pw)) = oracle_target() else { return };
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let started = Instant::now();
    let cancel = async {
        // the run's token is in DbState.runs while it runs
        for _ in 0..100 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            if started.elapsed() >= Duration::from_millis(800) {
                if let Some(t) = state.runs.lock().unwrap().get("or-cancel").cloned() {
                    t.cancel();
                    return Instant::now();
                }
            }
        }
        panic!("the run never showed in DbState.runs");
    };
    let (out, cancelled_at) =
        tokio::join!(run(req(&c, "or-cancel", "begin dbms_session.sleep(5); end;", Rows::Console { offset: 0 }), c.clone(), cx()), cancel);
    let out = out.unwrap();
    assert!(matches!(out, RunOutcome::Cancelled { timeout: false, .. }), "{}", serde_json::to_value(&out).unwrap());
    assert!(cancelled_at.elapsed() < Duration::from_secs(3), "stopped {:?} after Cancel", cancelled_at.elapsed());
    assert!(started.elapsed() < Duration::from_secs(4), "the 5 s sleep didn't run out: {:?}", started.elapsed());
    // the next run goes through, on the same connection's state
    let d = done(run(req(&c, "or-after", "select 'awake' as s from dual", Rows::Console { offset: 0 }), c.clone(), cx()).await.unwrap());
    assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("awake"));
}

/// The grid's save: by primary key on one table, by ROWID on one without a key. Both tables are made and dropped by
/// the test, the drop runs even when an assert fails.
#[tokio::test]
#[ignore]
async fn oracle_grid_edits() {
    let Some((c, pw)) = oracle_target() else { return };
    let (keyed, plain) = ("YPACAPY_OR_KEYED", "YPACAPY_OR_PLAIN");
    drop_tables(&c, &pw, &[keyed, plain]).await;
    let me = c.user.clone().unwrap().to_uppercase();
    let body = {
        let (c, pw) = (c.clone(), pw.clone());
        async move {
            let state = opened(&c, &pw).await.unwrap();
            let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
            let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
            let go = |sql: String| {
                let r = req(&c, "or-ed", &sql, Rows::AsWritten);
                let c = c.clone();
                let cx = cx();
                async move { done(run(r, c, cx).await.unwrap()) }
            };
            let read_rowids = |sql: String| {
                let r = req_rowids(&c, "or-ed", &sql);
                let c = c.clone();
                let cx = cx();
                async move { done(run(r, c, cx).await.unwrap()) }
            };
            let save = |stmts: Vec<String>, table: &str| EditRequest {
                conn_id: c.id.clone(),
                database: None,
                statements: stmts,
                approval: None,
                ddl: false,
                table: table.into(),
                ..Default::default()
            };
            go(format!(
                "create table {keyed} (id number(10) primary key, mood varchar2(20));\n\
                 create table {plain} (a number(10), b varchar2(20));\n\
                 insert into {keyed} values (1, 'chill');\n\
                 insert into {keyed} values (2, 'zoomy');\n\
                 insert into {plain} values (1, 'x');\n\
                 insert into {plain} values (1, 'x');\n\
                 commit"
            ))
            .await;

            // by primary key, as the grid writes it: quoted names, string literals
            let out = apply_edits(
                save(
                    vec![
                        format!("update \"{me}\".\"{keyed}\" set \"MOOD\" = 'sleepy' where \"ID\" = '1'"),
                        format!("delete from \"{me}\".\"{keyed}\" where \"ID\" = '2'"),
                    ],
                    keyed,
                ),
                &c,
                cx(),
            )
            .await
            .unwrap();
            let RunOutcome::Done(d) = out.outcome else { panic!("{}", serde_json::to_value(&out.outcome).unwrap()) };
            assert_eq!(d.affected, Some(2));
            let d = go(format!("select id, mood from {keyed} order by id")).await;
            assert_eq!(d.sets[0].rows, vec![vec![Some("1".to_string()), Some("sleepy".to_string())]]);

            // a statement that changes no row rolls back the ones before it
            let out = apply_edits(
                save(
                    vec![
                        format!("update \"{me}\".\"{keyed}\" set \"MOOD\" = 'wet' where \"ID\" = '1'"),
                        format!("update \"{me}\".\"{keyed}\" set \"MOOD\" = 'wet' where \"ID\" = '99'"),
                    ],
                    keyed,
                ),
                &c,
                cx(),
            )
            .await
            .unwrap();
            assert!(matches!(out.outcome, RunOutcome::Error(_)), "{}", serde_json::to_value(&out.outcome).unwrap());
            assert_eq!(out.statement, Some(1));
            let d = go(format!("select mood from {keyed} where id = 1")).await;
            assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("sleepy"));

            // no key, two equal rows: ROWID tells them apart (a table tab's read: the first column rides in rowids, not
            // the rows)
            let d = read_rowids(format!("select rowid, a, b from {plain}")).await;
            assert_eq!(d.sets[0].rows.len(), 2);
            let rowid = d.sets[0].rowids.as_ref().expect("the ROWIDs")[0].clone();
            let out = apply_edits(save(vec![format!("update \"{me}\".\"{plain}\" set \"B\" = 'y' where rowid = '{rowid}'")], plain), &c, cx()).await.unwrap();
            let RunOutcome::Done(d) = out.outcome else { panic!("{}", serde_json::to_value(&out.outcome).unwrap()) };
            assert_eq!(d.affected, Some(1));
            let d = go(format!("select b from {plain} order by b")).await;
            assert_eq!(d.sets[0].rows, vec![vec![Some("x".to_string())], vec![Some("y".to_string())]]);
        }
    };
    let out = tokio::spawn(body).await;
    drop_tables(&c, &pw, &[keyed, plain]).await;
    if let Err(e) = out {
        std::panic::resume_unwind(e.into_panic());
    }
}

/// A run commits once, at its end: a rollback or a savepoint in it works, and a failed run keeps none of its changes.
/// The table is made and dropped by the test, the drop runs even when an assert fails.
#[tokio::test]
#[ignore]
async fn oracle_commits_once_at_the_end() {
    let Some((c, pw)) = oracle_target() else { return };
    let table = "YPACAPY_OR_TX";
    drop_tables(&c, &pw, &[table]).await;
    let body = {
        let (c, pw) = (c.clone(), pw.clone());
        async move {
            let state = opened(&c, &pw).await.unwrap();
            let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
            let go = |sql: String| {
                let r = req(&c, "or-tx", &sql, Rows::AsWritten);
                let c = c.clone();
                let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
                async move { run(r, c, cx).await.unwrap() }
            };
            let status = format!("select status from {table} where id = 1");
            done(go(format!("create table {table} (id number(10) primary key, status varchar2(10))")).await);
            done(go(format!("insert into {table} values (1, 'OPEN')")).await);
            // a successful run is committed: a session of its own sees it
            assert_eq!(read_alone(&c, &pw, &status).await.as_deref(), Some("OPEN"));

            // the rollback at its end undoes the update before it: nothing committed it in between
            done(go(format!("update {table} set status = 'PAID' where id = 1;\nrollback")).await);
            assert_eq!(done(go(status.clone()).await).sets[0].rows[0][0].as_deref(), Some("OPEN"));
            assert_eq!(read_alone(&c, &pw, &status).await.as_deref(), Some("OPEN"));

            // a savepoint holds: back to it, then the run's end commits what came before it
            done(go(format!("update {table} set status = 'LATE' where id = 1;\nsavepoint before_paid;\nupdate {table} set status = 'PAID' where id = 1;\nrollback to savepoint before_paid")).await);
            assert_eq!(read_alone(&c, &pw, &status).await.as_deref(), Some("LATE"));

            // the second statement fails (the key is taken): the first one's update is rolled back with it
            let out = go(format!("update {table} set status = 'GONE' where id = 1;\ninsert into {table} values (1, 'DUP')")).await;
            assert!(matches!(out, RunOutcome::Error(_)), "{}", serde_json::to_value(&out).unwrap());
            assert_eq!(done(go(status.clone()).await).sets[0].rows[0][0].as_deref(), Some("LATE"));
            assert_eq!(read_alone(&c, &pw, &status).await.as_deref(), Some("LATE"));
        }
    };
    let out = tokio::spawn(body).await;
    drop_tables(&c, &pw, &[table]).await;
    if let Err(e) = out {
        std::panic::resume_unwind(e.into_panic());
    }
}

/// The first cell of a select's first row, run on a connection of its own (what another session sees)
async fn read_alone(c: &Conn, pw: &str, sql: &str) -> Option<String> {
    let state = opened(c, pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let d = done(run(req(c, "or-alone", sql, Rows::AsWritten), c.clone(), cx).await.unwrap());
    d.sets[0].rows.first().and_then(|r| r[0].clone())
}

/// A run in another schema (the query line's, or ALTER SESSION in the text) leaves the next default run in the
/// connection's own one
#[tokio::test]
#[ignore]
async fn oracle_schema_goes_back_after_a_run() {
    let Some((c, pw)) = oracle_target() else { return };
    let me = c.user.clone().unwrap().to_uppercase();
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let current = "select sys_context('USERENV', 'CURRENT_SCHEMA') as s from dual";
    let schema_of = |d: RunDone| d.sets.last().unwrap().rows[0][0].clone().unwrap_or_default();

    // the query line picked SYS: the run is there
    let d = done(run(req_in(&c, "or-sch", current, "SYS"), c.clone(), cx()).await.unwrap());
    assert_eq!(schema_of(d), "SYS");
    // the next run, with none picked, is back in the connection's own
    let d = done(run(req(&c, "or-sch", current, Rows::AsWritten), c.clone(), cx()).await.unwrap());
    assert_eq!(schema_of(d), me);

    // the text moved itself: the same
    let d = done(run(req(&c, "or-sch", &format!("alter session set current_schema = SYS;\n{current}"), Rows::AsWritten), c.clone(), cx()).await.unwrap());
    assert_eq!(schema_of(d), "SYS");
    let d = done(run(req(&c, "or-sch", current, Rows::AsWritten), c.clone(), cx()).await.unwrap());
    assert_eq!(schema_of(d), me);
}

/// A table tab's read (`rowids: true`): its first column, of type ROWID, rides in rowids (one per row), not in the
/// columns. The same SQL without `rowids` keeps ROWID as a column like any other; `rowids` on a first column that isn't
/// a ROWID says so in words.
#[tokio::test]
#[ignore]
async fn oracle_table_read_hands_rowids_apart() {
    let Some((c, pw)) = oracle_target() else { return };
    let table = "YPACAPY_OR_RID";
    drop_tables(&c, &pw, &[table]).await;
    let body = {
        let (c, pw) = (c.clone(), pw.clone());
        async move {
            let state = opened(&c, &pw).await.unwrap();
            let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
            let go = |r: RunRequest| {
                let c = c.clone();
                let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
                async move { run(r, c, cx).await.unwrap() }
            };
            let plain = |sql: String| req(&c, "or-rid", &sql, Rows::AsWritten);
            let page = |sql: String| req_rowids(&c, "or-rid", &sql);
            done(
                go(plain(format!(
                    "create table {table} (a number(10), b varchar2(20));\n\
                     insert into {table} values (1, 'x');\n\
                     insert into {table} values (2, 'x');\n\
                     insert into {table} values (3, 'y')"
                )))
                .await,
            );

            let read = format!("select t.rowid as \"ROWID\", t.* from {table} t order by a fetch first 100 rows only");
            let d = done(go(page(read.clone())).await);
            let set = &d.sets[0];
            assert_eq!(set.columns.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["A", "B"]);
            assert_eq!(set.rows.len(), 3);
            assert!(set.rows.iter().all(|r| r.len() == 2), "{:?}", set.rows);
            assert_eq!(set.rows[0][0].as_deref(), Some("1"));
            let rowids = set.rowids.clone().expect("the ROWIDs");
            assert_eq!(rowids.len(), 3);
            assert!(rowids.iter().all(|r| !r.is_empty()));
            let distinct: std::collections::BTreeSet<&String> = rowids.iter().collect();
            assert_eq!(distinct.len(), 3);
            // each rowid finds its own row
            let d = done(go(plain(format!("select a from {table} where rowid = '{}'", rowids[2]))).await);
            assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("3"));

            // the same SQL, not a table tab's read: ROWID stays a column
            let d = done(go(plain(read)).await);
            let set = &d.sets[0];
            assert!(set.rowids.is_none());
            assert_eq!(set.columns.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(), ["ROWID", "A", "B"]);
            assert!(set.rows.iter().all(|r| r.len() == 3), "{:?}", set.rows);
            assert!(set.rows.iter().all(|r| r[0].as_deref().is_some_and(|v| !v.is_empty())), "{:?}", set.rows);
            // no ROWID asked for: none
            let d = done(go(plain(format!("select a, b from {table}"))).await);
            assert!(d.sets[0].rowids.is_none());
            // not first: a column like any other
            let d = done(go(plain(format!("select t.a, t.rowid as \"ROWID\" from {table} t"))).await);
            assert!(d.sets[0].rowids.is_none());
            assert_eq!(d.sets[0].columns.len(), 2);

            // a page read whose first column is no ROWID: an error in words, never a column taken for one
            let out = go(page(format!("select 'nope' as \"ROWID\", a from {table}"))).await;
            assert!(matches!(out, RunOutcome::Error(_)), "{}", serde_json::to_value(&out).unwrap());
            let out = go(page(format!("select a, b from {table}"))).await;
            assert!(matches!(out, RunOutcome::Error(_)), "{}", serde_json::to_value(&out).unwrap());
        }
    };
    let out = tokio::spawn(body).await;
    drop_tables(&c, &pw, &[table]).await;
    if let Err(e) = out {
        std::panic::resume_unwind(e.into_panic());
    }
}

/// An ALTER SESSION in one run never reaches the next: the session it changed is closed after its run, and the next
/// default run reads dates the way it always does
#[tokio::test]
#[ignore]
async fn oracle_alter_session_doesnt_leak() {
    let Some((c, pw)) = oracle_target() else { return };
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let nls = "select value from nls_session_parameters where parameter = 'NLS_DATE_FORMAT'";
    let before = done(run(req(&c, "or-nls", nls, Rows::AsWritten), c.clone(), cx()).await.unwrap()).sets[0].rows[0][0].clone();
    assert_ne!(before.as_deref(), Some("YYYY"));

    // in its own run it holds: the run's own reading after it sees it
    let d = done(run(req(&c, "or-nls", &format!("alter session set nls_date_format = 'YYYY';\n{nls}"), Rows::AsWritten), c.clone(), cx()).await.unwrap());
    assert_eq!(d.sets.last().unwrap().rows[0][0].as_deref(), Some("YYYY"));
    // a run of nothing but the ALTER SESSION
    done(run(req(&c, "or-nls", "alter session set nls_date_format = 'YYYY'", Rows::AsWritten), c.clone(), cx()).await.unwrap());

    // the next default run: the full date, and the session's own format back as it was
    let d = done(
        run(req(&c, "or-nls", &format!("select sysdate as d, to_char(sysdate) as t, ({nls}) as f from dual"), Rows::Console { offset: 0 }), c.clone(), cx())
            .await
            .unwrap(),
    );
    let row = &d.sets[0].rows[0];
    let day = row[0].clone().unwrap_or_default();
    let shape: String = day.chars().map(|ch| if ch.is_ascii_digit() { '9' } else { ch }).collect();
    assert_eq!(shape, "9999-99-99 99:99:99", "{day}");
    assert_eq!(row[2], before, "NLS_DATE_FORMAT leaked from the run before");
    assert_ne!(row[1].as_deref().map(str::len), Some(4), "to_char(sysdate) reads as a bare year: {:?}", row[1]);
}

/// A run that finishes just as Cancel comes in is never reported as cancelled when it completed: either Done with its
/// whole answer, or Cancelled. Never anything else, and the connection runs the next one.
#[tokio::test]
#[ignore]
async fn oracle_cancel_racing_a_finish() {
    let Some((c, pw)) = oracle_target() else { return };
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    for i in 0..12u64 {
        let id = format!("or-race-{i}");
        let finished = std::sync::atomic::AtomicBool::new(false);
        let go = async {
            let out = run(req(&c, &id, "select 1 as n from dual", Rows::Console { offset: 0 }), c.clone(), cx()).await.unwrap();
            finished.store(true, std::sync::atomic::Ordering::SeqCst);
            out
        };
        // Cancel as soon as the run shows, a little later each time, to land around its end
        let cancel = async {
            while !finished.load(std::sync::atomic::Ordering::SeqCst) {
                let token = state.runs.lock().unwrap().get(&id).cloned();
                if let Some(t) = token {
                    tokio::time::sleep(Duration::from_micros(400 * i)).await;
                    t.cancel();
                    return;
                }
                tokio::task::yield_now().await;
            }
        };
        let (out, ()) = tokio::join!(go, cancel);
        match out {
            RunOutcome::Done(d) => {
                assert_eq!(d.sets.len(), 1, "{i}");
                assert_eq!(d.sets[0].rows, vec![vec![Some("1".to_string())]], "{i}");
            }
            RunOutcome::Cancelled { .. } => {}
            o => panic!("{i}: {}", serde_json::to_value(&o).unwrap()),
        }
    }
    let d = done(run(req(&c, "or-race-after", "select 'awake' as s from dual", Rows::Console { offset: 0 }), c.clone(), cx()).await.unwrap());
    assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("awake"));
}

/// table_info says what the object is: a table's kind is "table", a view's "view". Both are made and dropped by the
/// test, the drop runs even when an assert fails.
#[tokio::test]
#[ignore]
async fn oracle_table_info_kind() {
    let Some((c, pw)) = oracle_target() else { return };
    let (table, view) = ("YPACAPY_OR_KIND", "YPACAPY_OR_KIND_V");
    let me = c.user.clone().unwrap().to_uppercase();
    drop_view(&c, &pw, view).await;
    drop_tables(&c, &pw, &[table]).await;
    let body = {
        let (c, pw) = (c.clone(), pw.clone());
        async move {
            let state = opened(&c, &pw).await.unwrap();
            let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
            let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
            done(
                run(
                    req(
                        &c,
                        "or-kind",
                        &format!("create table {table} (id number(10) primary key, note varchar2(20));\ncreate view {view} as select id from {table}"),
                        Rows::AsWritten,
                    ),
                    c.clone(),
                    cx,
                )
                .await
                .unwrap(),
            );
            fn kind(info: &impl serde::Serialize) -> Option<String> {
                serde_json::to_value(info).unwrap()["kind"].as_str().map(str::to_string)
            }
            let info = table_info(&state, &c, &me, table).await.unwrap();
            assert_eq!(kind(&info).as_deref(), Some("table"));
            let info = table_info(&state, &c, &me, view).await.unwrap();
            assert_eq!(kind(&info).as_deref(), Some("view"));
        }
    };
    let out = tokio::spawn(body).await;
    drop_view(&c, &pw, view).await;
    drop_tables(&c, &pw, &[table]).await;
    if let Err(e) = out {
        std::panic::resume_unwind(e.into_panic());
    }
}

/// Cancel as a user without ALTER SYSTEM, with no statement timeout: Oracle refuses `alter system cancel sql`, so
/// Cancel shuts the session's socket (its oracledb::Breaker, taken at sign-in). It comes back fast even so, the
/// sessions aren't used up (five quick runs after it go through), and the outcome says `closed`, which it really was
/// (the next run is on another session). Needs YPACAPY_TEST_ORACLE_NOPRIV (written as YPACAPY_TEST_ORACLE) naming a
/// user with CREATE SESSION only; passes without doing anything when it isn't set.
#[tokio::test]
#[ignore]
async fn oracle_cancel_without_alter_system() {
    let Some((mut c, pw)) = target("YPACAPY_TEST_ORACLE_NOPRIV") else { return };
    c.statement_timeout = Some(0);
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let session = "select sys_context('USERENV', 'SESSIONID') as s from dual";
    let before = done(run(req(&c, "or-np-sid", session, Rows::AsWritten), c.clone(), cx()).await.unwrap()).sets[0].rows[0][0].clone();

    let started = Instant::now();
    let cancel = async {
        for _ in 0..200 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            if started.elapsed() >= Duration::from_millis(800) {
                if let Some(t) = state.runs.lock().unwrap().get("or-cancel-np").cloned() {
                    t.cancel();
                    return Instant::now();
                }
            }
        }
        panic!("the run never showed in DbState.runs");
    };
    let (out, cancelled_at) =
        tokio::join!(run(req(&c, "or-cancel-np", "begin dbms_session.sleep(20); end;", Rows::Console { offset: 0 }), c.clone(), cx()), cancel);
    let out = out.unwrap();
    let back = cancelled_at.elapsed();
    let RunOutcome::Cancelled { timeout: false, closed, .. } = &out else { panic!("{}", serde_json::to_value(&out).unwrap()) };
    let closed = *closed;
    assert!(back < Duration::from_secs(7), "came back {back:?} after Cancel");

    // five quick runs right after: no session slot is left held
    let quick = Instant::now();
    for i in 0..5 {
        let d = done(run(req(&c, &format!("or-np-after-{i}"), "select 1 from dual", Rows::Console { offset: 0 }), c.clone(), cx()).await.unwrap());
        assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("1"), "{i}");
    }
    assert!(quick.elapsed() < Duration::from_secs(10), "five runs took {:?}", quick.elapsed());

    // the breaker shut the socket: the session that slept is gone, and the next run is on another one
    assert!(closed, "Cancel without ALTER SYSTEM shuts the socket, so the outcome says closed");
    let after = done(run(req(&c, "or-np-sid", session, Rows::AsWritten), c.clone(), cx()).await.unwrap()).sets[0].rows[0][0].clone();
    assert_ne!(after, before, "said closed, but the next run is on the session that slept");
}

/// The breaker is each session's own: every one of a connection's LIVE sessions, signed in at the same time (four runs
/// started together on a connection with none idle, so their sign-ins overlap), stops on Cancel as a user without
/// ALTER SYSTEM. Each sleeping block comes back Cancelled and closed, fast, and the connection runs again after. Needs
/// YPACAPY_TEST_ORACLE_NOPRIV, as oracle_cancel_without_alter_system does.
#[tokio::test]
#[ignore]
async fn cancel_breaker_works_on_every_session() {
    let Some((mut c, pw)) = target("YPACAPY_TEST_ORACLE_NOPRIV") else { return };
    c.statement_timeout = Some(0);
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let ids: Vec<String> = (0..4).map(|i| format!("or-brk-{i}")).collect();
    let started = Instant::now();
    let runs = futures_util::future::join_all(
        ids.iter().map(|id| run(req(&c, id, "begin dbms_session.sleep(20); end;", Rows::Console { offset: 0 }), c.clone(), cx())),
    );
    // once every run shows in DbState.runs, a few seconds more so each signed in and sleeps, then Cancel on all of them
    let cancel = async {
        let mut all_in: Option<Instant> = None;
        for _ in 0..400 {
            tokio::time::sleep(Duration::from_millis(50)).await;
            let tokens: Vec<_> = {
                let runs = state.runs.lock().unwrap();
                ids.iter().filter_map(|id| runs.get(id).cloned()).collect()
            };
            if tokens.len() == ids.len() && all_in.get_or_insert_with(Instant::now).elapsed() >= Duration::from_secs(5) {
                for t in &tokens {
                    t.cancel();
                }
                return Instant::now();
            }
        }
        panic!("not every run showed in DbState.runs");
    };
    let (outs, cancelled_at) = tokio::join!(runs, cancel);
    let back = cancelled_at.elapsed();
    assert!(back < Duration::from_secs(7), "came back {back:?} after Cancel");
    assert!(started.elapsed() < Duration::from_secs(18), "the 20 s sleeps ran out: {:?}", started.elapsed());
    for (id, out) in ids.iter().zip(outs) {
        let out = out.unwrap();
        assert!(matches!(out, RunOutcome::Cancelled { timeout: false, closed: true, .. }), "{id}: {}", serde_json::to_value(&out).unwrap());
    }
    // every session slot came back: four quick runs at once go through
    let quick = Instant::now();
    let after = futures_util::future::join_all(
        (0..4).map(|i| run(req(&c, &format!("or-brk-after-{i}"), "select 1 from dual", Rows::Console { offset: 0 }), c.clone(), cx())),
    )
    .await;
    for (i, out) in after.into_iter().enumerate() {
        assert_eq!(done(out.unwrap()).sets[0].rows[0][0].as_deref(), Some("1"), "{i}");
    }
    assert!(quick.elapsed() < Duration::from_secs(10), "four runs took {:?}", quick.elapsed());
}

/// A block that deletes asks as a PL/SQL block and as a DELETE, so a connection guarding DELETE is asked too. At Ask
/// to confirm, the run asks before it opens a session: nothing runs (the table doesn't even exist).
#[tokio::test]
#[ignore]
async fn begin_block_delete_asks() {
    let Some((mut c, pw)) = oracle_target() else { return };
    c.level = SecurityLevel::Low;
    let state = opened(&c, &pw).await.unwrap();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let out = run(req(&c, "or-ask", "begin delete from ypacapy_no_such_table where id = 1; end;", Rows::Console { offset: 0 }), c.clone(), cx).await.unwrap();
    let RunOutcome::Ask(ask) = &out else { panic!("{}", serde_json::to_value(&out).unwrap()) };
    assert!(ask.kinds.contains(&"PL/SQL block"), "{:?}", ask.kinds);
    assert!(ask.kinds.contains(&"DELETE"), "{:?}", ask.kinds);
}

/// Drops the test's own view if it's there, on a connection of its own; never fails
async fn drop_view(c: &Conn, pw: &str, view: &str) {
    let Ok(state) = opened(c, pw).await else { return };
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let sql = format!("begin execute immediate 'drop view {view}'; exception when others then if sqlcode != -942 then raise; end if; end;");
    let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let _ = run(req(c, "or-cleanup", &sql, Rows::AsWritten), c.clone(), cx).await;
}

/// Drops the test's own tables if they're there, on a connection of its own; never fails
async fn drop_tables(c: &Conn, pw: &str, tables: &[&str]) {
    let Ok(state) = opened(c, pw).await else { return };
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    for t in tables {
        let sql = format!("begin execute immediate 'drop table {t} purge'; exception when others then if sqlcode != -942 then raise; end if; end;");
        let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
        let _ = run(req(c, "or-cleanup", &sql, Rows::AsWritten), c.clone(), cx).await;
    }
}

#[test]
fn the_messages_line_names_the_release_short() {
    use super::run::short_server;
    assert_eq!(short_server("Oracle Database 19c Enterprise Edition (19.27.0.0.0)"), "Oracle Database 19c, 19.27");
    assert_eq!(short_server("Oracle Database 23ai Free (23.26.0.0.0)"), "Oracle Database 23ai, 23.26");
    assert_eq!(short_server("Oracle"), "Oracle");
}

/// A stop Oracle refused, its query's socket not shut either, ends the run as the error it always was: Oracle's
/// title, what happened and what ends it, the hint about ALTER SYSTEM; the run's own lines in Messages and nothing
/// of Oracle's; nothing to reconnect
#[test]
fn a_stop_that_stopped_nothing_reads_as_before() {
    use crate::db::sql_run::{error_of, RunErr};
    let hint = "Oracle stops a statement from another session only for a user with ALTER SYSTEM. Without it, a statement timeout (Settings › Queries) lets the driver break the call itself.";
    let cancelled = "You cancelled, but Oracle refused alter system cancel sql and ypacapy couldn't close the query's connection, so the statement runs on the server until it ends. Its session closes then, which rolls back what the run wrote.";
    let err = OrErr::Running { stop: Stop::new(Why::Cancel), armed: false };
    // the console history's line is the message
    assert_eq!(err.text(), cancelled);
    let before = [Note::new(NoteKind::Note, "Statement 1 of 2")];
    let e = error_of(&err, &or_conn(), 12, &before, words);
    assert_eq!(e.title, "Oracle didn't stop the statement");
    assert_eq!(e.message, cancelled);
    assert_eq!(e.hint.as_deref(), Some(hint));
    assert!(e.says.is_none() && e.recover.is_none() && !e.lost() && e.ms == 12);
    assert_eq!(e.messages.iter().map(|n| n.text.as_str()).collect::<Vec<_>>(), ["Statement 1 of 2"]);
    // a statement timeout set: the driver gives up on the call CALL_GRACE past it
    let e = words(&OrErr::Running { stop: Stop::new(Why::Timeout), armed: true });
    assert_eq!(e.message, "The statement timeout passed, but Oracle refused alter system cancel sql and ypacapy couldn't close the query's connection, so the driver gives up on the call 10 s past the statement timeout. Its session closes then, which rolls back what the run wrote.");
    assert_eq!(e.hint.as_deref(), Some(hint));
}

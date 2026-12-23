use super::run::run_error;
use super::run::*;
use super::schema::*;
use super::*;

#[test]
fn values_read_as_ssms_shows_them() {
    assert_eq!(cell(&ColumnData::Bit(Some(true))), Some("1".into()));
    assert_eq!(cell(&ColumnData::Bit(None)), None);
    assert_eq!(cell(&ColumnData::Binary(Some(vec![0xab, 0x01].into()))), Some("0xAB01".into()));
    assert_eq!(cell(&ColumnData::I64(Some(-3))), Some("-3".into()));
    assert_eq!(default_sql(Some("((0))".into())), Some("(0)".into()));
    assert_eq!(default_sql(Some("(getdate())".into())), Some("getdate()".into()));
    assert_eq!(default_sql(Some("('open')".into())), Some("'open'".into()));
    assert_eq!(affected_line(1), "(1 row affected)");
}

#[test]
fn notes_close_sets_and_count_writes() {
    let mut g = Gathered::new(vec![]);
    let mut cur = Some(ResultSet::default());
    g.take(
        vec![
            StreamNote::RowCount(0),
            StreamNote::Info { number: 0, class: 0, state: 1, line: 2, procedure: String::new(), message: "hi".into() },
            StreamNote::RowCount(3),
        ],
        &mut cur,
    );
    assert!(cur.is_none());
    assert_eq!(g.col.sets.len(), 1);
    assert_eq!(g.col.affected(), Some(3));
    let kinds: Vec<_> = g.notes.iter().map(|n| (n.kind, n.text.as_str())).collect();
    assert_eq!(kinds, [(NoteKind::Info, "(0 rows affected)"), (NoteKind::Print, "hi"), (NoteKind::Info, "(3 rows affected)")]);
}

#[test]
fn use_keeps_the_client_out_of_the_pool() {
    assert!(guard::go_batches("use erp\nselect 1")[0].uses_database);
    assert!(!guard::go_batches("select 'use erp' as x")[0].uses_database);
}

/// plan_page on one text: the first batch as it would be sent, the limit, whether paging stops, the notes
fn plan(sql: &str, add_limit: bool, offset: u64) -> Result<(String, Option<usize>, bool, Vec<String>), String> {
    let conn = super::super::tests::conn(Engine::Mssql);
    let (state, settings, guard, store) =
        (DbState::default(), crate::settings::SettingsState::default(), crate::guard::GuardState::default(), crate::store::LocalStore::default());
    let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    // a page of 100 rows from `offset`; as written adds none
    let rows = if add_limit { Rows::Page { offset, size: 100 } } else { Rows::AsWritten };
    let req = RunRequest {
        run_id: "ms-plan".into(),
        conn_id: conn.id.clone(),
        database: None,
        schema: None,
        sql: sql.into(),
        rows,
        approval: None,
        history: false,
        label: None,
        strong: None,
        rowids: false,
    };
    let run = SqlRun::new(req, Engine::Mssql, &conn, cx)?;
    let mut b = guard::go_batches(sql);
    match plan_page(&run, &mut b) {
        Ok(p) => Ok((b[0].text.clone(), p.limit, p.no_paging.is_some(), p.notes.into_iter().map(|n| n.text).collect())),
        Err(no_page) => match RunOutcome::from(no_page) {
            RunOutcome::Error(e) => Err(e.title),
            _ => Err("not an error".into()),
        },
    }
}

#[test]
fn the_row_limit_pages_by_top_then_offset() {
    // first page: top after select, and no next page without an order by
    let (text, limit, stops, notes) = plan("select * from t", true, 0).unwrap();
    assert_eq!((text.as_str(), limit, stops), ("select top (100) * from t", Some(100), true));
    assert!(notes[0].contains("added top (100). There's no order by"));
    let (text, _, stops, _) = plan("select distinct a from t order by a", true, 0).unwrap();
    assert_eq!((text.as_str(), stops), ("select distinct top (100) a from t order by a", false));
    // a later page: offset … fetch after the query's own order by
    let (text, limit, _, notes) = plan("select a from t order by a;", true, 200).unwrap();
    assert_eq!((text.as_str(), limit), ("select a from t order by a\noffset 200 rows fetch next 100 rows only", Some(100)));
    assert!(notes[0].starts_with("Page 3:"));
    assert_eq!(plan("select a from t", true, 100).unwrap_err(), "No next page without an order by");
    // as written: a top of its own, an exec, a table tab's own text (add_limit off)
    let (text, limit, _, notes) = plan("select top (5) a from t", true, 0).unwrap();
    assert_eq!((text.as_str(), limit), ("select top (5) a from t", None));
    assert!(notes[0].starts_with("It has a top of its own"));
    assert!(plan("exec dbo.p", true, 0).unwrap().3[0].starts_with("An exec runs as written"));
    assert_eq!(plan("select * from t", false, 0).unwrap(), ("select * from t".into(), None, false, vec![]));
}

/// A SQL Server to run against: YPACAPY_TEST_MSSQL=localhost:1433, sa's password in YPACAPY_TEST_MSSQL_PW
/// (dev/seed/README.md says how to start one). cargo test --lib mssql -- --ignored
fn conn() -> Conn {
    let mut c = super::super::tests::live_conn(Engine::Mssql, "YPACAPY_TEST_MSSQL", "localhost:1433", "sa");
    c.tls = Some(crate::conns::TlsMode::Insecure);
    c.connect_timeout = Some(5);
    c.file = None;
    c
}

fn pw() -> Option<String> {
    std::env::var("YPACAPY_TEST_MSSQL_PW").ok()
}

#[tokio::test]
#[ignore]
async fn runs_against_a_server() {
    let c = conn();
    let t = client::test::<SOpen>(&c, pw()).await.expect("a SQL Server at YPACAPY_TEST_MSSQL");
    assert!(t.server.starts_with("SQL Server") || t.server.starts_with("Azure"), "{}", t.server);
    let cfg = config(&c, "", pw());
    let mut cl = dial(&cfg, false, None, Duration::from_secs(5)).await.unwrap();
    let script = "set nocount off\nprint 'one'\nselect 1 as a union all select 2\ngo\nselect cast('2026-11-01T10:20:30.5' as datetime2(3)) as d, cast(1 as bit) as b, newid() as g\ngo 2";
    let batches = guard::go_batches(script);
    assert_eq!(batches.len(), 2);
    let mut g = Gathered::new(vec![]);
    run_batches(&mut cl, &batches, 100, false, &mut g).await.unwrap();
    assert_eq!(g.col.sets.len(), 3);
    assert_eq!(g.col.sets[0].rows.len(), 2);
    assert_eq!(g.col.sets[1].rows[0][0].as_deref(), Some("2026-11-01 10:20:30.500"));
    assert_eq!(g.col.sets[1].columns[1].ty, "bit");
    assert!(g.notes.iter().any(|n| n.kind == NoteKind::Print && n.text == "one"));
    // the cap cuts a set short, and attention stops the rest
    let mut g = Gathered::new(vec![]);
    let many = guard::go_batches("select top (5000) a.object_id from sys.all_objects a cross join sys.all_objects b");
    run_batches(&mut cl, &many, 10, true, &mut g).await.unwrap();
    assert!(g.own.cut && g.col.sets[0].truncated && g.col.sets[0].rows.len() == 10);
    tokio::time::timeout(ATTENTION_WAIT, cl.cancel_query()).await.unwrap().unwrap();
    assert!(ping(&mut cl, Duration::from_secs(5)).await, "the client runs again after attention");
    // an error says where, in SQL Server's words
    let mut g = Gathered::new(vec![]);
    let bad = guard::go_batches("select 1\ngo\n\nselect * from dbo.no_such_table");
    let e = run_batches(&mut cl, &bad, 10, false, &mut g).await.unwrap_err();
    let RunOutcome::Error(RunError { says, hint, .. }) = run_error(&e, &c, 1, &g.notes, bad.get(g.own.batch).map(|b| (g.own.batch, b)), bad.len()) else {
        panic!()
    };
    assert!(says.unwrap().contains("Msg 208, Level 16, State 1, Line 1"));
    assert_eq!(hint.as_deref(), Some("SQL Server stopped at line 4 of the script, in batch 2."));
}
/// Cancel mid-batch: attention stops a WAITFOR on the server, and the client runs again
#[tokio::test]
#[ignore]
async fn attention_stops_a_running_batch() {
    let c = conn();
    let mut cl = dial(&config(&c, "", pw()), false, None, Duration::from_secs(5)).await.expect("a SQL Server at YPACAPY_TEST_MSSQL");
    let slow = guard::go_batches("print 'napping'\nwaitfor delay '00:00:20'\nselect 1");
    let mut g = Gathered::new(vec![]);
    let t = Instant::now();
    {
        let fut = run_batches(&mut cl, &slow, 10, false, &mut g);
        tokio::pin!(fut);
        tokio::select! {
            _ = &mut fut => panic!("the batch should still be running"),
            _ = tokio::time::sleep(Duration::from_millis(500)) => {}
        }
    }
    assert!(tokio::time::timeout(ATTENTION_WAIT, cl.cancel_query()).await.unwrap().is_ok());
    assert!(t.elapsed() < Duration::from_secs(5), "stopped well before the 20 s wait");
    assert!(ping(&mut cl, Duration::from_secs(5)).await);
}

/// A set past the cap, in a run with more to do: it keeps `cap` rows, and the batch after it still runs
#[tokio::test]
#[ignore]
async fn a_set_past_the_cap_doesnt_stop_the_batches_after_it() {
    let c = conn();
    let mut cl = dial(&config(&c, "", pw()), false, None, Duration::from_secs(5)).await.expect("a SQL Server at YPACAPY_TEST_MSSQL");
    let script = guard::go_batches("select top (5000) a.object_id from sys.all_objects a cross join sys.all_objects b\nprint 'same batch'\ngo\nselect 7 as n");
    let mut g = Gathered::new(vec![]);
    run_batches(&mut cl, &script, 10, false, &mut g).await.unwrap();
    assert!(!g.own.cut, "nothing was left unread");
    assert_eq!(g.col.sets.len(), 2);
    assert!(g.col.sets[0].truncated && g.col.sets[0].rows.len() == 10);
    assert!(!g.col.sets[1].truncated && g.col.sets[1].rows[0][0].as_deref() == Some("7"));
    assert!(g.notes.iter().any(|n| n.kind == NoteKind::Print && n.text == "same batch"));
}

/// A run that leaves a transaction open: rolled back with its client, and a note says so when the run went through. The
/// next lease has none open.
#[tokio::test]
#[ignore]
async fn a_transaction_left_open_isnt_passed_on() {
    let c = conn();
    let cfg = config(&c, "", pw());
    let first = dial(&cfg, false, None, Duration::from_secs(5)).await.expect("a SQL Server at YPACAPY_TEST_MSSQL");
    let open = SOpen::new(cfg, false, None, Duration::from_secs(5), first, "SQL Server".into());
    let big = "select top (5000) a.object_id from sys.all_objects a cross join sys.all_objects b";
    // the text, whether a set past the cap ends the run, whether the run goes through, whether it gets the note
    let runs = [
        ("begin tran\nselect 1".to_string(), false, true, true),
        ("set implicit_transactions on\ncreate table #left (a int)".into(), false, true, true),
        ("use master\nbegin tran".into(), false, true, true),
        (format!("begin tran\n{big}"), true, true, true),
        ("begin tran\nselect * from dbo.no_such_table".into(), false, false, false),
        ("begin tran\nselect 1\ncommit".into(), false, true, false),
        (big.into(), true, true, false),
    ];
    for (sql, stop_at_cap, goes_through, noted) in runs {
        let mut g = Gathered::new(vec![]);
        let ran = run_on(&open, &guard::go_batches(&sql), 10, stop_at_cap, CancellationToken::new(), 30, &mut g).await;
        assert_eq!(matches!(ran, Ok(None)), goes_through, "{sql}");
        assert_eq!(g.notes.iter().any(|n| n.text == LEFT_OPEN), noted, "{sql}");
        let mut next = open.lease().await.unwrap_or_else(|_| panic!("a client after: {sql}"));
        assert_eq!(query_rows(&mut next, "select @@trancount", &[]).await.unwrap()[0][0].as_deref(), Some("0"), "{sql}");
    }
}

/// dev/seed/mssql.sql through the console's own GO split: YPACAPY_TEST_MSSQL_SEED=1 to (re)build the database capy
#[tokio::test]
#[ignore]
async fn seed_script_runs() {
    if std::env::var("YPACAPY_TEST_MSSQL_SEED").is_err() {
        return;
    }
    let c = conn();
    let mut cl = dial(&config(&c, "", pw()), false, None, Duration::from_secs(5)).await.expect("a SQL Server at YPACAPY_TEST_MSSQL");
    let text = std::fs::read_to_string(concat!(env!("CARGO_MANIFEST_DIR"), "/../dev/seed/mssql.sql")).unwrap();
    let batches = guard::go_batches(&text);
    let mut g = Gathered::new(vec![]);
    if let Err(e) = run_batches(&mut cl, &batches, HARD_CAP, false, &mut g).await {
        let b = &batches[g.own.batch];
        panic!("batch {} (line {}): {}\n{}", g.own.batch + 1, b.line, ms_err(&e), b.text);
    }
    assert!(g.notes.iter().any(|n| n.text.starts_with("capy is ready")));
}
/// The tree, Columns, autocomplete, the context picker and the diagram, on the seed (run seed_script_runs first)
#[test]
#[ignore]
fn catalog_reads_the_seed() {
    // in a debug build the whole check's poll frame is too big for the test thread's 2 MB stack: its own thread, 16 MB
    let rt = || tokio::runtime::Builder::new_current_thread().enable_all().build().unwrap().block_on(catalog_checks());
    std::thread::Builder::new().stack_size(16 << 20).spawn(rt).unwrap().join().unwrap()
}

async fn catalog_checks() {
    let mut c = conn();
    c.id = "t".into();
    let state = DbState::default();
    // the test has no keychain: put the pool in place with the password
    let cfg = config(&c, "capy", pw());
    let first = dial(&cfg, false, None, Duration::from_secs(5)).await.expect("a SQL Server at YPACAPY_TEST_MSSQL");
    let open = Arc::new(SOpen::new(cfg, false, None, Duration::from_secs(5), first, "SQL Server".into()));
    state.keep::<SOpen>(("t".into(), "capy".into()), open.clone());

    let info = open_info(&state, &c, "capy").await.unwrap();
    assert_eq!(info.database, "capy");
    assert!(["dbo", "lab", "sanctuary", "shop"].iter().all(|s| info.schemas.iter().any(|x| x == s)), "{:?}", info.schemas);
    assert!(!info.schemas.iter().any(|s| s.starts_with("db_")));

    let objs = schema_objects(&state, &c, "capy", "sanctuary").await.unwrap();
    let feed = objs.tables.iter().find(|t| t.name == "feedings").unwrap();
    assert_eq!((feed.kind.as_str(), feed.estimate), ("table", Some(5000)));
    assert_eq!(objs.tables.iter().find(|t| t.name == "v_capybara_summary").unwrap().kind, "view");
    assert_eq!(objs.procedures.as_deref(), Some(&["capy_report".to_string()][..]));
    assert_eq!(objs.functions, ["capy_age"]);

    let cols = table_columns(&state, &c, "capy", "sanctuary", "capybaras").await.unwrap();
    let ty = |n: &str| cols.iter().find(|x| x.name == n).map(|x| (x.ty.clone(), x.primary)).unwrap();
    assert_eq!(ty("id"), ("int".into(), true));
    assert_eq!(ty("name"), ("nvarchar(60)".into(), false));
    assert_eq!(ty("weight_kg"), ("decimal(5,2)".into(), false));
    assert_eq!(ty("last_nap_at"), ("datetime2(3)".into(), false));
    assert_eq!(ty("photo"), ("varbinary(max)".into(), false));

    let t = table_info(&state, &c, "capy", "sanctuary", "capybaras").await.unwrap();
    let v = serde_json::to_value(&t).unwrap();
    let col_of = |n: &str| v["columns"].as_array().unwrap().iter().find(|x| x["name"] == n).cloned().unwrap();
    assert_eq!(col_of("mood")["default"], "'chill'");
    assert_eq!(col_of("habitat_id")["references"], "habitats.id");
    assert_eq!(col_of("bio")["nullable"], true);
    let idx = v["indexes"].as_array().unwrap();
    assert_eq!(idx[0]["primary"], true);
    assert!(idx.iter().any(|i| i["columns"] == "habitat_id, born_on desc"), "{idx:?}");
    let adopt = serde_json::to_value(table_info(&state, &c, "capy", "shop", "adoptions").await.unwrap()).unwrap();
    assert!(adopt["foreignKeys"].as_array().unwrap().iter().any(|k| k["references"] == "sanctuary.capybaras.id"));
    let items = serde_json::to_value(table_info(&state, &c, "capy", "shop", "order_items").await.unwrap()).unwrap();
    assert!(items["foreignKeys"].as_array().unwrap().iter().any(|k| k["onDelete"] == "cascade"));

    let d = serde_json::to_value(super::erd::sqlserver::diagram(&open, "shop", Some(&["adoptions".into()])).await.unwrap()).unwrap();
    let names: Vec<String> =
        d["tables"].as_array().unwrap().iter().map(|t| format!("{}.{}", t["schema"].as_str().unwrap(), t["name"].as_str().unwrap())).collect();
    assert!(names.contains(&"shop.adoptions".into()) && names.contains(&"sanctuary.capybaras".into()), "{names:?}");
    assert!(d["tables"].as_array().unwrap().iter().any(|t| t["name"] == "adoptions" && t["uniques"][0][0] == "capybara_id"));
    let whole = serde_json::to_value(super::erd::sqlserver::diagram(&open, "sanctuary", None).await.unwrap()).unwrap();
    assert!(whole["keys"].as_array().unwrap().iter().any(|k| k["table"] == "capybaras" && k["refTable"] == "capybaras"), "the self reference");
}

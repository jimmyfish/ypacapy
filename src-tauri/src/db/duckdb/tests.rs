use super::run::{missing_extension, run_error, DkErr};
use super::*;
use crate::guard::GuardState;
use crate::settings::SettingsState;
use crate::store::LocalStore;

#[test]
fn errors_read_as_duckdb_words_them() {
    let e = DkErr("Catalog Error: Table with name nope does not exist!\nDid you mean \"t\"?\n\nLINE 1: select * from nope\n                      ^".into());
    let c = super::super::tests::conn(Engine::Duckdb);
    let RunOutcome::Error(r) = run_error(&e, &c, 3, &[]) else { panic!() };
    assert_eq!((r.title.as_str(), r.message.as_str()), ("Table with name nope does not exist", "Table with name nope does not exist!"));
    let ext = "Missing Extension Error: File https://x/y.parquet requires the extension httpfs to be loaded\n\nPlease try installing and loading the httpfs extension by running:\nINSTALL httpfs;\nLOAD httpfs;";
    assert_eq!(missing_extension(ext).as_deref(), Some("httpfs"));
    assert_eq!(missing_extension("Catalog Error: nope"), None);
    let RunOutcome::Error(r) = run_error(&DkErr(ext.into()), &c, 1, &[]) else { panic!() };
    assert_eq!(r.title, "This query needs the httpfs extension");
    assert_eq!(r.recover, Some(Recover::Fix { command: "install httpfs;\nload httpfs;".into(), label: "Install httpfs".into() }));
    let ro = "Invalid Input Error: Cannot execute statement of type \"UPDATE\" on database \"f\" which is attached in read-only mode!";
    let RunOutcome::Error(r) = run_error(&DkErr(ro.into()), &c, 1, &[]) else { panic!() };
    assert_eq!(r.title, "This connection opens the file read only");
}

#[test]
fn the_lock_names_who_holds_it() {
    let text = "IO Error: Could not set lock on file \"/Users/rina/data/funnels.duckdb\": Conflicting lock is held in /opt/homebrew/bin/python3.12 (PID 41207) by user rina. See also https://duckdb.org/docs/stable/connect/concurrency";
    assert_eq!(
        lock_words(text, Path::new("/Users/rina/data/funnels.duckdb")).as_deref(),
        Some("python3.12 (PID 41207) has funnels.duckdb open to write, and DuckDB lets only one program in while it does. Close it there and try again.")
    );
    assert_eq!(lock_words("IO Error: something else", Path::new("/x")), None);
}

/// A folder of its own under the system's temp folder, empty, removed again when dropped
struct Scratch(PathBuf);

impl Scratch {
    fn new(name: &str) -> Self {
        let p = std::env::temp_dir().join(format!("ypacapy-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        Scratch(p)
    }
}

impl Drop for Scratch {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

fn dk_conn(id: &str, file: &Path, read_only: bool) -> Conn {
    let mut c = super::super::tests::conn(Engine::Duckdb);
    c.id = id.into();
    c.file = Some(file.display().to_string());
    c.read_only = read_only;
    c
}

/// The whole of it on files in a temp folder, removed afterwards: Test, opening, the run (limit, types, writes,
/// COPY, errors, the timeout), the tree, read only and an SQLite file. `cargo test duckdb`
#[tokio::test]
async fn duckdb_runs() {
    let dir = Scratch::new("duckdb");
    let path = dir.0.join("funnels.duckdb");
    let c = dk_conn("dk-1", &path, false);

    // Test never makes the file; Connect does
    let t = test(&c).await.unwrap();
    assert!(t.server.starts_with("DuckDB v"), "{}", t.server);
    assert!(t.note.as_deref().unwrap().starts_with("There's no file at "), "{:?}", t.note);
    assert_eq!(t.mismatch, Some(Mismatch::NoFile));
    assert!(!path.exists());
    let mut ro = dk_conn("dk-ro", &path, true);
    assert!(test(&ro).await.unwrap_err().contains("Read only opens a file that's there"));

    let state = DbState::default();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let req = |sql: &str, rows: Rows| RunRequest {
        run_id: "dk-run".into(),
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
    };
    let console = Rows::Console { offset: 0 };
    let go = |r: RunRequest, c: Conn| {
        let cx = Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
        async move { run(r, c, cx).await.unwrap() }
    };

    let RunOutcome::Done(d) = go(
        req(
            "create table countries (code varchar primary key, name varchar);\n\
             create table t (id integer primary key, s varchar, l varchar[], st struct(a int, b varchar), d decimal(18,2), h hugeint, ts timestamp, tz timestamptz, m map(varchar, int), b blob, dt date, country varchar references countries(code));\n\
             insert into countries values ('ID', 'Indonesia');\n\
             insert into t values (1, 'x', ['a', 'b'], {'a': 1, 'b': 'q'}, 1.5, 170141183460469231731687303715884105727, '2026-12-05 14:02:11.123', '2026-12-05 14:02:11+07', map {'k': 1}, '\\xAA'::blob, '2026-12-05', 'ID'), (2, null, [], null, null, null, null, null, null, null, null, null);\n\
             create view v as select id from t;\n\
             create macro twice(x) as x * 2",
            Rows::AsWritten,
        ),
        c.clone(),
    )
    .await
    else {
        panic!()
    };
    assert!(path.exists(), "Connect made the file");
    assert_eq!(d.affected, Some(3));
    assert!(d.ddl);
    let texts: Vec<&str> = d.messages.iter().map(|m| m.text.as_str()).collect();
    assert_eq!(texts, ["Done", "Done", "1 row affected", "2 rows affected", "Done", "Done"]);

    // a query: the row limit written in, DuckDB's types, every digit kept
    let RunOutcome::Done(d) = go(req("select * from t order by id", console), c.clone()).await else { panic!() };
    assert_eq!(d.limit, Some(100));
    assert!(d.messages[0].text.starts_with("No limit of its own"), "{:?}", d.messages);
    let s = &d.sets[0];
    let types: Vec<&str> = s.columns.iter().map(|c| c.ty.as_str()).collect();
    assert_eq!(
        types,
        [
            "integer",
            "varchar",
            "varchar[]",
            "struct(a integer, b varchar)",
            "decimal(18,2)",
            "hugeint",
            "timestamp",
            "timestamp with time zone",
            "map(varchar, integer)",
            "blob",
            "date",
            "varchar"
        ]
    );
    let row: Vec<Option<&str>> = s.rows[0].iter().map(|v| v.as_deref()).collect();
    assert_eq!(
        row,
        [
            Some("1"),
            Some("x"),
            Some("[a, b]"),
            Some("{a: 1, b: q}"),
            Some("1.50"),
            Some("170141183460469231731687303715884105727"),
            Some("2026-12-05 14:02:11.123"),
            Some("2026-12-05 07:02:11+00:00"),
            Some("{k: 1}"),
            Some("aa"),
            Some("2026-12-05"),
            Some("ID")
        ]
    );
    assert_eq!(s.rows[1][1], None);
    // a page: offset and limit
    let RunOutcome::Done(d) = go(req("from t select id order by id", Rows::Page { offset: 1, size: 1 }), c.clone()).await else { panic!() };
    assert_eq!((d.sets[0].rows.clone(), d.limit), (vec![vec![Some("2".to_string())]], Some(1)));
    // FROM-first, SUMMARIZE, DESCRIBE, SHOW, the macro, a sum's HUGEINT
    for q in ["summarize t", "describe t", "show tables", "select twice(21) as n", "select sum(id) as n from t"] {
        let RunOutcome::Done(d) = go(req(q, console), c.clone()).await else { panic!("{q}") };
        assert!(!d.sets.is_empty() && !d.sets[0].rows.is_empty(), "{q}");
    }
    let RunOutcome::Done(d) = go(req("select sum(id) as n from t", console), c.clone()).await else { panic!() };
    assert_eq!((d.sets[0].columns[0].ty.as_str(), d.sets[0].rows[0][0].as_deref()), ("hugeint", Some("3")));

    // COPY … TO writes a file; SET has nothing to count
    let csv = dir.0.join("t.csv");
    let RunOutcome::Done(d) = go(req(&format!("copy (select id from t) to '{}' (header);\nset threads = 2", csv.display()), Rows::AsWritten), c.clone()).await
    else {
        panic!()
    };
    let texts: Vec<&str> = d.messages.iter().map(|m| m.text.as_str()).collect();
    assert_eq!(texts, ["2 rows copied", "Done", "Done"]);
    assert_eq!(std::fs::read_to_string(&csv).unwrap(), "id\n1\n2\n");

    // an error: DuckDB's words, the run's lines before it kept
    let RunOutcome::Error(e) = go(req("select * from nope", console), c.clone()).await else { panic!() };
    assert!(e.title.starts_with("Table with name nope does not exist"), "{}", e.title);
    // an extension never comes on its own: the error offers to install it
    let RunOutcome::Error(e) = go(req("select * from 'https://data.capy.invalid/x.parquet'", console), c.clone()).await else { panic!() };
    assert_eq!(e.recover, Some(Recover::Fix { command: "install httpfs;\nload httpfs;".into(), label: "Install httpfs".into() }), "{e:?}");

    // the statement timeout interrupts it
    let mut slow = c.clone();
    slow.statement_timeout = Some(1);
    let t0 = Instant::now();
    let out = go(req("select sum(i) from range(1000000000000) r(i)", Rows::AsWritten), slow).await;
    assert!(matches!(out, RunOutcome::Cancelled { timeout: true, .. }), "timed out");
    assert!(t0.elapsed() < Duration::from_secs(5), "{:?}", t0.elapsed());

    // the tree: main first, the tables with DuckDB's estimate, the view, the macro, a table's keys
    let info = open_info(&state, &c).await.unwrap();
    assert_eq!((info.schemas[0].as_str(), info.default_schema.as_str()), ("main", "main"));
    assert!(info.server.starts_with("DuckDB v"));
    let objs = schema_objects(&state, &c, "main").await.unwrap();
    let names: Vec<(&str, &str, Option<i64>)> = objs.tables.iter().map(|t| (t.name.as_str(), t.kind.as_str(), t.estimate)).collect();
    assert_eq!(names, [("countries", "table", Some(1)), ("t", "table", Some(2)), ("v", "view", None)]);
    assert_eq!(objs.functions, ["twice"]);
    let ti = table_info(&state, &c, "main", "t").await.unwrap();
    assert_eq!(ti.columns.len(), 12);
    assert!(ti.columns[0].primary && !ti.columns[0].nullable);
    assert_eq!(ti.foreign_keys.len(), 1, "{:?}", ti.foreign_keys.iter().map(|k| (&k.column, &k.references)).collect::<Vec<_>>());
    assert_eq!((ti.foreign_keys[0].column.join(", "), ti.foreign_keys[0].references.as_str()), ("country".into(), "countries(code)"));
    let cols = table_columns(&state, &c, "main", "t").await.unwrap();
    assert_eq!((cols[0].name.as_str(), cols[0].primary, cols[1].primary), ("id", true, false));

    // one file can't be open both ways in this process; once the read-write one closes, read only opens it
    assert!(state.open::<DkOpen>(&ro, "").await.err().unwrap().message.contains("already open read-write"));
    crate::db::kept::close::<DkOpen>(&state, &c.id);
    let t = test(&ro).await.unwrap();
    assert_eq!(t.note.as_deref(), Some("2 tables and 1 view in main"));
    ro.statement_timeout = Some(5);
    let RunOutcome::Error(e) = go(req("update t set s = 'y' where id = 2", console), ro.clone()).await else { panic!() };
    assert_eq!(e.title, "This connection opens the file read only");
    let RunOutcome::Done(d) = go(req("select count(*) from t", console), ro.clone()).await else { panic!() };
    assert_eq!(d.sets[0].rows[0][0].as_deref(), Some("2"));
    crate::db::kept::close::<DkOpen>(&state, &ro.id);

    // an SQLite file says so
    let lite = dir.0.join("chinook.db");
    std::fs::write(&lite, b"SQLite format 3\0and the rest").unwrap();
    let t = test(&dk_conn("dk-lite", &lite, false)).await.unwrap();
    assert_eq!((t.note.as_deref(), t.mismatch), (Some(SQLITE_FILE), Some(Mismatch::Engine { engine: Engine::Sqlite })));
    assert_eq!(state.open::<DkOpen>(&dk_conn("dk-lite", &lite, false), "").await.err().map(|e| e.message).as_deref(), Some(SQLITE_FILE));
    drop(state);
    drop(dir);
}

/// Another program has the file open to write: Test and Connect name it (a DuckDB driver of its own, started here
/// outside the app's file registry and holding the file read-write), and Read only can't get in either
#[tokio::test]
async fn another_program_holds_it() {
    use std::io::{BufRead, BufReader, Write};
    let dir = Scratch::new("duckdb-lock");
    let path = dir.0.join("held.duckdb");
    let mut child = std::process::Command::new(crate::drivers::duckdb_path().unwrap())
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    let open = serde_json::json!({ "id": 1, "op": "open", "path": path.display().to_string(), "read_only": false, "extensions": false });
    let mut stdin = child.stdin.take().unwrap();
    writeln!(stdin, "{open}").unwrap();
    stdin.flush().unwrap();
    // its answer to the open: the lock is held from here on
    let mut line = String::new();
    BufReader::new(child.stdout.take().unwrap()).read_line(&mut line).unwrap();
    assert!(line.contains("\"ok\""), "{line}");
    let rw = test(&dk_conn("dk-held", &path, false)).await.unwrap_err();
    let ro = test(&dk_conn("dk-held-ro", &path, true)).await.unwrap_err();
    drop(stdin);
    let _ = child.kill();
    let _ = child.wait();
    assert!(rw.contains(&format!("(PID {}) has held.duckdb open to write", child.id())), "{rw}");
    assert!(rw.ends_with("Close it there and try again."), "{rw}");
    assert!(ro.contains("has held.duckdb open to write"), "{ro}");
    drop(dir);
}

/// Grid saves, the column editor's ALTERs and the ER diagram on a file in a temp folder, removed afterwards:
/// a save that misses rolls back, an ALTER that DuckDB refuses rolls back the ones before it, and the Indexes tab
/// tells a key's index from one CREATE INDEX made. `cargo test duckdb`
#[tokio::test]
async fn duckdb_edits_and_diagram() {
    let dir = Scratch::new("duckdb-edits");
    let path = dir.0.join("shelter.duckdb");
    let c = dk_conn("dk-ed", &path, false);
    let state = DbState::default();
    let (settings, guard, store) = (SettingsState::default(), GuardState::default(), LocalStore::default());
    let cx = || Ctx { db: &state, settings: &settings, guard: &guard, store: &store };
    let req = |sql: &str| RunRequest {
        run_id: "dk-ed".into(),
        conn_id: c.id.clone(),
        database: None,
        schema: None,
        sql: sql.into(),
        rows: Rows::AsWritten,
        approval: None,
        history: false,
        label: None,
        strong: None,
        rowids: false,
    };
    let RunOutcome::Done(_) = run(
        req("create table habitats (code varchar primary key, name varchar);\n\
             create table capys (id integer primary key, name varchar, mood varchar, habitat varchar references habitats(code), tag varchar unique);\n\
             create table plain (a integer, b varchar);\n\
             create table indexed (a integer, b varchar);\n\
             create index indexed_b on indexed(b);\n\
             insert into habitats values ('river', 'River'), ('marsh', 'Marsh');\n\
             insert into capys values (1, 'Bo', 'chill', 'river', 't1'), (2, 'Pip', null, 'marsh', 't2');\n\
             insert into plain values (1, 'x'), (2, null);\n\
             insert into indexed values (1, 'x')"),
        c.clone(),
        cx(),
    )
    .await
    .unwrap() else {
        panic!()
    };
    let save = |stmts: &[&str], ddl: bool| EditRequest {
        conn_id: c.id.clone(),
        database: None,
        statements: stmts.iter().map(|s| s.to_string()).collect(),
        approval: None,
        ddl,
        table: "capys".into(),
        ..Default::default()
    };
    let one = |sql: &str| {
        let state = &state;
        let c = c.clone();
        let sql = sql.to_string();
        async move { state.open::<DkOpen>(&c, "").await.unwrap().rows(&sql, &[]).await.unwrap() }
    };

    // the grid's save, as editPlan writes it: string literals for every value, keyed by the primary key
    let out = apply_edits(
        save(
            &[
                "update \"main\".\"capys\" set \"mood\" = 'zoomy' where \"id\" = '1'",
                "update \"main\".\"capys\" set \"id\" = '20', \"mood\" = null where \"id\" = '2'",
            ],
            false,
        ),
        &c,
        cx(),
    )
    .await
    .unwrap();
    let RunOutcome::Done(d) = out.outcome else { panic!("{:?}", serde_json::to_value(&out.outcome).unwrap()) };
    assert_eq!(d.affected, Some(2));
    assert_eq!(one("select id::varchar, mood from capys order by id").await, [vec![Some("1".into()), Some("zoomy".into())], vec![Some("20".into()), None]]);

    // a miss rolls back what ran before it
    let out = apply_edits(save(&["update capys set mood = 'sleepy' where id = '1'", "delete from capys where id = '99'"], false), &c, cx()).await.unwrap();
    let RunOutcome::Error(e) = out.outcome else { panic!() };
    assert_eq!((e.title.as_str(), out.statement), ("A row to change was not found", Some(1)));
    assert_eq!(one("select mood from capys where id = 1").await, [vec![Some("zoomy".into())]]);
    // one that fails in the middle rolls back the one before it, and the one after never runs
    let out = apply_edits(
        save(
            &[
                "update capys set mood = 'sleepy' where id = '1'",
                "update capys set no_such_column = 1 where id = '20'",
                "update capys set mood = 'wet' where id = '20'",
            ],
            false,
        ),
        &c,
        cx(),
    )
    .await
    .unwrap();
    assert!(matches!(out.outcome, RunOutcome::Error(_)), "{:?}", serde_json::to_value(&out.outcome).unwrap());
    assert_eq!(out.statement, Some(1));
    assert_eq!(one("select id::varchar, mood from capys order by id").await, [vec![Some("1".into()), Some("zoomy".into())], vec![Some("20".into()), None]]);
    let out = apply_edits(save(&["delete from capys where id = '20'"], false), &c, cx()).await.unwrap();
    assert!(matches!(out.outcome, RunOutcome::Done(_)));

    // the column editor's ALTERs, as alter.ts writes them for DuckDB: renames first, one change per statement
    let alters = [
        "ALTER TABLE \"main\".\"plain\" RENAME COLUMN \"b\" TO \"label\"",
        "ALTER TABLE \"main\".\"plain\" ALTER COLUMN \"a\" TYPE bigint",
        "ALTER TABLE \"main\".\"plain\" ALTER COLUMN \"a\" SET NOT NULL",
        "ALTER TABLE \"main\".\"plain\" ALTER COLUMN \"label\" SET DEFAULT 'none'",
        "ALTER TABLE \"main\".\"plain\" ADD COLUMN \"kind\" varchar NOT NULL DEFAULT 'wild'",
    ];
    let out = apply_edits(save(&alters, true), &c, cx()).await.unwrap();
    let RunOutcome::Done(d) = out.outcome else { panic!("{:?}", serde_json::to_value(&out.outcome).unwrap()) };
    assert_eq!(d.messages[0].text, "5 statements ran");
    let info = serde_json::to_value(table_info(&state, &c, "main", "plain").await.unwrap()).unwrap();
    let cols: Vec<(String, String, bool, String)> = info["columns"]
        .as_array()
        .unwrap()
        .iter()
        .map(|x| {
            (
                x["name"].as_str().unwrap().into(),
                x["type"].as_str().unwrap().into(),
                x["nullable"].as_bool().unwrap(),
                x["default"].as_str().unwrap_or("").into(),
            )
        })
        .collect();
    assert_eq!(
        cols,
        [
            ("a".into(), "bigint".into(), false, "".into()),
            ("label".into(), "varchar".into(), true, "'none'".into()),
            ("kind".into(), "varchar".into(), false, "'wild'".into())
        ]
    );

    // a table with an index CREATE INDEX made takes new columns only; what ran before the refusal rolls back
    let out = apply_edits(save(&["ALTER TABLE indexed ADD COLUMN z integer", "ALTER TABLE indexed RENAME COLUMN a TO aa"], true), &c, cx()).await.unwrap();
    let RunOutcome::Error(e) = out.outcome else { panic!() };
    assert!(e.title.contains("depend on it"), "{}", e.title);
    assert_eq!(out.statement, Some(1));
    let info = serde_json::to_value(table_info(&state, &c, "main", "indexed").await.unwrap()).unwrap();
    assert_eq!(info["columns"].as_array().unwrap().len(), 2, "the added column rolled back");
    assert_eq!(info["indexes"][0]["columns"], "b");
    assert_eq!(info["indexes"][0]["method"], "art");
    let keys = serde_json::to_value(table_info(&state, &c, "main", "capys").await.unwrap()).unwrap();
    let idx: Vec<(&str, &str)> = keys["indexes"].as_array().unwrap().iter().map(|i| (i["columns"].as_str().unwrap(), i["method"].as_str().unwrap())).collect();
    assert_eq!(idx, [("id", "constraint"), ("tag", "constraint")]);
    // the rules the column editor holds to (alter.ts noDrop, locked), as DuckDB has them
    let refused = [
        "ALTER TABLE capys DROP COLUMN tag",
        "ALTER TABLE capys DROP COLUMN habitat",
        "ALTER TABLE capys DROP COLUMN mood",
        "ALTER TABLE capys ALTER COLUMN tag TYPE varchar(9)",
        "ALTER TABLE capys ALTER COLUMN id TYPE bigint",
        "ALTER TABLE capys RENAME COLUMN habitat TO home",
        "ALTER TABLE capys ALTER COLUMN habitat TYPE varchar(5)",
        // another table's foreign key points at habitats
        "ALTER TABLE habitats RENAME COLUMN name TO title",
    ];
    for s in refused {
        let out = apply_edits(save(&[s], true), &c, cx()).await.unwrap();
        assert!(matches!(out.outcome, RunOutcome::Error(_)), "{s} should fail");
    }
    let fine = [
        "ALTER TABLE capys RENAME COLUMN mood TO vibe",
        "ALTER TABLE capys RENAME COLUMN tag TO label",
        "ALTER TABLE capys ALTER COLUMN vibe SET DEFAULT 'chill'",
        "ALTER TABLE capys ALTER COLUMN habitat SET NOT NULL",
    ];
    let out = apply_edits(save(&fine, true), &c, cx()).await.unwrap();
    assert!(matches!(out.outcome, RunOutcome::Done(_)), "{:?}", serde_json::to_value(&out.outcome).unwrap());

    // the ER diagram: every table, the key with its columns pairwise, the unique constraint; links for the picker
    let open = state.open::<DkOpen>(&c, "").await.unwrap();
    let d = serde_json::to_value(crate::db::erd::duckdb::diagram(&open, "main", None).await.unwrap()).unwrap();
    let names: Vec<&str> = d["tables"].as_array().unwrap().iter().map(|t| t["name"].as_str().unwrap()).collect();
    assert_eq!(names, ["capys", "habitats", "indexed", "plain"]);
    let capys = &d["tables"][0];
    assert_eq!(capys["columns"][0]["primary"], true);
    assert_eq!(capys["uniques"], serde_json::json!([["label"]]));
    let k = &d["keys"][0];
    assert_eq!((k["table"].as_str(), k["refTable"].as_str()), (Some("capys"), Some("habitats")));
    assert_eq!((k["columns"].clone(), k["refColumns"].clone()), (serde_json::json!(["habitat"]), serde_json::json!(["code"])));
    let picked = serde_json::to_value(crate::db::erd::duckdb::diagram(&open, "main", Some(&["plain".into()])).await.unwrap()).unwrap();
    assert_eq!(picked["tables"].as_array().unwrap().len(), 1);
    assert_eq!(crate::db::erd::duckdb::links(&open, "main").await.unwrap(), [["capys".to_string(), "habitats".to_string()]]);
    drop(open);
    crate::db::kept::close::<DkOpen>(&state, &c.id);
    drop(dir);
}

// ---------- the driver quitting ----------

/// A helper of the test's own: `sh -c script` wired up the way Db::start wires the real one (its stdin from a task
/// of its own, its answers, stderr and exit watched), so a crash can be had on cue without pointing
/// YPACAPY_DUCKDB_DRIVER anywhere (env is the whole test process's, and other tests spawn the real helper meanwhile)
fn fake_db(script: &str) -> Db {
    let mut child =
        Command::new("sh").args(["-c", script]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped()).kill_on_drop(true).spawn().unwrap();
    let (mut stdin, stdout, stderr) = (child.stdin.take().unwrap(), child.stdout.take().unwrap(), child.stderr.take().unwrap());
    let (lines, mut out) = mpsc::unbounded_channel::<String>();
    tokio::spawn(async move {
        while let Some(l) = out.recv().await {
            if stdin.write_all(l.as_bytes()).await.is_err() {
                break;
            }
        }
    });
    let waiting = Arc::new(StdMutex::new(Waiting::default()));
    let (kill, killed) = oneshot::channel();
    let (done, exited) = watch::channel(false);
    tokio::spawn(watch_over(child, stdout, stderr, killed, waiting.clone(), done));
    Db { lines, waiting, next: AtomicU64::new(1), kill: StdMutex::new(Some(kill)), exited, read_only: false }
}

/// What the fake answers Hello with
const HELLO: &str = r#"{"id":1,"ok":{"kind":"hello","protocol":1,"driver":"0.1.8","duckdb":"v2.0.1"}}"#;

/// A helper that answers Hello, then dies of a signal while the next request waits: that request, and every one
/// after, fails with the quit's words and what it said on stderr last
#[cfg(unix)]
#[tokio::test]
async fn a_crash_fails_what_waits_on_it() {
    let db = fake_db(&format!("read line; printf '%s\\n' '{HELLO}'; read line; echo 'boom on the way out' >&2; kill -SEGV $$"));
    assert!(matches!(db.call(Op::Hello).await, Ok(Reply::Hello { protocol: 1, .. })));
    let e = db.call(Op::Read { sql: "select 1".into(), params: vec![] }).await.unwrap_err();
    assert_eq!(e, "The DuckDB driver quit: signal 11 (SIGSEGV)\nboom on the way out");
    assert!(e.starts_with(DUCKDB_QUIT));
    // gone for good: the next call fails at once with the same words
    let t0 = Instant::now();
    assert_eq!(db.call(Op::Read { sql: "select 1".into(), params: vec![] }).await.unwrap_err(), e);
    assert!(t0.elapsed() < Duration::from_secs(1));
    assert!(!db.alive());
}

/// An exit with a code says the code; nothing on stderr adds no lines
#[cfg(unix)]
#[tokio::test]
async fn an_exit_says_its_code() {
    let db = fake_db(&format!("read line; printf '%s\\n' '{HELLO}'; read line; exit 3"));
    assert!(db.call(Op::Hello).await.is_ok());
    assert_eq!(db.call(Op::Progress { sid: 1 }).await.unwrap_err(), "The DuckDB driver quit: exit code 3");
    assert!(!db.alive());
}

/// The words for each way out, and only the last STDERR_KEEP lines of stderr, blank ones dropped
#[cfg(unix)]
#[test]
fn quit_words_name_the_signal() {
    use std::os::unix::process::ExitStatusExt;
    let none = VecDeque::new();
    assert_eq!(quit_words(Ok(ExitStatus::from_raw(11)), &none), "The DuckDB driver quit: signal 11 (SIGSEGV)");
    assert_eq!(quit_words(Ok(ExitStatus::from_raw(6)), &none), "The DuckDB driver quit: signal 6 (SIGABRT)");
    assert_eq!(quit_words(Ok(ExitStatus::from_raw(9)), &none), "The DuckDB driver quit: signal 9 (SIGKILL)");
    assert_eq!(quit_words(Ok(ExitStatus::from_raw(31)), &none), "The DuckDB driver quit: signal 31");
    assert_eq!(quit_words(Ok(ExitStatus::from_raw(1 << 8)), &none), "The DuckDB driver quit: exit code 1");
    let tail: VecDeque<String> = ["", "  libc++abi: terminating  ", "Assertion failed"].map(String::from).into();
    assert_eq!(quit_words(Ok(ExitStatus::from_raw(6)), &tail), "The DuckDB driver quit: signal 6 (SIGABRT)\nlibc++abi: terminating\nAssertion failed");
}

/// A run whose driver quit under it: DuckDB stopped, with Reconnect (the next use starts a fresh helper), and the
/// quit's words kept for the frontend to tell it from DuckDB's own errors
#[test]
fn a_run_that_lost_its_driver_says_duckdb_stopped() {
    let c = super::super::tests::conn(Engine::Duckdb);
    let e = DkErr("The DuckDB driver quit: signal 11 (SIGSEGV)".into());
    let RunOutcome::Error(r) = run_error(&e, &c, 2400, &[]) else { panic!() };
    assert_eq!(r.title, "DuckDB stopped");
    assert_eq!(r.recover, Some(Recover::Reconnect));
    assert!(r.message.starts_with(DUCKDB_QUIT), "{}", r.message);
    // DuckDB's own errors never read as a crash
    let RunOutcome::Error(r) = run_error(&DkErr("Catalog Error: Table with name nope does not exist!".into()), &c, 1, &[]) else { panic!() };
    assert_ne!(r.title, "DuckDB stopped");
    assert_ne!(r.recover, Some(Recover::Reconnect));
}

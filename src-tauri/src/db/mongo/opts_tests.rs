//! Regression tests: what MongoDB's connect calls lost, the Host field's seed list with IPv6, and the console's
//! find and aggregate options reaching the server (or being refused), never dropped on the way.

use std::sync::Mutex as StdMutex;

use mongodb::event::command::CommandEvent;
use mongodb::event::EventHandler;
use mongodb::options::ServerAddress;

use super::exec::{exec, plan};
use super::*;

fn conn_at(host: &str, port: Option<u16>) -> Conn {
    let port = port.map(|p| format!("port = {p}\n")).unwrap_or_default();
    toml::from_str(&format!("id = \"\"\nname = \"test\"\nengine = \"mongo\"\nhost = \"{host}\"\n{port}connectTimeout = 5\n")).unwrap()
}

/// The seed list the driver was given, as (host without brackets, port)
async fn seeds(host: &str, port: Option<u16>) -> Vec<(String, u16)> {
    let o = client_options(&conn_at(host, port), None).await.unwrap_or_else(|e| panic!("{host}: {e}"));
    o.hosts
        .iter()
        .map(|a| match a {
            ServerAddress::Tcp { host, port } => (host.trim_matches(['[', ']']).to_string(), port.unwrap_or(27017)),
            other => panic!("not a TCP address: {other:?}"),
        })
        .collect()
}

// ---------- A1: lost() ----------

#[test]
fn lost_is_nothing_answering_not_a_refusal() {
    assert!(lost(&MError::from(std::io::ErrorKind::ConnectionRefused)));
    assert!(lost(&MError::from(std::io::ErrorKind::TimedOut)));
    assert!(!lost(&MError::custom("not the network")));
}

#[tokio::test]
async fn a_bad_option_is_not_lost() {
    let e = ClientOptions::parse("mongodb://localhost/?authMechanism=NOPE").await.expect_err("no such mechanism");
    assert!(!lost(&e));
}

// ---------- A8: IPv6 in the seed list ----------

#[tokio::test]
async fn ipv6_seeds_keep_their_host_and_port() {
    // a bare IPv6 address takes the Port field: not host "::" port 1
    assert_eq!(seeds("::1", None).await, vec![("::1".to_string(), 27017)]);
    assert_eq!(seeds("::1", Some(27018)).await, vec![("::1".to_string(), 27018)]);
    // bracketed, with and without its own port
    assert_eq!(seeds("[::1]:27017", Some(1)).await, vec![("::1".to_string(), 27017)]);
    assert_eq!(seeds("[::1]", Some(27019)).await, vec![("::1".to_string(), 27019)]);
    // a list mixing both, and the IPv4 / name forms as before
    assert_eq!(seeds("[::1]:27020, ::1", Some(27021)).await, vec![("::1".to_string(), 27020), ("::1".to_string(), 27021)]);
    assert_eq!(seeds("h1:27018,h2", Some(27017)).await, vec![("h1".to_string(), 27018), ("h2".to_string(), 27017)]);
}

// ---------- A4: find().maxTimeMS(), aggregate's maxTimeMS, comment and hint ----------

/// A MongoDB to run against, as in tests.rs: YPACAPY_TEST_MONGO=localhost:27017 cargo test --lib mongo -- --ignored
fn live() -> Conn {
    conn_at(&std::env::var("YPACAPY_TEST_MONGO").unwrap_or_else(|_| "localhost:27017".into()), None)
}

/// Runs one console statement on ypacapy_test and gives back how it ended and every command the driver started
async fn sent(src: &str) -> (Result<(), String>, Vec<Document>) {
    let mut o = client_options(&live(), None).await.unwrap();
    let seen = Arc::new(StdMutex::new(vec![]));
    let s = seen.clone();
    o.command_event_handler = Some(EventHandler::callback(move |e: CommandEvent| {
        if let CommandEvent::Started(ev) = e {
            s.lock().unwrap().push(ev.command);
        }
    }));
    let client = Client::with_options(o).unwrap();
    let db = client.database("ypacapy_test");
    db.collection::<Document>("opts").insert_one(doc! { "n": 1 }).await.expect("a MongoDB at YPACAPY_TEST_MONGO");
    let cmd = shell::parse_command(src).unwrap();
    // the statement timeout is far above the maxTimeMS asked for, so the one sent is the statement's own
    let r = match plan(&cmd, 50, 0, Duration::from_secs(60)) {
        Ok(p) => exec(&db, &client, p).await.map(|_| ()).map_err(|e| panic!("{src}: {}", err_text(&e))),
        Err(m) => Err(m),
    };
    let cmds = seen.lock().unwrap().clone();
    (r, cmds)
}

/// The option reached the server on the `name` command, or Capy refused the statement naming it. Dropped is the bug.
fn applied_or_refused(src: &str, got: (Result<(), String>, Vec<Document>), name: &str, option: &str, check: impl Fn(&Bson) -> bool) {
    match &got.0 {
        Err(why) => assert!(why.contains(option), "{src}: refused, but without naming {option}: {why}"),
        Ok(()) => {
            let c = got.1.iter().find(|c| c.contains_key(name)).unwrap_or_else(|| panic!("{src}: no {name} command was sent"));
            let v = c.get(option).unwrap_or_else(|| panic!("{src}: {option} was dropped: {c}"));
            assert!(check(v), "{src}: {option} sent as {v}");
        }
    }
}

#[tokio::test]
#[ignore]
async fn find_max_time_ms_is_sent_or_refused() {
    let src = "db.opts.find({}).maxTimeMS(1234)";
    applied_or_refused(src, sent(src).await, "find", "maxTimeMS", |v| num(Some(v)) == Some(1234));
}

#[tokio::test]
#[ignore]
async fn aggregate_options_are_sent_or_refused() {
    let src = "db.opts.aggregate([{ $match: {} }], { maxTimeMS: 1234 })";
    applied_or_refused(src, sent(src).await, "aggregate", "maxTimeMS", |v| num(Some(v)) == Some(1234));
    let src = "db.opts.aggregate([{ $match: {} }], { comment: \"capy-test\" })";
    applied_or_refused(src, sent(src).await, "aggregate", "comment", |v| v.as_str() == Some("capy-test"));
    let src = "db.opts.aggregate([{ $match: {} }], { hint: { _id: 1 } })";
    applied_or_refused(src, sent(src).await, "aggregate", "hint", |v| v.as_document().is_some_and(|d| num(d.get("_id")) == Some(1)));
    let src = "db.opts.aggregate([{ $match: {} }], { hint: \"_id_\" })";
    applied_or_refused(src, sent(src).await, "aggregate", "hint", |v| v.as_str() == Some("_id_"));
}

// ---------- options Capy doesn't pass on ----------

#[test]
fn an_option_that_isnt_passed_is_refused() {
    let planned = |sql: &str| plan(&super::shell::parse_command(sql).unwrap(), 0, 0, Duration::ZERO).map(|_| ());
    for (sql, says) in [
        ("db.t.deleteMany({ a: 1 }, { collation: { locale: 'en' } })", "Capy doesn't pass the option collation to deleteMany() yet"),
        ("db.t.insertMany([{ a: 1 }], { ordered: false })", "Capy doesn't pass the option ordered to insertMany() yet"),
        ("db.t.countDocuments({}, { limit: 5 })", "Capy doesn't pass the option limit to countDocuments() yet"),
        ("db.t.updateOne({ a: 1 }, { $set: { a: 2 } }, {}, 1)", "updateOne() takes at most 3 arguments; Capy doesn't pass the rest"),
    ] {
        assert_eq!(planned(sql).unwrap_err(), says, "{sql}");
    }
    for sql in [
        "db.t.deleteMany({ a: 1 })",
        "db.t.insertMany([{ a: 1 }], {})",
        "db.t.findOne({ a: 1 }, { a: 1 })",
        "db.t.distinct('a', {})",
        "db.t.getIndexes()",
        "db.t.stats()",
    ] {
        planned(sql).unwrap_or_else(|e| panic!("{sql}: {e}"));
    }
}

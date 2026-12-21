use super::exec::{exec, plan, Out};
use super::*;

/// A MongoDB to run against, with nothing in it worth keeping: it uses the database ypacapy_test.
/// YPACAPY_TEST_MONGO=localhost:27017 cargo test --lib mongo -- --ignored
fn conn() -> Conn {
    let host = std::env::var("YPACAPY_TEST_MONGO").unwrap_or_else(|_| "localhost:27017".into());
    toml::from_str(&format!("id = \"\"\nname = \"test\"\nengine = \"mongo\"\nhost = \"{host}\"\nconnectTimeout = 5\n")).unwrap()
}

async fn run(state: &DbState, c: &Conn, src: &str, limit: usize) -> Result<Out, MError> {
    let open = state.open::<MOpen>(c, "").await.unwrap();
    let cmd = shell::parse_command(src).unwrap();
    let p = plan(&cmd, limit, 0, Duration::from_secs(10)).unwrap();
    exec(&open.client.database("ypacapy_test"), &open.client, p).await
}

#[tokio::test]
#[ignore]
async fn console_against_a_server() {
    let (state, c) = (DbState::default(), conn());
    let open = state.open::<MOpen>(&c, "").await.expect("a MongoDB at YPACAPY_TEST_MONGO");
    assert!(open.server.starts_with("MongoDB "));
    open.client.database("ypacapy_test").drop().await.unwrap();

    let w =
        run(&state, &c, r#"db.orders.insertMany([{ n: 1, s: "paid", at: ISODate("2026-11-01") }, { n: 2, s: "paid" }, { n: 3, s: "lost", tags: ["a"] }])"#, 0)
            .await
            .unwrap();
    assert_eq!(w.affected, Some(3));

    // a find without a limit gets the row limit, and says so
    let f = run(&state, &c, "db.orders.find({ s: 'paid' }).sort({ n: -1 })", 1).await.unwrap();
    let (docs, _) = f.docs.unwrap();
    assert_eq!(docs.len(), 1);
    assert_eq!(docs[0].get_i32("n").unwrap(), 2);
    assert_eq!(f.limit, Some(1));

    // a pipeline without $limit gets one; with $merge it writes and gets none
    let a = run(&state, &c, "db.orders.aggregate([{ $match: {} }])", 2).await.unwrap();
    assert_eq!(a.docs.unwrap().0.len(), 2);
    let m = run(&state, &c, "db.orders.aggregate([{ $group: { _id: '$s', c: { $sum: 1 } } }, { $merge: { into: 'by_status' } }])", 2).await.unwrap();
    assert!(m.ddl && m.docs.is_none());

    // the server's own error, by its code name
    let Err(e) = run(&state, &c, "db.orders.find({ s: { $inn: ['paid'] } })", 10).await else { panic!("the server's error") };
    assert_eq!(code_name(&e), Some("BadValue"));

    let d = run(&state, &c, "db.orders.deleteMany({ s: 'lost' })", 0).await.unwrap();
    assert_eq!(d.affected, Some(1));

    // the tree, indexes and Info
    let objs = collections(&state, &c, "ypacapy_test").await.unwrap();
    assert!(objs.tables.iter().any(|t| t.name == "orders" && t.estimate == Some(2)));
    let ix = indexes(&state, &c, "ypacapy_test", "orders").await.unwrap();
    assert_eq!(ix.indexes[0].name, "_id_");
    // Info: the server's own numbers, summed from $collStats
    let st = stats(&open.client.database("ypacapy_test"), "orders").await.unwrap();
    assert_eq!((st.kind.as_str(), st.count), ("collection", Some(2)));
    assert!(st.data_size.unwrap() > 0 && st.storage_size.is_some() && st.index_size.is_some());
    assert_eq!(st.indexes[0].0, "_id_");
    open.client.database("ypacapy_test").drop().await.unwrap();
}

/// A find's skip and limit as the command explain() sends: skip as written, a negative limit as its size in one batch
#[test]
fn find_command_keeps_skip_and_a_negative_limit_is_one_batch() {
    use mongodb::bson::Bson;
    let num = |b: Option<&Bson>| match b {
        Some(Bson::Int32(n)) => Some(*n as i64),
        Some(Bson::Int64(n)) => Some(*n),
        Some(Bson::Double(f)) => Some(*f as i64),
        _ => None,
    };
    let f = super::find::Find { filter: doc! { "s": "paid" }, skip: Some(500), limit: Some(10), ..Default::default() };
    let c = f.command("orders");
    assert_eq!(c.get_str("find").unwrap(), "orders");
    assert_eq!(num(c.get("skip")), Some(500), "{c}");
    assert_eq!(num(c.get("limit")), Some(10), "{c}");
    assert!(c.get("singleBatch").is_none(), "{c}");

    let f = super::find::Find { filter: doc! {}, limit: Some(-5), ..Default::default() };
    let c = f.command("orders");
    assert_eq!(num(c.get("limit")), Some(5), "{c}");
    assert!(c.get_bool("singleBatch").unwrap(), "{c}");
    assert!(c.get("skip").is_none(), "{c}");
}

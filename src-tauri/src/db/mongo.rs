//! MongoDB, through the official driver: one Client per connection, opened on demand, kept for the session.
//! The same rule as the SQL engines: ypacapy only runs catalog reads and limited reads on its own.
//! - the tree lists collections (listCollections) and their estimatedDocumentCount, which reads collection
//!   metadata and scans nothing; a database with more than ESTIMATE_MAX collections shows no estimates
//! - a collection opens with find(filter).limit(n), no sort it was not given
//! - Info is one $collStats (storage stats are metadata), read when the dialog opens and on Refresh
//! - indexes are listIndexes
//!
//! The console takes mongosh text (`shell` parses it). Each run carries maxTimeMS, so the statement
//! timeout stops the work on the server, not only the wait here.
//!
//! This file holds the connection, its errors, the tree, Info and the tab's count. `exec` runs one statement of the
//! console, `find` is a find as both the console and the tab send it, `run` is the console's run and the collection
//! tab's find.

use mongodb::bson::{doc, Bson, Document};
use mongodb::error::{Error as MError, ErrorKind, WriteFailure};
use mongodb::options::{AuthMechanism, ClientOptions, Credential, ReadPreference, SelectionCriteria, ServerAddress, Socks5Proxy, Tls, TlsOptions};
use mongodb::{Client, Database, IndexModel};

use super::page::{self, page_err, DriverErr, PageErr};
use super::*;
use crate::conns::TlsMode;

mod exec;
mod find;
mod run;
pub(crate) mod shell;

#[cfg(test)]
mod opts_tests;
#[cfg(test)]
mod shell_tests;
#[cfg(test)]
mod tests;

pub use run::run;

use run::mongo_find_in;

/// Above this many collections the tree shows no estimates: each is one more round trip
const ESTIMATE_MAX: usize = 100;

pub struct MOpen {
    pub client: Client,
    /// "MongoDB 7.0.14"
    pub server: String,
}

/// maxTimeMS for the statement timeout: a day when there is none, so the server never waits on its own
fn max_time(timeout_s: u64) -> Duration {
    Duration::from_secs(if timeout_s > 0 { timeout_s } else { 24 * 3600 })
}

fn secs(n: Option<u32>, default: u64) -> Duration {
    Duration::from_secs(n.filter(|s| *s > 0).map(u64::from).unwrap_or(default))
}

/// The driver's options from a connection's fields. The password never goes into a URI.
async fn client_options(conn: &Conn, password: Option<String>) -> Result<ClientOptions, String> {
    let host = host_of(conn);
    let uri = if conn.srv {
        format!("mongodb+srv://{host}/")
    } else {
        // a seed list stays as typed: h1:27017,h2:27017; a host without a port takes the Port field
        format!("mongodb://{}/", seed_list(conn).join(","))
    };
    let mut o = ClientOptions::parse(&uri).await.map_err(|e| err_text(&e))?;
    o.app_name = Some(trimmed(&conn.app_name).unwrap_or_else(|| "ypacapy".into()));
    let wait = conn.connect_wait();
    o.connect_timeout = Some(wait);
    o.server_selection_timeout = Some(wait);
    o.heartbeat_freq = Some(secs(conn.server_check, 60));
    o.max_pool_size = Some(4);
    if let Some(rs) = trimmed(&conn.replica_set) {
        o.repl_set_name = Some(rs);
    }
    if conn.direct {
        o.direct_connection = Some(true);
    }
    if let Some(rp) = trimmed(&conn.read_pref) {
        let pref = match rp.as_str() {
            "primaryPreferred" => ReadPreference::PrimaryPreferred { options: None },
            "secondary" => ReadPreference::Secondary { options: None },
            "secondaryPreferred" => ReadPreference::SecondaryPreferred { options: None },
            "nearest" => ReadPreference::Nearest { options: None },
            _ => ReadPreference::Primary,
        };
        o.selection_criteria = Some(SelectionCriteria::ReadPreference(pref));
    }
    let ca = trimmed(&conn.ssl_ca).map(|c| crate::paths::expand_tilde(&c));
    let cert = trimmed(&conn.tls_cert).map(|c| crate::paths::expand_tilde(&c));
    // an off nobody picked stays unset: no choice, the driver's own default
    let tls = Some(conn.tls_mode()).filter(|m| conn.tls.is_some() || *m != TlsMode::Off);
    match tls {
        Some(TlsMode::Off) => o.tls = Some(Tls::Disabled),
        Some(mode) => {
            let mut t = TlsOptions::default();
            t.ca_file_path = ca;
            t.cert_key_file_path = cert.clone();
            if mode == TlsMode::Insecure {
                // rustls has one switch: the certificate and its host name both go unchecked
                t.allow_invalid_certificates = Some(true);
            }
            o.tls = Some(Tls::Enabled(t));
        }
        None => {}
    }
    // SSH tunnel (T29): the Host field's first host only, directly. A replica set's members are names the tunnel
    // can't follow, and SRV never tunnels (Conn::tunnels). The driver dials it by its real name through the tunnel's
    // SOCKS5 door, so TLS checks the certificate against that name (rustls here has no switch for the name alone,
    // and a plain local port would make it check 127.0.0.1).
    if let Some(t) = crate::ssh::tunnel_for(conn).await? {
        let first = seed_list(conn).into_iter().next().unwrap_or_default();
        let (host, port) = first.rsplit_once(':').map_or((first.as_str(), port_of(conn)), |(h, p)| (h, p.parse().unwrap_or(port_of(conn))));
        let host = host.trim_matches(['[', ']']);
        let door = t.socks5(host, port).await?;
        o.hosts = vec![ServerAddress::Tcp { host: host.to_string(), port: Some(port) }];
        o.direct_connection = Some(true);
        o.socks5_proxy = Some(Socks5Proxy::builder().host(door.addr.ip().to_string()).port(door.addr.port()).authentication((door.user, door.pass)).build());
    }
    let user = trimmed(&conn.user);
    if let Some(u) = user {
        let mut c = Credential::default();
        c.username = Some(u);
        c.password = password.filter(|p| !p.is_empty());
        c.source = Some(trimmed(&conn.auth_source).unwrap_or_else(|| "admin".into()));
        o.credential = Some(c);
    } else if cert.is_some() {
        let mut c = Credential::default();
        c.mechanism = Some(AuthMechanism::MongoDbX509);
        o.credential = Some(c);
    }
    Ok(o)
}

/// "MongoDB 7.0.14, replica set rs0". Reading buildInfo is what makes the driver connect and sign in.
async fn server_of(client: &Client) -> Result<String, MError> {
    let admin = client.database("admin");
    let info = console::sent("db.adminCommand({ buildInfo: 1 })").run(admin.run_command(doc! { "buildInfo": 1 }), console::ok, err_text).await?;
    let mut s = format!("MongoDB {}", info.get_str("version").unwrap_or(""));
    let hello = console::sent("db.adminCommand({ hello: 1 })").run(admin.run_command(doc! { "hello": 1 }), console::ok, err_text).await;
    if let Ok(h) = hello {
        if let Ok(set) = h.get_str("setName") {
            s += &format!(", replica set {set}");
        }
    }
    Ok(s)
}

/// Signing in: the client and what the server is. Lost when no server answered (`lost`); a setting, a file or a
/// refused sign-in otherwise.
async fn connect(conn: &Conn, password: Option<String>) -> Result<(Client, String), OpenErr> {
    let o = client_options(conn, password).await.map_err(OpenErr::refused)?;
    let client = Client::with_options(o).map_err(|e| open_err(&e))?;
    match server_of(&client).await {
        Ok(s) => Ok((client, s)),
        Err(e) => {
            client.shutdown().immediate(true).await;
            Err(open_err(&e))
        }
    }
}

/// The driver's error on connecting, in its words; lost when nothing answered
fn open_err(e: &MError) -> OpenErr {
    OpenErr::new(err_text(e), lost(e))
}

/// One client per connection, for every database on it
impl Kept for MOpen {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, password: Option<String>) -> Result<Self, OpenErr> {
        let (client, server) = connect(conn, password).await?;
        Ok(MOpen { client, server })
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// The optional heartbeat's ping. The driver opens its connections again on its own, so a ping that answers
    /// after a drop is the reconnect.
    async fn beat(&self) -> Option<bool> {
        let admin = self.client.database("admin");
        Some(console::ping("db.runCommand({ ping: 1 })", BEAT_WAIT, admin.run_command(doc! { "ping": 1 }), console::ok, err_text).await)
    }
    fn closed(gone: Vec<Arc<Self>>) {
        // shutdown() waits for the driver's monitors to stop, which can take a heartbeat (seconds):
        // in the background, so closing the tab doesn't wait for it
        for o in gone {
            tauri::async_runtime::spawn(async move { o.client.clone().shutdown().immediate(true).await });
        }
    }
}

/// Test's read is Kept's own: connecting reads what the server is (buildInfo, then hello); closing shuts the client
/// down
impl KeptClient for MOpen {
    const ENGINES: &'static [Engine] = &[Engine::Mongo];
}

/// mongosh's name for a collection: db.orders, or db.getCollection("odd name") when it isn't an identifier
fn coll_text(name: &str) -> String {
    if !name.is_empty() && name.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '$') && !name.starts_with(|c: char| c.is_ascii_digit()) {
        format!("db.{name}")
    } else {
        format!("db.getCollection({})", shell(&Bson::String(name.to_string())))
    }
}

/// The driver's error in the words MongoDB used, without the driver's wrapping
pub fn err_text(e: &MError) -> String {
    match e.kind.as_ref() {
        ErrorKind::Command(c) => format!("{}: {}", c.code_name, c.message),
        ErrorKind::Write(WriteFailure::WriteError(w)) => w.message.clone(),
        ErrorKind::Write(WriteFailure::WriteConcernError(w)) => w.message.clone(),
        ErrorKind::Authentication { message, .. }
        | ErrorKind::ServerSelection { message, .. }
        | ErrorKind::DnsResolve { message, .. }
        | ErrorKind::InvalidArgument { message, .. }
        | ErrorKind::InvalidTlsConfig { message, .. } => message.clone(),
        _ => e.to_string(),
    }
}

/// mongosh's own error line: MongoServerError[BadValue]: unknown operator: $inn
fn says(e: &MError) -> Option<String> {
    match e.kind.as_ref() {
        ErrorKind::Command(c) => Some(format!("MongoServerError[{}]: {}\ncode: {}, codeName: '{}'", c.code_name, c.message, c.code, c.code_name)),
        ErrorKind::Write(WriteFailure::WriteError(w)) => Some(format!("MongoServerError[{}]: {}", w.code_name.as_deref().unwrap_or("WriteError"), w.message)),
        _ => None,
    }
}

fn code_name(e: &MError) -> Option<&str> {
    match e.kind.as_ref() {
        ErrorKind::Command(c) => Some(&c.code_name),
        _ => None,
    }
}

fn lost(e: &MError) -> bool {
    matches!(e.kind.as_ref(), ErrorKind::ServerSelection { .. } | ErrorKind::Io(_) | ErrorKind::ConnectionPoolCleared { .. } | ErrorKind::DnsResolve { .. })
}

/// The tree's and a tab's reads: lost when nothing answered
impl DriverErr for MError {
    fn lost(&self) -> bool {
        lost(self)
    }
    fn text(&self) -> String {
        err_text(self)
    }
}

/// The server's error in its own words: a command's message, without the code name err_text puts first
fn said(e: &MError) -> String {
    match e.kind.as_ref() {
        ErrorKind::Command(c) => c.message.clone(),
        _ => err_text(e),
    }
}

/// mongosh's way of printing a value, on one line: { status: 1, created_at: -1 }
pub fn shell(b: &Bson) -> String {
    let key = |k: &str| {
        if k.chars().all(|c| c.is_alphanumeric() || c == '_' || c == '$') && !k.starts_with(|c: char| c.is_ascii_digit()) {
            k.to_string()
        } else {
            format!("\"{k}\"")
        }
    };
    match b {
        Bson::Document(d) if d.is_empty() => "{}".into(),
        Bson::Document(d) => format!("{{ {} }}", d.iter().map(|(k, v)| format!("{}: {}", key(k), shell(v))).collect::<Vec<_>>().join(", ")),
        Bson::Array(a) => format!("[ {} ]", a.iter().map(shell).collect::<Vec<_>>().join(", ")),
        Bson::String(s) => format!("\"{}\"", s.replace('\\', "\\\\").replace('"', "\\\"")),
        Bson::ObjectId(o) => format!("ObjectId(\"{o}\")"),
        Bson::DateTime(d) => format!("ISODate(\"{}\")", d.try_to_rfc3339_string().unwrap_or_default()),
        Bson::Decimal128(d) => format!("Decimal128(\"{d}\")"),
        Bson::Int64(n) => format!("Long(\"{n}\")"),
        Bson::RegularExpression(r) => format!("/{}/{}", r.pattern, r.options),
        Bson::Null => "null".into(),
        other => other.to_string(),
    }
}

fn canonical(d: Document) -> serde_json::Value {
    Bson::Document(d).into_canonical_extjson()
}

/// Whole numbers from stats, whatever BSON type the server used
fn num(b: Option<&Bson>) -> Option<i64> {
    match b? {
        Bson::Int32(n) => Some(*n as i64),
        Bson::Int64(n) => Some(*n),
        Bson::Double(n) => Some(*n as i64),
        _ => None,
    }
}

fn docs_set(docs: Vec<Document>, truncated: bool) -> ResultSet {
    ResultSet { truncated, docs: Some(docs.into_iter().map(canonical).collect()), ..Default::default() }
}

fn database_of(conn: &Conn, database: Option<&str>) -> String {
    database.map(str::trim).filter(|d| !d.is_empty()).map(String::from).or_else(|| trimmed(&conn.database)).unwrap_or_else(|| "test".into())
}

// ---------- connections and catalog ----------

/// The databases the user may see (listDatabases with authorizedDatabases), or only the connection's own
/// database when even that is not allowed. admin, config and local are listed; the sidebar folds them away.
pub async fn open_info(state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
    let open = state.open::<MOpen>(conn, "").await?;
    let listed = console::sent("db.adminCommand({ listDatabases: 1, nameOnly: true, authorizedDatabases: true })")
        .run(open.client.list_database_names().authorized_databases(true), |d| console::count(d.len(), "db"), err_text)
        .await;
    let mut dbs = listed.unwrap_or_default();
    // no database picked or set on the connection: the first of the user's own (not admin, config or local)
    let cur = if database.trim().is_empty() && trimmed(&conn.database).is_none() {
        dbs.iter().filter(|d| !["admin", "config", "local"].contains(&d.as_str())).min().cloned().unwrap_or_else(|| "test".into())
    } else {
        database_of(conn, Some(database))
    };
    if !dbs.contains(&cur) {
        dbs.push(cur.clone());
    }
    dbs.sort();
    Ok(OpenInfo { server: open.server.clone(), databases: dbs.clone(), database: cur.clone(), schemas: dbs, default_schema: cur })
}

/// One database of the tree: its collections and views, loaded when it is expanded (page::read_on: one that couldn't
/// open, or that nothing answered, drops the connection, for the heartbeat to open again)
pub async fn collections(state: &DbState, conn: &Conn, database: &str) -> Result<SchemaObjects, String> {
    Ok(page::read_on(state, conn, |open: Arc<MOpen>| collections_in(open, database)).await?)
}

async fn collections_in(open: Arc<MOpen>, database: &str) -> Result<SchemaObjects, PageErr> {
    let db = open.client.database(database);
    let listed = console::sent("db.getCollectionInfos()")
        .run(async { db.list_collections().await?.try_collect::<Vec<_>>().await }, |c| console::count(c.len(), "coll"), err_text)
        .await;
    let mut specs = listed.map_err(page_err)?;
    specs.retain(|s| !s.name.starts_with("system."));
    specs.sort_by(|a, b| a.name.cmp(&b.name));
    let kinds: Vec<&str> = specs
        .iter()
        .map(|s| match s.collection_type {
            mongodb::results::CollectionType::View => "view",
            mongodb::results::CollectionType::Timeseries => "timeseries",
            _ => "collection",
        })
        .collect();
    let counted = specs.iter().zip(&kinds).filter(|(_, k)| **k != "view").count() <= ESTIMATE_MAX;
    let mut estimates = vec![None; specs.len()];
    if counted {
        // eight at a time; a collection the user may not count shows no estimate
        let idx: Vec<usize> = (0..specs.len()).filter(|&i| kinds[i] != "view").collect();
        let st = console::start();
        for chunk in idx.chunks(8) {
            let got = futures_util::future::join_all(chunk.iter().map(|&i| {
                let c = db.collection::<Document>(&specs[i].name);
                async move { c.estimated_document_count().await }
            }))
            .await;
            for (&i, n) in chunk.iter().zip(got) {
                estimates[i] = n.ok().map(|n| n as i64);
            }
        }
        // one entry for all of them: a round trip each, eight at a time
        if !idx.is_empty() {
            let got = idx.iter().filter(|&&i| estimates[i].is_some()).count();
            let text = match idx.len() {
                1 => format!("{}.estimatedDocumentCount()", coll_text(&specs[idx[0]].name)),
                n => format!("db.<collection>.estimatedDocumentCount() ×{n}"),
            };
            let l = console::log(&st, text).result(if got == idx.len() { console::count(got, "count") } else { format!("{got} of {} counts", idx.len()) });
            l.flag_if(got == 0, console::Flag::Err).send();
        }
    }
    let tables = specs.into_iter().zip(kinds).zip(estimates).map(|((s, k), e)| TreeTable { name: s.name, kind: k.into(), estimate: e }).collect();
    Ok(SchemaObjects { tables, ..Default::default() })
}

/// A collection's indexes, for its Indexes view: keys as mongosh prints them, the options that matter
pub async fn indexes(state: &DbState, conn: &Conn, database: &str, collection: &str) -> Result<TableInfo, String> {
    Ok(page::read_on(state, conn, |open: Arc<MOpen>| indexes_in(open, database, collection)).await?)
}

async fn indexes_in(open: Arc<MOpen>, database: &str, collection: &str) -> Result<TableInfo, PageErr> {
    let coll = open.client.database(database).collection::<Document>(collection);
    let st = console::start();
    let listed = async { coll.list_indexes().await?.try_collect::<Vec<IndexModel>>().await }.await;
    let text = format!("{}.getIndexes()", coll_text(collection));
    let list: Vec<IndexModel> = match listed {
        Ok(l) => {
            console::log(&st, text).result(format!("{} index{}", l.len(), if l.len() == 1 { "" } else { "es" })).send();
            l
        }
        // a view has no indexes of its own
        Err(e) if code_name(&e) == Some("CommandNotSupportedOnView") => {
            console::log(&st, text).result("0 indexes (a view)").send();
            vec![]
        }
        Err(e) => {
            console::log(&st, text).err(err_text(&e)).send();
            return Err(page_err(e));
        }
    };
    let indexes = list
        .into_iter()
        .map(|m| {
            let o = m.options.unwrap_or_default();
            let name = o.name.clone().unwrap_or_default();
            let mut notes = vec![];
            if o.sparse == Some(true) {
                notes.push("sparse".to_string());
            }
            if let Some(ttl) = o.expire_after {
                notes.push(format!("TTL {} s", ttl.as_secs()));
            }
            if let Some(p) = &o.partial_filter_expression {
                notes.push(format!("partial: {}", shell(&Bson::Document(p.clone()))));
            }
            if o.hidden == Some(true) {
                notes.push("hidden".to_string());
            }
            TableIndex {
                primary: name == "_id_",
                unique: o.unique == Some(true) || name == "_id_",
                columns: vec![shell(&Bson::Document(m.keys))],
                method: notes.join(", "),
                name,
            }
        })
        .collect();
    Ok(TableInfo { columns: vec![], indexes, foreign_keys: vec![], kind: None, no_rollback: false })
}

/// MongoDB: mongosh text, its own guard kinds and runner. The tree's "schema" is a database, a table its collection;
/// documents have no declared columns.
pub(in crate::db) struct Mongo;

impl EngineDriver for Mongo {
    type Open = MOpen;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        client::test::<MOpen>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        collections(state, conn, schema).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        indexes(state, conn, schema, table).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sizes(state, conn, schema, table).await
    }
    fn info_label(&self) -> &'static str {
        "Indexes"
    }
    fn read_only(&self, _conn: &Conn) -> String {
        "Editing documents in the grid is not available for MongoDB yet.".into()
    }
}

// ---------- commands: the collection tab and Info ----------

#[derive(Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export, optional_fields))]
#[serde(rename_all = "camelCase")]
pub struct FindRequest {
    run_id: String,
    conn_id: String,
    database: Option<String>,
    collection: String,
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<String>", optional))]
    filter: String,
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<String>", optional))]
    projection: String,
    #[serde(default)]
    #[cfg_attr(test, ts(as = "Option<String>", optional))]
    sort: String,
    skip: Option<u64>,
    limit: Option<i64>,
}

/// The collection tab's query bar: find(filter, projection).sort(sort).skip(skip).limit(limit). Each box is
/// read here first, so a typo never reaches the server. No sort unless one was given: stored order.
#[tauri::command]
pub async fn mongo_find(req: FindRequest, state: State<'_, DbState>, settings: State<'_, SettingsState>) -> Result<RunOutcome, String> {
    let (id, what) = (req.conn_id.clone(), format!("{} · Documents", req.collection));
    console::scope(&id, Who::App, what, mongo_find_in(req, state, settings)).await
}

/// The documents the collection tab's filter matches: one countDocuments, only when asked. The filter is read as
/// the tab's find reads it, so a typo never reaches the server.
#[tauri::command]
pub async fn mongo_count(
    id: String,
    database: String,
    collection: String,
    filter: String,
    state: State<'_, DbState>,
    settings: State<'_, SettingsState>,
) -> Result<u64, PageErr> {
    let filter = shell::parse_doc(&filter, "Filter").map_err(|e| PageErr::bad("filter", "The filter is not valid", Some(e.message)))?.unwrap_or_default();
    let settings = settings.inner();
    page::tab_read(&state, &id, format!("{collection} · Count"), |open: Arc<MOpen>, conn| async move {
        let coll = open.client.database(&database_of(&conn, Some(&database))).collection::<Document>(&collection);
        let text = format!("{}.countDocuments({})", coll_text(&collection), shell(&Bson::Document(filter.clone())));
        console::sent(text)
            .run(coll.count_documents(filter).max_time(max_time(conn.timeout_s(settings))), |n| console::thousands(*n), err_text)
            .await
            .map_err(page_err)
    })
    .await
}

#[derive(Serialize, Default)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct CollInfo {
    /// collection, view or timeseries
    kind: String,
    /// the count the server keeps, not counted
    count: Option<i64>,
    avg_size: Option<i64>,
    /// uncompressed
    data_size: Option<i64>,
    /// on disk, compressed
    storage_size: Option<i64>,
    /// zstd, snappy, zlib; from WiredTiger's creation string
    compression: Option<String>,
    index_size: Option<i64>,
    /// each index and its size, in the order the server gave
    indexes: Vec<(String, i64)>,
    capped: bool,
    /// the validator's top-level keys ($jsonSchema), its level and action
    validator: Option<String>,
    validation_level: Option<String>,
    validation_action: Option<String>,
    /// ms since the epoch, when this was read
    read_at: i64,
}

/// Info: listCollections for the kind and validator, then $collStats storage stats (metadata, nothing
/// scanned), summed over shards. Read when the dialog opens and on Refresh, never on its own.
#[tauri::command]
pub async fn mongo_stats(id: String, database: Option<String>, collection: String, state: State<'_, DbState>) -> Result<CollInfo, String> {
    let what = format!("{collection} · Info");
    let got = page::tab_read(&state, &id, what, |open: Arc<MOpen>, conn| async move {
        stats(&open.client.database(&database_of(&conn, database.as_deref())), &collection).await
    })
    .await;
    // the Info dialog shows the words
    got.map_err(String::from)
}

async fn stats(db: &Database, collection: &str) -> Result<CollInfo, PageErr> {
    let collection = collection.to_string();
    let mut info = CollInfo { read_at: conns::now_ms(), kind: "collection".into(), ..Default::default() };
    let listed = console::sent(format!("db.getCollectionInfos({{ name: {} }})", shell(&Bson::String(collection.clone()))))
        .run(db.run_command(doc! { "listCollections": 1, "filter": { "name": collection.clone() }, "nameOnly": false }), console::ok, err_text)
        .await;
    let spec: Option<Document> = listed
        .ok()
        .and_then(|r| r.get_document("cursor").ok().and_then(|c| c.get_array("firstBatch").ok()).and_then(|b| b.first().and_then(Bson::as_document).cloned()));
    if let Some(s) = &spec {
        info.kind = s.get_str("type").unwrap_or("collection").to_string();
        if let Ok(o) = s.get_document("options") {
            info.capped = o.get_bool("capped").unwrap_or(false);
            info.validator = o.get_document("validator").ok().filter(|v| !v.is_empty()).map(|v| v.keys().cloned().collect::<Vec<_>>().join(", "));
            info.validation_level = o.get_str("validationLevel").ok().map(String::from);
            info.validation_action = o.get_str("validationAction").ok().map(String::from);
        }
    }
    if info.kind == "view" {
        return Ok(info);
    }
    let shards = storage_stats(db, &collection).await?;
    let add = |a: Option<i64>, b: Option<i64>| match (a, b) {
        (None, None) => None,
        (a, b) => Some(a.unwrap_or(0) + b.unwrap_or(0)),
    };
    for s in shards.iter() {
        info.count = add(info.count, num(s.get("count")));
        info.data_size = add(info.data_size, num(s.get("size")));
        info.storage_size = add(info.storage_size, num(s.get("storageSize")));
        info.index_size = add(info.index_size, num(s.get("totalIndexSize")));
        if let Ok(sizes) = s.get_document("indexSizes") {
            for (k, v) in sizes {
                let n = num(Some(v)).unwrap_or(0);
                match info.indexes.iter_mut().find(|(name, _)| name == k) {
                    Some(e) => e.1 += n,
                    None => info.indexes.push((k.clone(), n)),
                }
            }
        }
        if info.compression.is_none() {
            info.compression = s
                .get_document("wiredTiger")
                .ok()
                .and_then(|w| w.get_str("creationString").ok())
                .and_then(|c| c.split(',').find_map(|p| p.strip_prefix("block_compressor=").map(String::from)))
                .filter(|c| !c.is_empty());
        }
    }
    info.avg_size = match (info.data_size, info.count) {
        (Some(s), Some(c)) if c > 0 => Some(s / c),
        _ => None,
    };
    Ok(info)
}

/// A collection's storage stats, one document per shard: $collStats (metadata, nothing scanned), or the collStats
/// command where the stage isn't allowed
async fn storage_stats(db: &Database, collection: &str) -> Result<Vec<Document>, PageErr> {
    let st = console::start();
    let agg = format!("{}.aggregate([ {{ $collStats: {{ storageStats: {{}} }} }} ])", coll_text(collection));
    let shards: Vec<Document> = match db.collection::<Document>(collection).aggregate([doc! { "$collStats": { "storageStats": {} } }]).await {
        Ok(c) => {
            let r = c.try_collect::<Vec<Document>>().await;
            console::log(&st, agg).of(&r, |d| console::count(d.len(), "shard"), err_text).send();
            r.map_err(page_err)?
        }
        // older servers and some hosted tiers: the collStats command
        Err(e) => {
            console::log(&st, agg).err(err_text(&e)).send();
            let r = console::sent(format!("db.runCommand({{ collStats: {} }})", shell(&Bson::String(collection.to_string()))))
                .run(db.run_command(doc! { "collStats": collection }), console::ok, err_text)
                .await;
            vec![doc! { "storageStats": r.map_err(page_err)? }]
        }
    };
    Ok(shards.into_iter().filter_map(|mut d| d.remove("storageStats").and_then(|s| s.as_document().cloned())).collect())
}

/// Sizes (T27), a database's only: every collection's storage stats (storageSize, compressed on disk, and
/// totalIndexSize, summed over shards), eight at a time, and dbStats for the whole database. Views hold no data, so
/// they're left out. One collection's sizes are its Info dialog's.
pub async fn sizes(state: &DbState, conn: &Conn, database: &str, table: Option<&str>) -> Result<Sizes, String> {
    if table.is_some() {
        return Err("MongoDB gives sizes per database here. A collection's own are in its Info.".into());
    }
    Ok(page::read_on(state, conn, |open: Arc<MOpen>| sizes_in(open, database)).await?)
}

async fn sizes_in(open: Arc<MOpen>, database: &str) -> Result<Sizes, PageErr> {
    let db = open.client.database(database);
    let listed = console::sent("db.getCollectionInfos()")
        .run(async { db.list_collections().await?.try_collect::<Vec<_>>().await }, |c| console::count(c.len(), "coll"), err_text)
        .await;
    let names: Vec<String> = listed
        .map_err(page_err)?
        .into_iter()
        .filter(|s| !matches!(s.collection_type, mongodb::results::CollectionType::View) && !s.name.starts_with("system."))
        .map(|s| s.name)
        .collect();
    let mut tables = vec![];
    for chunk in names.chunks(8) {
        let got = futures_util::future::join_all(chunk.iter().map(|n| storage_stats(&db, n))).await;
        for (name, shards) in chunk.iter().zip(got) {
            let shards = shards?;
            let sum = |k: &str| shards.iter().filter_map(|s| num(s.get(k))).sum::<i64>();
            tables.push(TableSize::new(name.as_str(), sum("storageSize"), Some(sum("totalIndexSize")), None));
        }
    }
    // the whole database, on disk: a user who may not run dbStats still gets the collections
    let stats = console::sent("db.stats()").run(db.run_command(doc! { "dbStats": 1 }), console::ok, err_text).await.ok();
    let database = stats.and_then(|s| Some(num(s.get("storageSize"))? + num(s.get("indexSize")).unwrap_or(0)));
    Ok(Sizes { tables, database, ..Default::default() }.biggest_first())
}

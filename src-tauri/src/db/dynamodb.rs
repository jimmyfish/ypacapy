//! Amazon DynamoDB, over its HTTPS API through the AWS SDK for Rust, in one region. The same rule as the other
//! engines: ypacapy itself only runs ListTables, DescribeTable (and DescribeTimeToLive for Keys and indexes) and the
//! person's own paged reads. Nothing is ever counted: the tree's numbers are DescribeTable's ItemCount.
//! - one SDK client per connection, signed by a profile in ~/.aws (SSO, assume-role and credential_process all come
//!   from aws-config, read again when the connection opens) or by an access key, its secret (the keychain password)
//!   and a session token. An Endpoint points it at DynamoDB Local or LocalStack instead of AWS.
//! - the tree's one schema is the region; its tables are the only thing under it. No databases, views or functions.
//! - the console speaks PartiQL. Each statement goes with ExecuteStatement; the row limit is DynamoDB's Limit, the
//!   items READ per page, not returned, so a filtered page can come back short. Next page sends the NextToken
//!   DynamoDB gave back, kept per text and page as Cassandra's paging states are.
//! - a select whose where doesn't give the partition key with = is a scan: Messages says so, and names a global
//!   index whose key the where does give. ypacapy never rewrites the query itself; the app offers the index.
//! - the SDK's standard retries (3 attempts, backing off) cover throttling; past them the error says so.
//! - Cancel and the statement timeout stop waiting: a write already sent lands.
//! - grid saves go as one ExecuteTransaction, every change conditioned on what the page read.
//!
//! This file holds the connection: the client, signing in, Test, the heartbeat and the tree. `partiql` reads the
//! statements, `values` turns items into the grid's text, `errors` reads what went wrong, `run` is the console's run
//! and `edits` the grid's saves.

use std::sync::Mutex as StdMutex;

use aws_config::retry::RetryConfig;
use aws_config::timeout::TimeoutConfig;
use aws_config::SdkConfig;
use aws_sdk_dynamodb::config::{BehaviorVersion, Credentials, ProvideCredentials, Region};
use aws_sdk_dynamodb::operation::describe_table::DescribeTableOutput;
use aws_sdk_dynamodb::types::{BillingMode, KeyType, ProjectionType, TableDescription, TimeToLiveStatus};
use aws_sdk_dynamodb::Client;
use aws_smithy_http_client::tls;

use super::*;

mod edits;
mod errors;
mod partiql;
mod run;
mod values;

#[cfg(test)]
mod tests;

pub(super) use edits::apply_edits;
pub(super) use run::run;

use super::page_memo::PageMemo;
use super::sql_run::RunErr;
use errors::{denied, from_sdk, profile_of, test_words, DErr, DyDb};

/// The tree reads DescribeTable for this many tables at once
const DESCRIBE_AT_ONCE: usize = 8;

/// The tree reads DescribeTable (for the item counts) of this many tables at most; the rest show no count
const DESCRIBE_FIRST: usize = 200;

/// Attempts at one request, the first included (the SDK's standard mode, backing off between them)
const ATTEMPTS: u32 = 3;

// ---------- a table's shape ----------

/// One index of a table, from DescribeTable
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Index {
    pub name: String,
    /// global (its own partition key) or local (the table's partition key, another sort key)
    pub global: bool,
    pub partition: String,
    pub sort: Option<String>,
    /// "all attributes", "keys only", "3 more attributes"
    pub projection: String,
    pub items: Option<i64>,
    /// "Active", "Creating"; local indexes have none
    pub status: Option<String>,
    /// IndexSizeBytes: DynamoDB's own, updated about every six hours
    pub bytes: Option<i64>,
}

/// What DescribeTable says about a table, as ypacapy uses it: its keys (name and type tag), the type of every
/// attribute a key is on, its indexes, its item count and its capacity
#[derive(Debug, Clone, PartialEq, Default)]
pub(super) struct Shape {
    pub table: String,
    pub partition: (String, String),
    pub sort: Option<(String, String)>,
    /// AttributeDefinitions: every attribute the table or an index keys on, with its type (S, N, B)
    pub types: Vec<(String, String)>,
    pub indexes: Vec<Index>,
    pub items: Option<i64>,
    /// TableSizeBytes, the table's own (its indexes not in it): updated about every six hours, as ItemCount
    pub bytes: Option<i64>,
    /// provisioned units; None on demand
    pub read_units: Option<i64>,
    pub write_units: Option<i64>,
    /// the stream's view, when one is on: "new and old images"
    pub stream: Option<String>,
}

/// "NEW_AND_OLD_IMAGES" as words: "new and old images"
fn spoken(s: &str) -> String {
    s.to_lowercase().replace('_', " ")
}

impl Shape {
    /// The table's keys, as `values::to_set` marks them
    pub fn keys(&self) -> Vec<(String, &'static str)> {
        let mut k = vec![(self.partition.0.clone(), "partition")];
        k.extend(self.sort.as_ref().map(|(n, _)| (n.clone(), "sort")));
        k
    }
    /// An attribute's key type: S, N or B ("" when no key is on it)
    pub fn type_of(&self, name: &str) -> String {
        self.types.iter().find(|(n, _)| n == name).map(|(_, t)| t.clone()).unwrap_or_default()
    }
    /// The global or local index of that name
    pub fn index(&self, name: &str) -> Option<&Index> {
        self.indexes.iter().find(|i| i.name == name)
    }
    /// The attributes an index keys on that the table's own key doesn't, in index order
    fn index_keys(&self) -> Vec<String> {
        let own = [Some(&self.partition.0), self.sort.as_ref().map(|s| &s.0)];
        let mut out: Vec<String> = vec![];
        for i in &self.indexes {
            for k in std::iter::once(&i.partition).chain(i.sort.as_ref()) {
                if !own.contains(&Some(k)) && !out.contains(k) {
                    out.push(k.clone());
                }
            }
        }
        out
    }
}

/// The partition and sort key of a key schema
fn key_pair(ks: &[aws_sdk_dynamodb::types::KeySchemaElement]) -> (String, Option<String>) {
    let of = |t: KeyType| ks.iter().find(|k| *k.key_type() == t).map(|k| k.attribute_name().to_string());
    (of(KeyType::Hash).unwrap_or_default(), of(KeyType::Range))
}

/// What an index carries besides its keys
fn projection_words(p: Option<&aws_sdk_dynamodb::types::Projection>) -> String {
    match p.and_then(|p| p.projection_type().map(|t| (t, p.non_key_attributes().len()))) {
        Some((ProjectionType::All, _)) => "all attributes".into(),
        Some((ProjectionType::KeysOnly, _)) => "keys only".into(),
        Some((_, n)) => format!("{} more", console::count(n, "attribute")),
        None => "keys only".into(),
    }
}

/// A table's shape from its description
fn shape_of(d: &TableDescription) -> Shape {
    let types: Vec<(String, String)> =
        d.attribute_definitions().iter().map(|a| (a.attribute_name().to_string(), a.attribute_type().as_str().to_string())).collect();
    let ty = |n: &str| types.iter().find(|(x, _)| x == n).map(|(_, t)| t.clone()).unwrap_or_default();
    let (pk, sk) = key_pair(d.key_schema());
    let mut indexes: Vec<Index> = d
        .global_secondary_indexes()
        .iter()
        .map(|g| {
            let (partition, sort) = key_pair(g.key_schema());
            Index {
                name: g.index_name().unwrap_or_default().to_string(),
                global: true,
                partition,
                sort,
                projection: projection_words(g.projection()),
                items: g.item_count(),
                status: g.index_status().map(|s| capitalise(&s.as_str().to_lowercase())),
                bytes: g.index_size_bytes(),
            }
        })
        .collect();
    indexes.extend(d.local_secondary_indexes().iter().map(|l| {
        let (partition, sort) = key_pair(l.key_schema());
        Index {
            name: l.index_name().unwrap_or_default().to_string(),
            global: false,
            partition,
            sort,
            projection: projection_words(l.projection()),
            items: l.item_count(),
            status: None,
            bytes: l.index_size_bytes(),
        }
    }));
    let on_demand = d.billing_mode_summary().and_then(|b| b.billing_mode()).is_some_and(|m| *m == BillingMode::PayPerRequest);
    let units = d.provisioned_throughput().filter(|_| !on_demand);
    // an on-demand table reports 0 read and write units
    let units_of = |n: Option<i64>| n.filter(|&n| n > 0);
    Shape {
        table: d.table_name().unwrap_or_default().to_string(),
        partition: (pk.clone(), ty(&pk)),
        sort: sk.map(|s| (s.clone(), ty(&s))),
        types,
        indexes,
        items: d.item_count(),
        bytes: d.table_size_bytes(),
        read_units: units.and_then(|u| units_of(u.read_capacity_units())),
        write_units: units.and_then(|u| units_of(u.write_capacity_units())),
        stream: d
            .stream_specification()
            .filter(|s| s.stream_enabled())
            .map(|s| s.stream_view_type().map(|v| spoken(v.as_str())).unwrap_or_else(|| "on".into())),
    }
}

// ---------- the connection ----------

/// A NextToken's place: the text and the page size (the memo adds the offset of the page it fetches)
type PagePlace = (String, usize);

pub struct DyOpen {
    client: Client,
    pub region: String,
    /// "DynamoDB, ap-southeast-1", or "DynamoDB Local, http://localhost:8000"
    pub server: String,
    /// what DescribeTable said, by table: kept for the session, read again by the tree and Keys and indexes
    shapes: StdMutex<HashMap<String, Arc<Shape>>>,
    /// the NextTokens the console's paged selects were given, by place and the offset of the page each fetches
    pages: PageMemo<PagePlace, String>,
}

/// The HTTPS client: rustls on ring (as every other engine here), the macOS roots
fn https() -> aws_sdk_dynamodb::config::SharedHttpClient {
    aws_smithy_http_client::Builder::new().tls_provider(tls::Provider::Rustls(tls::rustls_provider::CryptoMode::Ring)).build_https()
}

/// The endpoint the connection names (DynamoDB Local, LocalStack); None talks to AWS
fn endpoint_of(conn: &Conn) -> Option<String> {
    trimmed(&conn.endpoint)
}

/// What the client is built from, and the region it lands in. A profile brings its own region when the connection
/// names none; keys need one. The secret is the connection's password; DynamoDB Local takes any key, so with an
/// endpoint an empty one goes as "local".
async fn sdk_config(conn: &Conn, password: Option<String>) -> Result<(SdkConfig, String), String> {
    let endpoint = endpoint_of(conn);
    let region = trimmed(&conn.region);
    let mut l = aws_config::defaults(BehaviorVersion::latest())
        .http_client(https())
        .retry_config(RetryConfig::standard().with_max_attempts(ATTEMPTS))
        .timeout_config(TimeoutConfig::builder().connect_timeout(conn.connect_wait()).build());
    match profile_of(conn) {
        Some(p) => l = l.profile_name(p),
        None => {
            let local = |v: Option<String>| v.or_else(|| endpoint.as_ref().map(|_| "local".to_string()));
            let id = local(trimmed(&conn.user)).ok_or("Fill in the access key ID.")?;
            let secret = local(password.filter(|p| !p.is_empty())).ok_or("Fill in the secret access key.")?;
            let token = crate::conns::session_token_for(conn).await?;
            if region.is_none() {
                return Err("Pick a region: an access key doesn't say where the tables are.".into());
            }
            l = l.credentials_provider(Credentials::new(id, secret, token, None, "ypacapy"));
        }
    }
    if let Some(r) = &region {
        l = l.region(Region::new(r.clone()));
    }
    if let Some(e) = &endpoint {
        l = l.endpoint_url(e.clone());
    }
    let cfg = l.load().await;
    let region = match cfg.region() {
        Some(r) => r.to_string(),
        None => return Err(format!("Pick a region: the profile {} doesn't name one.", profile_of(conn).unwrap_or_default())),
    };
    Ok((cfg, region))
}

/// What Test and the query line call the server
fn server_of(conn: &Conn, region: &str) -> String {
    match endpoint_of(conn) {
        Some(e) => format!("DynamoDB Local, {e}"),
        None => format!("DynamoDB, {region}"),
    }
}

/// Signing in: the client, and its credentials asked for once now, so an expired SSO session or a profile that
/// isn't there says so when the connection opens, not at its first read
async fn connect(conn: &Conn, password: Option<String>) -> Result<DyOpen, OpenErr> {
    let (cfg, region) = sdk_config(conn, password).await.map_err(OpenErr::refused)?;
    if let Some(creds) = cfg.credentials_provider() {
        if let Err(e) = creds.provide_credentials().await {
            let text = aws_sdk_dynamodb::error::DisplayErrorContext(&e).to_string();
            return Err(OpenErr::new(test_words(&DErr::Server(DyDb::SignIn(text)), conn, &region, None, "connect"), false));
        }
    }
    Ok(DyOpen { client: Client::new(&cfg), server: server_of(conn, &region), region, shapes: Default::default(), pages: Default::default() })
}

/// Every table name in the region, ListTables page by page
async fn list_tables(client: &Client) -> Result<Vec<String>, DErr> {
    let mut names = vec![];
    let mut after: Option<String> = None;
    loop {
        let out = client.list_tables().set_exclusive_start_table_name(after.take()).send().await.map_err(from_sdk)?;
        names.extend(out.table_names().iter().cloned());
        match out.last_evaluated_table_name() {
            Some(n) => after = Some(n.to_string()),
            None => return Ok(names),
        }
    }
}

impl DyOpen {
    /// Every table in the region, in the console history
    async fn tables(&self) -> Result<Vec<String>, DErr> {
        console::sent("ListTables").run(list_tables(&self.client), |n| console::count(n.len(), "table"), DErr::text).await
    }
    /// DescribeTable, in the console history, and the shape kept
    async fn describe(&self, table: &str) -> Result<Arc<Shape>, DErr> {
        let call = async { self.client.describe_table().table_name(table).send().await.map_err(from_sdk) };
        let out: DescribeTableOutput = console::sent(format!("DescribeTable {table}")).run(call, console::ok, DErr::text).await?;
        let shape = Arc::new(out.table().map(shape_of).unwrap_or_default());
        if let Ok(mut s) = self.shapes.lock() {
            s.insert(table.to_string(), shape.clone());
        }
        Ok(shape)
    }
    /// The table's shape, as kept, else read now
    pub(in crate::db) async fn shape(&self, table: &str) -> Result<Arc<Shape>, DErr> {
        if let Some(s) = self.shapes.lock().ok().and_then(|s| s.get(table).cloned()) {
            return Ok(s);
        }
        self.describe(table).await
    }
}

/// A connection's client, opened on first use
impl Kept for DyOpen {
    type Key = PerConn;
    async fn connect(conn: &Conn, _key: &PerConn, secret: Option<String>) -> Result<Self, OpenErr> {
        connect(conn, secret).await
    }
    fn server(&self) -> &str {
        &self.server
    }
    /// ListTables, one name: the cheapest request DynamoDB answers
    async fn beat(&self) -> Option<bool> {
        let call = async { self.client.list_tables().limit(1).send().await.map_err(from_sdk) };
        Some(console::ping("ListTables limit 1", BEAT_WAIT, call, |_| "ok".into(), DErr::text).await)
    }
}

// ---------- connections ----------

/// New connection > Test: who the credentials sign in as (STS; not with an endpoint), then how many tables the region
/// has. A role that may not list tables still passes, with a note that says so.
pub(super) async fn test(conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
    let t = Instant::now();
    let (cfg, region) = sdk_config(conn, password).await?;
    let endpoint = endpoint_of(conn);
    let fail = |e: DErr| test_words(&e, conn, &region, endpoint.as_deref(), "test");
    let who = match &endpoint {
        Some(_) => None,
        None => {
            let out = aws_sdk_sts::Client::new(&cfg).get_caller_identity().send().await.map_err(|e| fail(from_sdk(e)))?;
            Some(out.arn().unwrap_or("an unnamed identity").to_string())
        }
    };
    let client = Client::new(&cfg);
    let note = match (list_tables(&client).await, &who) {
        (Ok(names), Some(arn)) => format!("Signed in as {arn}, {}", console::count(names.len(), "table")),
        (Ok(names), None) => console::count(names.len(), "table"),
        (Err(e), Some(arn)) if denied(&e) => {
            format!("Signed in as {arn}, but ListTables was denied (dynamodb:ListTables isn't allowed). The tree stays empty. A table you name in a query still works if the role can read it.")
        }
        (Err(e), _) => return Err(fail(e)),
    };
    let ms = t.elapsed().as_millis() as u64;
    Ok(TestResult { server: server_of(conn, &region), ms, note: Some(note), mismatch: None })
}

/// The query line: no databases, the region as the only schema
pub(super) async fn open_info(state: &DbState, conn: &Conn) -> Result<OpenInfo, String> {
    let o = state.open::<DyOpen>(conn, "").await?;
    Ok(OpenInfo { server: o.server.clone(), databases: vec![], database: String::new(), schemas: vec![o.region.clone()], default_schema: o.region.clone() })
}

// ---------- the tree ----------

/// The region's tables, with DescribeTable's ItemCount (DynamoDB's own, updated about every six hours) for the first
/// DESCRIBE_FIRST of them. A role that may not list tables gets an empty tree, as Test said it would.
pub(super) async fn schema_objects(state: &DbState, conn: &Conn, _schema: &str) -> Result<SchemaObjects, String> {
    let o = state.open::<DyOpen>(conn, "").await?;
    let names = match o.tables().await {
        Ok(n) => n,
        Err(e) if denied(&e) => vec![],
        Err(e) => return Err(e.text()),
    };
    let mut counts: HashMap<String, i64> = HashMap::new();
    for chunk in names.iter().take(DESCRIBE_FIRST).collect::<Vec<_>>().chunks(DESCRIBE_AT_ONCE) {
        let got = futures_util::future::join_all(chunk.iter().map(|n| o.describe(n))).await;
        for (n, s) in chunk.iter().zip(got) {
            if let Some(c) = s.ok().and_then(|s| s.items) {
                counts.insert(n.to_string(), c);
            }
        }
    }
    let tables = names.into_iter().map(|name| TreeTable { estimate: counts.get(&name).copied(), name, kind: "table".into() }).collect();
    Ok(SchemaObjects { tables, ..Default::default() })
}

/// Autocomplete's columns: the partition key, the sort key, then the attributes the indexes key on. Every other
/// attribute is the items' own, and only a read shows those.
pub(super) async fn table_columns(state: &DbState, conn: &Conn, table: &str) -> Result<Vec<ColumnBrief>, String> {
    let o = state.open::<DyOpen>(conn, "").await?;
    let s = o.shape(table).await.map_err(|e| e.text())?;
    let mut out: Vec<ColumnBrief> =
        s.keys().into_iter().map(|(name, _)| ColumnBrief { ty: s.type_of(&name), name, primary: true, enum_values: None }).collect();
    out.extend(s.index_keys().into_iter().map(|name| ColumnBrief { ty: s.type_of(&name), name, primary: false, enum_values: None }));
    Ok(out)
}

/// 48000 as "48k", 3200 as "3.2k", 6400000 as "6.4M"
fn short_count(n: i64) -> String {
    let f = n as f64;
    let (v, unit) = match n {
        n if n < 1_000 => return n.to_string(),
        n if n < 1_000_000 => (f / 1e3, "k"),
        n if n < 1_000_000_000 => (f / 1e6, "M"),
        _ => (f / 1e9, "B"),
    };
    if v < 10.0 {
        format!("{}{unit}", format!("{v:.1}").trim_end_matches(".0"))
    } else {
        format!("{}{unit}", v.round() as i64)
    }
}

/// "customer_id (S), order_id (S)"
fn typed_keys(s: &Shape, partition: &str, sort: Option<&String>) -> Vec<String> {
    std::iter::once(partition).chain(sort.map(String::as_str)).map(|k| format!("{k} ({})", s.type_of(k))).collect()
}

/// Keys and indexes: the key attributes (then the ones indexes key on) as columns, and one row for the table's own
/// key (its billing, TTL and stream in the method) followed by each index. DynamoDB has no foreign keys.
pub(super) async fn table_info(state: &DbState, conn: &Conn, table: &str) -> Result<TableInfo, String> {
    let o = state.open::<DyOpen>(conn, "").await?;
    // read fresh: this tab is where the shape is looked at. Its TTL alongside, neither waits for the other
    let ttl_call = async { o.client.describe_time_to_live().table_name(table).send().await.map_err(from_sdk) };
    let (s, ttl) = tokio::join!(o.describe(table), console::sent(format!("DescribeTimeToLive {table}")).run(ttl_call, console::ok, DErr::text));
    let s = s.map_err(|e| e.text())?;
    let ttl = ttl
        .ok()
        .and_then(|t| t.time_to_live_description().cloned())
        .filter(|d| d.time_to_live_status() == Some(&TimeToLiveStatus::Enabled))
        .and_then(|d| d.attribute_name().map(String::from));
    let col = |name: String, primary: bool| TableColumn {
        ty: s.type_of(&name),
        name,
        nullable: !primary,
        default: None,
        primary,
        references: None,
        mysql: None,
        identity: false,
    };
    let mut columns: Vec<TableColumn> = s.keys().into_iter().map(|(n, _)| col(n, true)).collect();
    columns.extend(s.index_keys().into_iter().map(|n| col(n, false)));
    let mut method = match (s.read_units, s.write_units) {
        (None, None) => "Table, on demand".to_string(),
        (r, w) => format!("Table, {} read and {} write units", r.unwrap_or(0), w.unwrap_or(0)),
    };
    if let Some(a) = &ttl {
        method.push_str(&format!(", TTL on {a}"));
    }
    if let Some(v) = &s.stream {
        method.push_str(&format!(", stream of {v}"));
    }
    let mut indexes = vec![TableIndex::new(table, typed_keys(&s, &s.partition.0, s.sort.as_ref().map(|x| &x.0)), method, false, true)];
    for i in &s.indexes {
        let mut m = vec![(if i.global { "Global" } else { "Local" }).to_string(), i.projection.clone()];
        m.extend(i.items.map(|n| format!("~{} items", short_count(n))));
        m.extend(i.status.clone());
        indexes.push(TableIndex::new(i.name.clone(), typed_keys(&s, &i.partition, i.sort.as_ref()), m.join(", "), false, false));
    }
    Ok(TableInfo { columns, indexes, foreign_keys: vec![], kind: None, no_rollback: false })
}

/// Sizes (T27), a table's only: DescribeTable's TableSizeBytes, and IndexSizeBytes for each index (read fresh, as
/// Keys and indexes does). The region has no total of its own.
pub(super) async fn sizes(state: &DbState, conn: &Conn, table: Option<&str>) -> Result<Sizes, String> {
    let Some(table) = table else { return Err("DynamoDB gives sizes per table only.".into()) };
    let o = state.open::<DyOpen>(conn, "").await?;
    let s = o.describe(table).await.map_err(|e| e.text())?;
    let indexes: Vec<IndexSize> = s.indexes.iter().map(|i| IndexSize { name: i.name.clone(), bytes: i.bytes.unwrap_or(0) }).collect();
    let all = indexes.iter().map(|i| i.bytes).sum();
    Ok(Sizes { tables: vec![TableSize::new(table, s.bytes.unwrap_or(0), Some(all), None)], indexes, ..Default::default() }.biggest_first())
}

/// DynamoDB: one SDK client per connection, on one region; the region is the tree's only schema, and there are no
/// databases. PartiQL pages by NextToken; the grid's edits go as one ExecuteTransaction. No foreign keys: no diagram.
pub(in crate::db) struct Dynamodb;

impl EngineDriver for Dynamodb {
    type Open = DyOpen;
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, _schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        table_columns(state, conn, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, _schema: &str, table: &str) -> Result<TableInfo, String> {
        table_info(state, conn, table).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, _database: &str, _schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sizes(state, conn, table).await
    }
    fn info_label(&self) -> &'static str {
        "Keys and indexes"
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        apply_edits(req, conn, cx).await
    }
    fn lost_hint(&self, _conn: &Conn) -> String {
        "DynamoDB stopped answering while the statement ran. A write may still have landed.".into()
    }
    const DID_NOT_RUN: &'static str = "The statement did not run";
}

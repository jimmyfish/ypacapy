//! Each engine's module behind one trait: connecting, Test, the query line, the tree, a table's columns, the console's
//! run, the grid's edits, the diagram, the heartbeat and closing. db.rs's commands, the grid's edits (edits.rs) and
//! the diagram (erd.rs) ask `driver` for the engine's and don't match on engines themselves. The engines on a sqlx
//! pool (PostgreSQL, MySQL, SQLite, CockroachDB) share one driver; the REST consoles (Elasticsearch, OpenSearch,
//! Qdrant) share the generic `Rest`.

use std::marker::PhantomData;

use async_trait::async_trait;

use super::kept::Lifecycle;
use super::*;

#[async_trait]
pub(super) trait Driver: Sync {
    /// What the engine keeps open per connection: reopening it after a drop, closing it (a run still holding it
    /// keeps it until it ends), the heartbeat
    fn kept(&self) -> &'static dyn Lifecycle;
    /// New connection > Test
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String>;
    /// What the query line's pickers show
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String>;
    /// The console's run, and a table tab's read
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String>;
    /// One schema of the tree (a database or keyspace, on the engines whose database is the schema). No default:
    /// an engine without one says so (`no_objects`).
    async fn schema_objects(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String>;
    /// Autocomplete's columns
    async fn table_columns(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String>;
    /// A table's columns, indexes and foreign keys
    async fn table_info(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String>;
    /// What `table_info` reads, for the console history's label
    fn info_label(&self) -> &'static str {
        "Columns"
    }
    /// Why the grid doesn't save on this engine, for the default apply_edits
    fn read_only(&self, conn: &Conn) -> String {
        format!("Editing in the grid is not available for {} yet.", conn.engine.label())
    }
    /// The grid's edits and the column editor's ALTERs, in one transaction. Not available by default: `read_only`
    /// words why.
    async fn apply_edits(&self, _req: EditRequest, conn: &Conn, _cx: Ctx<'_>) -> Result<EditOutcome, String> {
        Err(self.read_only(conn))
    }
    /// The diagram of the `picked` tables of one schema (None: every table). None by default: no foreign keys.
    async fn diagram(&self, _state: &DbState, conn: &Conn, _database: &str, _schema: &str, _picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        Err(no_keys(conn))
    }
    /// Which tables of one schema reference which, for the diagram's picker. None by default, as `diagram`.
    async fn links(&self, _state: &DbState, conn: &Conn, _database: &str, _schema: &str) -> Result<Vec<[String; 2]>, String> {
        Err(no_keys(conn))
    }
}

/// Why an engine has no diagram
fn no_keys(conn: &Conn) -> String {
    format!("Diagrams draw foreign keys, and {} declares none.", conn.engine.label())
}

/// The tree's schema on an engine whose sidebar lists something else (Redis's keys, a REST engine's indexes)
fn no_objects() -> SchemaObjects {
    SchemaObjects::default()
}

/// A table's details on an engine with no declared columns (keys, documents)
fn no_info() -> TableInfo {
    TableInfo { columns: vec![], indexes: vec![], foreign_keys: vec![], kind: None }
}

/// ClickHouse's and Cassandra's grids stay read only
fn tables_read_only(conn: &Conn) -> String {
    format!("{} tables are read only here.", conn.engine.label())
}

struct Sqlx;
struct Mongo;
struct Redis;
/// A REST console's driver, one per client type
struct Rest<C>(PhantomData<C>);
struct Mssql;
struct Clickhouse;
struct Cassandra;
struct Duckdb;
struct Dynamodb;
struct Oracle;

/// Every driver once, for what goes over all of them: the heartbeat and closing. `driver` below names each engine's.
pub(super) const ALL: [&dyn Driver; 11] = [&Sqlx, &Mongo, &Redis, &ELASTIC, &QDRANT, &Mssql, &Clickhouse, &Cassandra, &Duckdb, &Dynamodb, &Oracle];
const ELASTIC: Rest<elastic::EOpen> = Rest(PhantomData);
const QDRANT: Rest<qdrant::QOpen> = Rest(PhantomData);

/// The engine's driver
pub(super) fn driver(engine: Engine) -> &'static dyn Driver {
    match engine {
        Engine::Postgres | Engine::Mysql | Engine::Mariadb | Engine::Sqlite | Engine::Cockroach | Engine::Supabase => &Sqlx,
        Engine::Mongo => &Mongo,
        Engine::Redis => &Redis,
        Engine::Elasticsearch | Engine::Opensearch => &ELASTIC,
        Engine::Qdrant => &QDRANT,
        Engine::Mssql => &Mssql,
        Engine::Clickhouse => &Clickhouse,
        Engine::Cassandra => &Cassandra,
        Engine::Duckdb => &Duckdb,
        Engine::Dynamodb => &Dynamodb,
        Engine::Oracle => &Oracle,
    }
}

/// PostgreSQL, MySQL, SQLite and CockroachDB: a pool per connection and database
#[async_trait]
impl Driver for Sqlx {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<Open>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        sqlx_test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        sqlx_open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        sqlx_run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String> {
        sqlx_schema_objects(state, conn, database, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        sqlx_table_columns(state, conn, database, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        sqlx_table_info(state, conn, database, schema, table).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        edits::sqlx_apply_edits(req, conn, cx).await
    }
    async fn diagram(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        check_schema(conn, schema)?;
        let open = state.open::<Open>(conn, database).await?;
        // MySQL: a schema is a database, and a connection limited to one database reads no other
        let cross = !(conn.engine.my() && pinned(conn).is_some());
        erd::diagram(&open.pool, schema, picked, cross).await.map_err(|e| err_text(&e))
    }
    async fn links(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<Vec<[String; 2]>, String> {
        check_schema(conn, schema)?;
        let open = state.open::<Open>(conn, database).await?;
        erd::links(&open.pool, schema).await.map_err(|e| err_text(&e))
    }
}

/// MongoDB: mongosh text, its own guard kinds and runner. The tree's "schema" is a database, a table its collection.
#[async_trait]
impl Driver for Mongo {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<mongo::MOpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        mongo::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        mongo::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        mongo::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        mongo::collections(state, conn, schema).await
    }
    /// Documents have no declared columns
    async fn table_columns(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<Vec<ColumnBrief>, String> {
        Ok(vec![])
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        mongo::indexes(state, conn, schema, table).await
    }
    fn info_label(&self) -> &'static str {
        "Indexes"
    }
    fn read_only(&self, _conn: &Conn) -> String {
        "Editing documents in the grid is not available for MongoDB yet.".into()
    }
}

/// Redis: redis-cli text, its own guard kinds and runner
#[async_trait]
impl Driver for Redis {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<redis::ROpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        redis::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        redis::open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        redis::run(req, conn, cx).await
    }
    /// The tree reads keys with redis_scan, and keys have no declared columns
    async fn schema_objects(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str) -> Result<SchemaObjects, String> {
        Ok(no_objects())
    }
    async fn table_columns(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<Vec<ColumnBrief>, String> {
        Ok(vec![])
    }
    async fn table_info(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<TableInfo, String> {
        Ok(no_info())
    }
    fn read_only(&self, _conn: &Conn) -> String {
        "Editing values in the grid is not available for Redis yet.".into()
    }
}

/// The REST consoles: Elasticsearch and OpenSearch (`EOpen`), Qdrant (`QOpen`). Each reads its console text with
/// its own guard kinds (es_req, qd_req); connecting, Test, the run and the heartbeat are rest.rs's.
#[async_trait]
impl<C: rest::Console> Driver for Rest<C> {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<C>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        rest::test::<C>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        rest::open_info::<C>(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        rest::run::<C>(req, &conn, cx).await
    }
    /// The REST engines have sidebars of their own, and documents no declared columns
    async fn schema_objects(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str) -> Result<SchemaObjects, String> {
        Ok(no_objects())
    }
    async fn table_columns(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<Vec<ColumnBrief>, String> {
        Ok(vec![])
    }
    async fn table_info(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<TableInfo, String> {
        Ok(no_info())
    }
}

/// SQL Server: GO batches, top or offset … fetch, TDS attention on Cancel
#[async_trait]
impl Driver for Mssql {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<mssql::SOpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        mssql::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        mssql::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        mssql::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String> {
        mssql::schema_objects(state, conn, database, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        mssql::table_columns(state, conn, database, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        mssql::table_info(state, conn, database, schema, table).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        mssql::apply_edits(req, conn, cx).await
    }
    async fn diagram(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        let open = state.open::<mssql::SOpen>(conn, database).await?;
        erd::sqlserver::diagram(&open, schema, picked).await
    }
    async fn links(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<Vec<[String; 2]>, String> {
        let open = state.open::<mssql::SOpen>(conn, database).await?;
        erd::sqlserver::links(&open, schema).await
    }
}

/// ClickHouse: over its HTTP interface, so connecting, Test and the heartbeat are the REST engines'. The database is
/// the schema.
#[async_trait]
impl Driver for Clickhouse {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<clickhouse::CHOpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        rest::test::<clickhouse::CHOpen>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        clickhouse::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        clickhouse::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        clickhouse::schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        clickhouse::table_columns(state, conn, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        clickhouse::table_info(state, conn, schema, table).await
    }
    /// ClickHouse rewrites whole data parts to change a row, so the grid stays read only: src/lib/caps.ts
    /// `readOnly` words it for the app, which never sends one.
    fn read_only(&self, conn: &Conn) -> String {
        tables_read_only(conn)
    }
}

/// Cassandra: a driver session per keyspace; the keyspace is the schema
#[async_trait]
impl Driver for Cassandra {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<cassandra::COpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        cassandra::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        cassandra::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        cassandra::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        cassandra::schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        cassandra::table_columns(state, conn, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        cassandra::table_info(state, conn, schema, table).await
    }
    /// An update is an upsert and a delete writes a tombstone, so an edit could bring back a row or leave one
    /// behind. The grid stays read only, as ClickHouse's.
    fn read_only(&self, conn: &Conn) -> String {
        tables_read_only(conn)
    }
}

/// DuckDB: a file opened in-process, so nothing to ping; the schema is one of the file's
#[async_trait]
impl Driver for Duckdb {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<duckdb::DkOpen>::NEW
    }
    async fn test(&self, conn: &Conn, _password: Option<String>) -> Result<TestResult, String> {
        duckdb::test(conn).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        duckdb::open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        duckdb::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        duckdb::schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        duckdb::table_columns(state, conn, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        duckdb::table_info(state, conn, schema, table).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        duckdb::apply_edits(req, conn, cx).await
    }
    async fn diagram(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        let open = state.open::<duckdb::DkOpen>(conn, "").await?;
        erd::duckdb::diagram(&open, schema, picked).await
    }
    async fn links(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<Vec<[String; 2]>, String> {
        let open = state.open::<duckdb::DkOpen>(conn, "").await?;
        erd::duckdb::links(&open, schema).await
    }
}

/// DynamoDB: one SDK client per connection, on one region; the region is the tree's only schema, and there are no
/// databases. PartiQL pages by NextToken; the grid's edits go as one ExecuteTransaction. No foreign keys: no diagram.
#[async_trait]
impl Driver for Dynamodb {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<dynamodb::DyOpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        dynamodb::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        dynamodb::open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        dynamodb::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        dynamodb::schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, _schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        dynamodb::table_columns(state, conn, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, _schema: &str, table: &str) -> Result<TableInfo, String> {
        dynamodb::table_info(state, conn, table).await
    }
    fn info_label(&self) -> &'static str {
        "Keys and indexes"
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        dynamodb::apply_edits(req, conn, cx).await
    }
}

/// Oracle: one service (a pluggable database) per connection, so there are no databases to pick; a schema is a user.
/// fetch first for the row limit, a script split at /, DBMS_OUTPUT in Messages; Cancel is ALTER SYSTEM CANCEL SQL from
/// a second session, or closing the run's connection when the user may not.
#[async_trait]
impl Driver for Oracle {
    fn kept(&self) -> &'static dyn Lifecycle {
        &Life::<oracle::OrOpen>::NEW
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        oracle::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        oracle::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        oracle::run(req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        oracle::schema_objects(state, conn, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        oracle::table_columns(state, conn, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        oracle::table_info(state, conn, schema, table).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        oracle::apply_edits(req, conn, cx).await
    }
    async fn diagram(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        let open = state.open::<oracle::OrOpen>(conn, "").await?;
        erd::oracle::diagram(&open, schema, picked).await
    }
    async fn links(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<Vec<[String; 2]>, String> {
        let open = state.open::<oracle::OrOpen>(conn, "").await?;
        erd::oracle::links(&open, schema).await
    }
}

//! Each engine's module behind one trait: connecting, Test, the query line, the tree, a table's columns, the console's
//! run, the heartbeat and closing. db.rs's commands ask `driver` for the engine's and never match on engines
//! themselves. The engines on a sqlx pool (PostgreSQL, MySQL, SQLite, CockroachDB) share one driver, as
//! Elasticsearch and OpenSearch do.

use async_trait::async_trait;

use super::*;

#[async_trait]
pub(super) trait Driver: Sync {
    /// Open the connection again after a drop
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String>;
    /// Drop what the connection has open on this driver; a run still holding it keeps it until it ends
    async fn close(&self, state: &DbState, id: &str);
    /// New connection > Test
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String>;
    /// What the query line's pickers show
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String>;
    /// The console's run, and a table tab's read
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String>;
    /// The optional heartbeat, on each open connection of the driver
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>);
    /// One schema of the tree (a database or keyspace, on the engines whose database is the schema). None by
    /// default: Redis reads keys with redis_scan, the REST engines have sidebars of their own.
    async fn schema_objects(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str) -> Result<SchemaObjects, String> {
        Ok(SchemaObjects { tables: vec![], functions: vec![], procedures: None })
    }
    /// Autocomplete's columns. None by default: documents and keys have no declared columns.
    async fn table_columns(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<Vec<ColumnBrief>, String> {
        Ok(vec![])
    }
    /// A table's columns, indexes and foreign keys; nothing by default
    async fn table_info(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str, _table: &str) -> Result<TableInfo, String> {
        Ok(TableInfo { columns: vec![], indexes: vec![], foreign_keys: vec![] })
    }
    /// What `table_info` reads, for the console history's label
    fn info_label(&self) -> &'static str {
        "Columns"
    }
}

struct Sqlx;
struct Mongo;
struct Redis;
struct Elastic;
struct Qdrant;
struct Mssql;
struct Clickhouse;
struct Cassandra;

/// Every driver once, for what goes over all of them: the heartbeat and closing. `driver` below names each engine's.
pub(super) const ALL: [&dyn Driver; 8] = [&Sqlx, &Mongo, &Redis, &Elastic, &Qdrant, &Mssql, &Clickhouse, &Cassandra];

/// The engine's driver
pub(super) fn driver(engine: Engine) -> &'static dyn Driver {
    match engine {
        Engine::Postgres | Engine::Mysql | Engine::Sqlite | Engine::Cockroach => &Sqlx,
        Engine::Mongo => &Mongo,
        Engine::Redis => &Redis,
        Engine::Elasticsearch | Engine::Opensearch => &Elastic,
        Engine::Qdrant => &Qdrant,
        Engine::Mssql => &Mssql,
        Engine::Clickhouse => &Clickhouse,
        Engine::Cassandra => &Cassandra,
    }
}

/// PostgreSQL, MySQL, SQLite and CockroachDB: a pool per connection and database
#[async_trait]
impl Driver for Sqlx {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        if conn.engine == Engine::Sqlite {
            return Ok(());
        }
        state.get(conn, "").await.map(|_| ()).map_err(|e| err_text(&e))
    }
    async fn close(&self, state: &DbState, id: &str) {
        state.drop_pools(id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        sqlx_test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        sqlx_open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        sqlx_run(req, conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        sqlx_heartbeat(state, global, beat).await;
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
}

/// MongoDB: mongosh text, its own guard kinds and runner. The tree's "schema" is a database, a table its collection.
#[async_trait]
impl Driver for Mongo {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        state.mongo(conn).await.map(|_| ())
    }
    async fn close(&self, state: &DbState, id: &str) {
        state.drop_mongo(id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        mongo::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        mongo::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        mongo::run(req, conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        mongo::heartbeat(state, global, beat).await;
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str) -> Result<SchemaObjects, String> {
        mongo::collections(state, conn, schema).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, _database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        mongo::indexes(state, conn, schema, table).await
    }
    fn info_label(&self) -> &'static str {
        "Indexes"
    }
}

/// Redis: redis-cli text, its own guard kinds and runner
#[async_trait]
impl Driver for Redis {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        state.redis(conn).await.map(|_| ())
    }
    async fn close(&self, state: &DbState, id: &str) {
        state.drop_redis(id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        redis::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        redis::open_info(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        redis::run(req, conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        redis::heartbeat(state, global, beat).await;
    }
}

/// Elasticsearch and OpenSearch: Dev Tools text, its own guard kinds and runner
#[async_trait]
impl Driver for Elastic {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        rest::open::<elastic::EOpen>(state, conn).await.map(|_| ())
    }
    async fn close(&self, state: &DbState, id: &str) {
        rest::close::<elastic::EOpen>(state, id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        rest::test::<elastic::EOpen>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        rest::open_info::<elastic::EOpen>(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        rest::run::<elastic::EOpen>(req, &conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        rest::heartbeat::<elastic::EOpen>(state, global, beat).await;
    }
}

/// Qdrant: the same text as Elasticsearch, read by qd_req's guard kinds
#[async_trait]
impl Driver for Qdrant {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        rest::open::<qdrant::QOpen>(state, conn).await.map(|_| ())
    }
    async fn close(&self, state: &DbState, id: &str) {
        rest::close::<qdrant::QOpen>(state, id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        rest::test::<qdrant::QOpen>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, _database: &str) -> Result<OpenInfo, String> {
        rest::open_info::<qdrant::QOpen>(state, conn).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        rest::run::<qdrant::QOpen>(req, &conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        rest::heartbeat::<qdrant::QOpen>(state, global, beat).await;
    }
}

/// SQL Server: GO batches, top or offset … fetch, TDS attention on Cancel
#[async_trait]
impl Driver for Mssql {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        state.mssql(conn, "").await.map(|_| ()).map_err(|e| mssql::ms_err(&e))
    }
    async fn close(&self, state: &DbState, id: &str) {
        state.drop_mssql(id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        mssql::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        mssql::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        mssql::run(req, conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        mssql::heartbeat(state, global, beat).await;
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
}

/// ClickHouse: over its HTTP interface, so connecting, Test and the heartbeat are the REST engines'. The database is
/// the schema.
#[async_trait]
impl Driver for Clickhouse {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        rest::open::<clickhouse::CHOpen>(state, conn).await.map(|_| ())
    }
    async fn close(&self, state: &DbState, id: &str) {
        rest::close::<clickhouse::CHOpen>(state, id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        rest::test::<clickhouse::CHOpen>(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        clickhouse::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        clickhouse::run(req, conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        rest::heartbeat::<clickhouse::CHOpen>(state, global, beat).await;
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
}

/// Cassandra: a driver session per keyspace; the keyspace is the schema
#[async_trait]
impl Driver for Cassandra {
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        state.cassandra(conn).await.map(|_| ())
    }
    async fn close(&self, state: &DbState, id: &str) {
        state.drop_cassandra(id).await;
    }
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        cassandra::test(conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        cassandra::open_info(state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, state: &DbState, settings: &SettingsState, guard_state: &GuardState, store: &LocalStore) -> Result<RunOutcome, String> {
        cassandra::run(req, conn, state, settings, guard_state, store).await
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &mut Beat<'_>) {
        cassandra::heartbeat(state, global, beat).await;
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
}

//! Each engine's module behind one trait: connecting, Test, the query line, the tree, a table's columns, the console's
//! run, the grid's edits, the diagram, the heartbeat and closing. db.rs's commands, the grid's edits (edits.rs) and
//! the diagram (erd.rs) ask `driver` for the engine's and don't match on engines themselves.
//!
//! An engine plugs in with a unit struct in its own module that implements `EngineDriver`: its open type (`Kept`),
//! and only the reads it has. What every engine does the same way (opening the open type for a diagram, reopening,
//! closing, the heartbeat) is the blanket `Driver` impl here. The engines on a sqlx pool (PostgreSQL, MySQL, SQLite,
//! CockroachDB, Supabase) share one driver (pools/driver.rs); the REST consoles (Elasticsearch, OpenSearch, Qdrant)
//! share the generic `rest::Rest`.

use std::future::Future;

use async_trait::async_trait;

use super::*;

/// What one engine brings, implemented in the engine's own module on a unit struct. Reads it doesn't have default to
/// an empty tree, no declared columns, a read-only grid and no diagram.
pub(super) trait EngineDriver: Sync + 'static {
    /// What the engine keeps open per connection: reopened after a drop, closed with the tab (a run still holding it
    /// keeps it until it ends), pinged by the heartbeat
    type Open: Kept;
    /// New connection > Test
    fn test(&self, conn: &Conn, password: Option<String>) -> impl Future<Output = Result<TestResult, String>> + Send;
    /// What the query line's pickers show
    fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> impl Future<Output = Result<OpenInfo, String>> + Send;
    /// The console's run, and a table tab's read
    fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> impl Future<Output = Result<RunOutcome, String>> + Send;
    /// One schema of the tree (a database or keyspace, on the engines whose database is the schema). Empty by
    /// default: the engine's sidebar lists something else (Redis's keys, a REST engine's indexes).
    fn schema_objects(&self, _state: &DbState, _conn: &Conn, _database: &str, _schema: &str) -> impl Future<Output = Result<SchemaObjects, String>> + Send {
        async { Ok(SchemaObjects::default()) }
    }
    /// Autocomplete's columns. None by default: keys and documents have no declared columns.
    fn table_columns(
        &self,
        _state: &DbState,
        _conn: &Conn,
        _database: &str,
        _schema: &str,
        _table: &str,
    ) -> impl Future<Output = Result<Vec<ColumnBrief>, String>> + Send {
        async { Ok(vec![]) }
    }
    /// A table's columns, indexes and foreign keys. Empty by default, as table_columns.
    fn table_info(
        &self,
        _state: &DbState,
        _conn: &Conn,
        _database: &str,
        _schema: &str,
        _table: &str,
    ) -> impl Future<Output = Result<TableInfo, String>> + Send {
        async { Ok(TableInfo { columns: vec![], indexes: vec![], foreign_keys: vec![], kind: None, no_rollback: false }) }
    }
    /// Sizes on disk from the catalog (T27). `table`: that table and its indexes; None: every table of `schema`
    /// plus the database's total. Err by default: the engine doesn't report sizes.
    fn sizes(&self, _state: &DbState, conn: &Conn, _database: &str, _schema: &str, _table: Option<&str>) -> impl Future<Output = Result<Sizes, String>> + Send {
        async move { Err(format!("{} doesn't report sizes.", conn.engine.label())) }
    }
    /// DDL (T28): the statements that make `target` again, from the catalog only. Err by default: the engine has no DDL.
    fn ddl(&self, _state: &DbState, conn: &Conn, _database: &str, _schema: &str, _target: &DdlTarget) -> impl Future<Output = Result<Ddl, String>> + Send {
        async move { Err(format!("{} has no DDL to show.", conn.engine.label())) }
    }
    /// What `table_info` reads, for the console history's label
    fn info_label(&self) -> &'static str {
        "Columns"
    }
    /// The hint under "Lost the connection to …" when a run's statement lost it: where it was. By default the
    /// server's host and port (a file's path), "… stopped answering while the query ran."
    fn lost_hint(&self, conn: &Conn) -> String {
        let at = if conn.engine.file_based() { conn.file.clone().unwrap_or_default() } else { format!("{}:{}", host_of(conn), port_of(conn)) };
        // through an SSH tunnel (T29), the SSH server it went through too: a tunnel that dropped looks the same
        let through = match conn.ssh.as_ref().filter(|_| conn.tunnels()) {
            Some(s) => format!(" (through {}@{}{})", s.user, s.host, s.port.filter(|p| *p != 22).map(|p| format!(":{p}")).unwrap_or_default()),
            None => String::new(),
        };
        format!("{at}{through} stopped answering while the query ran.")
    }
    /// The title of a run's error on the way, not the server's: what didn't run
    const DID_NOT_RUN: &'static str = "The query did not run";
    /// Why the grid doesn't save on this engine, for the default apply_edits
    fn read_only(&self, conn: &Conn) -> String {
        format!("Editing in the grid is not available for {} yet.", conn.engine.label())
    }
    /// The grid's edits and the column editor's ALTERs, in one transaction. Not available by default: `read_only`
    /// words why.
    fn apply_edits(&self, _req: EditRequest, conn: &Conn, _cx: Ctx<'_>) -> impl Future<Output = Result<EditOutcome, String>> + Send {
        async move { Err(self.read_only(conn)) }
    }
    /// The engine draws diagrams: `diagram` and `links` below, on its open type. False (the default): no foreign
    /// keys, said before anything opens.
    const DIAGRAMS: bool = false;
    /// Before the diagram opens anything: Err when the connection can't read `schema` (MySQL limited to one database)
    fn check_schema(&self, _conn: &Conn, _schema: &str) -> Result<(), String> {
        Ok(())
    }
    /// The diagram of the `picked` tables of one schema (None: every table), on the connection's open one for the
    /// database asked for
    fn diagram(
        &self,
        _open: &Self::Open,
        conn: &Conn,
        _schema: &str,
        _picked: Option<&[String]>,
    ) -> impl Future<Output = Result<erd::SchemaDiagram, String>> + Send {
        async move { Err(no_keys(conn)) }
    }
    /// Which tables of one schema reference which, for the diagram's picker
    fn links(&self, _open: &Self::Open, conn: &Conn, _schema: &str) -> impl Future<Output = Result<Vec<[String; 2]>, String>> + Send {
        async move { Err(no_keys(conn)) }
    }
}

/// Why an engine has no diagram
fn no_keys(conn: &Conn) -> String {
    format!("Diagrams draw foreign keys, and {} declares none.", conn.engine.label())
}

/// ClickHouse's and Cassandra's grids stay read only
pub(super) fn tables_read_only(conn: &Conn) -> String {
    format!("{} tables are read only here.", conn.engine.label())
}

/// Any engine, as the commands and the session drive it. Every `EngineDriver` is one (the blanket impl below).
#[async_trait]
pub(super) trait Driver: Sync {
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String>;
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String>;
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String>;
    async fn schema_objects(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String>;
    async fn table_columns(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String>;
    async fn table_info(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String>;
    async fn sizes(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String>;
    async fn ddl(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String>;
    fn info_label(&self) -> &'static str;
    fn lost_hint(&self, conn: &Conn) -> String;
    fn did_not_run(&self) -> &'static str;
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String>;
    async fn diagram(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String>;
    async fn links(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<Vec<[String; 2]>, String>;
    /// Open the connection again after a drop: its own database, client or console
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String>;
    /// Drop what the connection has open; a run still holding it keeps it until it ends
    fn close(&self, state: &DbState, id: &str);
    /// The optional heartbeat, on each open connection at once: what each connection's checks found
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &Beat<'_>) -> Vec<(String, Option<bool>)>;
}

#[async_trait]
impl<E: EngineDriver> Driver for E {
    async fn test(&self, conn: &Conn, password: Option<String>) -> Result<TestResult, String> {
        EngineDriver::test(self, conn, password).await
    }
    async fn open_info(&self, state: &DbState, conn: &Conn, database: &str) -> Result<OpenInfo, String> {
        EngineDriver::open_info(self, state, conn, database).await
    }
    async fn run(&self, req: RunRequest, conn: Conn, cx: Ctx<'_>) -> Result<RunOutcome, String> {
        EngineDriver::run(self, req, conn, cx).await
    }
    async fn schema_objects(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<SchemaObjects, String> {
        EngineDriver::schema_objects(self, state, conn, database, schema).await
    }
    async fn table_columns(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<Vec<ColumnBrief>, String> {
        EngineDriver::table_columns(self, state, conn, database, schema, table).await
    }
    async fn table_info(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: &str) -> Result<TableInfo, String> {
        EngineDriver::table_info(self, state, conn, database, schema, table).await
    }
    async fn sizes(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        EngineDriver::sizes(self, state, conn, database, schema, table).await
    }
    async fn ddl(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        EngineDriver::ddl(self, state, conn, database, schema, target).await
    }
    fn info_label(&self) -> &'static str {
        EngineDriver::info_label(self)
    }
    fn lost_hint(&self, conn: &Conn) -> String {
        EngineDriver::lost_hint(self, conn)
    }
    fn did_not_run(&self) -> &'static str {
        E::DID_NOT_RUN
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        EngineDriver::apply_edits(self, req, conn, cx).await
    }
    async fn diagram(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        if !E::DIAGRAMS {
            return Err(no_keys(conn));
        }
        self.check_schema(conn, schema)?;
        let open = state.open::<E::Open>(conn, database).await?;
        EngineDriver::diagram(self, &open, conn, schema, picked).await
    }
    async fn links(&self, state: &DbState, conn: &Conn, database: &str, schema: &str) -> Result<Vec<[String; 2]>, String> {
        if !E::DIAGRAMS {
            return Err(no_keys(conn));
        }
        self.check_schema(conn, schema)?;
        let open = state.open::<E::Open>(conn, database).await?;
        EngineDriver::links(self, &open, conn, schema).await
    }
    async fn reopen(&self, state: &DbState, conn: &Conn) -> Result<(), String> {
        kept::reopen::<E::Open>(state, conn).await
    }
    fn close(&self, state: &DbState, id: &str) {
        kept::close::<E::Open>(state, id);
    }
    async fn heartbeat(&self, state: &DbState, global: bool, beat: &Beat<'_>) -> Vec<(String, Option<bool>)> {
        kept::heartbeat::<E::Open>(state, global, beat).await
    }
}

/// Each driver with the engines it serves, written once: `ALL` (every driver once, for what goes over all of them:
/// the heartbeat and closing) and `driver` (the engine's, an exhaustive match) both come from the one list.
macro_rules! drivers {
    ($($engines:pat => $driver:expr),* $(,)?) => {
        /// Every driver once, for what goes over all of them: the heartbeat and closing
        pub(super) const ALL: &[&dyn Driver] = &[$($driver),*];

        /// The engine's driver
        pub(super) fn driver(engine: Engine) -> &'static dyn Driver {
            match engine {
                $($engines => $driver),*
            }
        }
    };
}

drivers! {
    Engine::Postgres | Engine::Mysql | Engine::Mariadb | Engine::Sqlite | Engine::Cockroach | Engine::Supabase => &pools::driver::Pools,
    Engine::Mongo => &mongo::Mongo,
    Engine::Redis => &redis::Redis,
    Engine::Elasticsearch | Engine::Opensearch => &rest::Rest::<elastic::EOpen>::NEW,
    Engine::Qdrant => &rest::Rest::<qdrant::QOpen>::NEW,
    Engine::Mssql => &mssql::Mssql,
    Engine::Clickhouse => &clickhouse::Clickhouse,
    Engine::Cassandra => &cassandra::Cassandra,
    Engine::Duckdb => &duckdb::Duckdb,
    Engine::Dynamodb => &dynamodb::Dynamodb,
    Engine::Oracle => &oracle::Oracle,
}

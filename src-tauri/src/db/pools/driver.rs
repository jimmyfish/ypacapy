//! The sqlx engines' driver: PostgreSQL, MySQL, MariaDB, SQLite, CockroachDB and Supabase, a pool per connection and
//! database.

use super::*;

/// PostgreSQL, MySQL, SQLite and CockroachDB: a pool per connection and database
pub(in crate::db) struct Pools;

impl EngineDriver for Pools {
    type Open = Open;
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
    async fn sizes(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, table: Option<&str>) -> Result<Sizes, String> {
        sqlx_sizes(state, conn, database, schema, table).await
    }
    async fn ddl(&self, state: &DbState, conn: &Conn, database: &str, schema: &str, target: &DdlTarget) -> Result<Ddl, String> {
        ddl::sqlx_ddl(state, conn, database, schema, target).await
    }
    async fn apply_edits(&self, req: EditRequest, conn: &Conn, cx: Ctx<'_>) -> Result<EditOutcome, String> {
        edits::sqlx_apply_edits(req, conn, cx).await
    }
    const DIAGRAMS: bool = true;
    fn check_schema(&self, conn: &Conn, schema: &str) -> Result<(), String> {
        check_schema(conn, schema)
    }
    async fn diagram(&self, open: &Open, conn: &Conn, schema: &str, picked: Option<&[String]>) -> Result<erd::SchemaDiagram, String> {
        // MySQL: a schema is a database, and a connection limited to one database reads no other
        let cross = !(conn.engine.my() && pinned(conn).is_some());
        erd::diagram(open, schema, picked, cross).await.map_err(|e| err_text(&e))
    }
    async fn links(&self, open: &Open, _conn: &Conn, schema: &str) -> Result<Vec<[String; 2]>, String> {
        erd::links(open, schema).await.map_err(|e| err_text(&e))
    }
}

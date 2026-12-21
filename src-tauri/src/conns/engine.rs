//! The engines ypacapy connects to, and the facts about each that the rest of the app reads (Engine::spec). Its kinds
//! of write are the guard's (guard::spec, Engine::vocab).

use serde::{Deserialize, Serialize};

use super::SslMode;

#[derive(Serialize, Deserialize, Clone, Copy, PartialEq, Eq, Debug, Hash)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "lowercase")]
pub enum Engine {
    Postgres,
    Mysql,
    /// MySQL's wire protocol, so the same sqlx driver and the same catalog reads; its own name and glyph
    Mariadb,
    Sqlite,
    Mongo,
    Redis,
    Elasticsearch,
    Opensearch,
    Mssql,
    Qdrant,
    /// PostgreSQL's wire protocol, so the same sqlx driver; its own catalog reads, cancel and errors
    Cockroach,
    /// Over ClickHouse's HTTP interface (8123, or 8443 with TLS): its own module, not a sqlx pool
    Clickhouse,
    /// CQL's native protocol (9042) through the scylla driver: its own module, not a sqlx pool
    Cassandra,
    /// A .duckdb file on this Mac, opened in-process through the bundled duckdb crate: its own module
    Duckdb,
    /// Amazon DynamoDB (or DynamoDB Local) over HTTPS through the AWS SDK, PartiQL for queries: its own module
    Dynamodb,
    /// PostgreSQL behind Supabase's poolers (or straight to the project's database), so the same sqlx driver and
    /// catalog reads; its own name and glyph, SSL on by default, and the Transaction pooler's limits (Conn::supabase_way)
    Supabase,
    /// Oracle Database over its own wire protocol (TNS, 1521; TCPS for TLS) through Oracle's pure-Rust thin driver,
    /// oracledb: its own module. A connection goes to one service (a pluggable database), and a schema is a user.
    Oracle,
}

/// How an engine quotes an identifier (a schema or table name written into SQL)
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Quote {
    /// "name", a " inside doubled: standard SQL
    Double,
    /// `name`, a ` inside doubled: MySQL, MariaDB and ClickHouse
    Backtick,
    /// [name], a ] inside doubled: SQL Server
    Bracket,
}

impl Quote {
    pub fn ident(self, s: &str) -> String {
        match self {
            Quote::Double => format!("\"{}\"", s.replace('"', "\"\"")),
            Quote::Backtick => format!("`{}`", s.replace('`', "``")),
            Quote::Bracket => format!("[{}]", s.replace(']', "]]")),
        }
    }
}

/// What ypacapy knows about an engine, in one row per engine (Engine::spec), so adding an engine is one row here
/// rather than an arm in each of several matches.
pub struct EngineSpec {
    pub label: &'static str,
    /// A database file on this Mac, not a server: SQLite and DuckDB
    pub file_based: bool,
    /// The port a connection without one goes to (ClickHouse with TLS: 8443, clickhouse.rs). SQLite and DuckDB have
    /// none; SQL Server's tiberius defaults to 1433 itself, or asks SQL Server Browser for a named instance.
    pub port: u16,
    /// The engines on a sqlx pool (db.rs); None for the ones with a module of their own
    pub sqlx: Option<Sqlx>,
    /// Its Database field, when filled, limits the connection to that database (db.rs's `pinned`). SQLite has no
    /// databases; a MongoDB or SQL Server connection's Database is where it starts, not a limit.
    pub pins_database: bool,
    pub quote: Quote,
    /// The SSL a connection without a choice of its own goes by (Conn::ssl_mode, the sqlx engines'): Supabase takes
    /// SSL on every way in, so it requires it; the rest prefer it, as libpq does
    pub default_ssl: SslMode,
}

/// A server engine on SQL with standard quoting and nothing pinned: the fields most rows share
const SERVER: EngineSpec =
    EngineSpec { label: "", file_based: false, port: 0, sqlx: None, pins_database: false, quote: Quote::Double, default_ssl: SslMode::Prefer };

static POSTGRES: EngineSpec = EngineSpec { label: "PostgreSQL", port: 5432, sqlx: Some(Sqlx::Postgres), pins_database: true, ..SERVER };
static MYSQL: EngineSpec = EngineSpec { label: "MySQL", port: 3306, sqlx: Some(Sqlx::Mysql), pins_database: true, quote: Quote::Backtick, ..SERVER };
static MARIADB: EngineSpec = EngineSpec { label: "MariaDB", ..MYSQL };
// SQLite and DuckDB: a file, so the port is never dialled
static SQLITE: EngineSpec = EngineSpec { label: "SQLite", file_based: true, port: 5432, sqlx: Some(Sqlx::Sqlite), ..SERVER };
static MONGO: EngineSpec = EngineSpec { label: "MongoDB", port: 27017, ..SERVER };
static REDIS: EngineSpec = EngineSpec { label: "Redis", port: 6379, ..SERVER };
static ELASTICSEARCH: EngineSpec = EngineSpec { label: "Elasticsearch", port: 9200, ..SERVER };
static OPENSEARCH: EngineSpec = EngineSpec { label: "OpenSearch", ..ELASTICSEARCH };
static MSSQL: EngineSpec = EngineSpec { label: "SQL Server", port: 1433, quote: Quote::Bracket, ..SERVER };
static QDRANT: EngineSpec = EngineSpec { label: "Qdrant", port: 6333, ..SERVER };
static COCKROACH: EngineSpec = EngineSpec { label: "CockroachDB", port: 26257, sqlx: Some(Sqlx::Cockroach), pins_database: true, ..SERVER };
static CLICKHOUSE: EngineSpec = EngineSpec { label: "ClickHouse", port: 8123, quote: Quote::Backtick, ..SERVER };
static CASSANDRA: EngineSpec = EngineSpec { label: "Cassandra", port: 9042, ..SERVER };
static DUCKDB: EngineSpec = EngineSpec { label: "DuckDB", file_based: true, port: 5432, ..SERVER };
// an HTTPS endpoint, never dialled by port: aws-config picks the region's endpoint (or the connection's own)
static DYNAMODB: EngineSpec = EngineSpec { label: "DynamoDB", port: 443, ..SERVER };
static SUPABASE: EngineSpec = EngineSpec { label: "Supabase", default_ssl: SslMode::Require, ..POSTGRES };
// TCPS listeners are usually on 2484: the connection says its own port (Conn::port), New connection fills it
static ORACLE: EngineSpec = EngineSpec { label: "Oracle", port: 1521, ..SERVER };

impl Engine {
    /// Its row of facts: the one match on every engine; the methods below read it
    pub fn spec(self) -> &'static EngineSpec {
        match self {
            Engine::Postgres => &POSTGRES,
            Engine::Mysql => &MYSQL,
            Engine::Mariadb => &MARIADB,
            Engine::Sqlite => &SQLITE,
            Engine::Mongo => &MONGO,
            Engine::Redis => &REDIS,
            Engine::Elasticsearch => &ELASTICSEARCH,
            Engine::Opensearch => &OPENSEARCH,
            Engine::Mssql => &MSSQL,
            Engine::Qdrant => &QDRANT,
            Engine::Cockroach => &COCKROACH,
            Engine::Clickhouse => &CLICKHOUSE,
            Engine::Cassandra => &CASSANDRA,
            Engine::Duckdb => &DUCKDB,
            Engine::Dynamodb => &DYNAMODB,
            Engine::Supabase => &SUPABASE,
            Engine::Oracle => &ORACLE,
        }
    }
    pub fn label(self) -> &'static str {
        self.spec().label
    }
    /// A database file on this Mac, not a server: SQLite and DuckDB
    pub fn file_based(self) -> bool {
        self.spec().file_based
    }
    /// MySQL's wire protocol and SQL: MySQL itself, and MariaDB on the same driver
    pub fn my(self) -> bool {
        self.sqlx() == Some(Sqlx::Mysql)
    }
    /// The engines on a sqlx pool (db.rs); None for the ones with a module of their own
    pub fn sqlx(self) -> Option<Sqlx> {
        self.spec().sqlx
    }
    /// The port a connection without one goes to (EngineSpec::port)
    pub fn default_port(self) -> u16 {
        self.spec().port
    }
    /// An identifier quoted for this engine's SQL
    pub fn quote_ident(self, s: &str) -> String {
        self.spec().quote.ident(s)
    }
}

/// An engine on a sqlx pool: what db.rs's catalog reads and runs match on
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Sqlx {
    Postgres,
    Mysql,
    Sqlite,
    /// on sqlx's PostgreSQL driver; where its catalog or behaviour differs, it has an arm of its own
    Cockroach,
}

impl From<Sqlx> for Engine {
    fn from(k: Sqlx) -> Engine {
        match k {
            Sqlx::Postgres => Engine::Postgres,
            Sqlx::Mysql => Engine::Mysql,
            Sqlx::Sqlite => Engine::Sqlite,
            Sqlx::Cockroach => Engine::Cockroach,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ALL: [Engine; 17] = [
        Engine::Postgres,
        Engine::Mysql,
        Engine::Mariadb,
        Engine::Sqlite,
        Engine::Mongo,
        Engine::Redis,
        Engine::Elasticsearch,
        Engine::Opensearch,
        Engine::Mssql,
        Engine::Qdrant,
        Engine::Cockroach,
        Engine::Clickhouse,
        Engine::Cassandra,
        Engine::Duckdb,
        Engine::Dynamodb,
        Engine::Supabase,
        Engine::Oracle,
    ];

    #[test]
    fn rows_keep_the_old_answers() {
        let my: Vec<_> = ALL.into_iter().filter(|e| e.my()).collect();
        assert_eq!(my, [Engine::Mysql, Engine::Mariadb]);
        let files: Vec<_> = ALL.into_iter().filter(|e| e.file_based()).collect();
        assert_eq!(files, [Engine::Sqlite, Engine::Duckdb]);
        let pins: Vec<_> = ALL.into_iter().filter(|e| e.spec().pins_database).collect();
        assert_eq!(pins, [Engine::Postgres, Engine::Mysql, Engine::Mariadb, Engine::Cockroach, Engine::Supabase]);
        assert_eq!(Engine::Supabase.sqlx(), Some(Sqlx::Postgres));
        assert_eq!(Engine::Supabase.default_port(), 5432);
        assert_eq!(Engine::Mariadb.label(), "MariaDB");
        assert_eq!(Engine::Opensearch.default_port(), 9200);
        // every row has a label and a port of its own, none left at SERVER's blanks
        assert!(ALL.iter().all(|e| !e.label().is_empty() && e.default_port() != 0));
    }

    #[test]
    fn quoting_styles() {
        assert_eq!(Engine::Mariadb.quote_ident("a`b"), "`a``b`");
        assert_eq!(Engine::Mysql.quote_ident("x\"y"), "`x\"y`");
        assert_eq!(Engine::Clickhouse.quote_ident("a`b"), "`a``b`");
        assert_eq!(Engine::Mssql.quote_ident("a]b"), "[a]]b]");
        assert_eq!(Engine::Postgres.quote_ident("a\"b"), "\"a\"\"b\"");
        assert_eq!(Engine::Oracle.quote_ident("a`b"), "\"a`b\"");
        let backtick: Vec<_> = ALL.into_iter().filter(|e| e.spec().quote == Quote::Backtick).collect();
        assert_eq!(backtick, [Engine::Mysql, Engine::Mariadb, Engine::Clickhouse]);
        let bracket: Vec<_> = ALL.into_iter().filter(|e| e.spec().quote == Quote::Bracket).collect();
        assert_eq!(bracket, [Engine::Mssql]);
    }

    /// Writes src/bindings/engineFacts.ts beside ts-rs's bindings: each engine's row as the window reads it (its name,
    /// default port, whether it's a file, its SSL default, the wire it shares), so the engine modules in
    /// src/lib/engine/ read these instead of typing them again. CI fails when the file isn't committed as this writes it.
    #[test]
    fn export_engine_facts() {
        let rows: Vec<String> = ALL
            .iter()
            .map(|&e| {
                let s = e.spec();
                // a file is never dialled, so its row's port means nothing: the window reads none
                let port = if s.file_based { "null".to_string() } else { s.port.to_string() };
                let wire = match s.sqlx {
                    Some(Sqlx::Postgres | Sqlx::Cockroach) => "\"pg\"",
                    Some(Sqlx::Mysql) => "\"my\"",
                    Some(Sqlx::Sqlite) | None => "null",
                };
                format!(
                    "  {}: {{ name: {}, port: {port}, fileBased: {}, defaultSsl: {}, wire: {wire} }},",
                    serde_json::to_value(e).unwrap().as_str().unwrap(),
                    serde_json::to_string(s.label).unwrap(),
                    s.file_based,
                    serde_json::to_string(&s.default_ssl).unwrap(),
                )
            })
            .collect();
        let ts = format!(
            r#"// Generated by `cargo test` (conns::engine::tests::export_engine_facts) from Engine::spec. Change the Rust rows
// and run `cargo test`; never edit this file by hand.

import type {{ Engine }} from "./Engine";
import type {{ SslMode }} from "./SslMode";

/** What Rust knows about an engine (EngineSpec) that the window reads too */
export interface EngineFacts {{
  /** its name: the query line, the empty states, the engine list on Home */
  name: string;
  /** the port a connection without one goes to; null: a database file on this Mac, never dialled */
  port: number | null;
  /** a database file on this Mac, not a server: SQLite and DuckDB */
  fileBased: boolean;
  /** the SSL a connection without a choice of its own goes by */
  defaultSsl: SslMode;
  /** the wire protocol and SQL of the driver it shares: "pg" (PostgreSQL's), "my" (MySQL's); null: its own */
  wire: "pg" | "my" | null;
}}

/** Every engine's facts, in Rust's order */
export const ENGINE_FACTS = {{
{rows}
}} as const satisfies Record<Engine, EngineFacts>;
"#,
            rows = rows.join("\n"),
        );
        let path = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/bindings/engineFacts.ts");
        std::fs::create_dir_all(path.parent().unwrap()).unwrap();
        std::fs::write(path, ts).unwrap();
    }
}

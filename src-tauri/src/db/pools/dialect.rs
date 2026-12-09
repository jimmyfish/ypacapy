//! What sets each sqlx engine apart, as one table per engine: the code on a pool reads its Open's dialect instead of
//! matching on the engine at each use. `Dialect::of` is the only match on the engine; the server's version may then
//! turn MySQL's into MariaDB's.

use super::*;
use crate::conns::Sqlx;

/// How a driver numbers the binds of a statement
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(in crate::db) enum Marks {
    /// PostgreSQL and DuckDB: $1, $2
    Dollar,
    /// SQLite: ?1, ?2 (each list is bound once and may be named many times)
    Numbered,
    /// MySQL: ? each, one bind per mark
    Question,
    /// SQL Server (tiberius): @P1, @P2
    AtP,
    /// Oracle: :1, :2
    Colon,
}

impl Marks {
    /// The style the console's copy of a catalog statement shows its binds in
    pub fn binds(self) -> console::Binds {
        match self {
            Marks::Dollar => console::Binds::Dollar,
            Marks::Numbered | Marks::Question => console::Binds::Question,
            Marks::AtP => console::Binds::AtP,
            Marks::Colon => console::Binds::Colon,
        }
    }
    /// The mark for bind `i` (from 1)
    pub fn mark(self, i: usize) -> String {
        match self {
            Marks::Dollar => format!("${i}"),
            Marks::Numbered => format!("?{i}"),
            Marks::Question => "?".into(),
            Marks::AtP => format!("@P{i}"),
            Marks::Colon => format!(":{i}"),
        }
    }
    /// What's always true in a where: T-SQL has no `true`, nor has Oracle before 23ai
    pub fn always(self) -> &'static str {
        match self {
            Marks::AtP | Marks::Colon => "1 = 1",
            Marks::Dollar | Marks::Numbered | Marks::Question => "true",
        }
    }
}

/// A schema's tables (name, kind, estimate): a statement bound to the schema, or one with the schema written in
/// where it says `{s}` (SQLite names an attached database in the table's place)
pub(in crate::db) enum Tables {
    Bound(&'static str),
    Written(&'static str),
}

type Places = for<'a> fn(&'a Open, &'a Conn) -> BoxFuture<'a, Result<OpenInfo, sqlx::Error>>;
type Info = for<'a> fn(&'a Pool, &'a str, &'a str) -> BoxFuture<'a, Result<TableInfo, sqlx::Error>>;
type Diagram = for<'a> fn(&'a Pool, &'a str, Option<&'a [String]>, bool) -> BoxFuture<'a, Result<erd::SchemaDiagram, sqlx::Error>>;
type Links = for<'a> fn(&'a Pool, &'a str) -> BoxFuture<'a, Result<Vec<[String; 2]>, sqlx::Error>>;

/// The sqlx driver a dialect's pool is opened on
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(in crate::db) enum Wire {
    Pg,
    My,
    Lite,
}

/// How a run's statement is stopped on Cancel: from another connection, on the run's session
pub(in crate::db) struct Cancel {
    /// what a run asks for the id of its session, before its statements
    pub session_id: &'static str,
    /// what stops the statement on the session `id`. None when the id isn't the shape the server gives, so nothing
    /// but a number or a hex session id is ever written into SQL.
    pub stop: fn(&str) -> Option<String>,
}

pub(in crate::db) struct Dialect {
    /// the engine its errors, identifiers and labels are worded for
    pub engine: Engine,
    pub wire: Wire,
    /// what the server's version is read with, and the answer in the query line's words, with the dialect the server
    /// speaks when it isn't this one (a MySQL connection's server is MariaDB)
    pub version_sql: &'static str,
    pub version: fn(&str) -> (String, Option<&'static Dialect>),
    /// None: no server to ask (SQLite; a cancelled run stops at the worker's next row step)
    pub cancel: Option<Cancel>,
    /// a server, which drops idle sessions: pinged by the heartbeat, opened again after a lost run (not a file)
    pub beats: bool,
    /// a client certificate (with its key, maybe in the same file) signs the user in (CockroachDB)
    pub client_cert: bool,
    /// the SQLSTATE of a transaction the server rolled back and asks to be run again (CockroachDB's 40001)
    pub retry: Option<&'static str>,
    /// the query line's databases and schemas, and where it starts
    pub places: Places,
    pub tables: Tables,
    /// a schema's functions and procedures, by name, bound to the schema
    pub routines: Option<&'static str>,
    /// autocomplete's columns (name, type, primary), bound to the schema and the table
    pub columns: &'static str,
    /// a table's columns, indexes and foreign keys
    pub info: Info,
    /// the diagram of the picked tables (`cross`: keys may reach other schemas), and which tables reference which
    pub diagram: Diagram,
    pub links: Links,
}

impl Dialect {
    /// The dialect an engine's connection opens on (a MySQL or MariaDB one is MySQL's until the server's version
    /// says MariaDB); None for an engine with a module of its own, never on a sqlx pool
    pub fn of(engine: Engine) -> Option<&'static Dialect> {
        engine.sqlx().map(|kind| match kind {
            Sqlx::Postgres => &POSTGRES,
            Sqlx::Cockroach => &COCKROACH,
            Sqlx::Mysql => &MYSQL,
            Sqlx::Sqlite => &SQLITE,
        })
    }
    /// A sqlx connection's dialect (driver() sends only those here); Err for any other engine
    pub fn of_conn(conn: &Conn) -> Result<&'static Dialect, String> {
        Dialect::of(conn.engine).ok_or_else(|| format!("{} has no sqlx pool", conn.engine.label()))
    }
}

impl Pool {
    /// How the pool's driver numbers binds
    pub(in crate::db) fn marks(&self) -> Marks {
        match self {
            Pool::Pg(_) => Marks::Dollar,
            Pool::My(_) => Marks::Question,
            Pool::Lite(_) => Marks::Numbered,
        }
    }
    /// PostgreSQL's wire protocol (PostgreSQL, CockroachDB, Supabase): a search_path per run, pg_type for raw types
    pub(in crate::db) fn pg(&self) -> bool {
        matches!(self, Pool::Pg(_))
    }
}

/// "PostgreSQL 16.4 on aarch64 …": the name and the version
fn pg_version(v: &str) -> (String, Option<&'static Dialect>) {
    (v.split_whitespace().take(2).collect::<Vec<_>>().join(" "), None)
}

/// "8.4.3", "11.4.2-MariaDB-ubu2404": MariaDB's server says so in its version, and speaks MariaDB's dialect
fn my_version(v: &str) -> (String, Option<&'static Dialect>) {
    let num = v.split('-').next().unwrap_or(v);
    let mariadb = v.to_lowercase().contains("mariadb");
    (format!("{} {num}", if mariadb { "MariaDB" } else { "MySQL" }), mariadb.then_some(&MARIADB))
}

fn pg_cancel(id: &str) -> Option<String> {
    id.parse::<i64>().ok().map(|pid| format!("select pg_cancel_backend({pid})"))
}

fn my_cancel(id: &str) -> Option<String> {
    id.parse::<i64>().ok().map(|pid| format!("kill query {pid}"))
}

/// A schema's functions and procedures, by name (PostgreSQL and CockroachDB)
const PG_ROUTINES: &str = "select distinct p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname::text = $1 order by 1";

const PG_COLUMNS: &str = "select a.attname::text, format_type(a.atttypid, a.atttypmod), \
     exists(select 1 from pg_index i where i.indrelid = a.attrelid and i.indisprimary and a.attnum = any(i.indkey))::text \
     from pg_attribute a \
     where a.attrelid = (quote_ident($1) || '.' || quote_ident($2))::regclass and a.attnum > 0 and not a.attisdropped order by a.attnum";

const POSTGRES: Dialect = Dialect {
    engine: Engine::Postgres,
    wire: Wire::Pg,
    version_sql: "select version()",
    version: pg_version,
    cancel: Some(Cancel { session_id: "select pg_backend_pid()::text", stop: pg_cancel }),
    beats: true,
    client_cert: false,
    retry: None,
    places: |o, c| Box::pin(catalog::pg_places(o, c)),
    tables: Tables::Bound(
        "select c.relname::text, c.relkind::text, case when c.reltuples < 0 then null else c.reltuples::bigint::text end \
         from pg_class c join pg_namespace n on n.oid = c.relnamespace \
         where n.nspname::text = $1 and c.relkind in ('r', 'p', 'v', 'm', 'f') and not c.relispartition order by c.relname",
    ),
    routines: Some(PG_ROUTINES),
    columns: PG_COLUMNS,
    info: |p, s, t| Box::pin(catalog::pg_info(p, s, t)),
    diagram: |p, s, picked, _| Box::pin(erd::postgres(p, s, picked)),
    links: |p, s| Box::pin(erd::pg_links(p, s)),
};

/// CockroachDB, on the PostgreSQL driver: where its catalog or behaviour differs (crdb.rs)
const COCKROACH: Dialect = Dialect {
    engine: Engine::Cockroach,
    version: |v| (crdb::version(v), None),
    cancel: Some(Cancel { session_id: crdb::SESSION_ID, stop: crdb::cancel }),
    client_cert: true,
    retry: Some(crdb::RETRY),
    tables: Tables::Bound(crdb::TABLES),
    ..POSTGRES
};

const MYSQL: Dialect = Dialect {
    engine: Engine::Mysql,
    wire: Wire::My,
    version_sql: "select version()",
    version: my_version,
    cancel: Some(Cancel { session_id: "select cast(connection_id() as char)", stop: my_cancel }),
    beats: true,
    client_cert: false,
    retry: None,
    places: |o, c| Box::pin(catalog::my_places(o, c)),
    tables: Tables::Bound(
        "select cast(TABLE_NAME as char), cast(TABLE_TYPE as char), cast(TABLE_ROWS as char) from information_schema.TABLES where TABLE_SCHEMA = ? order by TABLE_NAME",
    ),
    routines: Some("select cast(ROUTINE_NAME as char) from information_schema.ROUTINES where ROUTINE_SCHEMA = ? order by ROUTINE_NAME"),
    columns: "select cast(COLUMN_NAME as char), cast(COLUMN_TYPE as char), cast(COLUMN_KEY = 'PRI' as char) \
              from information_schema.COLUMNS where TABLE_SCHEMA = ? and TABLE_NAME = ? order by ORDINAL_POSITION",
    info: |p, s, t| Box::pin(catalog::my_info(p, s, t, false)),
    diagram: |p, s, picked, cross| Box::pin(erd::mysql(p, s, picked, cross)),
    links: |p, s| Box::pin(erd::my_links(p, s)),
};

/// MariaDB, on the MySQL driver, once the server's version says so: its catalog writes defaults its own way
const MARIADB: Dialect = Dialect {
    engine: Engine::Mariadb,
    info: |p, s, t| Box::pin(catalog::my_info(p, s, t, true)),
    ..MYSQL
};

const SQLITE: Dialect = Dialect {
    engine: Engine::Sqlite,
    wire: Wire::Lite,
    version_sql: "select sqlite_version()",
    version: |v| (format!("SQLite {v}"), None),
    // TODO: SQLite has no server to ask; a cancelled run stops at the worker's next row step
    // (sqlite3_interrupt through the raw handle would stop a long single step too).
    cancel: None,
    beats: false,
    client_cert: false,
    retry: None,
    places: |o, _| Box::pin(async move { Ok(OpenInfo { server: o.server.clone(), databases: vec![], database: String::new(), schemas: vec!["main".into()], default_schema: "main".into() }) }),
    tables: Tables::Written("select name, type, null from {s}.sqlite_master where type in ('table', 'view') and name not like 'sqlite\\_%' escape '\\' order by name"),
    routines: None,
    columns: "select name, lower(type), cast(pk > 0 as text) from pragma_table_info(?2, ?1) order by cid",
    info: |p, s, t| Box::pin(catalog::lite_info(p, s, t)),
    diagram: |p, s, picked, _| Box::pin(erd::sqlite(p, s, picked)),
    links: |p, s| Box::pin(erd::lite_links(p, s)),
};

// Each engine in one place: what it is called, where it listens, how its SQL reads, and what it can do where engines
// of a family differ. A new engine is one row here (plus its glyph in EngineIcon, which draws). lib/engines.ts holds
// what a family shares (its editor, its guard's kinds, its words), lib/dialect.ts each SQL dialect; this file imports
// only those that import nothing back, so lib/sql.ts and lib/engines.ts can read it without a cycle.

import type { SqlLanguage } from "sql-formatter";
import type { Ctx, Family, FamilySpec } from "./engines";
import type { Conn, Engine } from "../types";
import { CH_SQL, CQL, MY_SQL, PG_SQL, PLAIN_SQL, TSQL, type SqlDialect } from "./dialect";
import { SUPABASE_SCHEMAS, SUPABASE_USER_HELP } from "./supabase";
import { ORACLE_CLOSED, ORACLE_GROUP_TITLE, ORACLE_PASSWORD_HELP, ORACLE_SCHEMAS, ORACLE_SQL, oracleCtxTitle } from "./oracle";

export interface EngineCaps {
  /** "PostgreSQL": the query line, the empty states, the engine list on Home */
  name: string;
  /** the engine field's name, and Test's "not MySQL / MariaDB", where it says more than the name */
  fullName?: string;
  /** "PG": the short tag on a query line and a connection card */
  label: string;
  /** what the engine filter and the connection search match besides the name: aliases and kinds */
  words: string;
  /** what config and env keys call it: a key's prefix (PG_HOST, SCYLLA_HOST) or a word glued to another
   *  (REDISCONFIG), for the clipboard import. Lower case */
  aliases: readonly string[];
  /** a driver, dialect or adapter value that names it (pgsql, psycopg, tedious, phpredis): the import's engine key */
  drivers: RegExp;
  /** the URL schemes it reads; the first is the one it writes. Lower case */
  schemes: readonly string[];
  /** schemes other clients write for it, read as its first (postgis://, pgsql://, crdb://) */
  schemeAliases: readonly string[];
  /** the default port; undefined: no network, a file on this Mac (SQLite, DuckDB: isFile) */
  port: number | undefined;
  family: Family;
  /** Format's dialect (sql-formatter); "sql" where the text isn't SQL */
  dialect: SqlLanguage;
  /** its SQL dialect (lib/dialect.ts): how it folds and quotes names, its keywords and colouring, a table page's text,
   *  rowids and typed literals. Every SQL engine has one; undefined: the engine's text isn't SQL */
  sql?: SqlDialect;
  /** what the console history calls its text, and who says it where that isn't the name */
  lang: string;
  says?: string;
  /** the column editor's type suggestions */
  columnTypes: readonly string[];
  /** its Queries settings, where it words them apart from its family */
  queries?: FamilySpec["queries"];
  /** leading words that write, beside its family's (the task manager's tag, never the guard) */
  write?: RegExp;
  /** why its tables' rows and columns can't be changed in the grid and the column editor; null: they can */
  readOnly: string | null;
  /** ER diagrams: it declares foreign keys */
  diagram: boolean;
  /** the column editor changes its tables' columns (ALTER TABLE); false: there's no column editor */
  alter: boolean;
  /** a database is the schema, with no schemas inside it: the query line's database picks the tree's schema, and
   *  an unqualified name means the database's */
  dbIsSchema: boolean;
  /** what the tree's top level is: the database's schemas, or the databases (keyspaces) themselves. The sidebar's
   *  heading, its Refresh and its filter's words follow it, in `db`'s words */
  tree: "schema" | "db";
  /** a database, in its own words: the tree's Refresh, the query line's picker, the connection's field (where the
   *  engine words its field its own way, connSpec's dbField: Oracle's Service name or SID) */
  db: "Database" | "Keyspace";
  /** its own databases or keyspaces: listed last in the tree, folded under System databases (or keyspaces) */
  system: readonly string[];
  /** where the tree lists a materialized view: with the tables (it holds rows of its own: PostgreSQL, ClickHouse),
   *  or as a view (Cassandra's only kind of view) */
  matviewsIn: "tables" | "views";
  /** the query line picks the session's schema (PostgreSQL's search_path, DuckDB's SET schema) */
  schemaPick: boolean;
  /** what the tree calls its functions group: DuckDB's are macros; null: the tree has none (SQLite, MongoDB) */
  functions: "Functions" | "Macros" | null;
  /** what the tree lists: tables (their rows), or MongoDB's collections (their documents) */
  leaf: "table" | "collection";
  /** what the tree's filter searches, in its words: the objects, and their names */
  treeWords: { objects: string; names: string };
  /** how a later page is reached: an offset written into the text, or the paging state the server gave back
   *  (Cassandra). By state a table tab's text has no limit or order by, and there's no sorting by a column head; the
   *  run says whether a next page follows (RunOutcome's `more`) */
  paging: "offset" | "state";
  /** what the connection dialog's encryption tab is called */
  tlsTab: "SSL" | "TLS";
  /** the connection dialog's help under Host, User, Password (not with URL only) and the database field, where the
   *  engine has something to say there (the database field's is read through connSpec's dbField, which can word it
   *  apart) */
  help: { host?: string; user?: string; password?: string; db?: string };
  /** what DROP calls a materialized view */
  matview: "materialized view" | "view";
  /** what Cancel did, under Cancelled; null: the database was asked to stop the statement */
  cancelled: string | null;
  /** what happened, under "Stopped by closing the connection": ypacapy closed the query's connection because the
   *  database didn't stop the statement when asked (RunOutcome's cancelled `closed`); null: the generic line */
  closed: string | null;
  /** how Stop goes, for the task manager: `via`, when the server stops the statement itself (how ypacapy asks);
   *  `write`, what a stopped write leaves behind; `any`, what it says before Stop of any run, write or not, and
   *  `line`, what it says while it stops (SQLite stops at the next row); null: nothing worth saying before Stop */
  stop: { via?: string; write?: string; any?: string; line?: string } | null;
  /** what the statement timeout did; null: Settings › Queries sets it */
  timedOut: string | null;
  /** the wire protocol and SQL of an engine it shares a driver with: "pg" (PostgreSQL, CockroachDB), "my" (MySQL,
   *  MariaDB); null: its own */
  wire: "pg" | "my" | null;
  /** the schema an unqualified name means when the session names none (and the database isn't the schema) */
  defaultSchema: string;
  /** the query line's chip for the database, where the engine's says more than its family's (FamilySpec.ctx): Oracle's
   *  service or SID, titled from the connection, as a pill */
  ctx?: Ctx;
  /** the tooltip of the tree's group its own schemas fold into, under its name and glyph (`system`); missing: they
   *  fold under System databases (or keyspaces) */
  systemGroup?: string;
}

/** what a SQL engine is unless it says otherwise */
const SQL = { family: "sql", lang: "SQL", readOnly: null, diagram: true, alter: true, dbIsSchema: false, tree: "schema", db: "Database", system: [], matviewsIn: "tables", schemaPick: false, functions: "Functions", leaf: "table", treeWords: { objects: "tables, views and functions", names: "table, view and function names" }, paging: "offset", tlsTab: "SSL", help: {}, matview: "view", cancelled: null, closed: null, stop: null, timedOut: null, queries: undefined, write: undefined, wire: null, defaultSchema: "public", schemes: [], schemeAliases: [], sql: PLAIN_SQL } as const;
/** engines with a sidebar of their own: none of the SQL questions are asked of them, but each answers */
const OWN = { ...SQL, sql: undefined, diagram: false, alter: false, dialect: "sql", columnTypes: [], tlsTab: "TLS" } as const;

const MY_TYPES = ["tinyint", "int", "bigint", "decimal(12,2)", "double", "varchar(255)", "char(3)", "text", "boolean", "date", "datetime", "timestamp", "json", "blob"];
const PG_TYPES = ["int2", "int4", "int8", "numeric(12,2)", "real", "float8", "text", "varchar(255)", "char(3)", "bool", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "json", "jsonb", "bytea"];
const ROLLS_BACK = "Stopping rolls back the statement it's on. Statements before it stay done.";
const REDIS_STOP = "Redis can't stop a command once it starts. Capy gave up waiting and grabs a fresh connection for the next one.";

/** The engines by group, in list order: the engine field's groups, and the order engines are listed anywhere */
export const ENGINE_GROUPS: readonly (readonly [string, readonly Engine[]])[] = [
  ["SQL", ["postgres", "mysql", "mariadb", "sqlite", "mssql", "oracle", "cockroach", "supabase"]],
  ["Document", ["mongo"]],
  ["Key-value", ["redis", "dynamodb"]],
  ["Search", ["elasticsearch", "opensearch"]],
  ["Vector", ["qdrant"]],
  ["Columnar", ["clickhouse", "duckdb"]],
  ["Wide-column", ["cassandra"]],
];
export const ENGINES: readonly Engine[] = ENGINE_GROUPS.flatMap(([, list]) => list);

const CAPS: Record<Engine, EngineCaps> = {
  postgres: { ...SQL, stop: { via: "pg_cancel_backend", write: ROLLS_BACK }, wire: "pg", sql: PG_SQL, schemaPick: true, name: "PostgreSQL", label: "PG", words: "postgresql postgres pg", aliases: ["pg", "postgres", "postgresql"], drivers: /postgres|pgsql|psycopg|asyncpg|^pg$/, schemes: ["postgresql", "postgres"], schemeAliases: ["postgis", "pgsql"], port: 5432, dialect: "postgresql", says: "Postgres", columnTypes: PG_TYPES, matview: "materialized view" },
  mysql: { ...SQL, stop: { via: "KILL QUERY", write: ROLLS_BACK }, wire: "my", name: "MySQL", label: "MYSQL", words: "mysql", aliases: ["mysql"], drivers: /mysql/, schemes: ["mysql"], port: 3306, dialect: "mysql", sql: MY_SQL, columnTypes: MY_TYPES, dbIsSchema: true },
  // MySQL's wire protocol, so the same driver and the same SQL; its own name and glyph, so it's found by name
  mariadb: { ...SQL, stop: { via: "KILL QUERY", write: ROLLS_BACK }, wire: "my", name: "MariaDB", label: "MARIA", words: "mariadb maria mysql", aliases: ["mariadb"], drivers: /mariadb/, schemes: ["mariadb"], port: 3306, dialect: "mariadb", sql: MY_SQL, columnTypes: MY_TYPES, dbIsSchema: true },
  sqlite: { ...SQL, defaultSchema: "main", functions: null, stop: { line: "Stopping at the next row", any: "SQLite stops at the next row it reads." }, name: "SQLite", label: "SQLITE", words: "sqlite file", aliases: ["sqlite"], drivers: /sqlite/, schemes: ["sqlite"], port: undefined, dialect: "sqlite", columnTypes: ["INTEGER", "REAL", "NUMERIC", "TEXT", "BLOB"] },
  mssql: {
    ...SQL, stop: { via: "an attention signal", write: "Stopping rolls back the statement it's on. Batches before it stay done." },
    name: "SQL Server",
    label: "MS",
    words: "sql server sqlserver mssql microsoft azure t-sql tsql",
    aliases: ["mssql", "sqlserver"],
    drivers: /sqlsrv|mssql|sqlserver|tedious/,
    schemes: ["sqlserver", "mssql"],
    treeWords: { objects: "tables, views, procedures and functions", names: "table, view, procedure and function names" },
    port: 1433,
    dialect: "transactsql",
    sql: TSQL,
    lang: "T-SQL",
    tlsTab: "TLS",
    help: {
      password: "User and Password are a SQL Server login. Windows and Microsoft Entra sign-in aren't in yet.",
      db: "Empty opens the login's default database, usually master. Switch databases from the query line.",
    },
   
    columnTypes: ["tinyint", "smallint", "int", "bigint", "decimal(12,2)", "float", "bit", "nvarchar(255)", "nvarchar(max)", "varchar(255)", "char(3)", "date", "time", "datetime2", "datetimeoffset", "uniqueidentifier", "varbinary(max)"],
    defaultSchema: "dbo",
    queries: ["Row limit", "Added as top to a select that has no top or offset of its own", "Statement timeout", "0 lets a statement run as long as it takes. A timeout stops it the way Cancel does", "Keeps idle connections open with select 1"],
    closed: "SQL Server didn't answer the attention signal within 5 s, so ypacapy closed the query's connection. Anything the statement wrote is rolled back.",
  },
  // Oracle over its own wire (the oracledb crate): one service (or SID) per connection, its schemas in the tree with the
  // user's own first and Oracle's own folded in one group (lib/oracle.ts). Cancel is alter system cancel sql from a
  // second session; without that privilege the query's connection is closed instead
  oracle: {
    ...SQL, stop: { via: "alter system cancel sql", write: ROLLS_BACK },
    cancelled: "ypacapy sent alter system cancel sql from a second session, and Oracle stopped the statement with ORA-01013. Anything it wrote is rolled back. The connection stays open.",
    name: "Oracle",
    label: "OR",
    words: "oracle ora pl/sql plsql tns sid service name pdb",
    aliases: ["oracle"],
    drivers: /oracle|oci8/,
    schemes: ["oracle"],
    port: 1521,
    dialect: "plsql",
    sql: ORACLE_SQL,
    schemaPick: true,
    columnTypes: ["number(10)", "number(19)", "number(12,2)", "binary_double", "varchar2(255)", "nvarchar2(255)", "char(3)", "clob", "blob", "raw(16)", "date", "timestamp", "timestamp with time zone", "interval day to second"],
    queries: ["Row limit", "Added to a select that has no limit of its own. On Oracle it goes in as fetch first n rows only", "Statement timeout", "0 lets a statement run as long as it takes. Then ypacapy cancels it the way Cancel does", "Keeps idle connections open with select 1 from dual"],
    write: /^(begin|declare|purge|flashback|comment|analyze)\b/i,
    system: ORACLE_SCHEMAS,
    treeWords: { objects: "tables, views, packages, procedures and functions", names: "table, view, package, procedure and function names" },
    tlsTab: "TLS",
    help: { password: ORACLE_PASSWORD_HELP },
    matview: "materialized view",
    // the user's own schema, from the server (open_info's defaultSchema)
    defaultSchema: "",
    closed: ORACLE_CLOSED,
    // one service (or SID) per connection: a chip, nothing to pick
    ctx: { title: oracleCtxTitle, text: (db) => db, look: "pill" },
    systemGroup: ORACLE_GROUP_TITLE,
  },
  cockroach: {
    ...SQL, stop: { via: "CANCEL QUERIES", write: ROLLS_BACK },
    wire: "pg",
    sql: PG_SQL,
    schemaPick: true,
    name: "CockroachDB",
    label: "CR",
    words: "cockroachdb cockroach crdb",
    aliases: ["crdb", "cockroach", "cockroachdb"],
    drivers: /cockroach/,
    schemes: ["cockroachdb"],
    schemeAliases: ["crdb"],
    port: 26257,
    dialect: "postgresql",
   
    columnTypes: ["int2", "int4", "int8", "numeric(12,2)", "float4", "float8", "text", "varchar(255)", "char(3)", "bool", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "jsonb", "bytea", "inet"],
    matview: "materialized view",
  },
  // PostgreSQL behind Supabase poolers: the same driver and SQL; its own name, glyph, defaults and help, and the schemas
  // Supabase manages folded in the tree (lib/supabase.ts). Its URLs are postgresql:// ones: the host tells it apart
  supabase: {
    ...SQL, stop: { via: "pg_cancel_backend", write: ROLLS_BACK },
    wire: "pg",
    sql: PG_SQL,
    schemaPick: true,
    name: "Supabase",
    label: "SB",
    words: "supabase supa postgres postgresql pooler supavisor",
    aliases: ["supabase"],
    drivers: /supabase/,
    port: 5432,
    dialect: "postgresql",
    says: "Postgres",
    columnTypes: PG_TYPES,
    matview: "materialized view",
    system: SUPABASE_SCHEMAS,
    systemGroup: "Schemas Supabase makes and manages: auth, storage, realtime and the rest",
    help: { user: SUPABASE_USER_HELP },
  },
  clickhouse: {
    ...SQL, stop: { via: "KILL QUERY", write: "A stopped insert may have written part of its rows: ClickHouse has no transactions." },
    name: "ClickHouse",
    label: "CH",
    words: "clickhouse ch olap columnar analytics",
    aliases: ["clickhouse", "ch"],
    drivers: /clickhouse/,
    schemes: ["clickhouse", "clickhouses", "ch"],
    port: 8123,
    dialect: "clickhouse",
    sql: CH_SQL,
   
    columnTypes: [],
    queries: ["Row limit", "Sent as ClickHouse's limit setting to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes. ClickHouse gets it as max_execution_time and stops the query itself", "Keeps idle connections open with GET /ping"],
    write: /^(optimize|system|detach|attach|exchange)\b/i,
    readOnly: "ClickHouse changes rows by rewriting whole data parts, so its tables are read only here. Write ALTER TABLE … in a query if you mean it.",
    diagram: false,
    dbIsSchema: true,
    tree: "db",
    tlsTab: "TLS",
    help: { db: "Empty uses default. Switch databases from the query line." },
    cancelled: "Capy sent KILL QUERY for this query's id on a second request. A select leaves nothing behind. A stopped insert may have written part of its rows: ClickHouse has no transactions.",
  },
  cassandra: {
    ...SQL, stop: { write: "Cassandra can't stop a request it started, so this write may still land after you stop it." },
    name: "Cassandra",
    fullName: "Cassandra / ScyllaDB",
    label: "CA",
    words: "cassandra cql scylla scylladb wide column",
    aliases: ["cassandra", "scylla"],
    drivers: /cassandra|scylla/,
    schemes: ["cassandra", "scylla"],
    port: 9042,
    dialect: "sql",
    lang: "CQL",
    sql: CQL,
    columnTypes: [],
    queries: ["Row limit", "Added to a select that has no limit of its own. On Cassandra it's the page size: Next page sends the paging state", "Statement timeout", "0 lets a statement run as long as it takes. ypacapy stops waiting then. Cassandra's own read and write timeouts apply first", "Keeps idle connections open with select release_version from system.local"],
    readOnly: "Cassandra tables are read only here: an update is an upsert, so an edit could bring a deleted row back. Write the UPDATE or INSERT in a query, where the guard reads it.",
    diagram: false,
    dbIsSchema: true,
    tree: "db",
    db: "Keyspace",
    system: ["system", "system_auth", "system_distributed", "system_schema", "system_traces", "system_views", "system_virtual_schema"],
    matviewsIn: "views",
    paging: "state",
    tlsTab: "TLS",
    help: {
      host: "One node is enough. ypacapy finds the rest of the cluster from it.",
      password: "User and Password are a Cassandra role. Leave both empty when the cluster has no sign-in.",
      db: "Where the query line starts. Empty starts in the first keyspace that isn't Cassandra's own. Switch keyspaces from the query line.",
    },
    matview: "materialized view",
    cancelled: "Cassandra has no way to stop a request it started, so Capy stopped waiting for this one. The coordinator may still finish it. A select leaves nothing behind, but a write you stop can still land.",
    timedOut: "Cassandra has no way to stop a request it started, so Capy stopped waiting at the statement timeout. A write may still land.",
  },
  // a .duckdb file on this Mac, opened in-process: PostgreSQL's query tab, DuckDB's own SQL and types
  duckdb: {
    ...SQL, stop: { via: "an interrupt", write: ROLLS_BACK },
    name: "DuckDB",
    label: "DUCK",
    words: "duckdb duck parquet olap columnar analytics file",
    aliases: ["duckdb"],
    drivers: /duckdb/,
    schemes: ["duckdb"],
    port: undefined,
    dialect: "duckdb",
    schemaPick: true,
    defaultSchema: "main",
    functions: "Macros",
    columnTypes: ["integer", "bigint", "hugeint", "decimal(18,2)", "double", "varchar", "boolean", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "json", "blob", "varchar[]"],
    queries: ["Row limit", "Added to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes. A timeout interrupts it the way Cancel does", "A file has nothing to keep open, so there's no heartbeat"],
    write: /^(copy|export|import|install|force\s+install|load|attach|detach|checkpoint)\b/i,
    cancelled: "Capy interrupted the query and DuckDB stopped it right away. Anything it had changed is rolled back.",
    timedOut: "Capy interrupted the query at the statement timeout. Anything it had changed is rolled back.",
  },
  // Amazon DynamoDB over its HTTPS API: PartiQL in PostgreSQL's query tab. One region per connection, which the tree
  // shows as its one schema with the tables under it; items have no columns to alter, only the key and what they carry
  dynamodb: {
    ...SQL, stop: { write: "DynamoDB can't take back a write it already got, so this one may land after you stop it." },
    name: "DynamoDB",
    fullName: "Amazon DynamoDB",
    label: "DDB",
    words: "dynamodb dynamo ddb aws amazon partiql key value",
    aliases: ["dynamodb", "dynamo", "ddb"],
    drivers: /dynamo/,
    // HTTPS: never asked about, but not a file either (isFile stays false)
    port: 443,
    dialect: "sql",
    lang: "PartiQL",
    columnTypes: [],
    queries: ["Row limit", "Sent as DynamoDB's Limit: how many items it reads per page, not how many it returns. Next page sends NextToken back", "Statement timeout", "0 lets a statement run as long as it takes. ypacapy stops waiting then. A write DynamoDB already took still lands", "Keeps idle connections open with ListTables"],
    diagram: false,
    alter: false,
    functions: null,
    treeWords: { objects: "tables", names: "table names" },
    paging: "state",
    tlsTab: "TLS",
    // its sign-in's help lines are the AWS fields' own (ConnBlocks' AwsFields): it has no Host, Password or database
    help: {},
    // the region comes from open_info, as the tree's one schema
    defaultSchema: "",
    cancelled: "DynamoDB answers each page in one request, so ypacapy stopped before asking for the next one. A write that was already sent has landed.",
    timedOut: "DynamoDB answers each page in one request, so ypacapy stopped waiting at the statement timeout. A write that was already sent has landed.",
  },
  mongo: { ...OWN, stop: { write: "MongoDB may still finish this write after you stop it." }, family: "mongo", name: "MongoDB", label: "MDB", words: "mongodb mongo atlas", aliases: ["mongo", "mongodb"], drivers: /mongo/, schemes: ["mongodb", "mongodb+srv"], port: 27017, lang: "mongosh", tree: "db", system: ["admin", "config", "local"], functions: null, leaf: "collection", treeWords: { objects: "collections and views", names: "collection and view names" } },
  redis: { ...OWN, family: "redis", name: "Redis", label: "REDIS", words: "redis valkey cache", aliases: ["redis", "valkey"], drivers: /redis|valkey/, schemes: ["redis", "rediss", "valkey", "valkeys"], port: 6379, lang: "Redis", cancelled: REDIS_STOP, timedOut: REDIS_STOP, help: { db: "A number, 0 to 15. Empty uses 0. Capy only peeks at this one." } },
  elasticsearch: { ...OWN, family: "es", name: "Elasticsearch", label: "ES", words: "elasticsearch elastic search es", aliases: ["elastic", "elasticsearch", "es"], drivers: /elasticsearch|^elastic$/, port: 9200, lang: "Query DSL" },
  opensearch: { ...OWN, family: "es", name: "OpenSearch", label: "OS", words: "opensearch search os", aliases: ["opensearch"], drivers: /opensearch/, port: 9200, lang: "Query DSL" },
  qdrant: { ...OWN, family: "qd", name: "Qdrant", label: "QD", words: "qdrant vector embeddings similarity", aliases: ["qdrant"], drivers: /qdrant/, port: 6333, lang: "Request" },
};

/** An engine's row; no engine yet (no connection) reads as PostgreSQL's SQL */
export const caps = (e: Engine | undefined): EngineCaps => CAPS[e ?? "postgres"];

/** one field of every engine's row, by engine */
const byEngine = <T,>(pick: (c: EngineCaps) => T) => Object.fromEntries(ENGINES.map((e) => [e, pick(CAPS[e])])) as Record<Engine, T>;
export const ENGINE_NAME = byEngine((c) => c.name);
export const ENGINE_FULL_NAME = byEngine((c) => c.fullName ?? c.name);
export const ENGINE_LABEL = byEngine((c) => c.label);
/** Why a connection's rows and columns don't change here; null: they do. The engine's reason, or a file it opens read only. */
export const editLock = (c: Conn | undefined): string | null =>
  caps(c?.engine).readOnly ?? (c?.readOnly ? "This connection opens the file read only. Turn off Read only in its settings to change rows or columns here." : null);
/** a file on this Mac (SQLite, DuckDB): no host, port, password or network to secure */
export const isFile = (e: Engine | undefined): boolean => !!e && CAPS[e].port === undefined;
/** each engine's default port */
export const PORTS = byEngine((c) => c.port);
/** every URL scheme an engine reads, and the ones other clients write for it, as the engine */
export const SCHEME_ENGINE: ReadonlyMap<string, Engine> = new Map(ENGINES.flatMap((e) => [...CAPS[e].schemes, ...CAPS[e].schemeAliases].map((s) => [s, e] as const)));

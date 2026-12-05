// Each engine in one place: what it is called, where it listens, how its SQL reads, and what it can do where engines
// of a family differ. A new engine is one row here (plus its glyph in EngineIcon, which draws). lib/engines.ts holds
// what a family shares (its editor, its guard's kinds, its words); this file imports types only, so lib/sql.ts and
// lib/engines.ts can read it without a cycle.

import type { SqlLanguage } from "sql-formatter";
import type { Family, FamilySpec } from "./engines";
import type { Engine } from "../types";

export interface EngineCaps {
  /** "PostgreSQL": the query line, the empty states, the engine list on Home */
  name: string;
  /** the engine field's name, and Test's "not MySQL / MariaDB", where it says more than the name */
  fullName?: string;
  /** "PG": the short tag on a query line and a connection card */
  label: string;
  /** what the engine filter and the connection search match besides the name: aliases and kinds */
  words: string;
  /** the default port; undefined: no network (SQLite) */
  port: number | undefined;
  family: Family;
  /** Format's dialect (sql-formatter); "sql" where the text isn't SQL */
  dialect: SqlLanguage;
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
  /** a database is the schema, with no schemas inside it: the query line's database picks the tree's schema, and
   *  an unqualified name means the database's */
  dbIsSchema: boolean;
  /** what the tree's top level is called: the sidebar's heading and its Refresh */
  treeTop: "Schema" | "Databases";
  /** how it quotes a name */
  quote: "double" | "backtick" | "bracket";
  /** what DROP calls a materialized view */
  matview: "materialized view" | "view";
  /** what Cancel did, under Cancelled; null: the database was asked to stop the statement */
  cancelled: string | null;
  /** what the statement timeout did; null: Settings › Queries sets it */
  timedOut: string | null;
}

/** what a SQL engine is unless it says otherwise */
const SQL = { family: "sql", lang: "SQL", readOnly: null, diagram: true, dbIsSchema: false, treeTop: "Schema", quote: "double", matview: "view", cancelled: null, timedOut: null, queries: undefined, write: undefined } as const;
/** engines with a sidebar of their own: none of the SQL questions are asked of them, but each answers */
const OWN = { ...SQL, diagram: false, dialect: "sql", columnTypes: [] } as const;

const PG_TYPES = ["int2", "int4", "int8", "numeric(12,2)", "real", "float8", "text", "varchar(255)", "char(3)", "bool", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "json", "jsonb", "bytea"];
const REDIS_STOP = "Redis can't stop a command once it starts. Capy gave up waiting and grabs a fresh connection for the next one.";

/** The engines by group, in list order: the engine field's groups, and the order engines are listed anywhere */
export const ENGINE_GROUPS: readonly (readonly [string, readonly Engine[]])[] = [
  ["SQL", ["postgres", "mysql", "sqlite", "mssql", "cockroach"]],
  ["Document", ["mongo"]],
  ["Key-value", ["redis"]],
  ["Search", ["elasticsearch", "opensearch"]],
  ["Vector", ["qdrant"]],
  ["Columnar", ["clickhouse"]],
];
export const ENGINES: readonly Engine[] = ENGINE_GROUPS.flatMap(([, list]) => list);

const CAPS: Record<Engine, EngineCaps> = {
  postgres: { ...SQL, name: "PostgreSQL", label: "PG", words: "postgresql postgres pg", port: 5432, dialect: "postgresql", says: "Postgres", columnTypes: PG_TYPES, matview: "materialized view" },
  mysql: { ...SQL, name: "MySQL", fullName: "MySQL / MariaDB", label: "MYSQL", words: "mysql mariadb", port: 3306, dialect: "mysql", columnTypes: ["tinyint", "int", "bigint", "decimal(12,2)", "double", "varchar(255)", "char(3)", "text", "boolean", "date", "datetime", "timestamp", "json", "blob"], dbIsSchema: true, quote: "backtick" },
  sqlite: { ...SQL, name: "SQLite", label: "SQLITE", words: "sqlite file", port: undefined, dialect: "sqlite", columnTypes: ["INTEGER", "REAL", "NUMERIC", "TEXT", "BLOB"] },
  mssql: {
    ...SQL,
    name: "SQL Server",
    label: "MS",
    words: "sql server sqlserver mssql microsoft azure t-sql tsql",
    port: 1433,
    dialect: "transactsql",
    lang: "T-SQL",
   
    columnTypes: ["tinyint", "smallint", "int", "bigint", "decimal(12,2)", "float", "bit", "nvarchar(255)", "nvarchar(max)", "varchar(255)", "char(3)", "date", "time", "datetime2", "datetimeoffset", "uniqueidentifier", "varbinary(max)"],
    quote: "bracket",
    queries: ["Row limit", "Added as top to a select that has no top or offset of its own", "Statement timeout", "0 lets a statement run as long as it takes. A timeout stops it the way Cancel does", "Keeps idle connections open with select 1"],
  },
  cockroach: {
    ...SQL,
    name: "CockroachDB",
    label: "CR",
    words: "cockroachdb cockroach crdb",
    port: 26257,
    dialect: "postgresql",
   
    columnTypes: ["int2", "int4", "int8", "numeric(12,2)", "float4", "float8", "text", "varchar(255)", "char(3)", "bool", "date", "time", "timestamp", "timestamptz", "interval", "uuid", "jsonb", "bytea", "inet"],
    matview: "materialized view",
  },
  clickhouse: {
    ...SQL,
    name: "ClickHouse",
    label: "CH",
    words: "clickhouse ch olap columnar analytics",
    port: 8123,
    dialect: "clickhouse",
   
    columnTypes: [],
    queries: ["Row limit", "Sent as ClickHouse's limit setting to a select that has no limit of its own", "Statement timeout", "0 lets a statement run as long as it takes. ClickHouse gets it as max_execution_time and stops the query itself", "Keeps idle connections open with GET /ping"],
    write: /^(optimize|system|detach|attach|exchange)\b/i,
    readOnly: "ClickHouse changes rows by rewriting whole data parts, so its tables are read only here. Write ALTER TABLE … in a query if you mean it.",
    diagram: false,
    dbIsSchema: true,
    treeTop: "Databases",
    quote: "backtick",
    cancelled: "Capy sent KILL QUERY for this query's id on a second request. A select leaves nothing behind. A stopped insert may have written part of its rows: ClickHouse has no transactions.",
  },
  mongo: { ...OWN, family: "mongo", name: "MongoDB", label: "MDB", words: "mongodb mongo atlas", port: 27017, lang: "mongosh", treeTop: "Databases" },
  redis: { ...OWN, family: "redis", name: "Redis", label: "REDIS", words: "redis valkey cache", port: 6379, lang: "Redis", cancelled: REDIS_STOP, timedOut: REDIS_STOP },
  elasticsearch: { ...OWN, family: "es", name: "Elasticsearch", label: "ES", words: "elasticsearch elastic search es", port: 9200, lang: "Query DSL" },
  opensearch: { ...OWN, family: "es", name: "OpenSearch", label: "OS", words: "opensearch search os", port: 9200, lang: "Query DSL" },
  qdrant: { ...OWN, family: "qd", name: "Qdrant", label: "QD", words: "qdrant vector embeddings similarity", port: 6333, lang: "Request" },
};

/** An engine's row; no engine yet (no connection) reads as PostgreSQL's SQL */
export const caps = (e: Engine | undefined): EngineCaps => CAPS[e ?? "postgres"];

/** one field of every engine's row, by engine */
const byEngine = <T,>(pick: (c: EngineCaps) => T) => Object.fromEntries(ENGINES.map((e) => [e, pick(CAPS[e])])) as Record<Engine, T>;
export const ENGINE_NAME = byEngine((c) => c.name);
export const ENGINE_FULL_NAME = byEngine((c) => c.fullName ?? c.name);
export const ENGINE_LABEL = byEngine((c) => c.label);
/** each engine's default port */
export const PORTS = byEngine((c) => c.port);

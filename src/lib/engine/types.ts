// What an engine module (lib/engine/<id>.ts) defines: its facts (EngineCaps: names, SQL, what it can do where engines
// of a family differ), its connection (ConnSpec: the dialog's fields, TLS, its address as a URL and back), its column
// editor's dialect, its guard's statement kinds and its glyph. Types only, so every module can read them.

import type { SqlLanguage } from "sql-formatter";
import type { Conn, RunOutcome, SslMode, TableInfo, TestResult, TlsMode } from "../../types";
import type { Ctx, Family, FamilySpec } from "../engines";
import type { EditWay } from "../edit";
import type { SqlDialect } from "../dialect";
import type { ConnDraft, EngineDraft } from "../connDraft";
import type { ParsedUrl, UrlParts } from "../connUrl";
import type { TestLine } from "../testLine";

/** One engine, whole: lib/engine/registry.ts lists every one, and caps(), connSpec(), alterDialect() and
 *  EngineIcon read it from there */
export interface EngineDef {
  /** the engine field's group; engines are listed in the registry's order, and the groups as they first come there */
  group: "SQL" | "Document" | "Key-value" | "Search" | "Vector" | "Columnar" | "Wide-column";
  /** what it is and what it can do (caps(e)); `alter` is read from the def's own alter */
  caps: Omit<EngineCaps, "alter">;
  /** its connection (connSpec(e)) */
  conn: ConnSpec;
  /** the column editor's dialect (lib/alter.ts' ALTER): how its ALTERs are written and how they land. null: there's no
   *  column editor (caps' alter is false) */
  alter: AlterKey | null;
  /** its short tag's colour (EngineTag, the query line's PG or MYSQL): a token, or a light-dark() pair of them, so it
   *  follows the theme. Coloured text like HTTP method labels, never a chip */
  color: string;
  /** its glyph for EngineIcon: fixed SVG markup, 16x16 (see components/EngineIcon.tsx) */
  glyph: string;
}

/** lib/alter.ts' column editor dialects */
export type AlterKey = "pg" | "crdb" | "my" | "mssql" | "sqlite" | "duckdb" | "oracle";

/** where a connection's server is, as the dialog asks for it: a file on this Mac (SQLite, DuckDB), AWS's sign-in and
 *  region (DynamoDB), a REST engine's http(s)://host:port/prefix (Elasticsearch, OpenSearch, Qdrant), or a host and
 *  port with a database */
export type Addr = "file" | "aws" | "rest" | "net";

/** The connection form's words and choices for a REST engine (its address is http(s)://host:port/prefix) */
export interface RestForm {
  /** it signs in with a user and password too, not only an API key or nothing */
  password: boolean;
  /** TLS for a new connection (a saved one without it is off) */
  newTls: TlsMode;
  keyHelp: string;
  tlsHelp: string;
  caHelp: string;
  certHelp: string;
}

/**
 * How a connection's databases and schemas lay out, for the tree, the query line and what an unqualified name means.
 * schemas: a database holds schemas, which the tree lists; the query line picks the database only (SQL Server,
 * SQLite, and the engines with a sidebar of their own). schemaPick: the same, and the query line picks the session's
 * schema too (PostgreSQL's search_path, DuckDB's SET schema). dbSchema: a database is the schema, with no schemas
 * inside it (MySQL): the tree lists the databases as its schemas, the query line's database picks the tree's schema,
 * and an unqualified name means the database's. dbTree: the same, but the tree's top level is the databases
 * (keyspaces) themselves, in `db`'s words (ClickHouse, Cassandra). docTree: the tree's top level is the databases,
 * which hold collections, not schemas (MongoDB). region: one region per connection, as the tree's one schema
 * (DynamoDB): the query line shows it with nothing to pick, a table's Reading and a history entry's place say it.
 * caps.ts reads the questions asked of it (dbIsSchema, treeOfDbs)
 */
export type Scope = "schemas" | "schemaPick" | "dbSchema" | "dbTree" | "docTree" | "region";

/** The schema tree's facts (components/SchemaSide.tsx), for the engines it's the sidebar of: SQL's and MongoDB's */
export interface SchemaTreeCaps {
  /** what the tree lists: tables (their rows), or MongoDB's collections (their documents) */
  leaf: "table" | "collection";
  /** what the tree's filter searches, in its words: the objects, and their names */
  words: { objects: string; names: string };
  /** its own databases, keyspaces or schemas: listed last in the tree, folded under System databases (or keyspaces) */
  system: readonly string[];
  /** the tooltip of the tree's group its own schemas fold into, under its name and glyph (`system`); missing: they
   *  fold under System databases (or keyspaces) */
  systemGroup?: string;
}

/** What only the SQL family has (DynamoDB's PartiQL too): its tree's views and functions, and the schema an
 *  unqualified name means */
export interface RelationalCaps {
  /** what DROP calls a materialized view */
  matview: "materialized view" | "view";
  /** where the tree lists a materialized view: with the tables (it holds rows of its own: PostgreSQL, ClickHouse),
   *  or as a view (Cassandra's only kind of view) */
  matviewsIn: "tables" | "views";
  /** what the tree calls its functions group: DuckDB's are macros; null: the tree has none (SQLite, DynamoDB) */
  functions: "Functions" | "Macros" | null;
  /** the schema an unqualified name means when the session names none (and the database isn't the schema) */
  defaultSchema: string;
  /** an unqualified name always means defaultSchema, whatever the session names (SQLite's main: an attached
   *  database is always named) */
  schemaFixed?: boolean;
}

type Done = Extract<RunOutcome, { kind: "done" }>;

/** the index the line above a scan's rows offers, where a Query on it would read only the items that match */
export interface ScanIndexOffer {
  /** what the line says before the button */
  offer: string;
  /** the index, as the button names it */
  name: string;
  /** the statement on the index that the button runs */
  command: string;
}

/**
 * How an engine whose rows are items reads them (DynamoDB). Its row limit counts the items read, not the rows
 * returned (DynamoDB's Limit): a run's meta has no "limit n", a page that came full says how many were read, a query
 * tab pages only when there's a page to go to, and a table page can find nothing though the table goes on (its range
 * has no total). lib/engine/dynamodb.ts has the functions.
 */
export interface ItemReads {
  /** reads are eventually or strongly consistent: Options' Reads on the connection, then the query line's Reads per
   *  query tab (Running says which) */
  consistent: boolean;
  /** a run's notes say its time, the connection and where itself: Messages adds no timing line */
  notesTimed: boolean;
  /** a select whose where doesn't give the partition key reads every item (DynamoDB's scan) */
  scans: {
    /** why it's a scan, in the editor before it runs (of complete.ts's scanHint) */
    why: (s: { table: string; attrs: string[]; key: string }) => string;
    /** the line above its rows, and the index a Query could use; n: the rows on the page */
    note: (o: Done, n: number, offset: number, limit: number) => { text: string; index?: ScanIndexOffer } | null;
    /** the statement as typed, from the command that reads it through the index; "": the run had no index */
    typed: (o: Done, command: string) => string;
    /** how a table tab reads, under its name */
    tableWay: (o: RunOutcome | undefined, where: string, pk: string | undefined, limit: number) => string;
  };
  /** a write's Done in its own words: a title before the table, and a line; null: the shared Done, rows affected */
  writeDone: (sql: string, o: Done) => { title: string; table: string; line: string } | null;
  /** a table tab's view besides the rows: its keys and indexes, read from table_info this way (DescribeTable's), in
   *  place of Columns and Indexes */
  keyTable: { cols: readonly string[]; rows: (info: TableInfo, table: string, est: number | null | undefined) => { rows: string[][]; note: string } };
}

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
  /** the default port; undefined: no network, a file on this Mac (SQLite, DuckDB: connSpec's addr "file") */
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
  /** the column editor's type suggestions (lib/colTypes.ts): a name, or the name and its other spellings */
  columnTypes: readonly ColType[];
  /** its Queries settings, where it words them apart from its family */
  queries?: FamilySpec["queries"];
  /** leading words that write, beside its family's (the task manager's tag, never the guard) */
  write?: RegExp;
  /** why its tables' rows and columns can't be changed in the grid and the column editor; null: they can */
  readOnly: string | null;
  /** why it has no column editor, where readOnly doesn't say it (DynamoDB: each item carries its own attributes) */
  noAlter?: string;
  /** it takes no DDL (DynamoDB's PartiQL has no truncate or drop): the tree's table menu offers neither */
  noDdl?: true;
  /** ER diagrams: it declares foreign keys */
  diagram: boolean;
  /** sizes on disk, from the catalog (T27): tables (a table tab's Size view and the schema's Show sizes), schema
   *  (Show sizes only), file (Show sizes, the whole file only); undefined: the engine doesn't report sizes */
  sizes?: "tables" | "schema" | "file";
  /** DDL from the catalog (T28): a table tab's DDL view, Show DDL on a table, view, routine and schema. schemas: a
   *  database holds several schemas, so the schema's DDL tab also offers Whole database; schema: the schema only;
   *  undefined: the engine has no DDL (MongoDB, Redis, Elasticsearch, Qdrant, DynamoDB) */
  ddl?: "schemas" | "schema";
  /** Explain (T30): the query tab's Explain plans a statement; analyze: Run with ANALYZE times it too; plan: no
   *  ANALYZE (SQLite); undefined: no Explain on this engine */
  explain?: "plan" | "analyze";
  /** the column editor changes its tables' columns (ALTER TABLE); false: there's no column editor */
  alter: boolean;
  /** how its databases and schemas lay out (Scope) */
  scope: Scope;
  /** a database, in its own words: the tree's Refresh, the query line's picker, the connection's field (where the
   *  engine words its field its own way, connSpec's dbField: Oracle's Service name or SID) */
  db: "Database" | "Keyspace";
  /** its schema tree, where that's its sidebar (SQL, MongoDB); undefined: a sidebar of its own (Redis, the REST
   *  engines) */
  schemaTree?: SchemaTreeCaps;
  /** what only the SQL family has; undefined: not SQL */
  relational?: RelationalCaps;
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
  /** what Cancel did, under Cancelled; null: the database was asked to stop the statement */
  cancelled: string | null;
  /** what happened, under "Stopped by closing the connection": ypacapy closed the query's connection because the
   *  database didn't stop the statement when asked (RunOutcome's cancelled `closed`); null: the generic line */
  closed: string | null;
  /** how Stop goes, for the task manager: `via`, when the server stops the statement itself (how ypacapy asks);
   *  `write`, what a stopped write leaves behind; `any`, what it says before Stop of any run, write or not, and
   *  `line`, what it says while it stops (SQLite stops at the next row); null: nothing worth saying before Stop */
  stop: { via?: string; write?: string; any?: string; line?: string } | null;
  /** `stop` for one connection, where its way in changes how Stop goes (Supabase's Transaction pooler can't cancel);
   *  undefined: the engine's `stop` */
  stopOn?: (c: Conn) => EngineCaps["stop"] | undefined;
  /** what the statement timeout did; null: Settings › Queries sets it */
  timedOut: string | null;
  /** the wire protocol and SQL of an engine it shares a driver with: "pg" (PostgreSQL, CockroachDB), "my" (MySQL,
   *  MariaDB); null: its own */
  wire: "pg" | "my" | null;
  /** the query line's chip for the database, where the engine's says more than its family's (FamilySpec.ctx): Oracle's
   *  service or SID, titled from the connection, as a pill */
  ctx?: Ctx;
  /** the query line's chip right after the connection's name, from the connection (Supabase: the pooler it goes
   *  through); null or missing: none */
  chip?: (c: Conn) => { text: string; title: string } | null;
  /** the tooltip on a table's estimate, in the tree and on a table tab's Rows, where the engine counts it itself;
   *  missing: the catalog's statistics */
  estimateTitle?: string;
  /** how a statement names a table where it isn't schema.table, the names quoted by `q` (lib/sql.ts's qualified):
   *  SQLite leaves its main schema out; DynamoDB its region, as in PartiQL "orders"."by_status" names an index */
  qualify?: (schema: string, table: string, q: (name: string) => string) => string;
  /** how its grid edits are written, where it isn't SQL's UPDATE and DELETE (lib/edit.ts's EditWay); its `row` is
   *  what a table's row is called everywhere (DynamoDB's are items) */
  gridEdit?: EditWay;
  /** its rows are items, read as DynamoDB reads them (ItemReads) */
  itemReads?: ItemReads;
}

export interface TlsInputs {
  port?: number;
  srv?: boolean;
  sslCa?: string;
  tlsCert?: string;
}

/** an engine's own fields in the connection dialog, as components/ConnBlocks.tsx draws them */
export type ConnBlock = "instance" | "datacenter" | "mongoAuth" | "duckReadOnly" | "duckExtensions" | "readIntent" | "pathPrefix" | "mongoReads" | "redisKeys" | "supabaseHost" | "oracleBy" | "oraclePriv";

/** The dialog's TLS (or SSL) tab. file: nothing to secure. none: nothing to pick, and why (DynamoDB). rest: a REST engine's, in its form's words. sslMode:
 *  PostgreSQL's and MySQL's modes with a CA file (CockroachDB adds its client certificate and key; note: a line under
 *  the CA file, Supabase's). tls: off and on,
 *  with its help, the CA file's placeholder (off while caOff says so), the client certificate's help where the
 *  server can ask for one, and the two ports TLS picks between (ClickHouse's HTTP and HTTPS) */
export type TlsPanel =
  | { kind: "file" }
  | { kind: "none"; text: string }
  | { kind: "rest" }
  | { kind: "sslMode"; clientKey?: boolean; note?: string }
  | {
      kind: "tls";
      label?: string;
      choices?: readonly [TlsMode, string][];
      help: string;
      ca: string;
      caOff?: (tls: TlsMode) => boolean;
      cert?: string;
      ports?: readonly [off: string, on: string];
    };

/** an engine's address as a URL (or SQL Server's connection string): what the dialog calls it, and how it's written and
 *  read back */
export interface ConnUrlSpec {
  word: "URL" | "connection string";
  /** the fields as the URL; never the password */
  build: (p: UrlParts) => string;
  /** what a URL typed into the dialog sets of its own fields */
  fields?: (p: Partial<UrlParts>) => Partial<ConnDraft>;
  /** the line under the URL, where the engine words it its own way (Oracle: with URL only, and while a pasted
   *  descriptor is what connects). only: the Connection type is URL only. undefined: the dialog's own line */
  note?: (d: ConnDraft, only: boolean) => string | undefined;
  /** its string carries no user (Oracle's Easy Connect), so User stays with URL only, and a string without one keeps
   *  the User typed */
  noUser?: boolean;
}

/** how an engine's strings read back into fields, for the dialog's URL field and the clipboard import (parseUrl) */
export interface UrlRead {
  /** its own strings read into fields: its schemes (redis://, mongodb+srv://, clickhouse://), and what else is only
   *  its own (Oracle: a TNS descriptor, JDBC's thin URL, tcps://, or Easy Connect while it's picked; SQL Server's
   *  connection string). picked: the engine is the one picked in the dialog. null: not one of its strings. parseUrl
   *  tries every engine's, in list order, before it reads a URL on a scheme engines share (sniff) */
  parse?: (t: string, picked: boolean) => ParsedUrl | null;
  /** it's reached over http(s):// besides its own scheme (ClickHouse's HTTP interface), so an http(s) URL can be its
   *  own as a REST engine's can (sniff, picks) */
  http?: boolean;
  /** a URL on a scheme it shares (postgresql:// on PostgreSQL's wire, mysql:// on MySQL's, http(s)://) is its own when
   *  the host or port says so: CockroachDB's 26257 or a CockroachDB Cloud host, a Supabase host, ClickHouse's HTTP
   *  ports or a ClickHouse Cloud host, Qdrant's 6333 or a Qdrant Cloud host. port: as the URL wrote it */
  sniff?: (host: string, port: string | undefined) => boolean;
  /** while it's the engine picked, a URL on a scheme it shares is its own: "first", whatever the host or port says
   *  (ClickHouse, whose sniff is tried first too); "last", when no host or port says another's (Supabase, MariaDB) */
  picks?: "first" | "last";
  /** the clipboard import's engine hint (a CLICKHOUSE_URL key) reads its URL as if the engine were picked */
  hinted?: boolean;
  /** whether a string of its own wrote the port, where that isn't a :port after the host (Oracle's descriptor and
   *  JDBC's host:port:SID; SQL Server's JDBC URL and connection string). hier: the URL has :// (normUrl) */
  portWritten?: (url: string, hier: boolean) => boolean;
}

/** the connection dialog's database field: its label, the help under it and its placeholder */
export interface DbField {
  label: string;
  help?: string;
  placeholder?: string;
}

export interface ConnSpec {
  /** where its server is (Addr). file: a file on this Mac, no host, port, password or network. aws: AWS signs it in,
   *  so the dialog shows a profile or an access key, a region and an endpoint in place of Host, Port, User, Password
   *  and the database. rest: a REST engine's address, its sign-in and TLS in its form's words. net: host and port */
  addr: Addr;
  /** a REST engine's form: its words and choices */
  form?: RestForm;
  /** where its own fields start in the dialog's draft, from the connection being edited or what an import found
   *  (seed). Every engine's are in every draft, so picking another engine keeps what was typed */
  draft?: (seed: Partial<Conn>) => Partial<EngineDraft>;
  /** The TLS it gets when none is picked; saved: an existing connection being edited */
  tlsDefault: (f: TlsInputs, saved: boolean) => TlsMode;
  /** the port is left out (a MongoDB SRV record, a SQL Server named instance without a port) */
  portless?: (f: { srv?: boolean; instance?: string; port?: number | string }) => boolean;
  /** it tells the server an application name (Advanced) */
  appName: boolean;
  /** its address as a URL (or SQL Server's connection string), as the dialog writes it; null: the dialog has none
   *  (CQL's native protocol) */
  url: ConnUrlSpec | null;
  /** its strings read back (a Cassandra URL, though the dialog writes none) */
  read?: UrlRead;
  /** where its server is, in one line, where host:port isn't it (an SRV name, a seed list, host\instance) */
  noPort?: (c: Conn) => string | null;
  /** what follows the host on Home's card: the port (":5432") and what the engine adds after it */
  tail: (c: Conn, port: string) => string;
  /** the fields it saves of its own, beside the ones every connection of its kind has */
  own?: (d: ConnDraft, tls: TlsMode) => Partial<Conn>;
  /** a file on this Mac: the File field's placeholder and its Choose dialog's title */
  file?: { placeholder: string; title: string };
  /** Host's, User's and Name's placeholders (the database field's is dbField's) */
  placeholder?: { host?: string; user?: string; name?: string };
  /** the SSL mode a connection without one has (Supabase: Require); missing: Prefer. A connection of an engine with
   *  its own saves its mode even when it's Prefer, since missing reads as this one */
  sslMode?: SslMode;
  /** what picking the engine in the dialog fills in, from the fields as they are (Supabase: Require and postgres).
   *  defaultPort: the port is empty or another engine's default, so the dialog puts the engine's own in */
  picked?: (d: ConnDraft, defaultPort: boolean) => Partial<ConnDraft>;
  /** the database field takes digits only (Redis's numbered databases) */
  dbDigits?: boolean;
  /** Host can be a DNS seed list name (MongoDB's SRV record), with no port */
  srv?: boolean;
  /** Elastic Cloud's Cloud ID can stand in for Host and Port (the Connection type's third choice) */
  cloud?: boolean;
  /** Options has its consistency level (Cassandra) */
  consistency?: boolean;
  /** an UPDATE can't change every row, so there's no warning about one without WHERE (a PartiQL update names one
   *  item by its whole key) */
  noUpdateAll?: boolean;
  /** Home's card: where it is and what follows, where that isn't host:port (DynamoDB's region and profile) */
  address?: (c: Conn) => [string, string];
  /** its own fields: after Host and Port, before and after the database, after the file, and in Advanced */
  blocks?: { host?: ConnBlock; beforeDb?: ConnBlock; db?: ConnBlock; file?: ConnBlock; advanced?: ConnBlock };
  /** the database field's label, help and placeholder, from the fields as they are (Oracle: Service name or SID), over
   *  caps' db and help.db; read through dbField() */
  dbField?: (d: ConnDraft) => Partial<DbField>;
  /** what a change to the fields changes besides, from the fields before and after it (Oracle: editing Host, Port, the
   *  service, Connect by or TLS drops a pasted descriptor, so the fields are what connects) */
  edited?: (prev: ConnDraft, next: ConnDraft) => Partial<ConnDraft>;
  /** Test's line, where the engine says it its own way. testing: while it runs, where "Connecting to host:port" isn't
   *  it (a file opens; DynamoDB signs in; Elastic Cloud's Cloud ID; Oracle: the service or SID too); server: where it
   *  is, in one line (serverOf). ok: a test that worked (DynamoDB: who signed in and where; DuckDB: opened, read only
   *  or not; PostgreSQL on a Supabase host: Supabase is a pick away); null or missing: "Connected to server in n ms";
   *  r: the test's answer. fail: a test that failed (an expired AWS sign-in, Supabase's IPv6-only host, Oracle's
   *  Connect by SID); missing: the error as it came; raw: the error's text */
  test?: {
    testing?: (c: Conn, server: string) => string;
    ok?: (c: Conn, r: TestResult) => TestLine | null;
    fail?: (c: Conn, raw: string) => TestLine;
  };
  /** the TLS (or SSL) tab */
  tlsPanel: TlsPanel;
}

/** a type the column editor suggests: its name, or [the name that goes in, the other spellings that find it]. The
 *  catalog may show either (PostgreSQL's format_type says bigint, timestamp with time zone; MySQL says tinyint(1)) */
export type ColType = string | readonly [string, ...string[]];

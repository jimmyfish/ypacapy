import type { Format as TableFormat } from "./lib/cells";

export type Engine = "postgres" | "mysql" | "mariadb" | "sqlite" | "mongo" | "redis" | "elasticsearch" | "opensearch" | "mssql" | "qdrant" | "cockroach" | "supabase" | "clickhouse" | "cassandra" | "duckdb" | "dynamodb" | "oracle";
/** Oracle's Sign in as, for a user granted it */
export type OraclePrivilege = "sysdba" | "sysoper";
/** Elasticsearch and OpenSearch: how ypacapy signs in. Missing = basic, or none without a user. Qdrant: key or none */
export type SearchAuth = "basic" | "key" | "none";
/**
 * A connection's security level, for the statements it asks about (Conn.protect): None runs them, Low asks to
 * confirm, Strict asks for the passphrase (needs one set, in Settings › Security). Other statements run.
 */
export type SecurityLevel = "none" | "low" | "strict";
/** Level for a new connection when Settings › Security has no default stored. Existing connections keep their own. */
export const DEFAULT_LEVEL: SecurityLevel = "none";
/** Each level, its name and what it does: the tabs bar menu, Options and Settings */
export const LEVELS: [SecurityLevel, string, string][] = [
  ["none", "None", "Every statement runs"],
  ["low", "Low", "Confirm the picked statements"],
  ["strict", "Strict", "Passphrase for the picked statements"],
];
export type SslMode = "disable" | "prefer" | "require" | "verify-ca" | "verify-full";
/**
 * MongoDB, Redis, Elasticsearch and SQL Server TLS. MongoDB: missing = on for an SRV record, off for a host and port.
 * Redis: on = rediss://. SQL Server: Encrypt; missing = on; off still encrypts the sign-in.
 */
export type TlsMode = "off" | "on" | "insecure";
/** Cassandra's consistency level for every request, as CQL names it; missing = LOCAL_ONE */
export type Consistency = "LOCAL_ONE" | "LOCAL_QUORUM" | "ONE" | "QUORUM" | "ALL";
/** DynamoDB: how ypacapy signs in: a profile in ~/.aws (SSO, assume-role and credential_process included), or an
 *  access key; missing = profile */
export type AwsAuth = "profile" | "keys";
export type ReadPref = "primary" | "primaryPreferred" | "secondary" | "secondaryPreferred" | "nearest";
/**
 * How a run reads rows; missing: the text as written (a table tab's own select, a delete, a count).
 * console: the row limit added to a query without one, `offset` rows on (Next and Previous; only offset 0 warns about
 * size). page: a table tab whose text has no limit (Cassandra's, paged by paging state), `size` rows from `offset`.
 */
export type Rows = { kind: "console"; offset: number } | { kind: "page"; offset: number; size: number };

/** connections.toml: one connection, never its password (that is in the keychain). */
export interface Conn {
  id: string;
  name: string;
  engine: Engine;
  host?: string;
  port?: number;
  database?: string;
  user?: string;
  /** SQLite: the database file, opened in place */
  file?: string;
  /** 1..8, src/lib/connColors.ts */
  color: number;
  /** Home groups connections under this name; missing = ungrouped */
  group?: string;
  /** Home shows it in Pinned, above every group; missing = not pinned */
  pinned?: boolean;
  level: SecurityLevel;
  /** Low and Strict: the statements they ask about; missing = every kind */
  protect?: string[];
  /** Strict: Touch ID may stand in for the passphrase */
  touchId?: boolean;
  /** Strict: seconds this connection stays unlocked after the passphrase; missing = ask every time */
  unlockWindow?: number;
  /** Options tab; each one missing = the value in Settings */
  rowLimit?: number;
  /** seconds */
  statementTimeout?: number;
  /** SSL (PostgreSQL, MySQL); missing = prefer */
  sslMode?: SslMode;
  /** CA certificate file */
  sslCa?: string;
  /** Advanced tab. PostgreSQL application_name; missing = ypacapy */
  appName?: string;
  /** seconds; missing = 15 */
  connectTimeout?: number;
  /** missing = Settings > Queries > Connection heartbeat */
  heartbeat?: boolean;
  /** missing = Settings > Queries > Keep query history */
  keepHistory?: boolean;
  /** SQL: warn before a query that can return more than 100 rows; missing = Settings > Security > Warnings */
  warnBigLimit?: boolean;
  /** SQL: warn before an UPDATE without WHERE; missing = Settings > Security > Warnings */
  warnUpdateAll?: boolean;
  /** MongoDB: the database the user is defined in; missing = admin */
  authSource?: string;
  /** MongoDB: host is a DNS seed list name (mongodb+srv), no port */
  srv?: boolean;
  /** MongoDB TLS; its CA file is sslCa */
  tls?: TlsMode;
  /** MongoDB: PEM with the client certificate and key, for X.509 sign-in. CockroachDB: the client certificate */
  tlsCert?: string;
  /** CockroachDB: the client certificate's key; missing = it is in tlsCert's file */
  tlsKey?: string;
  replicaSet?: string;
  /** missing = primary */
  readPref?: ReadPref;
  /** MongoDB: this host only, not the rest of its replica set */
  direct?: boolean;
  /** MongoDB: seconds between the driver's hello to each host; missing = 60 */
  serverCheck?: number;
  /** Redis: the tree puts keys into folders on this; missing = ":", "" = every key flat */
  keySep?: string;
  /** Redis: about this many keys per SCAN call; missing = 1000 */
  scanCount?: number;
  /** Elasticsearch: an Elastic Cloud deployment's Cloud ID, in place of the host and port */
  cloudId?: string;
  /** Elasticsearch and OpenSearch: how to sign in; the API key is kept in the keychain like a password */
  auth?: SearchAuth;
  /** Elasticsearch and OpenSearch behind a proxy on a sub-path: every request goes under it (/es) */
  pathPrefix?: string;
  /** SQL Server: a named instance (SQLEXPRESS); without a port, SQL Server Browser gives its port */
  instance?: string;
  /** SQL Server: ApplicationIntent=ReadOnly, for an Always On readable secondary */
  readIntent?: boolean;
  /** Cassandra: the datacenter requests stay in; missing = the one the first node that answers is in */
  datacenter?: string;
  /** Cassandra: the consistency level every statement runs at; missing = LOCAL_ONE */
  consistency?: Consistency;
  /** DuckDB: open the file read only, so other programs can read it too */
  readOnly?: boolean;
  /** DuckDB: let it download and load the extensions a query needs on its own; missing = never */
  extensions?: boolean;
  /** Oracle: `database` is a SID, not a service name; missing = a service name */
  oracleSid?: boolean;
  /** Oracle: a TNS descriptor pasted whole, "(DESCRIPTION=…)", used as written to connect; missing = host, port and service */
  descriptor?: string;
  /** Oracle: Sign in as SYSDBA or SYSOPER; missing = a normal user */
  privilege?: OraclePrivilege;
  /** DynamoDB: a profile in ~/.aws or an access key (user, with the secret access key as the password); missing = profile */
  awsAuth?: AwsAuth;
  /** DynamoDB: the profile's name in ~/.aws; missing or empty = default */
  awsProfile?: string;
  /** DynamoDB: the region every request goes to; missing or empty = the profile's own (an access key needs one) */
  region?: string;
  /** DynamoDB: DynamoDB Local or LocalStack's URL (http://localhost:8000); missing = AWS */
  endpoint?: string;
  /** DynamoDB: Options › Reads, strongly consistent; missing = eventually consistent */
  strongReads?: boolean;
  /** DynamoDB: an access key's session token. It only travels to Rust on Test and Save, which moves it into the
   *  keychain like the password; connections.toml never has it, so a saved connection reads it back as missing */
  sessionToken?: string;
  lastOpened?: number;
  /** ms since the epoch; missing on connections saved before it was recorded */
  createdAt?: number;
}

/** settings.toml. Missing = default. */
export interface Settings {
  theme?: "light" | "dark";
  lightScheme?: string;
  darkScheme?: string;
  compact?: boolean;
  fontUi?: string;
  fontSizeUi?: number;
  fontTable?: string;
  fontSizeTable?: number;
  fontMono?: string;
  fontSizeCode?: number;
  /** Queries */
  rowLimit?: number;
  statementTimeout?: number;
  keepHistory?: boolean;
  /** Connection heartbeat; missing = on */
  heartbeat?: boolean;
  heartbeatEvery?: number;
  /** Console history: statements kept per connection, -1 all, 0 none; missing = CONSOLE_KEEP (1000) */
  consoleKeep?: number;
  /** Console history: "one" opens one row at a time (an accordion); missing = as many as you like */
  consoleOpenRows?: "one";
  /** Warnings for every SQL connection that does not set its own; missing = on */
  warnBigLimit?: boolean;
  warnUpdateAll?: boolean;
  /** security level for new connections; missing = DEFAULT_LEVEL */
  defaultLevel?: SecurityLevel;
  /** ms: when the passphrase was last reset with macOS authentication (Forgot passphrase), shown in Security */
  passphraseResetAt?: number;
  /** layout */
  sidebarWidth?: number;
  sidebarHidden?: boolean;
  /** Home: the connection groups shown folded */
  closedGroups?: string[];
  /** Updates: check GitHub for a new version on launch; missing = on (as voidHTTP) */
  autoUpdateCheck?: boolean;
}

/**
 * The SQL guard's statement kinds (guard::STATEMENTS in Rust, same order), each with where it applies: `only` the
 * engines that have it, or every SQL engine `not` one that lacks it; neither = every SQL engine. What to protect
 * shows a connection only its own engine's. A kind it hides keeps its saved state: an engine's text that lands on
 * one anyway (a stray REPLACE on PostgreSQL) asks as before.
 */
export const STATEMENTS: [string, { only?: Engine[]; not?: Engine[] }?][] = [
  ["INSERT"],
  ["UPDATE"],
  ["DELETE"],
  // MySQL and MariaDB's REPLACE INTO, ClickHouse's REPLACE TABLE
  ["REPLACE", { only: ["mysql", "mariadb", "clickhouse"] }],
  ["EXEC", { only: ["mssql"] }],
  // Oracle's: a block (begin, declare, call) runs whatever it holds; PURGE empties the recycle bin for good;
  // FLASHBACK turns a table back in time
  ["PL/SQL block", { only: ["oracle"] }],
  // any engine's: a MERGE also asks as the INSERT, UPDATE and DELETE its WHEN clauses do
  ["MERGE"],
  ["PURGE", { only: ["oracle"] }],
  ["FLASHBACK", { only: ["oracle"] }],
  ["SET CLUSTER SETTING", { only: ["cockroach"] }],
  ["OPTIMIZE", { only: ["clickhouse"] }],
  ["SYSTEM", { only: ["clickhouse"] }],
  ["COPY … TO", { only: ["duckdb"] }],
  ["INSTALL", { only: ["duckdb"] }],
  ["LOAD", { only: ["duckdb"] }],
  ["ALTER", { not: ["dynamodb"] }],
  ["DROP", { not: ["dynamodb"] }],
  // SQLite empties a table with DELETE; it has no TRUNCATE
  ["TRUNCATE", { not: ["sqlite", "dynamodb"] }],
  ["CREATE", { not: ["dynamodb"] }],
  // a file has no users to grant to; DynamoDB's PartiQL only reads and writes items (IAM grants, not SQL)
  ["GRANT", { not: ["sqlite", "duckdb", "dynamodb"] }],
  ["REVOKE", { not: ["sqlite", "duckdb", "dynamodb"] }],
];

/** A SQL statement kind applies to an engine: What to protect lists it there */
export const stmtOn = (e: Engine, w?: { only?: Engine[]; not?: Engine[] }) => (w?.only ? w.only.includes(e) : !w?.not?.includes(e));
/**
 * MongoDB's guard kinds (guard::MONGO_KINDS in Rust), each with the methods it covers and a tag. An aggregate
 * that ends in $out or $merge writes, so it is one; a plain aggregate is a read.
 */
export const MONGO_KINDS: [string, string[], string?][] = [
  ["insert", ["insertOne", "insertMany"]],
  ["update", ["updateOne", "updateMany", "replaceOne"]],
  ["delete", ["deleteOne", "deleteMany"]],
  ["findAndModify", ["findOneAndUpdate", "findOneAndReplace", "findOneAndDelete"]],
  ["bulkWrite", ["bulkWrite"]],
  ["$out/$merge", ["$out", "$merge"], "In aggregate"],
  ["drop", ["drop", "dropDatabase", "dropIndex"]],
  ["create", ["createCollection", "createIndex"]],
  ["rename", ["renameCollection", "collMod"]],
  ["users", ["createUser", "grantRolesToUser", "revokeRolesFromUser"]],
];

/**
 * Redis's guard kinds (redis_cli::KINDS in Rust), each with the commands it shows and a tag. KEYS is a read, on the
 * list because it walks every key and holds the server while it does.
 */
export const REDIS_KINDS: [string, string[], string?][] = [
  ["strings", ["SET", "MSET", "APPEND", "INCR", "DECR"], "Strings"],
  ["hashes", ["HSET", "HDEL", "HINCRBY"], "Hashes"],
  ["lists", ["LPUSH", "RPUSH", "LPOP", "RPOP", "LREM", "LTRIM"], "Lists"],
  ["sets", ["SADD", "SREM", "SMOVE"], "Sets"],
  ["zsets", ["ZADD", "ZREM", "ZINCRBY", "ZREMRANGEBYSCORE"], "Sorted sets"],
  ["streams", ["XADD", "XDEL", "XTRIM"], "Streams"],
  ["keys", ["DEL", "UNLINK", "RENAME"]],
  ["expire", ["EXPIRE", "PERSIST"]],
  ["flush", ["FLUSHDB", "FLUSHALL"]],
  ["scripts", ["EVAL", "EVALSHA", "FCALL"], "Scripts can write"],
  ["server", ["CONFIG SET", "SCRIPT FLUSH", "SHUTDOWN"]],
  ["KEYS", ["KEYS"], "A read that blocks the server"],
];
/**
 * Elasticsearch and OpenSearch's guard kinds (es_req::KINDS in Rust), each with the endpoints it shows and a tag.
 * GET and HEAD never ask, nor does a POST to a search endpoint (_search, _count, _msearch…).
 */
export const ES_KINDS: [string, string[], string?][] = [
  ["index", ["_doc", "_create"], "Index a document"],
  ["update", ["_update", "_update_by_query"], "Update"],
  ["delete", ["DELETE _doc", "_delete_by_query"], "Delete documents"],
  ["_bulk", ["_bulk"]],
  ["_reindex", ["_reindex"]],
  ["drop", ["DELETE <index>", "DELETE _data_stream"], "Drop"],
  ["create", ["PUT <index>", "_index_template", "_ingest/pipeline"], "Create"],
  ["settings", ["_mapping", "_settings", "_aliases", "_close", "_open"], "Index settings"],
  ["security", ["_security", "_plugins/_security"], "Users, roles, API keys"],
  ["_snapshot", ["_snapshot"]],
  ["other", ["Any other POST, PUT or DELETE"], "Not on this list"],
];

/**
 * Qdrant's guard kinds (qd_req::KINDS in Rust), each with the endpoints it shows and a tag. Every GET, and a POST to a
 * read endpoint (points/query, search, scroll, count, recommend, discover, facet), runs without asking.
 */
export const QD_KINDS: [string, string[], string?][] = [
  ["upsert", ["PUT points", "points/batch"], "Upsert points"],
  ["payload", ["points/payload", "points/vectors"], "Change payload or vectors"],
  ["delete", ["points/delete", "points/payload/delete", "points/payload/clear", "points/vectors/delete"], "Delete points or parts of them"],
  ["drop", ["DELETE collections/<name>"], "Drop"],
  ["create", ["PUT collections/<name>", "PUT …/index"], "Create"],
  ["settings", ["PATCH collections/<name>", "DELETE …/index", "collections/aliases"], "Collection settings"],
  ["snapshots", ["snapshots"], "Create, recover or delete"],
  ["cluster", ["cluster", "shards"], "Peers and shards"],
  ["other", ["Any other POST, PUT, PATCH or DELETE"], "Not on this list"],
];

/** Qdrant: one of a collection's vectors, from its config. name "" is a collection's one unnamed vector */
export interface QdVector {
  name: string;
  /** numbers in it; null for a sparse vector */
  size: number | null;
  /** Cosine, Dot, Euclid, Manhattan; Dot for a sparse vector */
  distance: string | null;
  sparse: boolean;
  /** several vectors of this size per point */
  multi: boolean;
  /** what else its config says: on disk or in memory, quantization, a datatype; a sparse vector's modifier */
  note: string;
}
export interface QdCollection {
  name: string;
  /** green; yellow optimizing; grey optimizations pending; red an error. null until its row reads its info, or
   *  when that failed (error) */
  status: string | null;
  /** points_count: Qdrant's own number, approximate */
  points: number | null;
  vectors: QdVector[];
  error: string | null;
}
/** A point as Qdrant sends it in a page (scroll, query) or alone (GET points/<id>) */
export interface QdPoint {
  id: string | number;
  /** a search's */
  score?: number;
  payload?: Record<string, unknown> | null;
  /** one unnamed vector, or vectors by name; only when asked for */
  vector?: unknown;
}

export interface QdAlias {
  name: string;
  collection: string;
}
/** Qdrant: a collection's info, for Info and Payload index (GET collections/<name>, read in Rust) */
export interface QdInfo {
  /** green, yellow, grey, red */
  status: string | null;
  /** the optimizer's error; null while it's ok */
  optimizer: string | null;
  /** points_count: approximate */
  points: number | null;
  indexedVectors: number | null;
  segments: number | null;
  shards: number | null;
  replication: number | null;
  payloadOnDisk: boolean;
  vectors: QdVector[];
  payloadIndex: { field: string; kind: string; points: number | null }[];
  hnswM: number | null;
  hnswEfConstruct: number | null;
  fullScanThreshold: number | null;
  indexingThreshold: number | null;
  /** the aliases that point to it */
  aliases: string[];
}

/** One copy and export format: the table's own (CSV, Markdown table), rendered from the rows, or the engine's,
 *  rendered from the documents */
export type DocFormat = { name: TableFormat; ext: string; docs?: undefined } | { name: string; ext: string; docs: (docs: unknown[]) => string };

/** How a result's documents copy and export: what one is called, and each format. cell: how the grid reads a cell
 *  from the documents (MongoDB's BSON); without it, cells are the rows' text. */
export interface DocFormats {
  noun: string;
  list: DocFormat[];
  cell?: (set: ResultSet, row: number, col: number) => string | null | undefined;
}

/** Why something a tab reads (a page of hits or points, a count, an index's info) didn't come: rest::PageErr in
 *  Rust. box: a box Rust read and refused, nothing sent; rejected: the server refused a box's value */
export type PageErr =
  | { kind: "box" | "rejected"; field: string; title: string; message: string }
  | { kind: "lost"; message: string }
  | { kind: "needsIndex"; field: string; title: string; hint: string; message: string }
  | { kind: "server"; message: string };

/** What a table tab's failed page says beyond its words: box, a box (query, filter, vector…) whose text was refused;
 *  deep, an Elasticsearch page past max_result_window that from and size can't reach (nothing was sent);
 *  needsIndex, a field the server wants an index on first (Qdrant's order_by without a range index) */
export type PageNote = { kind: "box"; field: string } | { kind: "deep" } | { kind: "needsIndex"; field: string };

/** Qdrant: the tree, read when the connection opens and on Refresh */
export interface QdTree {
  collections: QdCollection[];
  aliases: QdAlias[];
  /** Qdrant 1.16.2 */
  server: string;
  peers: number;
}

/** Elasticsearch: one index from _cat/indices */
export interface EsIndex {
  name: string;
  /** green, yellow, red; none for a closed index */
  health: string | null;
  /** open, close */
  status: string;
  /** docs.count: the index's own number, not counted */
  docs: number | null;
  size: string | null;
  /** a leading dot: system and hidden indices, data streams' backing indices */
  hidden: boolean;
}
export interface EsStream {
  name: string;
  indices: string[];
  docs: number | null;
  hidden: boolean;
}
export interface EsAlias {
  name: string;
  indices: string[];
  hidden: boolean;
}
/** Elasticsearch: the tree, read when the connection opens and on Refresh */
export interface EsTree {
  indices: EsIndex[];
  streams: EsStream[];
  aliases: EsAlias[];
  health: string | null;
  nodes: number | null;
  cluster: string;
}

/** Redis: one key the tree's SCAN returned, with its TYPE and PTTL from the same read */
export interface ScanKey {
  key: string;
  /** string, hash, list, set, zset, stream, or a module's type */
  type: string;
  /** ms left when it was read; -1 no expiry */
  ttlMs: number;
}
/** Redis: the keys read so far, for the tree. cursor "0" after a read: the scan is done */
export interface RedisKeys {
  state: "loading" | "loaded" | "error";
  keys: ScanKey[];
  cursor: string;
  /** DBSIZE */
  total: number;
  /** SCAN's MATCH; "" for every key */
  pattern: string;
  /** ms since the epoch, when the TTLs were read */
  readAt: number;
  error?: string;
}
/** Redis: one page of a key */
export interface KeyPage {
  /** string, hash, list, set, zset, stream, a module's type, or none (the key is gone) */
  type: string;
  len: number | null;
  ttlMs: number;
  columns: ColMeta[];
  rows: (string | null)[][];
  value: string | null;
  binary: boolean;
  cut: boolean;
  /** the next page's cursor, offset or last id; null at the end */
  next: string | null;
  ms: number;
}
/** Redis Info: read when the dialog opens */
export interface KeyInfo {
  type: string;
  encoding: string | null;
  len: number | null;
  ttlMs: number;
  memory: number | null;
  idle: number | null;
  readAt: number;
}
/** New connection > Test's answer (db.rs TestResult). `mismatch`: it went through, but the dialog shows a mismatch
 *  line with the note as its text: a DuckDB file not made yet, or a file of another engine's (Switch to) */
export interface TestResult {
  server: string;
  ms: number;
  note?: string;
  mismatch?: { kind: "noFile" } | { kind: "engine"; engine: Engine };
}

export interface OpenInfo {
  server: string;
  databases: string[];
  database: string;
  schemas: string[];
  defaultSchema: string;
}

export interface TreeTable {
  name: string;
  /** collection and timeseries: MongoDB; dictionary: ClickHouse */
  kind: "table" | "view" | "matview" | "foreign" | "dictionary" | "collection" | "timeseries";
  estimate: number | null;
}

export interface SchemaObjects {
  tables: TreeTable[];
  functions: string[];
  /** stored procedures, when the engine lists them (SQL Server); missing for the others */
  procedures?: string[];
  /** packages, when the engine has them (Oracle); missing for the others */
  packages?: string[];
  /** sequences, when the engine lists them (Oracle); missing for the others */
  sequences?: string[];
}

export interface TableColumn {
  name: string;
  type: string;
  nullable: boolean;
  default: string | null;
  primary: boolean;
  references: string | null;
  /** MySQL/MariaDB: what MODIFY COLUMN has to say again, or the column loses it */
  mysql?: { extra: string; comment: string; charset: string | null; collation: string | null };
}

/** a column for the editor's autocomplete */
export interface ColumnBrief {
  name: string;
  type: string;
  primary: boolean;
}

/** one table's columns as autocomplete knows them, by "schema.table" */
export type ColumnsEntry = { state: "loading"; req: string } | { state: "loaded"; cols: ColumnBrief[] } | { state: "error" };

export interface TableInfo {
  /** what it is, where the engine says (Oracle): a view or materialized view has no rowid to read */
  kind?: "table" | "view" | "matview";
  columns: TableColumn[];
  indexes: { name: string; columns: string; method: string; unique: boolean; primary: boolean }[];
  foreignKeys: { name: string; column: string; references: string; onDelete: string }[];
}

/** The ER diagram of one schema (schema_diagram): read from the catalog when the person opens it */
export interface ErdColumn {
  name: string;
  type: string;
  nullable: boolean;
  primary: boolean;
}

export interface ErdTable {
  schema: string;
  name: string;
  /** views are never drawn: they declare no keys */
  kind: "table" | "foreign";
  columns: ErdColumn[];
  /** unique keys other than the primary key, each its columns in key order */
  uniques: string[][];
}

/** columns of schema.table reference refColumns of refSchema.refTable, pairwise */
export interface ErdKey {
  name: string;
  schema: string;
  table: string;
  columns: string[];
  refSchema: string;
  refTable: string;
  refColumns: string[];
}

export interface SchemaDiagram {
  tables: ErdTable[];
  keys: ErdKey[];
}

export interface ColMeta {
  name: string;
  type: string;
  /** PostgreSQL enums: the labels in their declared order */
  enumValues?: string[];
  /** DynamoDB: the table's key attribute this column is, partition or sort */
  key?: "partition" | "sort";
}

export interface ResultSet {
  columns: ColMeta[];
  rows: (string | null)[][];
  truncated: boolean;
  /** MongoDB: the documents (canonical Extended JSON); lib/bson.ts turns them into columns and rows */
  docs?: unknown[];
  /** MongoDB: a cell whose document has no such field; DynamoDB: an attribute this item doesn't have. By row then
   *  column (not null: absent) */
  missing?: boolean[][];
  /** Oracle, a table page that read its rowid (lib/sql.ts tableSelect, run with `rowids`): each row's rowid, by row.
   *  Rust moves the select's ROWID column here, so the grid never draws it and copy never takes it; an edit of a table
   *  with no primary key picks its row out by it */
  rowids?: string[];
  /** Redis: the reply as redis-cli prints it. Elasticsearch: the response body as the server sent it */
  raw?: string;
  /** Elasticsearch: where the rows came from, when it isn't the hits (an aggregation's buckets, _cat without ?v) */
  note?: string;
}

/** MongoDB Info: one $collStats, read when the dialog opens */
export interface CollInfo {
  kind: string;
  count: number | null;
  avgSize: number | null;
  dataSize: number | null;
  storageSize: number | null;
  compression: string | null;
  indexSize: number | null;
  indexes: [string, number][];
  capped: boolean;
  validator: string | null;
  validationLevel: string | null;
  validationAction: string | null;
  readAt: number;
}

export interface Ask {
  kind: "ask";
  kinds: string[];
  /** low: confirm; strict: the passphrase */
  level: "low" | "strict";
  touchId: boolean;
  unreadable: boolean;
  error: string | null;
  /** MongoDB and Redis: the methods or commands asked about (deleteMany, DEL), shown in place of kinds */
  ops?: string[];
  /** something asked about deletes or overwrites: the ask says it cannot be undone */
  final?: boolean;
  /** the connection's warnings for this run; they ask whatever the security level */
  warnings?: Warning[];
}

/** guard::Warning. bigLimit: more than 100 rows; limit is the query's LIMIT or the row limit ypacapy adds (added), null when nothing bounds it. */
export type Warning = { kind: "bigLimit"; limit: number | null; added: boolean } | { kind: "updateAll" };

/** One Messages line: info (the server's), print (a SQL Server PRINT), note (ypacapy's own), err (the server's error) */
export type Note = { kind: "info" | "print" | "note" | "err"; text: string };

export type RunOutcome =
  | {
      kind: "done";
      sets: ResultSet[];
      messages: Note[];
      ms: number;
      limit: number | null;
      affected: number | null;
      ddl: boolean;
      lastIsQuery: boolean;
      server: string;
      /** where it ran, beside the server (Oracle: service ERPPDB1, schema FINANCE) */
      at?: string;
      /** how the added limit reads, where it isn't `limit n` (Oracle: fetch first 20, offset 20) */
      limitSays?: string;
      /** why Next has no page after this one (SQL Server without an order by) */
      noPaging?: string;
      /** whether a page follows, when the engine knows (Cassandra's paging state); missing: Next goes by the page's rows */
      more?: boolean;
      /** rows and bytes the server read to answer (ClickHouse), over the run's statements */
      read?: { rows: number; bytes: number };
      /** DynamoDB: the read and write capacity units the run consumed */
      capacity?: { read: number; write: number };
      /** DynamoDB: the select read the table with a scan: the attributes its where filters on that aren't the key,
       *  whether a page came full (readFull: DynamoDB read `limit` items), and the index a Query could use, with the
       *  same statement on it (command) */
      scan?: { table: string; filtered: string[]; readFull: boolean; limit: number | null; index: string | null; command: string | null };
    }
  | Ask
  | { kind: "error"; title: string; says: string | null; message: string; hint: string | null; ms: number; /** what the app offers under the error */ recover?: Recover; /** SQL Server: Messages as the run left them, the error's lines last */ messages?: Note[]; /** a table tab's page that didn't come, beyond its words (lib/tabPages.ts) */ page?: PageNote }
  | { kind: "cancelled"; ms: number; timeout: boolean; closed?: true };

/** The one way on the app offers under an error: Reconnect when the connection is gone, Run again after CockroachDB's
 * 40001 (rolled back, safe to run again by hand), or a command that does what was meant on a button worded by Rust
 * (Redis: HGETALL for a hash read with LRANGE; Elasticsearch: the word the server suggests; Cassandra: allow
 * filtering), or DynamoDB's expired SSO sign-in: the command that signs in again, to copy, then Run again */
export type Recover = { kind: "reconnect" } | { kind: "runAgain" } | { kind: "fix"; command: string; label: string } | { kind: "signIn"; command: string };

/** The run failed because the connection is gone */
export const lostRun = (o: RunOutcome | undefined): boolean => o?.kind === "error" && o.recover?.kind === "reconnect";

export type Approval = { kind: "confirm" } | { kind: "passphrase"; passphrase: string } | { kind: "touchId" };

export interface HistoryEntry {
  id: number;
  connId: string;
  connName: string;
  engine: Engine;
  database: string;
  sql: string;
  startedAt: number;
  ms: number;
  rows: number | null;
  status: "ok" | "error" | "cancelled";
  error: string | null;
}

export interface Saved {
  id: string;
  folder: string;
  name: string;
  sql: string;
  connId?: string | null;
  createdAt: number;
  updatedAt: number;
}

/** Fields another state has, read as undefined on this one */
type Absent<K extends string> = { [P in K]?: undefined };

/**
 * A tab's run or read. running: its runId (Cancel, Close and the Task manager stop it by that), and what was sent
 * (the SQL, the command, the key), for the Task manager. done: what came back, and the SQL that gave it (the
 * selection, when only that ran). A state's fields read as undefined on the others, so a pane reads run.outcome
 * without asking the status first; an answer for an older runId is dropped.
 */
export type RunState =
  | ({ status: "idle" } & Absent<"runId" | "startedAt" | "text" | "outcome" | "sql">)
  | ({ status: "running"; runId: string; startedAt: number; text?: string } & Absent<"outcome" | "sql">)
  | ({ status: "done"; runId: string; outcome: RunOutcome; sql?: string } & Absent<"startedAt" | "text">);

/** What a read that failed says (a key's page, a diagram's catalog read); undefined: it didn't fail */
export const runError = (r: RunState): string | undefined => (r.outcome?.kind === "error" ? r.outcome.message : undefined);

export interface QueryTab {
  id: string;
  kind: "query";
  title: string;
  sql: string;
  /** the saved query this tab edits, and its text when last saved */
  savedId?: string;
  savedFolder?: string;
  savedSql?: string;
  /** kept with the connection (a restart, a reconnect), first in the row, and not closed until unpinned */
  pinned?: boolean;
  /** paging a run ypacapy added the row limit to: rows skipped before the page shown (0 or unset: the first page) */
  offset?: number;
  /** the columns of the last page that had rows, so an empty page still shows its header */
  pageCols?: ColMeta[];
  /** the pane folded away: the editor or the results (unset: both open). One stays open; kept with the tab */
  fold?: "editor" | "results";
  run: RunState;
}

export interface TableOrder {
  col: string;
  desc?: boolean;
}

export interface TableTab {
  id: string;
  kind: "table";
  schema: string;
  table: string;
  /** what the tree says it is (a table, a view…), when the tree had it at open: an engine that reads rowids (Oracle)
   *  reads them for a table only, without waiting for the Info. Missing: the Info's kind says, once it's read */
  treeKind?: TreeTable["kind"];
  where: string;
  offset: number;
  /** MongoDB's query bar: Filter is `where`; these are the other boxes. Limit empty = the row limit.
   *  `limit` is also the rows per page picked on a table tab (SQL and MongoDB) */
  project?: string;
  sort?: string;
  limit?: string;
  /** MongoDB: the documents as a table or as mongosh prints them */
  as?: "table" | "json";
  /** SQL: a column head clicked: the rows are read again with `order by` this column (desc: descending) */
  order?: TableOrder;
  /** columns is MongoDB's Fields (from the documents on screen) */
  view: "rows" | "columns" | "indexes";
  /** kept with the connection (a restart, a reconnect), first in the row, and not closed until unpinned */
  pinned?: boolean;
  run: RunState;
  /** the columns of the last page that had rows, so an empty page still shows its header */
  pageCols?: ColMeta[];
  info?: TableInfo;
  infoError?: string;
  /** Elasticsearch's index tab: the mapping (columns) and settings (indexes), as the server sent them */
  es?: { mapping?: unknown; settings?: unknown; error?: string };
  /** Qdrant's collection tab: its find bar, what its last page said, and its info */
  qd?: QdTab;
}

/** Qdrant's collection tab. `where` is the filter, `project` with_payload, `sort` order_by; the rest is here. */
export interface QdTab {
  find: QdFind;
  /** whether a page follows the one shown (next_page_offset, or a full page of a search) */
  more?: boolean;
  /** the last page's request as sent, for Open as a request */
  sent?: { path: string; body: unknown };
  /** GET collections/<name>'s result (Info, Payload index) and the aliases that point to it */
  info?: QdInfo;
  infoError?: string;
}

/** Qdrant's find bar: Browse scrolls in id order; Similar to searches by a point's own vector; Vector by a pasted one */
export interface QdFind {
  mode: "browse" | "similar" | "vector";
  point?: string;
  vector?: string;
  /** the named vector to search by */
  using?: string;
  /** score_threshold, as typed */
  threshold?: string;
  /** every page carries the points' vectors */
  vectors?: boolean;
}

/** Redis: one key, read a page at a time */
export interface KeyTab {
  id: string;
  kind: "key";
  key: string;
  /** hash and set: HSCAN or SSCAN's MATCH */
  pattern: string;
  /** sorted set: lowest score first */
  ascending?: boolean;
  /** string: as text or as JSON */
  as?: "text" | "json";
  /** where each page read so far starts (cursor, offset or last id); "" for the first. page indexes it */
  starts: string[];
  page: number;
  pinned?: boolean;
  /** the page's read: status and runId as a query's (Close and Cancel stop it); its outcome says how it went (the
   *  page itself is data), an error's message in place of the page */
  run: RunState;
  data?: KeyPage;
}
/** Where a diagram's box is, in diagram units */
export interface DiagramPoint {
  x: number;
  y: number;
}

/** A diagram as its Save left it, kept in the connection's workspace (ypacapy.db), so it survives a restart */
export interface SavedDiagram {
  tables: string[];
  /** every box, by table key ("schema\u0000table") */
  positions: Record<string, DiagramPoint>;
  view: { x: number; y: number; k: number };
  detail: "all" | "keys" | "none";
  /** when it was saved (ms since the epoch) */
  at: number;
}

/**
 * An ER diagram of one schema's picked tables. Never pinned: once saved, Show diagram reopens it as saved. What
 * differs from the save (picks, dragged boxes, column detail) lives here until Save or until the tab closes.
 */
export interface DiagramTab {
  id: string;
  kind: "diagram";
  database: string;
  schema: string;
  /** null: the schema's diagram; a table: opened with that table's Show diagram (its own saved diagram) */
  origin: string | null;
  /** the picked tables of `schema`; empty until the picker's first Show */
  tables: string[];
  detail: "all" | "keys" | "none";
  /** boxes dragged since the last Save, by table key */
  moves: Record<string, DiagramPoint>;
  /** Reset layout pressed since the last Save: every box laid out afresh */
  auto?: boolean;
  /** zoom and pan, kept while the tab is away; none means fit the diagram */
  view?: { x: number; y: number; k: number };
  /** never saved: the picks and detail as first drawn, what "Not saved" compares against */
  baseline?: { tables: string[]; detail: DiagramTab["detail"] };
  /** the table picker is open */
  picking?: boolean;
  /** what the picker ticks first for a table's diagram: the table and the tables linked to it */
  preset?: string[];
  /** the catalog read of the picked tables (merged as more are picked) */
  data?: SchemaDiagram;
  /** diagrams are never pinned; here for the tab bar's sake */
  pinned?: undefined;
  /** the catalog read: running while it reads (the Task manager shows it, Close stops it), an error's message when
   *  it failed */
  run: RunState;
}

export type Tab = QueryTab | TableTab | KeyTab | DiagramTab;
export type TabKind = Tab["kind"];
/** The tab of one kind */
export type TabOf<K extends TabKind> = Extract<Tab, { kind: K }>;

export interface SchemaNode {
  state: "loading" | "loaded" | "error";
  data?: SchemaObjects;
  error?: string;
}

/** One open connection: its pool on the Rust side, its tree cache and tabs here. */
/** A connection's status with the heartbeat on: connecting while its tab opens, then what the heartbeat (conn:link) and runs say */
export type Link = "connecting" | "connected" | "disconnected" | "reconnecting";

export interface Session {
  status: "opening" | "open" | "error";
  /** heartbeat on only: the status on its tab and at the foot of the sidebar */
  link?: Link;
  /** when it went down (ms), for the bar over the work area; cleared when it's back */
  downAt?: number;
  error?: string;
  info?: OpenInfo;
  database: string;
  schema: string;
  /** the schema tree, per schema, cached for the session (Refresh, DDL and Reconnect clear it) */
  tree: Record<string, SchemaNode>;
  /** columns autocomplete has read, per "schema.table"; cleared with the tree */
  columns: Record<string, ColumnsEntry>;
  expanded: Record<string, boolean>;
  /** Redis: the keys the tree read with SCAN */
  keys?: RedisKeys;
  /** Elasticsearch: indices, data streams and aliases; hidden: Show hidden is on */
  es?: { state: "loading" | "loaded" | "error"; data?: EsTree; error?: string; hidden?: boolean };
  /** Qdrant: collections and aliases; rows: a collection's own info (status, points, vectors), read as its row
   *  comes into view or its tab opens */
  qd?: { state: "loading" | "loaded" | "error"; data?: QdTree; error?: string; rows?: Record<string, "loading" | "read"> };
  tabs: Tab[];
  activeTabId: string | null;
  /** saved diagrams, by diagramKey (database, schema, origin); kept with the workspace */
  diagrams?: Record<string, SavedDiagram>;
}

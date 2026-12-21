import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Approval, Ask, CollInfo, HostKeyCheck, KnownHostKey, SshConfigHost, ColumnBrief, Conn, EditOutcome, EditRequest, Engine, EsTree, ExplainRequest, FindRequest, HistoryEntry, QdCollection, QdInfo, QdPoint, QdTree, KeyInfo, KeyPage, KeyRequest, OpenInfo, PrefixDelete, PrefixOutcome, PrefixProgress, RunOutcome, RunRequest, Saved, SavedVar, SchemaDiagram, SchemaObjects, SecurityLevel, Settings, Sizes, TableInfo, TestResult, Ddl, DdlTarget, ExplainOutcome, SchemaSnapshot } from "../types";
import type { EsSearchPage } from "../bindings/EsSearchPage";
import type { EsSearchReq } from "../bindings/EsSearchReq";
import type { PassStatus } from "../bindings/PassStatus";
import type { QdPointsPage } from "../bindings/QdPointsPage";
import type { QdPointsReq } from "../bindings/QdPointsReq";
import type { RequestPreview } from "../bindings/RequestPreview";
import type { ScanPage } from "../bindings/ScanPage";
import type { SecretFlags } from "../bindings/SecretFlags";
import type { ExportDone } from "../bindings/ExportDone";
import type { FileRead } from "../bindings/FileRead";
import type { UnlockedSecret } from "../bindings/UnlockedSecret";
import type { ImportPick } from "../bindings/ImportPick";
import type { ImportDone } from "../bindings/ImportDone";

/** Every Tauri command, typed. Rust errors arrive as strings. */
export const api = {
  loadSettings: () => invoke<Settings>("load_settings"),
  /** approval: lowering the default security level from Strict (guard::approve_default_lowering) */
  saveSettings: (settings: Settings, approval?: Approval) => invoke<void>("save_settings", { settings, approval }),
  listConnections: () => invoke<Conn[]>("list_connections"),
  /** Import from clipboard: the clipboard's text, read once; "" when it holds no text */
  readClipboard: () => invoke<string>("read_clipboard"),
  /** Export: which secrets each connection has in the keychain (flags only; no secret leaves it here) */
  connectionSecrets: (ids: string[]) => invoke<SecretFlags[]>("connection_secrets", { ids }),
  /** Export: these connections' settings to a .ypacapy file at path; with a passphrase their keychain secrets go in too,
   *  locked with it */
  exportConnections: (ids: string[], passphrase: string | null, path: string) => invoke<ExportDone>("export_connections", { ids, passphrase, path }),
  /** Import: what a .ypacapy file holds, settings only (the secrets stay locked); "bad" or "newer" when it can't be read */
  readConnectionsFile: (path: string) => invoke<FileRead>("read_connections_file", { path }),
  /** Import: opens the file's locked secrets with its passphrase; a wrong one comes back as Err */
  unlockConnectionsFile: (path: string, passphrase: string) => invoke<UnlockedSecret[]>("unlock_connections_file", { path, passphrase }),
  /** Import: saves the picked ones as new connections (secrets to the keychain); passphrase null brings no secrets */
  importConnections: (path: string, picks: ImportPick[], passphrase: string | null) => invoke<ImportDone>("import_connections", { path, picks, passphrase }),
  /** sshSecret: the key passphrase or SSH password; sessionToken: DynamoDB's temporary session token; null keeps the keychain's, "" clears it */
  saveConnection: (conn: Conn, password: string | null, sshSecret: string | null, sessionToken: string | null = null) => invoke<Conn>("save_connection", { conn, password, sshSecret, sessionToken }),
  deleteConnection: (id: string) => invoke<void>("delete_connection", { id }),
  /** a copy with a new id and the same keychain password; returns the copy */
  duplicateConnection: (id: string) => invoke<Conn>("duplicate_connection", { id }),
  /** group null takes them out of every group */
  setGroup: (ids: string[], group: string | null) => invoke<void>("set_group", { ids, group }),
  setPinned: (id: string, pinned: boolean) => invoke<void>("set_pinned", { id, pinned }),
  touchConnection: (id: string) => invoke<void>("touch_connection", { id }),
  setLevel: (id: string, level: SecurityLevel, approval?: Approval) => invoke<void>("set_level", { id, level, approval }),
  /** with testId, cancelQuery(testId) stops the test */
  /** sshSecret: the typed key passphrase or SSH password; sessionToken: DynamoDB's temporary session token; null signs in with the keychain's */
  testConnection: (conn: Conn, password: string | null, testId?: string, sshSecret: string | null = null, sessionToken: string | null = null) => invoke<TestResult>("test_connection", { conn, password, testId, sshSecret, sessionToken }),
  /** the SSH tab's Host entry picker: ~/.ssh/config's Host entries (no wildcard patterns); no file = none */
  sshConfigHosts: () => invoke<SshConfigHost[]>("ssh_config_hosts"),
  /** the SSH server's host key, against ~/.ssh/known_hosts; nothing signs in. A network error comes back as Err */
  sshHostKey: (host: string, port?: number) => invoke<HostKeyCheck>("ssh_host_key", { host, port }),
  /** the SSH tab's Host key line: host:port's first key in ~/.ssh/known_hosts, read from the file only (no network) */
  sshKnownHost: (host: string, port?: number) => invoke<KnownHostKey | null>("ssh_known_host", { host, port }),
  /** Trust: appends the key sshHostKey last saw for host:port with this fingerprint to ~/.ssh/known_hosts */
  sshTrustHostKey: (host: string, port: number | undefined, fingerprint: string) => invoke<void>("ssh_trust_host_key", { host, port, fingerprint }),
  /** Remove the old key: known_hosts goes to known_hosts.old, then host:port's lines leave it; how many left */
  sshRemoveHostKey: (host: string, port?: number) => invoke<number>("ssh_remove_host_key", { host, port }),
  openConnection: (id: string, database?: string) => invoke<OpenInfo>("open_connection", { id, database }),
  closeConnection: (id: string) => invoke<void>("close_connection", { id }),
  loadSchema: (id: string, database: string, schema: string) => invoke<SchemaObjects>("load_schema", { id, database, schema }),
  /** columns only, for autocomplete */
  tableColumns: (id: string, database: string, schema: string, table: string) => invoke<ColumnBrief[]>("table_columns", { id, database, schema, table }),
  tableInfo: (id: string, database: string, schema: string, table: string) => invoke<TableInfo>("table_info", { id, database, schema, table }),
  /** ER diagram: the picked tables of a schema, their columns and foreign keys, from the catalog (SQL engines only) */
  schemaDiagram: (id: string, database: string, schema: string, tables: string[]) => invoke<SchemaDiagram>("schema_diagram", { id, database, schema, tables }),
  /** the diagram picker's Add linked tables: [referencing, referenced] table pairs within the schema, one catalog read */
  schemaLinks: (id: string, database: string, schema: string) => invoke<[string, string][]>("schema_links", { id, database, schema }),
  /** sizes on disk from the catalog, never a count: one table and its indexes, or (table null) every table of the
   *  schema and the database's total */
  objectSizes: (id: string, database: string, schema: string, table: string | null) => invoke<Sizes>("object_sizes", { id, database, schema, table }),
  /** DDL from the catalog (T28): a table's, view's or routine's, or a whole schema's or database's as one script */
  objectDdl: (id: string, database: string, schema: string, target: DdlTarget) => invoke<Ddl>("object_ddl", { id, database, schema, target }),
  /** schema compare (T34): one schema's tables (info and DDL), views, routines and enums from the catalog. The
   *  connection needn't be open in a session; database "" where the engine has none */
  schemaSnapshot: (id: string, database: string, schema: string) => invoke<SchemaSnapshot>("schema_snapshot", { id, database: database || null, schema }),
  /** strong: DynamoDB's Reads on the query line (strongly consistent); undefined: the connection's own default.
   *  rowids: a table page whose first column is the hidden ROWID (its dialect's rowid select), which Rust moves into
   *  the set's rowids */
  runQuery: (req: RunRequest) => invoke<RunOutcome>("run_query", { req }),
  /** the statement at the cursor, as the run splits the text (guard::statement_at): [from, to) in the text's own
   *  (UTF-16) indices; null: there's none there */
  statementAt: (text: string, cursor: number, engine: Engine) => invoke<[number, number] | null>("statement_at", { text, cursor, engine }),
  /** every statement in the text, split as statementAt splits it (the gutter's plays): [from, to, first], where first
   *  is where its first token starts, past any comment above it; UTF-16 indices */
  statementSpans: (text: string, engine: Engine) => invoke<[number, number, number][]>("statement_spans", { text, engine }),
  cancelQuery: (runId: string) => invoke<void>("cancel_query", { runId }),
  /** Explain (T30): the engine's EXPLAIN of one statement, as a run (the guard, Cancel by runId, the timeout, history).
   *  analyze: EXPLAIN ANALYZE, a write's inside a transaction rolled back where the tables can. Rejects with why, in
   *  words, when there's nothing to plan; a server's error is the outcome's */
  explainQuery: (req: ExplainRequest) => invoke<ExplainOutcome>("explain_query", { req }),
  /** MongoDB's collection tab: find(filter, projection).sort().skip().limit(); boxes are read in Rust first */
  mongoFind: (req: FindRequest) => invoke<RunOutcome>("mongo_find", { req }),
  /** MongoDB: countDocuments(filter) on a collection, only when asked; the filter is read in Rust first */
  mongoCount: (id: string, database: string, collection: string, filter: string) => invoke<number>("mongo_count", { id, database, collection, filter }),
  /** MongoDB Info: listCollections and $collStats, once */
  mongoStats: (id: string, database: string, collection: string) => invoke<CollInfo>("mongo_stats", { id, database, collection }),
  /** Redis's tree: one SCAN step from cursor ("0" starts over), with TYPE and PTTL for each key, and DBSIZE */
  redisScan: (id: string, cursor: string, pattern?: string) => invoke<ScanPage>("redis_scan", { id, cursor, pattern }),
  /** Redis's key tab: one page, read for the key's type; cursor (hash, set), offset (list, zset) or after (stream) */
  redisKey: (req: KeyRequest) => invoke<KeyPage>("redis_key", { req }),
  /** Redis, a folder's Delete all keys: SCAN MATCH <prefix>* from 0, each batch UNLINKed, behind the write guard.
   *  Progress comes as redis:prefix-progress (listenPrefixProgress); cancelQuery(runId) stops it after the batch in flight */
  redisDeletePrefix: (req: PrefixDelete) => invoke<PrefixOutcome>("redis_delete_prefix", { req }),
  /** Redis Info: TYPE, OBJECT, PTTL, MEMORY USAGE, once */
  redisKeyInfo: (id: string, key: string) => invoke<KeyInfo>("redis_key_info", { id, key }),
  /** Elasticsearch: indices (_cat/indices, hidden ones marked), data streams, aliases and the cluster's health */
  esTree: (id: string) => invoke<EsTree>("es_tree", { id }),
  /** Elasticsearch's index tab: one page of hits, from and size; query, sort and source are JSON text, read in Rust first */
  esSearch: (req: EsSearchReq) =>
    invoke<EsSearchPage>("es_search", { req }),
  /** Elasticsearch: the request an index tab's page sends (path and body), read in Rust as es_search reads it; nothing is sent */
  esSearchRequest: (req: EsSearchReq) =>
    invoke<RequestPreview>("es_search_request", { req }),
  /** Elasticsearch: one _count with the query, only when asked */
  esCount: (id: string, index: string, query?: string) => invoke<number>("es_count", { id, index, query }),
  /** Elasticsearch: an index's mapping or settings, as the server sent them */
  esIndexInfo: (id: string, index: string, what: "mapping" | "settings") => invoke<unknown>("es_index_info", { id, index, what }),
  /** Qdrant: collections by name, aliases and the server; a collection's own info is qdCollection, per row */
  qdTree: (id: string) => invoke<QdTree>("qd_tree", { id }),
  /** Qdrant: one collection's status, points_count and vectors (GET collections/<name>), as its row comes into view */
  qdCollection: (id: string, collection: string) => invoke<QdCollection>("qd_collection", { id, collection }),
  /** Qdrant's collection tab: one page, a scroll (browse) or a query (similar, vector); boxes are read in Rust first */
  qdPoints: (req: QdPointsReq) => invoke<QdPointsPage>("qd_points", { req }),
  /** Qdrant: the request a collection tab's page sends (path and body), read in Rust; nothing is sent */
  qdPointsRequest: (req: QdPointsReq) => invoke<RequestPreview>("qd_points_request", { req }),
  /** Qdrant: points/count with the filter, exact off, only when asked */
  qdCount: (id: string, collection: string, filter?: string) => invoke<number>("qd_count", { id, collection, filter }),
  /** Qdrant: one point with its vectors, for a card's Read vectors */
  qdPoint: (id: string, collection: string, point: string) => invoke<QdPoint>("qd_point", { id, collection, point }),
  /** Qdrant: a collection's info and the aliases that point to it */
  qdInfo: (id: string, collection: string) => invoke<QdInfo>("qd_info", { id, collection }),
  /** one transaction; every statement must change exactly one row. table: the console history's label */
  /** ddl: a table's structure (the Columns editor): one transaction, no row counts, the schema tree is stale after */
  /** Import a CSV (T32): runId lets Stop cancel it and names its `edit-progress` events ({ runId, done }); counts: the
   *  rows each statement adds (null: not a batch of rows), so a statement may change other than one row; afterCommit:
   *  run after the commit (a sequence moved past the imported ids), its failure is afterError, not the outcome's */
  applyEdits: (req: EditRequest) => invoke<EditOutcome>("apply_edits", { req }),
  /** what the write guard would ask before this SQL runs, without running it; null: it runs as is */
  guardAsk: (connId: string, sql: string) => invoke<Omit<Ask, "kind"> | null>("guard_ask", { connId, sql }),
  passphraseStatus: () => invoke<PassStatus>("passphrase_status"),
  setPassphrase: (newPass: string, current?: string) => invoke<void>("set_passphrase", { new: newPass, current }),
  disablePassphrase: (current: string) => invoke<void>("disable_passphrase", { current }),
  /** forgot it: macOS asks for Touch ID or the login password, then the new one replaces it */
  resetPassphrase: (newPass: string) => invoke<void>("reset_passphrase", { new: newPass }),
  unlockProtect: (connId: string, passphrase: string | undefined, touchId: boolean) => invoke<void>("unlock_protect", { connId, passphrase, touchId }),
  lockProtect: () => invoke<void>("lock_protect"),
  /** one connection's history only */
  listHistory: (connId: string, search?: string) => invoke<HistoryEntry[]>("list_history", { connId, search, limit: 300 }),
  clearHistory: (connId: string) => invoke<void>("clear_history", { connId }),
  listSaved: () => invoke<Saved[]>("list_saved"),
  saveQuery: (q: Partial<Saved> & { name: string; sql: string }) => invoke<Saved>("save_query", { q }),
  saveQueryVars: (id: string, vars: Record<string, SavedVar>) => invoke<void>("save_query_vars", { id, vars }),
  deleteSaved: (id: string) => invoke<void>("delete_saved", { id }),
  loadWorkspace: (connId: string) => invoke<string | null>("load_workspace", { connId }),
  saveWorkspace: (connId: string, data: string | null) => invoke<void>("save_workspace", { connId, data }),
  configPath: () => invoke<string>("config_path"),
  writeTextFile: (path: string, contents: string) => invoke<void>("write_text_file", { path, contents }),
  /** a text file on this Mac (Import a CSV), as UTF-8 */
  readTextFile: (path: string) => invoke<string>("read_text_file", { path }),
  /** an exported image: its bytes as base64 */
  writeBinaryFile: (path: string, base64: string) => invoke<void>("write_binary_file", { path, base64 }),
};

/** An error in words: a string, an Error, or a typed one from Rust ({ kind, message }) */
export const errText = (e: unknown) => (typeof e === "string" ? e : e && typeof e === "object" && "message" in e ? String(e.message) : String(e));

/** Starts listening for a folder delete's progress (redis_delete_prefix); resolves to the stop once it's listening */
export const listenPrefixProgress = (on: (p: PrefixProgress) => void) => listen<PrefixProgress>("redis:prefix-progress", ({ payload }) => on(payload));

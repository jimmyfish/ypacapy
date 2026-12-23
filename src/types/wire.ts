/**
 * The shapes that cross to and from Rust (Tauri commands and events): connections and settings as their TOML files
 * hold them, what a tree, a table or a page reads, a run's outcome and the guard's ask.
 *
 * Most are generated from the Rust structs (ts-rs): `cargo test` writes src/bindings/, re-exported below. Never edit
 * src/bindings/ by hand; change the Rust type and run `cargo test`. The ones written here have no Rust struct of their
 * own (settings.toml is read as a table, Qdrant's points pass through as JSON) or only narrow a generated one.
 */

import type { RunOutcome as RustOutcome } from "../bindings/RunOutcome";
import type { Conn } from "../bindings/Conn";
import type { SecurityLevel } from "../bindings/SecurityLevel";
import type { Approval } from "../bindings/Approval";

export type { Approval } from "../bindings/Approval";
export type { AwsAuth } from "../bindings/AwsAuth";
export type { ColMeta } from "../bindings/ColMeta";
export type { CollInfo } from "../bindings/CollInfo";
export type { ColumnBrief } from "../bindings/ColumnBrief";
export type { Conn } from "../bindings/Conn";
export type { Consistency } from "../bindings/Consistency";
export type { EditOutcome } from "../bindings/EditOutcome";
export type { EditRequest } from "../bindings/EditRequest";
export type { Engine } from "../bindings/Engine";
export type { ExplainRequest } from "../bindings/ExplainRequest";
export type { FindRequest } from "../bindings/FindRequest";
export type { KeyRequest } from "../bindings/KeyRequest";
export type { RunRequest } from "../bindings/RunRequest";
export type { ErdColumn } from "../bindings/ErdColumn";
export type { ErdKey } from "../bindings/ErdKey";
export type { ErdTable } from "../bindings/ErdTable";
export type { EsAlias } from "../bindings/EsAlias";
export type { EsIndex } from "../bindings/EsIndex";
export type { EsStream } from "../bindings/EsStream";
export type { EsTree } from "../bindings/EsTree";
export type { HistoryEntry } from "../bindings/HistoryEntry";
export type { IndexSize } from "../bindings/IndexSize";
export type { KeyInfo } from "../bindings/KeyInfo";
export type { KeyPage } from "../bindings/KeyPage";
export type { Note } from "../bindings/Note";
export type { OpenInfo } from "../bindings/OpenInfo";
export type { OraclePrivilege } from "../bindings/OraclePrivilege";
export type { PageErr } from "../bindings/PageErr";
export type { QdAlias } from "../bindings/QdAlias";
export type { QdCollection } from "../bindings/QdCollection";
export type { QdInfo } from "../bindings/QdInfo";
export type { QdTree } from "../bindings/QdTree";
export type { QdVector } from "../bindings/QdVector";
export type { Recover } from "../bindings/Recover";
export type { ResultSet } from "../bindings/ResultSet";
export type { Rows } from "../bindings/Rows";
export type { Saved } from "../bindings/Saved";
export type { SavedVar } from "../bindings/SavedVar";
export type { ScanKey } from "../bindings/ScanKey";
export type { SchemaDiagram } from "../bindings/SchemaDiagram";
export type { SchemaObjects } from "../bindings/SchemaObjects";
export type { SearchAuth } from "../bindings/SearchAuth";
export type { SecurityLevel } from "../bindings/SecurityLevel";
export type { Ddl } from "../bindings/Ddl";
/** Explain (T30): how the plan's rows read, and what explain_query gives back */
export type { PlanForm } from "../bindings/PlanForm";
export type { ExplainOutcome } from "../bindings/ExplainOutcome";
export type { DdlPart } from "../bindings/DdlPart";
export type { DdlTarget } from "../bindings/DdlTarget";
export type { Sizes } from "../bindings/Sizes";
export type { SchemaSnapshot } from "../bindings/SchemaSnapshot";
export type { SnapTable } from "../bindings/SnapTable";
export type { SnapObject } from "../bindings/SnapObject";
export type { SnapEnum } from "../bindings/SnapEnum";
export type { SslMode } from "../bindings/SslMode";
export type { SshAuth } from "../bindings/SshAuth";
export type { SshConfigHost } from "../bindings/SshConfigHost";
export type { SshTunnel } from "../bindings/SshTunnel";
export type { HostKeyCheck } from "../bindings/HostKeyCheck";
export type { HostKeyStatus } from "../bindings/HostKeyStatus";
export type { KnownHostKey } from "../bindings/KnownHostKey";
export type { TableColumn } from "../bindings/TableColumn";
/** What the one request an ask is about acts on (Ask.target): the index, data stream or collection it deletes */
export type { Target as AskTarget } from "../bindings/Target";
export type { TableInfo } from "../bindings/TableInfo";
export type { TableSize } from "../bindings/TableSize";
export type { TestResult } from "../bindings/TestResult";
export type { TlsMode } from "../bindings/TlsMode";
export type { TreeTable } from "../bindings/TreeTable";
export type { Warning } from "../bindings/Warning";

/** MongoDB's read preference (Conn.readPref) */
export type ReadPref = NonNullable<Conn["readPref"]>;

/** A run's outcome as Rust sends it; a table tab's page that didn't come (lib/tabPages.ts) adds `page` to its error,
 *  what it says beyond its words */
export type RunOutcome = Exclude<RustOutcome, { kind: "error" }> | (Extract<RustOutcome, { kind: "error" }> & { page?: PageNote });

/** The guard's ask, as the run's outcome carries it */
export type Ask = Extract<RunOutcome, { kind: "ask" }>;

/** Redis, a folder's Delete all keys (redis_delete_prefix): every key starting with prefix, read or not. known: the
 *  keys under it the tree has read */
export type PrefixDelete = { connId: string; runId: string; prefix: string; known: string[]; approval?: Approval | null };

/** The guard's ask, or what went: gone counts every key deleted, deleted lists them; total is DBSIZE read after (-1
 *  when it couldn't be). stopped: Stop ended it; error: Redis's own words for what ended it */
export type PrefixOutcome = Ask | { kind: "done"; gone: number; total: number; deleted: string[]; stopped: boolean; error: string | null; lost: boolean };

/** redis:prefix-progress, after each batch: steps SCAN calls of count keys each, out of DBSIZE total */
export type PrefixProgress = { runId: string; gone: number; steps: number; count: number; total: number };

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
  /** Updates: check GitHub for a new version on launch; missing = on */
  autoUpdateCheck?: boolean;
  /** Drivers: fetch the matching DuckDB driver along with each ypacapy update; missing = on */
  driverAutoUpdate?: boolean;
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

/** What a table tab's failed page says beyond its words: box, a box (query, filter, vector…) whose text was refused;
 *  deep, an Elasticsearch page past max_result_window that from and size can't reach (nothing was sent);
 *  needsIndex, a field the server wants an index on first (Qdrant's order_by without a range index) */
export type PageNote = { kind: "box"; field: string } | { kind: "deep" } | { kind: "needsIndex"; field: string };

/** The run failed because the connection is gone */
export const lostRun = (o: RunOutcome | undefined): boolean => o?.kind === "error" && o.recover?.kind === "reconnect";

/** A connection's status with the heartbeat on: connecting while its tab opens, then what the heartbeat (conn:link) and runs say */
export type Link = "connecting" | "connected" | "disconnected" | "reconnecting";

/**
 * The app's own shapes, never sent as they are: tabs and their runs, an open connection's session and its tree
 * cache, a result's copy and export formats.
 */

import type { Format as TableFormat } from "../lib/cells";
import type { VarValue } from "../lib/vars";
import type { CompareResult } from "../lib/compare";
import type { ColMeta, ColumnBrief, EsTree, KeyPage, Link, OpenInfo, QdInfo, QdTree, ResultSet, RunOutcome, ScanKey, SchemaDiagram, SchemaObjects, Sizes, TableInfo, TreeTable, Ddl, PlanForm } from "./wire";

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

/** Redis: the keys read so far, for the tree, kept beside how the read went. cursor "0" after a read: the scan is
 *  done */
export type RedisKeys = LoadStatus & {
  keys: ScanKey[];
  cursor: string;
  /** DBSIZE */
  total: number;
  /** SCAN's MATCH; "" for every key */
  pattern: string;
  /** ms since the epoch, when the TTLs were read */
  readAt: number;
  /** a folder's Delete all keys, running: what's gone so far and how far through the db's SCAN it is (0-99) */
  deleting?: { prefix: string; runId: string; gone: number; pct: number };
  /** the sidebar foot after a delete that was stopped or failed; a SCAN from the start or the next delete clears it */
  deleted?: { prefix: string; gone: number; how: "stopped" | "error"; error?: string };
};

/** one table's columns as autocomplete knows them, by "schema.table" */
export type ColumnsEntry = { state: "loading"; req: string } | { state: "loaded"; cols: ColumnBrief[] } | { state: "error" };

/** Fields another state has, read as undefined on this one */
type Absent<K extends string> = { [P in K]?: undefined };

/** Something read in the background, as what shows it sees it: loading, loaded with its data, or failed with why.
 *  The other states' fields read as undefined, so `x.data` needs no status check first. */
export type Load<T> =
  | ({ state: "loading" } & Absent<"data" | "error">)
  | ({ state: "loaded"; data: T } & Absent<"error">)
  | ({ state: "error"; error: string } & Absent<"data">);

/** How a read went, where what it read is kept beside it rather than as Load's `data`: Redis's keys so far, and a REST
 *  tree, whose last read stays on screen while Refresh reads it again */
export type LoadStatus = ({ state: "loading" | "loaded" } & Absent<"error">) | { state: "error"; error: string };

/**
 * A tab's run or read. running: its runId (Cancel, Close and the Task manager stop it by that), and what was sent
 * (the SQL, the command, the key), for the Task manager. done: what came back, and the SQL that gave it (the
 * selection, when only that ran). A state's fields read as undefined on the others, so a pane reads run.outcome
 * without asking the status first; an answer for an older runId is dropped.
 */
export type RunState =
  | ({ status: "idle" } & Absent<"runId" | "startedAt" | "text" | "outcome" | "sql" | "database" | "schema">)
  | ({ status: "running"; runId: string; startedAt: number; text?: string } & Absent<"outcome" | "sql" | "database" | "schema">)
  | ({ status: "done"; runId: string; outcome: RunOutcome; sql?: string; database?: string; schema?: string } & Absent<"startedAt" | "text">);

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
  /** DynamoDB: the Reads on the query line (true: strongly consistent). Unset: the connection's own default
   *  (Options › Reads), which Rust applies when the run sends none. Not kept with the workspace */
  strongReads?: boolean;
  /** paged by state: how many rows each page came back with, by the page's offset, for the run on screen. DynamoDB's
   *  offset counts items read, not found, so the range on screen adds up the pages before it. Not kept with the
   *  workspace */
  seenRows?: Record<number, number>;
  /** the pane folded away: the editor or the results (unset: both open). One stays open; kept with the tab */
  fold?: "editor" | "results";
  run: RunState;
  /** Explain (T30): the plan on the Plan tab. Not kept with the workspace */
  plan?: PlanRun;
  /** query variables (T33): the last values the form ran with, by key (":status", "${order_by}") */
  varValues?: Record<string, VarValue>;
}

/**
 * A query tab's Explain (T30), beside its run: Explain doesn't touch the run, and the run doesn't touch this. running:
 * its runId (Cancel stops it). done: what came back (the plan's rows, an error or a stop), how its rows read (form),
 * the text sent (the BEGIN/ROLLBACK wrap included) and whether a write's ANALYZE was rolled back. none: there was
 * nothing to plan (a CREATE, ANALYZE on SQLite), why says so. stmt: the statement planned; tabSql: the tab's whole text
 * then, so the plan is stale once the text differs.
 */
export type PlanRun =
  | { status: "running"; runId: string; analyze: boolean; stmt: string; tabSql: string; startedAt: number }
  | { status: "done"; runId: string; analyze: boolean; stmt: string; tabSql: string; outcome: RunOutcome; form: PlanForm; sent: string; rolledBack: boolean }
  | { status: "none"; analyze: boolean; stmt: string; tabSql: string; why: string };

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
  /** columns is MongoDB's Fields (from the documents on screen); size only where the engine reads a table's sizes */
  view: "rows" | "columns" | "indexes" | "size" | "ddl";
  /** kept with the connection (a restart, a reconnect), first in the row, and not closed until unpinned */
  pinned?: boolean;
  run: RunState;
  /** the columns of the last page that had rows, so an empty page still shows its header */
  pageCols?: ColMeta[];
  /** paged by state: how many rows each page came back with, by the page's offset (QueryTab's seenRows). Not kept
   *  with the workspace */
  seenRows?: Record<number, number>;
  info?: TableInfo;
  infoError?: string;
  /** the database `info` was read on: the column editor's changes go there, whatever the session switched to since */
  infoDatabase?: string;
  /** the table's sizes on disk, read with its Info where the engine reads a table's (caps sizes "tables") */
  size?: Sizes;
  sizeError?: string;
  /** the table's DDL (T28), read when its DDL view is first shown (never with the Info); Read again reads it over */
  ddl?: Ddl;
  ddlError?: string;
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
  /** string: the value being edited (from: the text it started as; pretty: it started as pretty JSON). Kept on the
   *  tab so a tab switch keeps it and close asks; not saved with the workspace */
  draft?: { text: string; pretty: boolean; from: string };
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

/** A schema's sizes on disk, from the catalog (Show sizes). Never pinned, nothing unsaved, never kept with the
 *  workspace: Show sizes reads it again */
export interface SizesTab {
  id: string;
  kind: "sizes";
  database: string;
  schema: string;
  /** the last read */
  data?: Sizes;
  /** never pinned; here for the tab bar's sake */
  pinned?: undefined;
  /** the catalog read: running while it reads, an error's message when it failed */
  run: RunState;
}

/** A schema's DDL as one script (T28, Show DDL on a schema), or the whole database's (whole). Never pinned, nothing
 *  unsaved, never kept with the workspace: Show DDL reads it again */
export interface DdlTab {
  id: string;
  kind: "ddl";
  database: string;
  schema: string;
  /** every schema of the database (caps ddl "schemas"), not just `schema` */
  whole: boolean;
  /** the last read */
  data?: Ddl;
  /** never pinned; here for the tab bar's sake */
  pinned?: undefined;
  /** the catalog read: running while it reads, an error's message when it failed */
  run: RunState;
}

/** One side of a schema compare (T34): a saved connection, a database on it ("" where the engine has none) and a
 *  schema. The connection needn't be open in a session: its catalog is read by id */
export interface CompareSide {
  connId: string;
  database: string;
  schema: string;
}

/** Schema compare (T34, Compare with… on a schema): what it takes to make `to` match `from`, as a script of ticked
 *  changes. Nothing runs from it. Never pinned, never kept with the workspace: Compare with… opens it again */
export interface CompareTab {
  id: string;
  kind: "compare";
  /** the side the script changes */
  to: CompareSide;
  /** the side it's made to match; null until one is picked */
  from: CompareSide | null;
  /** the two catalog reads: running while they read (the Task manager shows it, Stop ends it), an error's message
   *  (saying which side) when one failed */
  run: RunState;
  /** the last compare of both reads; cleared when a side changes */
  result?: CompareResult;
  /** the CmpChange ids ticked for the script */
  ticked?: string[];
  /** the object shown in the detail, as "kind:name" (a view and a function can share a name) */
  picked?: string;
  /** "conn / db / schema" of each side as the last compare read them, for the script's head */
  names?: { from: string; to: string };
  /** never pinned; here for the tab bar's sake */
  pinned?: undefined;
}

export type Tab = QueryTab | TableTab | KeyTab | DiagramTab | SizesTab | DdlTab | CompareTab;
export type TabKind = Tab["kind"];
/** The tab of one kind */
export type TabOf<K extends TabKind> = Extract<Tab, { kind: K }>;

/** one schema's objects in the tree, as read */
export type SchemaNode = Load<SchemaObjects>;

/** One open connection: its pool on the Rust side, its tree cache and tabs here. */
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
  /** the schema tree, per schema, cached for the session (Refresh, DDL and Reconnect read it again and merge; a database switch clears it) */
  tree: Record<string, SchemaNode>;
  /** columns autocomplete has read, per "schema.table"; cleared by Refresh, a database switch and a lost run (read again as needed) */
  columns: Record<string, ColumnsEntry>;
  expanded: Record<string, boolean>;
  /** Redis: the keys the tree read with SCAN */
  keys?: RedisKeys;
  /** Elasticsearch: indices, data streams and aliases; hidden: Show hidden is on */
  es?: LoadStatus & { data?: EsTree; hidden?: boolean };
  /** Qdrant: collections and aliases; rows: a collection's own info (status, points, vectors), read as its row
   *  comes into view or its tab opens */
  qd?: LoadStatus & { data?: QdTree; rows?: Record<string, "loading" | "read"> };
  tabs: Tab[];
  activeTabId: string | null;
  /** saved diagrams, by diagramKey (database, schema, origin); kept with the workspace */
  diagrams?: Record<string, SavedDiagram>;
}

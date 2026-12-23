import type { ImportCandidate, ImportResult, ImportSeed, ReviewKept } from "../lib/connImport";
import type { Edits } from "../lib/edit";
import type { ColDraft } from "../lib/alter";
import type { RestSpec } from "../lib/tabPages";
import type { VarValue } from "../lib/vars";
import type { FkLink, PeekResult } from "../lib/fk";
import type { FamilyReads } from "./families";
import type { PassStatus } from "../bindings/PassStatus";
import type { FileRead } from "../bindings/FileRead";
import type { Approval, Ask, CompareSide, Conn, DiagramTab, EditOutcome, EditRequest, Engine, HistoryEntry, Link, ResultSet, Saved, SecurityLevel, Session, Settings, Tab, TabKind, TabOf, TableOrder, TableTab, TreeTable } from "../types";

/** conn-*: the open connection's own settings, shown only when Settings opens from its tab */
export type SettingsSection = "conn-security" | "conn-queries" | "appearance" | "queries" | "console" | "security" | "data" | "drivers" | "updates";
export type SideView = "schema" | "history" | "saved";

/** An ask's badge: red when something goes for good, amber when something is lost or risky, none (blue) when nothing is */
export type AskTone = "danger" | "warn";
/** The icons an ask can name; Ask.tsx draws them */
export type AskIcon =
  | "bookmark" | "circle-alert" | "database" | "folder" | "folder-input" | "folder-minus" | "folder-plus" | "hard-drive" | "history"
  | "key" | "network" | "pencil" | "save" | "scan-search" | "search" | "shredder" | "square-code" | "table-2" | "undo-2" | "unplug" | "x";
/** What an ask acts on, in a card under its head: a connection (its tile) or a tab, saved query or table (an icon) */
export interface AskSubject {
  name: string;
  meta?: string;
  /** meta in the code face: SQL, a file path */
  mono?: boolean;
  icon?: AskIcon;
  /** a connection: its engine glyph in its colour */
  conn?: Pick<Conn, "engine" | "color">;
}
/** One effect: what goes (off, red) or stays (keep, green), and what happens to it */
export type AskEffect = [kind: "off" | "keep", icon: AskIcon, what: string, happens: string];
/** A second way on, under an "or" (Save and close, Use SCAN instead) */
export type AskAlt = { label: string; icon?: AskIcon; run: () => void };

/** The app passphrase's own dialogs (PassphraseDialog) */
export type PassKind = "new" | "change" | "disable" | "reset";

/**
 * The passphrase asks of Strict (AuthDialog), stacked over the dialog that asked (useLowerLevel). submit does the work
 * and rejects with the reason (a wrong passphrase, Touch ID cancelled), which keeps the ask open. touch: Touch ID
 * offered (the connection allows it and this Mac has it).
 */
export type StrictAsk = { touch?: boolean; submit: (a: Approval) => Promise<void> } & (
  /** leaving Strict for a lower level, on a connection (the tabs bar, Settings, the connection dialog) */
  | { kind: "lower"; to: SecurityLevel; connName: string; engine?: Engine }
  /** leaving Strict as the level new connections start at (Settings › Security); existing ones keep theirs */
  | { kind: "lowerDefault"; to: SecurityLevel }
  /** opening a Strict connection's What to ask about, Touch ID and unlock window for changes */
  | { kind: "unlock"; connName: string; engine?: Engine }
);

export type Modal =
  | { kind: "settings"; section?: SettingsSection }
  | { kind: "about" }
  /** imported: opened filled from the clipboard (Import from clipboard found one connection, or a row's Review) */
  | { kind: "connect"; conn?: Conn; group?: string; imported?: ImportSeed }
  /** Import from clipboard: what the clipboard held, two or more connections or none */
  | { kind: "import"; result: ImportResult }
  /**
   * message: the line under the title. final: it can't be undone; the red line says so (true: the plain words, a string:
   * its own) and the button carries the shredder. tone and icon: the badge (default red shredder when final, amber).
   */
  | {
      kind: "confirm";
      title: string;
      message: string;
      confirmLabel?: string;
      final?: boolean | string;
      onConfirm: () => void;
      alt?: AskAlt;
      tone?: AskTone;
      icon?: AskIcon;
      subject?: AskSubject;
      effects?: AskEffect[];
      /** the action button's icon when it isn't final */
      actionIcon?: AskIcon;
    }
  /** one field; the button says what it does (confirmLabel), never just OK */
  | {
      kind: "prompt";
      title: string;
      label: string;
      initial: string;
      onSubmit: (v: string) => void;
      message?: string;
      icon?: AskIcon;
      fieldIcon?: AskIcon;
      placeholder?: string;
      confirmLabel?: string;
      actionIcon?: AskIcon;
    }
  | { kind: "saveQuery"; tabId: string }
  /** the passphrase or confirm ask before a run; with title and message, the passphrase before lowering Strict */
  | {
      kind: "guard";
      ask: Ask;
      connName: string;
      /** a REST engine: the ask names the index, the collection or the kind of write in words (its spec's rest.ask) */
      engine?: Engine;
      onApprove: (a: Approval) => void;
      /** closed or replaced without Run, whichever way (Cancel, Escape, ⌘W, another dialog): openModal or closeModal calls it */
      onCancel?: () => void;
      alt?: AskAlt;
      /** a write ypacapy built (a document edited in the JSON view): what it does, the command itself, the button's word */
      /** undo: the write runs inside a transaction rolled back after (Explain's ANALYZE of a write): the ask is amber,
       *  never the shredder, and this note says what a rollback doesn't take back */
      write?: { help: string; cmd: string; label: string; safe?: boolean; undo?: string };
    }
  /** the passphrase asks of Strict (AuthDialog): leaving it, or unlocking what it asks about */
  | StrictAsk
  /** the app passphrase's own dialogs (Settings › Security): set, change, reset or disable it; onDone after it worked */
  | { kind: "passphrase"; pass: PassKind; onDone: (k: PassKind) => void }
  /** MongoDB: a collection's sizes and shape, read with $collStats when it opens */
  | { kind: "collInfo"; connId: string; database: string; collection: string }
  /** Redis: a key's type, encoding, length, TTL and memory, read when it opens */
  | { kind: "keyInfo"; connId: string; key: string }
  /** every run on every open connection, with Stop (TaskManager.tsx) */
  | { kind: "tasks" }
  /** ⌘P quick open (QuickOpen.tsx); actions: opened with ⇧⌘P, on its actions */
  | { kind: "quickopen"; actions?: boolean }
  /** Show DDL on a view or a routine (T28): its statement in a code dialog, read when it opens (DdlDialog.tsx) */
  | { kind: "ddl"; connId: string; database: string; schema: string; name: string; what: "view" | "routine" }
  /** Import a CSV (T32) into a table that's there, from the file at path (CsvImport.tsx); its state stays in the
   *  dialog. database: the tree's, or the one a table tab's rows came from */
  | { kind: "csvImport"; connId: string; database: string; schema: string; table: string; path: string }
  /** Export connections (ExportConns.tsx): ids, only these ticked (a group's or a card's menu), with title as the
   *  heading ("Export Production"); none: all ticked, "Export connections" */
  | { kind: "exportConns"; ids?: string[]; title?: string }
  /** Import connections from the .ypacapy file at path (ImportConns.tsx): what it holds, or "bad" / "newer" */
  | { kind: "importConns"; path: string; read: FileRead };

/** A toast's button (Show in Finder after an export): its label, and what a click does before the toast goes */
export type ToastAction = { label: string; run: () => void };

/** A write ypacapy makes for you, as the guard's ask says it: what it does, the button's word; safe: not in red */
export type WriteWhat = { help: string; label: string; safe?: boolean };

/** Options for saveConn: sshSecret/sessionToken null keeps the keychain's, "" clears it. */
export type SaveOpts = { saved?: () => void; reconnect?: boolean; open?: boolean; sshSecret?: string | null; sessionToken?: string | null };

/** The store: what it holds and every action on it (store.ts makes it; tabs.ts and writes.ts make some of its actions). */
export interface State {
  loaded: boolean;
  settings: Settings;
  /** A colour scheme shown in place of the saved one while the Settings picker highlights it; never saved. */
  themePeek: string | null;
  conns: Conn[];
  view: "home" | "conn";
  openIds: string[];
  currentId: string | null;
  sessions: Record<string, Session>;
  side: SideView;
  /** the open dialogs, the last on top; seq is new each time one opens, so a dialog opened again starts over */
  modals: { seq: number; m: Modal }[];
  toast: string | null;
  /** the toast's button, while it has one */
  toastAction: ToastAction | null;
  history: HistoryEntry[];
  saved: Saved[];
  pass: PassStatus;
  /** result grid changes not yet saved, by tab id, then result set index (kept while the tab is away, dropped with
   *  the tab or its connection) */
  edits: Record<string, Record<number, Edits>>;
  /** a result set's grid changes; null or none left drops them (editsAt reads them back) */
  setEdits(tabId: string, setIdx: number, e: Edits | null): void;
  /** a table tab's Columns, edited and not yet applied, by tab id (kept while the tab is away) */
  colEdits: Record<string, ColDraft[]>;
  setColEdits(tabId: string, d: ColDraft[] | null): void;
  /** a result set as it is after its edits were saved */
  replaceSet(tabId: string, index: number, set: ResultSet): void;

  init(): Promise<void>;
  /** with an approval (a passphrase ask), a failure is thrown back to the ask instead of a toast */
  setSettings(patch: Partial<Settings>, approval?: Approval): Promise<void>;
  setThemePeek(id: string | null): void;
  /**
   * Opens a dialog in place of every open one, or closes them all with null. A guard's ask it replaces or closes was
   * not approved: its onCancel runs
   */
  openModal(m: Modal | null): void;
  /** opens a dialog over the open ones (an ask from Settings or the connection dialog) */
  pushModal(m: Modal): void;
  /** closes the dialog on top, or the one with seq and any over it; a guard's ask closed this way gets its onCancel */
  closeModal(seq?: number): void;
  /** the guard's ask on top approved: it closes without its onCancel, then onApprove runs */
  approveGuard(a: Approval): void;
  /** a toast for 3.5 s; with an action (a button in it), 8 s */
  showToast(msg: string, action?: ToastAction): void;
  /** while held (the pointer on the toast) it doesn't go; let go, its time starts again */
  holdToast(on: boolean): void;
  setSide(v: SideView): void;

  refreshConns(): Promise<void>;
  /**
   * Saves a connection (password null keeps the keychain's) and reads the list again; then `saved` runs. reconnect: a
   * live session reconnects so it runs on what was saved; open: one that isn't live opens. A failed save throws,
   * before any of that. Resolves to the connection as saved.
   */
  /** opts.sshSecret/sessionToken: the key passphrase, SSH password or AWS session token to store; missing or null keeps the keychain's, "" clears it */
  saveConn(conn: Conn, password: string | null, opts?: SaveOpts): Promise<Conn>;
  /** Import from clipboard: reads the clipboard once. One connection opens New connection filled; two or more, or
   * none, open the import list. The text isn't kept. */
  importClipboard(): Promise<void>;
  /** saves imported connections as new ones, each with its password in the keychain; a toast says how many.
   * colors: each one's colour, as the import list drew its tile; missing = the next ones in turn. kept: what a row's
   * Review kept, by index: that row saves its built connection and password instead of the clipboard's */
  saveImported(cands: ImportCandidate[], colors?: number[], kept?: (ReviewKept | undefined)[]): Promise<void>;
  /** opens Export connections: ids, only these ticked, title its heading; none, every connection ticked */
  exportConns(ids?: string[], title?: string): void;
  /** Import from a .ypacapy file: path, or the file picker's (cancelled: nothing). Opens the import dialog with what
   *  the file holds, or that it can't be read; a failed read is a toast */
  importConnsFile(path?: string): Promise<void>;
  deleteConn(id: string): Promise<void>;
  /** copies a connection (and its keychain password) next to it */
  duplicateConn(id: string): Promise<void>;
  /** moves connections into a group; null takes them out of every group */
  setGroup(ids: string[], group: string | null): Promise<void>;
  /** pins a connection to the top of Home, whatever group it's in */
  setPinned(id: string, pinned: boolean): Promise<void>;
  /** opens every connection given, leaving the first one in front */
  openConns(ids: string[]): void;
  /** force: opens again even when its session is open (Reconnect) */
  openConn(id: string, opts?: { force?: boolean }): Promise<void>;
  /**
   * Closes connections, asking first when one has a tab whose changes would go (grid and column edits, a diagram's
   * layout; a query's text is kept with the workspace). Resolves true once closed, false when the ask opened
   * instead: its Close closes them, its Cancel leaves them open. force: no ask.
   */
  closeConns(ids: string[], force?: boolean): Promise<boolean>;
  /** closeConns for one connection */
  closeConn(id: string, force?: boolean): Promise<boolean>;
  goHome(): void;
  reconnect(id: string): Promise<void>;
  /** the heartbeat's word on a connection (conn:link) */
  setLink(id: string, link: Link): void;
  setDatabase(db: string): Promise<void>;
  setSchema(schema: string): void;
  /** the open connection's level; with an approval (the passphrase ask), a failure is thrown back to the ask instead of a toast */
  setLevel(level: SecurityLevel, approval?: Approval): Promise<void>;

  toggle(path: string): void;
  /** reads a schema's tree into `connId`'s session (the current one when omitted). One already loaded stays on screen
   *  and the new read replaces it only when it changed (lib/treeMerge.ts); a failed read keeps it. false: the read failed */
  loadSchema(schema: string, connId?: string): Promise<boolean>;
  /** Refresh, DDL ypacapy ran, the column editor: autocomplete's columns go and every schema in the tree reads again
   *  and merges */
  refreshTree(id?: string): void;
  /** ⌘P: SQL and MongoDB read their loaded schemas again and merge, so the list is fresh; no toast, columns kept.
   *  false: a read failed. Any other family, or no open session: true at once, nothing read */
  quickOpenFetch(connId?: string): Promise<boolean>;
  /** autocomplete: reads a table's columns once; later calls reuse them until Refresh, a lost connection or a
   *  database switch clears them */
  loadColumns(schema: string, table: string): void;
  /** Redis: the tree's keys. Without more it starts over (SCAN 0); pattern is SCAN's MATCH ("" every key) */
  scanKeys(opts?: { more?: boolean; pattern?: string; connId?: string }): Promise<void>;
  /** Redis: a key in its own tab */
  openKey(key: string): void;
  /**
   * Redis, a folder's Delete all keys (asked first): every key in the db starting with prefix, read or not, behind
   * the write guard, on connId (the current connection unless given; the ask's approval names it, since another tab
   * may be in front by then). keys.deleting follows it; after, the keys that went leave the keys
   * read (no rescan). Done: a toast; stopped or failed: keys.deleted, the sidebar's foot. One at a time per connection.
   */
  deletePrefix(prefix: string, approval?: Approval, connId?: string | null): Promise<void>;
  /** Stop on a connection's (the current one's unless given) running Delete all keys; it ends after the batch in
   *  flight. Closing and Reconnect stop it too */
  stopDeletePrefix(connId?: string | null): void;
  /** Elasticsearch: Show hidden, for hidden and system indices */
  setEsHidden(on: boolean): void;
  /** api.applyEdits (a grid's edits, a table's ALTERs, a CSV import): a thrown call is an error outcome, and a lost
   *  connection marks the session lost. A guard's ask comes back as it is: each caller opens it its own way (its own
   *  write text, over its own dialog) and runs again with the approval */
  applyEdits(connId: string, req: Omit<EditRequest, "connId">): Promise<EditOutcome>;
  /** A REST engine's request ypacapy makes for you (Qdrant: a payload index, a point's delete), through the write
   *  guard; one that changed the tree reads the tree again. null: done; a string: why not; undefined: the ask was
   *  cancelled */
  restWrite(connId: string, cmd: string, what: WriteWhat): Promise<string | null | undefined>;
  /** a REST tree's row that reads its own details as it comes into view (Qdrant: a collection's status,
   *  points_count and vectors, GET collections/<name>), once per tree read */
  readTreeRow(connId: string, name: string): Promise<void>;
  /** a tree group (Elasticsearch's, Qdrant's) folded or open, on the current connection */
  setExpanded(path: string, open: boolean): void;
  /** Redis: a page of the key tab's key; page indexes the starts read so far, one past the last for the next */
  readKey(tabId: string, opts?: { page?: number; discard?: boolean }): Promise<void>;

  newQueryTab(sql?: string, title?: string, saved?: Saved): string;
  /** query variables (T33): the values a run filled in, kept with the tab and, when it's a saved query, with that */
  keepVars(tabId: string, values: Record<string, VarValue>): void;
  /** a table's tab, the open one brought forward or a new one read now. where (an FK followed to its tab, T31): the
   *  tab reads with that where from its first page, in the table's own order; an open tab's unsaved edits are asked
   *  about first */
  openTable(schema: string, table: string, opts?: { where?: string; view?: TableTab["view"]; treeKind?: TreeTable["kind"] }): void;
  /** ER diagram of a schema (origin null) or of a table and its links: a saved one opens as saved, else the picker */
  openDiagram(schema: string, origin: string | null): void;
  /** the picker's Show (the picked tables) or Cancel (null) */
  pickDiagramTables(tabId: string, tables: string[] | null): void;
  /** reads the catalog of picked tables not read yet; reload reads them all again */
  readDiagram(tabId: string, opts?: { reload?: boolean }): Promise<void>;
  /** Save: the picks, every box where it is, zoom and column detail, into the workspace */
  saveDiagram(tabId: string, view?: DiagramTab["view"]): void;
  /** Show sizes: the schema's sizes tab on the current connection, the open one if there is one, else a new one read now */
  openSizes(schema: string): void;
  /** a sizes tab's catalog read, again (Read again); a read started since drops this one's answer */
  readSizes(tabId: string): Promise<void>;
  /** a table tab's sizes, where the engine reads a table's (caps sizes "tables"); loadTableInfo starts it */
  loadTableSize(tabId: string): Promise<void>;
  /** Show DDL on a schema (T28): its DDL tab on the current connection, the open one if there is one, else a new one
   *  read now */
  openDdl(schema: string): void;
  /** a DDL tab's catalog read, again (Read again, the Whole database switch); a read started since drops this one's answer */
  readDdl(tabId: string): Promise<void>;
  /** the DDL tab's This schema / Whole database switch: reads again when it changes */
  setDdlWhole(tabId: string, whole: boolean): void;
  /** Show DDL on a table (or what the tree lists with the tables): its table tab, opened or brought forward, on the DDL view */
  openTableDdl(schema: string, table: string, treeKind?: TreeTable["kind"]): void;
  /** a table tab's DDL, read when the DDL view shows with none (or Read again: force); never with the Info */
  loadTableDdl(tabId: string, force?: boolean): Promise<void>;
  /** Compare with… on a schema (T34): its Compare tab on the current connection (To: this connection, database and
   *  schema), the open one if there is one, else a new one with no From; nothing reads until Compare */
  openCompare(schema: string): void;
  /** a side picked (From null: none yet; To is never null): the compare before goes, a read under way drops its answer */
  setCompareSide(tabId: string, side: "from" | "to", v: CompareSide | null): void;
  /** ⇄: From and To change places; the compare before goes */
  swapCompare(tabId: string): void;
  /** Compare (and Refresh): both catalogs read at once, compared, the default ticks set and the first object picked.
   *  A side's connection no session has open is closed after. A run started since drops this one's answer */
  runCompare(tabId: string): Promise<void>;
  /** one change ticked or not (ticking one ticks what it needs; unticking unticks what needs it) */
  setCompareTick(tabId: string, id: string, on: boolean): void;
  /** every change of an object (its CmpObject.changes) ticked or not */
  setCompareObjTick(tabId: string, ids: string[], on: boolean): void;
  /** the object shown in the detail, as "kind:name" (a view and a function can share a name) */
  pickCompare(tabId: string, key: string): void;
  /** Open in a console: a new query tab with `text` on To's session (opened if it isn't, switched to To's database);
   *  nothing runs */
  compareToConsole(tabId: string, text: string): Promise<void>;
  /** the pickers' lists for a connection (and database: undefined is its default): an open session's own on that
   *  database, else open_connection's. Throws what opening it said */
  compareOptions(connId: string, database?: string): Promise<{ databases: string[]; schemas: string[] }>;
  /** Explain (T30): plans `stmt` on a query tab's connection onto its Plan tab, leaving its run as it is. analyze: runs
   *  it to time each step, through the write guard (a write's inside a transaction rolled back after); an ask puts
   *  the plan before back, and its Run explains again with the approval */
  explain(tabId: string, opts: { stmt: string; analyze: boolean; approval?: Approval }): Promise<void>;
  setActiveTab(id: string): void;
  closeTab(id: string, force?: boolean): void;
  /** a tab menu's Close other tabs / to the right / to the left: closes `ids` (never a pinned one) and picks `focus`.
   * One ask covers every tab with unsaved work among them. */
  closeTabs(ids: string[], focus?: string): void;
  /** pins or unpins a tab; a pinned tab moves to the end of the pinned ones at the left */
  pinTab(id: string, on: boolean): void;
  /** drag to reorder: puts a tab at index `to` of the tab row; a pinned tab stays among the pinned ones, an unpinned one after them */
  moveTab(id: string, to: number): void;
  /** changes a tab of `kind` (a tab of another kind is left alone) */
  updateTab<K extends TabKind>(id: string, kind: K, patch: Partial<TabOf<K>>): void;
  /** `page`: Next or Previous, the last run again `offset` rows on, kept out of history */
  run(tabId: string, opts?: { sql?: string; approval?: Approval; discard?: boolean; offset?: number; page?: boolean }): Promise<void>;
  /** a query tab's Next and Previous: the run that gave the results, again from `offset` (only where ypacapy added the row limit) */
  page(tabId: string, offset: number): Promise<void>;
  cancel(tabId: string): void;
  /** order: a column head clicked (null: back to the table's own order); set only once unsaved edits are dropped */
  /** keepView: the read leaves the tab's view as it is (a new tab's first page: Show sizes or Show DDL put it on its view) */
  readTable(tabId: string, opts?: { offset?: number; approval?: Approval; discard?: boolean; order?: TableOrder | null; keepView?: boolean }): Promise<void>;
  /** a table tab's FK peek (T31): the referenced row, one select of one row on the tab's connection, with the referenced
   *  table's Info beside it (its failure: info null). Out of history; run on a click only */
  peekRow(tabId: string, link: FkLink, values: string[], types: string[]): Promise<PeekResult>;
  /**
   * MongoDB, a collection tab: one write built from the JSON view (updateOne, deleteOne or insertOne on a document),
   * run as the console runs mongosh, so the write guard asks first. On success the page is read again. Resolves to
   * the error to show on the document, or null when it was written; undefined when the ask was cancelled.
   */
  writeDoc(tabId: string, cmd: string, what: WriteWhat): Promise<string | null | undefined>;
  /**
   * Redis, the sidebar's Delete key (asked first): runs cmd (DEL on the key) on the current connection, behind the
   * write guard. On success the key leaves the keys read and its tab closes; an error shows as a toast.
   */
  deleteKey(key: string, cmd: string, approval?: Approval): Promise<void>;
  /**
   * Redis, the key tab's edits (a string's SET … KEEPTTL, a hash's HSET and HDEL, EXPIRE or PERSIST): runs cmd as the
   * console runs it, so the write guard asks first. On success the page is read again and the sidebar's TTL for the
   * key follows. Resolves to the error to show, null when it was written, undefined when the ask was cancelled.
   */
  writeKey(tabId: string, cmd: string, what: WriteWhat): Promise<string | null | undefined>;
  /** a table tab's Info, read again; a call while a read is out waits on that one (one read per tab at a time) */
  loadTableInfo(tabId: string): Promise<void>;
  /** a read a table tab makes on its own (a count, a point's vectors): a lost connection marks the session lost, as
   *  a page's read does; the error still goes back to the tab */
  tabRead<T>(connId: string, read: Promise<T>): Promise<T>;
  saveTab(tabId: string, name?: string, folder?: string): Promise<void>;

  loadHistory(search?: string): Promise<void>;
  loadSaved(): Promise<void>;
}

/** How much of the tree a read covers: open (a session just opened or reconnected), back (the connection is back
 *  after a drop: SQL and MongoDB read their kept tree again and merge, the others only what isn't loaded), refresh
 *  (everything again) */
export type TreeRead = "open" | "back" | "refresh";

/** What the store's slices (tabs.ts, writes.ts, conns.ts, redis.ts, diagrams.ts, sizes.ts, explain.ts, families.ts) share with store.ts:
 *  reads, and the helpers that change a session or a tab. */
export interface Ctx {
  get: () => State;
  set: (patch: Partial<State> | ((st: State) => Partial<State>)) => void;
  /** Changes a connection's session. */
  patchSession: (id: string, f: (s: Session) => Partial<Session>) => void;
  /** the connection, session and tab of an open tab */
  sessionOfTab: (tabId: string) => [string, Session, Tab] | null;
  /** an open tab, when it is of `kind` */
  tabOf: <K extends TabKind>(tabId: string, kind: K) => TabOf<K> | undefined;
  /** changes a tab of `kind`; a tab of another kind (or none) is left alone */
  patchTab: <K extends TabKind>(tabId: string, kind: K, patch: Partial<TabOf<K>>) => void;
  /** how many grid edits wait on a tab */
  pendingIn: (tabId: string) => number;
  dropEdits: (tabId: string) => void;
  /**
   * Tabs closing: everything kept for them by tab id goes (the store's edits and colEdits, a
   * REST tab's cursors, a table tab's Info read), in one set together with what `also` changes (the tabs leaving
   * their session, the session itself). Their ids can come back with the workspace, so nothing may wait under them.
   */
  dropTabs: (ids: string[], also?: (st: State) => Partial<State>) => void;
  /** a new read replaces the rows a tab's grid edits were made on: true when it asked (Discard runs `again`) */
  askDiscard: (tabId: string, again: () => void) => boolean;
  /** a tab's own read failed: a connection that's gone (a PageErr or an outcome saying so) marks the session lost */
  markLost: (connId: string, e: unknown) => void;
  engineOf: (connId: string) => Engine | undefined;
  /** a REST engine's tree, read again into its slot */
  loadRestTree: (id: string, rest: RestSpec) => void;
  /** how the connection's family reads its tree and its table tabs (families.ts) */
  readsOf: (connId: string) => FamilyReads;
  /** the connection's tree, read as its family reads it */
  loadTree: (id: string, how: TreeRead, schemas: string[]) => void;
}

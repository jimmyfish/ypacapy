import type { ImportCandidate, ImportResult, ImportSeed } from "../lib/connImport";
import type { Edits } from "../lib/edit";
import type { ColDraft } from "../lib/alter";
import type { RestSpec } from "../lib/tabPages";
import type { Approval, Ask, Conn, DiagramTab, Engine, HistoryEntry, KeyTab, Link, QueryTab, ResultSet, Saved, SecurityLevel, Session, Settings, Tab, TableOrder, TableTab } from "../types";

/** conn-*: the open connection's own settings, shown only when Settings opens from its tab */
export type SettingsSection = "conn-security" | "conn-queries" | "appearance" | "queries" | "console" | "security" | "data" | "updates";
export type SideView = "schema" | "history" | "saved";

/** An ask's badge: red when something goes for good, amber when something is lost or risky, none (blue) when nothing is */
export type AskTone = "danger" | "warn";
/** The icons an ask can name; Ask.tsx draws them */
export type AskIcon =
  | "bookmark" | "circle-alert" | "database" | "folder" | "folder-input" | "folder-plus" | "hard-drive" | "history" | "key"
  | "network" | "pencil" | "save" | "search" | "shredder" | "square-code" | "table-2" | "undo-2" | "unplug" | "x";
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
      /** closed or replaced without Run, whichever way (Cancel, Escape, ⌘W, another dialog): openModal calls it */
      onCancel?: () => void;
      alt?: AskAlt;
      /** a write ypacapy built (a document edited in the JSON view): what it does, the command itself, the button's word */
      write?: { help: string; cmd: string; label: string; safe?: boolean };
    }
  /** lowering a Strict connection from the tabs bar: the passphrase or Touch ID (AuthDialog); submit rejects with the reason */
  | { kind: "lower"; connName: string; engine: Engine; to: SecurityLevel; touch: boolean; submit: (a: Approval) => Promise<void> }
  /** a table's Columns › Review SQL: the ALTER statements, then Apply (behind the write guard) */
  | { kind: "alterColumns"; tabId: string }
  /** MongoDB: a collection's sizes and shape, read with $collStats when it opens */
  | { kind: "collInfo"; connId: string; database: string; collection: string }
  /** Redis: a key's type, encoding, length, TTL and memory, read when it opens */
  | { kind: "keyInfo"; connId: string; key: string }
  /** every run on every open connection, with Stop (TaskManager.tsx) */
  | { kind: "tasks" };

/** A write ypacapy makes for you, as the guard's ask says it: what it does, the button's word; safe: not in red */
export type WriteWhat = { help: string; label: string; safe?: boolean };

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
  modal: Modal | null;
  toast: string | null;
  history: HistoryEntry[];
  saved: Saved[];
  pass: { set: boolean; touchIdAvailable: boolean; resetAvailable: boolean };
  /** result grid changes not yet saved, by tab id and result set index (kept while the tab is away) */
  edits: Record<string, Edits>;
  setEdits(key: string, e: Edits | null): void;
  /** a table tab's Columns, edited and not yet applied, by tab id (kept while the tab is away) */
  colEdits: Record<string, ColDraft[]>;
  setColEdits(tabId: string, d: ColDraft[] | null): void;
  /** a result set as it is after its edits were saved */
  replaceSet(tabId: string, index: number, set: ResultSet): void;

  init(): Promise<void>;
  /** with an approval (a passphrase ask), a failure is thrown back to the ask instead of a toast */
  setSettings(patch: Partial<Settings>, approval?: Approval): Promise<void>;
  setThemePeek(id: string | null): void;
  /** opens a dialog, or closes it with null. A guard's ask it replaces or closes was not approved: its onCancel runs */
  openModal(m: Modal | null): void;
  /** the guard's ask approved: it closes without its onCancel, then onApprove runs */
  approveGuard(a: Approval): void;
  showToast(msg: string): void;
  setSide(v: SideView): void;

  refreshConns(): Promise<void>;
  /**
   * Saves a connection (password null keeps the keychain's) and reads the list again; then `saved` runs. reconnect: a
   * live session reconnects so it runs on what was saved; open: one that isn't live opens. A failed save throws,
   * before any of that. Resolves to the connection as saved.
   */
  saveConn(conn: Conn, password: string | null, opts?: { saved?: () => void; reconnect?: boolean; open?: boolean }): Promise<Conn>;
  /** Import from clipboard: reads the clipboard once. One connection opens New connection filled; two or more, or
   * none, open the import list. The text isn't kept. */
  importClipboard(): Promise<void>;
  /** saves imported connections as new ones, each with its password in the keychain; a toast says how many.
   * colors: each one's colour, as the import list drew its tile; missing = the next ones in turn */
  saveImported(cands: ImportCandidate[], colors?: number[]): Promise<void>;
  deleteConn(id: string): Promise<void>;
  /** copies a connection (and its keychain password) next to it */
  duplicateConn(id: string): Promise<void>;
  /** moves connections into a group; null takes them out of every group */
  setGroup(ids: string[], group: string | null): Promise<void>;
  /** pins a connection to the top of Home, whatever group it's in */
  setPinned(id: string, pinned: boolean): Promise<void>;
  /** opens every connection given, leaving the first one in front */
  openConns(ids: string[]): void;
  openConn(id: string): Promise<void>;
  closeConn(id: string): Promise<void>;
  goHome(): void;
  reconnect(id: string): Promise<void>;
  /** the heartbeat's word on a connection (conn:link) */
  setLink(id: string, link: Link): void;
  setDatabase(db: string): Promise<void>;
  setSchema(schema: string): void;
  setLevel(level: SecurityLevel, approval?: Approval): Promise<void>;

  toggle(path: string): void;
  /** reads a schema's tree into `connId`'s session (the current one when omitted) */
  loadSchema(schema: string, connId?: string): Promise<void>;
  refreshTree(id?: string): void;
  /** autocomplete: reads a table's columns once; later calls reuse them until the tree is cleared */
  loadColumns(schema: string, table: string): void;
  /** Redis: the tree's keys. Without more it starts over (SCAN 0); pattern is SCAN's MATCH ("" every key) */
  scanKeys(opts?: { more?: boolean; pattern?: string; connId?: string }): Promise<void>;
  /** Redis: a key in its own tab */
  openKey(key: string): void;
  /** Elasticsearch: Show hidden, for hidden and system indices */
  setEsHidden(on: boolean): void;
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
  openTable(schema: string, table: string): void;
  /** ER diagram of a schema (origin null) or of a table and its links: a saved one opens as saved, else the picker */
  openDiagram(schema: string, origin: string | null): void;
  /** the picker's Show (the picked tables) or Cancel (null) */
  pickDiagramTables(tabId: string, tables: string[] | null): void;
  /** reads the catalog of picked tables not read yet; reload reads them all again */
  readDiagram(tabId: string, opts?: { reload?: boolean }): Promise<void>;
  /** Save: the picks, every box where it is, zoom and column detail, into the workspace */
  saveDiagram(tabId: string, view?: DiagramTab["view"]): void;
  setActiveTab(id: string): void;
  closeTab(id: string, force?: boolean): void;
  /** a tab menu's Close other tabs / to the right / to the left: closes `ids` (never a pinned one) and picks `focus`.
   * One ask covers every tab with unsaved work among them. */
  closeTabs(ids: string[], focus?: string): void;
  /** pins or unpins a tab; a pinned tab moves to the end of the pinned ones at the left */
  pinTab(id: string, on: boolean): void;
  /** drag to reorder: puts a tab at index `to` of the tab row; a pinned tab stays among the pinned ones, an unpinned one after them */
  moveTab(id: string, to: number): void;
  updateTab(id: string, patch: Partial<QueryTab> | Partial<TableTab> | Partial<KeyTab> | Partial<DiagramTab>): void;
  /** `page`: Next or Previous, the last run again `offset` rows on, kept out of history */
  run(tabId: string, opts?: { sql?: string; approval?: Approval; discard?: boolean; offset?: number; page?: boolean }): Promise<void>;
  /** a query tab's Next and Previous: the run that gave the results, again from `offset` (only where ypacapy added the row limit) */
  page(tabId: string, offset: number): Promise<void>;
  cancel(tabId: string): void;
  /** order: a column head clicked (null: back to the table's own order); set only once unsaved edits are dropped */
  readTable(tabId: string, opts?: { offset?: number; approval?: Approval; discard?: boolean; order?: TableOrder | null }): Promise<void>;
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
  loadTableInfo(tabId: string): Promise<void>;
  /** a read a table tab makes on its own (a count, a point's vectors): a lost connection marks the session lost, as
   *  a page's read does; the error still goes back to the tab */
  tabRead<T>(connId: string, read: Promise<T>): Promise<T>;
  saveTab(tabId: string, name?: string, folder?: string): Promise<void>;

  loadHistory(search?: string): Promise<void>;
  loadSaved(): Promise<void>;
}

/** What the store's slices (tabs.ts, writes.ts) share with store.ts: reads, and the helpers that change a session. */
export interface Ctx {
  get: () => State;
  /** Changes a connection's session. */
  patchSession: (id: string, f: (s: Session) => Partial<Session>) => void;
  /** the connection, session and tab of an open tab */
  sessionOfTab: (tabId: string) => [string, Session, Tab] | null;
  /** how many grid edits wait on a tab */
  pendingIn: (tabId: string) => number;
  dropEdits: (tabId: string) => void;
  engineOf: (connId: string) => Engine | undefined;
  /** a REST engine's tree, read again into its slot */
  loadRestTree: (id: string, rest: RestSpec) => void;
}

import { create } from "zustand";
import { api, errText } from "./lib/api";
import { tableKey, tableSelect } from "./lib/sql";
import { editCount, type Edits } from "./lib/edit";
import { changeCount, type ColDraft } from "./lib/alter";
import { docsToSet } from "./lib/bson";
import { hitsToSet } from "./lib/esreq";
import { positionsOf, withLinked } from "./lib/diagram";
import { diagramCanSave, diagramChanged, diagramKey, diagramLayoutOf, diagramModelOf, diagramViews, mergeDiagram } from "./lib/diagramTab";
import { isSearch } from "./types";
import type { Approval, Ask, ColumnsEntry, Conn, DiagramTab, Engine, HistoryEntry, KeyTab, Link, SavedDiagram, SecurityLevel, QueryTab, ResultSet, RunOutcome, Saved, Session, Settings, Tab, TableOrder, TableTab } from "./types";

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
  | { kind: "connect"; conn?: Conn; group?: string }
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
      /** Elasticsearch: the ask names the index or the kind of write in words (esAskWords) */
      engine?: Engine;
      onApprove: (a: Approval) => void;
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

/** A tab as an ask shows it: its icon, its name, and where it lives (a query's first line, a saved query's folder) */
function tabSubject(tab: Tab): AskSubject {
  if (tab.kind === "query") {
    if (tab.savedId) return { icon: "square-code", name: tab.title, meta: `Saved queries${tab.savedFolder ? ` / ${tab.savedFolder}` : ""}` };
    const first = tab.sql.split("\n").map((l) => l.trim()).find(Boolean);
    return { icon: "square-code", name: tab.title, ...(first ? { meta: first, mono: true } : {}) };
  }
  if (tab.kind === "table") return { icon: "table-2", name: tab.schema ? `${tab.schema}.${tab.table}` : tab.table };
  if (tab.kind === "key") return { icon: "key", name: tab.key };
  return { icon: "network", name: tab.origin ?? tab.schema };
}

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const DEFAULT_ROW_LIMIT = 100;

interface State {
  loaded: boolean;
  settings: Settings;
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
  pass: { set: boolean; touchIdAvailable: boolean };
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
  openModal(m: Modal | null): void;
  showToast(msg: string): void;
  setSide(v: SideView): void;

  refreshConns(): Promise<void>;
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
  loadSchema(schema: string): Promise<void>;
  refreshTree(id?: string): void;
  /** autocomplete: reads a table's columns once; later calls reuse them until the tree is cleared */
  loadColumns(schema: string, table: string): void;
  /** Redis: the tree's keys. Without more it starts over (SCAN 0); pattern is SCAN's MATCH ("" every key) */
  scanKeys(opts?: { more?: boolean; pattern?: string; connId?: string }): Promise<void>;
  /** Redis: a key in its own tab */
  openKey(key: string): void;
  /** Elasticsearch: the tree (indices, data streams, aliases), read again */
  loadEsTree(connId?: string): Promise<void>;
  /** Elasticsearch: Show hidden, for hidden and system indices */
  setEsHidden(on: boolean): void;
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
  writeDoc(tabId: string, cmd: string, what: { help: string; label: string; safe?: boolean }, approval?: Approval): Promise<string | null | undefined>;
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
  writeKey(tabId: string, cmd: string, what: { help: string; label: string; safe?: boolean }, approval?: Approval): Promise<string | null | undefined>;
  loadTableInfo(tabId: string): Promise<void>;
  saveTab(tabId: string, name?: string, folder?: string): Promise<void>;

  loadHistory(search?: string): Promise<void>;
  loadSaved(): Promise<void>;
}

/**
 * Each connection's query tabs (scratchpads and edited saved queries) and its pinned tabs are kept in
 * ypacapy.db and come back when it is opened again, also after a restart. An unpinned table tab is not kept.
 * A table entry has `kind: "table"` and no `sql`, so a build that knows only query tabs skips it.
 */
type KeptQuery = { kind?: "query"; id: string; title: string; sql: string; savedId?: string; savedFolder?: string; savedSql?: string; pinned?: boolean; fold?: QueryTab["fold"] };
type KeptTable = { kind: "table"; id: string; schema: string; table: string; where: string; order?: TableTab["order"]; view: TableTab["view"]; pinned?: boolean; project?: string; sort?: string; limit?: string; as?: TableTab["as"] };
/** Redis: a pinned key tab */
type KeptKey = { kind: "key"; id: string; key: string; pattern?: string; ascending?: boolean; as?: KeyTab["as"]; pinned?: boolean };
interface Workspace {
  v: 1;
  active: string | null;
  tabs: (KeptQuery | KeptTable | KeptKey)[];
  /** saved ER diagrams, by diagramKey; diagram tabs themselves are never kept */
  diagrams?: Record<string, SavedDiagram>;
}
/** a short pause after the last change, so a quit right after typing loses little */
const WORKSPACE_SAVE_MS = 300;
/** connections whose kept tabs were read back; only those are written, so an empty session never overwrites them */
const restored = new Set<string>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
/** Redis: the latest SCAN read per connection; an answer to an older one is dropped */
const scanTokens = new Map<string, string>();
const lastWritten = new Map<string, string>();
/** Elasticsearch's from + size limit, index.max_result_window's default */
const ES_WINDOW = 10_000;
/** an index tab's pages read so far: the offset after each one, and its last hit's sort values (search_after) */
const esAfter = new Map<string, { key: string; pages: Map<number, unknown[]> }>();
/** the tab's pages, kept while the query, sort and page size stay as they were */
function esPages(tabId: string, tab: TableTab, limit: number): Map<number, unknown[]> {
  const key = JSON.stringify([tab.where.trim(), tab.sort?.trim() ?? "", tab.project?.trim() ?? "", limit]);
  const had = esAfter.get(tabId);
  if (had?.key === key) return had.pages;
  const pages = new Map<number, unknown[]>();
  esAfter.set(tabId, { key, pages });
  return pages;
}

function workspaceOf(s: Session): string {
  const kept = s.tabs.filter((t) => t.pinned || (t.kind === "query" && (!!t.savedId || t.sql.trim() !== "")));
  const active = kept.find((t) => t.id === s.activeTabId)?.id ?? kept[kept.length - 1]?.id ?? null;
  const w: Workspace = {
    v: 1,
    active,
    tabs: kept.map((t): KeptQuery | KeptTable | KeptKey | null =>
      t.kind === "query"
        ? { id: t.id, title: t.title, sql: t.sql, savedId: t.savedId, savedFolder: t.savedFolder, savedSql: t.savedSql, pinned: t.pinned || undefined, fold: t.fold }
        : t.kind === "key"
          ? { kind: "key", id: t.id, key: t.key, pattern: t.pattern || undefined, ascending: t.ascending || undefined, as: t.as, pinned: true }
          : t.kind === "table"
            ? { kind: "table", id: t.id, schema: t.schema, table: t.table, where: t.where, order: t.order, view: t.view, pinned: true, project: t.project || undefined, sort: t.sort || undefined, limit: t.limit || undefined, as: t.as === "json" ? "json" : undefined }
            : null,
    ).filter((t): t is KeptQuery | KeptTable | KeptKey => t !== null),
    ...(s.diagrams && Object.keys(s.diagrams).length ? { diagrams: s.diagrams } : {}),
  };
  return JSON.stringify(w);
}

/** Writes the connection's kept tabs now, if they changed since the last write. */
async function flushWorkspace(id: string): Promise<void> {
  clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
  const s = useStore.getState().sessions[id];
  if (!s || !restored.has(id)) return;
  const data = workspaceOf(s);
  if (lastWritten.get(id) === data) return;
  lastWritten.set(id, data);
  await api.saveWorkspace(id, data).catch((e) => {
    lastWritten.delete(id);
    useStore.getState().showToast(`Could not save open tabs: ${errText(e)}`);
  });
}

/** Saved diagrams read back: the well-formed ones only */
function keptDiagrams(v: unknown): Record<string, SavedDiagram> {
  const out: Record<string, SavedDiagram> = {};
  if (!v || typeof v !== "object") return out;
  for (const [k, d] of Object.entries(v as Record<string, Partial<SavedDiagram>>)) {
    if (!d || !Array.isArray(d.tables) || !d.positions || typeof d.positions !== "object" || !d.view || typeof d.at !== "number") continue;
    const detail = d.detail === "keys" || d.detail === "none" ? d.detail : "all";
    out[k] = { tables: d.tables.filter((t) => typeof t === "string"), positions: d.positions, view: d.view, detail, at: d.at };
  }
  return out;
}

async function readWorkspace(id: string): Promise<{ tabs: Tab[]; active: string | null; diagrams: Record<string, SavedDiagram> }> {
  try {
    const raw = await api.loadWorkspace(id);
    if (!raw) return { tabs: [], active: null, diagrams: {} };
    lastWritten.set(id, raw);
    const w = JSON.parse(raw) as Partial<Workspace>;
    const tabs: Tab[] = [];
    for (const t of Array.isArray(w.tabs) ? w.tabs : []) {
      if (!t) continue;
      const pinned = t.pinned ? { pinned: true } : {};
      if (t.kind === "key") {
        if (typeof t.key !== "string" || !t.key) continue;
        tabs.push({ id: t.id || uid(), kind: "key", key: t.key, pattern: typeof t.pattern === "string" ? t.pattern : "", ...(t.ascending ? { ascending: true } : {}), ...(t.as === "text" || t.as === "json" ? { as: t.as } : {}), starts: [""], page: 0, ...pinned, run: { status: "idle" } });
      } else if (t.kind === "table") {
        if (typeof t.schema !== "string" || typeof t.table !== "string" || !t.table) continue;
        const view = t.view === "columns" || t.view === "indexes" ? t.view : "rows";
        const str = (v: unknown) => (typeof v === "string" && v ? { v } : null);
        tabs.push({
          id: t.id || uid(),
          kind: "table",
          schema: t.schema,
          table: t.table,
          where: typeof t.where === "string" ? t.where : "",
          ...(t.order && typeof t.order.col === "string" && t.order.col ? { order: { col: t.order.col, ...(t.order.desc ? { desc: true } : {}) } } : {}),
          offset: 0,
          view,
          // MongoDB's query bar
          ...(str(t.project) ? { project: t.project } : {}),
          ...(str(t.sort) ? { sort: t.sort } : {}),
          ...(str(t.limit) ? { limit: t.limit } : {}),
          ...(t.as === "json" ? { as: "json" as const } : {}),
          ...pinned,
          run: { status: "idle" },
        });
      } else if (typeof t.sql === "string") {
        tabs.push({
          id: t.id || uid(),
          kind: "query",
          title: t.title || "Query",
          sql: t.sql,
          ...(t.savedId ? { savedId: t.savedId, savedFolder: t.savedFolder, savedSql: t.savedSql } : {}),
          ...(t.fold === "editor" || t.fold === "results" ? { fold: t.fold } : {}),
          ...pinned,
          run: { status: "idle" },
        });
      }
    }
    // pinned tabs first, each group in its kept order
    tabs.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned));
    return { tabs, active: tabs.some((t) => t.id === w.active) ? (w.active ?? null) : (tabs[tabs.length - 1]?.id ?? null), diagrams: keptDiagrams(w.diagrams) };
  } catch {
    return { tabs: [], active: null, diagrams: {} };
  }
}

/** a run that lost the connection: Disconnected, from now unless it already was */
const lostLink = (s: Session): Partial<Session> => ({ link: "disconnected", downAt: s.downAt ?? Date.now() });

const emptySession = (): Session => ({ status: "opening", database: "", schema: "", tree: {}, columns: {}, expanded: {}, tabs: [], activeTabId: null });

export const useStore = create<State>()((set, get) => {
  /** Changes the current connection's session. */
  const patchSession = (id: string, f: (s: Session) => Partial<Session>) =>
    set((st) => {
      const s = st.sessions[id];
      return s ? { sessions: { ...st.sessions, [id]: { ...s, ...f(s) } } } : {};
    });
  const sessionOfTab = (tabId: string): [string, Session, Tab] | null => {
    for (const [id, s] of Object.entries(get().sessions)) {
      const t = s.tabs.find((x) => x.id === tabId);
      if (t) return [id, s, t];
    }
    return null;
  };
  const patchTab = (tabId: string, patch: Partial<QueryTab> | Partial<TableTab> | Partial<KeyTab> | Partial<DiagramTab>) => {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    patchSession(hit[0], (s) => ({ tabs: s.tabs.map((t) => (t.id === tabId ? ({ ...t, ...patch } as Tab) : t)) }));
  };
  const editKeys = (tabId: string) => Object.keys(get().edits).filter((k) => k.startsWith(tabId + ":"));
  const pendingIn = (tabId: string) => editKeys(tabId).reduce((n, k) => n + editCount(get().edits[k]), 0);
  const dropEdits = (tabId: string) => {
    const keys = editKeys(tabId);
    if (!keys.length) return;
    set((st) => {
      const edits = { ...st.edits };
      for (const k of keys) delete edits[k];
      return { edits };
    });
  };
  /** a new read replaces the rows the changes were made on: ask first */
  const askDiscard = (tabId: string, again: () => void) => {
    const n = pendingIn(tabId);
    if (!n) return false;
    const hit = sessionOfTab(tabId);
    const connName = hit ? get().conns.find((c) => c.id === hit[0])?.name : undefined;
    const subject = hit ? tabSubject(hit[2]) : undefined;
    get().openModal({
      kind: "confirm",
      title: `Discard ${n} unsaved change${n === 1 ? "" : "s"}?`,
      message: `Running again reloads the rows${connName ? ` from ${connName}` : ""}. Save first to keep your changes.`,
      confirmLabel: "Discard",
      icon: "undo-2",
      actionIcon: "undo-2",
      ...(subject ? { subject: { ...subject, meta: `${n} unsaved change${n === 1 ? "" : "s"}` } } : {}),
      onConfirm: again,
    });
    return true;
  };
  const failed = (e: unknown): RunOutcome => ({ kind: "error", title: "The query did not run", says: null, message: errText(e), hint: null, lost: false, ms: 0 });
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    loaded: false,
    settings: {},
    conns: [],
    view: "home",
    openIds: [],
    currentId: null,
    sessions: {},
    side: "schema",
    modal: null,
    toast: null,
    history: [],
    saved: [],
    pass: { set: false, touchIdAvailable: false },
    edits: {},
    colEdits: {},

    setColEdits(tabId, d) {
      set((st) => {
        const colEdits = { ...st.colEdits };
        if (d && changeCount(d)) colEdits[tabId] = d;
        else delete colEdits[tabId];
        return { colEdits };
      });
    },

    setEdits(key, e) {
      set((st) => {
        const edits = { ...st.edits };
        if (e && editCount(e)) edits[key] = e;
        else delete edits[key];
        return { edits };
      });
    },

    replaceSet(tabId, index, rs) {
      const t = sessionOfTab(tabId)?.[2];
      const o = t?.run.outcome;
      if (!t || o?.kind !== "done" || !o.sets[index]) return;
      patchTab(tabId, { run: { ...t.run, outcome: { ...o, sets: o.sets.map((x, i) => (i === index ? rs : x)) } } });
    },

    async init() {
      const [settings, conns, pass] = await Promise.all([
        api.loadSettings().catch((e) => {
          get().showToast(errText(e));
          return {} as Settings;
        }),
        api.listConnections().catch((e) => {
          get().showToast(errText(e));
          return [] as Conn[];
        }),
        api.passphraseStatus().catch(() => ({ set: false, touchIdAvailable: false })),
      ]);
      set({ settings, conns, pass, loaded: true });
      void get().loadSaved();
      void get().loadHistory();
    },

    async setSettings(patch, approval) {
      const prev = get().settings;
      const next = { ...prev, ...patch };
      for (const k of Object.keys(next) as (keyof Settings)[]) if (next[k] === undefined) delete next[k];
      set({ settings: next });
      try {
        await api.saveSettings(next, approval);
      } catch (e) {
        set({ settings: prev });
        if (approval) throw e;
        get().showToast(errText(e));
      }
    },

    openModal(m) {
      set({ modal: m });
    },

    showToast(msg) {
      set({ toast: msg });
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => set({ toast: null }), 3500);
    },

    setSide(v) {
      set({ side: v });
      if (v === "history") void get().loadHistory();
      if (v === "saved") void get().loadSaved();
      if (get().settings.sidebarHidden) void get().setSettings({ sidebarHidden: false });
    },

    async refreshConns() {
      try {
        set({ conns: await api.listConnections() });
      } catch (e) {
        get().showToast(errText(e));
      }
    },

    async deleteConn(id) {
      await get().closeConn(id);
      lastWritten.delete(id);
      try {
        await api.saveWorkspace(id, null);
        await api.deleteConnection(id);
      } catch (e) {
        get().showToast(errText(e));
      }
      await get().refreshConns();
    },

    async duplicateConn(id) {
      try {
        const copy = await api.duplicateConnection(id);
        get().showToast(`Duplicated as ${copy.name}`);
      } catch (e) {
        get().showToast(errText(e));
      }
      await get().refreshConns();
    },

    async setGroup(ids, group) {
      try {
        await api.setGroup(ids, group);
      } catch (e) {
        get().showToast(errText(e));
      }
      await get().refreshConns();
    },

    async setPinned(id, pinned) {
      try {
        await api.setPinned(id, pinned);
      } catch (e) {
        get().showToast(errText(e));
      }
      await get().refreshConns();
    },

    openConns(ids) {
      if (!ids.length) return;
      for (const id of ids) void get().openConn(id);
      set({ currentId: ids[0] });
    },

    async openConn(id) {
      set((st) => ({ view: "conn", currentId: id, openIds: st.openIds.includes(id) ? st.openIds : [...st.openIds, id] }));
      const existing = get().sessions[id];
      if (existing && existing.status !== "error") return;
      // a tab opening is Connecting; one that was open before (Reconnect, or a retry after a drop) is Reconnecting
      const link: Link = existing?.info ? "reconnecting" : "connecting";
      set((st) => ({ sessions: { ...st.sessions, [id]: { ...emptySession(), tabs: existing?.tabs ?? [], activeTabId: existing?.activeTabId ?? null, diagrams: existing?.diagrams, link, downAt: existing?.downAt } } }));
      if (!restored.has(id)) {
        const ws = await readWorkspace(id);
        patchSession(id, (s) => ({ tabs: [...ws.tabs, ...s.tabs], activeTabId: s.activeTabId ?? ws.active, diagrams: { ...ws.diagrams, ...s.diagrams } }));
        restored.add(id);
      }
      void api.touchConnection(id).then(() => get().refreshConns());
      const engine = get().conns.find((c) => c.id === id)?.engine;
      const mongo = engine === "mongo";
      try {
        const info = await api.openConnection(id);
        const schema = info.defaultSchema;
        patchSession(id, (s) => ({
          status: "open",
          error: undefined,
          link: "connected",
          downAt: undefined,
          info,
          database: info.database,
          schema,
          tree: {},
          columns: {},
          expanded: schema ? { [schema]: true, [`${schema}/tables`]: true, [`${schema}/views`]: true } : {},
          // MongoDB opens on the empty state: nothing is read until a collection is picked. Redis on its console
          ...(s.tabs.length || mongo ? {} : (() => {
            const t = newQuery(1);
            return { tabs: [t], activeTabId: t.id };
          })()),
        }));
        // Elasticsearch: indices, data streams and aliases; the cluster's name stands in for a schema and has no tree
        if (isSearch(engine)) void get().loadEsTree(id);
        else if (schema) void get().loadSchema(schema);
        // Redis: the tree's first SCAN
        if (engine === "redis") void get().scanKeys({ connId: id });
        // pinned table tabs kept from last time read their rows and columns now that the pool is open
        for (const t of get().sessions[id]?.tabs ?? []) {
          if (t.kind === "key") {
            if (t.run.status === "idle") void get().readKey(t.id);
            continue;
          }
          if (t.kind !== "table" || t.run.status !== "idle" || t.info) continue;
          void get().readTable(t.id);
          void get().loadTableInfo(t.id);
        }
      } catch (e) {
        patchSession(id, (s) => ({ status: "error", error: errText(e), link: "disconnected", downAt: s.downAt ?? Date.now() }));
      }
    },

    async closeConn(id) {
      await flushWorkspace(id);
      restored.delete(id);
      await api.closeConnection(id).catch(() => {});
      set((st) => {
        const openIds = st.openIds.filter((x) => x !== id);
        const sessions = { ...st.sessions };
        delete sessions[id];
        const leaving = st.currentId === id;
        return { openIds, sessions, currentId: leaving ? openIds[openIds.length - 1] ?? null : st.currentId, view: leaving && !openIds.length ? "home" : st.view };
      });
    },

    goHome() {
      set({ view: "home" });
    },

    async reconnect(id) {
      await api.closeConnection(id).catch(() => {});
      patchSession(id, () => ({ status: "error", keys: undefined }));
      await get().openConn(id);
    },

    setLink(id, link) {
      const s = get().sessions[id];
      // an opening tab says Connecting until it opens; a failed open shows its own error
      if (!s || s.status !== "open" || s.link === link) return;
      patchSession(id, (x) => ({ link, downAt: link === "connected" ? undefined : x.downAt ?? Date.now() }));
      // back after a run lost it: the tree that run cleared reads again
      const search = isSearch(get().conns.find((c) => c.id === id)?.engine);
      if (link === "connected" && search && s.es?.state !== "loaded") void get().loadEsTree(id);
      else if (link === "connected" && !search && s.schema && !Object.keys(s.tree).length) void get().loadSchema(s.schema);
    },

    async setDatabase(db) {
      const id = get().currentId;
      if (!id) return;
      patchSession(id, () => ({ database: db, tree: {}, columns: {} }));
      try {
        const info = await api.openConnection(id, db);
        const conn = get().conns.find((c) => c.id === id);
        // MySQL: a database is a schema, so the picked one becomes the open schema too
        const schema = conn?.engine === "mysql" ? db : info.defaultSchema;
        patchSession(id, () => ({ info, database: info.database || db, schema, tree: {}, columns: {}, expanded: { [schema]: true, [`${schema}/tables`]: true, [`${schema}/views`]: true } }));
        if (schema) void get().loadSchema(schema);
      } catch (e) {
        get().showToast(errText(e));
      }
    },

    setSchema(schema) {
      const id = get().currentId;
      if (id) patchSession(id, (s) => ({ schema, expanded: { ...s.expanded, [schema]: true, [`${schema}/tables`]: true } }));
      if (!get().sessions[id ?? ""]?.tree[schema]) void get().loadSchema(schema);
    },

    async setLevel(level, approval) {
      const id = get().currentId;
      const conn = get().conns.find((c) => c.id === id);
      if (!id || !conn || conn.level === level) return;
      // lowering from Strict needs the passphrase first, or Touch ID when the connection allows it; a wrong one stays in the ask
      if (conn.level === "strict" && get().pass.set && !approval)
        return get().openModal({
          kind: "lower",
          connName: conn.name,
          engine: conn.engine,
          to: level,
          touch: !!conn.touchId && get().pass.touchIdAvailable,
          submit: async (a) => {
            await api.setLevel(id, level, a);
            await get().refreshConns();
          },
        });
      try {
        await api.setLevel(id, level, approval);
        await get().refreshConns();
      } catch (e) {
        get().showToast(errText(e));
      }
    },

    toggle(path) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const open = !s.expanded[path];
      patchSession(id, (x) => ({ expanded: { ...x.expanded, [path]: open } }));
      if (open && !path.includes("/") && !s.tree[path]) void get().loadSchema(path);
    },

    async loadSchema(schema) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      if (!s) return;
      patchSession(id, (x) => ({ tree: { ...x.tree, [schema]: { state: "loading" } } }));
      try {
        const data = await api.loadSchema(id, s.database, schema);
        patchSession(id, (x) => ({ tree: { ...x.tree, [schema]: { state: "loaded", data } } }));
      } catch (e) {
        patchSession(id, (x) => ({ tree: { ...x.tree, [schema]: { state: "error", error: errText(e) } } }));
      }
    },

    loadColumns(schema, table) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const key = `${schema}.${table}`;
      if (!s || s.status !== "open" || s.columns[key]) return;
      // a token, so an answer that lands after Refresh or a database switch is dropped
      const req = uid();
      patchSession(id, (x) => ({ columns: { ...x.columns, [key]: { state: "loading", req } } }));
      const done = (entry: ColumnsEntry) => {
        const cur = get().sessions[id]?.columns[key];
        if (cur?.state === "loading" && cur.req === req) patchSession(id, (x) => ({ columns: { ...x.columns, [key]: entry } }));
      };
      api.tableColumns(id, s.database, schema, table).then(
        (cols) => done({ state: "loaded", cols }),
        () => done({ state: "error" }),
      );
    },

    /** Refresh button, DDL that ypacapy ran, Reconnect: the cached tree goes and the open schemas reload. */
    refreshTree(connId) {
      const id = connId ?? get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      if (!s) return;
      const open = Object.keys(s.tree);
      patchSession(id, () => ({ tree: {}, columns: {} }));
      // Elasticsearch: one _cat/indices, _data_stream and _alias again
      if (isSearch(get().conns.find((c) => c.id === id)?.engine)) {
        void get().loadEsTree(id);
        return;
      }
      // Redis: the keys are read again from the start, with the same pattern
      if (get().conns.find((c) => c.id === id)?.engine === "redis") {
        void get().scanKeys({ connId: id, pattern: s.keys?.pattern ?? "" });
        return;
      }
      // the databases and schemas too (one catalog read), so one made or dropped elsewhere shows up
      if (s.status === "open")
        void api.openConnection(id, s.database || undefined).then(
          (info) => patchSession(id, () => ({ info })),
          () => {},
        );
      if (id === get().currentId) for (const schema of open) void get().loadSchema(schema);
    },

    async loadEsTree(connId) {
      const id = connId ?? get().currentId;
      if (!id || !get().sessions[id]) return;
      patchSession(id, (s) => ({ es: { ...s.es, state: "loading", error: undefined } }));
      try {
        const data = await api.esTree(id);
        patchSession(id, (s) => ({ es: { ...s.es, state: "loaded", data } }));
      } catch (e) {
        patchSession(id, (s) => ({ es: { ...s.es, state: "error", error: errText(e) } }));
      }
    },

    setEsHidden(on) {
      const id = get().currentId;
      if (id) patchSession(id, (s) => ({ es: { state: s.es?.state ?? "loading", ...s.es, hidden: on } }));
    },

    async scanKeys(opts = {}) {
      const id = opts.connId ?? get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      if (!s) return;
      const more = !!opts.more && !!s.keys && s.keys.cursor !== "0";
      const pattern = opts.pattern ?? s.keys?.pattern ?? "";
      const prev = more && s.keys ? s.keys : { keys: [], cursor: "0", total: s.keys?.total ?? 0, readAt: 0 };
      const token = uid();
      scanTokens.set(id, token);
      patchSession(id, () => ({ keys: { ...prev, pattern, state: "loading" } }));
      try {
        const page = await api.redisScan(id, more ? prev.cursor : "0", pattern || undefined);
        // a newer read (Refresh, another pattern) started meanwhile: that one wins
        if (scanTokens.get(id) !== token || !get().sessions[id]) return;
        const seen = new Set(prev.keys.map((k) => k.key));
        const keys = [...prev.keys, ...page.keys.filter((k) => !seen.has(k.key))];
        patchSession(id, () => ({ keys: { state: "loaded", keys, cursor: page.cursor, total: page.total, pattern, readAt: Date.now() } }));
      } catch (e) {
        if (scanTokens.get(id) !== token) return;
        patchSession(id, () => ({ keys: { ...prev, pattern, state: "error", error: errText(e) } }));
      }
    },

    openKey(key) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const hit = s.tabs.find((t) => t.kind === "key" && t.key === key);
      if (hit) {
        patchSession(id, () => ({ activeTabId: hit.id }));
        return;
      }
      const t: KeyTab = { id: uid(), kind: "key", key, pattern: "", starts: [""], page: 0, run: { status: "idle" } };
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
      void get().readKey(t.id);
    },

    async readKey(tabId, opts = {}) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      const [connId, , tab] = hit;
      if (tab.kind !== "key" || tab.run.status === "running") return;
      // a hash's unsaved changes are on this page's rows: ask before reading over them
      if (!opts.discard && askDiscard(tabId, () => void get().readKey(tabId, { ...opts, discard: true }))) return;
      dropEdits(tabId);
      const page = Math.max(0, Math.min(opts.page ?? 0, tab.starts.length - 1));
      const start = tab.starts[page] ?? "";
      const runId = uid();
      patchTab(tabId, { page, run: { status: "running", runId, startedAt: Date.now(), text: tab.key } });
      // where the page starts, in the terms of the key's type (the type the page before had)
      const ty = tab.data?.type;
      const at = !start ? {} : ty === "list" || ty === "zset" ? { offset: Number(start) } : ty === "stream" ? { after: start } : { cursor: start };
      try {
        const data = await api.redisKey({ runId, connId, key: tab.key, pattern: tab.pattern || undefined, ascending: !!tab.ascending, ...at });
        const now = sessionOfTab(tabId)?.[2];
        if (!now || now.kind !== "key" || now.run.runId !== runId) return;
        // the next page's start, kept so Previous can go back
        const starts = [...now.starts.slice(0, page + 1), ...(data.next !== null ? [data.next] : [])];
        patchTab(tabId, { data, error: undefined, starts, run: { status: "done", runId } });
      } catch (e) {
        const now = sessionOfTab(tabId)?.[2];
        if (now?.run.runId === runId) patchTab(tabId, { error: errText(e), run: { status: "done", runId } });
      }
    },

    newQueryTab(sql = "", title, saved) {
      const id = get().currentId;
      if (!id) return "";
      const s = get().sessions[id];
      // after the highest "Query n", so restored tabs keep their names unique
      const n = Math.max(0, ...s.tabs.map((t) => (t.kind === "query" ? Number(/^Query (\d+)$/.exec(t.title)?.[1] ?? 0) : 0))) + 1;
      const t: QueryTab = { ...newQuery(n), sql, ...(title ? { title } : {}) };
      if (saved) Object.assign(t, { title: saved.name, savedId: saved.id, savedFolder: saved.folder, savedSql: saved.sql, sql: saved.sql });
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
      return t.id;
    },

    openTable(schema, table) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const hit = s.tabs.find((t) => t.kind === "table" && t.schema === schema && t.table === table);
      if (hit) {
        patchSession(id, () => ({ activeTabId: hit.id }));
        return;
      }
      const t: TableTab = { id: uid(), kind: "table", schema, table, where: "", offset: 0, view: "rows", run: { status: "idle" } };
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
      void get().readTable(t.id);
      void get().loadTableInfo(t.id);
    },

    openDiagram(schema, origin) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const database = s.database;
      const hit = s.tabs.find((t) => t.kind === "diagram" && t.database === database && t.schema === schema && t.origin === origin);
      if (hit) {
        patchSession(id, () => ({ activeTabId: hit.id }));
        return;
      }
      const saved = s.diagrams?.[diagramKey({ database, schema, origin })];
      const t: DiagramTab = saved
        ? { id: uid(), kind: "diagram", database, schema, origin, tables: saved.tables, detail: saved.detail, moves: {}, view: saved.view, run: { status: "idle" } }
        : { id: uid(), kind: "diagram", database, schema, origin, tables: [], detail: "all", moves: {}, picking: true, ...(origin ? { preset: [origin] } : {}), run: { status: "idle" } };
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
      // a saved diagram draws as saved; one never saved opens the picker (its list is the tree's)
      if (saved) {
        void get().readDiagram(t.id);
        return;
      }
      if (!s.tree[schema]) void get().loadSchema(schema);
      // a table's diagram ticks the table and the tables one key away (one catalog read of the schema's keys)
      if (origin)
        void api
          .schemaLinks(id, database, schema)
          .then((links) => {
            const now = sessionOfTab(t.id)?.[2];
            if (now?.kind !== "diagram" || !now.picking) return;
            const names = get().sessions[id]?.tree[schema]?.data?.tables.map((x) => x.name) ?? [...new Set(links.flat())];
            patchTab(t.id, { preset: withLinked(names.includes(origin) ? names : [origin, ...names], [origin], links) });
          })
          .catch(() => {});
    },

    pickDiagramTables(tabId, tables) {
      const hit = sessionOfTab(tabId);
      if (!hit || hit[2].kind !== "diagram") return;
      const [id, s, tab] = hit;
      if (tables === null) {
        patchTab(tabId, { picking: false });
        return;
      }
      const saved = s.diagrams?.[diagramKey(tab)];
      const changedPicks = tables.length !== tab.tables.length || tables.some((n) => !tab.tables.includes(n));
      patchTab(tabId, {
        tables,
        picking: false,
        preset: undefined,
        // new picks are fitted to the window; the first drawing of a diagram never saved is what "Not saved" measures from
        ...(changedPicks ? { view: undefined } : {}),
        ...(!saved && !tab.baseline ? { baseline: { tables, detail: tab.detail } } : {}),
      });
      void id;
      void get().readDiagram(tabId);
    },

    async readDiagram(tabId, opts) {
      const hit = sessionOfTab(tabId);
      if (!hit || hit[2].kind !== "diagram") return;
      const [id, , tab] = hit;
      if (!tab.tables.length) return;
      const have = new Set(opts?.reload ? [] : (tab.data?.tables.filter((t) => t.schema === tab.schema).map((t) => t.name) ?? []));
      const want = tab.tables.filter((n) => !have.has(n));
      if (!want.length) return;
      patchTab(tabId, { loading: true, error: undefined });
      try {
        const d = await api.schemaDiagram(id, tab.database, tab.schema, want);
        const now = sessionOfTab(tabId)?.[2];
        if (now?.kind !== "diagram") return;
        patchTab(tabId, { data: opts?.reload ? d : mergeDiagram(now.data, d), loading: false });
      } catch (e) {
        patchTab(tabId, { loading: false, error: errText(e) });
      }
    },

    saveDiagram(tabId, view) {
      const hit = sessionOfTab(tabId);
      if (!hit || hit[2].kind !== "diagram") return;
      const [id, s, tab] = hit;
      const key = diagramKey(tab);
      const saved = s.diagrams?.[key];
      const model = diagramModelOf(tab);
      if (!model || !diagramCanSave(tab, saved)) return;
      const positions = Object.fromEntries(positionsOf(diagramLayoutOf(tab, model, saved)));
      const v = view ?? diagramViews.get(tabId)?.current ?? tab.view ?? { x: 0, y: 0, k: 1 };
      patchSession(id, (x) => ({ diagrams: { ...x.diagrams, [key]: { tables: [...tab.tables], positions, view: v, detail: tab.detail, at: Date.now() } } }));
      patchTab(tabId, { moves: {}, auto: undefined, baseline: undefined, view: v });
    },

    setActiveTab(tabId) {
      const hit = sessionOfTab(tabId);
      if (hit) patchSession(hit[0], () => ({ activeTabId: tabId }));
    },

    closeTab(tabId, force) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      const [id, , tab] = hit;
      // a pinned tab stays open, ⌘W included, until it is unpinned
      if (tab.pinned) {
        get().showToast("Unpin the tab to close it");
        return;
      }
      if (!force && tab.kind === "query" && isDirty(tab)) {
        get().openModal({
          kind: "confirm",
          title: `Close ${tab.title}?`,
          message: tab.savedId ? "You lose its changes since the last save." : "Its text isn't saved anywhere. Close it and it's gone.",
          confirmLabel: "Close",
          icon: "square-code",
          actionIcon: "x",
          subject: tabSubject(tab),
          onConfirm: () => get().closeTab(tabId, true),
        });
        return;
      }
      if (!force && tab.kind === "diagram" && diagramChanged(tab, get().sessions[id]?.diagrams?.[diagramKey(tab)])) {
        const saved = get().sessions[id]?.diagrams?.[diagramKey(tab)];
        get().openModal({
          kind: "confirm",
          title: `Close ${tab.origin ?? tab.schema}?`,
          message: saved ? "You lose its changes since the last save. Show diagram brings back the saved one." : "Its tables and layout aren't saved anywhere. Close it and they're gone.",
          confirmLabel: "Close",
          icon: "network",
          actionIcon: "x",
          subject: { ...tabSubject(tab), meta: `${get().conns.find((c) => c.id === id)?.name ?? ""} · ${tab.tables.length} table${tab.tables.length === 1 ? "" : "s"} drawn` },
          onConfirm: () => get().closeTab(tabId, true),
          alt: {
            label: "Save and close",
            icon: "save",
            run: () => {
              get().saveDiagram(tabId);
              get().closeTab(tabId, true);
            },
          },
        });
        return;
      }
      const rowsPending = pendingIn(tabId);
      const colsPending = changeCount(get().colEdits[tabId] ?? []);
      const pending = rowsPending + colsPending;
      if (!force && pending) {
        get().openModal({
          kind: "confirm",
          title: `Close ${tab.kind === "query" ? tab.title : tab.kind === "key" ? tab.key : tab.kind === "table" ? tab.table : (tab.origin ?? tab.schema)}?`,
          message: `You lose ${pending} unsaved change${pending === 1 ? "" : "s"}${!colsPending ? " to its rows" : !rowsPending ? " to its columns" : ""}.`,
          confirmLabel: "Close",
          icon: tabSubject(tab).icon,
          actionIcon: "x",
          subject: { ...tabSubject(tab), meta: `${pending} unsaved change${pending === 1 ? "" : "s"}` },
          onConfirm: () => get().closeTab(tabId, true),
        });
        return;
      }
      dropEdits(tabId);
      get().setColEdits(tabId, null);
      if (tab.run.status === "running" && tab.run.runId) void api.cancelQuery(tab.run.runId);
      patchSession(id, (s) => {
        const i = s.tabs.findIndex((t) => t.id === tabId);
        const tabs = s.tabs.filter((t) => t.id !== tabId);
        const activeTabId = s.activeTabId === tabId ? (tabs[Math.min(i, tabs.length - 1)]?.id ?? null) : s.activeTabId;
        return { tabs, activeTabId };
      });
    },

    closeTabs(ids, focus) {
      const closing = ids.flatMap((tabId) => {
        const hit = sessionOfTab(tabId);
        return hit && !hit[2].pinned ? [hit] : [];
      });
      if (!closing.length) return;
      const unsaved = closing.filter(([id, , tab]) =>
        (tab.kind === "query" && isDirty(tab)) ||
        (tab.kind === "diagram" && diagramChanged(tab, get().sessions[id]?.diagrams?.[diagramKey(tab)])) ||
        pendingIn(tab.id) + changeCount(get().colEdits[tab.id] ?? []) > 0,
      );
      const go = () => {
        for (const [, , tab] of closing) get().closeTab(tab.id, true);
        if (focus) get().setActiveTab(focus);
      };
      if (!unsaved.length) return go();
      const n = closing.length;
      const m = unsaved.length;
      // one unsaved tab: its card; more: a line each
      const one = m === 1 ? unsaved[0][2] : undefined;
      get().openModal({
        kind: "confirm",
        title: `Close ${n} tab${n === 1 ? "" : "s"}?`,
        message:
          n === 1
            ? "It has unsaved changes. Close it and they're gone."
            : m === 1
              ? "One of them has unsaved changes. Close it and they're gone."
              : `${m === n ? (n === 2 ? "Both" : "All") : m} of them have unsaved changes. Close them and those changes are gone.`,
        confirmLabel: n === 1 ? "Close" : `Close ${n}`,
        icon: one ? tabSubject(one).icon : "x",
        actionIcon: "x",
        ...(one
          ? { subject: { ...tabSubject(one), meta: "Unsaved changes", mono: false } }
          : { effects: unsaved.map(([, , t]): AskEffect => ["off", tabSubject(t).icon ?? "x", tabSubject(t).name, "loses its unsaved changes"]) }),
        onConfirm: go,
      });
    },

    pinTab(tabId, on) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      patchSession(hit[0], (s) => {
        const tab = s.tabs.find((t) => t.id === tabId);
        if (!tab) return {};
        const rest = s.tabs.filter((t) => t.id !== tabId);
        const at = rest.filter((t) => t.pinned).length;
        const moved = { ...tab, pinned: on || undefined } as Tab;
        return { tabs: [...rest.slice(0, at), moved, ...rest.slice(at)] };
      });
    },

    moveTab(tabId, to) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      patchSession(hit[0], (s) => {
        const from = s.tabs.findIndex((t) => t.id === tabId);
        if (from < 0) return {};
        const tab = s.tabs[from];
        const rest = s.tabs.filter((t) => t.id !== tabId);
        const pins = rest.filter((t) => t.pinned).length;
        const at = tab.pinned ? Math.min(Math.max(to, 0), pins) : Math.min(Math.max(to, pins), rest.length);
        if (at === from) return {};
        return { tabs: [...rest.slice(0, at), tab, ...rest.slice(at)] };
      });
    },

    updateTab(tabId, patch) {
      patchTab(tabId, patch);
    },

    async run(tabId, opts = {}) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      const [connId, s, tab] = hit;
      if (tab.kind !== "query" || s.status !== "open") return;
      const sql = opts.sql ?? tab.sql;
      if (!sql.trim() || tab.run.status === "running") return;
      if (!opts.discard && askDiscard(tabId, () => void get().run(tabId, { ...opts, discard: true }))) return;
      const runId = uid();
      const prev = tab.run;
      patchTab(tabId, { run: { status: "running", runId, startedAt: Date.now(), outcome: prev.outcome, text: sql } });
      const out = await api
        .runQuery({ runId, connId, database: s.database, schema: s.schema, sql, addLimit: true, offset: opts.offset ?? 0, approval: opts.approval, history: !opts.page, label: tab.title })
        .catch(failed);
      const now = sessionOfTab(tabId)?.[2];
      if (!now || now.run.runId !== runId) return;
      if (out.kind === "ask") {
        patchTab(tabId, { run: prev });
        const conn = get().conns.find((c) => c.id === connId);
        // Redis KEYS: SCAN reads the same keys a batch at a time and never holds the server
        const scan = conn?.engine === "redis" && out.ops?.includes("KEYS") ? keysToScan(sql) : null;
        const alt = scan
          ? {
              label: "Use SCAN instead",
              icon: "search" as const,
              run: () => {
                if (sql === tab.sql) get().updateTab(tabId, { sql: scan });
                void get().run(tabId, { ...opts, sql: scan });
              },
            }
          : undefined;
        get().openModal({ kind: "guard", ask: out, connName: conn?.name ?? "", engine: conn?.engine, onApprove: (approval) => void get().run(tabId, { ...opts, approval }), alt });
        return;
      }
      dropEdits(tabId);
      // a new run starts on the first page; a page keeps the columns of the last page that had rows
      patchTab(tabId, { run: { status: "done", runId, outcome: out, sql }, offset: opts.offset ?? 0, ...(opts.page ? {} : { pageCols: undefined }) });
      if (out.kind === "done" && out.ddl) get().refreshTree(connId);
      if (out.kind === "error" && out.lost) patchSession(connId, (s) => ({ tree: {}, columns: {}, ...lostLink(s) }));
      if (out.kind === "done") patchSession(connId, (s) => (s.link && s.link !== "connected" ? { link: "connected", downAt: undefined } : {}));
      if (get().side === "history") void get().loadHistory();
    },

    page(tabId, offset) {
      const t = sessionOfTab(tabId)?.[2];
      if (t?.kind !== "query" || t.run.status !== "done" || !t.run.sql) return Promise.resolve();
      // an empty page has no columns of its own (SQL sends none with no rows, MongoDB has no documents): it keeps these
      const o = t.run.outcome;
      const last = o?.kind === "done" ? o.sets[o.sets.length - 1] : undefined;
      const cols = last ? (last.docs ? docsToSet(last.docs, false).columns : last.columns) : [];
      if (cols.length) patchTab(tabId, { pageCols: cols });
      return get().run(tabId, { sql: t.run.sql, offset: Math.max(0, offset), page: true });
    },

    cancel(tabId) {
      const t = sessionOfTab(tabId)?.[2];
      if (t?.run.status === "running" && t.run.runId) void api.cancelQuery(t.run.runId);
    },

    async readTable(tabId, opts = {}) {
      const hit = sessionOfTab(tabId);
      if (!hit) return;
      const [connId, s, tab] = hit;
      if (tab.kind !== "table" || tab.run.status === "running") return;
      const conn = get().conns.find((c) => c.id === connId);
      if (!conn) return;
      const offset = opts.offset ?? 0;
      if (!opts.discard && askDiscard(tabId, () => void get().readTable(tabId, { ...opts, discard: true }))) return;
      const rowLimit = conn.rowLimit || get().settings.rowLimit || DEFAULT_ROW_LIMIT;
      // the tab's rows per page (MongoDB: also the query bar's Limit), when set, is the page size
      const limit = Number(tab.limit) > 0 ? Number(tab.limit) : rowLimit;
      const mongo = conn.engine === "mongo";
      // Elasticsearch: one page of hits, from and size; the boxes are JSON, read in Rust before anything is sent
      if (isSearch(conn.engine)) {
        const runId = uid();
        const prev = tab.run;
        // past max_result_window (10,000), from and size can't page: with a sort, the next page asks for what comes
        // after the last hit read (search_after), so only Next goes further. Without one, the tab says to add a sort.
        const pages = esPages(tabId, tab, limit);
        const after = offset + limit > ES_WINDOW ? pages.get(offset) : undefined;
        if (offset + limit > ES_WINDOW && !after) {
          const label = conn.engine === "opensearch" ? "OpenSearch" : "Elasticsearch";
          const message = tab.sort?.trim() ? "Page there with Next from the pages before it, so each one knows where the last ended." : `That's index.max_result_window. Add a sort that ends on a field unique to each document, and Capy pages on past it with search_after.`;
          patchTab(tabId, { offset, run: { status: "done", runId, sql: "", outcome: { kind: "error", title: `${label} pages with from and size up to 10,000 documents`, says: null, message, hint: null, lost: false, ms: 0, deep: true } } });
          return;
        }
        patchTab(tabId, { offset, run: { status: "running", runId, startedAt: Date.now(), outcome: prev.outcome, text: `POST ${tab.table}/_search` } });
        const t0 = Date.now();
        const out: RunOutcome = await api
          .esSearch({ id: connId, index: tab.table, query: tab.where, sort: tab.sort, source: tab.project, size: limit, from: offset, after })
          .then((r): RunOutcome => {
            const last = r.hits[r.hits.length - 1] as { sort?: unknown[] } | undefined;
            if (Array.isArray(last?.sort)) pages.set(offset + r.hits.length, last.sort);
            return { kind: "done", sets: [hitsToSet(r.hits)], messages: r.took !== null ? [{ kind: "info", text: `took ${r.took} ms` }] : [], ms: r.ms, limit, affected: null, ddl: false, lastIsQuery: true, server: "" };
          })
          .catch((e): RunOutcome => {
            const msg = errText(e);
            // a box that isn't JSON says which ("The query isn't JSON: …"); the server's own error starts with its status
            const bad = /^The (query|sort|_source) isn't JSON/.test(msg);
            const lost = /^(Could not connect|No answer in time)/.test(msg);
            return { kind: "error", title: bad ? msg.split(":")[0] : lost ? `Lost the connection to ${conn.name}` : "The search did not run", says: bad ? null : msg, message: msg, hint: bad ? `Capy reads it before sending, so nothing was sent to ${conn.name}.` : null, lost, ms: Date.now() - t0 };
          });
        const now = sessionOfTab(tabId)?.[2];
        if (!now || now.run.runId !== runId) return;
        if (out.kind === "error" && out.lost) patchSession(connId, (x) => lostLink(x));
        patchTab(tabId, { run: { status: "done", runId, outcome: out, sql: `POST ${tab.table}/_search` } });
        return;
      }
      // an order kept from before on a column the table no longer has (dropped, renamed) is dropped, not sent
      const want = opts.order === undefined ? tab.order : (opts.order ?? undefined);
      const order = want && tab.info && !tab.info.columns.some((c) => c.name === want.col) ? undefined : want;
      if (order !== tab.order) patchTab(tabId, { order });
      // SQL Server pages with offset … fetch, which needs an order: with no column picked it's the primary key, so
      // a later page waits for the table's info. Only a table without one (or whose info failed) goes in any order.
      let info = tab.info;
      if (conn.engine === "mssql" && offset > 0 && !order && !info) {
        await get().loadTableInfo(tabId);
        const now = sessionOfTab(tabId)?.[2];
        info = now?.kind === "table" ? now.info : undefined;
      }
      const sql = mongo ? `find(${tab.where.trim() || "{}"})` : tableSelect(conn.engine, tab.schema, tab.table, tab.where, limit, offset, order, tableKey(info));
      const runId = uid();
      const prev = tab.run;
      patchTab(tabId, { offset, view: "rows", run: { status: "running", runId, startedAt: Date.now(), outcome: prev.outcome, text: mongo ? `db.${tab.table}.${sql}` : sql } });
      // MongoDB: find on the collection (its "schema" is its database); the boxes are read in Rust before anything is sent
      const out = await (mongo
        ? api.mongoFind({ runId, connId, database: tab.schema, collection: tab.table, filter: tab.where, projection: tab.project ?? "", sort: tab.sort ?? "", skip: offset, limit })
        : api.runQuery({ runId, connId, database: s.database, schema: s.schema, sql, addLimit: false, approval: opts.approval, history: false, label: `${tab.table} · Rows` })
      ).catch(failed);
      const now = sessionOfTab(tabId)?.[2];
      if (!now || now.run.runId !== runId) return;
      if (out.kind === "ask") {
        // the where clause carried a statement that changes data
        patchTab(tabId, { run: prev });
        get().openModal({ kind: "guard", ask: out, connName: conn.name, onApprove: (approval) => void get().readTable(tabId, { offset, approval, discard: true }) });
        return;
      }
      dropEdits(tabId);
      patchTab(tabId, { run: { status: "done", runId, outcome: out, sql } });
    },

    async writeDoc(tabId, cmd, what, approval) {
      const hit = sessionOfTab(tabId);
      if (!hit) return "The tab is gone";
      const [connId, , tab] = hit;
      if (tab.kind !== "table") return "Not a collection";
      const conn = get().conns.find((c) => c.id === connId);
      if (!conn) return "The connection is gone";
      const out = await api.runQuery({ runId: uid(), connId, database: tab.schema, sql: cmd, addLimit: false, approval, history: true, label: `${tab.table} · Save` }).catch(failed);
      if (out.kind === "ask")
        return new Promise((resolve) => {
          let approved = false;
          get().openModal({
            kind: "guard",
            ask: out,
            connName: conn.name,
            write: { ...what, cmd },
            onApprove: (a) => {
              approved = true;
              void get().writeDoc(tabId, cmd, what, a).then(resolve);
            },
          });
          // the ask closes before onApprove runs; closed and not approved is a Cancel: the document stays in edit
          const off = useStore.subscribe((st) => {
            if (st.modal?.kind === "guard") return;
            off();
            setTimeout(() => !approved && resolve(undefined), 0);
          });
        });
      if (out.kind === "error") {
        if (out.lost) patchSession(connId, (s) => ({ tree: {}, columns: {}, ...lostLink(s) }));
        return [out.title, out.message].filter(Boolean).join(". ");
      }
      if (out.kind === "cancelled") return out.timeout ? "Stopped by the statement timeout" : "Cancelled";
      if (get().side === "history") void get().loadHistory();
      // an insert lands where the server puts it, often not on this page: say it happened
      if (/\.insertOne\(/.test(cmd)) get().showToast(out.messages[0]?.text ?? "Inserted 1 document");
      const now = sessionOfTab(tabId)?.[2];
      void get().readTable(tabId, { offset: now?.kind === "table" ? now.offset : 0, discard: true });
      return null;
    },

    async deleteKey(key, cmd, approval) {
      const connId = get().currentId;
      const s = connId ? get().sessions[connId] : undefined;
      const conn = get().conns.find((c) => c.id === connId);
      if (!connId || !s || !conn) return;
      const out = await api.runQuery({ runId: uid(), connId, database: s.database, schema: s.schema, sql: cmd, addLimit: false, approval, history: true, label: `${key} · Delete` }).catch(failed);
      if (out.kind === "ask") {
        get().openModal({
          kind: "guard",
          ask: out,
          connName: conn.name,
          write: { help: `It deletes ${key} from ${conn.name}.`, label: "Delete", cmd },
          onApprove: (a) => void get().deleteKey(key, cmd, a),
        });
        return;
      }
      if (out.kind === "error") {
        if (out.lost) patchSession(connId, (x) => ({ tree: {}, columns: {}, ...lostLink(x) }));
        get().showToast([out.title, out.message].filter(Boolean).join(". "));
        return;
      }
      if (out.kind === "cancelled") return get().showToast(out.timeout ? "Stopped by the statement timeout" : "Cancelled");
      patchSession(connId, (x) => (x.keys ? { keys: { ...x.keys, keys: x.keys.keys.filter((k) => k.key !== key), total: Math.max(0, x.keys.total - 1) } } : {}));
      for (const t of get().sessions[connId]?.tabs ?? []) if (t.kind === "key" && t.key === key) get().closeTab(t.id, true);
      if (get().side === "history") void get().loadHistory();
      get().showToast(`Deleted ${key}`);
    },

    async writeKey(tabId, cmd, what, approval) {
      const hit = sessionOfTab(tabId);
      if (!hit) return "The tab is gone";
      const [connId, s, tab] = hit;
      if (tab.kind !== "key") return "Not a key";
      const conn = get().conns.find((c) => c.id === connId);
      if (!conn) return "The connection is gone";
      const out = await api.runQuery({ runId: uid(), connId, database: s.database, schema: s.schema, sql: cmd, addLimit: false, approval, history: true, label: `${tab.key} · Save` }).catch(failed);
      if (out.kind === "ask")
        return new Promise((resolve) => {
          let approved = false;
          get().openModal({
            kind: "guard",
            ask: out,
            connName: conn.name,
            write: { ...what, cmd },
            onApprove: (a) => {
              approved = true;
              void get().writeKey(tabId, cmd, what, a).then(resolve);
            },
          });
          // the ask closes before onApprove runs; closed and not approved is a Cancel: the edit stays open
          const off = useStore.subscribe((st) => {
            if (st.modal?.kind === "guard") return;
            off();
            setTimeout(() => !approved && resolve(undefined), 0);
          });
        });
      if (out.kind === "error") {
        if (out.lost) patchSession(connId, (x) => ({ tree: {}, columns: {}, ...lostLink(x) }));
        return [out.title, out.message].filter(Boolean).join(". ");
      }
      if (out.kind === "cancelled") return out.timeout ? "Stopped by the statement timeout" : "Cancelled";
      if (get().side === "history") void get().loadHistory();
      await get().readKey(tabId, { page: tab.page, discard: true });
      // the sidebar's timer follows the new TTL
      const now = sessionOfTab(tabId)?.[2];
      const ttlMs = now?.kind === "key" ? now.data?.ttlMs : undefined;
      if (ttlMs !== undefined) patchSession(connId, (x) => (x.keys ? { keys: { ...x.keys, keys: x.keys.keys.map((k) => (k.key === tab.key ? { ...k, ttlMs } : k)) } } : {}));
      return null;
    },

    async loadTableInfo(tabId) {
      const hit = sessionOfTab(tabId);
      if (!hit || hit[2].kind !== "table") return;
      const [connId, s, tab] = hit as [string, Session, TableTab];
      // Elasticsearch: the mapping and the settings, one read each
      if (isSearch(get().conns.find((c) => c.id === connId)?.engine)) {
        try {
          const [mapping, settings] = await Promise.all([api.esIndexInfo(connId, tab.table, "mapping"), api.esIndexInfo(connId, tab.table, "settings")]);
          patchTab(tabId, { esInfo: { mapping, settings } });
        } catch (e) {
          patchTab(tabId, { esInfo: { error: errText(e) } });
        }
        return;
      }
      try {
        const info = await api.tableInfo(connId, s.database, tab.schema, tab.table);
        patchTab(tabId, { info, infoError: undefined });
      } catch (e) {
        patchTab(tabId, { infoError: errText(e) });
      }
    },

    async saveTab(tabId, name, folder) {
      const t = sessionOfTab(tabId)?.[2];
      // ⌘S on a diagram saves its layout
      if (t?.kind === "diagram") return get().saveDiagram(tabId);
      if (!t || t.kind !== "query") return;
      if (!t.savedId && name === undefined) {
        get().openModal({ kind: "saveQuery", tabId });
        return;
      }
      try {
        const q = await api.saveQuery({ id: t.savedId ?? "", name: name ?? t.title, folder: folder ?? t.savedFolder ?? "", sql: t.sql, connId: get().currentId });
        patchTab(tabId, { savedId: q.id, savedFolder: q.folder, savedSql: q.sql, title: q.name });
        void get().loadSaved();
      } catch (e) {
        get().showToast(errText(e));
      }
    },

    // the open connection's history; nothing on Home
    async loadHistory(search) {
      const id = get().currentId;
      if (!id) return set({ history: [] });
      try {
        const history = await api.listHistory(id, search);
        // a switch to another connection while this was loading: that connection's load wins
        if (get().currentId === id) set({ history });
      } catch (e) {
        get().showToast(errText(e));
      }
    },

    async loadSaved() {
      try {
        set({ saved: await api.listSaved() });
      } catch (e) {
        get().showToast(errText(e));
      }
    },
  };
});

useStore.subscribe((st, prev) => {
  if (st.sessions === prev.sessions) return;
  for (const [id, s] of Object.entries(st.sessions)) {
    const before = prev.sessions[id];
    if (!restored.has(id) || (before && s.tabs === before.tabs && s.activeTabId === before.activeTabId && s.diagrams === before.diagrams)) continue;
    clearTimeout(saveTimers.get(id));
    saveTimers.set(id, setTimeout(() => void flushWorkspace(id), WORKSPACE_SAVE_MS));
  }
});

function newQuery(n: number): QueryTab {
  return { id: uid(), kind: "query", title: `Query ${n}`, sql: "", run: { status: "idle" } };
}

/** Redis: each KEYS line as the first SCAN step over the same pattern; null when there is no KEYS to change */
export function keysToScan(text: string): string | null {
  let hit = false;
  const out = text
    .split("\n")
    .map((l) => {
      const m = /^(\s*)KEYS\s+(\S+)\s*$/i.exec(l);
      if (!m) return l;
      hit = true;
      return `${m[1]}SCAN 0 MATCH ${m[2]} COUNT 1000`;
    })
    .join("\n");
  return hit ? out : null;
}

export const isDirty = (t: QueryTab) => (t.savedId ? t.sql !== t.savedSql : t.sql.trim() !== "");

/** The open connection and its session, for components. */
export function useCurrent() {
  const id = useStore((s) => s.currentId);
  const conn = useStore((s) => s.conns.find((c) => c.id === s.currentId));
  const session = useStore((s) => (s.currentId ? s.sessions[s.currentId] : undefined));
  return { id, conn, session };
}

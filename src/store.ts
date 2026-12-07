import { create } from "zustand";
import { api, errText } from "./lib/api";
import { tableKey, tableSelect } from "./lib/sql";
import { caps } from "./lib/caps";
import { editCount } from "./lib/edit";
import { changeCount } from "./lib/alter";
import { docsToSet } from "./lib/bson";
import { forgetPages, isLost, type InfoSource, type RestSpec, type TabUpdate } from "./lib/tabPages";
import { family } from "./lib/engines";
import { parseImport, toConn } from "./lib/connImport";
import { CONN_COLOR_COUNT } from "./lib/connColors";
import { positionsOf, withLinked } from "./lib/diagram";
import { diagramCanSave, diagramKey, diagramLayoutOf, diagramModelOf, diagramViews, mergeDiagram } from "./lib/diagramTab";
import type { Ctx, State } from "./store/types";
import { askGuard, failed, lostLink, lostRunLink, tabSubject, uid } from "./store/kit";
import { flushSoon, flushWorkspace, forgetWritten, readWorkspace, restored } from "./store/workspace";
import { tabActions } from "./store/tabs";
import { writeActions } from "./store/writes";
import { DEFAULT_LEVEL, lostRun, type ColumnsEntry, type Conn, type DiagramTab, type KeyTab, type Link, type QueryTab, type Session, type Settings, type Tab, type TableTab } from "./types";

export type { SettingsSection, SideView, AskTone, AskIcon, AskSubject, AskEffect, AskAlt, Modal, WriteWhat } from "./store/types";
export { uid, isDirty } from "./store/kit";

export const DEFAULT_ROW_LIMIT = 100;

/** Redis: the latest SCAN read per connection; an answer to an older one is dropped */
const scanTokens = new Map<string, string>();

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
    patchSession(hit[0], (s) => ({
      tabs: s.tabs.map((t) => {
        if (t.id !== tabId) return t;
        const next = { ...t, ...patch } as Tab;
        // a run never answers into a folded pane: the results open when one starts, whatever started it. Only a run
        // starting opens them; folding them during a run keeps them folded
        const starts = patch.run?.status === "running" && t.run.status !== "running";
        return starts && next.kind === "query" && next.fold === "results" ? { ...next, fold: undefined } : next;
      }),
    }));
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
  const engineOf = (connId: string) => get().conns.find((c) => c.id === connId)?.engine;
  /** a REST engine's tree, read again into its slot */
  const loadRestTree = (id: string, rest: RestSpec) => {
    if (get().sessions[id]) void rest.tree.load(id, (f) => patchSession(id, f));
  };
  /**
   * The tree, read: Elasticsearch and Qdrant read their own (their server stands in for a schema and has none), Redis
   * SCANs its keys from the start with the pattern it had, SQL and MongoDB read `schemas`.
   * open: a session just opened. back: the connection is back after a run lost it; only what isn't loaded (or what
   * that run cleared) reads again. refresh: everything again, and for SQL and MongoDB the databases and schemas too
   * (one catalog read), so one made or dropped elsewhere shows up.
   */
  const loadTree = (id: string, how: "open" | "back" | "refresh", schemas: string[]) => {
    const s = get().sessions[id];
    if (!s) return;
    const engine = engineOf(id);
    // Elasticsearch (_cat/indices, _data_stream, _alias) and Qdrant (collections, aliases)
    const rest = family(engine).rest;
    if (rest) {
      if (how !== "back" || !rest.tree.loaded(s)) loadRestTree(id, rest);
      return;
    }
    // Redis: the keys are read again from the start, with the same pattern
    if (engine === "redis") {
      if (how !== "back" || !s.keys || s.keys.state === "error") void get().scanKeys({ connId: id });
      return;
    }
    if (how === "back" && Object.keys(s.tree).length) return;
    if (how === "refresh" && s.status === "open")
      void api.openConnection(id, s.database || undefined).then(
        (info) => patchSession(id, () => ({ info })),
        () => {},
      );
    for (const schema of schemas) void get().loadSchema(schema, id);
  };
  /** a read's update, made from the tab as it is when the read lands (each spec keeps what changed meanwhile) */
  const landOnTab = (tabId: string, update: TabUpdate) => {
    const t = sessionOfTab(tabId)?.[2];
    if (t?.kind === "table") patchTab(tabId, update(t));
  };

  /** A table tab's Info, for SQL and MongoDB: the table's columns, keys and indexes (a collection's the same way) */
  const COLUMNS_INFO: InfoSource = {
    read: async (connId, s, tab) => {
      const info = await api.tableInfo(connId, s.database, tab.schema, tab.table);
      return { tab: () => ({ info, infoError: undefined }) };
    },
    failed: (infoError) => () => ({ infoError }),
  };

  /** a tab's own read failed: a lost connection marks the session lost */
  const markLost = (connId: string, e: unknown) => {
    if (isLost(e)) patchSession(connId, (x) => lostLink(x));
  };
  const ctx: Ctx = { get, patchSession, sessionOfTab, pendingIn, dropEdits, engineOf, loadRestTree };
  let toastTimer: ReturnType<typeof setTimeout> | undefined;

  return {
    loaded: false,
    settings: {},
    themePeek: null,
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
    pass: { set: false, touchIdAvailable: false, resetAvailable: false },
    edits: {},
    colEdits: {},
    ...tabActions(ctx),
    ...writeActions(ctx),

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
        api.passphraseStatus().catch(() => ({ set: false, touchIdAvailable: false, resetAvailable: false })),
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

    setThemePeek(id) {
      set({ themePeek: id });
    },

    openModal(m) {
      const prev = get().modal;
      set({ modal: m });
      if (prev !== m && prev?.kind === "guard") prev.onCancel?.();
    },

    approveGuard(a) {
      const m = get().modal;
      if (m?.kind !== "guard") return;
      set({ modal: null });
      m.onApprove(a);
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

    async importClipboard() {
      let text: string;
      try {
        text = await api.readClipboard();
      } catch (e) {
        get().showToast(errText(e));
        return;
      }
      const result = parseImport(text);
      // one connection: straight into the form, filled; two or more (or none): the list, which says so
      if (result.candidates.length === 1) {
        get().openModal({ kind: "connect", imported: { cand: result.candidates[0], label: result.label, unused: result.unused } });
      } else {
        get().openModal({ kind: "import", result });
      }
    },

    async saveImported(cands, colors) {
      const { conns, settings, pass } = get();
      // the level a new connection gets, as the form starts it: Settings' default, Low when that's Strict without a passphrase
      const d = settings.defaultLevel ?? DEFAULT_LEVEL;
      const level = d === "strict" && !pass.set ? "low" : d;
      let saved = 0;
      const errors: string[] = [];
      for (const [i, c] of cands.entries()) {
        if (!c.engine) continue;
        try {
          await api.saveConnection(toConn(c, colors?.[i] ?? ((conns.length + i) % CONN_COLOR_COUNT) + 1, level), c.password || "");
          saved++;
        } catch (e) {
          errors.push(`${c.name}: ${errText(e)}`);
        }
      }
      await get().refreshConns();
      get().showToast(errors.length ? `Saved ${saved} of ${cands.length}. ${errors[0]}` : saved === 1 ? "Saved 1 connection" : `Saved ${saved} connections`);
    },

    async saveConn(c, password, opts = {}) {
      const saved = await api.saveConnection(c, password);
      await get().refreshConns();
      opts.saved?.();
      if (opts.reconnect && get().sessions[saved.id]) void get().reconnect(saved.id);
      else if (opts.open) void get().openConn(saved.id);
      return saved;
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
      forgetWritten(id);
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
      const mongo = engineOf(id) === "mongo";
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
        // the tree's first read: the open schema, Redis's first SCAN, a REST engine's own
        loadTree(id, "open", schema ? [schema] : []);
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
      await flushWorkspace(id, get().sessions[id], get().showToast);
      restored.delete(id);
      await api.closeConnection(id).catch(() => {});
      forgetPages(get().sessions[id]?.tabs.map((t) => t.id) ?? []);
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
      if (link === "connected") loadTree(id, "back", s.schema ? [s.schema] : []);
    },

    async setDatabase(db) {
      const id = get().currentId;
      if (!id) return;
      // what the session names until the pool has switched, put back if it doesn't
      const was = get().sessions[id];
      patchSession(id, () => ({ database: db, tree: {}, columns: {} }));
      try {
        const info = await api.openConnection(id, db);
        const conn = get().conns.find((c) => c.id === id);
        // MySQL and ClickHouse: a database is a schema, so the picked one becomes the open schema too
        const schema = caps(conn?.engine).dbIsSchema ? db : info.defaultSchema;
        patchSession(id, () => ({ info, database: info.database || db, schema, tree: {}, columns: {}, expanded: { [schema]: true, [`${schema}/tables`]: true, [`${schema}/views`]: true } }));
        if (schema) void get().loadSchema(schema, id);
      } catch (e) {
        // the pool is still on the database it had: the session says so again (unless another switch came since)
        if (was) patchSession(id, (x) => (x.database === db ? { database: was.database, schema: was.schema, tree: was.tree, columns: was.columns, expanded: was.expanded } : {}));
        get().showToast(errText(e));
      }
    },

    setSchema(schema) {
      const id = get().currentId;
      if (!id) return;
      patchSession(id, (s) => ({ schema, expanded: { ...s.expanded, [schema]: true, [`${schema}/tables`]: true } }));
      if (!get().sessions[id]?.tree[schema]) void get().loadSchema(schema, id);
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

    setExpanded(path, open) {
      const id = get().currentId;
      if (id) patchSession(id, (x) => ({ expanded: { ...x.expanded, [path]: open } }));
    },

    toggle(path) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const open = !s.expanded[path];
      patchSession(id, (x) => ({ expanded: { ...x.expanded, [path]: open } }));
      if (open && !path.includes("/") && !s.tree[path]) void get().loadSchema(path, id);
    },

    async loadSchema(schema, connId) {
      const id = connId ?? get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      if (!s) return;
      const { database } = s;
      patchSession(id, (x) => ({ tree: { ...x.tree, [schema]: { state: "loading" } } }));
      // an answer for a database the session has left since (setDatabase) is dropped
      const land = (entry: Session["tree"][string]) => patchSession(id, (x) => (x.database === database ? { tree: { ...x.tree, [schema]: entry } } : {}));
      try {
        const data = await api.loadSchema(id, database, schema);
        land({ state: "loaded", data });
      } catch (e) {
        land({ state: "error", error: errText(e) });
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
      loadTree(id, "refresh", open);
    },

    async readTreeRow(connId, name) {
      const s = get().sessions[connId];
      const readRow = family(engineOf(connId)).rest?.tree.readRow;
      if (s && readRow) await readRow(connId, name, s, (f) => patchSession(connId, f)).catch((e) => markLost(connId, e));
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
      if (!s.tree[schema]) void get().loadSchema(schema, id);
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
      const [, s, tab] = hit;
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
        .runQuery({ runId, connId, database: s.database, schema: s.schema, sql, rows: { kind: "console", offset: opts.offset ?? 0 }, approval: opts.approval, history: !opts.page, label: tab.title })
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
        askGuard(get, out, conn?.name ?? "", (approval) => void get().run(tabId, { ...opts, approval }), { engine: conn?.engine, alt });
        return;
      }
      dropEdits(tabId);
      // a new run starts on the first page; a page keeps the columns of the last page that had rows
      patchTab(tabId, { run: { status: "done", runId, outcome: out, sql }, offset: opts.offset ?? 0, ...(opts.page ? {} : { pageCols: undefined }) });
      if (out.kind === "done" && out.ddl) get().refreshTree(connId);
      if (lostRun(out)) patchSession(connId, lostRunLink);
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
      // Elasticsearch, OpenSearch and Qdrant: one page of hits or points (lib/tabPages.ts); the boxes are read in Rust
      // before anything is sent
      const rest = family(conn.engine).rest;
      if (rest) {
        const page = rest.page(tabId, conn, tab, limit, offset, s);
        const runId = uid();
        if ("early" in page) {
          patchTab(tabId, { offset: page.offset, run: { status: "done", runId, sql: "", outcome: page.early } });
          return;
        }
        patchTab(tabId, { offset: page.offset, run: { status: "running", runId, startedAt: Date.now(), outcome: tab.run.outcome, text: page.text } });
        const { outcome, update } = await page.read();
        const now = sessionOfTab(tabId)?.[2];
        if (!now || now.run.runId !== runId) return;
        if (lostRun(outcome)) patchSession(connId, (x) => lostLink(x));
        landOnTab(tabId, (t) => ({ ...update?.(t), run: { status: "done", runId, outcome, sql: page.text } }));
        return;
      }
      // an order kept from before on a column the table no longer has (dropped, renamed) is dropped, not sent
      const want = opts.order === undefined ? tab.order : (opts.order ?? undefined);
      const order = want && tab.info && !tab.info.columns.some((c) => c.name === want.col) ? undefined : want;
      if (order !== tab.order) patchTab(tabId, { order });
      // SQL Server pages with offset … fetch, which needs an order: with no column picked it's the primary key, so
      // a later page waits for the table's info. Only a table without one (or whose info failed) goes in any order.
      let info = tab.info;
      let prev = tab.run;
      if (conn.engine === "mssql" && offset > 0 && !order && !info) {
        await get().loadTableInfo(tabId);
        const now = sessionOfTab(tabId)?.[2];
        // a read that started while the info loaded (a second click) goes on alone; this one stops
        if (now?.kind !== "table" || now.run.status === "running") return;
        info = now.info;
        prev = now.run;
      }
      const sql = mongo ? `find(${tab.where.trim() || "{}"})` : tableSelect(conn.engine, tab.schema, tab.table, tab.where, limit, offset, order, tableKey(info));
      const runId = uid();
      patchTab(tabId, { offset, view: "rows", run: { status: "running", runId, startedAt: Date.now(), outcome: prev.outcome, text: mongo ? `db.${tab.table}.${sql}` : sql } });
      // MongoDB: find on the collection (its "schema" is its database); the boxes are read in Rust before anything is sent
      const out = await (mongo
        ? api.mongoFind({ runId, connId, database: tab.schema, collection: tab.table, filter: tab.where, projection: tab.project ?? "", sort: tab.sort ?? "", skip: offset, limit })
        : api.runQuery({
            runId,
            connId,
            database: s.database,
            schema: s.schema,
            sql,
            // paged by state (Cassandra): the text has no limit, so Rust reads a page of the tab's size at this offset;
            // every other engine's text carries its own
            rows: caps(conn.engine).paging === "state" ? { kind: "page", offset, size: limit } : undefined,
            approval: opts.approval,
            history: false,
            label: `${tab.table} · Rows`,
          })
      ).catch(failed);
      const now = sessionOfTab(tabId)?.[2];
      if (!now || now.run.runId !== runId) return;
      if (out.kind === "ask") {
        // the where clause carried a statement that changes data
        patchTab(tabId, { run: prev });
        askGuard(get, out, conn.name, (approval) => void get().readTable(tabId, { offset, approval, discard: true }));
        return;
      }
      dropEdits(tabId);
      patchTab(tabId, { run: { status: "done", runId, outcome: out, sql } });
    },

    async loadTableInfo(tabId) {
      const hit = sessionOfTab(tabId);
      if (!hit || hit[2].kind !== "table") return;
      const [connId, s, tab] = hit as [string, Session, TableTab];
      const info = family(engineOf(connId)).rest?.info ?? COLUMNS_INFO;
      try {
        const got = await info.read(connId, s, tab);
        if (got.session) patchSession(connId, got.session);
        landOnTab(tabId, got.tab);
      } catch (e) {
        markLost(connId, e);
        landOnTab(tabId, info.failed(errText(e)));
      }
    },

    async tabRead(connId, read) {
      try {
        return await read;
      } catch (e) {
        markLost(connId, e);
        throw e;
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
    flushSoon(id, () => void flushWorkspace(id, useStore.getState().sessions[id], useStore.getState().showToast));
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

/** The open connection and its session, for components. */
export function useCurrent() {
  const id = useStore((s) => s.currentId);
  const conn = useStore((s) => s.conns.find((c) => c.id === s.currentId));
  const session = useStore((s) => (s.currentId ? s.sessions[s.currentId] : undefined));
  return { id, conn, session };
}

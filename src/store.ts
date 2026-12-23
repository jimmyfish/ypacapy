import { create } from "zustand";
import { api, errText } from "./lib/api";
import { caps, dbIsSchema } from "./lib/caps";
import { changeCount } from "./lib/alter";
import { editCount } from "./lib/edit";
import { esHidden } from "./lib/esTab";
import { parseImport } from "./lib/connImport";
import { forgetPages, type RestSpec } from "./lib/tabPages";
import { family } from "./lib/engines";
import type { Ctx, Modal, State } from "./store/types";
import { askDiscardOf, askGuard, docCols, editsIn, failed, isKind, landRun, lostLink, lostRead, lostRunLink, newQuery, rereadSchemas, uid, withoutTabs, withTab } from "./store/kit";
import { droppedTables, sameOrFresh } from "./lib/treeMerge";
import { flushSoon, flushWorkspace, restored } from "./store/workspace";
import { tabActions } from "./store/tabs";
import { writeActions } from "./store/writes";
import { connActions } from "./store/conns";
import { familyReads, forgetInfoReads, tableActions } from "./store/families";
import { redisActions, scanInstead } from "./store/redis";
import { diagramActions } from "./store/diagrams";
import { sizesActions, forgetTableSize } from "./store/sizes";
import { ddlActions, forgetTableDdl } from "./store/ddl";
import { compareActions } from "./store/compare";
import { explainActions } from "./store/explain";
import { lostRun, type ColumnsEntry, type Conn, type QueryTab, type Session, type Settings, type Tab, type TableTab } from "./types";

export type { SettingsSection, SideView, AskTone, AskIcon, AskSubject, AskEffect, AskAlt, Modal, PassKind, StrictAsk, ToastAction, WriteWhat } from "./store/types";
export { uid, isDirty, editsAt } from "./store/kit";

/** each dialog opened gets a new number: Modals keys it by that, so one opened again starts over */
let modalSeq = 0;

/** the dialog on top, or null when none is open */
export const topModal = (s: Pick<State, "modals">): Modal | null => s.modals[s.modals.length - 1]?.m ?? null;

/** a guard's ask closed or replaced without Run (any but `keep`) was not approved: whoever waits on it hears so */
const cancelGuards = (gone: State["modals"], keep?: Modal | null) => {
  for (const { m } of gone) if (m !== keep && m.kind === "guard") m.onCancel?.();
};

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
  const tabOf: Ctx["tabOf"] = (tabId, kind) => {
    const t = sessionOfTab(tabId)?.[2];
    return t && isKind(t, kind) ? t : undefined;
  };
  // a run never answers into a folded pane: the results open when one starts, whatever started it. Only a run
  // starting opens them; folding them during a run keeps them folded
  const opened = (before: Tab, next: Tab): Tab => (next.kind === "query" && next.fold === "results" && next.run.status === "running" && before.run.status !== "running" ? { ...next, fold: undefined } : next);
  const merged = <T extends Tab>(t: T, patch: Partial<T>): T => ({ ...t, ...patch });
  const patchTab: Ctx["patchTab"] = (tabId, kind, patch) => {
    const hit = sessionOfTab(tabId);
    if (!hit || !isKind(hit[2], kind)) return;
    patchSession(hit[0], (s) => ({ tabs: s.tabs.map((t) => (t.id === tabId && isKind(t, kind) ? opened(t, merged(t, patch)) : t)) }));
  };
  const pendingIn = (tabId: string) => editsIn(get().edits, tabId);
  const dropEdits = (tabId: string) => {
    if (!get().edits[tabId]) return;
    set((st) => {
      const edits = { ...st.edits };
      delete edits[tabId];
      return { edits };
    });
  };
  const dropTabs: Ctx["dropTabs"] = (ids, also) => {
    forgetPages(ids);
    forgetInfoReads(ids);
    forgetTableDdl(ids);
    forgetTableSize(ids);
    set((st) => ({ ...withoutTabs(st, ids), ...also?.(st) }));
  };
  /** a new read replaces the rows the changes were made on: ask first */
  const askDiscard = (tabId: string, again: () => void) => askDiscardOf(get, sessionOfTab(tabId), pendingIn(tabId), again);
  const engineOf = (connId: string) => get().conns.find((c) => c.id === connId)?.engine;
  /** how the connection's family reads (families.ts); `reads` is made from ctx below */
  const readsOf = (connId: string) => reads[family(engineOf(connId)).family];
  /** a REST engine's tree, read again into its slot */
  const loadRestTree = (id: string, rest: RestSpec) => {
    if (get().sessions[id]) void rest.tree.load(id, (f) => patchSession(id, f));
  };
  /**
   * The tree, read as the connection's family reads it (families.ts): Elasticsearch and Qdrant read their own, Redis
   * SCANs its keys from the start with the pattern it had, SQL and MongoDB read `schemas` (a loaded one merges). back:
   * SQL and MongoDB read their kept tree again; the others only what isn't loaded.
   */
  const loadTree: Ctx["loadTree"] = (id, how, schemas) => {
    const s = get().sessions[id];
    const { tree } = readsOf(id);
    if (s && !(how === "back" && tree.loaded(s))) tree.load(id, how, schemas);
  };
  /** a tab's own read failed: a lost connection marks the session lost */
  const markLost = (connId: string, e: unknown) => {
    if (lostRead(e)) patchSession(connId, (x) => lostLink(x));
  };
  const ctx: Ctx = {
    get,
    set,
    patchSession,
    sessionOfTab,
    tabOf,
    patchTab,
    pendingIn,
    dropEdits,
    dropTabs,
    askDiscard,
    markLost,
    engineOf,
    loadRestTree,
    readsOf,
    loadTree,
  };
  const reads = familyReads(ctx);
  const schemaReqs = new Map<string, string>();
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  // how long the toast showing lasts, and whether the pointer holds it
  let toastMs = 3500;
  let toastHeld = false;
  const toastTime = () => {
    clearTimeout(toastTimer);
    if (!toastHeld) toastTimer = setTimeout(() => set({ toast: null, toastAction: null }), toastMs);
  };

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
    modals: [],
    toast: null,
    toastAction: null,
    history: [],
    saved: [],
    pass: { set: false, touchIdAvailable: false, resetAvailable: false },
    edits: {},
    colEdits: {},
    ...tabActions(ctx),
    ...writeActions(ctx),
    ...connActions(ctx),
    ...tableActions(ctx),
    ...redisActions(ctx),
    ...diagramActions(ctx),
    ...sizesActions(ctx),
    ...ddlActions(ctx),
    ...compareActions(ctx),
    ...explainActions(ctx),

    setColEdits(tabId, d) {
      set((st) => {
        const colEdits = { ...st.colEdits };
        if (d && changeCount(d)) colEdits[tabId] = d;
        else delete colEdits[tabId];
        return { colEdits };
      });
    },

    setEdits(tabId, setIdx, e) {
      set((st) => {
        const sets = { ...st.edits[tabId] };
        if (e && editCount(e)) sets[setIdx] = e;
        else delete sets[setIdx];
        const edits = { ...st.edits };
        if (Object.keys(sets).length) edits[tabId] = sets;
        else delete edits[tabId];
        return { edits };
      });
    },

    replaceSet(tabId, index, rs) {
      const t = sessionOfTab(tabId)?.[2];
      const run = t?.run;
      if (!t || run?.status !== "done" || run.outcome.kind !== "done" || !run.outcome.sets[index]) return;
      const o = run.outcome;
      patchTab(tabId, t.kind, { run: { ...run, outcome: { ...o, sets: o.sets.map((x, i) => (i === index ? rs : x)) } } });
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
      const gone = get().modals;
      set({ modals: m ? [{ seq: ++modalSeq, m }] : [] });
      cancelGuards(gone, m);
    },

    pushModal(m) {
      set((st) => ({ modals: [...st.modals, { seq: ++modalSeq, m }] }));
    },

    closeModal(seq) {
      const all = get().modals;
      const at = seq === undefined ? all.length - 1 : all.findIndex((x) => x.seq === seq);
      if (at < 0) return;
      set({ modals: all.slice(0, at) });
      cancelGuards(all.slice(at));
    },

    approveGuard(a) {
      const all = get().modals;
      const m = all[all.length - 1]?.m;
      if (m?.kind !== "guard") return;
      set({ modals: all.slice(0, -1) });
      m.onApprove(a);
    },

    showToast(msg, action) {
      // a button in it needs time to be read and reached
      toastMs = action ? 8000 : 3500;
      // one showing in place of another keeps the hold (the pointer is still on it); a new one starts free
      if (!get().toast) toastHeld = false;
      set({ toast: msg, toastAction: action ?? null });
      toastTime();
    },

    holdToast(on) {
      if (toastHeld === on) return;
      toastHeld = on;
      if (on) clearTimeout(toastTimer);
      else if (get().toast) toastTime();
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

    goHome() {
      set({ view: "home" });
    },

    setLink(id, link) {
      const s = get().sessions[id];
      // an opening tab says Connecting until it opens; a failed open shows its own error
      if (s?.status !== "open" || s.link === link) return;
      patchSession(id, (x) => ({ link, downAt: link === "connected" ? undefined : x.downAt ?? Date.now() }));
      // back after a drop: the kept tree reads again and merges, so what changed meanwhile shows up
      if (link === "connected") loadTree(id, "back", rereadSchemas(s.tree, s.schema));
    },

    async setDatabase(db) {
      const id = get().currentId;
      if (!id) return;
      // what the session names until the pool has switched, put back if it doesn't
      const was = get().sessions[id];
      patchSession(id, () => ({ database: db, tree: {}, columns: {} }));
      try {
        const info = await api.openConnection(id, db);
        if (get().sessions[id]?.database !== db) return;
        const conn = get().conns.find((c) => c.id === id);
        // MySQL and ClickHouse: a database is a schema, so the picked one becomes the open schema too
        const schema = dbIsSchema(conn?.engine) ? db : info.defaultSchema;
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
      // lowering from Strict comes with the passphrase or Touch ID (the tabs bar asks first, useLowerLevel); a wrong one
      // goes back to the ask, which stays open with its reason
      try {
        await api.setLevel(id, level, approval);
        await get().refreshConns();
      } catch (e) {
        if (approval) throw e;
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
      if (!id) return false;
      const s = get().sessions[id];
      if (!s) return false;
      const { database } = s;
      const key = `${id}\0${database}\0${schema}`;
      const req = uid();
      schemaReqs.set(key, req);
      // a schema already loaded stays on screen while it reads again
      if (s.tree[schema]?.state !== "loaded") patchSession(id, (x) => ({ tree: { ...x.tree, [schema]: { state: "loading" } } }));
      // the session as the answer lands; one for a database the session has left since (setDatabase), or superseded by
      // a newer read of the same schema, is dropped
      const landing = () => {
        if (schemaReqs.get(key) !== req) return undefined;
        const x = get().sessions[id];
        return x?.database === database ? x : undefined;
      };
      try {
        const fresh = await api.loadSchema(id, database, schema);
        const x = landing();
        if (!x) return true;
        schemaReqs.delete(key);
        const old = x.tree[schema]?.data;
        // nothing changed changes nothing; a change replaces the schema's data, the tree staying on screen
        const data = old ? sameOrFresh(old, fresh) : fresh;
        if (data === old) return true;
        const gone = old ? droppedTables(old, fresh).map((t) => `${schema}.${t}`) : [];
        patchSession(id, (y) => {
          const columns = gone.some((k) => k in y.columns) ? { ...y.columns } : y.columns;
          if (columns !== y.columns) for (const k of gone) delete columns[k];
          return { tree: { ...y.tree, [schema]: { state: "loaded", data } }, columns };
        });
        return true;
      } catch (e) {
        markLost(id, e);
        // a loaded schema keeps what it had
        const x = landing();
        if (x) {
          schemaReqs.delete(key);
          if (x.tree[schema]?.state !== "loaded") patchSession(id, (y) => ({ tree: { ...y.tree, [schema]: { state: "error", error: errText(e) } } }));
        }
        return false;
      }
    },

    loadColumns(schema, table) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const key = `${schema}.${table}`;
      if (s?.status !== "open" || s.columns[key]) return;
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

    /** Refresh button, DDL that ypacapy ran, the column editor: the tree stays on screen while every schema in it reads
     *  again and merges. Autocomplete's columns go (read again as they're asked for), so an outside ALTER shows up. */
    refreshTree(connId) {
      const id = connId ?? get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      if (!s) return;
      const reading = forgetTableDdl(s.tabs.filter((t) => t.kind === "table").map((t) => t.id));
      // a table's DDL read before may be stale too: dropped, so its DDL view reads it again when it shows
      patchSession(id, (x) => ({ columns: {}, tabs: x.tabs.map((t) => (t.kind === "table" && (t.ddl || t.ddlError) ? { ...t, ddl: undefined, ddlError: undefined } : t)) }));
      // one still being read is read again: its view asked once and is waiting
      for (const t of reading) void get().loadTableDdl(t);
      loadTree(id, "refresh", Object.keys(s.tree));
    },

    async quickOpenFetch(connId) {
      const id = connId ?? get().currentId;
      const s = id ? get().sessions[id] : undefined;
      if (!id || s?.status !== "open") return true;
      const loaded = Object.keys(s.tree).filter((k) => s.tree[k].state === "loaded");
      const ok = await Promise.all(loaded.map((schema) => get().loadSchema(schema, id)));
      return ok.every(Boolean);
    },

    async readTreeRow(connId, name) {
      const s = get().sessions[connId];
      const readRow = family(engineOf(connId)).rest?.tree.readRow;
      if (s && readRow) await readRow(connId, name, s, (f) => patchSession(connId, f)).catch((e) => markLost(connId, e));
    },

    setEsHidden(on) {
      const id = get().currentId;
      if (id) patchSession(id, esHidden(on));
    },

    newQueryTab(sql = "", title, saved) {
      const id = get().currentId;
      if (!id) return "";
      const s = get().sessions[id];
      // after the highest "Query n", so restored tabs keep their names unique
      const n = Math.max(0, ...s.tabs.map((t) => (t.kind === "query" ? Number(/^Query (\d+)$/.exec(t.title)?.[1] ?? 0) : 0))) + 1;
      const t: QueryTab = { ...newQuery(n), sql, ...(title ? { title } : {}) };
      if (saved) Object.assign(t, { title: saved.name, savedId: saved.id, savedFolder: saved.folder, savedSql: saved.sql, sql: saved.sql, ...(saved.vars ? { varValues: saved.vars } : {}) });
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
      return t.id;
    },

    keepVars(tabId, values) {
      const t = sessionOfTab(tabId)?.[2];
      if (t?.kind !== "query") return;
      // merged: a statement that uses other names doesn't drop the values of the rest
      const all = { ...t.varValues, ...values };
      const id = t.savedId;
      const vars = id ? Object.fromEntries(Object.entries(all).map(([k, v]) => [k, { value: v.value, asTyped: !!v.asTyped }])) : undefined;
      set((st) => ({
        ...withTab(st, tabId, "query", (tab) => ({ ...tab, varValues: all })),
        ...(id && vars ? { saved: st.saved.map((q) => (q.id === id ? { ...q, vars } : q)) } : {}),
      }));
      if (id && vars) api.saveQueryVars(id, vars).catch((e) => get().showToast(errText(e)));
    },

    openTable(schema, table, opts = {}) {
      const id = get().currentId;
      if (!id) return;
      const s = get().sessions[id];
      const hit = s.tabs.find((t): t is TableTab => t.kind === "table" && t.schema === schema && t.table === table);
      if (hit) {
        const patch: Partial<TableTab> = {
          ...(opts.view ? { view: opts.view } : {}),
          ...(!hit.treeKind && opts.treeKind ? { treeKind: opts.treeKind } : {}),
        };
        patchSession(id, (x) => ({
          activeTabId: hit.id,
          ...(Object.keys(patch).length ? { tabs: x.tabs.map((t) => (t.id === hit.id && isKind(t, "table") ? { ...t, ...patch } : t)) } : {}),
        }));
        const where = opts.where;
        if (where === undefined) return;
        // an FK followed to an open tab: its where, from the first page in the table's own order; the where only
        // changes once its unsaved edits are dropped, so Keep leaves the tab as it was
        const go = () => {
          patchTab(hit.id, "table", { where, offset: 0, order: undefined });
          void get().readTable(hit.id, { discard: true, order: null });
        };
        if (!askDiscard(hit.id, go)) go();
        return;
      }
      // what the tree says it is, where its schema is read: an engine that reads rowids reads them for a table only,
      // so its first page needn't wait for the Info to say
      const treeKind = s.tree[schema]?.data?.tables.find((x) => x.name === table)?.kind ?? opts.treeKind;
      const t: TableTab = { id: uid(), kind: "table", schema, table, ...(treeKind ? { treeKind } : {}), where: opts.where ?? "", offset: 0, view: opts.view ?? "rows", run: { status: "idle" } };
      patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
      // side by side: a page that needs the Info first (families.ts) waits on this same read, never a second one
      // keepView: the first page doesn't take the tab back to its rows, so Show sizes and Show DDL can open it on theirs
      void get().readTable(t.id, { keepView: true });
      void get().loadTableInfo(t.id);
    },

    updateTab(tabId, kind, patch) {
      patchTab(tabId, kind, patch);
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
      const offset = opts.offset ?? 0;
      patchTab(tabId, "query", { run: { status: "running", runId, startedAt: Date.now(), text: sql } });
      const out = await api
        .runQuery({ runId, connId, database: s.database, schema: s.schema, sql, rows: { kind: "console", offset }, approval: opts.approval, history: !opts.page, label: tab.title, strong: tab.strongReads })
        .catch(failed);
      const landed = landRun(ctx, {
        tabId,
        kind: "query",
        runId,
        outcome: out,
        prev,
        sql,
        on: s,
        offset,
        // a new run starts on the first page, its rows per page and kept columns over; a page goes on from the last
        first: !opts.page,
        fresh: !opts.page,
        byState: caps(engineOf(connId)).paging === "state",
        columns: docCols,
        patch: () => ({ offset }),
      });
      if (!landed) return;
      if (out.kind === "ask") {
        const conn = get().conns.find((c) => c.id === connId);
        const alt = scanInstead(conn?.engine, out, sql, (scan) => {
          if (sql === tab.sql) patchTab(tabId, "query", { sql: scan });
          void get().run(tabId, { ...opts, sql: scan });
        });
        askGuard(get, out, conn?.name ?? "", (approval) => void get().run(tabId, { ...opts, approval }), { engine: conn?.engine, alt });
        return;
      }
      if (out.kind === "done" && out.ddl) get().refreshTree(connId);
      if (lostRun(out)) patchSession(connId, lostRunLink);
      if (out.kind === "done") patchSession(connId, (s) => (s.link && s.link !== "connected" ? { link: "connected", downAt: undefined } : {}));
      if (get().side === "history") void get().loadHistory();
    },

    page(tabId, offset) {
      const t = tabOf(tabId, "query");
      if (t?.run.status !== "done" || !t.run.sql) return Promise.resolve();
      // an empty page keeps the columns of the last page that had some: landRun kept them as that page landed
      return get().run(tabId, { sql: t.run.sql, offset: Math.max(0, offset), page: true });
    },

    cancel(tabId) {
      const t = sessionOfTab(tabId)?.[2];
      if (t?.run.status !== "running") return;
      const { runId, startedAt } = t.run;
      void api.cancelQuery(runId);
      // a diagram's catalog read isn't a run Rust can stop (nor is a sizes, DDL or compare read): it ends here, and its answer is
      // dropped when it lands. Nor is a table page waiting for its Info (families.ts; the one run with no text yet): it
      // ends here, and the page isn't read once the Info lands
      const ended = { status: "done" as const, runId, outcome: { kind: "cancelled" as const, ms: Date.now() - startedAt, timeout: false } };
      if (t.kind === "diagram") patchTab(tabId, "diagram", { run: ended });
      else if (t.kind === "sizes") patchTab(tabId, "sizes", { run: ended });
      else if (t.kind === "ddl") patchTab(tabId, "ddl", { run: ended });
      else if (t.kind === "compare") patchTab(tabId, "compare", { run: ended });
      else if (t.kind === "table" && !t.run.text) patchTab(tabId, "table", { run: ended });
    },

    async saveTab(tabId, name, folder) {
      const t = sessionOfTab(tabId)?.[2];
      // ⌘S on a diagram saves its layout
      if (t?.kind === "diagram") return get().saveDiagram(tabId);
      if (t?.kind !== "query") return;
      if (!t.savedId && name === undefined) {
        get().openModal({ kind: "saveQuery", tabId });
        return;
      }
      try {
        const q = await api.saveQuery({ id: t.savedId ?? "", name: name ?? t.title, folder: folder ?? t.savedFolder ?? "", sql: t.sql, connId: get().currentId });
        patchTab(tabId, "query", { savedId: q.id, savedFolder: q.folder, savedSql: q.sql, title: q.name });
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

/** The open connection and its session, for components. */
export function useCurrent() {
  const id = useStore((s) => s.currentId);
  const conn = useStore((s) => s.conns.find((c) => c.id === s.currentId));
  const session = useStore((s) => (s.currentId ? s.sessions[s.currentId] : undefined));
  return { id, conn, session };
}

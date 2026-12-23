import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { api, errText } from "../lib/api";
import { OS } from "../lib/platform";
import { toConn } from "../lib/connImport";
import { CONN_COLOR_COUNT } from "../lib/connColors";
import { newConnLevel } from "../lib/connDefaults";
import type { Link, Session, Tab } from "../types";
import { emptySession, newQuery, rereadSchemas, tabLoss } from "./kit";
import { tabSubject } from "./tabKinds";
import { flushWorkspace, forgetWritten, readWorkspace, restored } from "./workspace";
import { forgetScan } from "./redis";
import type { AskEffect, Ctx, State } from "./types";

/** The toast's button after an export: it opens the file's folder with the file picked out, in this OS's words. */
export const revealLabel = () => (OS === "mac" ? "Show in Finder" : OS === "windows" ? "Show in Explorer" : "Open folder");

/** The saved connections (save, import, export, delete, copy, group, pin) and their sessions (open, close, reconnect). */
export const connActions = ({ get, set, patchSession, readsOf, loadTree, dropTabs }: Ctx): Pick<
  State,
  "saveImported" | "exportConns" | "importConnsFile" | "saveConn" | "refreshConns" | "deleteConn" | "duplicateConn" | "setGroup" | "setPinned" | "openConns" | "openConn" | "closeConns" | "closeConn" | "reconnect"
> => {
  /** a change to the saved connections: a failure is a toast, and the list is read again either way */
  const connOp = async (change: () => Promise<unknown>) => {
    try {
      await change();
    } catch (e) {
      get().showToast(errText(e));
    }
    await get().refreshConns();
  };

  /** connections saved after an edit and reconnected: they open on their (maybe changed) default database, not the
   *  one the session had switched to */
  const freshDb = new Set<string>();
  /** per-connection open generation: incremented on every openConn start and close, so a stale openConn drops its
   *  result and closes any pool it opened after a close */
  const openEpochs = new Map<string, number>();
  const bumpOpen = (id: string) => {
    const next = (openEpochs.get(id) ?? 0) + 1;
    openEpochs.set(id, next);
    return next;
  };

  /** it was open before (it knows its database), also after a Reconnect that failed, whose session has no info */
  const wasOpen = (s: Session | undefined): s is Session => !!(s?.info || s?.database);

  /** initial session stub while a connection is opening or reconnecting */
  const openingStub = (existing: Session | undefined): Session => {
    // a tab opening is Connecting; one that was open before (Reconnect, or a retry after a drop) is Reconnecting
    const link: Link = wasOpen(existing) ? "reconnecting" : "connecting";
    // reconnecting, the tree stays on screen meanwhile: back on the same database it's kept and merged below
    const kept = wasOpen(existing) ? { database: existing.database, tree: existing.tree, expanded: existing.expanded } : {};
    return { ...emptySession(), ...kept, tabs: existing?.tabs ?? [], activeTabId: existing?.activeTabId ?? null, diagrams: existing?.diagrams, link, downAt: existing?.downAt };
  };

  /** runs the async workspace restore + openConnection after the connecting stub is in state */
  const connectSession = async (id: string, existing: Session | undefined, fresh: boolean, epoch: number) => {
    if (!restored.has(id)) {
      const ws = await readWorkspace(id);
      if (openEpochs.get(id) !== epoch) return;
      patchSession(id, (s) => ({ tabs: [...ws.tabs, ...s.tabs], activeTabId: s.activeTabId ?? ws.active, diagrams: { ...ws.diagrams, ...s.diagrams } }));
      restored.add(id);
    }
    void api.touchConnection(id).then(() => get().refreshConns()).catch(() => {});
    const opensConsole = readsOf(id).console;
    try {
      // a session that was open comes back on the database it was switched to (a re-run after it goes there too)
      const info = await api.openConnection(id, wasOpen(existing) && !fresh ? existing.database || undefined : undefined);
      if (openEpochs.get(id) !== epoch) {
        if (!get().sessions[id]) void api.closeConnection(id).catch(() => {});
        return;
      }
      const schema = info.defaultSchema;
      // a reconnect back on the database it had keeps its tree and what's unfolded; a first open or another
      // database starts over
      const same = wasOpen(existing) && info.database === existing.database;
      patchSession(id, (s) => ({
        status: "open",
        error: undefined,
        link: "connected",
        downAt: undefined,
        info,
        database: info.database,
        schema,
        tree: same ? s.tree : {},
        columns: {},
        expanded: same ? s.expanded : schema ? { [schema]: true, [`${schema}/tables`]: true, [`${schema}/views`]: true } : {},
        // MongoDB opens on the empty state: nothing is read until a collection is picked. Redis on its console
        ...(s.tabs.length || !opensConsole
          ? {}
          : (() => {
              const t = newQuery(1);
              return { tabs: [t], activeTabId: t.id };
            })()),
      }));
      // the tree's first read: the open schema, Redis's first SCAN, a REST engine's own. A kept tree reads its
      // schemas again, a loaded one merging
      const s = get().sessions[id];
      loadTree(id, "open", same && s ? rereadSchemas(s.tree, schema) : schema ? [schema] : []);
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
      if (openEpochs.get(id) !== epoch) return;
      patchSession(id, (s) => ({ status: "error", error: errText(e), link: "disconnected", downAt: s.downAt ?? Date.now() }));
    }
  };

  /** the connection's session goes: its pool, everything kept for its tabs (dropTabs: their ids come back when the
   *  workspace is read again, so nothing may wait under them), and its place in the tabs bar */
  const close = async (id: string) => {
    bumpOpen(id);
    // a folder delete (Redis) sends batch after batch until it's stopped: closing the connection stops it
    get().stopDeletePrefix(id);
    await flushWorkspace(id, get().sessions[id], get().showToast);
    restored.delete(id);
    await api.closeConnection(id).catch(() => {});
    const tabIds = get().sessions[id]?.tabs.map((t) => t.id) ?? [];
    forgetScan(id);
    dropTabs(tabIds, (st) => {
      const openIds = st.openIds.filter((x) => x !== id);
      const sessions = { ...st.sessions };
      delete sessions[id];
      const leaving = st.currentId === id;
      return { openIds, sessions, currentId: leaving ? (openIds[openIds.length - 1] ?? null) : st.currentId, view: leaving && !openIds.length ? "home" : st.view };
    });
  };

  return {
    async saveImported(cands, colors, kept) {
      const { conns, settings, pass } = get();
      // the level a new connection gets, as the form starts it
      const level = newConnLevel(settings, pass.set);
      let saved = 0;
      const errors: string[] = [];
      for (const [i, c] of cands.entries()) {
        // a row Review changed saves what the form built (an engine picked there makes an unknown one saveable)
        const k = kept?.[i];
        if (!c.engine && !k) continue;
        try {
          // the clipboard has no SSH secret: only a Review can have typed one
          if (k) await api.saveConnection(k.conn, k.secret ?? "", k.sshSecret ?? null, k.sessionToken ?? null);
          else await api.saveConnection(toConn(c, colors?.[i] ?? ((conns.length + i) % CONN_COLOR_COUNT) + 1, level), c.password || "", null, c.sessionToken ?? null);
          saved++;
        } catch (e) {
          errors.push(`${k?.conn.name ?? c.name}: ${errText(e)}`);
        }
      }
      await get().refreshConns();
      get().showToast(errors.length ? `Saved ${saved} of ${cands.length}. ${errors[0]}` : saved === 1 ? "Saved 1 connection" : `Saved ${saved} connections`);
    },

    exportConns(ids, title) {
      get().openModal({ kind: "exportConns", ids, title });
    },

    async importConnsFile(path) {
      // the filter is a hint: any file can be picked, and one ypacapy can't read opens the dialog saying so
      const f = path ?? (await openDialog({ multiple: false, directory: false, title: "Import connections", filters: [{ name: "ypacapy connections", extensions: ["ypacapy"] }] }).catch(() => null));
      if (typeof f !== "string") return;
      try {
        const read = await api.readConnectionsFile(f);
        get().openModal({ kind: "importConns", path: f, read });
      } catch (e) {
        get().showToast(errText(e));
      }
    },

    async saveConn(c, password, opts = {}) {
      const saved = await api.saveConnection(c, password, opts.sshSecret ?? null, opts.sessionToken ?? null);
      await get().refreshConns();
      opts.saved?.();
      if (opts.reconnect && get().sessions[saved.id]) {
        freshDb.add(saved.id);
        void get().reconnect(saved.id);
      }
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
      // Delete asked first: its tabs go with it, unsaved changes and all
      await get().closeConn(id, true);
      openEpochs.delete(id);
      forgetWritten(id);
      await connOp(async () => {
        await api.saveWorkspace(id, null);
        await api.deleteConnection(id);
      });
    },

    duplicateConn: (id) =>
      connOp(async () => {
        const copy = await api.duplicateConnection(id);
        get().showToast(`Duplicated as ${copy.name}`);
      }),

    setGroup: (ids, group) => connOp(() => api.setGroup(ids, group)),

    setPinned: (id, pinned) => connOp(() => api.setPinned(id, pinned)),

    openConns(ids) {
      if (!ids.length) return;
      const unique = [...new Set(ids)];
      const cur = get().sessions;
      const toOpen: { id: string; existing: Session | undefined; fresh: boolean; epoch: number }[] = [];
      for (const id of unique) {
        const existing = cur[id];
        const fresh = freshDb.delete(id);
        if (existing && existing.status !== "error") continue;
        toOpen.push({ id, existing, fresh, epoch: bumpOpen(id) });
      }
      set((st) => {
        const openIds = [...st.openIds, ...unique.filter((id) => !st.openIds.includes(id))];
        const sessions = toOpen.length ? { ...st.sessions } : st.sessions;
        for (const item of toOpen) sessions[item.id] = openingStub(item.existing);
        return { view: "conn", currentId: ids[0], openIds, sessions };
      });
      for (const item of toOpen) void connectSession(item.id, item.existing, item.fresh, item.epoch);
    },

    async openConn(id, opts = {}) {
      const existing = get().sessions[id];
      const fresh = freshDb.delete(id);
      const shouldOpen = !existing || existing.status === "error" || !!opts.force;
      const epoch = shouldOpen ? bumpOpen(id) : 0;
      set((st) => ({
        view: "conn",
        currentId: id,
        openIds: st.openIds.includes(id) ? st.openIds : [...st.openIds, id],
        ...(shouldOpen ? { sessions: { ...st.sessions, [id]: openingStub(existing) } } : {}),
      }));
      if (shouldOpen) await connectSession(id, existing, fresh, epoch);
    },

    async closeConns(ids, force) {
      if (!ids.length) return true;
      // what goes with a connection's tabs: grid and column edits, a diagram's layout. A query's text doesn't, it's
      // kept with the workspace and comes back when the connection opens again
      const losing = ids.flatMap((id) => {
        const s = get().sessions[id];
        const ctx = { edits: get().edits, colEdits: get().colEdits, diagrams: s?.diagrams };
        return (s?.tabs ?? []).filter((t) => {
          const loss = tabLoss(t, ctx);
          return !!loss && loss.kind !== "query";
        });
      });
      if (!force && losing.length) {
        askClose(ids, losing);
        return false;
      }
      await Promise.all(ids.map(close));
      return true;
    },

    closeConn: (id, force) => get().closeConns([id], force),

    async reconnect(id) {
      // a folder delete (Redis) still running ends here: the reopened session has no Stop for it
      get().stopDeletePrefix(id);
      await api.closeConnection(id).catch(() => {});
      await get().openConn(id, { force: true });
    },
  };

  /** One ask for every tab that loses changes when its connection closes; Close closes them all */
  function askClose(ids: string[], losing: Tab[]) {
    const n = losing.length;
    const name = ids.length === 1 ? (get().conns.find((c) => c.id === ids[0])?.name ?? "the connection") : `${ids.length} connections`;
    // one tab: its card; more: a line each
    const one = n === 1 ? losing[0] : undefined;
    get().openModal({
      kind: "confirm",
      title: `Close ${name}?`,
      message: `${n === 1 ? "A tab on it has" : `${n} tabs on ${ids.length === 1 ? "it" : "them"} have`} unsaved changes. Close ${ids.length === 1 ? "it" : "them"} and they're gone.`,
      confirmLabel: "Close",
      icon: "unplug",
      actionIcon: "x",
      ...(one
        ? { subject: { ...tabSubject(one), meta: "Unsaved changes", mono: false } }
        : { effects: losing.map((t): AskEffect => ["off", tabSubject(t).icon ?? "x", tabSubject(t).name, "loses its unsaved changes"]) }),
      onConfirm: () => void get().closeConns(ids, true),
    });
  }
};

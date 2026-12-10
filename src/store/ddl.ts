import { api, errText } from "../lib/api";
import { caps, isViewKind } from "../lib/caps";
import type { DdlTab } from "../types";
import { failed, isKind, readDone, uid } from "./kit";
import type { Ctx, State } from "./types";

/** DDL from the catalog (T28): a schema's DDL tab (or the whole database's), and a table tab's DDL view. Read on
 *  demand only: when the tab opens, Read again, the Whole database switch, the DDL view showing with none. */
export const ddlActions = ({ get, patchSession, sessionOfTab, tabOf, patchTab, markLost, engineOf }: Ctx): Pick<State, "openDdl" | "readDdl" | "setDdlWhole" | "openTableDdl" | "loadTableDdl"> => ({
  openDdl(schema) {
    const id = get().currentId;
    if (!id) return;
    const s = get().sessions[id];
    const database = s.database;
    // the open one comes forward as it is, on either side of its switch; Read again reads it over
    const hit = s.tabs.find((t) => t.kind === "ddl" && t.database === database && t.schema === schema);
    if (hit) {
      patchSession(id, () => ({ activeTabId: hit.id }));
      return;
    }
    const t: DdlTab = { id: uid(), kind: "ddl", database, schema, whole: false, run: { status: "idle" } };
    patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
    void get().readDdl(t.id);
  },

  async readDdl(tabId) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, , tab] = hit;
    if (!isKind(tab, "ddl")) return;
    // a run like a sizes read: the Task manager shows it, Close or Stop ends it, and a read started since (the switch
    // flipped back) drops this one's answer when it lands
    const runId = uid();
    const t0 = Date.now();
    const text = `DDL of ${tab.whole ? tab.database || tab.schema : tab.schema}`;
    patchTab(tabId, "ddl", { run: { status: "running", runId, startedAt: t0, text } });
    const live = () => {
      const now = tabOf(tabId, "ddl");
      return now?.run.status === "running" && now.run.runId === runId;
    };
    try {
      const data = await api.objectDdl(id, tab.database, tab.schema, tab.whole ? { kind: "database" } : { kind: "schema" });
      if (live()) patchTab(tabId, "ddl", { data, run: { status: "done", runId, outcome: readDone(Date.now() - t0) } });
    } catch (e) {
      markLost(id, e);
      if (live()) patchTab(tabId, "ddl", { run: { status: "done", runId, outcome: failed(e) } });
    }
  },

  setDdlWhole(tabId, whole) {
    const tab = tabOf(tabId, "ddl");
    if (!tab || tab.whole === whole) return;
    // the other side's script isn't kept: the switch reads it
    patchTab(tabId, "ddl", { whole, data: undefined });
    void get().readDdl(tabId);
  },

  openTableDdl(schema, table, treeKind) {
    get().openTable(schema, table);
    const id = get().currentId;
    const s = id ? get().sessions[id] : undefined;
    const tab = s?.tabs.find((t) => t.id === s.activeTabId);
    if (!tab || !isKind(tab, "table")) return;
    // the tree's word on what it is, where openTable found none (its schema unread): the DDL view asks view or table
    patchTab(tab.id, "table", { view: "ddl", ...(!tab.treeKind && treeKind ? { treeKind } : {}) });
  },

  async loadTableDdl(tabId, force) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, s, tab] = hit;
    if (!isKind(tab, "table") || !caps(engineOf(id)).ddl) return;
    if (tab.ddl && !force) return;
    // Read again: the view shows it's reading
    if (force) patchTab(tabId, "table", { ddl: undefined, ddlError: undefined });
    const kind = tab.info?.kind ?? tab.treeKind;
    const name = tab.table;
    try {
      const ddl = await api.objectDdl(id, s.database, tab.schema, kind && isViewKind(engineOf(id), kind) ? { kind: "view", name } : { kind: "table", name });
      patchTab(tabId, "table", { ddl, ddlError: undefined });
    } catch (e) {
      // the Info's own read marks a lost connection; this one only says why on the DDL view
      patchTab(tabId, "table", { ddl: undefined, ddlError: errText(e) });
    }
  },
});

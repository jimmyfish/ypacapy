import { api, errText } from "../lib/api";
import { caps, isViewKind } from "../lib/caps";
import type { DdlTab } from "../types";
import { isKind, runTabTask, uid } from "./kit";
import type { Ctx, State } from "./types";

const tableDdlReqs = new Map<string, string>();

/** Drops any in-flight table DDL reads for `tabIds` (tab closed, or tree refreshed); the tabs that had one. */
export const forgetTableDdl = (tabIds: string[]): string[] => tabIds.filter((id) => tableDdlReqs.delete(id));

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
    await runTabTask(
      { tabOf, patchTab, markLost },
      {
        tabId,
        kind: "ddl",
        connId: id,
        text: `DDL of ${tab.whole ? tab.database || tab.schema : tab.schema}`,
        run: () => api.objectDdl(id, tab.database, tab.schema, tab.whole ? { kind: "database" } : { kind: "schema" }),
        apply: (data) => ({ data }),
      },
    );
  },

  setDdlWhole(tabId, whole) {
    const tab = tabOf(tabId, "ddl");
    if (!tab || tab.whole === whole) return;
    // the other side's script isn't kept: the switch reads it
    patchTab(tabId, "ddl", { whole, data: undefined });
    void get().readDdl(tabId);
  },

  openTableDdl(schema, table, treeKind) {
    get().openTable(schema, table, { view: "ddl", treeKind });
  },

  async loadTableDdl(tabId, force) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, s, tab] = hit;
    if (!isKind(tab, "table") || !caps(engineOf(id)).ddl) return;
    if (tab.ddl && !force) return;
    const req = uid();
    tableDdlReqs.set(tabId, req);
    // Read again: the view shows it's reading
    if (force) patchTab(tabId, "table", { ddl: undefined, ddlError: undefined });
    const kind = tab.info?.kind ?? tab.treeKind;
    const name = tab.table;
    try {
      const ddl = await api.objectDdl(id, s.database, tab.schema, kind && isViewKind(engineOf(id), kind) ? { kind: "view", name } : { kind: "table", name });
      if (tableDdlReqs.get(tabId) !== req) return;
      tableDdlReqs.delete(tabId);
      patchTab(tabId, "table", { ddl, ddlError: undefined });
    } catch (e) {
      if (tableDdlReqs.get(tabId) !== req) return;
      tableDdlReqs.delete(tabId);
      // the Info's own read marks a lost connection; this one only says why on the DDL view
      patchTab(tabId, "table", { ddl: undefined, ddlError: errText(e) });
    }
  },
});

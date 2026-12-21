import { api, errText } from "../lib/api";
import { caps } from "../lib/caps";
import type { SizesTab } from "../types";
import { isKind, runTabTask, uid } from "./kit";
import type { Ctx, State } from "./types";

const tableSizeReqs = new Map<string, string>();

/** Drops any in-flight table size reads for `tabIds` (tab closed). */
export const forgetTableSize = (tabIds: string[]) => {
  for (const id of tabIds) tableSizeReqs.delete(id);
};

/** Sizes on disk, from the catalog only, never a count (T27): a schema's sizes tab, and a table tab's Size view. Read
 *  on demand only: when the tab opens, Read again, a table tab's Info. */
export const sizesActions = ({ get, patchSession, sessionOfTab, tabOf, patchTab, markLost, engineOf }: Ctx): Pick<State, "openSizes" | "readSizes" | "loadTableSize"> => ({
  openSizes(schema) {
    const id = get().currentId;
    if (!id) return;
    const s = get().sessions[id];
    const database = s.database;
    // the open one comes forward as it is; Read again reads it over
    const hit = s.tabs.find((t) => t.kind === "sizes" && t.database === database && t.schema === schema);
    if (hit) {
      patchSession(id, () => ({ activeTabId: hit.id }));
      return;
    }
    const t: SizesTab = { id: uid(), kind: "sizes", database, schema, run: { status: "idle" } };
    patchSession(id, (x) => ({ tabs: [...x.tabs, t], activeTabId: t.id }));
    // the tree's estimates fill the Rows column
    if (!s.tree[schema]) void get().loadSchema(schema, id);
    void get().readSizes(t.id);
  },

  async readSizes(tabId) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, , tab] = hit;
    if (!isKind(tab, "sizes")) return;
    await runTabTask(
      { tabOf, patchTab, markLost },
      {
        tabId,
        kind: "sizes",
        connId: id,
        text: `Sizes of ${tab.schema}`,
        run: () => api.objectSizes(id, tab.database, tab.schema, null),
        apply: (data) => ({ data }),
      },
    );
  },

  async loadTableSize(tabId) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, s, tab] = hit;
    if (!isKind(tab, "table") || caps(engineOf(id)).sizes !== "tables") return;
    // views hold no data, and the catalog reads skip foreign tables: the Size view isn't offered for either
    const kind = tab.info?.kind ?? tab.treeKind;
    if (kind === "view" || kind === "foreign") return;
    const req = uid();
    tableSizeReqs.set(tabId, req);
    try {
      const size = await api.objectSizes(id, s.database, tab.schema, tab.table);
      if (tableSizeReqs.get(tabId) !== req) return;
      tableSizeReqs.delete(tabId);
      patchTab(tabId, "table", { size, sizeError: undefined });
    } catch (e) {
      if (tableSizeReqs.get(tabId) !== req) return;
      tableSizeReqs.delete(tabId);
      // the Info's own read marks a lost connection; this one only says why on the Size view
      patchTab(tabId, "table", { size: undefined, sizeError: errText(e) });
    }
  },
});

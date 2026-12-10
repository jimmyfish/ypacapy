import { api, errText } from "../lib/api";
import { caps } from "../lib/caps";
import type { SizesTab } from "../types";
import { failed, isKind, readDone, uid } from "./kit";
import type { Ctx, State } from "./types";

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
    // a run like a diagram's read: the Task manager shows it, Close or Stop ends it, and a read started since drops
    // this one's answer when it lands
    const runId = uid();
    const t0 = Date.now();
    patchTab(tabId, "sizes", { run: { status: "running", runId, startedAt: t0, text: `Sizes of ${tab.schema}` } });
    const live = () => {
      const now = tabOf(tabId, "sizes");
      return now?.run.status === "running" && now.run.runId === runId;
    };
    try {
      const data = await api.objectSizes(id, tab.database, tab.schema, null);
      if (live()) patchTab(tabId, "sizes", { data, run: { status: "done", runId, outcome: readDone(Date.now() - t0) } });
    } catch (e) {
      markLost(id, e);
      if (live()) patchTab(tabId, "sizes", { run: { status: "done", runId, outcome: failed(e) } });
    }
  },

  async loadTableSize(tabId) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, s, tab] = hit;
    if (!isKind(tab, "table") || caps(engineOf(id)).sizes !== "tables") return;
    // views hold no data, and the catalog reads skip foreign tables: the Size view isn't offered for either
    const kind = tab.info?.kind ?? tab.treeKind;
    if (kind === "view" || kind === "foreign") return;
    try {
      const size = await api.objectSizes(id, s.database, tab.schema, tab.table);
      patchTab(tabId, "table", { size, sizeError: undefined });
    } catch (e) {
      // the Info's own read marks a lost connection; this one only says why on the Size view
      patchTab(tabId, "table", { size: undefined, sizeError: errText(e) });
    }
  },
});

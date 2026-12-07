import { api } from "../lib/api";
import { positionsOf, withLinked } from "../lib/diagram";
import { diagramCanSave, diagramKey, diagramLayoutOf, diagramModelOf, diagramViews, mergeDiagram } from "../lib/diagramTab";
import type { DiagramTab } from "../types";
import { failed, isKind, readDone, uid } from "./kit";
import type { Ctx, State } from "./types";

/** ER diagrams: open one (saved, or the picker), pick its tables, read their catalog, save the layout. */
export const diagramActions = ({ get, patchSession, sessionOfTab, tabOf, patchTab, markLost }: Ctx): Pick<State, "openDiagram" | "pickDiagramTables" | "readDiagram" | "saveDiagram"> => ({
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
          if (!tabOf(t.id, "diagram")?.picking) return;
          const names = get().sessions[id]?.tree[schema]?.data?.tables.map((x) => x.name) ?? [...new Set(links.flat())];
          patchTab(t.id, "diagram", { preset: withLinked(names.includes(origin) ? names : [origin, ...names], [origin], links) });
        })
        .catch(() => {});
  },

  pickDiagramTables(tabId, tables) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [, s, tab] = hit;
    if (!isKind(tab, "diagram")) return;
    if (tables === null) {
      patchTab(tabId, "diagram", { picking: false });
      return;
    }
    const saved = s.diagrams?.[diagramKey(tab)];
    const changedPicks = tables.length !== tab.tables.length || tables.some((n) => !tab.tables.includes(n));
    patchTab(tabId, "diagram", {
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
    if (!hit) return;
    const [id, , tab] = hit;
    if (!isKind(tab, "diagram") || !tab.tables.length) return;
    const have = new Set(opts?.reload ? [] : (tab.data?.tables.filter((t) => t.schema === tab.schema).map((t) => t.name) ?? []));
    const want = tab.tables.filter((n) => !have.has(n));
    if (!want.length) return;
    // a run like a query's: the Task manager shows it and Close or Stop ends it. A read started since (more picks,
    // Refresh) reads what this one would have too, so this one's answer is dropped when it lands
    const runId = uid();
    const t0 = Date.now();
    patchTab(tabId, "diagram", { run: { status: "running", runId, startedAt: t0, text: `${tab.schema}: ${want.join(", ")}` } });
    const live = () => {
      const now = tabOf(tabId, "diagram");
      return now?.run.status === "running" && now.run.runId === runId ? now : undefined;
    };
    try {
      const d = await api.schemaDiagram(id, tab.database, tab.schema, want);
      const now = live();
      if (now) patchTab(tabId, "diagram", { data: opts?.reload ? d : mergeDiagram(now.data, d), run: { status: "done", runId, outcome: readDone(Date.now() - t0) } });
    } catch (e) {
      markLost(id, e);
      if (live()) patchTab(tabId, "diagram", { run: { status: "done", runId, outcome: failed(e) } });
    }
  },

  saveDiagram(tabId, view) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [id, s, tab] = hit;
    if (!isKind(tab, "diagram")) return;
    const key = diagramKey(tab);
    const saved = s.diagrams?.[key];
    const model = diagramModelOf(tab);
    if (!model || !diagramCanSave(tab, saved)) return;
    const positions = Object.fromEntries(positionsOf(diagramLayoutOf(tab, model, saved)));
    const v = view ?? diagramViews.get(tabId)?.current ?? tab.view ?? { x: 0, y: 0, k: 1 };
    patchSession(id, (x) => ({ diagrams: { ...x.diagrams, [key]: { tables: [...tab.tables], positions, view: v, detail: tab.detail, at: Date.now() } } }));
    patchTab(tabId, "diagram", { moves: {}, auto: undefined, baseline: undefined, view: v });
  },
});

import { api, errText } from "../lib/api";
import type { KeyTab, QdFind, QdTab, QueryTab, SavedDiagram, Session, Tab, TableTab } from "../types";
import { uid } from "./kit";

/**
 * Each connection's query tabs (scratchpads and edited saved queries) and its pinned tabs are kept in
 * ypacapy.db and come back when it is opened again, also after a restart. An unpinned table tab is not kept.
 * A table entry has `kind: "table"` and no `sql`, so a build that knows only query tabs skips it.
 */
type KeptQuery = { kind?: "query"; id: string; title: string; sql: string; savedId?: string; savedFolder?: string; savedSql?: string; pinned?: boolean; fold?: QueryTab["fold"]; varValues?: QueryTab["varValues"] };
type KeptTable = { kind: "table"; id: string; schema: string; table: string; treeKind?: TableTab["treeKind"]; where: string; order?: TableTab["order"]; view: TableTab["view"]; pinned?: boolean; project?: string; sort?: string; limit?: string; as?: TableTab["as"]; qd?: QdFind };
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
export const restored = new Set<string>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();
const lastWritten = new Map<string, string>();

function keptQd(qd?: QdTab): QdFind | undefined {
  if (!qd?.find) return undefined;
  const { mode, point, vector, using, threshold, vectors } = qd.find;
  return {
    mode,
    ...(point ? { point } : {}),
    ...(vector ? { vector } : {}),
    ...(using ? { using } : {}),
    ...(threshold ? { threshold } : {}),
    ...(vectors ? { vectors: true } : {}),
  };
}

function readQd(v: unknown): QdTab | undefined {
  if (!v || typeof v !== "object") return undefined;
  const q = v as Partial<QdFind>;
  const mode = q.mode === "similar" || q.mode === "vector" ? q.mode : q.mode === "browse" ? "browse" : null;
  if (!mode) return undefined;
  return {
    find: {
      mode,
      ...(typeof q.point === "string" && q.point ? { point: q.point } : {}),
      ...(typeof q.vector === "string" && q.vector ? { vector: q.vector } : {}),
      ...(typeof q.using === "string" && q.using ? { using: q.using } : {}),
      ...(typeof q.threshold === "string" && q.threshold ? { threshold: q.threshold } : {}),
      ...(q.vectors === true ? { vectors: true } : {}),
    },
  };
}

function workspaceOf(s: Session): string {
  const kept = s.tabs.filter((t) => t.pinned || (t.kind === "query" && (!!t.savedId || t.sql.trim() !== "")));
  const active = kept.find((t) => t.id === s.activeTabId)?.id ?? kept[kept.length - 1]?.id ?? null;
  const w: Workspace = {
    v: 1,
    active,
    tabs: kept.map((t): KeptQuery | KeptTable | KeptKey | null =>
      t.kind === "query"
        ? { id: t.id, title: t.title, sql: t.sql, savedId: t.savedId, savedFolder: t.savedFolder, savedSql: t.savedSql, pinned: t.pinned || undefined, fold: t.fold, varValues: t.varValues }
        : t.kind === "key"
          ? { kind: "key", id: t.id, key: t.key, pattern: t.pattern || undefined, ascending: t.ascending || undefined, as: t.as, pinned: true }
          : t.kind === "table"
            ? { kind: "table", id: t.id, schema: t.schema, table: t.table, treeKind: t.treeKind, where: t.where, order: t.order, view: t.view, pinned: true, project: t.project || undefined, sort: t.sort || undefined, limit: t.limit || undefined, as: t.as === "json" ? "json" : undefined, qd: keptQd(t.qd) }
            : null,
    ).filter((t): t is KeptQuery | KeptTable | KeptKey => t !== null),
    ...(s.diagrams && Object.keys(s.diagrams).length ? { diagrams: s.diagrams } : {}),
  };
  return JSON.stringify(w);
}

/** Writes the connection's kept tabs now, if they changed since the last write; `failed` says why one did not. */
export async function flushWorkspace(id: string, s: Session | undefined, failed: (msg: string) => void): Promise<void> {
  clearTimeout(saveTimers.get(id));
  saveTimers.delete(id);
  if (!s || !restored.has(id)) return;
  const data = workspaceOf(s);
  if (lastWritten.get(id) === data) return;
  lastWritten.set(id, data);
  await api.saveWorkspace(id, data).catch((e) => {
    lastWritten.delete(id);
    failed(`Could not save open tabs: ${errText(e)}`);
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

export async function readWorkspace(id: string): Promise<{ tabs: Tab[]; active: string | null; diagrams: Record<string, SavedDiagram> }> {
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
        const view = t.view === "columns" || t.view === "indexes" || t.view === "size" || t.view === "ddl" ? t.view : "rows";
        const str = (v: unknown) => (typeof v === "string" && v ? { v } : null);
        const qd = readQd(t.qd);
        tabs.push({
          id: t.id || uid(),
          kind: "table",
          schema: t.schema,
          table: t.table,
          ...(typeof t.treeKind === "string" && t.treeKind ? { treeKind: t.treeKind } : {}),
          where: typeof t.where === "string" ? t.where : "",
          ...(t.order && typeof t.order.col === "string" && t.order.col ? { order: { col: t.order.col, ...(t.order.desc ? { desc: true } : {}) } } : {}),
          offset: 0,
          view,
          // MongoDB's query bar
          ...(str(t.project) ? { project: t.project } : {}),
          ...(str(t.sort) ? { sort: t.sort } : {}),
          ...(str(t.limit) ? { limit: t.limit } : {}),
          ...(t.as === "json" ? { as: "json" as const } : {}),
          ...(qd ? { qd } : {}),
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
          // T33: the values the tab's variables were last run with
          ...(t.varValues && typeof t.varValues === "object" ? { varValues: t.varValues } : {}),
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

/** a write after a short pause (WORKSPACE_SAVE_MS), replacing one already waiting */
export function flushSoon(id: string, flush: () => void) {
  clearTimeout(saveTimers.get(id));
  saveTimers.set(id, setTimeout(flush, WORKSPACE_SAVE_MS));
}

/** a connection deleted: what was last written for it goes too */
export const forgetWritten = (id: string) => lastWritten.delete(id);

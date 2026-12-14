import { errText } from "../lib/api";
import { changeCount } from "../lib/alter";
import { docsToSet } from "../lib/bson";
import { diagramChanged, diagramKey } from "../lib/diagramTab";
import { editCount, type Edits } from "../lib/edit";
import { isLost } from "../lib/tabPages";
import { lostRun, type Approval, type Ask, type ColMeta, type DdlTab, type QueryTab, type ResultSet, type RunOutcome, type RunState, type Session, type Tab, type TabKind, type TabOf } from "../types";
import type { AskSubject, Ctx, Modal, State } from "./types";

/** Helpers store.ts and its slices share. */

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const emptySession = (): Session => ({ status: "opening", database: "", schema: "", tree: {}, columns: {}, expanded: {}, tabs: [], activeTabId: null });

export const newQuery = (n: number): QueryTab => ({ id: uid(), kind: "query", title: `Query ${n}`, sql: "", run: { status: "idle" } });

/** A tab of `kind` */
export const isKind = <K extends TabKind>(t: Tab, kind: K): t is TabOf<K> => t.kind === kind;

/** a run that lost the connection: Disconnected, from now unless it already was */
export const lostLink = (s: Session): Partial<Session> => ({ link: "disconnected", downAt: s.downAt ?? Date.now() });

/** a console run or write that lost the connection: Disconnected, and autocomplete's columns cleared. The tree stays on
 *  screen; on the way back it reads again and merges (store.ts setLink) */
export const lostRunLink = (s: Session): Partial<Session> => ({ columns: {}, ...lostLink(s) });

/** The schemas a kept tree reads again after a drop or a reconnect: every one in it but those still reading (a loaded
 *  one merges, a failed one tries again), and `schema` (the open one) when it isn't in it */
export const rereadSchemas = (tree: Session["tree"], schema: string): string[] => {
  const again = Object.keys(tree).filter((k) => tree[k].state !== "loading");
  return schema && !tree[schema] ? [...again, schema] : again;
};

/** The guard asked before a run or write: its ask opens, and approving it runs `again` with the approval. more: the
 *  ask's other parts (a REST engine's words, a second way on, the write ypacapy built, what Cancel does) */
export const askGuard = (get: () => State, ask: Ask, connName: string, again: (a: Approval) => void, more: Omit<Extract<Modal, { kind: "guard" }>, "kind" | "ask" | "connName" | "onApprove"> = {}) =>
  get().openModal({ kind: "guard", ask, connName, onApprove: again, ...more });

/** A new read replaces the rows a tab's `n` grid edits were made on: the ask opens (Discard runs `again`) and this
 *  says true; false when nothing waits. hit: the tab's connection, session and tab */
export function askDiscardOf(get: () => State, hit: [string, Session, Tab] | null, n: number, again: () => void): boolean {
  if (!n) return false;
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
}

/** a call that threw, as a run's error */
export const failed = (e: unknown): RunOutcome => ({ kind: "error", title: "The query did not run", says: null, message: errText(e), hint: null, ms: 0 });

/** a read whose answer is the tab's own data (a key's page, a diagram's catalog): done, nothing in it but its time */
export const readDone = (ms: number): RunOutcome => ({ kind: "done", sets: [], messages: [], ms, limit: null, affected: null, ddl: false, lastIsQuery: false, server: "" });

/** A read failed because the connection is gone: a REST page's PageErr says so, a run's outcome offers Reconnect.
 *  Anything else (a catalog read's words) isn't known to be lost; the heartbeat finds that out. */
export const lostRead = (e: unknown): boolean => isLost(e) || (!!e && typeof e === "object" && "recover" in e && lostRun(e as RunOutcome));

/** a result set's grid edits not yet saved */
export const editsAt = (st: Pick<State, "edits">, tabId: string, setIdx: number): Edits | undefined => st.edits[tabId]?.[setIdx];

/** how many grid edits wait on a tab, over its result sets */
export const editsIn = (edits: State["edits"], tabId: string): number => Object.values(edits[tabId] ?? {}).reduce((n, e) => n + editCount(e), 0);

/** The store's maps kept by tab id beside the tab itself: grid edits and column drafts. What lives on the tab (a
 *  query tab's Reads, the rows per page) leaves with it. */
type TabMaps = Pick<State, "edits" | "colEdits">;

/** The per-tab maps without `ids`: what closing those tabs leaves (store.ts dropTabs sets it). A map that has none
 *  of them is returned as it was, so what reads it doesn't draw again. */
export function withoutTabs(st: TabMaps, ids: string[]): TabMaps {
  const drop = <T,>(m: Record<string, T>): Record<string, T> => {
    if (!ids.some((id) => id in m)) return m;
    const next = { ...m };
    for (const id of ids) delete next[id];
    return next;
  };
  return { edits: drop(st.edits), colEdits: drop(st.colEdits) };
}

/** The sessions with tab `tabId` changed by f, when it is of `kind`; {} when there's no such tab */
export function withTab<K extends TabKind>(st: Pick<State, "sessions">, tabId: string, kind: K, f: (t: TabOf<K>) => TabOf<K>): Partial<State> {
  for (const [id, s] of Object.entries(st.sessions)) {
    const i = s.tabs.findIndex((t) => t.id === tabId);
    if (i < 0) continue;
    const t = s.tabs[i];
    if (!isKind(t, kind)) return {};
    const tabs = [...s.tabs];
    tabs[i] = f(t);
    return { sessions: { ...st.sessions, [id]: { ...s, tabs } } };
  }
  return {};
}

/** A set's columns as the grid shows them: MongoDB's from its documents (lib/bson.ts), any other its own */
export const docCols = (set: ResultSet): ColMeta[] => (set.docs ? docsToSet(set.docs, false).columns : set.columns);

/** The tabs a run lands on: a query tab's console run, a table tab's page */
type LandKind = "query" | "table";

/** A run or page that came back, as landRun puts it on its tab */
export interface Landing<K extends LandKind> {
  tabId: string;
  kind: K;
  runId: string;
  outcome: RunOutcome;
  /** the tab's run before this one started: an ask puts it back */
  prev: RunState;
  /** the text the done run keeps (the select, MongoDB's find(…) without db.collection) */
  sql: string;
  /** where the page starts; first: the rows per page are counted over from here */
  offset: number;
  first: boolean;
  /** a new run, not a page of the last one: the columns kept from the last run's pages go too */
  fresh?: boolean;
  /** paged by state (caps.paging): the rows each page came back with are kept, by its offset */
  byState: boolean;
  /** a set's columns as the grid shows them (docCols, a family's own) */
  columns: (set: ResultSet) => ColMeta[];
  /** what else the tab takes, from the tab as it is when the run lands (each spec keeps what changed meanwhile) */
  patch?: (t: TabOf<K>) => Partial<TabOf<K>>;
}

/**
 * A query tab's run or a table tab's page landing, in one change of the store. false: the tab is gone or a newer run
 * is on it, and nothing lands. An ask puts the run before back (the caller opens the ask). Anything else is done:
 * the tab's unsaved grid edits go (their rows are read over), an empty page keeps the columns of the last page that
 * had some (SQL sends none with no rows, MongoDB has no documents), and paged by state the rows this page came back
 * with are kept beside the pages before it, so the range on screen can add them up where a page comes back short
 * (DynamoDB: its limit counts items read).
 */
export function landRun<K extends LandKind>({ get, set }: Pick<Ctx, "get" | "set">, l: Landing<K>): boolean {
  const now = Object.values(get().sessions)
    .flatMap((s) => s.tabs)
    .find((t) => t.id === l.tabId);
  if (now?.kind !== l.kind || now.run.runId !== l.runId) return false;
  const o = l.outcome;
  if (o.kind === "ask") {
    set((st) => withTab(st, l.tabId, l.kind, (t) => ({ ...t, run: l.prev })));
    return true;
  }
  const last = o.kind === "done" ? o.sets[o.sets.length - 1] : undefined;
  const cols = last ? l.columns(last) : [];
  const run: RunState = { status: "done", runId: l.runId, outcome: o, sql: l.sql };
  set((st) => {
    const { [l.tabId]: _gone, ...edits } = st.edits;
    // paged by state: this page's rows beside the pages before it (a first page starts them over)
    const seen = (t: TabOf<LandKind>) => (o.kind === "done" && l.byState ? { seenRows: { ...(l.first ? {} : t.seenRows), [l.offset]: last?.rows.length ?? 0 } } : {});
    return {
      ...withTab(st, l.tabId, l.kind, (t) => ({ ...t, ...l.patch?.(t), run, ...(cols.length ? { pageCols: cols } : l.fresh ? { pageCols: undefined } : {}), ...seen(t) })),
      edits: l.tabId in st.edits ? edits : st.edits,
    };
  });
  return true;
}

export const isDirty = (t: QueryTab) => (t.savedId ? t.sql !== t.savedSql : t.sql.trim() !== "");

/** A DDL tab's name: its schema's, or its database's when whole (a database with no name of its own: the schema's) */
const ddlName = (t: DdlTab): string => `${(t.whole && t.database) || t.schema} DDL`;

/** A tab's name on its tab and in its asks */
export const tabName = (t: Tab): string =>
  t.kind === "query" ? t.title : t.kind === "key" ? t.key : t.kind === "table" ? t.table : t.kind === "sizes" ? `${t.schema} sizes` : t.kind === "ddl" ? ddlName(t) : t.kind === "compare" ? `Compare ${t.to.schema}` : (t.origin ?? t.schema);

type UnsavedCtx = { edits: State["edits"]; colEdits: State["colEdits"]; diagrams: Session["diagrams"] };

/**
 * What closing the tab loses: a query's text, a diagram's layout, or changes: rows changed in its grid
 * (edits, by tab id) and its column editor's drafts (colEdits), counted. null: nothing.
 */
export type TabLoss = { kind: "query" } | { kind: "diagram" } | { kind: "changes"; rows: number; cols: number };
export function tabLoss(tab: Tab, ctx: UnsavedCtx): TabLoss | null {
  if (tab.kind === "query" && isDirty(tab)) return { kind: "query" };
  if (tab.kind === "diagram" && diagramChanged(tab, ctx.diagrams?.[diagramKey(tab)])) return { kind: "diagram" };
  const rows = editsIn(ctx.edits, tab.id);
  const cols = changeCount(ctx.colEdits[tab.id] ?? []);
  return rows + cols ? { kind: "changes", rows, cols } : null;
}

/** Whether closing the tab loses something (tabLoss). The tabs bar's dot and close both ask this. */
export const tabUnsaved = (tab: Tab, ctx: UnsavedCtx): boolean => tabLoss(tab, ctx) !== null;

/** A tab as an ask shows it: its icon, its name, and where it lives (a query's first line, a saved query's folder) */
export function tabSubject(tab: Tab): AskSubject {
  if (tab.kind === "query") {
    if (tab.savedId) return { icon: "square-code", name: tab.title, meta: `Saved queries${tab.savedFolder ? ` / ${tab.savedFolder}` : ""}` };
    const first = tab.sql.split("\n").map((l) => l.trim()).find(Boolean);
    return { icon: "square-code", name: tab.title, ...(first ? { meta: first, mono: true } : {}) };
  }
  if (tab.kind === "table") return { icon: "table-2", name: tab.schema ? `${tab.schema}.${tab.table}` : tab.table };
  if (tab.kind === "key") return { icon: "key", name: tab.key };
  if (tab.kind === "sizes") return { icon: "hard-drive", name: `${tab.schema} sizes` };
  // nothing unsaved, so no ask names it on its own; the asks' icons have no file-code
  if (tab.kind === "ddl") return { icon: "square-code", name: ddlName(tab) };
  if (tab.kind === "compare") return { icon: "square-code", name: `Compare ${tab.to.schema}` };
  return { icon: "network", name: tab.origin ?? tab.schema };
}

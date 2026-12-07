import { errText } from "../lib/api";
import { changeCount } from "../lib/alter";
import { diagramChanged, diagramKey } from "../lib/diagramTab";
import { editCount, type Edits } from "../lib/edit";
import { isLost } from "../lib/tabPages";
import { lostRun, type Approval, type Ask, type QueryTab, type RunOutcome, type Session, type Tab, type TabKind, type TabOf } from "../types";
import type { AskSubject, Modal, State } from "./types";

/** Helpers store.ts and its slices share. */

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

export const emptySession = (): Session => ({ status: "opening", database: "", schema: "", tree: {}, columns: {}, expanded: {}, tabs: [], activeTabId: null });

export const newQuery = (n: number): QueryTab => ({ id: uid(), kind: "query", title: `Query ${n}`, sql: "", run: { status: "idle" } });

/** A tab of `kind` */
export const isKind = <K extends TabKind>(t: Tab, kind: K): t is TabOf<K> => t.kind === kind;

/** a run that lost the connection: Disconnected, from now unless it already was */
export const lostLink = (s: Session): Partial<Session> => ({ link: "disconnected", downAt: s.downAt ?? Date.now() });

/** a console run or write that lost the connection: Disconnected, and the tree cleared so it reads again on the way back */
export const lostRunLink = (s: Session): Partial<Session> => ({ tree: {}, columns: {}, ...lostLink(s) });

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

export const isDirty = (t: QueryTab) => (t.savedId ? t.sql !== t.savedSql : t.sql.trim() !== "");

/** A tab's name on its tab and in its asks */
export const tabName = (t: Tab): string => (t.kind === "query" ? t.title : t.kind === "key" ? t.key : t.kind === "table" ? t.table : (t.origin ?? t.schema));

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
  return { icon: "network", name: tab.origin ?? tab.schema };
}

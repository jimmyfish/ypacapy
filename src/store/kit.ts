import { errText } from "../lib/api";
import type { QueryTab, RunOutcome, Session, Tab } from "../types";
import type { AskSubject } from "./types";

/** Helpers store.ts and its slices share. */

export const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

/** a run that lost the connection: Disconnected, from now unless it already was */
export const lostLink = (s: Session): Partial<Session> => ({ link: "disconnected", downAt: s.downAt ?? Date.now() });

/** a console run or write that lost the connection: Disconnected, and the tree cleared so it reads again on the way back */
export const lostRunLink = (s: Session): Partial<Session> => ({ tree: {}, columns: {}, ...lostLink(s) });

/** a call that threw, as a run's error */
export const failed = (e: unknown): RunOutcome => ({ kind: "error", title: "The query did not run", says: null, message: errText(e), hint: null, ms: 0 });

export const isDirty = (t: QueryTab) => (t.savedId ? t.sql !== t.savedSql : t.sql.trim() !== "");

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

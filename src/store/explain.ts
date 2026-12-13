import { api, errText } from "../lib/api";
import { lostRun, type ExplainOutcome } from "../types";
import { askGuard, lostRunLink, uid } from "./kit";
import type { Ctx, Modal, State } from "./types";

/** What a rollback doesn't take back, under the amber ask of a write's EXPLAIN ANALYZE */
const UNDO = "Sequences still move on and triggers still fire. The rows it touches stay locked while it runs.";

/** The guard's ask for an ANALYZE, in its words: a write rolled back after is amber with what a rollback leaves; one
 *  that can't roll back (a MyISAM table) runs for real and keeps the guard's own red. Nothing asked about by kind (a
 *  warning alone): the plain ask */
const analyzeAsk = (kinds: string[], sent: string, rolledBack: boolean): Extract<Modal, { kind: "guard" }>["write"] => {
  if (!kinds.length) return undefined;
  const kind = kinds.join(", ");
  return rolledBack
    ? { help: `EXPLAIN ANALYZE runs the ${kind} to time it. ypacapy rolls it back after, so nothing changes.`, cmd: sent, label: "Run and roll back", undo: UNDO }
    : { help: `EXPLAIN ANALYZE runs the ${kind} for real to time it.`, cmd: sent, label: "Run" };
};

/** Explain (T30): a query tab's plan, on its Plan tab. A run of its own (the guard, Cancel, the timeout, history in
 *  Rust), beside the tab's run: Results and Messages stay as the last run left them. */
export const explainActions = ({ get, patchSession, sessionOfTab, tabOf, patchTab }: Ctx): Pick<State, "explain"> => ({
  async explain(tabId, { stmt, analyze, approval }) {
    const hit = sessionOfTab(tabId);
    if (!hit) return;
    const [connId, s, tab] = hit;
    if (tab.kind !== "query" || s.status !== "open" || !stmt.trim() || tab.plan?.status === "running") return;
    const runId = uid();
    const prev = tab.plan;
    const tabSql = tab.sql;
    // the plan never lands in a folded pane: the results open, as a run's do
    patchTab(tabId, "query", { plan: { status: "running", runId, analyze, stmt, tabSql, startedAt: Date.now() }, ...(tab.fold === "results" ? { fold: undefined } : {}) });
    // a plan started since (or the tab gone) drops this one's answer
    const live = () => {
      const now = tabOf(tabId, "query")?.plan;
      return now?.status === "running" && now.runId === runId;
    };
    let res: ExplainOutcome;
    try {
      res = await api.explainQuery({ runId, connId, database: s.database, schema: s.schema, sql: stmt, analyze, approval });
    } catch (e) {
      // nothing to plan (a CREATE, ANALYZE on SQLite, a typed EXPLAIN): Rust says why before anything is sent
      if (live()) patchTab(tabId, "query", { plan: { status: "none", analyze, stmt, tabSql, why: errText(e) } });
      return;
    }
    if (!live()) return;
    const { outcome, sent, rolledBack, form } = res;
    if (outcome.kind === "ask") {
      // the plan before stays on screen while the ask is open, and after a Cancel
      patchTab(tabId, "query", { plan: prev });
      const conn = get().conns.find((c) => c.id === connId);
      askGuard(get, outcome, conn?.name ?? "", (a) => void get().explain(tabId, { stmt, analyze, approval: a }), { engine: conn?.engine, write: analyzeAsk(outcome.kinds, sent, rolledBack) });
      return;
    }
    patchTab(tabId, "query", { plan: { status: "done", runId, analyze, stmt, tabSql, outcome, form, sent, rolledBack } });
    if (lostRun(outcome)) patchSession(connId, lostRunLink);
    if (get().side === "history") void get().loadHistory();
  },
});

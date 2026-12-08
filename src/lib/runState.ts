import type { Engine, RunOutcome, RunState } from "../types";

/** A run's outcome once it's done; an idle or running run has none on screen */
export const outcomeOf = (run: RunState): RunOutcome | undefined => (run.status === "done" ? run.outcome : undefined);

/** The run's id, once one started (a running or a done run) */
export const runIdOf = (run: RunState): string | undefined => (run.status !== "idle" ? run.runId : undefined);

/** A run's time, for a strip's meta; none while nothing ran (or the guard asks) */
export const runMs = (o: RunOutcome | undefined): number | null => (o && "ms" in o ? o.ms : null);

/** A query tab's run that pages: one ypacapy added the row limit to (Next is that run again further on). DynamoDB
 *  pages only when there's a page to go to: a Query that came back whole in one page has no pager and no Refresh. */
export const pagesOn = (o: RunOutcome | undefined, offset: number, engine: Engine | undefined): boolean =>
  o?.kind === "done" && o.limit !== null && o.limit > 0 && (engine !== "dynamodb" || offset > 0 || o.more === true);

/** units as DynamoDB counts them: 12.5, 0.5, 1 (never 12.500000001) */
const units = (n: number) => String(Number(n.toFixed(2)));

/** DynamoDB: the capacity a run consumed, as the results' meta shows it ("12.5 RCU", "1 WCU"); none when it used none */
export const capacityText = (c: { read: number; write: number } | undefined): string[] =>
  !c ? [] : [...(c.read > 0 ? [`${units(c.read)} RCU`] : []), ...(c.write > 0 ? [`${units(c.write)} WCU`] : [])];

/** DynamoDB's capacity in words, for a sentence: "12.5 read units", "1 write unit" */
export const unitWords = (n: number, kind: "read" | "write") => `${units(n)} ${kind} unit${n === 1 ? "" : "s"}`;

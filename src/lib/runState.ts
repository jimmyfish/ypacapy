import type { Engine, RunOutcome, RunState } from "../types";
import { caps } from "./caps";

/** A run's outcome once it's done; an idle or running run has none on screen */
export const outcomeOf = (run: RunState): RunOutcome | undefined => (run.status === "done" ? run.outcome : undefined);

/** The run's id, once one started (a running or a done run) */
export const runIdOf = (run: RunState): string | undefined => (run.status !== "idle" ? run.runId : undefined);

/** A run's time, for a strip's meta; none while nothing ran (or the guard asks) */
export const runMs = (o: RunOutcome | undefined): number | null => (o && "ms" in o ? o.ms : null);

/** A query tab's run that pages: one ypacapy added the row limit to (Next is that run again further on). An engine
 *  whose limit counts the items read (DynamoDB) pages only when there's a page to go to: a Query that came back whole
 *  in one page has no pager and no Refresh. */
export const pagesOn = (o: RunOutcome | undefined, offset: number, engine: Engine | undefined): boolean =>
  o?.kind === "done" && o.limit !== null && o.limit > 0 && (!caps(engine).limitCountsReads || offset > 0 || o.more === true);

/**
 * The rows before a page, for its range: the offset, or, paged by state (Cassandra, DynamoDB), what the pages before
 * it came back with as the store kept them (`seen`, by offset), since such a page can come back short (DynamoDB's
 * limit counts items read, not found). The offset again when one of them isn't known.
 */
export function pageStart(seen: Record<number, number> | undefined, offset: number, limit: number): number {
  if (!limit || !seen) return offset;
  let sum = 0;
  for (let at = 0; at < offset; at += limit) {
    if (seen[at] === undefined) return offset;
    sum += seen[at];
  }
  return sum;
}

// DynamoDB's capacity units, for the meta beside a run (RunKit, a table tab)
export { capacityText } from "./engine/dynamodb";

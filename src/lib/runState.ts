import type { ColMeta, Engine, ResultSet, RunOutcome, RunState } from "../types";
import { caps, limitCountsReads } from "./caps";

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
  o?.kind === "done" && o.limit !== null && o.limit > 0 && (!limitCountsReads(engine) || offset > 0 || o.more === true);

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

/** What a page of rows says of itself: its place, its range, and how a page with none on it shows (pageView) */
export interface PageView {
  /** paged by state (Cassandra, DynamoDB), not by an offset written into the text */
  byState: boolean;
  /** the rows on the page */
  rows: number;
  /** the rows before it (pageStart, by state); its range is before + 1 to before + rows */
  before: number;
  /** a page past the first that came back with no rows: the grid, with the columns of the last page that had rows
   *  (none come with no rows), else `cols`; undefined: not one */
  empty?: ResultSet;
  /** a limit that counts items read (DynamoDB): how many were read to get here, where it's known (a page that came
   *  full: NextToken came back), as "40 read"; null: not known, or not such a limit */
  readHint: string | null;
  /** a limit that counts items read: the page found nothing, though the table goes on (NextToken came back) */
  noMatch: boolean;
}

/**
 * A page of rows, as a query tab's results and a table tab show it: where it starts (by state, from the rows the pages
 * before it came back with: the tab's seenRows), the empty page past the first, and what a limit that counts the items
 * read says of it. limit: the page size (a query tab's: the run's, null when it added none); rows: the rows on the page;
 * cols: the columns an empty page shows when the tab kept none (a table tab's catalog).
 */
export function pageView(
  tab: { offset?: number; seenRows?: Record<number, number>; pageCols?: ColMeta[] },
  o: RunOutcome | undefined,
  page: { engine: Engine | undefined; limit: number | null; rows: number; cols?: ColMeta[] },
): PageView {
  const { engine, limit, rows } = page;
  const offset = tab.offset ?? 0;
  const byState = caps(engine).paging === "state";
  const done = o?.kind === "done";
  const reads = limitCountsReads(engine);
  return {
    byState,
    rows,
    before: byState ? pageStart(tab.seenRows, offset, limit ?? 0) : offset,
    empty: done && limit !== null && offset > 0 && rows === 0 ? { columns: tab.pageCols ?? page.cols ?? [], rows: [], truncated: false } : undefined,
    readHint: reads && limit && done && o.more ? `${offset + limit} read` : null,
    noMatch: reads && done && rows === 0 && o.more === true,
  };
}

/** Whether a query tab reads strongly consistent (DynamoDB): its own pick on the query line, else its connection's
 *  (Options' Reads), else eventually */
export const readsStrong = (tab: { strongReads?: boolean } | undefined, conn: { strongReads?: boolean } | undefined): boolean => tab?.strongReads ?? conn?.strongReads ?? false;

// DynamoDB's capacity units, for the meta beside a run (RunKit, a table tab)
export { capacityText } from "./engine/dynamodb";

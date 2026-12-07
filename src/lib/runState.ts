import type { RunOutcome, RunState } from "../types";

/** A run's outcome once it's done; an idle or running run has none on screen */
export const outcomeOf = (run: RunState): RunOutcome | undefined => (run.status === "done" ? run.outcome : undefined);

/** The run's id, once one started (a running or a done run) */
export const runIdOf = (run: RunState): string | undefined => (run.status !== "idle" ? run.runId : undefined);

/** A run's time, for a strip's meta; none while nothing ran (or the guard asks) */
export const runMs = (o: RunOutcome | undefined): number | null => (o && "ms" in o ? o.ms : null);

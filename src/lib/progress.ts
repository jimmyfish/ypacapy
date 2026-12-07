// A server's read progress while a run is out, by run id: run:progress from Rust (ClickHouse sends it, from the
// progress lines in its HTTP answer; DuckDB its own estimate, polled while a statement runs). Heard from the app's start, so a tab that comes back mid-run still has it.
// Kept apart from the main store: it changes many times a second and only the running line reads it.

import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";

/** rows read, of the rows the server expects to read (the total can grow as more parts turn up), and bytes */
export interface ReadProgress {
  read: number;
  total: number;
  bytes: number;
  /** DuckDB: how much of the statement it estimates is done, 0 to 100 */
  percent?: number;
}

/** runs kept, the latest last: more than can be running at once */
const KEEP = 32;

export const useProgress = create<{ byRun: Record<string, ReadProgress>; put: (runId: string, p: ReadProgress) => void }>()((set) => ({
  byRun: {},
  put: (runId, p) =>
    set((s) => {
      const { [runId]: _, ...rest } = s.byRun;
      const ids = Object.keys(rest);
      for (const id of ids.slice(0, Math.max(0, ids.length + 1 - KEEP))) delete rest[id];
      return { byRun: { ...rest, [runId]: p } };
    }),
}));

/** Starts listening for Rust's progress; returns the stop. */
export function listenProgress(): () => void {
  const off = listen<ReadProgress & { runId: string }>("run:progress", ({ payload: { runId, ...p } }) => useProgress.getState().put(runId, p));
  return () => void off.then((f) => f());
}

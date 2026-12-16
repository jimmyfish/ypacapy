import { create } from "zustand";
import { listen } from "@tauri-apps/api/event";
import type { ConsoleEntry as WireEntry } from "../bindings/ConsoleEntry";

/**
 * Console history: every statement ypacapy sent to a connection, as Rust reports it ("console-entry"): what you
 * typed in a console tab (who "you") and what ypacapy sent on its own (who "app": table reads, saves, the schema
 * tree, columns, autocomplete, the heartbeat). Kept in memory for this run only: quitting always drops it. Each
 * connection keeps its last `cap` entries (Settings > Console history: -1 all of them, 0 none).
 */
export type ConsoleEntry = WireEntry & {
  /** this run's order, unique: the row's key */
  seq: number;
};

/** Settings > Console history > Statements to keep, when it is not set */
export const CONSOLE_KEEP = 1000;
/** a valid keep: -1 (all), 0 (none) or a whole number above 0 */
export const validKeep = (n: number) => Number.isInteger(n) && n >= -1;
let seq = 0;

interface ConsoleLog {
  byConn: Record<string, ConsoleEntry[]>;
  /** how many each connection keeps: Infinity for all, 0 for none */
  cap: number;
  push(e: Omit<ConsoleEntry, "seq">): void;
  clear(connId: string): void;
  /** a new keep from Settings; a lower one drops the oldest entries now */
  setCap(keep: number | undefined): void;
}

const capOf = (keep: number | undefined) => (keep === undefined || !validKeep(keep) ? CONSOLE_KEEP : keep === -1 ? Infinity : keep);
const trim = (list: ConsoleEntry[], cap: number) => (list.length > cap ? list.slice(list.length - cap) : list);

export const useConsoleLog = create<ConsoleLog>()((set) => ({
  byConn: {},
  cap: CONSOLE_KEEP,
  push: (e) =>
    set((s) => {
      if (s.cap === 0) return s;
      const list = s.byConn[e.connId] ?? [];
      const next = list.length >= s.cap ? list.slice(list.length - s.cap + 1) : list.slice();
      next.push({ ...e, seq: ++seq });
      return { byConn: { ...s.byConn, [e.connId]: next } };
    }),
  clear: (connId) => set((s) => ({ byConn: { ...s.byConn, [connId]: [] } })),
  setCap: (keep) =>
    set((s) => {
      const cap = capOf(keep);
      if (cap === s.cap) return s;
      const byConn: Record<string, ConsoleEntry[]> = {};
      for (const [k, v] of Object.entries(s.byConn)) byConn[k] = trim(v, cap);
      return { cap, byConn };
    }),
}));

/** Starts listening for Rust's entries; returns the stop. */
export function listenConsole(): () => void {
  const off = listen<WireEntry>("console-entry", (ev) => useConsoleLog.getState().push(ev.payload));
  return () => void off.then((f) => f());
}

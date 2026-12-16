// Drivers: engines too big to ship in the app, downloaded the first time they're needed (DuckDB, for now). Rust runs
// each one as a program of its own; these are its commands, its progress event and the words its errors come in.
// Pure: no React, no store. The state lives in src/drivers.ts.

import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { Engine } from "../types";

export type DriverName = "duckdb";

/** A driver as Rust finds it on disk */
export interface DriverStatus {
  name: string;
  /** what's there: the driver's id (a hash of its source), the release that built it ("0.1.8"; null for a local
   * build), the engine's own version ("v2.0.1"), bytes on disk, its folder */
  installed: { version: string; release: string | null; duckdb: string; bytes: number; path: string } | null;
  /** another driver is installed, not the one this app needs: the release that built it ("0.1.7"), or "" when it
   * didn't say. null when there's none. Test it against null: "" is outdated too. */
  outdated: string | null;
  /** a dev build runs a local build of the driver (YPACAPY_DUCKDB_DRIVER): nothing to install or remove */
  dev: boolean;
  /** where DuckDB is, or goes when it's installed (a dev build: the local build's path) */
  dir: string;
}

/** driver:progress, while an install runs */
export interface DriverProgress {
  name: string;
  phase: "downloading" | "verifying" | "unpacking";
  read: number;
  total: number | null;
}

export const driverApi = {
  status: (name: DriverName) => invoke<DriverStatus>("driver_status", { name }),
  /** rejects with the reason as text: a network error, BAD_SIGNATURE, CANCELLED, or one already running */
  install: (name: DriverName) => invoke<DriverStatus>("driver_install", { name }),
  cancel: (name: DriverName) => invoke<void>("driver_cancel", { name }),
  /** closes the driver's connections, then deletes it */
  remove: (name: DriverName) => invoke<DriverStatus>("driver_remove", { name }),
};

/** Starts listening for install progress; returns the stop */
export function listenDriverProgress(on: (p: DriverProgress) => void): () => void {
  const off = listen<DriverProgress>("driver:progress", ({ payload }) => on(payload));
  return () => void off.then((f) => f());
}

/** Rust's words, matched exactly */
export const DRIVER_MISSING = "DuckDB isn't installed yet.";
export const DRIVER_OUTDATED = "The DuckDB driver is out of date.";
export const BAD_SIGNATURE = "The download didn't pass the signature check.";
export const CANCELLED = "Cancelled.";

/** What a DuckDB connection's error says about its driver: missing, out of date (installed on sight), or nothing.
 *  Any other engine: nothing */
export function driverNeed(engine: Engine | undefined, text: string | null | undefined): "missing" | "outdated" | null {
  if (engine !== "duckdb") return null;
  const t = (text ?? "").trim();
  return t === DRIVER_MISSING ? "missing" : t === DRIVER_OUTDATED ? "outdated" : null;
}

/** A run's error when the driver quit under it: DuckDB stopped, with Reconnect */
export const driverCrashed = (o: { title: string; message: string }) => o.title === "DuckDB stopped" && o.message.startsWith("The DuckDB driver quit");

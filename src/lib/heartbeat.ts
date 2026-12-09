import type { Conn, Settings } from "../types";
import { addrOf } from "./connSpec";

/** seconds between checks when Settings doesn't say (settings.rs has the same 30) */
export const DEFAULT_HEARTBEAT_EVERY = 30;

/** Settings > Queries > Connection heartbeat: on unless turned off */
export const heartbeatOn = (s: Settings) => s.heartbeat !== false;

/** The heartbeat is on for this connection: its own choice, else Settings. A file (SQLite, DuckDB) is never pinged. */
export const beatOn = (c: Conn | undefined, s: Settings) => !!c && addrOf(c.engine) !== "file" && (c.heartbeat ?? heartbeatOn(s));

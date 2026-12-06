import type { Conn, Settings } from "../types";
import { isFile } from "./caps";

/** Settings > Queries > Connection heartbeat: on unless turned off */
export const heartbeatOn = (s: Settings) => s.heartbeat !== false;

/** The heartbeat is on for this connection: its own choice, else Settings. A file (SQLite, DuckDB) is never pinged. */
export const beatOn = (c: Conn | undefined, s: Settings) => !!c && !isFile(c.engine) && (c.heartbeat ?? heartbeatOn(s));

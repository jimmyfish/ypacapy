import type { Conn, Settings } from "../types";

/** Settings > Queries > Connection heartbeat: on unless turned off */
export const heartbeatOn = (s: Settings) => s.heartbeat !== false;

/** The heartbeat is on for this connection: its own choice, else Settings. SQLite is never pinged. */
export const beatOn = (c: Conn | undefined, s: Settings) => !!c && c.engine !== "sqlite" && (c.heartbeat ?? heartbeatOn(s));

import { DEFAULT_LEVEL, type Conn, type SecurityLevel, type Settings, type TableTab } from "../types";

/** rows a select gets when neither the connection nor Settings says */
export const DEFAULT_ROW_LIMIT = 100;
/** seconds a statement may run when Settings doesn't say */
export const DEFAULT_STATEMENT_TIMEOUT = 30;

/** The level a new connection starts at: Settings' default, Low when that's Strict but no passphrase is set */
export function newConnLevel(settings: Pick<Settings, "defaultLevel">, passSet: boolean): SecurityLevel {
  const d = settings.defaultLevel ?? DEFAULT_LEVEL;
  return d === "strict" && !passSet ? "low" : d;
}

/** The connection's row limit: its own, else Settings', else the default */
export function rowLimitOf(conn: Pick<Conn, "rowLimit"> | undefined, settings: Pick<Settings, "rowLimit">): number {
  return conn?.rowLimit || settings.rowLimit || DEFAULT_ROW_LIMIT;
}

/** A table tab's page size: the tab's own rows per page when set, else the connection's row limit */
export function pageLimit(conn: Pick<Conn, "rowLimit"> | undefined, settings: Pick<Settings, "rowLimit">, tab: Pick<TableTab, "limit">): number {
  return Number(tab.limit) > 0 ? Number(tab.limit) : rowLimitOf(conn, settings);
}

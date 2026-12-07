// Rules the connection form and the clipboard import share: the TLS a connection gets when none is picked, and when
// it has no port.

import type { Engine, TlsMode } from "../types";
import { family } from "./engines";

export interface TlsInputs {
  port?: number;
  srv?: boolean;
  sslCa?: string;
  tlsCert?: string;
}

/** The TLS a connection gets when none is picked. saved: an existing connection being edited.
 *  SQL Server: Encrypt on, as its drivers do since ODBC 18. A REST engine: its own for a new connection; a saved one
 *  without it is off. Redis and Cassandra: off until picked (redis://; a CA file doesn't turn Cassandra's on).
 *  ClickHouse: on for its HTTPS port (8443) or a certificate. MongoDB and the rest: on with an SRV record or a certificate. */
export function tlsDefault(engine: Engine, f: TlsInputs, saved: boolean): TlsMode {
  if (engine === "mssql") return "on";
  const rest = family(engine).rest?.form;
  if (rest) return saved ? "off" : rest.newTls;
  if (engine === "redis" || engine === "cassandra") return "off";
  if (engine === "clickhouse") return f.port === 8443 || f.sslCa || f.tlsCert ? "on" : "off";
  return f.srv || f.sslCa || f.tlsCert ? "on" : "off";
}

/** The port is left out: a MongoDB SRV record, or a SQL Server named instance without a port */
export function portless(engine: Engine, f: { srv?: boolean; instance?: string; port?: number | string }): boolean {
  return (engine === "mongo" && !!f.srv) || (engine === "mssql" && !!f.instance?.trim() && !f.port);
}

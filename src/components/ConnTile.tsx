import "./ConnTile.css";
import type { Conn } from "../types";
import { connColorId } from "../lib/connColors";
import { addrOf } from "../lib/connSpec";
import { HardDrive, Server, ico } from "./Icon";
import { EngineIcon } from "./EngineIcon";

/**
 * voidHTTP's project tile in the connection's colour: a server for PostgreSQL and MySQL, a drive for an SQLite or DuckDB file.
 * `typed` (Home cards) shows the engine's own glyph instead: the PostgreSQL elephant, MySQL dolphin or SQLite feather.
 */
export function ConnTile({ conn, small, typed }: { conn: Pick<Conn, "engine" | "color">; small?: boolean; typed?: boolean }) {
  const n = connColorId(conn.color);
  const Icon = addrOf(conn.engine) === "file" ? HardDrive : Server;
  return (
    <span className={`proj-tile${small ? " proj-tile--sm" : ""}`} style={{ "--fg": `var(--proj-${n}-fg)`, "--bg": `var(--proj-${n}-bg)` } as React.CSSProperties}>
      {typed ? <EngineIcon engine={conn.engine} size={small ? 13 : 22} /> : <Icon {...ico} />}
    </span>
  );
}

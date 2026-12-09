// Each engine's connection, read from its module (lib/engine/<id>.ts): the TLS it gets when none is picked, when it
// has no port, whether it tells the server an application name, where its server is, its address as a URL and as one
// line, the fields it keeps of its own, and the blocks and TLS panel the connection dialog shows for it. The registry
// has a row per engine, so the compiler asks for each. Pure: no React, no store; components/ConnBlocks.tsx draws the
// blocks named here.

import type { Engine, TlsMode } from "../types";
import type { ConnDraft } from "./connDraft";
import type { UrlParts } from "./connUrl";
import { caps } from "./caps";
import { ENGINE_DEFS } from "./engine/registry";
import type { Addr, ConnSpec, DbField, TlsInputs } from "./engine/types";

export type { Addr, ConnBlock, ConnSpec, ConnUrlSpec, DbField, RestForm, TlsInputs, TlsPanel, UrlRead } from "./engine/types";
export { optNum } from "./engine/kit";
export { AWS_REGIONS } from "./engine/dynamodb";

/** An engine's row */
export const connSpec = (e: Engine): ConnSpec => ENGINE_DEFS[e].conn;

/** Where an engine's server is (ConnSpec's addr); undefined: no engine */
export const addrOf = (e: Engine | null | undefined): Addr | undefined => (e ? ENGINE_DEFS[e].conn.addr : undefined);

/** The database field as the fields are: the engine's own label, help and placeholder (dbField) over caps' db and
 *  help.db */
export const dbField = (d: ConnDraft): DbField => ({ label: caps(d.engine).db, help: caps(d.engine).help.db, ...connSpec(d.engine).dbField?.(d) });

/** The TLS a connection gets when none is picked. saved: an existing connection being edited */
export const tlsDefault = (engine: Engine, f: TlsInputs, saved: boolean): TlsMode => connSpec(engine).tlsDefault(f, saved);

/** The port is left out: a MongoDB SRV record, or a SQL Server named instance without a port */
export const portless = (engine: Engine, f: { srv?: boolean; instance?: string; port?: number | string }): boolean => !!connSpec(engine).portless?.(f);

/** The connection as a URL (SQL Server's as a connection string); "" for an engine without one. Never carries the
 *  password. */
export const connUrl = (p: UrlParts): string => connSpec(p.engine).url?.build(p) ?? "";

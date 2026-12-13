/** Supabase: PostgreSQL behind Supabase's poolers. Its three ways in, read from Host and Port, and the schemas Supabase
 *  makes and manages, which the tree folds into one Supabase group under the project's own, and Test's line when it
 *  fails; then the engine itself. */
import type { Conn } from "../../types";
import type { SupabaseWay } from "../../bindings/SupabaseWay";
import type { TestLine } from "../testLine";
import { PG_SQL } from "../dialect";
import { ENGINE_FACTS, facts, PG_TYPES, relational, ROLLS_BACK, SQL, sqlNet, sqlTree } from "./kit";
import type { EngineDef } from "./types";

/** a Supabase pooler host (Supavisor): aws-0-<region>.pooler.supabase.com */
export const isSupabasePooler = (host: string | null | undefined): boolean => /\.pooler\.supabase\.com$/i.test((host ?? "").trim());
/** the direct host db.<project ref>.supabase.co: IPv6 only unless the project has the IPv4 add-on */
export const isSupabaseDirect = (host: string | null | undefined): boolean => /^db\.[a-z0-9]+\.supabase\.co$/i.test((host ?? "").trim());
/** any Supabase host: a pooler or the direct one */
export const isSupabaseHost = (host: string | null | undefined): boolean => isSupabasePooler(host) || isSupabaseDirect(host);

/** The ways in, as Rust names them (Conn::supabase_way, src/bindings/SupabaseWay.ts) */
export type { SupabaseWay };

/** Which way in Host and Port are: the Session pooler (5432 on a pooler host), the Transaction pooler (6543 on it), or
 *  the direct host; null: not a Supabase host */
export function supabaseWay(host: string | null | undefined, port: string | number | null | undefined): SupabaseWay | null {
  if (isSupabasePooler(host)) return String(port ?? "").trim() === "6543" ? "Transaction pooler" : "Session pooler";
  return isSupabaseDirect(host) ? "direct" : null;
}

/** The line under Host for a Supabase connection, by the way in */
export function supabaseHostHelp(host: string | null | undefined, port: string | number | null | undefined): string {
  switch (supabaseWay(host, port)) {
    case "Transaction pooler":
      return "Transaction pooler. ypacapy sends no prepared statements here, and each run can get another server connection, so a SET or a temp table doesn't last to the next run. Port 5432 on the same host is the Session pooler.";
    case "Session pooler":
      return "Session pooler. Works on any network and keeps one server connection per ypacapy connection, like plain PostgreSQL.";
    case "direct":
      return "Direct host. It has only an IPv6 address unless the project has the IPv4 add-on, so many networks can't reach it. The Session pooler works everywhere.";
    default:
      return "Copy the host from the project's Connect button. The Session pooler works on any network.";
  }
}

/** The line under User for a Supabase connection */
export const SUPABASE_USER_HELP = "On a pooler host the user is postgres.<project ref>. The direct host takes plain postgres. Password is the database password, not your Supabase sign-in.";

/** The SSL tab's line for a Supabase connection */
export const SUPABASE_SSL_HELP = "Supabase: Require is enough. For Verify full, download the CA certificate from the project's Database settings and choose it here.";

/** The placeholder Supabase's Connect string carries where the password goes: never a password */
export const SUPABASE_PASSWORD_PLACEHOLDER = "[YOUR-PASSWORD]";

/** The schemas Supabase makes and manages. Only the ones a project has are listed; a schema the person makes is never
 *  one of these, so it stays with public. */
export const SUPABASE_SCHEMAS: readonly string[] = [
  "auth",
  "extensions",
  "graphql",
  "graphql_public",
  "pgbouncer",
  "realtime",
  "storage",
  "vault",
  "supabase_functions",
  "supabase_migrations",
  "net",
  "cron",
  "pgsodium",
  "pgsodium_masks",
  "_realtime",
  "_analytics",
];

/** No route to the host: what a network without IPv6 says of Supabase's direct host (IPv6 only without the add-on) */
const NO_ROUTE = /unreachable|no route to host|os error (51|65)|failed to lookup address|nodename nor servname/i;

/** Supabase's line for a test that failed: the direct host this network can't reach points to the Session pooler, and
 *  a password refused is the database's, not the Supabase sign-in. Anything else shows as it came */
export function supabaseFail(c: Conn, raw: string): TestLine {
  if (isSupabaseDirect(c.host) && NO_ROUTE.test(raw))
    return { kind: "fail", text: `${c.host?.trim()} has only an IPv6 address, and this network can't reach IPv6. Use the Session pooler: copy its string from the project's Connect button and paste it in URL.`, title: raw };
  if (/password authentication failed/i.test(raw)) return { kind: "fail", text: `${raw.trim().replace(/\.?$/, ".")} It's the database password, set under the project's Database settings, not your Supabase sign-in.` };
  return { kind: "fail", text: raw };
}

/** Supabase's port, the Session pooler's and the direct host's */
const PORT = ENGINE_FACTS.supabase.port;

// PostgreSQL behind Supabase poolers: the same driver and SQL; its own name, glyph, defaults and help, and the schemas
// Supabase manages folded in the tree. Its URLs are postgresql:// ones: the host tells it apart
export const supabase: EngineDef = {
  group: "SQL",
  caps: {
    ...SQL, ...facts("supabase"), ddl: "schemas", sizes: "tables", explain: "analyze", stop: { via: "pg_cancel_backend", write: ROLLS_BACK },
    // the Transaction pooler: no session id to cancel by, since the server connection behind it changes, so Stop only
    // closes the connection (db/pools/run.rs)
    stopOn: (c) =>
      supabaseWay(c.host, c.port) === "Transaction pooler"
        ? { line: "Closing the connection: the Transaction pooler can't cancel", write: "The Transaction pooler can't cancel, so ypacapy closes the connection. This write may still finish on the server." }
        : undefined,
    // the query line says which pooler the connection goes through (a SET lasts only on the Session one); nothing for
    // the direct host
    chip: (c) => {
      const way = supabaseWay(c.host, c.port ?? PORT);
      return way && way !== "direct" ? { text: way, title: `${c.host ?? "localhost"}:${c.port ?? PORT}` } : null;
    },
    sql: PG_SQL,
    scope: "schemaPick",
    label: "SB",
    words: "supabase supa postgres postgresql pooler supavisor",
    aliases: ["supabase"],
    drivers: /supabase/,
    dialect: "postgresql",
    says: "Postgres",
    columnTypes: PG_TYPES,
    relational: relational({ matview: "materialized view" }),
    schemaTree: sqlTree({ system: SUPABASE_SCHEMAS, systemGroup: "Schemas Supabase makes and manages: auth, storage, realtime and the rest" }),
    help: { user: SUPABASE_USER_HELP },
  },
  // Require, as Supabase asks; the database is postgres; the line under Host says which way in Host and Port are, and
  // the SSL tab what Supabase needs. A postgresql:// URL on a Supabase host is its own, and any while it's picked
  conn: {
    ...sqlNet("pg"),
    read: { sniff: (host) => isSupabaseHost(host), picks: "last" },
    appName: true,
    sslMode: ENGINE_FACTS.supabase.defaultSsl,
    picked: (d) => ({ ...(d.sslMode === "prefer" ? { sslMode: ENGINE_FACTS.supabase.defaultSsl } : {}), ...(d.database.trim() ? {} : { database: "postgres" }) }),
    placeholder: { host: "aws-0-<region>.pooler.supabase.com", user: "postgres.<project ref>" },
    dbField: () => ({ placeholder: "postgres" }),
    blocks: { host: "supabaseHost" },
    test: { fail: supabaseFail },
    tlsPanel: { kind: "sslMode", note: SUPABASE_SSL_HELP },
  },
  alter: "pg",
  color: "var(--tag-emerald)",
  /** an electric eel */
  glyph: "<path d=\"M1.6 12.6C3.4 14.4 5.2 9.6 7.6 10C9.8 10.4 10.4 7.8 11.6 6.8\" style=\"stroke:light-dark(#1f9d62, #3ecf8e)\" stroke-width=\"2.4\" stroke-linecap=\"round\"/><ellipse cx=\"12.9\" cy=\"5.7\" rx=\"2.6\" ry=\"2.1\" transform=\"rotate(-28 12.9 5.7)\" style=\"fill:light-dark(#1f9d62, #3ecf8e)\"/><circle cx=\"13.7\" cy=\"5\" r=\"0.6\" style=\"fill:light-dark(#ffffff, #0f2a1e)\"/><path d=\"M8.8 1.4L7.4 3.6H9.2L7.8 5.8\" style=\"stroke:light-dark(#1f9d62, #3ecf8e)\" stroke-width=\"1\" stroke-linecap=\"round\" stroke-linejoin=\"round\"/>",
};

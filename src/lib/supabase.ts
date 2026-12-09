/** Supabase: PostgreSQL behind Supabase's poolers. Its three ways in, read from Host and Port, and the schemas Supabase
 *  makes and manages, which the tree folds into one Supabase group under the project's own, and Test's line when it
 *  fails. */
import type { Conn } from "../types";
import type { TestLine } from "./testLine";

/** a Supabase pooler host (Supavisor): aws-0-<region>.pooler.supabase.com */
export const isSupabasePooler = (host: string | null | undefined): boolean => /\.pooler\.supabase\.com$/i.test((host ?? "").trim());
/** the direct host db.<project ref>.supabase.co: IPv6 only unless the project has the IPv4 add-on */
export const isSupabaseDirect = (host: string | null | undefined): boolean => /^db\.[a-z0-9]+\.supabase\.co$/i.test((host ?? "").trim());
/** any Supabase host: a pooler or the direct one */
export const isSupabaseHost = (host: string | null | undefined): boolean => isSupabasePooler(host) || isSupabaseDirect(host);

export type SupabaseWay = "Session pooler" | "Transaction pooler" | "direct";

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

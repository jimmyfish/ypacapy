// SQL Server over TDS: its connection string (ADO.NET's, and JDBC's URL), Encrypt, a named instance, T-SQL
import type { TlsMode } from "../../types";
import type { ParsedUrl, UrlParts } from "../connUrl";
import { TSQL } from "../dialect";
import { dec, ENGINE_FACTS, facts, genUrl, login, optStr, portAfterHost, portDb, relational, schemeAlt, SQL, sqlTree } from "./kit";
import type { EngineDef } from "./types";

const SCHEMES = ["sqlserver", "mssql"];
const PORT = ENGINE_FACTS.mssql.port;

/** SQL Server's Encrypt: off still encrypts the sign-in, as SQL Server's own clients do */
const MS_ENCRYPT: [TlsMode, string][] = [["off", "Off, only the sign-in is encrypted"], ["on", "On"], ["insecure", "On, without checking the certificate"]];

/** SQL Server: an ADO.NET connection string; a named instance goes after a backslash, a port after a comma */
function adoString(p: UrlParts): string {
  const inst = p.instance?.trim();
  const server = `Server=tcp:${p.host}${inst ? `\\${inst}` : ""}${p.port ? `,${p.port}` : ""}`;
  return [server, p.database && `Database=${p.database}`, p.user && `User Id=${p.user}`, `Encrypt=${p.tlsMode === "off" ? "False" : "True"}`, p.tlsMode === "insecure" && "TrustServerCertificate=True", p.readIntent && "ApplicationIntent=ReadOnly"]
    .filter(Boolean)
    .join(";");
}

/** key=value;… with a Server, Data Source, Address or Addr key: SQL Server's connection string */
export const ADO_SERVER = /(^|;)\s*(server|data source|address|addr)\s*=/i;

/** SQL Server, JDBC's way: sqlserver://host[\instance][:port];databaseName=x;user=…;password=… */
export const MSSQL_JDBC = new RegExp(String.raw`^(?:${schemeAlt(SCHEMES)}):\/\/([^;/:\\@]*)(?:\\([^;:/]*))?(?::(\d+))?\/?(?:;(.*))?$`, "i");
/** sqlserver://user:password@host:port/database */
const GEN = genUrl(SCHEMES);
/** SQL Server's connection string with a port after the server (Server=host,1433) */
const ADO_PORT = new RegExp(ADO_SERVER.source + String.raw`[^;]*,\s*\d+`, ADO_SERVER.flags);

/** Whether its string wrote the port: after a JDBC URL's host or instance, after a connection string's server, else
 *  after a URL's host */
function mssqlPortWritten(url: string, hier: boolean): boolean {
  // JDBC's way (sqlserver://host[\instance][:port];…): the port is the one after the host or instance
  const ss = MSSQL_JDBC.exec(url);
  if (ss) return !!ss[3];
  return hier ? portAfterHost(url) : ADO_PORT.test(url);
}

/** SQL Server's connection string read back: Server (or Data Source) as host\instance,port, and the keys ypacapy has fields for */
function parseAdo(t: string): ParsedUrl {
  const kv: Record<string, string> = {};
  for (const part of t.split(";")) {
    const i = part.indexOf("=");
    if (i > 0) kv[part.slice(0, i).trim().toLowerCase()] = part.slice(i + 1).trim().replace(/^\{(.*)\}$/, "$1");
  }
  const sv = (kv.server || kv["data source"] || kv.address || kv.addr || "").replace(/^tcp:/i, "").match(/^([^\\,]*)(?:\\([^,]*))?(?:,(\d+))?$/) ?? [];
  const enc = (kv.encrypt || "true").toLowerCase();
  const trust = ["true", "yes"].includes((kv.trustservercertificate || "").toLowerCase());
  return {
    engine: "mssql",
    host: sv[1] || "",
    instance: sv[2] || "",
    port: sv[3] || (sv[2] ? "" : String(PORT)),
    database: kv.database || kv["initial catalog"] || "",
    user: kv["user id"] || kv.uid || kv.user || "",
    password: kv.password ?? kv.pwd,
    tlsMode: ["false", "no", "optional"].includes(enc) ? "off" : trust ? "insecure" : "on",
    readIntent: (kv.applicationintent || "").toLowerCase() === "readonly",
  };
}

/** JDBC's URL, a sqlserver:// URL, or the connection string (one that isn't another scheme's URL) */
function parseMssql(t: string): ParsedUrl | null {
  // JDBC's way: read as the connection string it says
  const ss = MSSQL_JDBC.exec(t);
  if (ss) {
    const props = (ss[4] ?? "").split(";").filter((p) => p.includes("=")).map((kv) => {
      const i = kv.indexOf("=");
      const k = kv.slice(0, i).trim().toLowerCase();
      const val = kv.slice(i + 1);
      return k === "databasename" || k === "database" ? `Database=${val}` : k === "user" || k === "username" ? `User Id=${val}` : `${kv.slice(0, i)}=${val}`;
    });
    return parseAdo([`Server=${ss[1]}${ss[2] ? `\\${ss[2]}` : ""}${ss[3] ? `,${ss[3]}` : ""}`, ...props].join(";"));
  }
  const gen = GEN.exec(t);
  if (gen) return { engine: "mssql", ...login(gen, 2), host: gen[4], port: gen[5] || String(PORT), database: dec(gen[6]) };
  // key=value;key=value with a Server or Data Source key: SQL Server's connection string
  if (!/^[a-z][a-z0-9+.-]*:/i.test(t) && ADO_SERVER.test(t)) return parseAdo(t);
  return null;
}

export const mssql: EngineDef = {
  group: "SQL",
  caps: {
    ...SQL, ...facts("mssql"), ddl: "schemas", sizes: "tables", stop: { via: "an attention signal", write: "Stopping rolls back the statement it's on. Batches before it stay done." },
    label: "MS",
    words: "sql server sqlserver mssql microsoft azure t-sql tsql",
    aliases: ["mssql", "sqlserver"],
    drivers: /sqlsrv|mssql|sqlserver|tedious/,
    schemes: SCHEMES,
    schemaTree: sqlTree({ words: { objects: "tables, views, procedures and functions", names: "table, view, procedure and function names" } }),
    dialect: "transactsql",
    sql: TSQL,
    lang: "T-SQL",
    tlsTab: "TLS",
    help: {
      password: "User and Password are a SQL Server login. Windows and Microsoft Entra sign-in aren't in yet.",
      db: "Empty opens the login's default database, usually master. Switch databases from the query line.",
    },
    columnTypes: ["tinyint", "smallint", "int", "bigint", "decimal(12,2)", "float", "bit", "nvarchar(255)", "nvarchar(max)", "varchar(255)", "char(3)", "date", "time", "datetime2", "datetimeoffset", "uniqueidentifier", "varbinary(max)"],
    relational: relational({ defaultSchema: "dbo" }),
    queries: ["Row limit", "Added as top to a select that has no top or offset of its own", "Statement timeout", "0 lets a statement run as long as it takes. A timeout stops it the way Cancel does", "Keeps idle connections open with select 1"],
    closed: "SQL Server didn't answer the attention signal within 5 s, so ypacapy closed the query's connection. Anything the statement wrote is rolled back.",
  },
  // SQL Server: Encrypt on, as its drivers do since ODBC 18
  conn: {
    addr: "net",
    tlsDefault: () => "on",
    portless: (f) => !!f.instance?.trim() && !f.port,
    appName: true,
    read: { parse: parseMssql, portWritten: mssqlPortWritten },
    url: { word: "connection string", build: adoString, fields: (p) => ({ instance: p.instance ?? "", tls: p.tlsMode ?? "on", readIntent: !!p.readIntent }) },
    // `host\instance` when a named instance stands where the port would (SQL Server Browser gives it)
    noPort: (c) => (c.instance?.trim() && !c.port ? `${c.host || "localhost"}\\${c.instance.trim()}` : null),
    tail: portDb,
    draft: (seed) => ({ instance: seed.instance ?? "", readIntent: !!seed.readIntent }),
    // TLS written even when on: the dialog reads a missing one as on
    own: (d, tls) => ({ instance: optStr(d.instance), tls, readIntent: d.readIntent || undefined }),
    blocks: { host: "instance", advanced: "readIntent" },
    tlsPanel: {
      kind: "tls",
      label: "Encrypt",
      choices: MS_ENCRYPT,
      help: "Azure SQL needs On. A server with its own self-signed certificate needs its CA file, or the last choice.",
      ca: "~/certs/sqlserver-ca.pem",
      caOff: (t) => t !== "on",
    },
  },
  alter: "mssql",
  color: "var(--tag-alizarin)",
  /** a database cylinder with a slash */
  glyph: "<g transform=\"translate(8 8) scale(1.45) translate(-8.3 -4.6)\"><path d=\"M5 2.8V7C5 7.7 6.3 8.3 8 8.3C9.7 8.3 11 7.7 11 7V2.8\" style=\"fill:light-dark(#b52e31, #e5484d)\"/><ellipse cx=\"8\" cy=\"2.8\" rx=\"3\" ry=\"1.2\" style=\"fill:light-dark(#d9474b, #ff6b6f)\"/><path d=\"M6.5 6.8L9.5 4.3\" style=\"stroke:light-dark(#ffffff, #2a1011)\" stroke-width=\"1\" stroke-linecap=\"round\"/></g>",
};

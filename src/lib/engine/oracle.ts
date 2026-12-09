/** Oracle: its connection strings (Easy Connect, a TNS descriptor, JDBC's thin URL), the connection dialog's words,
 *  the schemas Oracle makes and maintains, which the tree folds into one Oracle group under the user's own, its query
 *  line's words, Test's line for ORA-12514, and its SQL dialect: table pages, rowids and literals for grid edits; then
 *  the engine itself. Pure: no React, no store. */
import type { Conn } from "../../types";
import type { TestLine } from "../testLine";
import { kindOf } from "../cells";
import { sqlDialect } from "../dialect";
import { optStr, portDb, ROLLS_BACK, SQL } from "./kit";
import type { EngineDef } from "./types";

/** The schemas Oracle makes and maintains (ORACLE_MAINTAINED = 'Y' in dba_users), 12c to 26ai. Only the ones a
 *  database has are listed; a user the person makes is never one of these. */
export const ORACLE_SCHEMAS: readonly string[] = [
  "SYS",
  "SYSTEM",
  "ANONYMOUS",
  "APPQOSSYS",
  "AUDSYS",
  "BAASSYS",
  "CTXSYS",
  "DBSFWUSER",
  "DBSNMP",
  "DGPDB_INT",
  "DIP",
  "DVF",
  "DVSYS",
  "GGSHAREDCAP",
  "GGSYS",
  "GSMADMIN_INTERNAL",
  "GSMCATUSER",
  "GSMROOTUSER",
  "GSMUSER",
  "LBACSYS",
  "MDDATA",
  "MDSYS",
  "OJVMSYS",
  "OLAPSYS",
  "ORACLE_OCM",
  "ORDDATA",
  "ORDPLUGINS",
  "ORDSYS",
  "OUTLN",
  "REMOTE_SCHEDULER_AGENT",
  "SI_INFORMTN_SCHEMA",
  "SPATIAL_CSW_ADMIN_USR",
  "SPATIAL_WFS_ADMIN_USR",
  "SYS$UMF",
  "SYSBACKUP",
  "SYSDG",
  "SYSKM",
  "SYSRAC",
  "VECSYS",
  "WMSYS",
  "XDB",
  "XS$NULL",
];

/** The line under Password */
export const ORACLE_PASSWORD_HELP = "User and Password are an Oracle user. The tree opens on that user's own schema.";

/** The line under the database field: a service name, or a SID */
export const ORACLE_SERVICE_HELP = "Like ERPPDB1 or FREEPDB1: SERVICE_NAME in tnsnames.ora. On 12c and later each pluggable database has its own.";
export const ORACLE_SID_HELP = "For an older database that has no service name. A pluggable database (12c and later) is reached by service name.";

/** The connection string's line: URL only, the fields, and a pasted descriptor */
export const ORACLE_URL_ONLY_HELP = "An Easy Connect string (host:port/service) or a whole TNS descriptor, (DESCRIPTION=…). The password goes in the field above it.";
export const ORACLE_DESCRIPTOR_HELP = "ypacapy connects with this descriptor as written, so its retry and security settings stay. Host, Port and the service above are read from it.";

/** The TLS tab's line */
export const ORACLE_TLS_HELP = "On talks TCPS, usually on port 2484. The certificate is always checked: for a private CA, give its file. Autonomous Database takes it without a wallet when its TLS setting allows. Wallet files aren't in yet.";

/** Advanced › Sign in as */
export const ORACLE_PRIV_HELP = "SYSDBA and SYSOPER work only for a user granted them. They can change anything in the database, so give the connection a Security level on Options.";

/** Oracle's listener ports: plain TCP, and TCPS */
export const ORACLE_PORTS = ["1521", "2484"] as const;

/** a whole TNS descriptor: (DESCRIPTION=…) */
export const isDescriptor = (v: string | null | undefined): boolean => /^\(\s*DESCRIPTION\s*=/i.test((v ?? "").trim());

/** The fields as a connection string: Easy Connect ([tcps://]host[:port]/service), or, for a SID (which Easy Connect
 *  can't say), a TNS descriptor */
export function oracleConnString(p: { host: string; port: string; database: string; sid?: boolean; tls?: boolean }): string {
  if (p.sid) return `(DESCRIPTION=(ADDRESS=(PROTOCOL=${p.tls ? "TCPS" : "TCP"})(HOST=${p.host})(PORT=${p.port || ORACLE_PORTS[p.tls ? 1 : 0]}))(CONNECT_DATA=(SID=${p.database})))`;
  return `${p.tls ? "tcps://" : ""}${p.host}${p.port ? `:${p.port}` : ""}/${p.database}`;
}

export interface OracleParts {
  host: string;
  port: string;
  /** the string wrote its port (else port is the default for its protocol) */
  explicitPort: boolean;
  /** the service name, or the SID when sid */
  database: string;
  sid: boolean;
  /** TCPS */
  tls: boolean;
  /** the descriptor as pasted, when it was one: used as written to connect */
  descriptor?: string;
  user?: string;
  password?: string;
}

/** a descriptor's first value for a key: (HOST=x) */
const kv = (d: string, k: string) => new RegExp(String.raw`\(\s*${k}\s*=\s*([^()]*?)\s*\)`, "i").exec(d)?.[1] ?? "";

/** Easy Connect: [tcp(s)://|//]host[:port]/service[:server][/instance][?params] */
const EASY = /^(?:(tcps?):\/\/|\/\/)?(\[[^\]]+\]|[^:/\s@?]+)(?::(\d+))?\/([^:/?\s]+)(?::[a-z]+)?(?:\/[^?\s]*)?(?:\?.*)?$/i;
/** JDBC's old SID form: host:port:SID */
const HOST_PORT_SID = /^(\[[^\]]+\]|[^:/\s@?]+):(\d+):([^:/?\s]+)$/i;
/** oracle://user:password@host:port/name?service_name=…, as SQLAlchemy and others write it */
const ORACLE_URL = /^oracle:\/\/(?:([^@/:]*)(?::([^@]*))?@)?(\[[^\]]+\]|[^:/?]*)(?::(\d+))?(?:\/([^?]*))?(?:\?(.*))?$/i;

const dec = (s?: string) => {
  try {
    return decodeURIComponent(s ?? "");
  } catch {
    return s ?? "";
  }
};

/**
 * Reads an Oracle connection string back: a TNS descriptor, Easy Connect, JDBC's thin URL (oracle:thin:[user/pass]@…,
 * with jdbc: already gone), host:port:SID after it, or an oracle:// URL. `picked`: Oracle is the engine picked, so a
 * bare host:port/service reads as Easy Connect; otherwise only a string that can't be anything else does. Null when
 * it isn't one.
 */
export function parseOracle(raw: string, picked: boolean): OracleParts | null {
  let v = raw.trim();
  let user: string | undefined;
  let password: string | undefined;
  // JDBC's thin driver: oracle:thin:[user[/password]]@<the rest>
  const thin = /^oracle:thin:(?:([^/@]*)(?:\/([^@]*))?)?@(.*)$/is.exec(v);
  if (thin) {
    user = thin[1] || undefined;
    password = thin[2];
    v = thin[3].trim();
    const hps = HOST_PORT_SID.exec(v);
    if (hps) return { host: hps[1], port: hps[2], explicitPort: true, database: hps[3], sid: true, tls: false, user, password };
  }
  // another engine's URL (postgresql://, mysql://): never Oracle's
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(v) && !/^(tcps?|oracle):\/\//i.test(v)) return null;
  if (isDescriptor(v)) {
    const sid = kv(v, "SID");
    const tls = /^tcps$/i.test(kv(v, "PROTOCOL"));
    const port = kv(v, "PORT");
    return { host: kv(v, "HOST"), port: port || ORACLE_PORTS[tls ? 1 : 0], explicitPort: !!port, database: sid || kv(v, "SERVICE_NAME"), sid: !!sid, tls, descriptor: v, user, password };
  }
  const url = ORACLE_URL.exec(v);
  if (url) {
    const q = new URLSearchParams(url[6] ?? "");
    const sidQ = q.get("sid");
    return {
      host: url[3],
      port: url[4] || ORACLE_PORTS[0],
      explicitPort: !!url[4],
      database: q.get("service_name") ?? sidQ ?? dec(url[5]).replace(/\/+$/, ""),
      sid: !q.get("service_name") && !!sidQ,
      tls: false,
      user: url[1] === undefined ? undefined : dec(url[1]),
      password: url[2] === undefined ? undefined : dec(url[2]),
    };
  }
  // sqlplus's user[/password]@ in front of Easy Connect
  if (!thin) {
    const login = /^([^/@\s():]+)(?:\/([^@\s]*))?@(.+)$/.exec(v);
    if (login && (picked || /^(tcps?:\/\/|\/\/)/i.test(login[3]))) {
      user = login[1];
      password = login[2];
      v = login[3];
    }
  }
  const ez = EASY.exec(v);
  if (ez && (picked || thin || !!ez[1] || v.startsWith("//"))) {
    const tls = (ez[1] ?? "").toLowerCase() === "tcps";
    return { host: ez[2], port: ez[3] || ORACLE_PORTS[tls ? 1 : 0], explicitPort: !!ez[3], database: ez[4], sid: false, tls, user, password };
  }
  return null;
}

/** ORA-12514: the listener doesn't know the service. On an older database the name may be a SID */
export const ORA_12514 = /\bORA-12514\b/;

/** What Test says for ORA-12514 by service name: what happened, and that a SID connects by SID */
export const ora12514Line = (host: string, port: string | number, name: string) =>
  `ORA-12514: the listener at ${host}:${port} doesn't know a service called ${name}. If ${name} is a SID, connect by SID.`;

/** Oracle's line for a test that failed: ORA-12514 by service name (the listener doesn't know it) may be a SID on an
 *  older database, so the line offers Connect by SID, which tests again. A descriptor connects as written: no offer.
 *  Anything else shows in Oracle's words, as it came */
export function oracleFail(c: Conn, raw: string): TestLine {
  if (ORA_12514.test(raw) && !c.oracleSid && !c.descriptor && c.database)
    return { kind: "mismatch", text: ora12514Line(c.host || "localhost", c.port ?? ORACLE_PORTS[0], c.database), title: raw, fix: { label: "Connect by SID", patch: { oracleSid: true } } };
  return { kind: "fail", text: raw };
}

// ---------- the query line and the results ----------

/** The query line's service chip on hover: the service (or SID) and where it is; a pasted descriptor says where */
export const oracleCtxTitle = (c: Conn): string =>
  `${c.oracleSid ? "SID" : "Service"} ${c.database ?? ""}${c.descriptor ? ", from the pasted TNS descriptor" : ` on ${c.host ?? "localhost"}:${c.port ?? ORACLE_PORTS[0]}`}`;

/** The tree's Oracle group on hover */
export const ORACLE_GROUP_TITLE = "Schemas Oracle makes and maintains (ORACLE_MAINTAINED = 'Y'): SYS, SYSTEM, XDB and the rest";

/** The line under "Stopped by closing the connection" */
export const ORACLE_CLOSED =
  "Oracle didn't stop it in time, or this user can't run alter system cancel sql, so ypacapy closed the query's connection instead. Oracle may keep working until it next sends rows, then rolls back anything the statement wrote. The next run opens a new connection.";

// ---------- literals, for grid edits ----------
// Values come from Rust as text: NUMBER's exact digits, DATE with its time, TIMESTAMP with its fraction, RAW as upper
// hex. A string would go through the session's NLS formats (a DATE's is DD-MON-RR), so each is written in its own
// type with the format spelled out; a value that doesn't look like its type goes as a string, for Oracle to judge.

const ORA_NUM = /^(NUMBER|FLOAT|BINARY_FLOAT|BINARY_DOUBLE|INTEGER|SMALLINT|DECIMAL)\b/i;
const ORA_NUM_VALUE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
/** 2026-12-08, then 10:06[:00[.123456]], then a zone: +07:00 or a region (Asia/Jakarta) */
const ORA_TS = /^(\d{4}-\d{2}-\d{2})(?: (\d{2}:\d{2})(:\d{2})?(\.\d+)?)?(?:\s*([+-]\d{1,2}:\d{2}|[A-Za-z]+\/[A-Za-z_/+-]+))?$/;

/** The Oracle format a date or timestamp value is written in; null: it isn't one */
function oraFormat(v: string, frac: boolean, zone: boolean): string | null {
  const m = ORA_TS.exec(v.trim());
  if (!m) return null;
  if (m[5] && !zone) return null;
  let f = "YYYY-MM-DD";
  if (m[2]) f += ` HH24:MI${m[3] ? ":SS" : ""}${m[4] && frac ? ".FF" : ""}`;
  if (m[4] && !frac) return null;
  if (m[5]) f += /^[+-]/.test(m[5]) ? " TZH:TZM" : " TZR";
  return f;
}

const oraStr = (x: string) => `'${x.replace(/'/g, "''")}'`;

/** A value as Oracle writes it in a column of this type, from its text; undefined: a plain string (the dialect's own),
 *  for Oracle to judge */
export function oraLiteral(type: string, v: string): string | undefined {
  const s = v.trim();
  if (ORA_NUM.test(type)) return ORA_NUM_VALUE.test(s) ? s : undefined;
  // RAW and LONG RAW come as hex and go back through hextoraw (cells' kind "hex")
  if (kindOf(type) === "hex") return /^[0-9a-f]*$/i.test(s) ? `hextoraw(${oraStr(s.toUpperCase())})` : undefined;
  // 2026-12-08T10:06 reads as 2026-12-08 10:06, and Z or UTC as +00:00
  const n = s.replace(/^(\d{4}-\d{2}-\d{2})T/, "$1 ").replace(/\s*(Z|UTC)$/, " +00:00");
  if (/^DATE$/i.test(type)) {
    const f = oraFormat(n, false, false);
    return f ? `to_date(${oraStr(n)}, ${oraStr(f)})` : undefined;
  }
  if (/^TIMESTAMP\b/i.test(type)) {
    const f = oraFormat(n, true, /\bTIME ZONE\b/i.test(type));
    return f ? `${f.includes(" TZ") ? "to_timestamp_tz" : "to_timestamp"}(${oraStr(n)}, ${oraStr(f)})` : undefined;
  }
  return undefined;
}

// ---------- its SQL ----------

/**
 * Oracle's SQL: unquoted names fold to upper case; PL/SQL's words colour as keywords; a table page is fetch first on
 * the first page, offset … fetch next after it (neither needs an order by); a keyless table's rows are picked out by
 * rowid: the select reads it as its first column, ROWID, which Rust moves out of the columns into the set's rowids
 * (the request's `rowids`), and an edit names its row by it; a grid edit's value goes in its own type (oraLiteral).
 */
export const ORACLE_SQL = sqlDialect({
  fold: "upper",
  quote: "double",
  own: "declare exception loop elsif minus merge matched sysdate systimestamp rownum rowid",
  page: (select, { limit, offset, order }) => `${select}${order ? `\norder by ${order}` : ""}\n${offset ? `offset ${offset} rows fetch next ${limit} rows only` : `fetch first ${limit} rows only`}`,
  rowid: {
    // no alias: every table read reads its rowid, so a where that names the table (orders.id = 1) still works
    select: (from) => `select rowid as "ROWID", ${from}.* from ${from}`,
    where: (rowid) => `rowid = chartorowid('${rowid.replace(/'/g, "''")}')`,
  },
  literal: oraLiteral,
});

// Oracle over its own wire (the oracledb crate): one service (or SID) per connection, its schemas in the tree with the
// user's own first and Oracle's own folded in one group. Cancel is alter system cancel sql from a second session;
// without that privilege the query's connection is closed instead
export const oracle: EngineDef = {
  group: "SQL",
  caps: {
    ...SQL, stop: { via: "alter system cancel sql", write: ROLLS_BACK },
    cancelled: "ypacapy sent alter system cancel sql from a second session, and Oracle stopped the statement with ORA-01013. Anything it wrote is rolled back. The connection stays open.",
    name: "Oracle",
    label: "OR",
    words: "oracle ora pl/sql plsql tns sid service name pdb",
    aliases: ["oracle"],
    drivers: /oracle|oci8/,
    schemes: ["oracle"],
    port: Number(ORACLE_PORTS[0]),
    dialect: "plsql",
    sql: ORACLE_SQL,
    schemaPick: true,
    columnTypes: ["number(10)", "number(19)", "number(12,2)", "binary_double", "varchar2(255)", "nvarchar2(255)", "char(3)", "clob", "blob", "raw(16)", "date", "timestamp", "timestamp with time zone", "interval day to second"],
    queries: ["Row limit", "Added to a select that has no limit of its own. On Oracle it goes in as fetch first n rows only", "Statement timeout", "0 lets a statement run as long as it takes. Then ypacapy cancels it the way Cancel does", "Keeps idle connections open with select 1 from dual"],
    write: /^(begin|declare|purge|flashback|comment|analyze)\b/i,
    system: ORACLE_SCHEMAS,
    treeWords: { objects: "tables, views, packages, procedures and functions", names: "table, view, package, procedure and function names" },
    tlsTab: "TLS",
    help: { password: ORACLE_PASSWORD_HELP },
    matview: "materialized view",
    // the user's own schema, from the server (open_info's defaultSchema)
    defaultSchema: "",
    closed: ORACLE_CLOSED,
    // one service (or SID) per connection: a chip, nothing to pick
    ctx: { title: oracleCtxTitle, text: (db) => db, look: "pill" },
    systemGroup: ORACLE_GROUP_TITLE,
  },
  // Oracle: host and port 1521 (2484 with TLS, which is TCPS), a service name or a SID. Its connection string is Easy
  // Connect, or a TNS descriptor for a SID; a descriptor pasted whole is kept and connects as written. TLS written
  // even when off, as the dialog reads a missing one from the port
  conn: {
    addr: "net",
    tlsDefault: (f) => (f.port === Number(ORACLE_PORTS[1]) ? "on" : "off"),
    appName: false,
    url: {
      word: "connection string",
      build: (p) => p.descriptor?.trim() || oracleConnString({ host: p.host, port: p.port, database: p.database, sid: p.oracleSid, tls: p.tlsMode ? p.tlsMode !== "off" : p.tls }),
      fields: (p) => ({ oracleSid: !!p.oracleSid, descriptor: p.descriptor ?? "" }),
      note: (d, only) => (d.descriptor.trim() ? ORACLE_DESCRIPTOR_HELP : only ? ORACLE_URL_ONLY_HELP : undefined),
      noUser: true,
    },
    read: {
      // a TNS descriptor, JDBC's thin URL, oracle://, tcps://, or Easy Connect (host:port/service) while Oracle is
      // picked. A descriptor is kept to connect with as written; its host, port, service or SID and protocol fill the
      // fields
      parse: (t, picked) => {
        const or = parseOracle(t, picked);
        if (!or) return null;
        return {
          engine: "oracle",
          host: or.host,
          port: or.port,
          database: or.database,
          oracleSid: or.sid,
          descriptor: or.descriptor ?? "",
          tls: or.tls,
          ...(or.user !== undefined ? { user: or.user } : {}),
          ...(or.password !== undefined ? { password: or.password } : {}),
        };
      },
      // Easy Connect, a descriptor's (PORT=…) or JDBC's host:port:SID
      portWritten: (u) => !!parseOracle(u, true)?.explicitPort,
    },
    tail: portDb,
    // a SID, not a service name; a pasted descriptor, used as written; Sign in as ("" a normal user)
    draft: (seed) => ({ oracleSid: !!seed.oracleSid, descriptor: seed.descriptor ?? "", privilege: seed.privilege ?? "" }),
    own: (d, tls) => ({ tls, oracleSid: d.oracleSid || undefined, descriptor: optStr(d.descriptor), privilege: d.privilege || undefined }),
    // picked with TLS on: TCPS's port, when the port was another engine's default
    picked: (d, defaultPort) => (d.tls && d.tls !== "off" && defaultPort ? { port: ORACLE_PORTS[1] } : {}),
    // a service name, or a SID when it connects by SID
    dbField: (d) => (d.oracleSid ? { label: "SID", help: ORACLE_SID_HELP, placeholder: "ORCL" } : { label: "Service name", help: ORACLE_SERVICE_HELP, placeholder: "ERPPDB1" }),
    edited: (prev, next) => (next.descriptor === prev.descriptor && (["host", "port", "database", "oracleSid", "tls"] as const).some((k) => next[k] !== prev[k]) ? { descriptor: "" } : {}),
    test: { testing: (c, server) => `Connecting to ${server}, ${c.oracleSid ? "SID" : "service"} ${c.database ?? ""}`, fail: oracleFail },
    blocks: { beforeDb: "oracleBy", advanced: "oraclePriv" },
    tlsPanel: {
      kind: "tls",
      // no "without checking the certificate": the oracledb driver always checks it, so the choice would lie
      choices: [["off", "Off"], ["on", "On (TCPS)"]],
      help: ORACLE_TLS_HELP,
      ca: "~/certs/oracle-ca.pem",
      caOff: (t) => t !== "on",
      ports: ORACLE_PORTS,
    },
  },
  alter: "oracle",
  // a block (begin, declare, call) runs whatever it holds; PURGE empties the recycle bin for good; FLASHBACK turns a
  // table back in time
  /** a crystal ball on its stand */
  glyph: "<path d=\"M4.4 12.6H11.6L12.8 15H3.2Z\" style=\"fill:light-dark(#8f2f22, #c4503f)\"/><circle cx=\"8\" cy=\"7.2\" r=\"5.6\" style=\"fill:light-dark(#c74634, #f06a55)\"/><path d=\"M4.9 6.6A3.4 3.4 0 0 1 7.4 3.9\" style=\"stroke:light-dark(#ffffff, #2b0f0a)\" stroke-width=\"1.2\" stroke-linecap=\"round\"/><circle cx=\"10.6\" cy=\"9.4\" r=\"0.7\" style=\"fill:light-dark(#f6c9c1, #2b0f0a)\"/>",
};

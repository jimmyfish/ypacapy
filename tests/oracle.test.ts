// Characterization tests for Oracle's connection strings and grid-edit literals (src/lib/engine/oracle.ts): parseOracle
// (TNS descriptors, Easy Connect, JDBC's thin URL with jdbc: already gone, oracle:// URLs), oracleConnString's strings
// reading back through it, and oraLiteral (each type written with its format spelled out).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { parseUrl } from "../src/lib/connUrl";
import { isDescriptor, oraLiteral, oracleConnString, parseOracle } from "../src/lib/engine/oracle";
import type { OracleParts } from "../src/lib/engine/oracle";

/** a service-name connection over TCP on 1521 written out, `over` on top */
const svc = (over: Partial<OracleParts>): OracleParts => ({ host: "h", port: "1521", explicitPort: true, database: "svc", sid: false, tls: false, ...over });

const DESC = "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=db1)(PORT=1521))(CONNECT_DATA=(SERVICE_NAME=ORCLPDB1)))";
const DESC_SID = "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=db1)(PORT=1522))(CONNECT_DATA=(SID=ORCL)))";
const DESC_TCPS = "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCPS)(HOST=adb.example.com))(CONNECT_DATA=(SERVICE_NAME=x_high)))";
const DESC_LOOSE = "( description = (address=(protocol=tcps)(host = db2 )(port= 2484))(connect_data=(sid=X)))";
const DESC_LIST = "(DESCRIPTION=(ADDRESS_LIST=(ADDRESS=(PROTOCOL=TCP)(HOST=a)(PORT=1521))(ADDRESS=(PROTOCOL=TCP)(HOST=b)(PORT=1531)))(CONNECT_DATA=(SERVICE_NAME=S)))";

// [what, input, picked (Oracle is the engine picked), parts or null]
const CASES: [string, string, boolean, OracleParts | null][] = [
  // ---- TNS descriptors: read whether Oracle is picked or not, kept as written
  ["descriptor, service name", DESC, false, { host: "db1", port: "1521", explicitPort: true, database: "ORCLPDB1", sid: false, tls: false, descriptor: DESC }],
  ["descriptor, SID", DESC_SID, false, { host: "db1", port: "1522", explicitPort: true, database: "ORCL", sid: true, tls: false, descriptor: DESC_SID }],
  ["descriptor, TCPS without a port: 2484", DESC_TCPS, false, { host: "adb.example.com", port: "2484", explicitPort: false, database: "x_high", sid: false, tls: true, descriptor: DESC_TCPS }],
  ["descriptor in lower case, with spaces", DESC_LOOSE, false, { host: "db2", port: "2484", explicitPort: true, database: "X", sid: true, tls: true, descriptor: DESC_LOOSE }],
  ["descriptor, whitespace around it trimmed", `  ${DESC}\n`, false, { host: "db1", port: "1521", explicitPort: true, database: "ORCLPDB1", sid: false, tls: false, descriptor: DESC }],
  ["descriptor, an address list: the first address", DESC_LIST, false, { host: "a", port: "1521", explicitPort: true, database: "S", sid: false, tls: false, descriptor: DESC_LIST }],

  // ---- Easy Connect: a bare one only while Oracle is picked; with a protocol or // always
  ["host:port/service", "h:1521/svc", true, svc({})],
  ["host/service: the default port", "h/svc", true, svc({ explicitPort: false })],
  ["host:port/service while another engine is picked", "h:1521/svc", false, null],
  ["//host:port/service, not picked", "//h:1522/svc", false, svc({ port: "1522" })],
  ["tcps://host:port/service", "tcps://h:2484/svc", false, svc({ port: "2484", tls: true })],
  ["tcps://host/service: TCPS's port", "tcps://h/svc", false, svc({ port: "2484", explicitPort: false, tls: true })],
  ["tcp://host/service", "TCP://h/svc", false, svc({ explicitPort: false })],
  ["server type, instance and parameters after the service", "h:1521/svc:dedicated/inst1?connect_timeout=5", true, svc({})],
  ["IPv6 host in brackets", "[2001:db8::1]:1521/svc", true, svc({ host: "[2001:db8::1]" })],
  ["sqlplus's user/password@ in front", "scott/tiger@h:1521/svc", true, svc({ user: "scott", password: "tiger" })],
  ["sqlplus's user/password@ while another engine is picked", "scott/tiger@h:1521/svc", false, null],
  ["user@//host/service, not picked", "scott@//h/svc", false, svc({ explicitPort: false, user: "scott" })],
  // Easy Connect can't say a SID; host:port:SID is only read after JDBC's thin prefix
  ["host:port:SID outside a thin URL", "h:1521:ORCL", true, null],

  // ---- JDBC's thin URL (parseUrl takes jdbc: off first)
  ["thin @host:port:SID", "oracle:thin:@db.example.com:1521:ORCL", false, { host: "db.example.com", port: "1521", explicitPort: true, database: "ORCL", sid: true, tls: false }],
  ["thin user/password@host:port:SID", "oracle:thin:scott/tiger@h:1521:ORCL", false, { host: "h", port: "1521", explicitPort: true, database: "ORCL", sid: true, tls: false, user: "scott", password: "tiger" }],
  ["thin user@host:port:SID", "oracle:thin:scott@h:1521:ORCL", false, { host: "h", port: "1521", explicitPort: true, database: "ORCL", sid: true, tls: false, user: "scott" }],
  ["thin @[IPv6]:port:SID", "oracle:thin:@[::1]:1521:ORCL", false, { host: "[::1]", port: "1521", explicitPort: true, database: "ORCL", sid: true, tls: false }],
  ["thin, any case", "ORACLE:THIN:@h:1521:X", false, { host: "h", port: "1521", explicitPort: true, database: "X", sid: true, tls: false }],
  ["thin @//host:port/service", "oracle:thin:@//h:1521/svc", false, svc({})],
  ["thin @//host/service", "oracle:thin:@//h/svc", false, svc({ explicitPort: false })],
  ["thin @host:port/service, no //", "oracle:thin:@h:1521/svc", false, svc({})],
  ["thin @tcps://host:port/service", "oracle:thin:@tcps://h:2484/svc", false, svc({ port: "2484", tls: true })],
  ["thin user/password@//host/service", "oracle:thin:scott/tiger@//h/svc", false, svc({ explicitPort: false, user: "scott", password: "tiger" })],
  ["thin @descriptor", `oracle:thin:@${DESC}`, false, { host: "db1", port: "1521", explicitPort: true, database: "ORCLPDB1", sid: false, tls: false, descriptor: DESC }],
  ["thin with nothing after @", "oracle:thin:@", true, null],
  // jdbc: is parseUrl's to take off (normUrl): parseOracle itself doesn't read it
  ["jdbc: left on", "jdbc:oracle:thin:@h:1521:ORCL", true, null],

  // ---- oracle:// URLs
  ["oracle:// with everything", "oracle://scott:tiger@h:1521/svc", false, svc({ user: "scott", password: "tiger" })],
  ["oracle:// host only", "oracle://h", false, svc({ explicitPort: false, database: "" })],
  ["oracle:// service_name in the query, password decoded", "oracle://u:p%40ss@h/?service_name=SVC", false, svc({ explicitPort: false, database: "SVC", user: "u", password: "p@ss" })],
  ["oracle:// sid in the query", "oracle://h:1521/?sid=ORCL", false, svc({ database: "ORCL", sid: true })],
  ["oracle:// service_name beats sid", "oracle://h/?sid=A&service_name=B", false, svc({ explicitPort: false, database: "B" })],
  ["oracle:// trailing slash off the name", "oracle://h/ORCL/", false, svc({ explicitPort: false, database: "ORCL" })],
  ["oracle:// user without password", "oracle://u@h/x", false, svc({ explicitPort: false, database: "x", user: "u" })],
  ["oracle:// a bad escape stays as written", "oracle://u:%zz@h/x", false, svc({ explicitPort: false, database: "x", user: "u", password: "%zz" })],

  // ---- not Oracle's
  ["empty", "", true, null],
  ["blank", "   ", true, null],
  ["postgresql://", "postgresql://u@h:5432/db", true, null],
  ["mysql://", "mysql://h", true, null],
  ["http://", "http://h:1521/svc", true, null],
  ["words", "hello world", true, null],
  ["a host alone", "just-a-host", true, null],
  ["a half-open descriptor still reads as one", "(DESCRIPTION=", false, { host: "", port: "1521", explicitPort: false, database: "", sid: false, tls: false, descriptor: "(DESCRIPTION=" }],
];

describe("parseOracle", () => {
  for (const [what, input, picked, want] of CASES)
    test(what, () => {
      expect(parseOracle(input, picked)).toEqual(want);
    });
});

describe("isDescriptor", () => {
  const CASES: [string | null | undefined, boolean][] = [
    [DESC, true],
    [DESC_LOOSE, true],
    [`  ${DESC}`, true],
    ["(ADDRESS=(HOST=h))", false],
    ["h:1521/svc", false],
    ["", false],
    [null, false],
    [undefined, false],
  ];
  for (const [v, want] of CASES)
    test(String(v), () => {
      expect(isDescriptor(v)).toBe(want);
    });
});

describe("oracleConnString reads back through parseOracle", () => {
  // [fields, the string, what it reads back as]
  const CASES: [Parameters<typeof oracleConnString>[0], string, Partial<OracleParts>][] = [
    [{ host: "h", port: "1521", database: "svc" }, "h:1521/svc", { host: "h", port: "1521", explicitPort: true, database: "svc", sid: false, tls: false }],
    [{ host: "h", port: "", database: "svc" }, "h/svc", { host: "h", port: "1521", explicitPort: false, database: "svc", sid: false, tls: false }],
    [{ host: "h", port: "2484", database: "svc", tls: true }, "tcps://h:2484/svc", { host: "h", port: "2484", explicitPort: true, database: "svc", sid: false, tls: true }],
    [{ host: "h", port: "", database: "svc", tls: true }, "tcps://h/svc", { host: "h", port: "2484", explicitPort: false, database: "svc", sid: false, tls: true }],
    [
      { host: "h", port: "1521", database: "ORCL", sid: true },
      "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCP)(HOST=h)(PORT=1521))(CONNECT_DATA=(SID=ORCL)))",
      { host: "h", port: "1521", explicitPort: true, database: "ORCL", sid: true, tls: false },
    ],
    [
      { host: "h", port: "", database: "ORCL", sid: true, tls: true },
      "(DESCRIPTION=(ADDRESS=(PROTOCOL=TCPS)(HOST=h)(PORT=2484))(CONNECT_DATA=(SID=ORCL)))",
      { host: "h", port: "2484", explicitPort: true, database: "ORCL", sid: true, tls: true },
    ],
  ];
  for (const [fields, str, back] of CASES)
    test(str, () => {
      expect(oracleConnString(fields)).toBe(str);
      expect(parseOracle(str, true)).toMatchObject(back);
    });
});

describe("parseUrl: Oracle's strings, jdbc: taken off", () => {
  const CASES: [string, Record<string, unknown>][] = [
    ["jdbc:oracle:thin:@h:1521:ORCL", { engine: "oracle", host: "h", port: "1521", database: "ORCL", oracleSid: true, descriptor: "", tls: false }],
    ["jdbc:oracle:thin:scott/tiger@//h:1522/svc", { engine: "oracle", host: "h", port: "1522", database: "svc", oracleSid: false, user: "scott", password: "tiger" }],
    [DESC, { engine: "oracle", host: "db1", port: "1521", database: "ORCLPDB1", oracleSid: false, descriptor: DESC }],
  ];
  for (const [input, want] of CASES)
    test(input, () => {
      expect(parseUrl(input, "postgres")).toMatchObject(want);
    });
});

// [column type, value as Rust sent it, the literal; undefined: a plain string, for the dialect and Oracle to judge]
const LITS: [string, string, string | undefined][] = [
  // numbers: trimmed, exact digits kept
  ["NUMBER", "42", "42"],
  ["NUMBER(12,2)", " -3.50 ", "-3.50"],
  ["number", "1e-5", "1e-5"],
  ["NUMBER", "12345678901234567890.123456789", "12345678901234567890.123456789"],
  ["INTEGER", "7", "7"],
  ["FLOAT", ".5", ".5"],
  ["BINARY_DOUBLE", "+2.5E10", "+2.5E10"],
  ["NUMBER", "abc", undefined],
  ["NUMBER", "1,5", undefined],
  ["NUMBER", "", undefined],
  ["BINARY_DOUBLE", "NaN", undefined],
  ["NUMBER", "1; drop table t", undefined],
  // RAW: hex, upper case, through hextoraw
  ["RAW(16)", "deadbeef", "hextoraw('DEADBEEF')"],
  ["LONG RAW", " 00ff ", "hextoraw('00FF')"],
  ["RAW(16)", "", "hextoraw('')"],
  ["RAW(16)", "xyz", undefined],
  ["RAW(16)", "de'ad", undefined],
  // DATE: to_date with the format spelled out; no fraction, no zone
  ["DATE", "2026-12-08", "to_date('2026-12-08', 'YYYY-MM-DD')"],
  ["date", "2026-12-08", "to_date('2026-12-08', 'YYYY-MM-DD')"],
  ["DATE", "2026-12-08 10:06", "to_date('2026-12-08 10:06', 'YYYY-MM-DD HH24:MI')"],
  ["DATE", "2026-12-08 10:06:00", "to_date('2026-12-08 10:06:00', 'YYYY-MM-DD HH24:MI:SS')"],
  ["DATE", "2026-12-08T10:06:00", "to_date('2026-12-08 10:06:00', 'YYYY-MM-DD HH24:MI:SS')"],
  ["DATE", "2026-12-08 10:06:00.5", undefined],
  ["DATE", "2026-12-08 10:06:00 +07:00", undefined],
  ["DATE", "08-DEC-26", undefined],
  ["DATE", "2026-12-08' or 1=1 --", undefined],
  // TIMESTAMP: to_timestamp, the fraction as FF; a zone only WITH (LOCAL) TIME ZONE, through to_timestamp_tz
  ["TIMESTAMP", "2026-12-08", "to_timestamp('2026-12-08', 'YYYY-MM-DD')"],
  ["TIMESTAMP(6)", "2026-12-08 10:06:00.123456", "to_timestamp('2026-12-08 10:06:00.123456', 'YYYY-MM-DD HH24:MI:SS.FF')"],
  ["TIMESTAMP(6)", "2026-12-08T10:06", "to_timestamp('2026-12-08 10:06', 'YYYY-MM-DD HH24:MI')"],
  ["TIMESTAMP(6)", "2026-12-08 10:06:00 +07:00", undefined],
  ["TIMESTAMP(6)", "2026-12-08T10:06:00Z", undefined],
  ["TIMESTAMP(6) WITH TIME ZONE", "2026-12-08 10:06:00.5 +07:00", "to_timestamp_tz('2026-12-08 10:06:00.5 +07:00', 'YYYY-MM-DD HH24:MI:SS.FF TZH:TZM')"],
  ["TIMESTAMP(6) WITH TIME ZONE", "2026-12-08 10:06:00 Asia/Jakarta", "to_timestamp_tz('2026-12-08 10:06:00 Asia/Jakarta', 'YYYY-MM-DD HH24:MI:SS TZR')"],
  ["TIMESTAMP(6) WITH TIME ZONE", "2026-12-08T10:06:00Z", "to_timestamp_tz('2026-12-08 10:06:00 +00:00', 'YYYY-MM-DD HH24:MI:SS TZH:TZM')"],
  ["TIMESTAMP(6) WITH TIME ZONE", "2026-12-08 10:06:00 UTC", "to_timestamp_tz('2026-12-08 10:06:00 +00:00', 'YYYY-MM-DD HH24:MI:SS TZH:TZM')"],
  ["TIMESTAMP(6) WITH LOCAL TIME ZONE", "2026-12-08 10:06:00-05:00", "to_timestamp_tz('2026-12-08 10:06:00-05:00', 'YYYY-MM-DD HH24:MI:SS TZH:TZM')"],
  ["TIMESTAMP(6) WITH TIME ZONE", "2026-12-08 10:06:00 Asia/Jak'arta", undefined],
  ["TIMESTAMP", "now", undefined],
  // anything else is a plain string: the dialect's own quoting, not oraLiteral's
  ["VARCHAR2(255)", "it's", undefined],
  ["VARCHAR2(255)", "42", undefined],
  ["CLOB", "x", undefined],
  ["INTERVAL DAY TO SECOND", "+01 00:00:00", undefined],
];

describe("oraLiteral", () => {
  for (const [type, v, want] of LITS)
    test(`${type}: ${JSON.stringify(v)}`, () => {
      expect(oraLiteral(type, v)).toBe(want);
    });

  test("every literal it writes quotes safely: no lone single quote inside a '…'", () => {
    for (const [type, v] of LITS) {
      const l = oraLiteral(type, v);
      if (l === undefined) continue;
      for (const [, body] of l.matchAll(/'((?:[^']|'')*)'/g)) expect(body.replace(/''/g, "")).not.toContain("'");
      expect(l.replace(/'(?:[^']|'')*'/g, "")).not.toContain("'");
    }
  });
});

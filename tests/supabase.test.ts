// Characterization tests for Supabase's ways in (src/lib/engine/supabase.ts): supabaseWay and the host checks it reads
// (pooler, direct), the line under Host for each way, Test's failure lines, and how a postgresql:// URL is told apart
// as Supabase's by its host (the engine's sniff, through parseUrl).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { parseUrl } from "../src/lib/connUrl";
import { isSupabaseDirect, isSupabaseHost, isSupabasePooler, supabase, supabaseFail, supabaseHostHelp, supabaseWay } from "../src/lib/engine/supabase";
import type { SupabaseWay } from "../src/lib/engine/supabase";
import type { Conn } from "../src/types";

const POOLER = "aws-0-ap-southeast-1.pooler.supabase.com";
const DIRECT = "db.abcdefghijklmnop.supabase.co";

// [host, port, the way in]
const WAYS: [string | null | undefined, string | number | null | undefined, SupabaseWay | null][] = [
  // a pooler host: 6543 is the Transaction pooler, any other port (or none) the Session pooler
  [POOLER, 5432, "Session pooler"],
  [POOLER, "5432", "Session pooler"],
  [POOLER, 6543, "Transaction pooler"],
  [POOLER, "6543", "Transaction pooler"],
  [POOLER, " 6543 ", "Transaction pooler"],
  [POOLER, null, "Session pooler"],
  [POOLER, undefined, "Session pooler"],
  [POOLER, "", "Session pooler"],
  [POOLER, 1234, "Session pooler"],
  ["aws-1-us-east-1.pooler.supabase.com", 6543, "Transaction pooler"],
  ["AWS-0-EU-WEST-1.POOLER.SUPABASE.COM", 6543, "Transaction pooler"],
  [`  ${POOLER}  `, 6543, "Transaction pooler"],
  // the direct host, whatever the port
  [DIRECT, 5432, "direct"],
  [DIRECT, 6543, "direct"],
  [DIRECT, undefined, "direct"],
  ["DB.ABC123.SUPABASE.CO", 5432, "direct"],
  [` ${DIRECT} `, 5432, "direct"],
  // not Supabase's
  ["db.abc-def.supabase.co", 5432, null],
  ["db.supabase.co", 5432, null],
  ["abcdefghijklmnop.supabase.co", 5432, null],
  ["db.abc.supabase.com", 5432, null],
  ["db.abc.supabase.co.", 5432, null],
  ["db.abc.supabase.co.evil.io", 5432, null],
  ["pooler.supabase.com", 6543, null],
  ["xpooler.supabase.com", 6543, null],
  [`${POOLER}.evil.io`, 6543, null],
  ["localhost", 6543, null],
  ["", 6543, null],
  [null, 6543, null],
  [undefined, undefined, null],
];

describe("supabaseWay", () => {
  for (const [host, port, want] of WAYS)
    test(`${JSON.stringify(host)}:${JSON.stringify(port)}`, () => {
      expect(supabaseWay(host, port)).toBe(want);
    });

  test("the host checks agree with it", () => {
    for (const [host, port, want] of WAYS) {
      expect([host, isSupabasePooler(host)]).toEqual([host, want === "Session pooler" || want === "Transaction pooler"]);
      expect([host, isSupabaseDirect(host)]).toEqual([host, want === "direct"]);
      expect([host, port, isSupabaseHost(host)]).toEqual([host, port, want !== null]);
    }
  });
});

describe("supabaseHostHelp", () => {
  const CASES: [string | null, number | null, RegExp][] = [
    [POOLER, 6543, /^Transaction pooler\. /],
    [POOLER, 5432, /^Session pooler\. /],
    [DIRECT, 5432, /^Direct host\. /],
    ["localhost", 5432, /^Copy the host from the project's Connect button\./],
    [null, null, /^Copy the host from the project's Connect button\./],
  ];
  for (const [host, port, want] of CASES)
    test(`${host}:${port}`, () => {
      expect(supabaseHostHelp(host, port)).toMatch(want);
    });
});

describe("supabaseFail", () => {
  const conn = (host: string): Conn => ({ id: "x1", name: "sb", engine: "supabase", color: 1, level: "none", host });
  const IPV6 = `${DIRECT} has only an IPv6 address, and this network can't reach IPv6. Use the Session pooler: copy its string from the project's Connect button and paste it in URL.`;
  const PW = "It's the database password, set under the project's Database settings, not your Supabase sign-in.";

  // [host, what Rust said, the line's text]
  const CASES: [string, string, string][] = [
    [DIRECT, "Network is unreachable (os error 51)", IPV6],
    [DIRECT, "No route to host (os error 65)", IPV6],
    [DIRECT, "failed to lookup address information: nodename nor servname provided", IPV6],
    [` ${DIRECT} `, "network unreachable", IPV6],
    // a pooler that can't be reached isn't the IPv6 story
    [POOLER, "Network is unreachable (os error 51)", "Network is unreachable (os error 51)"],
    [DIRECT, `password authentication failed for user "postgres"`, `password authentication failed for user "postgres". ${PW}`],
    [POOLER, `password authentication failed for user "postgres.ref".  `, `password authentication failed for user "postgres.ref". ${PW}`],
    [POOLER, "timeout", "timeout"],
  ];
  for (const [host, raw, want] of CASES)
    test(`${host.trim()}: ${raw}`, () => {
      const line = supabaseFail(conn(host), raw);
      expect(line.kind).toBe("fail");
      expect(line.text).toBe(want);
    });

  test("the IPv6 line keeps Rust's words as its title", () => {
    expect(supabaseFail(conn(DIRECT), "No route to host").title).toBe("No route to host");
  });
});

describe("the engine: sniff and Stop", () => {
  const sniff = supabase.conn.read?.sniff;
  test("sniff takes a Supabase host, pooler or direct, and nothing else", () => {
    expect(sniff).toBeDefined();
    for (const [host, port, want] of WAYS) if (typeof host === "string") expect([host, sniff!(host, port == null ? undefined : String(port))]).toEqual([host, want !== null]);
  });

  test("Stop closes the connection on the Transaction pooler only", () => {
    const stopOn = supabase.caps.stopOn!;
    const at = (host: string, port: number): Conn => ({ id: "x1", name: "sb", engine: "supabase", color: 1, level: "none", host, port });
    expect(stopOn(at(POOLER, 6543))?.line).toBe("Closing the connection: the Transaction pooler can't cancel");
    expect(stopOn(at(POOLER, 5432))).toBeUndefined();
    expect(stopOn(at(DIRECT, 5432))).toBeUndefined();
  });
});

describe("parseUrl: a postgresql:// URL on a Supabase host is Supabase's", () => {
  // [URL, the engine picked, the engine it reads as]
  const CASES: [string, Parameters<typeof parseUrl>[1], string][] = [
    [`postgresql://postgres.ref:pw@${POOLER}:6543/postgres`, "postgres", "supabase"],
    [`postgresql://postgres.ref:pw@${POOLER}:5432/postgres`, "mysql", "supabase"],
    [`postgres://postgres:pw@${DIRECT}:5432/postgres`, "postgres", "supabase"],
    // Supabase picks last: picked, a plain host stays Supabase; not picked, it's PostgreSQL's
    ["postgresql://u@localhost:5432/db", "supabase", "supabase"],
    ["postgresql://u@localhost:5432/db", "postgres", "postgres"],
  ];
  for (const [url, current, want] of CASES)
    test(`${url} with ${current} picked`, () => {
      expect(parseUrl(url, current)?.engine).toBe(want);
    });

  test("the pooler URL's fields", () => {
    expect(parseUrl(`postgresql://postgres.ref:pw@${POOLER}:6543/postgres`, "postgres")).toMatchObject({ engine: "supabase", host: POOLER, port: "6543", database: "postgres", user: "postgres.ref" });
  });
});

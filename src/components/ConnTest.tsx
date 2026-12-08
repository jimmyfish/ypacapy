import "./ConnTest.css";
import { useEffect, useRef, useState } from "react";
import { uid } from "../store";
import { api, errText } from "../lib/api";
import { ENGINES, ENGINE_FULL_NAME, ENGINE_NAME, caps } from "../lib/caps";
import { awsRegion, connSpec } from "../lib/connSpec";
import { copyText } from "../lib/copyText";
import { family } from "../lib/engines";
import { isSupabaseDirect, isSupabaseHost } from "../lib/supabase";
import type { Conn, Engine, TestResult } from "../types";
import { CircleAlert, CircleCheck, TriangleAlert, ico } from "./Icon";

/** The Connect dialog's Test connection: the line under the tabs, and the test it runs. */

// mismatch: connected, but the cluster is the other one of Elasticsearch and OpenSearch. An ok line can offer a swap
// too (MySQL and MariaDB share a driver, so nothing is wrong): `swapped` is the line once it's taken. copy: a command
// to run in a terminal, with a button that copies it (DynamoDB's aws sso login). title: the server's own words, where
// the line says it its own way
export type TestLine = { kind: "testing" | "ok" | "fail" | "stopped" | "mismatch"; text: string; swap?: Engine; swapped?: string; copy?: string; title?: string };

/** DynamoDB: what Test says while it runs. Signing in with the profile (or the key), in the region; DynamoDB Local's
 *  endpoint is only connected to */
export const awsTesting = (c: Conn) =>
  c.endpoint?.trim() ? `Connecting to ${c.endpoint.trim()}` : `Signing in with ${c.awsAuth === "keys" ? "the access key" : c.awsProfile?.trim() || "default"}, in ${awsRegion(c)}`;

/** An AWS ARN as a line names it: role DataOps in account 123456789012, user ops in account …, the account's root */
function arnWho(arn: string): { who: string; name: string } | null {
  const m = /^arn:aws[\w-]*:(?:sts|iam)::(\d+):(assumed-role|role|user|federated-user|root)(?:\/([^/\s]+))?/.exec(arn);
  if (!m) return null;
  const [, account, kind, name = ""] = m;
  if (kind === "root") return { who: `the root user of account ${account}`, name: "the root user" };
  const what = `${kind.endsWith("role") ? "role" : "user"} ${name}`;
  return { who: `${what} in account ${account}`, name: what };
}

/** The role or user can't list tables (dynamodb:ListTables denied): signed in, but the tree stays empty */
const LIST_DENIED = /can't list tables|not authorized to perform:?\s*dynamodb:ListTables|AccessDenied[\s\S]*ListTables/i;

/** DynamoDB's line for a test that went through. Rust says "DynamoDB, <region>" and "Signed in as <arn>, <n> tables";
 *  DynamoDB Local: "DynamoDB Local, <endpoint>" and "<n> tables" */
function awsOk(c: Conn, r: TestResult): TestLine {
  const note = r.note ?? "";
  if (LIST_DENIED.test(note)) return awsDenied(note);
  const [kind, where = ""] = r.server.split(/,\s*(.*)/s);
  if (c.endpoint?.trim()) return { kind: "ok", text: `Connected to ${kind} at ${where || c.endpoint.trim()} in ${r.ms} ms${note ? `. ${note}` : ""}` };
  const m = /^Signed in as (\S+?),?\s+(.*)$/s.exec(note);
  if (!m) return { kind: "ok", text: `Connected to ${r.server} in ${r.ms} ms${note ? `. ${note}` : ""}` };
  const who = arnWho(m[1])?.who ?? m[1];
  const through = c.awsAuth === "keys" ? "" : `, through ${c.awsProfile?.trim() || "default"}`;
  return { kind: "ok", text: `Signed in as ${who}${through}. ${m[2].replace(/\.$/, "")} in ${where || awsRegion(c)}, in ${r.ms} ms`, title: note };
}

/** Signed in, but dynamodb:ListTables isn't allowed: a warning, not a failure (a named table still works) */
function awsDenied(raw: string): TestLine {
  const arn = /arn:aws[^\s,]*/.exec(raw)?.[0];
  const who = arn ? arnWho(arn)?.name : undefined;
  return {
    kind: "mismatch",
    text: `Signed in${who ? ` as ${who}` : ""}, but it can't list tables (dynamodb:ListTables isn't allowed). The tree stays empty. A table you name in a query still works if the role can read it.`,
    title: raw,
  };
}

/** DynamoDB's line for a test that failed, in the preview's words where AWS's error is one it knows: an expired SSO
 *  sign-in (with the command that signs in again), an access key AWS doesn't know, a role that can't list tables.
 *  Rust's text is matched, as it says AWS's codes; anything else shows as it came */
function awsFail(c: Conn, raw: string): TestLine {
  if (LIST_DENIED.test(raw)) return awsDenied(raw);
  const profile = c.awsProfile?.trim() || "default";
  const cmd = /aws sso login(?: --profile [^\s,;]+)?/.exec(raw)?.[0].replace(/\.$/, "") ?? (c.awsAuth !== "keys" && /\bsso\b/i.test(raw) && /expired|refresh|token/i.test(raw) ? `aws sso login --profile ${profile}` : null);
  if (cmd) return { kind: "fail", text: `The SSO sign-in for ${profile} has expired. Run ${cmd} in a terminal, then test again.`, copy: cmd, title: raw };
  if (/UnrecognizedClientException|InvalidClientTokenId|SignatureDoesNotMatch|security token included in the request is invalid/i.test(raw)) {
    if (/^AWS doesn't know/.test(raw)) return { kind: "fail", text: raw };
    // "UnrecognizedClientException: The security …" reads as "UnrecognizedClientException, the security …"
    const said = raw.trim().replace(/\.$/, "").replace(/^(\w+):\s*(\w)/, (_, code: string, first: string) => `${code}, ${first.toLowerCase()}`);
    return { kind: "fail", text: `AWS doesn't know this access key: ${said}. Check the key ID and secret, and the session token if the key starts with ASIA.`, title: raw };
  }
  return { kind: "fail", text: raw };
}

/** No route to the host: what a network without IPv6 says of Supabase's direct host (IPv6 only without the add-on) */
const NO_ROUTE = /unreachable|no route to host|os error (51|65)|failed to lookup address|nodename nor servname/i;

/** Supabase's line for a test that failed: the direct host this network can't reach points to the Session pooler, and
 *  a password refused is the database's, not the Supabase sign-in. Anything else shows as it came */
function supabaseFail(c: Conn, raw: string): TestLine {
  if (isSupabaseDirect(c.host) && NO_ROUTE.test(raw))
    return { kind: "fail", text: `${c.host?.trim()} has only an IPv6 address, and this network can't reach IPv6. Use the Session pooler: copy its string from the project's Connect button and paste it in URL.`, title: raw };
  if (/password authentication failed/i.test(raw)) return { kind: "fail", text: `${raw.trim().replace(/\.?$/, ".")} It's the database password, set under the project's Database settings, not your Supabase sign-in.` };
  return { kind: "fail", text: raw };
}

export function useConnTest() {
  const [line, setLine] = useState<TestLine | null>(null);
  // the test running now; Stop test (or closing the dialog) cancels it and its late answer is dropped
  const testId = useRef<string | null>(null);
  useEffect(
    () => () => {
      if (testId.current) void api.cancelQuery(testId.current);
    },
    [],
  );

  /** Stop test: the same button while a test runs; nothing was saved. False when no test is running. */
  const stop = () => {
    if (!testId.current) return false;
    void api.cancelQuery(testId.current);
    testId.current = null;
    setLine({ kind: "stopped", text: "Stopped the test. Nothing was saved." });
    return true;
  };

  /** Tests c, showing `text` (what it opens or connects to) while it runs */
  const run = async (c: Conn, password: string | null, text: string) => {
    const { engine } = c;
    const aws = !!connSpec(engine).aws;
    const id = uid();
    testId.current = id;
    setLine({ kind: "testing", text });
    try {
      const r = await api.testConnection(c, password, id);
      // the engine that answered, when it's another one this engine shares a driver with (`wire`) or a REST family with
      const answered = (same: (e: Engine) => boolean) => ENGINES.find((e) => e !== engine && same(e) && r.server.startsWith(ENGINE_NAME[e])) ?? null;
      // MySQL's wire only: on PostgreSQL's, CockroachDB has a pool of its own, so it isn't "fine" as the other
      const wire = caps(engine).wire;
      const sibling = wire === "my" ? answered((e) => caps(e).wire === wire) : null;
      // Elasticsearch picked and OpenSearch answered (or the other way round): it works, but the type is wrong
      const other = family(engine).rest ? answered((e) => caps(e).family === caps(engine).family) : null;
      if (testId.current === id && aws) setLine(awsOk(c, r));
      else if (testId.current === id && other) setLine({ kind: "mismatch", text: `Connected, but it's ${r.server.split(",")[0]}, not ${ENGINE_FULL_NAME[engine]}.`, swap: other });
      // MySQL picked and MariaDB answered (or the other way round): it works as is, only the name is off
      // PostgreSQL picked on a Supabase host: it works as is (same driver), but Supabase's name, pooler line and schema
      // group are a pick away
      else if (testId.current === id && engine === "postgres" && isSupabaseHost(c.host))
        setLine({ kind: "ok", text: `Connected in ${r.ms} ms. It's a Supabase project, and that's fine: same driver.`, swap: "supabase", swapped: `Connected to ${r.server} in ${r.ms} ms` });
      else if (testId.current === id && sibling)
        setLine({ kind: "ok", text: `Connected in ${r.ms} ms. It's ${r.server}, not ${ENGINE_FULL_NAME[engine]}, and that's fine: same driver.`, swap: sibling, swapped: `Connected to ${r.server} in ${r.ms} ms` });
      // DuckDB: a file that isn't there yet (Connect makes it, Test never does), or an SQLite file picked as DuckDB
      else if (testId.current === id && r.mismatch) setLine({ kind: "mismatch", text: r.note ?? "", swap: r.mismatch.kind === "engine" ? r.mismatch.engine : undefined });
      else if (testId.current === id && engine === "duckdb") setLine({ kind: "ok", text: `Opened${c.readOnly ? " read only" : ""} in ${r.ms} ms: ${r.server}${r.note ? `, ${r.note}` : ""}` });
      else if (testId.current === id) setLine({ kind: "ok", text: `Connected to ${r.server} in ${r.ms} ms${r.note ? `. ${r.note}` : ""}` });
    } catch (err) {
      if (testId.current === id) setLine(aws ? awsFail(c, errText(err)) : engine === "supabase" ? supabaseFail(c, errText(err)) : { kind: "fail", text: errText(err) });
    }
    if (testId.current === id) testId.current = null;
  };

  return { line, setLine, testing: line?.kind === "testing", stop, run };
}

/** Copy the command: copies it, then says Copied */
function CopyCommand({ command }: { command: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button type="button" className="link" onClick={() => void copyText(command, "the command").then((ok) => setCopied(ok))}>
      {copied ? "Copied" : "Copy the command"}
    </button>
  );
}

/** The test line; its swap button picks the engine that answered */
export function ConnTestLine({ line, setLine, pickEngine }: { line: TestLine; setLine: (l: TestLine) => void; pickEngine: (e: Engine) => void }) {
  return (
    <p className={`test-line${line.kind === "ok" ? " ok" : line.kind === "fail" ? " fail" : line.kind === "mismatch" ? " warn" : ""}`} role="status" title={line.title}>
      {line.kind === "testing" ? <span className="spinner" /> : line.kind === "ok" ? <CircleCheck {...ico} /> : line.kind === "fail" ? <CircleAlert {...ico} /> : line.kind === "mismatch" ? <TriangleAlert {...ico} /> : null}
      {line.text}
      {line.swap && (
        <button type="button" className="link" onClick={() => { pickEngine(line.swap!); setLine({ kind: "ok", text: line.swapped ?? `Switched to ${ENGINE_FULL_NAME[line.swap!]}. Test again to be sure.` }); }}>
          {line.kind === "ok" ? "Call it" : "Switch to"} {ENGINE_FULL_NAME[line.swap]}
        </button>
      )}
      {line.copy && <CopyCommand key={line.copy} command={line.copy} />}
    </p>
  );
}

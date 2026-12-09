// DynamoDB's own words in the Connect dialog's test line: what Test says while it runs, when it went through and when
// it failed (connSpec's test). Pure: no React, no store.

import type { Conn, TestResult } from "../types";
import type { TestLine } from "./testLine";

/** DynamoDB's region as a line says it: the field's, else the profile's own (an access key has none of its own) */
export const awsRegion = (c: Pick<Conn, "region" | "awsAuth">) => c.region?.trim() || (c.awsAuth === "keys" ? "no region" : "the profile's region");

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
export function awsOk(c: Conn, r: TestResult): TestLine {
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
export function awsFail(c: Conn, raw: string): TestLine {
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

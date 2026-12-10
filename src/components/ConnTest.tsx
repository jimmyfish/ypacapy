import "./ConnTest.css";
import { useEffect, useRef, useState } from "react";
import { uid } from "../store";
import { api, errText } from "../lib/api";
import { ENGINES, ENGINE_FULL_NAME, ENGINE_NAME, caps } from "../lib/caps";
import { connSpec } from "../lib/connSpec";
import { useCopied } from "../lib/copyText";
import { family } from "../lib/engines";
import type { TestLine } from "../lib/testLine";
import type { ConnDraft } from "../lib/connDraft";
import type { Conn, Engine } from "../types";
import { Check, CircleAlert, CircleCheck, TriangleAlert, ico } from "./Icon";

/** The Connect dialog's Test connection: the line under the tabs, and the test it runs. The engines' own words in
 *  the line are reached through connSpec's test (testing, ok and fail). */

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
    const spec = connSpec(engine);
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
      if (testId.current !== id) return;
      if (other) setLine({ kind: "mismatch", text: `Connected, but it's ${r.server.split(",")[0]}, not ${ENGINE_FULL_NAME[engine]}.`, swap: other });
      // MySQL picked and MariaDB answered (or the other way round): it works as is, only the name is off
      else if (sibling)
        setLine({ kind: "ok", text: `Connected in ${r.ms} ms. It's ${r.server}, not ${ENGINE_FULL_NAME[engine]}, and that's fine: same driver.`, swap: sibling, swapped: `Connected to ${r.server} in ${r.ms} ms` });
      // DuckDB: a file that isn't there yet (Connect makes it, Test never does), or an SQLite file picked as DuckDB
      else if (r.mismatch) setLine({ kind: "mismatch", text: r.note ?? "", swap: r.mismatch.kind === "engine" ? r.mismatch.engine : undefined });
      // the engine's own words (DynamoDB's sign-in, DuckDB's file, PostgreSQL on a Supabase host), else the plain line
      else setLine(spec.test?.ok?.(c, r) ?? { kind: "ok", text: `Connected to ${r.server} in ${r.ms} ms${r.note ? `. ${r.note}` : ""}` });
    } catch (err) {
      const raw = errText(err);
      if (testId.current === id) setLine(spec.test?.fail?.(c, raw) ?? { kind: "fail", text: raw });
    }
    if (testId.current === id) testId.current = null;
  };

  return { line, setLine, testing: line?.kind === "testing", stop, run };
}

/** Copy the command: copies it, then says Copied with the check for a moment */
function CopyCommand({ command }: { command: string }) {
  const { copied, copy } = useCopied();
  return (
    <button type="button" className="link" data-copied={copied() || undefined} onClick={() => void copy(command, "the command")}>
      {copied() && <Check {...ico} />}
      {copied() ? "Copied" : "Copy the command"}
    </button>
  );
}

/** The test line; its swap button picks the engine that answered, its fix changes the fields and tests again */
export function ConnTestLine({ line, setLine, pickEngine, onFix }: { line: TestLine; setLine: (l: TestLine) => void; pickEngine: (e: Engine) => void; onFix?: (patch: Partial<ConnDraft>) => void }) {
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
      {line.fix && onFix && (
        <button type="button" className="link" onClick={() => onFix(line.fix!.patch)}>
          {line.fix.label}
        </button>
      )}
    </p>
  );
}

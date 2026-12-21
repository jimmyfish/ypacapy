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
import { BAD_SIGNATURE, driverNeed } from "../lib/driverApi";
import { jobPct, useDrivers } from "../drivers";

/** The Connect dialog's Test connection: the line under the tabs, and the test it runs. The engines' own words in
 *  the line are reached through connSpec's test (testing, ok and fail). */

/** A step before anything signs in (the SSH host key, ConnHostKey's useHostKey): it says where it is with `say`,
 *  stops when `alive` turns false (Stop test, the dialog closing), and answers whether to go on. When it doesn't, it
 *  has said why on the line already */
export type Gate = (o: { say: (l: TestLine) => void; alive: () => boolean }) => Promise<boolean>;

/** A test through an SSH tunnel: the typed secret (null, the keychain's), the host-key step, and the server's name for
 *  the lines ("ops@bastion.shop.id", and its host alone) */
export type TestSsh = { secret: string | null; gate: Gate; label: string; host: string };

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

  /** Runs gate under test id: true when it says go on and the test is still the one running */
  const runGate = async (id: string, gate: Gate) => {
    const alive = () => testId.current === id;
    const ok = await gate({ say: (l) => alive() && setLine(l), alive }).catch((e) => {
      if (alive()) setLine({ kind: "fail", text: errText(e) });
      return false;
    });
    return ok && alive();
  };

  /** Runs gate as a test of its own (Save & Connect's host key): the form locks and Stop test stops it. True: go on,
   *  with the line cleared */
  const pass = async (gate: Gate) => {
    const id = uid();
    testId.current = id;
    const ok = await runGate(id, gate);
    if (testId.current === id) testId.current = null;
    if (ok) setLine(null);
    return ok;
  };

  /** Tests c, showing `text` (what it opens or connects to) while it runs. ssh: through a tunnel, its host key first */
  const run = async (c: Conn, password: string | null, text: string, ssh?: TestSsh, sessionToken: string | null = null) => {
    const { engine } = c;
    const spec = connSpec(engine);
    const id = uid();
    testId.current = id;
    if (ssh && !(await runGate(id, ssh.gate))) {
      if (testId.current === id) testId.current = null;
      return;
    }
    setLine({ kind: "testing", text: ssh ? `${text} through ${ssh.host}` : text });
    // an ok line says which server it went through
    const through = (l: TestLine): TestLine => (ssh && l.kind === "ok" ? { ...l, text: `${l.text}. Through ${ssh.label}` } : l);
    try {
      const r = await api.testConnection(c, password, id, ssh?.secret ?? null, sessionToken);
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
        setLine(through({ kind: "ok", text: `Connected in ${r.ms} ms. It's ${r.server}, not ${ENGINE_FULL_NAME[engine]}, and that's fine: same driver.`, swap: sibling, swapped: `Connected to ${r.server} in ${r.ms} ms` }));
      // DuckDB: a file that isn't there yet (Connect makes it, Test never does), or an SQLite file picked as DuckDB
      else if (r.mismatch) setLine({ kind: "mismatch", text: r.note ?? "", swap: r.mismatch.kind === "engine" ? r.mismatch.engine : undefined });
      // the engine's own words (DynamoDB's sign-in, DuckDB's file, PostgreSQL on a Supabase host), else the plain line
      else setLine(through(spec.test?.ok?.(c, r) ?? { kind: "ok", text: `Connected to ${r.server} in ${r.ms} ms${r.note ? `. ${r.note}` : ""}` }));
    } catch (err) {
      const raw = errText(err);
      // DuckDB without its driver (or with an older one): the same words, and Install DuckDB on the line
      if (testId.current === id) setLine(driverNeed(engine, raw) ? { kind: "fail", text: raw, install: true } : (spec.test?.fail?.(c, raw) ?? { kind: "fail", text: raw }));
    }
    if (testId.current === id) testId.current = null;
  };

  return { line, setLine, testing: line?.kind === "testing", stop, run, pass };
}

/** The test line's Install DuckDB: the download's percent and Cancel while it runs, then the line says how it went */
function InstallDriver({ setLine }: { setLine: (l: TestLine) => void }) {
  const job = useDrivers((s) => s.job);
  const install = async () => {
    const ok = await useDrivers.getState().install("conn");
    const failed = useDrivers.getState().failed;
    if (ok) setLine({ kind: "ok", text: "DuckDB is installed. Test again to be sure." });
    else if (failed) setLine({ kind: "fail", text: failed === BAD_SIGNATURE ? failed : `Couldn't download DuckDB. ${failed}`, install: true });
  };
  if (job) {
    const pct = jobPct(job);
    return (
      <>
        <span className="chq-read">{job.phase === "downloading" ? `Downloading DuckDB${pct !== null ? `, ${pct}%` : ""}` : "Checking DuckDB's signature"}</span>
        {job.phase === "downloading" && (
          <button type="button" className="link" onClick={() => useDrivers.getState().cancel()}>
            Cancel
          </button>
        )}
      </>
    );
  }
  return (
    <button type="button" className="link" onClick={() => void install()}>
      Install DuckDB
    </button>
  );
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

/** The test line; its swap button picks the engine that answered, its fix changes the fields and tests again. A
 *  tunnel that's up but couldn't reach the database ("…as {ssh host} sees it") offers Open General (onGeneral) */
export function ConnTestLine({ line, setLine, pickEngine, onFix, onGeneral }: { line: TestLine; setLine: (l: TestLine) => void; pickEngine: (e: Engine) => void; onFix?: (patch: Partial<ConnDraft>) => void; onGeneral?: () => void }) {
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
      {line.install && <InstallDriver setLine={setLine} />}
      {line.kind === "fail" && onGeneral && line.text.includes("sees it") && (
        <button type="button" className="link ssh-link" onClick={onGeneral}>
          Open General
        </button>
      )}
    </p>
  );
}

import "./CsvImport.css";
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { open as openDialog } from "@tauri-apps/plugin-dialog";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useStore, type Modal } from "../store";
import { api, errText } from "../lib/api";
import { caps, editLock } from "../lib/caps";
import { fmtSize } from "../lib/sizes";
import { outcomeOf } from "../lib/runState";
import { looksLikeHeader, parseCsv, sniffDelimiter, type Delim } from "../lib/csv";
import { autoMatch, checkColumn, dataRows, fileColumns, importPlan, type CsvFile, type EmptyAs, type ImportPlan, type Pick, type Tone } from "../lib/importPlan";
import type { Approval, Conn, RunOutcome, TableColumn, TableInfo } from "../types";
import { Dialog } from "./Dialog";
import { EmptyState, ReadingState } from "./EmptyState";
import { ArrowLeft, ChevronDown, CircleAlert, CircleCheck, CircleDot, CircleSlash, CircleStop, CircleX, FileDown, FolderInput, KeyRound, Layers, Link, TriangleAlert, X, ico } from "./Icon";

/*
 * Import a CSV (T32): a file on this Mac into a table that's already there. The file's columns are matched to the
 * table's by name, every row is checked here before Import turns on, the write guard asks as any INSERT asks, and the
 * rows go in one transaction (lib/importPlan.ts builds the statements; Rust runs them with apply_edits). The run and its
 * end take the matching's place, so the dialog keeps its size.
 */

/** whether a CSV can go into this connection's tables: an engine whose tables take ypacapy's writes (the ones with a
 *  column editor; ClickHouse's grid is read only, DynamoDB writes its own way) that isn't read only here */
export const csvImportable = (c: Conn | undefined): boolean => !!c && caps(c.engine).alter && !editLock(c);

const EXTS = ["csv", "tsv", "txt"];
const isCsvPath = (p: string) => EXTS.includes(p.split(".").pop()?.toLowerCase() ?? "");
const baseName = (p: string) => p.split(/[\\/]/).pop() ?? p;

/** Import CSV…: the Mac's file picker (a dropped file skips it), then the dialog over whatever is open */
export async function startCsvImport(connId: string, database: string, schema: string, table: string, path?: string) {
  const f = path ?? (await openDialog({ multiple: false, directory: false, title: `Import into ${table}`, filters: [{ name: "CSV", extensions: EXTS }] }).catch(() => null));
  if (typeof f !== "string") return;
  useStore.getState().openModal({ kind: "csvImport", connId, database, schema, table, path: f });
}

/**
 * A .csv dragged over a table tab's rows: the file's name while it's over `area` (the overlay shows), and on letting
 * go there, the dialog. Only while `on` (the tab in front, its rows, an engine that imports).
 */
export function useCsvDrop(on: boolean, area: RefObject<HTMLElement | null>, start: (path: string) => void): string | null {
  const [over, setOver] = useState<string | null>(null);
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    if (!on) {
      setOver(null);
      return;
    }
    let file: string | null = null;
    // the event's position is in physical pixels, from the webview's top left
    const inside = (p: { x: number; y: number }) => {
      const r = area.current?.getBoundingClientRect();
      if (!r) return false;
      const x = p.x / devicePixelRatio, y = p.y / devicePixelRatio;
      return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    };
    let gone = false;
    let off: (() => void) | undefined;
    getCurrentWebview()
      .onDragDropEvent(({ payload: e }) => {
        if (e.type === "enter") file = e.paths.find(isCsvPath) ?? null;
        if (e.type === "leave" || !file) return setOver(null);
        if (e.type === "drop") {
          setOver(null);
          if (inside(e.position)) startRef.current(file);
          file = null;
          return;
        }
        setOver(inside(e.position) ? baseName(file) : null);
      })
      .then(
        (u) => {
          if (gone) u();
          else off = u;
        },
        () => undefined,
      );
    return () => {
      gone = true;
      off?.();
    };
  }, [on, area]);
  return over;
}

/** The drop target over the rows while a .csv is held there */
export function CsvDrop({ table, file }: { table: string; file: string }) {
  return (
    <div className="csv-drop">
      <FolderInput {...ico} />
      <p>
        <strong>Drop to import into {table}</strong>
        <span>{file}</span>
      </p>
    </div>
  );
}

const DELIMS: [Delim, string][] = [[",", "Comma"], [";", "Semicolon"], ["\t", "Tab"], ["|", "Pipe"]];
const TONE_ICON: Record<Tone, typeof CircleCheck> = { ok: CircleCheck, info: CircleDot, warn: TriangleAlert, err: CircleAlert };
const fmt = (n: number) => n.toLocaleString("en-US");

/** a check's words: `backtick spans` are code */
const ticks = (s: string): ReactNode => s.split("`").map((p, i) => (i % 2 ? <code key={i}>{p}</code> : <Fragment key={i}>{p}</Fragment>));

type Loaded = { name: string; bytes: number; text: string; sniffed: Delim };
type View = { v: "map" } | { v: "run" } | { v: "failed"; out: Extract<RunOutcome, { kind: "error" }>; statement?: number } | { v: "stopped"; timeout: boolean };

export function CsvImport({ m, onClose }: { m: Extract<Modal, { kind: "csvImport" }>; onClose: () => void }) {
  const { connId, database, schema, table } = m;
  const conn = useStore((s) => s.conns.find((c) => c.id === connId));
  const session = useStore((s) => s.sessions[connId]);
  // a tab whose columns were read on another database (the session switched since) isn't this table's
  const tab = session?.tabs.find((t) => t.kind === "table" && t.schema === schema && t.table === table && (t.infoDatabase ?? database) === database);
  const tabInfo = tab?.kind === "table" ? tab.info : undefined;
  const engine = conn?.engine ?? "postgres";

  // ---- the file ----
  const [path, setPath] = useState(m.path);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [delim, setDelim] = useState<Delim>(",");
  /** null: as looksLikeHeader reads the first row */
  const [headerSet, setHeaderSet] = useState<boolean | null>(null);
  const [emptyAs, setEmptyAs] = useState<EmptyAs>("null");
  /** null: as autoMatch matches them */
  const [picksSet, setPicksSet] = useState<Pick[] | null>(null);
  const [view, setView] = useState<View>({ v: "map" });
  const [done, setDone] = useState(0);
  const runRef = useRef<{ id: string; plan: ImportPlan; stopped: boolean } | null>(null);
  const showToast = useStore((s) => s.showToast);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again only when the path changes (Pick another file)
  useEffect(() => {
    let gone = false;
    api.readTextFile(path).then(
      (raw) => {
        if (gone) return;
        const text = raw.replace(/^﻿/, "");
        const sniffed = sniffDelimiter(text);
        setLoaded({ name: baseName(path), bytes: new TextEncoder().encode(raw).length, text, sniffed });
        setDelim(sniffed);
        setHeaderSet(null);
        setPicksSet(null);
        setView({ v: "map" });
      },
      (e) => {
        if (gone) return;
        showToast(`Couldn't read ${baseName(path)}: ${errText(e)}`);
        if (!loaded) onClose();
      },
    );
    return () => {
      gone = true;
    };
  }, [path]);

  const parsed = useMemo(() => (loaded ? parseCsv(loaded.text, delim) : null), [loaded, delim]);
  const header = headerSet ?? (parsed?.rows[0] ? looksLikeHeader(parsed.rows[0]) : false);
  const file: CsvFile | null = useMemo(
    () => (loaded && parsed ? { name: loaded.name, bytes: loaded.bytes, delim, header, rows: parsed.rows, lines: parsed.lines } : null),
    [loaded, parsed, delim, header],
  );

  // ---- the table's columns: its tab's catalog read, else one of our own; Postgres' enum labels from loadColumns ----
  const [ownInfo, setOwnInfo] = useState<TableInfo | null>(null);
  const [infoErr, setInfoErr] = useState<string | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once per table, and again when its tab opens or closes
  useEffect(() => {
    const st = useStore.getState();
    st.loadColumns(schema, table);
    if (tab) {
      if (tab.kind === "table" && !tab.info && !tab.infoError) void st.loadTableInfo(tab.id);
      return;
    }
    if (!session) return;
    let gone = false;
    api.tableInfo(connId, database, schema, table).then(
      (i) => !gone && setOwnInfo(i),
      (e) => !gone && setInfoErr(errText(e)),
    );
    return () => {
      gone = true;
    };
  }, [connId, database, schema, table, !!tab]);
  const cols: TableColumn[] | null = (tabInfo ?? ownInfo)?.columns ?? null;
  /** MySQL/MariaDB on MyISAM and the like: no rollback, so the ask gets the shredder line */
  const noRollback = (tabInfo ?? ownInfo)?.noRollback === true;
  const tabInfoErr = tab?.kind === "table" ? tab.infoError : undefined;
  const brief = session?.columns[`${schema}.${table}`];
  const enums = brief?.state === "loaded" ? brief.cols : [];

  const picks: Pick[] = useMemo(() => picksSet ?? (cols && file ? autoMatch(cols, file) : []), [picksSet, cols, file]);
  const fileCols = useMemo(() => (file ? fileColumns(file) : []), [file]);
  const data = useMemo(() => (file ? dataRows(file) : { rows: [], lines: [] }), [file]);
  const rows = data.rows;
  const checks = useMemo(
    () => (cols && file ? cols.map((c, i) => checkColumn(engine, c, picks[i] ?? -1, file, { emptyAs, enumValues: enums.find((b) => b.name === c.name)?.enumValues })) : []),
    [cols, file, picks, emptyAs, enums, engine],
  );
  const errs = checks.filter((c) => c.tone === "err").length;
  const left = fileCols.map((_, j) => j).filter((j) => !picks.includes(j));
  const n = rows.length;
  const run = view.v === "run";

  const setPick = (i: number, p: Pick) => setPicksSet(picks.map((x, j) => (j === i ? p : x)));

  const pickAnother = async () => {
    const f = await openDialog({ multiple: false, directory: false, title: `Import into ${table}`, filters: [{ name: "CSV", extensions: EXTS }] }).catch(() => null);
    if (typeof f === "string") setPath(f);
  };

  /** closed while the rows go: Stop first */
  const close = () => {
    if (!run) onClose();
  };

  // ---- the run ----
  /** rows sent before statement i, as the plan counts them */
  const before = (plan: ImportPlan, i: number) => plan.counts.slice(0, i).reduce<number>((a, c) => a + (c ?? 0), 0);

  const send = async (approval: Approval | undefined) => {
    const plan = runRef.current?.plan;
    if (!plan || !conn || !session) return;
    const id = `csv-${Math.random().toString(36).slice(2, 10)}`;
    runRef.current = { id, plan, stopped: false };
    setDone(0);
    setView({ v: "run" });
    const off = await listen<{ runId: string; done: number }>("edit-progress", ({ payload }) => payload.runId === id && setDone(payload.done)).catch(() => undefined);
    // Strict and locked, or a wrong passphrase: the ask again, with the reason
    const out = await useStore.getState().applyEdits(connId, { database, statements: plan.statements, counts: plan.counts, afterCommit: plan.afterCommit ?? undefined, runId: id, approval, table });
    off?.();
    if (out.kind === "ask") {
      setView({ v: "map" });
      return ask(out);
    }
    if (out.kind === "done") {
      onClose();
      showToast(`Imported ${fmt(plan.rows)} rows into ${table}${out.afterError ? `. Couldn't move the sequence: ${out.afterError}` : ""}`);
      // the table's tab reads its page again, if it has read one
      const now = useStore.getState();
      const cur = now.sessions[connId]?.tabs.find((t) => t.kind === "table" && t.schema === schema && t.table === table);
      if (cur?.kind === "table" && outcomeOf(cur.run)) void now.readTable(cur.id, { offset: cur.offset });
      return;
    }
    if (out.kind === "cancelled") return setView({ v: "stopped", timeout: !runRef.current?.stopped && out.timeout });
    setView({ v: "failed", out, statement: out.statement });
  };

  /** the guard's ask, over this dialog (pushModal: openModal would close it) */
  const ask = (a: Omit<Extract<RunOutcome, { kind: "ask" }>, "kind">) => {
    const plan = runRef.current?.plan;
    if (!plan || !conn) return;
    useStore.getState().pushModal({
      kind: "guard",
      ask: { ...a, kind: "ask", final: a.final || noRollback },
      connName: conn.name,
      write: {
        help: noRollback
          ? `It adds ${fmt(plan.rows)} rows to ${table} on ${conn.name}. ${table} can't roll back, so rows sent before a failure stay.`
          : `It adds ${fmt(plan.rows)} rows to ${table} on ${conn.name}, in one transaction: if a row fails, none are kept.`,
        cmd: plan.summary,
        label: "Import",
      },
      onApprove: (approval) => void send(approval),
    });
  };

  const asking = useRef(false);
  const go = async () => {
    if (!cols || !file || errs || asking.current) return;
    asking.current = true;
    const plan = importPlan(engine, { schema, table }, cols, picks, file, emptyAs, 500, Object.fromEntries(enums.map((b) => [b.name, b.enumValues])));
    runRef.current = { id: "", plan, stopped: false };
    // what the guard would ask of an INSERT on this connection; nothing (None): it runs as is
    const a = plan.statements[0] ? await api.guardAsk(connId, plan.statements[0]).catch(() => null) : null;
    asking.current = false;
    if (a) ask(a);
    else void send(undefined);
  };

  const stop = () => {
    const r = runRef.current;
    if (!r?.id) return;
    r.stopped = true;
    void api.cancelQuery(r.id);
  };

  // ---- what the run view says ----
  const plan = runRef.current?.plan;
  const progress = (() => {
    if (!plan) return { from: 1, to: n, sent: 0 };
    const sent = before(plan, done);
    let i = done;
    while (i < plan.counts.length && plan.counts[i] == null) i++;
    const next = plan.counts[i] ?? 0;
    return { from: Math.min(sent + 1, plan.rows), to: Math.min(sent + next, plan.rows) || plan.rows, sent };
  })();
  /** the file's lines of statement i's rows, when it's a batch of them */
  const batchOf = (i: number | undefined) => {
    if (!plan || !file || i === undefined || plan.counts[i] == null) return null;
    const a = before(plan, i) + 1;
    const b = a + (plan.counts[i] ?? 1) - 1;
    return { a, b, la: data.lines[a - 1], lb: data.lines[b - 1] };
  };

  const head = (
    <header className="csv-head">
      <span className="csv-badge">
        <FolderInput {...ico} />
      </span>
      <div className="csv-head-text">
        <h2 id="csv-title">
          Import into <span className="csv-tname">{table}</span>
        </h2>
        <p className="csv-file">
          <span className="csv-fname">
            <FileDown {...ico} />
            <span>{loaded?.name ?? baseName(path)}</span>
          </span>
          {file && (
            <span className="csv-fmeta">
              {fmt(n)} {n === 1 ? "row" : "rows"}, {fmtSize(file.bytes)}
            </span>
          )}
          <button type="button" className="link csv-other" disabled={view.v !== "map"} onClick={() => void pickAnother()}>
            Pick another file…
          </button>
        </p>
      </div>
      <button type="button" className="icon-btn csv-x" aria-label="Close" title="Close  Esc" disabled={run} onClick={close}>
        <X {...ico} />
      </button>
    </header>
  );

  const mapView = (
    <div className="csv-view">
      <div className="csv-opts">
        <label className="csv-opt">
          Delimiter
          <span className="select-wrap">
            <select
              className="field"
              value={delim}
              onChange={(e) => {
                setDelim(e.target.value as Delim);
                setHeaderSet(null);
                setPicksSet(null);
              }}
            >
              {DELIMS.map(([d, l]) => (
                <option key={d} value={d}>
                  {l}
                  {d === loaded?.sniffed ? ", found" : ""}
                </option>
              ))}
            </select>
            <ChevronDown {...ico} className="ico select-chev" />
          </span>
        </label>
        <label className="csv-opt">
          Empty cells
          <span className="select-wrap">
            <select className="field" value={emptyAs} onChange={(e) => setEmptyAs(e.target.value as EmptyAs)}>
              <option value="null">Null</option>
              <option value="text">Empty text</option>
            </select>
            <ChevronDown {...ico} className="ico select-chev" />
          </span>
        </label>
        <label className="check csv-hdr">
          <input
            type="checkbox"
            checked={header}
            onChange={(e) => {
              setHeaderSet(e.target.checked);
              setPicksSet(null);
            }}
          />
          First row is a header
        </label>
      </div>
      {!cols || !file ? (
        <div className="csv-wait">
          {(tabInfoErr ?? infoErr) ? (
            <EmptyState size="sm" tone="error" icon={CircleX} title={<>Couldn't read the columns of {table}</>} extra={<pre className="db-says es-says">{tabInfoErr ?? infoErr}</pre>} />
          ) : (
            <ReadingState bare title={file ? `Reading the columns of ${table}` : "Reading the file"} />
          )}
        </div>
      ) : (
        <div className="csv-map-wrap">
          <table className="csv-map">
            <thead>
              <tr>
                <th scope="col">Column in {table}</th>
                <th scope="col">From the file</th>
                <th scope="col">First values</th>
                <th scope="col">Check</th>
              </tr>
            </thead>
            <tbody>
              {cols.map((c, i) => {
                const p = picks[i] ?? -1;
                const chk = checks[i];
                const ToneIcon = chk ? TONE_ICON[chk.tone] : CircleDot;
                const meta = [c.type, c.nullable ? "" : "not null", c.default ? `default ${c.default}` : ""].filter(Boolean).join(", ");
                return (
                  <tr key={c.name} data-tone={chk?.tone}>
                    <th scope="row">
                      <span className="csv-col">
                        {c.name}
                        {c.primary ? (
                          <span className="col-key" title="Primary key">
                            <KeyRound {...ico} />
                          </span>
                        ) : c.references ? (
                          <span className="col-key" title={`References ${c.references}`}>
                            <Link {...ico} />
                          </span>
                        ) : null}
                      </span>
                      <span className="csv-type">{meta}</span>
                    </th>
                    <td>
                      <span className="select-wrap csv-pick">
                        <select className="field" aria-label={`File column for ${c.name}`} data-out={p < 0 ? "" : undefined} value={p} onChange={(e) => setPick(i, Number(e.target.value))}>
                          {fileCols.map((h, j) => (
                            <option key={j} value={j}>
                              {h}
                            </option>
                          ))}
                          <option value={-1}>Leave out</option>
                        </select>
                        <ChevronDown {...ico} className="ico select-chev" />
                      </span>
                    </td>
                    <td className="csv-vals">
                      {p < 0 ? (
                        <span className="csv-none">Nothing from the file</span>
                      ) : (
                        rows.slice(0, 3).map((r, k) => {
                          const v = r[p] ?? "";
                          return v === "" ? (
                            <span key={k} className="null-pill">
                              null
                            </span>
                          ) : (
                            <code key={k} className="csv-v" title={v}>
                              {v}
                            </code>
                          );
                        })
                      )}
                    </td>
                    <td>
                      <div className="csv-chk">
                        <ToneIcon {...ico} />
                        <span>{chk ? ticks(chk.text) : null}</span>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      {cols && file && left.length > 0 && (
        <p className="csv-left">
          <CircleSlash {...ico} />
          <span>
            Not imported from the file:{" "}
            {left.map((j, k) => (
              <Fragment key={j}>
                {k > 0 && ", "}
                <code>{fileCols[j]}</code>
              </Fragment>
            ))}
          </span>
        </p>
      )}
    </div>
  );

  const total = plan?.rows ?? n;
  const runView = (
    <div className="csv-view csv-run">
      <div className="csv-run-top">
        <span className="spinner" />
        <strong>
          Sending rows {fmt(progress.from)} – {fmt(progress.to)}
        </strong>
        <span className="csv-run-of">of {fmt(total)}</span>
      </div>
      <div className="csv-bar" role="progressbar" aria-label="Rows sent" aria-valuemin={0} aria-valuemax={total} aria-valuenow={progress.sent}>
        <span style={{ transform: `scaleX(${total ? progress.sent / total : 0})` }} />
      </div>
      <p className="csv-run-note">
        <Layers {...ico} />
        <span>{noRollback ? "One statement after another" : "In one transaction"}{plan?.counts[0] ? `, ${fmt(plan.counts[0])} rows a statement` : ""}. {noRollback ? `${table} can't roll back, so rows sent before a Stop stay.` : "Stop rolls it back: nothing's kept."}</span>
      </p>
    </div>
  );

  /** the stopped and failed screens on a table with no rollback: what was sent is there, and importing again would add it twice */
  const stays = `${table} can't roll back, so rows sent before it stopped are still in it. Check the table before you import again.`;
  const endView = (() => {
    if (view.v === "failed") {
      const b = batchOf(view.statement);
      const says = view.out.says ?? view.out.message;
      return (
        <div className="csv-view csv-end">
          <EmptyState
            size="sm"
            tone="error"
            icon={CircleX}
            title={`${b ? (b.a === b.b ? `Row ${fmt(b.a)}` : `Rows ${fmt(b.a)} – ${fmt(b.b)}`) : "The import"} failed${noRollback ? "" : ", so nothing was imported"}`}
            line={
              <>
                {noRollback ? stays : `Rolled back. ${table} is as it was before the import.`}
                {b && b.la !== undefined ? ` A row on ${b.la === b.lb ? `line ${fmt(b.la)}` : `lines ${fmt(b.la)} – ${fmt(b.lb)}`} of the file didn't go in.` : ""}
              </>
            }
            extra={says ? <pre className="db-says es-says">{[says, view.out.hint].filter(Boolean).join("\n")}</pre> : undefined}
          />
        </div>
      );
    }
    if (view.v === "stopped")
      return (
        <div className="csv-view csv-end">
          <EmptyState
            size="sm"
            tone="match"
            icon={CircleStop}
            title={`${view.timeout ? "The statement timeout stopped it" : "Stopped"} at row ${fmt(progress.sent)} of ${fmt(total)}`}
            line={noRollback ? stays : "Rolled back. Nothing was imported."}
          />
        </div>
      );
    return null;
  })();

  const end = view.v === "failed" || view.v === "stopped";
  const foot = (
    <footer className="csv-foot">
      {view.v === "map" && (
        <p className="csv-tx" data-tone={errs ? "err" : noRollback ? "danger" : undefined}>
          {errs ? <CircleAlert {...ico} /> : noRollback ? <TriangleAlert {...ico} /> : <Layers {...ico} />}
          <span>
            {errs
              ? `${errs === 1 ? "1 column won't" : `${errs} columns won't`} go in as is. Fix the file, pick another file column, or leave ${errs === 1 ? "it" : "them"} out.`
              : noRollback
                ? `${table} can't roll back (its storage engine isn't transactional). Rows sent before a failure stay.`
                : "One transaction: if a row fails, none are kept."}
          </span>
        </p>
      )}
      {end && (
        <button type="button" className="btn csv-back" onClick={() => setView({ v: "map" })}>
          <ArrowLeft {...ico} />
          Back to the columns
        </button>
      )}
      {!run && (
        <button type="button" className="btn" onClick={close}>
          {end ? "Close" : "Cancel"}
        </button>
      )}
      {run && (
        <button type="button" className="btn btn--danger" onClick={stop}>
          <CircleStop {...ico} />
          Stop
        </button>
      )}
      {view.v === "map" && (
        <button type="button" className="btn btn--primary" disabled={!cols || !file || errs > 0 || n === 0} onClick={() => void go()}>
          <FolderInput {...ico} />
          <span>
            Import {fmt(n)} {n === 1 ? "row" : "rows"}
          </span>
        </button>
      )}
    </footer>
  );

  return (
    <Dialog onClose={close} className="csv" head={head} labelledBy="csv-title" footer={foot}>
      {view.v === "map" ? mapView : run ? runView : endView}
    </Dialog>
  );
}

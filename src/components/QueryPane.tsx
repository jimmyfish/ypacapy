import "./QueryPane.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isDirty, useCurrent, useStore } from "../store";
import { family } from "../lib/engines";
import { caps, ENGINE_NAME } from "../lib/caps";
import { addrOf } from "../lib/connSpec";
import { applyEdit } from "../lib/textEdit";
import { scanHint } from "../lib/complete";
import { api, errText } from "../lib/api";
import { pagesOn, readsStrong } from "../lib/runState";
import type { QueryTab } from "../types";
import { FoldBtn, QueryResults, type Fold } from "./QueryResults";
import { CodeEditor, HIGHLIGHT_LIMIT, type Completer, type Spot } from "./CodeEditor";
import { serverSpot } from "../lib/lint";
import { Braces, ChevronDown, CircleCheck, ListTree, LoaderCircle, ScanSearch, WandSparkles, ico, icoC } from "./Icon";
import { RefreshBtn, RunGroup } from "./RunKit";
import { EngineTag } from "./EngineIcon";
import { keyLabel } from "../lib/platform";
import { dragResize } from "../lib/dragResize";
import { useModKey, useRunKey } from "../lib/useRunKey";
import { calm } from "../lib/motion";
import { fillVars, findVars, type VarValue } from "../lib/vars";
import { VarsForm } from "./VarsForm";

/** The connection's database and schema pickers, inside the query line's filled field. */
function CtxSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  const opts = options.includes(value) || !value ? options : [value, ...options];
  // one choice, e.g. a connection limited to its database: a label, not a menu
  if (value && opts.length <= 1)
    return (
      // biome-ignore lint/a11y/useSemanticElements: an inline label inside the query line; a <fieldset> brings UA border, padding and min-width
      <span className="ctx-select ctx-fixed" role="group" aria-label={label}>
        {value}
      </span>
    );
  return (
    <span className="ctx-select">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {!value && <option value="">(none)</option>}
        {opts.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      <ChevronDown {...ico} />
    </span>
  );
}

/** Reads on the query line, where reads pick their consistency (DynamoDB), in its words */
const READS = ["Eventually consistent", "Strongly consistent"];

/** tab: the query tab whose line this is (Reads are kept per query tab) */
export function QueryContext({ tab }: { tab?: QueryTab }) {
  const { conn, session } = useCurrent();
  const st = useStore.getState();
  if (!conn || !session) return null;
  const info = session.info;
  // the engine's own chip over its family's (Oracle: the service or SID, titled from the connection): family() has it
  const ctx = family(conn.engine).ctx;
  const can = caps(conn.engine);
  // Supabase: which pooler the connection goes through; nothing for the direct host
  const chip = can.chip?.(conn);
  return (
    <div className="ctx">
      <EngineTag engine={conn.engine} />
      <strong>{conn.name}</strong>
      {chip && (
        <span className="ctx-chip" title={chip.title}>
          {chip.text}
        </span>
      )}
      {can.scope === "region" ? (
        // one region per connection (DynamoDB), nothing to pick
        info && (
          <>
            <span className="sep">/</span>
            <span className="dy-region">{session.schema || info.defaultSchema}</span>
          </>
        )
      ) : (
        <>
          {/* Redis: the connection's own database; Elasticsearch: the cluster's name; Qdrant: its version; Oracle: the
              service (or SID) it goes to, as a chip, then the schema picker. None to pick */}
          {ctx && info && ctx.text(session.database) && (
            <>
              {ctx.look === "slash" && <span className="sep">/</span>}
              <span className={ctx.look === "pill" ? "ctx-chip ctx-db" : "ctx-db"} title={ctx.title(conn)}>
                {ctx.text(session.database)}
              </span>
            </>
          )}
          {!ctx && addrOf(conn.engine) !== "file" && info && (
            <>
              <span className="sep">/</span>
              <CtxSelect label={can.db} value={session.database} options={info.databases} onChange={(v) => void st.setDatabase(v)} />
            </>
          )}
        </>
      )}
      {can.scope === "schemaPick" && info && (
        <>
          <span className="sep">/</span>
          <CtxSelect label="Schema" value={session.schema} options={info.schemas} onChange={(v) => st.setSchema(v)} />
        </>
      )}
      {/* Reads is the query tab's, starting at the connection's own */}
      {can.itemReads?.consistent && tab && <CtxSelect label="Reads" value={READS[readsStrong(tab, conn) ? 1 : 0]} options={READS} onChange={(v) => st.updateTab(tab.id, "query", { strongReads: v === READS[1] })} />}
    </div>
  );
}

/** which button a run is for: a gutter play (its statement's index), Run all, or none */
type RunBy = number | "all" | null;
/** a SQL statement's lines (0-based) and where its first token starts, the offset its play asks statementAt about */
type SqlSpan = { from: number; to: number; at: number };

/** where line n (0-based) starts in text */
function lineStart(text: string, n: number): number {
  let at = 0;
  for (let i = 0; i < n; i++) {
    const nl = text.indexOf("\n", at);
    if (nl < 0) break;
    at = nl + 1;
  }
  return at;
}

/** Rust's [from, to, first] as lines. Two statements starting on one line: the first gets the play */
function sqlSpansOf(text: string, raw: [number, number, number][]): SqlSpan[] {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  const lineOf = (at: number) => {
    let lo = 0;
    let hi = starts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (starts[mid] <= at) lo = mid;
      else hi = mid - 1;
    }
    return lo;
  };
  const out: SqlSpan[] = [];
  for (const [, end, first] of raw) {
    const from = lineOf(first);
    if (out.length && out[out.length - 1].from === from) continue;
    out.push({ from, to: Math.max(from, lineOf(end - 1)), at: first });
  }
  return out;
}

export function QueryPane({ tab }: { tab: QueryTab }) {
  const { conn, session } = useCurrent();
  const editor = useRef<HTMLTextAreaElement>(null);
  // autocomplete reads the schema tree and the column cache; it changes only when those do, not per keystroke
  const engine = conn?.engine;
  // the console's language: its colours, the statement ⌘↵ runs, its formatter, the empty editor's lines
  const fam = family(engine);
  const hint = fam.hint(engine ? ENGINE_NAME[engine] : "the database");
  const { status, schema, info, tree, columns } = session ?? {};
  const complete = useMemo<Completer | undefined>(() => {
    // SQL only: documents, keys and requests declare no columns
    if (!engine || !fam.complete || status !== "open" || !schema || !tree || !columns) return undefined;
    return {
      engine,
      schema,
      schemas: info?.schemas.length ? info.schemas : Object.keys(tree),
      tables: (s) => (tree[s]?.state === "loaded" ? tree[s].data?.tables : undefined),
      columns: (s, t) => columns[`${s}.${t}`],
      load: (s, t) => useStore.getState().loadColumns(s, t),
    };
  }, [engine, fam, status, schema, info, tree, columns]);
  // an engine that scans (DynamoDB): a select whose where doesn't give the table's partition key reads with a scan;
  // said before it runs, from what autocomplete knows (the tree and the columns cache). A table not in the cache yet
  // is read once, as autocomplete would read it
  const scans = caps(engine).itemReads?.scans;
  const scan = useMemo(() => {
    if (!scans || status !== "open" || !schema || !tree || !columns) return null;
    return scanHint(tab.sql, { schema, tables: (s) => (tree[s]?.state === "loaded" ? tree[s].data?.tables : undefined), columns: (s, t) => columns[`${s}.${t}`] });
  }, [scans, status, schema, tree, columns, tab.sql]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: keyed on the table to load, so each table is read once, not on every new scan object
  useEffect(() => {
    if (scan?.kind === "load") useStore.getState().loadColumns(scan.schema, scan.table);
  }, [scan?.kind === "load" ? `${scan.schema}.${scan.table}` : ""]);
  // why it's a scan, in the engine's words
  const scanWhy = scan?.kind === "scan" && scans ? scans.why(scan) : null;
  // Format goes through applyEdit, like Tab and the comment toggle, so ⌘Z brings the text back as typed
  const formatEditor = () => {
    const el = editor.current;
    if (!conn || !fam.format || !tab.sql.trim()) return;
    let next: string;
    try {
      next = fam.format(tab.sql, conn.engine);
    } catch (e) {
      st.showToast(`Could not format: ${e instanceof Error ? e.message.split("\n")[0] : String(e)}`);
      return;
    }
    if (next === tab.sql) return;
    if (el) applyEdit(el, { from: 0, to: el.value.length, text: next, sel: [next.length, next.length] }, (sql) => st.updateTab(tab.id, "query", { sql }));
    else st.updateTab(tab.id, "query", { sql: next });
  };
  const [ratio, setRatio] = useState(1);
  const st = useStore.getState();
  const savedVars = useStore((s) => (tab.savedId ? s.saved.find((q) => q.id === tab.savedId)?.vars : undefined));
  const busy = tab.run.status === "running";
  // who started the run: a play (its index), Run all, or null (⌘↵, or a run from elsewhere). Kept after it lands, so
  // the result's Run again or a page turns the same button
  const [by, setBy] = useState<RunBy>(null);
  // an edit moves the statements: a later Run again or page turn no longer belongs to that play
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset on the text changing only, not on busy
  useEffect(() => {
    if (!busy) setBy(null);
  }, [tab.sql]);
  // the mouse is on Run all: every statement is banded
  const [allHot, setAllHot] = useState(false);
  // Fold: one pane at a time, so folding the second opens the first; the drag ratio stays and comes back with it
  const fold = tab.fold;
  const toggleFold = (which: Fold) => st.updateTab(tab.id, "query", { fold: fold === which ? undefined : which });
  // a run never answers into a folded pane: the store opens the results when one starts (patchTab)

  // Folding slides (QueryPane.css): each pane's floor is its title line or tab strip (--fold-ed, --fold-res, measured
  // here), so a fold is its flex-grow going to 0 while the other takes the room; data-moving clips both panes for the
  // slide only, data-drag (startDrag) turns the slide off while the divider is dragged
  const body = useRef<HTMLDivElement>(null);
  const live = !!session;
  // biome-ignore lint/correctness/useExhaustiveDependencies: live is the trigger: the panes' heads change when a session starts or ends, so the floors are measured again
  useLayoutEffect(() => {
    const wb = body.current;
    const top = wb?.querySelector<HTMLElement>(":scope > .req-pane");
    const res = wb?.querySelector<HTMLElement>(":scope > .response");
    const edHead = top?.querySelector<HTMLElement>(":scope > .req-title");
    const resHead = res?.querySelector<HTMLElement>(":scope > .subtabs");
    if (!wb || !top || !res || !edHead || !resHead) return;
    const floor = (pane: HTMLElement, head: HTMLElement) => {
      const cs = getComputedStyle(pane);
      return `${head.getBoundingClientRect().bottom - pane.getBoundingClientRect().top + parseFloat(cs.paddingBottom) + parseFloat(cs.borderBottomWidth)}px`;
    };
    const floors = () => {
      wb.style.setProperty("--fold-ed", floor(top, edHead));
      wb.style.setProperty("--fold-res", floor(res, resHead));
    };
    floors();
    const ro = new ResizeObserver(floors);
    ro.observe(edHead);
    ro.observe(resHead);
    return () => ro.disconnect();
  }, [live]);
  const foldWas = useRef(fold);
  useLayoutEffect(() => {
    const wb = body.current;
    if (foldWas.current === fold) return;
    foldWas.current = fold;
    if (!wb || calm()) return;
    wb.dataset.moving = "";
    const t = setTimeout(() => delete wb.dataset.moving, 260);
    return () => {
      clearTimeout(t);
      delete wb.dataset.moving;
    };
  }, [fold]);

  const selection = () => {
    const el = editor.current;
    return el && el.selectionEnd > el.selectionStart ? tab.sql.slice(el.selectionStart, el.selectionEnd) : "";
  };
  // query variables (T33): Run, Run all and Explain ask for their values first (the form under Run). leaving: it fades
  // out. While it's open, the key or button of its own kind submits it
  // by: which button the run is for (a play's index, or Run all), so that one turns once it starts
  const [ask, setAsk] = useState<{ mode: "run" | "explain"; sql: string; by?: RunBy; leaving?: boolean } | null>(null);
  const asking = ask && !ask.leaving ? ask.mode : null;
  const varsForm = useRef<HTMLFormElement>(null);
  // after a failed run, the spot the server named, underlined while the text there still reads as it ran (SQL only)
  const spot = useMemo<Spot | null>(() => {
    const r = tab.run;
    if (!fam.complete || !engine || r.status !== "done" || r.outcome.kind !== "error" || r.sql === undefined) return null;
    const s = serverSpot(tab.sql, r.sql, r.outcome, engine);
    return s && { ...s, by: caps(engine).says ?? caps(engine).name };
  }, [fam, engine, tab.sql, tab.run]);
  const varCount = useMemo(() => (fam.complete ? findVars(tab.sql).length : 0), [fam, tab.sql]);
  const closeAsk = () => setAsk((a) => (!a || calm() ? null : { ...a, leaving: true }));
  // true: it has variables, so the form asks for them first
  const asks = (mode: "run" | "explain", sql: string, by: RunBy = null) => {
    if (!fam.complete || !findVars(sql).length) {
      if (ask) closeAsk();
      return false;
    }
    setAsk({ mode, sql, by });
    return true;
  };
  const runVars = (values: Record<string, VarValue>) => {
    if (!ask || !engine) return;
    const sql = fillVars(ask.sql, findVars(ask.sql), values, engine);
    st.keepVars(tab.id, values);
    if (ask.mode === "run") {
      setBy(ask.by ?? null);
      void st.run(tab.id, { sql });
    } else void st.explain(tab.id, { stmt: sql, analyze: false });
    closeAsk();
    editor.current?.focus();
  };
  const runAll = () => {
    if (asking === "run") return varsForm.current?.requestSubmit();
    if (asks("run", tab.sql, "all")) return;
    setBy("all");
    void st.run(tab.id);
  };
  // ⌘↵ (or ⇧⌘E) while the statement at the cursor is still being looked for does nothing: one run per press, and the
  // button that asked shows busy
  const finding = useRef(false);
  const [looking, setLooking] = useState<"run" | "explain" | null>(null);
  // the selection when there is one, else the statement the cursor is in; null: none, or it couldn't be found
  const statementHere = async (why: "run" | "explain"): Promise<string | null> => {
    if (finding.current || !engine) return null;
    const at = editor.current?.selectionStart ?? tab.sql.length;
    // the text as it is now: the statement runs as ⌘↵ found it, whatever is typed while Rust looks
    const { sql } = tab;
    let s = selection();
    if (!s.trim()) {
      // SQL asks the guard, which splits by the engine's own rules (Oracle: at a / line first, so a PL/SQL block runs
      // whole; SQL Server: at GO lines); the other families find it in JS
      finding.current = true;
      setLooking(why);
      try {
        if (fam.at) s = fam.at(sql, at);
        else {
          const r = await api.statementAt(sql, at, engine);
          s = r ? sql.slice(r[0], r[1]) : "";
        }
      } catch (e) {
        st.showToast(`Couldn't find the statement at the cursor: ${errText(e)}`);
        return null;
      } finally {
        finding.current = false;
        setLooking(null);
      }
    }
    return s.trim() ? s : null;
  };
  const runSel = async () => {
    if (asking === "run") return varsForm.current?.requestSubmit();
    const { id } = tab;
    const s = await statementHere("run");
    if (!s || asks("run", s)) return;
    setBy(null);
    void st.run(id, { sql: s });
  };

  // ---- the gutter's plays: one on each statement's first line runs that statement, as ⌘↵ with the caret in it would
  // (a selection doesn't change it). The other families split in JS; SQL asks Rust, which splits as the run does
  // (guard::statement_spans), a moment after the typing stops
  const plainText = tab.sql.length > HIGHLIGHT_LIMIT;
  const jsSpans = useMemo(() => (fam.spans && !plainText ? fam.spans(tab.sql) : []), [fam, tab.sql, plainText]);
  const [sqlSpans, setSqlSpans] = useState<SqlSpan[]>([]);
  useEffect(() => {
    if (fam.at || !engine || plainText) return setSqlSpans((p) => (p.length ? [] : p));
    const text = tab.sql;
    let stale = false;
    const t = setTimeout(() => {
      api
        .statementSpans(text, engine)
        .then((r) => !stale && setSqlSpans(sqlSpansOf(text, r)))
        .catch(() => !stale && setSqlSpans([]));
    }, 150);
    return () => {
      stale = true;
      clearTimeout(t);
    };
  }, [fam, engine, tab.sql, plainText]);
  const spans = fam.at ? jsSpans : sqlSpans;
  const play = async (i: number) => {
    const sp = spans[i];
    if (!sp || !engine || busy || finding.current) return;
    // the text as it is now: a play never runs what was there before the last keystroke
    const { id, sql } = tab;
    let s = "";
    if (fam.at) s = fam.at(sql, lineStart(sql, sp.from));
    else {
      finding.current = true;
      try {
        const r = await api.statementAt(sql, (sp as SqlSpan).at, engine);
        s = r ? sql.slice(r[0], r[1]) : "";
      } catch (e) {
        st.showToast(`Couldn't find the statement: ${errText(e)}`);
        return;
      } finally {
        finding.current = false;
      }
    }
    if (!s.trim() || asks("run", s, i)) return;
    setBy(i);
    void st.run(id, { sql: s });
  };
  // the tools bar's "N variables": the form for what Run would run; open, it closes
  const varsBtn = async () => {
    if (asking) return closeAsk();
    const s = await statementHere("run");
    if (s && !asks("run", s)) st.showToast("The statement at the cursor has no variables.");
  };
  // Explain (T30), on the engines that plan: the statement ⌘↵ would run, planned only (nothing runs)
  const explains = !!caps(engine).explain;
  const planBusy = tab.plan?.status === "running";
  const explainSel = async () => {
    if (!explains || planBusy || busy) return;
    if (asking === "explain") return varsForm.current?.requestSubmit();
    const { id } = tab;
    const s = await statementHere("explain");
    if (s && !asks("explain", s)) void st.explain(id, { stmt: s, analyze: false });
  };

  // ⌘↵ runs the selection or the statement at the cursor, ⇧⌘↵ everything, wherever the focus is in this tab
  useRunKey((e) => (e.shiftKey ? runAll() : void runSel()));
  // ⇧⌘E plans it; on an engine with no Explain the key goes by
  useModKey((e) => explains && e.shiftKey && !e.altKey && e.key.toLowerCase() === "e", () => void explainSel());

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = e.currentTarget;
    const wb = d.parentElement!;
    const box = wb.getBoundingClientRect();
    // no slide while dragging: the panes follow the pointer
    wb.dataset.drag = "";
    // Snap: dragged to within SNAP px of the editor's top (under Run and the title line) or of the results' strip, the
    // pane dims; let go there and it folds. The ratio goes back to where the drag began, so it opens at its old size.
    // From a folded pane, dragging out of its snap zone opens it; a nudge that stays in the zone leaves it folded.
    const SNAP = 40;
    const start = ratio;
    // the title line's bottom is the editor's top, folded or not (the section has no top padding)
    const editorTop = (wb.querySelector(".req-pane > .req-title")?.getBoundingClientRect().bottom ?? box.top) - box.top;
    const stripH = wb.querySelector(".response > .subtabs")?.getBoundingClientRect().height ?? 0;
    let folded: Fold | null = fold ?? null;
    let snap: Fold | null = null;
    const move = (ev: PointerEvent) => {
      const y = ev.clientY - box.top;
      snap = y < editorTop + SNAP ? "editor" : box.height - y - d.offsetHeight < stripH + SNAP ? "results" : null;
      if (folded && snap === folded) return;
      if (folded) {
        st.updateTab(tab.id, "query", { fold: undefined });
        folded = null;
      }
      if (snap) wb.dataset.snap = snap;
      else delete wb.dataset.snap;
      setRatio(Math.max(0.3, Math.min(3, (y / Math.max(1, box.height - y)) * 1.1)));
    };
    const up = (ev: PointerEvent) => {
      delete wb.dataset.snap;
      // the drag is over: a fold on release slides
      delete wb.dataset.drag;
      if (snap && snap !== folded && ev.type === "pointerup") {
        setRatio(start);
        st.updateTab(tab.id, "query", { fold: snap });
      }
    };
    dragResize(e, move, up);
  };

  const rename = () =>
    st.openModal({
      kind: "prompt",
      title: "Rename query",
      message: "The name shows on its tab.",
      label: "Name",
      fieldIcon: "square-code",
      confirmLabel: "Rename",
      initial: tab.title,
      onSubmit: (title) => {
        st.updateTab(tab.id, "query", { title });
        if (tab.savedId) void st.saveTab(tab.id, title);
      },
    });

  const saved = !!tab.savedId && !isDirty(tab);
  // one run per tab: while one is out (or a plan), every play and Run all are off
  const runOff = session?.status !== "open" || planBusy || busy;
  // a run started under the mouse turns Run all off, and a disabled button may never hear the mouse leave
  if (allHot && runOff) setAllHot(false);
  // a run ypacapy added the row limit to (it pages); Redis never does
  const pagedRun = pagesOn(tab.run.outcome, tab.offset ?? 0, engine);
  if (!session) return null;
  return (
    <div className="work-body" data-fold={fold} ref={body}>
      {/* the folded editor's flex-grow goes to 0 (and slides); folded results keep the editor's ratio */}
      <div className="req-pane" style={{ flexGrow: fold === "editor" ? 0 : ratio }}>
        <div className="request-line">
          <div className="url-field">
            <QueryContext tab={tab} />
          </div>
          {/* Saved and unchanged, Save reads "Saved" and does nothing; one width either way, so Run stays put */}
          <button
            type="button"
            className="btn btn--save"
            data-saved={saved}
            disabled={saved}
            title={saved ? "No changes since the last save" : `Save  ${keyLabel("⌘S")}`}
            onClick={() => void st.saveTab(tab.id)}
          >
            {saved && <CircleCheck {...icoC("save-ico")} />}
            {saved ? "Saved" : "Save"}
          </button>
          {/* a paged run: Refresh runs the page on screen again */}
          {pagedRun && <RefreshBtn title="Run this page again" disabled={busy || session.status !== "open"} onClick={() => void st.page(tab.id, tab.offset ?? 0)} />}
          {/* Explain plans what Run would run; while it plans, neither button starts */}
          {explains && (
            <button
              type="button"
              className="btn xp-explain"
              aria-busy={(planBusy && !tab.plan?.analyze) || looking === "explain" || undefined}
              disabled={session.status !== "open" || busy || planBusy}
              title={`Plan the statement at the cursor. Nothing runs  ${keyLabel("⇧⌘E")}`}
              onClick={() => void explainSel()}
            >
              {(planBusy && !tab.plan?.analyze) || looking === "explain" ? <LoaderCircle {...icoC("run-spin")} /> : <ListTree {...ico} />}
              <span>Explain</span>
              <span className="run-kbd" aria-hidden="true">
                {keyLabel("⇧⌘E")}
              </span>
            </button>
          )}
          {/* Run all: the whole editor, as ⇧⌘↵; one statement is its play in the gutter, or ⌘↵. The values form opens under it */}
          <div className="qv-anchor">
            <RunGroup all busy={busy && by === "all"} disabled={runOff} onRun={runAll} kbd={keyLabel("⇧⌘↵")} onHover={setAllHot} />
            {ask && engine && (
              <VarsForm
                sql={ask.sql}
                mode={ask.mode}
                engine={engine}
                title={tab.title}
                saved={!!tab.savedId}
                // a restored tab has none yet: its saved query's
                initial={tab.varValues ?? (savedVars as Record<string, VarValue> | undefined)}
                complete={complete}
                formRef={varsForm}
                leaving={ask.leaving}
                onSubmit={runVars}
                onCancel={() => {
                  closeAsk();
                  body.current?.querySelector<HTMLElement>(".qv-anchor .btn--run")?.focus();
                }}
                onGone={() => setAsk((a) => (a?.leaving ? null : a))}
              />
            )}
          </div>
        </div>
        <div className="req-title">
          <button type="button" className="name" title="Rename" onClick={rename}>
            {tab.title}
          </button>
          <span className="path">{tab.savedId ? `Saved queries${tab.savedFolder ? ` / ${tab.savedFolder}` : ""}` : "Not saved"}</span>
          <FoldBtn which="editor" fold={fold} onFold={toggleFold} />
        </div>
        <div className="section">
          <CodeEditor
            ref={editor}
            value={tab.sql}
            onChange={(sql) => st.updateTab(tab.id, "query", { sql })}
            label={`${fam.editor} editor, ${tab.title}`}
            complete={complete}
            highlight={fam.syntax.highlight}
            comment={fam.syntax.comment}
            spot={spot}
            plays={{ spans, running: busy && typeof by === "number" ? by : null, disabled: runOff, bandAll: (allHot && !runOff) || (busy && by === "all"), onPlay: (i) => void play(i) }}
            empty={
              <>
                <strong>{hint.title}</strong>
                <span>{hint.line}</span>
              </>
            }
            tools={
              !fam.format && !scanWhy && !varCount ? undefined : (
                <>
                  {fam.format && (
                    <button type="button" className="btn btn--quiet" onClick={formatEditor}>
                      <WandSparkles {...ico} />
                      Format
                    </button>
                  )}
                  {varCount > 0 && (
                    <button type="button" className="btn btn--quiet qv-count" title="Fill in the values. Run asks for them too" aria-expanded={!!asking} onClick={() => void varsBtn()}>
                      <Braces {...ico} />
                      {varCount} variable{varCount === 1 ? "" : "s"}
                    </button>
                  )}
                  {scanWhy && (
                    <span className="dy-hint" title={`${scanWhy[0].toUpperCase()}${scanWhy.slice(1)}, so ${caps(engine).name} reads every item to find these`}>
                      <ScanSearch {...ico} />
                      A scan: {scanWhy}
                    </span>
                  )}
                </>
              )
            }
          />
        </div>
      </div>
      {/* the divider stays while a pane is folded: drag it out, or press an arrow key, and the pane opens again */}
      {/* biome-ignore lint/a11y/useSemanticElements: a focusable, draggable divider; an <hr> can't take focus or keys and would pick up UA rule styling */}
      <div
        className="divider"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize panes"
        aria-valuenow={fold === "editor" ? 0 : fold === "results" ? 100 : Math.round((ratio / (ratio + 1)) * 100)}
        tabIndex={0}
        onPointerDown={startDrag}
        onKeyDown={(e) => {
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            if (fold) st.updateTab(tab.id, "query", { fold: undefined });
            else setRatio((r) => (e.key === "ArrowUp" ? Math.max(0.3, r * 0.9) : Math.min(3, r * 1.1)));
          }
          // Home folds the editor, End the results (a splitter's min and max)
          const which = e.key === "Home" ? "editor" : e.key === "End" ? "results" : null;
          if (!which) return;
          e.preventDefault();
          st.updateTab(tab.id, "query", { fold: which });
        }}
      />
      <QueryResults tab={tab} onFold={toggleFold} onExplain={explains ? () => void explainSel() : undefined} />
    </div>
  );
}

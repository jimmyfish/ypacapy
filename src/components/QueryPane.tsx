import "./QueryPane.css";
import { useEffect, useMemo, useRef, useState } from "react";
import { isDirty, useCurrent, useStore } from "../store";
import { family } from "../lib/engines";
import { caps, ENGINE_LABEL, ENGINE_NAME, isFile, PORTS } from "../lib/caps";
import { supabaseWay } from "../lib/supabase";
import { applyEdit } from "../lib/textEdit";
import { scanHint } from "../lib/complete";
import { api, errText } from "../lib/api";
import { pagesOn } from "../lib/runState";
import type { QueryTab } from "../types";
import { FoldBtn, QueryResults, type Fold } from "./QueryResults";
import { CodeEditor, type Completer } from "./CodeEditor";
import { ChevronDown, CircleCheck, ScanSearch, WandSparkles, ico, icoC } from "./Icon";
import { RefreshBtn, RunGroup } from "./RunKit";
import { keyLabel } from "../lib/platform";
import { dragResize } from "../lib/dragResize";
import { useRunKey } from "../lib/useRunKey";

/** "a", "a and b", "a, b and c" */
const listAnd = (w: string[]) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} and ${w[w.length - 1]}`);

/** The connection's database and schema pickers, inside the query line's filled field. */
function CtxSelect({ label, value, options, onChange }: { label: string; value: string; options: string[]; onChange: (v: string) => void }) {
  const opts = options.includes(value) || !value ? options : [value, ...options];
  // one choice, e.g. a connection limited to its database: a label, not a menu
  if (value && opts.length <= 1)
    return (
      <span className="ctx-select ctx-fixed" aria-label={label}>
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

/** DynamoDB's Reads on the query line, in its words */
const READS = ["Eventually consistent", "Strongly consistent"];

/** tabId: the query tab whose line this is (DynamoDB keeps its Reads per query tab) */
export function QueryContext({ tabId }: { tabId?: string }) {
  const { conn, session } = useCurrent();
  const strong = useStore((s) => (tabId ? s.strongReads[tabId] : undefined));
  const st = useStore.getState();
  if (!conn || !session) return null;
  const info = session.info;
  // the engine's own chip over its family's (Oracle: the service or SID, titled from the connection): family() has it
  const ctx = family(conn.engine).ctx;
  const way = conn.engine === "supabase" ? supabaseWay(conn.host, conn.port ?? PORTS.supabase) : null;
  const sbPool = way === "direct" ? null : way;
  // DynamoDB: one region per connection, nothing to pick; Reads is the query tab's, starting at the connection's own
  if (conn.engine === "dynamodb")
    return (
      <div className="ctx">
        <span className={`e e-${conn.engine}`}>{ENGINE_LABEL[conn.engine]}</span>
        <strong>{conn.name}</strong>
        {info && (
          <>
            <span className="sep">/</span>
            <span className="dy-region">{session.schema || info.defaultSchema}</span>
          </>
        )}
        {tabId && <CtxSelect label="Reads" value={READS[(strong ?? conn.strongReads) ? 1 : 0]} options={READS} onChange={(v) => st.setStrongReads(tabId, v === READS[1])} />}
      </div>
    );
  return (
    <div className="ctx">
      <span className={`e e-${conn.engine}`}>{ENGINE_LABEL[conn.engine]}</span>
      <strong>{conn.name}</strong>
      {/* Supabase: which pooler the connection goes through (a SET lasts only on the Session one); nothing for the
          direct host */}
      {sbPool && (
        <span className="ctx-chip" title={`${conn.host ?? "localhost"}:${conn.port ?? PORTS.supabase}`}>
          {sbPool}
        </span>
      )}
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
      {!ctx && !isFile(conn.engine) && info && (
        <>
          <span className="sep">/</span>
          <CtxSelect label={caps(conn.engine).db} value={session.database} options={info.databases} onChange={(v) => void st.setDatabase(v)} />
        </>
      )}
      {caps(conn.engine).schemaPick && info && (
        <>
          <span className="sep">/</span>
          <CtxSelect label="Schema" value={session.schema} options={info.schemas} onChange={(v) => st.setSchema(v)} />
        </>
      )}
    </div>
  );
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
  // DynamoDB: a select whose where doesn't give the table's partition key reads with a scan; said before it runs,
  // from what autocomplete knows (the tree and the columns cache). A table not in the cache yet is read once, as
  // autocomplete would read it
  const scan = useMemo(() => {
    if (engine !== "dynamodb" || status !== "open" || !schema || !tree || !columns) return null;
    return scanHint(tab.sql, { schema, tables: (s) => (tree[s]?.state === "loaded" ? tree[s].data?.tables : undefined), columns: (s, t) => columns[`${s}.${t}`] });
  }, [engine, status, schema, tree, columns, tab.sql]);
  useEffect(() => {
    if (scan?.kind === "load") useStore.getState().loadColumns(scan.schema, scan.table);
  }, [scan?.kind === "load" ? `${scan.schema}.${scan.table}` : ""]);
  const scanSaid =
    scan?.kind !== "scan" ? null : scan.attrs.length ? `${listAnd(scan.attrs)} ${scan.attrs.length === 1 ? "isn't a key" : "aren't keys"} of ${scan.table}` : `the where doesn't give ${scan.key}, the partition key of ${scan.table}, with =`;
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
  const busy = tab.run.status === "running";
  // Fold: one pane at a time, so folding the second opens the first; the drag ratio stays and comes back with it
  const fold = tab.fold;
  const toggleFold = (which: Fold) => st.updateTab(tab.id, "query", { fold: fold === which ? undefined : which });
  // a run never answers into a folded pane: the store opens the results when one starts (patchTab)

  const selection = () => {
    const el = editor.current;
    return el && el.selectionEnd > el.selectionStart ? tab.sql.slice(el.selectionStart, el.selectionEnd) : "";
  };
  const runAll = () => void st.run(tab.id);
  // ⌘↵ while the statement at the cursor is still being looked for does nothing: one run per press, and Run shows busy
  const finding = useRef(false);
  const [looking, setLooking] = useState(false);
  // the selection when there is one, else the statement the cursor is in
  const runSel = async () => {
    if (finding.current || !engine) return;
    const at = editor.current?.selectionStart ?? tab.sql.length;
    // the text as it is now: the statement runs as ⌘↵ found it, whatever is typed while Rust looks
    const { id, sql } = tab;
    let s = selection();
    if (!s.trim()) {
      // SQL asks the guard, which splits by the engine's own rules (Oracle: at a / line first, so a PL/SQL block runs
      // whole; SQL Server: at GO lines); the other families find it in JS
      finding.current = true;
      setLooking(true);
      try {
        if (fam.at) s = fam.at(sql, at);
        else {
          const r = await api.statementAt(sql, at, engine);
          s = r ? sql.slice(r[0], r[1]) : "";
        }
      } catch (e) {
        st.showToast(`Couldn't find the statement at the cursor: ${errText(e)}`);
        return;
      } finally {
        finding.current = false;
        setLooking(false);
      }
    }
    if (s.trim()) void st.run(id, { sql: s });
  };

  // ⌘↵ runs the selection or the statement at the cursor, ⇧⌘↵ everything, wherever the focus is in this tab
  useRunKey((e) => (e.shiftKey ? runAll() : void runSel()));

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = e.currentTarget;
    const wb = d.parentElement!;
    const body = wb.getBoundingClientRect();
    // Snap: dragged to within SNAP px of the editor's top (under Run and the title line) or of the results' strip, the
    // pane dims; let go there and it folds. The ratio goes back to where the drag began, so it opens at its old size.
    // From a folded pane, dragging out of its snap zone opens it; a nudge that stays in the zone leaves it folded.
    const SNAP = 40;
    const start = ratio;
    // the title line's bottom is the editor's top, folded or not (the section has no top padding)
    const editorTop = (wb.querySelector(".req-pane > .req-title")?.getBoundingClientRect().bottom ?? body.top) - body.top;
    const stripH = wb.querySelector(".response > .subtabs")?.getBoundingClientRect().height ?? 0;
    let folded: Fold | null = fold ?? null;
    let snap: Fold | null = null;
    const move = (ev: PointerEvent) => {
      const y = ev.clientY - body.top;
      snap = y < editorTop + SNAP ? "editor" : body.height - y - d.offsetHeight < stripH + SNAP ? "results" : null;
      if (folded && snap === folded) return;
      if (folded) {
        st.updateTab(tab.id, "query", { fold: undefined });
        folded = null;
      }
      if (snap) wb.dataset.snap = snap;
      else delete wb.dataset.snap;
      setRatio(Math.max(0.3, Math.min(3, (y / Math.max(1, body.height - y)) * 1.1)));
    };
    const up = (ev: PointerEvent) => {
      delete wb.dataset.snap;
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
  // a run ypacapy added the row limit to (it pages); Redis never does
  const pagedRun = pagesOn(tab.run.outcome, tab.offset ?? 0, engine);
  if (!session) return null;
  return (
    <div className="work-body" data-fold={fold}>
      <div className="req-pane" style={fold ? undefined : { flexGrow: ratio }}>
        <div className="request-line">
          <div className="url-field">
            <QueryContext tabId={tab.id} />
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
          {/* the click does what ⌘↵ does; ⇧⌘↵ runs the whole editor */}
          <RunGroup busy={busy || looking} disabled={session.status !== "open"} onRun={() => void runSel()} kbd={keyLabel("⌘↵")} />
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
            empty={
              <>
                <strong>{hint.title}</strong>
                <span>{hint.line}</span>
              </>
            }
            tools={
              !fam.format && !scanSaid ? undefined : (
                <>
                  {fam.format && (
                    <button type="button" className="btn btn--quiet" onClick={formatEditor}>
                      <WandSparkles {...ico} />
                      Format
                    </button>
                  )}
                  {scanSaid && (
                    <span className="dy-hint" title={`${scanSaid[0].toUpperCase()}${scanSaid.slice(1)}, so DynamoDB reads every item to find these`}>
                      <ScanSearch {...ico} />
                      A scan: {scanSaid}
                    </span>
                  )}
                </>
              )
            }
          />
        </div>
      </div>
      {/* the divider stays while a pane is folded: drag it out, or press an arrow key, and the pane opens again */}
      <div
        className="divider"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Resize panes"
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
      <QueryResults tab={tab} onFold={toggleFold} />
    </div>
  );
}

import "./DocPaneKit.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore } from "../store";
import { errText } from "../lib/api";
import { family } from "../lib/engines";
import type { Conn, DocFormats, ResultSet, RunOutcome, TableTab } from "../types";
import { ErrorState, RefreshBtn, RunGroup } from "./RunKit";
import { ResultGrid } from "./ResultGrid";
import { DocsActions } from "./ResultExport";
import { Braces, ChevronRight, CircleStop, RotateCcw, SlidersHorizontal, SquareCode, Table2, TimerOff, ico, icoC } from "./Icon";
import { EmptyState } from "./EmptyState";
import { isMod, keyLabel } from "../lib/platform";

/**
 * What the document tabs share (a MongoDB collection, an Elasticsearch index, a Qdrant collection): the find bar
 * and its boxes, ⌘↵ from any box, the JSON or Table switch, the page's states, the pager's total and its count, and the
 * Info views' tables and states.
 */

/** A find bar's box that grows with its text, one line to eight, then scrolls. icon: stands in for the label when
 *  the bar is narrow (the filter's funnel) */
export function Box({ id, label, icon, value, placeholder, invalid, onChange, className = "" }: { id: string; label: string; icon?: ReactNode; value: string; placeholder: string; invalid?: boolean; onChange: (v: string) => void; className?: string }) {
  const rows = Math.min(8, Math.max(1, value.split("\n").length));
  return (
    <label className={`mq-field${className ? " " + className : ""}`} htmlFor={id}>
      <span className="mq-k" title={icon ? label[0].toUpperCase() + label.slice(1) : undefined}>
        {icon}
        {icon ? <span className="mq-k-t">{label}</span> : label}
      </span>
      <textarea
        id={id}
        className="mq-in"
        rows={rows}
        placeholder={placeholder}
        spellCheck={false}
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="off"
        aria-invalid={invalid || undefined}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

/**
 * A document tab's find bar: its boxes on the left; Options, Reset, Open as, Refresh and Run on the right; under them
 * the options the Options button folds (opts on the left, paging on the right). Each tab brings its boxes and words.
 */
export function FindBar({
  id,
  label,
  className = "",
  filter,
  target,
  opts,
  paging,
  showOpts,
  optsSet,
  optsTitle,
  onOpts,
  resetTitle,
  onReset,
  openLabel,
  openTitle,
  onOpen,
  busy,
  live,
  onRefresh,
  onRun,
}: {
  /** the tab's id: the folded rows' ids */
  id: string;
  /** the bar's aria-label: "Query for orders" */
  label: string;
  /** an extra class on the bar (Qdrant's qd-bar) */
  className?: string;
  /** the filter's line */
  filter: ReactNode;
  /** a line between the buttons and the options (Qdrant's point or vector) */
  target?: ReactNode;
  /** the folded boxes on the left: Project and Sort */
  opts: ReactNode;
  /** the folded boxes on the right: Skip and Limit */
  paging: ReactNode;
  showOpts: boolean;
  /** how many options are set, shown on the button while folded */
  optsSet: number;
  /** the Options button's title: "Project, sort, skip and limit" */
  optsTitle: string;
  onOpts: (open: boolean) => void;
  resetTitle: string;
  onReset: () => void;
  /** "Open as a query" */
  openLabel: string;
  openTitle: string;
  onOpen: () => void;
  busy: boolean;
  /** the session is open */
  live: boolean;
  onRefresh: () => void;
  onRun: () => void;
}) {
  return (
    <div className={`mq-bar${className ? " " + className : ""}`} role="group" aria-label={label}>
      <div className="mq-row">{filter}</div>
      <div className="mq-actions">
        {/* narrow, the buttons drop their words for icons (DocPaneKit.css: .mq-bar); aria-label keeps each one's name */}
        <button type="button" className="btn btn--quiet mq-more mq-ico-btn" aria-label="Options" aria-expanded={showOpts} aria-controls={`mq-opts-${id} mq-paging-${id}`} title={optsTitle} onClick={() => onOpts(!showOpts)}>
          <ChevronRight {...icoC("mq-more-ico")} />
          <SlidersHorizontal {...icoC("mq-narrow-ico")} />
          <span className="btn-label">Options</span>
          {!showOpts && optsSet > 0 && (
            <span className="mq-set" title={`${optsSet} option${optsSet > 1 ? "s" : ""} set`}>
              {optsSet}
            </span>
          )}
        </button>
        <button type="button" className="btn btn--quiet mq-ico-btn" title={resetTitle} aria-label="Reset" onClick={onReset}>
          <RotateCcw {...icoC("mq-narrow-ico")} />
          <span className="btn-label">Reset</span>
        </button>
        <button type="button" className="btn btn--quiet mq-ico-btn" title={openTitle} aria-label={openLabel} onClick={onOpen}>
          <SquareCode {...ico} />
          <span className="btn-label">{openLabel}</span>
        </button>
        <RefreshBtn title="Read this page again" disabled={busy || !live} onClick={onRefresh} />
        <RunGroup busy={busy} disabled={!live} onRun={onRun} kbd={keyLabel("⌘↵")} />
      </div>
      {target}
      <div className="mq-row mq-opts" id={`mq-opts-${id}`} hidden={!showOpts}>
        {opts}
      </div>
      <div className="mq-paging" id={`mq-paging-${id}`} hidden={!showOpts}>
        {paging}
      </div>
    </div>
  );
}

type Err = Extract<RunOutcome, { kind: "error" }>;

/**
 * A document tab's page, in the order its states win: reading, an error, cancelled, the results (cards or the
 * table), and nothing found. Each tab brings its words and its cards; the frame is the same.
 */
export function DocResults({
  tab,
  conn,
  reading,
  set,
  shown,
  table,
  lead,
  pager,
  label,
  formats,
  cards,
  empty,
  error,
}: {
  tab: TableTab;
  conn: Conn;
  /** what the read sends, under Reading: "GET orders/_search, size 20" */
  reading: string;
  set: ResultSet | undefined;
  /** the results show: a page with rows. MongoDB's also while a document is drafted or added */
  shown: boolean;
  /** as the table, not the cards. MongoDB's also on an empty page past the first (its set keeps the last page's
   *  columns) */
  table: boolean;
  /** before the pager: the JSON or Table switch, and any of the tab's own buttons */
  lead: ReactNode;
  pager: ReactNode;
  /** "Documents of orders" */
  label: string;
  /** how the documents copy and export, from the cards and the grid alike (MongoDB's grid also reads its cells) */
  formats: DocFormats;
  cards: ReactNode;
  /** a read that found nothing */
  empty: ReactNode;
  /** an error in the tab's way: shown(actions) is ErrorState, with the tab's buttons under it (Qdrant: Create an
   *  index); a tab can show its own instead (Elasticsearch's page past max_result_window). Without it, ErrorState. */
  error?: (o: Err, shown: (actions?: ReactNode) => ReactNode) => ReactNode;
}) {
  const st = useStore.getState();
  const o = tab.run.outcome;
  if (tab.run.status === "running")
    return (
      <div className="state">
        <div className="empty">
          <span className="spinner" />
          <strong>Reading {tab.table}</strong>
          <span>
            {conn.name}, {reading}
          </span>
        </div>
      </div>
    );
  if (o?.kind === "error") {
    const shown = (actions?: ReactNode) => <ErrorState o={o} onReconnect={() => void st.reconnect(conn.id).then(() => st.readTable(tab.id))} actions={actions} />;
    return error ? error(o, shown) : shown();
  }
  if (o?.kind === "cancelled")
    return (
      <div className="state">
        <EmptyState
          tone="stop"
          icon={o.timeout ? TimerOff : CircleStop}
          title={o.timeout ? `Stopped by the ${family(conn.engine).timeout} timeout` : "Cancelled"}
          actions={
            <button type="button" className="btn" onClick={() => void st.readTable(tab.id)}>
              <RotateCcw {...ico} />
              Read again
            </button>
          }
        />
      </div>
    );
  if (set && shown)
    return table ? (
      <div className="state">
        <ResultGrid set={set} formats={formats} label={label} exportName={tab.table} lead={lead} pager={pager} />
      </div>
    ) : (
      <div className="state">
        <div className="res-tools">
          {lead}
          {pager}
          <DocsActions set={set} exportName={tab.table} formats={formats} />
        </div>
        {cards}
      </div>
    );
  if (o?.kind === "done") return <div className="state">{empty}</div>;
  return null;
}

/** ⌘↵ from any box of the tab, while no dialog is open */
export function useRunKey(run: () => void) {
  // the latest run, so the listener is added once and still reads this render's boxes
  const latest = useRef(run);
  latest.current = run;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isMod(e) || e.key !== "Enter" || useStore.getState().modal) return;
      e.preventDefault();
      latest.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/** A run's time, for the strip's meta; none while nothing ran (or the guard asks) */
export const runMs = (o: RunOutcome | undefined): number | null => (o && "ms" in o ? o.ms : null);

/**
 * What a document tab's pane does with its boxes: put (a change to the tab), read (a page, at the tab's offset unless
 * given), reset (the boxes emptied, the first page read), Options folded or open, ⌘↵ from any box, and the last
 * run's time. toRows: a read from the Info subtabs shows the documents. keepOffset: ⌘↵ reads the page the boxes say
 * (MongoDB's skip is a box), not the first. resetTo: what else Reset puts back (Qdrant's find mode).
 */
export function useDocPage(tab: TableTab, { toRows = true, keepOffset = false, resetTo }: { toRows?: boolean; keepOffset?: boolean; resetTo?: Partial<TableTab> } = {}) {
  const st = useStore.getState();
  // the options start folded under Options; the count says how many are set while folded
  const [optsOpen, setOptsOpen] = useState(false);
  const put = (patch: Partial<TableTab>) => st.updateTab(tab.id, patch);
  const read = (offset = tab.offset) => {
    if (toRows && tab.view !== "rows") st.updateTab(tab.id, { view: "rows" });
    void st.readTable(tab.id, { offset });
  };
  useRunKey(() => (keepOffset ? read() : read(0)));
  // updateTab is synchronous: the read that follows sees the cleared boxes
  const reset = () => {
    put({ where: "", project: "", sort: "", limit: "", ...resetTo });
    void st.readTable(tab.id, { offset: 0 });
  };
  return { put, read, reset, optsOpen, setOptsOpen, ms: runMs(tab.run.outcome) };
}

/** The page size box under Options (size, limit): digits only; Enter reads the first page */
export function SizeInput({ tab, label, rowLimit, onEnter }: { tab: TableTab; label: string; rowLimit: number; onEnter: () => void }) {
  return (
    <label className="mq-field mq-num">
      <span className="mq-k">{label}</span>
      <input
        className="mq-in"
        inputMode="numeric"
        placeholder={String(rowLimit)}
        spellCheck={false}
        autoComplete="off"
        value={tab.limit ?? ""}
        onChange={(e) => useStore.getState().updateTab(tab.id, { limit: e.target.value.replace(/\D/g, "") })}
        onKeyDown={(e) => e.key === "Enter" && onEnter()}
      />
    </label>
  );
}

/** The cards (JSON, or Points) or the table */
export function ShowAs({ as, onAs, noun = "documents", cards = "JSON" }: { as: "json" | "table"; onAs: (as: "json" | "table") => void; noun?: string; cards?: string }) {
  return (
    <span className="seg seg--lead" role="group" aria-label={`Show ${noun} as`}>
      <button type="button" aria-pressed={as === "json"} onClick={() => onAs("json")}>
        <Braces {...ico} />
        {cards}
      </button>
      <button type="button" aria-pressed={as === "table"} onClick={() => onAs("table")}>
        <Table2 {...ico} />
        Table
      </button>
    </span>
  );
}

/** The pager's count, once asked for: the text it counted, and N, or that it's counting or failed */
export type PagerCount = { text: string; n?: number; busy?: boolean; err?: string } | null;

/** The pager's count, kept by the tab's pane, so it outlives a switch between the cards and the table. A new read
 *  may follow changed data: the count is asked for again (one still counting stays). */
export function usePagerCount(runId: string | undefined) {
  const state = useState<PagerCount>(null);
  const [, setC] = state;
  useEffect(() => setC((x) => (x?.busy ? x : null)), [runId, setC]);
  return state;
}

/**
 * The pager's total, " of N" after "1 – 20". With nothing narrowing the page, N is the server's own estimate (~),
 * never counted. Narrowed, N waits for "count": one count the user asks for, kept for that text until a read follows.
 */
export function PagerTotal({
  state: [c, setC],
  text,
  narrowed,
  est,
  estTitle,
  countTitle,
  countedTitle,
  count,
}: {
  /** usePagerCount's */
  state: [PagerCount, (c: PagerCount) => void];
  /** the filter or query as typed: a count is kept for it */
  text: string;
  narrowed: boolean;
  est: number | null | undefined;
  estTitle: string;
  /** the count link's title */
  countTitle: string;
  /** a count that is an estimate too (Qdrant's exact off): shown as ~N, with this title */
  countedTitle?: string;
  count: () => Promise<number>;
}) {
  const counted = c && c.text === text ? c : null;
  const run = async () => {
    setC({ text, busy: true });
    try {
      setC({ text, n: await count() });
    } catch (e) {
      setC({ text, err: errText(e) });
    }
  };
  if (!narrowed)
    return est !== null && est !== undefined ? (
      <>
        {" of "}
        <span className="pager-est" title={estTitle}>
          ~{est.toLocaleString()}
        </span>
      </>
    ) : null;
  return (
    <>
      {" of "}
      {counted?.busy ? (
        <span className="spinner spinner--sm" aria-label="Counting" />
      ) : counted?.n !== undefined ? (
        countedTitle ? (
          <span className="pager-est" title={countedTitle}>
            ~{counted.n.toLocaleString()}
          </span>
        ) : (
          counted.n.toLocaleString()
        )
      ) : (
        <button type="button" className="link pager-count" title={counted?.err ?? countTitle} onClick={() => void run()}>
          {counted?.err ? "count failed, again?" : "count"}
        </button>
      )}
    </>
  );
}

/** An Info view's place while it reads, or why it couldn't */
/** A dotted field path (a.b.c) with its parents quieter than the field */
export function FieldPath({ path }: { path: string }) {
  const parts = path.split(".");
  return (
    <>
      {parts.slice(0, -1).map((x, i) => (
        <span key={i} className="fp-parent">
          {x}.
        </span>
      ))}
      {parts[parts.length - 1]}
    </>
  );
}

export function InfoState({ what, error }: { what: string; error?: string }) {
  return (
    <div className="state">
      {error ? (
        <div className="error-box">
          <strong>Could not read the {what}</strong>
          <span className="msg">{error}</span>
        </div>
      ) : (
        <div className="empty">
          <span className="spinner" />
          <strong>Reading the {what}</strong>
        </div>
      )}
    </div>
  );
}

/** Rows of a name, its value and a note; a number or a lowercase word reads as mono */
export function KvTable({ rows }: { rows: [string, string, string?][] }) {
  return (
    <div className="grid-wrap">
      <table className="grid el-kv">
        <tbody>
          {rows.map(([k, v, note]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td className={/^[\d.,~]+$|^[a-z_.]+$/.test(v) ? "mono" : undefined}>
                {v}
                {note && <span className="muted"> {note}</span>}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

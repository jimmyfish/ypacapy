import "./DocPaneKit.css";
import { useCallback, useRef, useState, type ReactNode } from "react";
import { useStore } from "../store";
import { errText } from "../lib/api";
import { useRunKey } from "../lib/useRunKey";
import type { TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./RunKit";
import { Braces, ChevronRight, FileCode, RotateCcw, SlidersHorizontal, SquareCode, Table2, ico, icoC } from "./Icon";
import { keyLabel } from "../lib/platform";
import { pairKey } from "../lib/autoPair";
import { SegThumb } from "./SegThumb";

/**
 * What the document tabs share (a MongoDB collection, an Elasticsearch index, a Qdrant collection; DocTabPane.tsx
 * puts them together): the find bar and its boxes, ⌘↵ from any box, the JSON or Table switch, the pager's total and
 * its count, and the Info views' tables.
 */

/** A find bar's box that grows with its text, one line to eight, then scrolls. icon: stands in for the label when
 *  the bar is narrow (the filter's funnel) */
export function Box({ id, label, icon, value, placeholder, invalid, onChange, className = "" }: { id: string; label: string; icon?: ReactNode; value: string; placeholder: string; invalid?: boolean; onChange: (v: string) => void; className?: string }) {
  const rows = Math.min(8, Math.max(1, value.split("\n").length));
  return (
    <label className={`mq-field${className ? ` ${className}` : ""}`} htmlFor={id}>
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
        onKeyDown={(e) => pairKey(e, onChange)}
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
    // biome-ignore lint/a11y/useSemanticElements: a toolbar of filter and buttons; a <fieldset> brings its own border, padding and min-width
    <div className={`mq-bar${className ? ` ${className}` : ""}`} role="group" aria-label={label}>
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

/**
 * What a document tab's pane does with its boxes: put (a change to the tab), read (a page, at the tab's offset unless
 * given), run (Run and ⌘↵ from any box), reset (the boxes emptied, the first page read), and Options folded or open.
 * toRows: a read from the Info subtabs shows the documents. keepOffset: Run reads the page the boxes say (MongoDB's
 * skip is a box), not the first. resetTo: what else Reset puts back (Qdrant's find mode).
 */
export function useDocPage(tab: TableTab, { toRows = true, keepOffset = false, resetTo }: { toRows?: boolean; keepOffset?: boolean; resetTo?: Partial<TableTab> } = {}) {
  const st = useStore.getState();
  // the options start folded under Options; the count says how many are set while folded
  const [optsOpen, setOptsOpen] = useState(false);
  const put = (patch: Partial<TableTab>) => st.updateTab(tab.id, "table", patch);
  const read = (offset = tab.offset) => {
    if (toRows && tab.view !== "rows") st.updateTab(tab.id, "table", { view: "rows" });
    void st.readTable(tab.id, { offset });
  };
  // Run and ⌘↵
  const run = () => (keepOffset ? read() : read(0));
  useRunKey(run);
  // updateTab is synchronous: the read that follows sees the cleared boxes
  const reset = () => {
    put({ where: "", project: "", sort: "", limit: "", ...resetTo });
    void st.readTable(tab.id, { offset: 0 });
  };
  return { put, read, run, reset, optsOpen, setOptsOpen };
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
        onChange={(e) => useStore.getState().updateTab(tab.id, "table", { limit: e.target.value.replace(/\D/g, "") })}
        onKeyDown={(e) => e.key === "Enter" && onEnter()}
      />
    </label>
  );
}

/** A result's views as a seg: by default a document tab's cards (JSON, or Points) or the table */
export type ShowView<A extends string> = { as: A; label: string; icon?: "braces" | "table" | "file" };
const VIEW_ICON = { braces: Braces, table: Table2, file: FileCode };

/** The view picker: what each view is called and its icon, in order; lead: the seg on the left of its toolbar */
export function ShowAs<A extends string = "json" | "table">({ as, onAs, label = "Show documents as", lead = true, views }: { as: A; onAs: (as: A) => void; label?: string; lead?: boolean; views: ShowView<A>[] }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: an inline segmented control; a <fieldset> is a block with its own border, padding and min-width
    <span className={lead ? "seg seg--lead" : "seg"} role="group" aria-label={label}>
      {views.map((v) => {
        const I = v.icon && VIEW_ICON[v.icon];
        return (
          <button key={v.as} type="button" aria-pressed={as === v.as} onClick={() => onAs(v.as)}>
            {I && <I {...ico} />}
            {v.label}
          </button>
        );
      })}
      <SegThumb />
    </span>
  );
}

/** A document tab's views: its cards (JSON, Points) or the table */
export const docViews = (cards = "JSON"): ShowView<"json" | "table">[] => [
  { as: "json", label: cards, icon: "braces" },
  { as: "table", label: "Table", icon: "table" },
];

/** The pager's count, once asked for: the text it counted, and N, or that it's counting or failed */
export type PagerCount = { text: string; n?: number; busy?: boolean; err?: string } | null;

/** The pager's count, kept by the tab's pane, so it outlives a switch between the cards and the table. It belongs
 *  to the read it landed on: a new read may follow changed data, so the count is asked for again (one still
 *  counting stays, and lands on the read that's there then). */
export function usePagerCount(runId: string | undefined): [PagerCount, (c: PagerCount) => void] {
  const [c, setC] = useState<{ run: string | undefined; c: PagerCount }>({ run: runId, c: null });
  const latest = useRef(runId);
  latest.current = runId;
  const set = useCallback((x: PagerCount) => setC({ run: latest.current, c: x }), []);
  return [c.c?.busy || c.run === runId ? c.c : null, set];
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
        <span className="spinner spinner--sm" role="img" aria-label="Counting" />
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

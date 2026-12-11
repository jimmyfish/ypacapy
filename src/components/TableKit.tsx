import "./TableKit.css";
import type { ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { DEFAULT_ROW_LIMIT } from "../lib/connDefaults";
import { outcomeOf } from "../lib/runState";
import { duration } from "../lib/time";
import type { TableTab } from "../types";
import { ChevronDown, ico } from "./Icon";
import { SubtabInk } from "./SubtabInk";

/*
 * What every table-like tab (a table, a collection, an index, a Qdrant collection) is made of: its page size, the
 * picker for it, and its frame (the title, the subtabs, the view picked). TablePane and DocTabPane both build on it.
 */

/**
 * Rows (or documents) per page on a table or collection tab: just the number. The default is the connection's row
 * limit, else Settings'; a pick holds for this tab (its `limit`) and reads from the first page again. Settings stay.
 */
export function RowPick({ tab, rowLimit, label }: { tab: TableTab; rowLimit: number; label: string }) {
  const cur = Number(tab.limit) > 0 ? Number(tab.limit) : rowLimit;
  const opts = [...new Set([rowLimit, cur, 50, 100, 200, 500, 1000])].sort((a, b) => a - b);
  return (
    // the number and its chevron are the face; the select lies over them, unseen, so the box hugs the number
    <span className="row-pick">
      <span className="row-pick-face" aria-hidden="true">
        {cur.toLocaleString("en-US")}
        <ChevronDown {...ico} />
      </span>
      <select
          aria-label={`${label} per page for this tab`}
          title={`${label} per page`}
          value={cur}
          disabled={tab.run.status === "running"}
          onChange={(e) => {
            const n = Number(e.target.value);
            const st = useStore.getState();
            st.updateTab(tab.id, "table", { limit: n === rowLimit ? "" : String(n) });
            void st.readTable(tab.id, { offset: 0 });
          }}
        >
        {opts.map((n) => (
          <option key={n} value={n}>
            {n.toLocaleString("en-US")}
          </option>
        ))}
      </select>
    </span>
  );
}

/**
 * What every table-like tab reads first: the connection and session, the page size (the tab's own limit, else the
 * connection's row limit, else Settings'), and the last run.
 */
export function useTablePage(tab: TableTab) {
  const { conn, session } = useCurrent();
  const appLimit = useStore((s) => s.settings.rowLimit);
  const rowLimit = conn?.rowLimit || appLimit || DEFAULT_ROW_LIMIT;
  const limit = Number(tab.limit) > 0 ? Number(tab.limit) : rowLimit;
  const o = outcomeOf(tab.run);
  return {
    conn,
    session,
    st: useStore.getState(),
    rowLimit,
    limit,
    busy: tab.run.status === "running",
    o,
    /** the run's last result set */
    last: o?.kind === "done" ? o.sets[o.sets.length - 1] : undefined,
  };
}

type View = TableTab["view"];

/** A subtab: the view it shows, its name, and the count beside it with what it counts */
export type SubTab = { view: View; label: string; n?: ReactNode; title?: string };

/**
 * A table-like tab's title, then its subtabs (Rows, Columns, Indexes; Documents, Mapping, Settings; Items, Keys and
 * indexes) with the last run's time on the right, then the view picked. hint: after the path on the title line (how
 * DynamoDB reads the table); meta: after the time (the capacity a run used); trail: more on the subtabs line (the
 * grid's toolbar slot).
 */
export function TabFrame({ name, path, nav, tabs, view, onView, busy, ms, hint, meta, trail, children }: { name: string; path: string; nav: string; tabs: SubTab[]; view: View; onView: (v: View) => void; busy: boolean; ms: number | null; hint?: ReactNode; meta?: ReactNode; trail?: ReactNode; children: ReactNode }) {
  return (
    <>
      <div className="req-title">
        <span className="name name--static">{name}</span>
        <span className="path">{path}</span>
        {hint}
      </div>
      <section className="response" aria-label={name}>
        <nav className="subtabs" aria-label={nav}>
          {tabs.map((t) => (
            <button key={t.view} type="button" className="subtab" aria-pressed={view === t.view} onClick={() => onView(t.view)}>
              {t.label}
              {t.n !== undefined && t.n !== null && (
                <span className="n" title={t.title}>
                  {t.n}
                </span>
              )}
            </button>
          ))}
          <span className="push meta">
            <span className="dim">{busy ? "reading" : ms !== null ? duration(ms) : ""}</span>
            {meta}
          </span>
          {trail}
          <SubtabInk />
        </nav>
        {children}
      </section>
    </>
  );
}

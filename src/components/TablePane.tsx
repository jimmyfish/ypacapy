import "./TablePane.css";
import { useMemo } from "react";
import { useCurrent, useStore } from "../store";
import { DEFAULT_ROW_LIMIT } from "../lib/connDefaults";
import { estimate } from "../lib/cells";
import { tableKey, tableSelect } from "../lib/sql";
import { caps } from "../lib/caps";
import { targetOf } from "../lib/edit";
import { outcomeOf, runMs } from "../lib/runState";
import { useRunKey } from "../lib/useRunKey";
import type { ResultSet, TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./RunKit";
import { RunBody } from "./RunBody";
import { TabFrame } from "./DocTabPane";
import { ResultGrid, type ColKey, type GridEdit } from "./ResultGrid";
import { hasNextPage, Pager, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { ColumnEditor } from "./ColumnEditor";
import { ChevronDown, KeyRound, Link, Rows3, SearchX, ico } from "./Icon";
import { EmptyRow, EmptyState, InfoState, Obj, QueryChip } from "./EmptyState";
import { keyLabel } from "../lib/platform";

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
 * What every table-like tab (a table, a collection, an index, a Qdrant collection) reads first: the connection and
 * session, the page size (the tab's own limit, else the connection's row limit, else Settings'), and the last run.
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

/** A table: its rows under a where filter (select … limit; a column head adds order by), its columns (edited in ColumnEditor), its indexes and keys. */
export function TablePane({ tab }: { tab: TableTab }) {
  const { conn, session, st, rowLimit, limit, busy, o, last: set } = useTablePage(tab);
  // the grid's toolbar (paging | actions) sits on the Rows line
  const { slot, at } = useToolbarSlot();
  const est = session?.tree[tab.schema]?.data?.tables.find((t) => t.name === tab.table)?.estimate;
  const keys = useMemo(() => {
    const k: Record<string, ColKey> = {};
    for (const c of tab.info?.columns ?? []) k[c.name] = { primary: c.primary, references: c.references };
    return k;
  }, [tab.info]);

  const engine = conn?.engine;
  const target = useMemo(() => {
    if (!conn || !set) return null;
    if (tab.infoError) return `Could not read the columns of ${tab.table}: ${tab.infoError}`;
    if (!tab.info) return null;
    return targetOf(conn, tab.schema, tab.table, "*", set, tab.info.columns);
  }, [engine, set, tab.info, tab.infoError, tab.schema, tab.table, conn?.readOnly]);

  // ⌘↵ re-reads the rows
  useRunKey(() => void st.readTable(tab.id));

  if (!conn || !session) return null;
  const can = caps(conn.engine);
  const path = [conn.name, session.database, can.dbIsSchema ? "" : tab.schema].filter(Boolean).join(" / ");
  const byState = can.paging === "state";
  const rows = set?.rows.length ?? 0;
  const from = tab.offset + 1;
  const to = tab.offset + rows;
  const view = tab.view;
  const setView = (v: TableTab["view"]) => st.updateTab(tab.id, "table", { view: v });
  const emptyPage = o?.kind === "done" && tab.offset > 0 && rows === 0;
  // an empty page past the first shows the grid with the columns of the last page that had rows (none come with no
  // rows), else the catalog's
  const cols = tab.pageCols ?? (tab.info?.columns ?? []).map((c) => ({ name: c.name, type: c.type }));
  const shownSet: ResultSet | undefined = set && rows > 0 ? set : emptyPage ? { columns: cols, rows: [], truncated: false } : undefined;
  const edit: GridEdit = {
    target,
    connId: conn.id,
    connName: conn.name,
    database: session.database,
    tabId: tab.id,
    setIdx: 0,
    onSaved: (rs) => o?.kind === "done" && st.replaceSet(tab.id, o.sets.length - 1, rs),
  };

  const rowsBody = (
    <RunBody
      conn={conn}
      busy={busy}
      o={o}
      reading={{
        title: `Reading ${tab.table}`,
        children: (
          <span>
            {conn.name}, {tab.schema}.{tab.table}
          </span>
        ),
      }}
      reread={() => void st.readTable(tab.id, { offset: tab.offset })}
    >
      {shownSet ? (
        <div className="state">
          <ResultGrid
            set={shownSet}
            keys={keys}
            edit={rows > 0 ? edit : undefined}
            orderBy={tab.order}
            // paged by state (Cassandra): rows come in the partition's clustering order, so no sorting by a head
            onOrderBy={byState ? undefined : (col) => {
              // ascending, then descending, then the table's own order; a new order reads from the first page
              const cur = tab.order?.col === col ? tab.order : undefined;
              void st.readTable(tab.id, { offset: 0, order: !cur ? { col } : !cur.desc ? { col, desc: true } : null });
            }}
            label={`Rows of ${tab.table}`}
            exportName={tab.table}
            pager={
              <Pager
                lead={<RowPick tab={tab} rowLimit={rowLimit} label="Rows" />}
                range={rows > 0 ? `${from} – ${to}` : "No more rows"}
                onPrev={tab.offset === 0 ? undefined : () => void st.readTable(tab.id, { offset: Math.max(0, tab.offset - limit) })}
                onNext={!hasNextPage(o, rows) ? undefined : () => void st.readTable(tab.id, { offset: tab.offset + limit })}
              />
            }
          />
        </div>
      ) : (
        o?.kind === "done" && (
          <div className="state">
            {tab.where.trim() ? (
              <EmptyState
                tone="match"
                icon={SearchX}
                title={
                  <>
                    No row of <Obj>{tab.table}</Obj> matches this filter
                  </>
                }
                line="The where clause is sent as you typed it."
                actions={
                  <QueryChip
                    q={tab.where.trim()}
                    onClear={() => {
                      st.updateTab(tab.id, "table", { where: "" });
                      setTimeout(() => void useStore.getState().readTable(tab.id), 0);
                    }}
                  />
                }
              />
            ) : (
              <EmptyState
                tone="empty"
                icon={Rows3}
                title={
                  <>
                    <Obj>{tab.table}</Obj> has no rows
                  </>
                }
              />
            )}
          </div>
        )
      )}
    </RunBody>
  );

  const info = tab.info;
  const structure =
    view === "rows" ? null : !info ? (
      <InfoState what="catalog" error={tab.infoError} />
    ) : view === "columns" ? (
      <ColumnEditor tab={tab} conn={conn} />
    ) : (
      <div className="structure">
        <h3>Indexes</h3>
        {info.indexes.length ? (
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Columns</th>
                  <th scope="col">Method</th>
                  <th scope="col">Unique</th>
                </tr>
              </thead>
              <tbody>
                {info.indexes.map((i) => (
                  <tr key={i.name}>
                    <td>{i.name}</td>
                    <td>{i.columns}</td>
                    <td>{i.method}</td>
                    <td>{i.unique ? "yes" : "no"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow icon={KeyRound} title="No indexes." />
        )}
        <h3>Foreign keys</h3>
        {info.foreignKeys.length ? (
          <div className="grid-wrap">
            <table className="grid">
              <thead>
                <tr>
                  <th scope="col">Name</th>
                  <th scope="col">Column</th>
                  <th scope="col">References</th>
                  <th scope="col">On delete</th>
                </tr>
              </thead>
              <tbody>
                {info.foreignKeys.map((f) => (
                  <tr key={f.name}>
                    <td>{f.name}</td>
                    <td>{f.column}</td>
                    <td>{f.references}</td>
                    <td>{f.onDelete}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyRow icon={Link} title="No foreign keys." />
        )}
      </div>
    );

  return (
    <div className="work-body">
      <div className="request-line">
        <div className="url-field">
          <span className="where-k">where</span>
          <input
            className="where-in"
            aria-label={`Where clause for ${tab.table}`}
            placeholder="a condition, sent as typed"
            spellCheck={false}
            autoComplete="off"
            value={tab.where}
            onChange={(e) => st.updateTab(tab.id, "table", { where: e.target.value })}
            onKeyDown={(e) => e.key === "Enter" && void st.readTable(tab.id)}
          />
        </div>
        <RefreshBtn title="Read this page again" disabled={busy || session.status !== "open"} onClick={() => void st.readTable(tab.id, { offset: tab.offset })} />
        <RunGroup
          busy={busy}
          disabled={session.status !== "open"}
          onRun={() => void st.readTable(tab.id)}
          kbd={keyLabel("⌘↵")}
          items={[
            { label: "Run", kbd: keyLabel("⌘↵"), run: () => void st.readTable(tab.id) },
            ...(tab.order
              ? [
                  {
                    label: `Clear order by ${tab.order.col}`,
                    run: () => void st.readTable(tab.id, { offset: 0, order: null }),
                  },
                ]
              : []),
            { label: "Open as a query", run: () => st.newQueryTab(`${tableSelect(conn.engine, tab.schema, tab.table, tab.where, limit, tab.offset, tab.order, tableKey(tab.info))}\n`, tab.table) },
            { label: "Refresh columns and indexes", run: () => void st.loadTableInfo(tab.id) },
          ]}
        />
      </div>
      <TabFrame
        name={tab.table}
        path={path}
        nav="Table"
        tabs={[
          { label: "Rows", n: est !== null && est !== undefined ? estimate(est) : undefined, title: "Estimate from table statistics" },
          { label: "Columns", n: info?.columns.length },
          { label: "Indexes", n: info?.indexes.length },
        ]}
        view={view}
        onView={setView}
        busy={busy}
        ms={runMs(o)}
        trail={view === "rows" && slot}
      >
        <ToolbarSlot at={at}>{view === "rows" ? rowsBody : structure}</ToolbarSlot>
      </TabFrame>
    </div>
  );
}

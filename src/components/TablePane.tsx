import "./TablePane.css";
import { useMemo } from "react";
import { useCurrent, useStore } from "../store";
import { DEFAULT_ROW_LIMIT } from "../lib/connDefaults";
import { estimate } from "../lib/cells";
import { tableKey, tableSelect } from "../lib/sql";
import { caps } from "../lib/caps";
import { targetOf } from "../lib/edit";
import { capacityText, outcomeOf, runMs } from "../lib/runState";
import { duration } from "../lib/time";
import { useRunKey } from "../lib/useRunKey";
import type { ResultSet, TableInfo, TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./RunKit";
import { RunBody } from "./RunBody";
import { TabFrame } from "./DocTabPane";
import { ResultGrid, type ColKey, type GridEdit } from "./ResultGrid";
import { hasNextPage, Pager, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { ColumnEditor } from "./ColumnEditor";
import { ChevronDown, ChevronRight, KeyRound, Link, Rows3, ScanSearch, SearchX, ico } from "./Icon";
import { EmptyRow, EmptyState, InfoState, Obj, QueryChip } from "./EmptyState";
import { keyLabel } from "../lib/platform";
import { pairKey } from "../lib/autoPair";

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

const DY_KEY_COLS = ["name", "kind", "partition key", "sort key", "attributes", "items", "status"];
const DY_STATUS = /^(active|creating|updating|deleting|backfilling|archiving|archived|inaccessible)$/i;
const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * DynamoDB's Keys and indexes, from table_info: the table's own key first (method "Table, on demand" or "Table, 25 read
 * and 10 write units", ", TTL on expires_at" when set), then each index ("Global, all attributes, ~48k items, Active":
 * its kind, then what Rust knows of it). columns is "status (S), order_id (S)": the partition key, then the sort key.
 */
function dyKeys(info: TableInfo, table: string, est: number | null | undefined): { rows: string[][]; note: string } {
  let note = "From DescribeTable: the table's own key first, then its indexes.";
  const rows = info.indexes.map((i) => {
    const [kind = "", ...rest] = i.method.split(", ");
    const [pk = "", sk = ""] = i.columns.split(", ");
    const own = kind === "Table";
    if (own)
      for (const r of rest) {
        if (r === "on demand") note += ` ${table} is on demand: no read or write units set, it pays per request.`;
        else if (/write units?$/.test(r)) note += ` ${table} is provisioned at ${r}.`;
        else if (r.startsWith("TTL on ")) note += ` TTL deletes an item when its ${r.slice(7)} passes.`;
      }
    const attrs = rest.find((r) => /attributes?$|^keys only$|^include/i.test(r));
    const items = rest.find((r) => /items?$/.test(r))?.replace(/ items?$/, "");
    const status = rest.find((r) => DY_STATUS.test(r)) ?? "";
    return [i.name, kind, pk, sk, attrs ? upFirst(attrs) : own ? "All attributes" : "", items ?? (own ? estimate(est) : ""), status];
  });
  return { rows, note };
}

/**
 * DynamoDB: how the tab reads the table, under its name. A where that gives the partition key with = (or in) is a
 * Query; anything else a scan, where the page size counts the items read. The last run's own word wins (its scan note).
 */
function scanLine(o: ReturnType<typeof outcomeOf>, where: string, pk: string | undefined, limit: number): string {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const byKey = !!where && (o?.kind === "done" ? !o.scan : !!pk && new RegExp(`(^|[^\\w"])"?${esc(pk)}"?\\s*(=|in\\b)`, "i").test(where));
  if (byKey) return `A Query on ${pk ?? "the partition key"}`;
  return where ? `A scan, filtered: ${limit} items read a page` : `A scan, ${limit} items a page`;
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
  // paged by state, a page can come back short (DynamoDB's limit counts items read, not found): the pages before
  // this one, as the store kept what each came back with
  const seen = useStore((s) => s.pageRows[tab.id]);

  if (!conn || !session) return null;
  const can = caps(conn.engine);
  const path = [conn.name, session.database, can.dbIsSchema ? "" : tab.schema].filter(Boolean).join(" / ");
  const byState = can.paging === "state";
  const rows = set?.rows.length ?? 0;
  const dy = conn.engine === "dynamodb";
  const before = (() => {
    if (!byState || !seen) return tab.offset;
    let sum = 0;
    for (let at = 0; at < tab.offset; at += limit) {
      if (seen[at] === undefined) return tab.offset;
      sum += seen[at];
    }
    return sum;
  })();
  const from = before + 1;
  const to = before + rows;
  // DynamoDB: a page that found nothing, though the table goes on (NextToken came back)
  const noMatch = dy && o?.kind === "done" && rows === 0 && o.more === true;
  const where = tab.where.trim();
  /** DynamoDB: the table's partition key, as its catalog gives it first */
  const pkName = tab.info?.columns.find((c) => c.primary)?.name;
  const view = tab.view;
  const setView = (v: TableTab["view"]) => st.updateTab(tab.id, "table", { view: v });
  const emptyPage = o?.kind === "done" && tab.offset > 0 && rows === 0;
  // an empty page past the first shows the grid with the columns of the last page that had rows (none come with no
  // rows), else the catalog's
  const cols = tab.pageCols ?? (tab.info?.columns ?? []).map((c) => ({ name: c.name, type: c.type }));
  const shownSet: ResultSet | undefined = set && rows > 0 ? set : emptyPage && !noMatch ? { columns: cols, rows: [], truncated: false } : undefined;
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
        children: dy ? (
          <span>
            {conn.name}, {tab.schema}
          </span>
        ) : (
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
            label={`${dy ? "Items" : "Rows"} of ${tab.table}`}
            exportName={tab.table}
            pager={
              <Pager
                lead={<RowPick tab={tab} rowLimit={rowLimit} label={dy ? "Items" : "Rows"} />}
                range={
                  dy ? (
                    <span title="No total: a Scan doesn't count, it only says whether there's more">{rows > 0 ? `${from} – ${to}` : "No more items"}</span>
                  ) : rows > 0 ? (
                    `${from} – ${to}`
                  ) : (
                    "No more rows"
                  )
                }
                onPrev={tab.offset === 0 ? undefined : () => void st.readTable(tab.id, { offset: Math.max(0, tab.offset - limit) })}
                onNext={!hasNextPage(o, rows) ? undefined : () => void st.readTable(tab.id, { offset: tab.offset + limit })}
              />
            }
          />
        </div>
      ) : (
        o?.kind === "done" && (
          <div className="state">
            {noMatch ? (
              <EmptyState
                tone="match"
                icon={SearchX}
                title="Nothing matched in this page"
                line={`DynamoDB read ${limit} items and none ${where ? `had ${where}` : "matched"}. That isn't the end of ${tab.table}: Next page reads on.`}
                actions={
                  <button type="button" className="btn" onClick={() => void st.readTable(tab.id, { offset: tab.offset + limit })}>
                    <ChevronRight {...ico} />
                    Read the next {limit}
                  </button>
                }
              />
            ) : tab.where.trim() ? (
              <EmptyState
                tone="match"
                icon={SearchX}
                title={
                  <>
                    No {dy ? "item" : "row"} of <Obj>{tab.table}</Obj> matches this filter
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
                    <Obj>{tab.table}</Obj> has no {dy ? "items" : "rows"}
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
    ) : dy ? (
      // DynamoDB has no columns to edit: its view besides Items is the keys and indexes
      (() => {
        const k = dyKeys(info, tab.table, est);
        return (
          <div className="state">
            <p className="el-from">{k.note}</p>
            <div className="grid-wrap" tabIndex={0} aria-label={`Keys and indexes of ${tab.table}`}>
              <table className="grid">
                <thead>
                  <tr>
                    {DY_KEY_COLS.map((n) => (
                      <th key={n} scope="col">
                        <span className="th-btn">
                          <span className="col-name">{n}</span>
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {k.rows.map((r) => (
                    <tr key={r[0]}>
                      {r.map((v, j) => (
                        <td key={j} className={j === 5 ? "num" : undefined}>
                          {v}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()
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
            aria-label={dy ? `Where clause for ${tab.table}, sent as a PartiQL filter` : `Where clause for ${tab.table}`}
            placeholder={dy ? `${pkName ?? "key"} = '…'` : "a condition, sent as typed"}
            spellCheck={false}
            autoComplete="off"
            value={tab.where}
            onChange={(e) => st.updateTab(tab.id, "table", { where: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") void st.readTable(tab.id);
              else pairKey(e, (where) => st.updateTab(tab.id, "table", { where }));
            }}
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
            { label: "Open as a query", run: () => st.newQueryTab(`${tableSelect(conn.engine, tab.schema, tab.table, { where: tab.where, limit, offset: tab.offset, order: tab.order, key: tableKey(tab.info) })}\n`, tab.table) },
            { label: dy ? "Refresh keys and indexes" : "Refresh columns and indexes", run: () => void st.loadTableInfo(tab.id) },
          ]}
        />
      </div>
      {dy ? (
        <>
          <div className="req-title">
            <span className="name name--static">{tab.table}</span>
            <span className="path">{path}</span>
            <span className="dy-hint" title={`Without a where on ${pkName ?? "the partition key"}, the tab reads ${tab.table} with a Scan, one page at a time`}>
              <ScanSearch {...ico} />
              <span>{scanLine(o, where, pkName, limit)}</span>
            </span>
          </div>
          <section className="response" aria-label={tab.table}>
            <nav className="subtabs" aria-label="Table">
              <button type="button" className="subtab" aria-pressed={view === "rows"} onClick={() => setView("rows")}>
                Items
                {est !== null && est !== undefined && (
                  <span className="n" title="DynamoDB's own count, updated about every six hours">
                    {estimate(est)}
                  </span>
                )}
              </button>
              <button type="button" className="subtab" aria-pressed={view !== "rows"} onClick={() => setView("indexes")}>
                Keys and indexes
                {info && <span className="n">{info.indexes.length}</span>}
              </button>
              <span className="push meta">
                <span className="dim">{busy ? "reading" : runMs(o) !== null ? duration(runMs(o)!) : ""}</span>
                {!busy &&
                  o?.kind === "done" &&
                  capacityText(o.capacity).map((c) => (
                    <span className="dim" key={c}>
                      {c}
                    </span>
                  ))}
              </span>
              {view === "rows" && slot}
            </nav>
            <ToolbarSlot at={at}>{view === "rows" ? rowsBody : structure}</ToolbarSlot>
          </section>
        </>
      ) : (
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
      )}
    </div>
  );
}

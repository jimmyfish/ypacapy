import "./TablePane.css";
import { useMemo } from "react";
import { useStore } from "../store";
import { estimate } from "../lib/cells";
import { tableKey, tableSelect } from "../lib/sql";
import { caps } from "../lib/caps";
import { targetOf } from "../lib/edit";
import { capacityText, pageStart, runMs } from "../lib/runState";
import { useRunKey } from "../lib/useRunKey";
import type { ResultSet, TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./RunKit";
import { RunBody } from "./RunBody";
import { TabFrame, RowPick, useTablePage } from "./TableKit";
import { ResultGrid, type ColKey, type GridEdit } from "./ResultGrid";
import { hasNextPage, Pager, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { ColumnEditor } from "./ColumnEditor";
import { InfoTable } from "./InfoTable";
import { ChevronRight, KeyRound, Link, Rows3, ScanSearch, SearchX, ico } from "./Icon";
import { EmptyRow, EmptyState, InfoState, Obj, QueryChip } from "./EmptyState";
import { keyLabel } from "../lib/platform";
import { pairKey } from "../lib/autoPair";

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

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
  // what a row is called (DynamoDB's are items): "Rows", "rows"
  const Rows = `${upFirst(can.row)}s`;
  const before = byState ? pageStart(seen, tab.offset, limit) : tab.offset;
  const from = before + 1;
  const to = before + rows;
  // a limit that counts items read (DynamoDB): a page that found nothing, though the table goes on (NextToken came back)
  const noMatch = can.limitCountsReads && o?.kind === "done" && rows === 0 && o.more === true;
  const where = tab.where.trim();
  /** the table's partition key, as its catalog gives it first (DynamoDB's where hint) */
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
        // DynamoDB: the schema is the region, which holds the table rather than naming it
        children: can.regionIsSchema ? (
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
            label={`${Rows} of ${tab.table}`}
            exportName={tab.table}
            pager={
              <Pager
                lead={<RowPick tab={tab} rowLimit={rowLimit} label={Rows} />}
                range={
                  can.limitCountsReads ? (
                    <span title="No total: a Scan doesn't count, it only says whether there's more">{rows > 0 ? `${from} – ${to}` : `No more ${can.row}s`}</span>
                  ) : rows > 0 ? (
                    `${from} – ${to}`
                  ) : (
                    `No more ${can.row}s`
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
                line={`${can.name} read ${limit} ${can.row}s and none ${where ? `had ${where}` : "matched"}. That isn't the end of ${tab.table}: Next page reads on.`}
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
                    No {can.row} of <Obj>{tab.table}</Obj> matches this filter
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
                    <Obj>{tab.table}</Obj> has no {can.row}s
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
  const keyTable = can.keyTable;
  const structure =
    view === "rows" ? null : !info ? (
      <InfoState what="catalog" error={tab.infoError} />
    ) : keyTable ? (
      // no columns to edit (DynamoDB): the view besides the rows is the keys and indexes
      (() => {
        const k = keyTable.rows(info, tab.table, est);
        return (
          <div className="state">
            <p className="el-from">{k.note}</p>
            <InfoTable
              label={`Keys and indexes of ${tab.table}`}
              cols={keyTable.cols.map((n, j) => ({
                head: (
                  <span className="th-btn">
                    <span className="col-name">{n}</span>
                  </span>
                ),
                cls: j === 5 ? "num" : undefined,
                cell: (r: string[]) => r[j],
              }))}
              rows={k.rows}
              rowKey={(r) => r[0]}
            />
          </div>
        );
      })()
    ) : view === "columns" ? (
      <ColumnEditor tab={tab} conn={conn} />
    ) : (
      <div className="structure">
        <InfoTable
          title="Indexes"
          cols={[
            { head: "Name", cell: (i) => i.name },
            { head: "Columns", cell: (i) => i.columns },
            { head: "Method", cell: (i) => i.method },
            { head: "Unique", cell: (i) => (i.unique ? "yes" : "no") },
          ]}
          rows={info.indexes}
          rowKey={(i) => i.name}
          empty={<EmptyRow icon={KeyRound} title="No indexes." />}
        />
        <InfoTable
          title="Foreign keys"
          cols={[
            { head: "Name", cell: (f) => f.name },
            { head: "Column", cell: (f) => f.column },
            { head: "References", cell: (f) => f.references },
            { head: "On delete", cell: (f) => f.onDelete },
          ]}
          rows={info.foreignKeys}
          rowKey={(f) => f.name}
          empty={<EmptyRow icon={Link} title="No foreign keys." />}
        />
      </div>
    );
  // the keys view is one subtab for every view besides the rows
  const shownView = keyTable && view !== "rows" ? "indexes" : view;
  const scans = can.scans;

  return (
    <div className="work-body">
      <div className="request-line">
        <div className="url-field">
          <span className="where-k">where</span>
          <input
            className="where-in"
            aria-label={scans ? `Where clause for ${tab.table}, sent as a ${can.lang} filter` : `Where clause for ${tab.table}`}
            placeholder={scans ? `${pkName ?? "key"} = '…'` : "a condition, sent as typed"}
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
            { label: keyTable ? "Refresh keys and indexes" : "Refresh columns and indexes", run: () => void st.loadTableInfo(tab.id) },
          ]}
        />
      </div>
      <TabFrame
        name={tab.table}
        path={path}
        nav="Table"
        tabs={[
          { view: "rows", label: Rows, n: est !== null && est !== undefined ? estimate(est) : undefined, title: can.estimateTitle ?? "Estimate from table statistics" },
          ...(keyTable
            ? [{ view: "indexes" as const, label: "Keys and indexes", n: info?.indexes.length }]
            : [
                { view: "columns" as const, label: "Columns", n: info?.columns.length },
                { view: "indexes" as const, label: "Indexes", n: info?.indexes.length },
              ]),
        ]}
        view={shownView}
        onView={setView}
        busy={busy}
        ms={runMs(o)}
        hint={
          scans && (
            <span className="dy-hint" title={`Without a where on ${pkName ?? "the partition key"}, the tab reads ${tab.table} with a Scan, one page at a time`}>
              <ScanSearch {...ico} />
              <span>{scans.tableWay(o, where, pkName, limit)}</span>
            </span>
          )
        }
        meta={
          !busy &&
          o?.kind === "done" &&
          capacityText(o.capacity).map((c) => (
            <span className="dim" key={c}>
              {c}
            </span>
          ))
        }
        trail={view === "rows" && slot}
      >
        <ToolbarSlot at={at}>{view === "rows" ? rowsBody : structure}</ToolbarSlot>
      </TabFrame>
    </div>
  );
}

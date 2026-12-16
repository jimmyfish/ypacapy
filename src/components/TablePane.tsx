import "./TablePane.css";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../store";
import { estimate } from "../lib/cells";
import { tableKey, tableSelect } from "../lib/sql";
import { caps, dbIsSchema } from "../lib/caps";
import { editWay, targetOf } from "../lib/edit";
import { capacityText, pageView, runMs } from "../lib/runState";
import { useRunKey } from "../lib/useRunKey";
import type { ResultSet, TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./RunKit";
import { RunBody } from "./RunBody";
import { TabFrame, RowPick, useTablePage } from "./TableKit";
import { ResultGrid, type ColKey, type GridEdit } from "./ResultGrid";
import { hasNextPage, Pager, ToolbarSlot, useToolbarSlot } from "./ResultTools";
import { ColumnEditor } from "./ColumnEditor";
import { InfoTable } from "./InfoTable";
import { SizeBar } from "./SizeBar";
import { fmtSize } from "../lib/sizes";
import { DdlButtons, DdlListing } from "./DdlListing";
import { ChevronRight, CircleAlert, FolderInput, Info, KeyRound, Link, RotateCcw, Rows3, ScanSearch, SearchX, TriangleAlert, ico } from "./Icon";
import { EmptyRow, EmptyState, InfoState, Obj, QueryChip } from "./EmptyState";
import { keyLabel } from "../lib/platform";
import { pairKey } from "../lib/autoPair";
import { fkLinks, fkWhere, type FollowReq } from "../lib/fk";
import { FkPeek } from "./FkPeek";
import { CsvDrop, csvImportable, startCsvImport, useCsvDrop } from "./CsvImport";

const upFirst = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** A table: its rows under a where filter (select … limit; a column head adds order by), its columns (edited in ColumnEditor), its indexes and keys, its size and its DDL. */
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
  // biome-ignore lint/correctness/useExhaustiveDependencies: targetOf reads only conn's engine and readOnly, so a new conn object (status, heartbeat) doesn't rebuild the target
  const target = useMemo(() => {
    if (!conn || !set) return null;
    if (tab.infoError) return `Could not read the columns of ${tab.table}: ${tab.infoError}`;
    if (!tab.info) return null;
    return targetOf(conn, tab.schema, tab.table, "*", set, tab.info.columns);
  }, [engine, set, tab.info, tab.infoError, tab.schema, tab.table, conn?.readOnly]);

  // ⌘↵ re-reads the rows
  useRunKey(() => void st.readTable(tab.id));

  // following a foreign key (T31): the page's key columns get an arrow; the peek belongs to the rows it opened from,
  // so a new read closes it
  const links = useMemo(() => fkLinks(tab.info, set?.columns ?? []), [tab.info, set?.columns]);
  const pane = useRef<HTMLDivElement>(null);
  const [peekAt, setPeekAt] = useState<{ set: ResultSet; req: FollowReq } | null>(null);
  const peek = set && peekAt?.set === set ? peekAt.req : null;
  const closePeek = useCallback(() => {
    setPeekAt(null);
    // back on the grid, unless the focus went on somewhere else (a click outside)
    const a = document.activeElement;
    if (!a || a === document.body || a.closest(".fk-peek")) pane.current?.querySelector<HTMLElement>(".grid-wrap")?.focus({ preventScroll: true });
  }, []);

  // the DDL view (T28) reads the table's DDL when it shows with none; asked: a read is on its way (Try again starts its
  // own), so showing the view again meanwhile doesn't read it twice
  const ddlAsked = useRef(false);
  const ddlShown = tab.view === "ddl" && !!caps(engine).ddl;
  useEffect(() => {
    if (tab.ddl || tab.ddlError) ddlAsked.current = false;
    else if (ddlShown && !ddlAsked.current) {
      ddlAsked.current = true;
      void useStore.getState().loadTableDdl(tab.id);
    }
  }, [ddlShown, tab.ddl, tab.ddlError, tab.id]);

  // Import a CSV (T32): into a table proper, on an engine with grid edits that isn't read only here. A .csv dropped on
  // the rows opens it too, while this tab is the one in front
  const tableKind = tab.info?.kind ?? tab.treeKind;
  const importable = csvImportable(conn) && (!tableKind || tableKind === "table");
  const dropArea = useRef<HTMLDivElement>(null);
  const front = useStore((s) => s.currentId === conn?.id && session?.activeTabId === tab.id);
  const dropping = useCsvDrop(importable && front && tab.view === "rows" && session?.status === "open", dropArea, (p) => void startCsvImport(conn!.id, tab.schema, tab.table, p));

  if (!conn || !session) return null;
  const can = caps(conn.engine);
  const importBtn = importable && (
    <button type="button" className="icon-btn csv-open" title="Import CSV…" aria-label={`Import CSV into ${tab.table}`} disabled={session.status !== "open"} onClick={() => void startCsvImport(conn.id, tab.schema, tab.table)}>
      <FolderInput {...ico} />
    </button>
  );
  const drop = dropping && <CsvDrop table={tab.table} file={dropping} />;
  const path = [conn.name, session.database, dbIsSchema(conn.engine) ? "" : tab.schema].filter(Boolean).join(" / ");
  // what a row is called (DynamoDB's are items): "Rows", "rows"
  const row = editWay(conn.engine).row;
  const Rows = `${upFirst(row)}s`;
  // the page's place and range (lib/runState.ts): paged by state, a page can come back short (DynamoDB's limit counts
  // items read, not found), so the rows before it are what the pages before it came back with, as the tab kept them.
  // noMatch: a limit that counts items read found nothing in this page, though the table goes on (NextToken came back).
  // An empty page past the first shows the grid with the columns of the last page that had rows (none come with no
  // rows), else the catalog's
  const page = pageView(tab, o, { engine: conn.engine, limit, rows: set?.rows.length ?? 0, cols: (tab.info?.columns ?? []).map((c) => ({ name: c.name, type: c.type })) });
  const { byState, rows, noMatch } = page;
  const from = page.before + 1;
  const to = page.before + rows;
  const where = tab.where.trim();
  /** the table's partition key, as its catalog gives it first (DynamoDB's where hint) */
  const pkName = tab.info?.columns.find((c) => c.primary)?.name;
  // sizes on disk (T27): a table's, never a view's (it holds no data of its own); a tab kept on Size where there's
  // none shows its rows
  const kind = tab.info?.kind ?? tab.treeKind;
  const hasSize = can.sizes === "tables" && kind !== "view" && kind !== "foreign";
  // DDL from the catalog (T28): any table the engine has DDL for, a view too
  const hasDdl = !!can.ddl;
  const view = (tab.view === "size" && !hasSize) || (tab.view === "ddl" && !hasDdl) ? "rows" : tab.view;
  const setView = (v: TableTab["view"]) => st.updateTab(tab.id, "table", { view: v });
  const shownSet: ResultSet | undefined = set && rows > 0 ? set : !noMatch ? page.empty : undefined;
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
        children: (
          <span>
            {conn.name}, {tab.schema}
            {can.scope === "region" ? "" : `.${tab.table}`}
          </span>
        ),
      }}
      reread={() => void st.readTable(tab.id, { offset: tab.offset })}
    >
      {shownSet ? (
        <div className="state csv-state" ref={dropArea}>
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
            act={importBtn || undefined}
            follow={
              shownSet === set && Object.keys(links).length
                ? {
                    links,
                    open: (req) => {
                      if (req.toTab) st.openTable(req.link.key.target.schema, req.link.key.target.table, { where: fkWhere(conn.engine, req.link, req.values, req.types) });
                      else if (set) setPeekAt({ set, req });
                    },
                  }
                : undefined
            }
            pager={
              <Pager
                lead={<RowPick tab={tab} rowLimit={rowLimit} label={Rows} />}
                range={
                  can.itemReads ? (
                    <span title="No total: a Scan doesn't count, it only says whether there's more">{rows > 0 ? `${from} – ${to}` : `No more ${row}s`}</span>
                  ) : rows > 0 ? (
                    `${from} – ${to}`
                  ) : (
                    `No more ${row}s`
                  )
                }
                onPrev={tab.offset === 0 ? undefined : () => void st.readTable(tab.id, { offset: Math.max(0, tab.offset - limit) })}
                onNext={!hasNextPage(o, rows) ? undefined : () => void st.readTable(tab.id, { offset: tab.offset + limit })}
              />
            }
          />
          {drop}
        </div>
      ) : (
        o?.kind === "done" && (
          <div className="state csv-state" ref={dropArea}>
            {noMatch ? (
              <EmptyState
                tone="match"
                icon={SearchX}
                title="Nothing matched in this page"
                line={`${can.name} read ${limit} ${row}s and none ${where ? `had ${where}` : "matched"}. That isn't the end of ${tab.table}: Next page reads on.`}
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
                    No {row} of <Obj>{tab.table}</Obj> matches this filter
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
                    <Obj>{tab.table}</Obj> has no {row}s
                  </>
                }
                actions={
                  importBtn && (
                    <button type="button" className="btn" disabled={session.status !== "open"} onClick={() => void startCsvImport(conn.id, tab.schema, tab.table)}>
                      <FolderInput {...ico} />
                      Import CSV…
                    </button>
                  )
                }
              />
            )}
            {drop}
          </div>
        )
      )}
    </RunBody>
  );

  const info = tab.info;
  const keyTable = can.itemReads?.keyTable;
  const size = tab.size?.tables[0];
  const sizeView = (
    <div className="structure sz">
      {size ? (
        <SizeBar data={size.data} indexes={size.indexes} other={size.other} otherLabel={tab.size?.otherLabel ?? null} line="on disk, with its indexes" />
      ) : (
        !tab.sizeError && (
          <div className="empty">
            <span className="spinner" />
            <strong>Reading the size of {tab.table}</strong>
          </div>
        )
      )}
      {tab.sizeError && (
        <p className="sz-err">
          <CircleAlert {...ico} />
          <span>Couldn't read the size: {tab.sizeError}</span>
        </p>
      )}
      {!!tab.size?.indexes.length && (
        <InfoTable
          title="Indexes"
          cols={[
            { head: "Name", cell: (i) => i.name },
            { head: "Size", headClass: "num", cls: "num", cell: (i) => fmtSize(i.bytes) },
          ]}
          rows={tab.size.indexes}
          rowKey={(i) => i.name}
        />
      )}
      <p className="sz-note">
        <Info {...ico} />
        <span>From the catalog, so no row is read. Deleted rows can keep their space until the database reuses it.</span>
      </p>
    </div>
  );
  const ddl = tab.ddl;
  const ddlView = ddl ? (
    <div className="structure ddl">
      <div className="ddl-tools">
        <p className="ddl-src">{ddl.source}</p>
        <DdlButtons text={ddl.text} title={`${tab.table} DDL`} />
      </div>
      <div className="ddl-card">
        <DdlListing text={ddl.text} engine={conn.engine} label={`DDL of ${tab.table}`} />
      </div>
    </div>
  ) : tab.ddlError ? (
    <div className="state">
      <EmptyState
        tone="error"
        icon={TriangleAlert}
        title={
          <>
            Couldn't read the DDL of <Obj>{tab.table}</Obj>
          </>
        }
        extra={<pre className="db-says es-says">{tab.ddlError}</pre>}
        actions={
          <button
            type="button"
            className="btn"
            onClick={() => {
              ddlAsked.current = true;
              void st.loadTableDdl(tab.id, true);
            }}
          >
            <RotateCcw {...ico} />
            Try again
          </button>
        }
      />
    </div>
  ) : (
    <div className="state">
      <div className="empty">
        <span className="spinner" />
        <strong>Reading the DDL</strong>
      </div>
    </div>
  );
  const structure =
    view === "rows" ? null : view === "size" ? sizeView : view === "ddl" ? ddlView : !info ? (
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
  const shownView = keyTable && view !== "rows" && view !== "size" && view !== "ddl" ? "indexes" : view;
  const scans = can.itemReads?.scans;

  return (
    <div className="work-body" ref={pane}>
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
          ...(hasSize ? [{ view: "size" as const, label: "Size", n: tab.size?.tables[0] ? fmtSize(tab.size.tables[0].total) : undefined, title: "On disk, with its indexes" }] : []),
          ...(hasDdl ? [{ view: "ddl" as const, label: "DDL" }] : []),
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
      <FkPeek tabId={tab.id} engine={conn.engine} req={view === "rows" ? peek : null} onClose={closePeek} />
    </div>
  );
}

import "./SizesPane.css";
import { useState, type CSSProperties, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { caps } from "../lib/caps";
import { estimate } from "../lib/cells";
import { fmtSize } from "../lib/sizes";
import { basename } from "../lib/platform";
import { runError, type SizesTab, type TableSize } from "../types";
import { RefreshBtn } from "./RunKit";
import { SizeBar } from "./SizeBar";
import { EmptyState, Obj } from "./EmptyState";
import { ArrowDown, Info, RotateCcw, TriangleAlert, ico, icoC } from "./Icon";

type SortKey = "name" | "rows" | "data" | "idx" | "other" | "total";

/**
 * A schema's sizes (T27): every table by what it takes on disk, from the catalog only (never a count). Heads sort
 * (names a–z, numbers biggest first, again flips); a name opens the table, on its Size view where it has one. A file
 * engine (SQLite, DuckDB) says what the whole file takes, as it isn't split by table.
 */
export function SizesPane({ tab }: { tab: SizesTab }) {
  const { conn, session } = useCurrent();
  const st = useStore.getState();
  const [by, setBy] = useState<SortKey>("total");
  const [desc, setDesc] = useState(true);
  if (!conn || !session) return null;
  const can = caps(conn.engine);
  const file = can.sizes === "file";
  const busy = tab.run.status === "running";
  const error = runError(tab.run);
  const data = tab.data;
  const noun = can.schemaTree?.leaf ?? "table";
  const tree = session.tree[tab.schema]?.data?.tables;
  const est = (name: string) => tree?.find((t) => t.name === name)?.estimate ?? null;

  const open = (name: string) => {
    st.openTable(tab.schema, name);
    // where the table tab has a Size view, it opens on it
    if (can.sizes !== "tables") return;
    const s = useStore.getState();
    const id = s.currentId ? s.sessions[s.currentId]?.activeTabId : undefined;
    if (id) s.updateTab(id, "table", { view: "size" });
  };

  const sortBy = (k: SortKey) => {
    if (k === by) setDesc(!desc);
    else {
      setBy(k);
      setDesc(k !== "name");
    }
  };

  let body: ReactNode;
  if (error) {
    body = (
      <EmptyState
        tone="error"
        icon={TriangleAlert}
        title={
          <>
            Couldn't read the sizes of <Obj>{tab.schema}</Obj>
          </>
        }
        extra={<pre className="db-says es-says">{error}</pre>}
        actions={
          <button type="button" className="btn" onClick={() => void st.readSizes(tab.id)}>
            <RotateCcw {...ico} />
            Try again
          </button>
        }
      />
    );
  } else if (busy || !data) {
    body = (
      <div className="empty">
        <span className="spinner" />
        <strong>Reading sizes</strong>
        <span>
          {conn.name}, {tab.schema}
        </span>
      </div>
    );
  } else if (file) {
    const where = conn.file ? basename(conn.file) : tab.database;
    body = (
      <div className="structure sz">
        <div className="sz-head">
          <p className="sz-total">
            {data.database !== null ? (
              <>
                <span>{where} takes</span>
                <strong>{fmtSize(data.database)}</strong>
                <span>on disk</span>
              </>
            ) : (
              <span>{can.name} didn't say what {where} takes on disk.</span>
            )}
          </p>
        </div>
        <p className="sz-note">
          <Info {...ico} />
          <span>From the file's own page count, so no row is read. {can.name} keeps every table in this one file, so it isn't split by table.</span>
        </p>
      </div>
    );
  } else {
    const tables = data.tables;
    const hasIdx = tables.some((t) => t.indexes !== null);
    const hasOther = data.otherLabel !== null;
    const sum = (f: (t: TableSize) => number | null) => tables.reduce((a, t) => a + (f(t) ?? 0), 0);
    const biggest = Math.max(1, ...tables.map((t) => t.total));
    const key: Record<SortKey, (t: TableSize) => number | string> = {
      name: (t) => t.name,
      rows: (t) => est(t.name) ?? -1,
      data: (t) => t.data,
      idx: (t) => t.indexes ?? -1,
      other: (t) => t.other ?? -1,
      total: (t) => t.total,
    };
    const f = key[by];
    const list = [...tables].sort((a, b) => {
      const x = f(a);
      const y = f(b);
      const c = typeof x === "string" ? x.localeCompare(y as string) : x - (y as number);
      return desc ? -c : c;
    });
    const head = (k: SortKey, label: string, num = true) => (
      <th scope="col" className={`sz-th${num ? " num" : ""}`} aria-sort={by === k ? (desc ? "descending" : "ascending") : undefined}>
        <button type="button" className="sz-sort" onClick={() => sortBy(k)}>
          {label}
          <ArrowDown {...icoC("sz-dir")} />
        </button>
      </th>
    );
    const many = `${tables.length} ${noun}${tables.length === 1 ? "" : "s"}`;
    body = (
      <div className="structure sz">
        <SizeBar data={sum((t) => t.data)} indexes={hasIdx ? sum((t) => t.indexes) : null} other={hasOther ? sum((t) => t.other) : null} otherLabel={data.otherLabel} line={`in ${many}, with their indexes`} />
        {data.database !== null && (
          <p className="sz-db">
            The whole {tab.database} database takes {fmtSize(data.database)}.
          </p>
        )}
        {!tables.length && (
          <p className="sz-db">
            No {noun}s in {tab.schema}.
          </p>
        )}
        {tables.length > 0 && (
          <div className="grid-wrap">
            <table className="grid sz-grid sz-tables">
              <thead>
                <tr>
                  {head("name", noun === "collection" ? "Collection" : "Table", false)}
                  {head("rows", "Rows")}
                  {head("data", noun === "collection" ? "Data" : "Table data")}
                  {hasIdx && head("idx", "Indexes")}
                  {hasOther && head("other", data.otherLabel ?? "Other")}
                  {head("total", "Total")}
                  <th scope="col" className="sz-share-h">
                    <span className="sr-only">Share of the schema</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {list.map((t) => (
                  <tr key={t.name}>
                    <td>
                      <button type="button" className="sz-open" title={`Open ${t.name}`} onClick={() => open(t.name)}>
                        {t.name}
                      </button>
                    </td>
                    <td className="num">{estimate(est(t.name))}</td>
                    <td className="num">{fmtSize(t.data)}</td>
                    {hasIdx && <td className="num">{t.indexes !== null ? fmtSize(t.indexes) : ""}</td>}
                    {hasOther && <td className="num">{t.other !== null ? fmtSize(t.other) : ""}</td>}
                    <td className="num sz-sum">{fmtSize(t.total)}</td>
                    <td className="sz-share">
                      <span className="sz-share-bar" style={{ "--w": `${((t.total / biggest) * 100).toFixed(1)}%` } as CSSProperties} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sz-note">
          <Info {...ico} />
          <span>From the catalog, so no row is read. Views hold no data, so they're not listed. Rows are estimates.</span>
        </p>
      </div>
    );
  }

  return (
    <div className="work-body sz-body">
      <div className="req-title">
        <span className="name name--static">{tab.schema}</span>
        <span className="path">
          {conn.name} / {tab.database ? `${tab.database} / ` : ""}
          {tab.schema}
        </span>
        <RefreshBtn title="Read the sizes again" disabled={busy || session.status !== "open"} onClick={() => void st.readSizes(tab.id)} />
      </div>
      <div className="state">{body}</div>
    </div>
  );
}

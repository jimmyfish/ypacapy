import "./QCollectionPane.css";
import { useEffect, useMemo, useState } from "react";
import { DEFAULT_ROW_LIMIT, useCurrent, useStore } from "../store";
import { api, errText } from "../lib/api";
import { estimate } from "../lib/cells";
import { QD_DOCS, deletePointReq, pointDoc, pointsOf, qdOf, rangeIndexReq, searchVector, tabVectors, treeCollection, vectorKind, vectorPeek, vectorsOf } from "../lib/qdreq";
import { badBox } from "../lib/tabPages";
import { QD_REST, qdPointsReq } from "../lib/qdTab";
import { duration } from "../lib/time";
import type { QdFind, QdInfo, QdPoint, QdVector, TableTab } from "../types";
import { RefreshBtn, RunGroup } from "./QueryPane";
import { RowPick } from "./TablePane";
import { Pager } from "./ResultTools";
import { DocCards, type CardExtra } from "./DocCards";
import { Box, DocResults, InfoState, KvTable, PagerTotal, ShowAs, usePagerCount, useRunKey } from "./DocPaneKit";
import { ChevronDown, ChevronRight, Funnel, Layers, ListTree, MoveUpRight, RotateCcw, ScanSearch, SearchX, Shredder, SlidersHorizontal, SquareCode, ico, icoC } from "./Icon";
import { EmptyRow, EmptyState, Obj } from "./EmptyState";

/** a point's vectors, read when its card asks (one GET points/<id>); by the point's id */
type VecState = { busy?: boolean; vec?: Record<string, unknown> | null; err?: string };

const MODES: [QdFind["mode"], string, string][] = [
  ["browse", "Browse", "Read the points in id order: a scroll"],
  ["similar", "Similar to", "Points near a point, by its own stored vector"],
  ["vector", "Vector", "Points near a vector you paste"],
];

const vecTitle = (v: QdVector) => `${v.name || "vector"}: ${v.sparse ? "sparse vector" : `${v.size ?? "?"} numbers`}${v.distance ? `, ${v.distance}` : ""}`;

/**
 * A Qdrant collection (or alias): its points under a find bar, its info and its payload indexes. Browse is a scroll
 * in id order that pages on next_page_offset; Similar to (a point's own vector) and Vector (one pasted in) are a
 * query that pages by offset, best first. The filter is Qdrant's filter object and applies to all three. Vectors
 * stay on the server unless the vectors switch is on; a card reads its point's vectors when asked.
 */
export function QCollectionPane({ tab }: { tab: TableTab }) {
  const { conn, session } = useCurrent();
  const appLimit = useStore((s) => s.settings.rowLimit);
  const rowLimit = conn?.rowLimit || appLimit || DEFAULT_ROW_LIMIT;
  const limit = Number(tab.limit) > 0 ? Number(tab.limit) : rowLimit;
  const st = useStore.getState();
  const busy = tab.run.status === "running";
  const o = tab.run.outcome;
  const set = o?.kind === "done" ? o.sets[o.sets.length - 1] : undefined;
  const points = useMemo(() => pointsOf(set), [set]);
  const docs = useMemo(() => points.map(pointDoc), [points]);
  const qt = qdOf(tab);
  const qd = qt.find;
  const browse = qd.mode === "browse";
  const tree = session?.qd?.data;
  const coll = treeCollection(tree, tab.table);
  const vectors = tabVectors(tab, tree);
  const using = searchVector(vectors, qd.using);
  const [optsOpen, setOptsOpen] = useState(false);
  const [vecs, setVecs] = useState<Record<string, VecState>>({});
  // a new page: the vectors read on the last one go
  useEffect(() => setVecs({}), [points]);
  // a read shows the points, from any subtab
  const read = (offset = tab.offset) => {
    if (tab.view !== "rows") st.updateTab(tab.id, { view: "rows" });
    void st.readTable(tab.id, { offset });
  };
  useRunKey(() => read(0));
  // "1 – 20 of N": Browse with no filter is points_count (~), never counted; with a filter, N waits for "count"
  // (one points/count, exact off). A search has no total: it's the best matches, as many as asked for
  const filterText = tab.where.trim();
  const est = coll?.points ?? null;
  const pagerCount = usePagerCount(tab.run.runId);

  if (!conn || !session) return null;
  const put = (patch: Partial<TableTab>) => st.updateTab(tab.id, patch);
  const setQd = (patch: Partial<QdFind>) => put({ qd: { ...qt, find: { ...qd, ...patch } } });
  const bad = badBox(o);
  const showOpts = optsOpen || bad === "payload" || bad === "order";
  const n = set?.rows.length ?? 0;
  const view = tab.view;
  const named = vectors.some((v) => v.name);

  // Open as a request: the last page's request as sent, else the one the boxes make (built in Rust, not sent)
  const asRequest = async () => {
    try {
      const { path, body } = qt.sent ?? (await api.qdPointsRequest(qdPointsReq(conn, tab, limit, tab.offset, session)));
      st.newQueryTab(`POST ${path}\n${JSON.stringify(body, null, 2)}\n`, tab.table);
    } catch (e) {
      st.showToast(errText(e));
    }
  };
  // updateTab is synchronous: the read that follows sees the new boxes
  const reset = () => {
    put({ where: "", project: "", sort: "", limit: "", qd: { ...qt, find: { mode: "browse", vectors: qd.vectors } } });
    void st.readTable(tab.id, { offset: 0 });
  };
  const similar = (id: QdPoint["id"], name?: string) => {
    setQd({ mode: "similar", point: String(id), ...(name !== undefined ? { using: name } : {}) });
    void st.readTable(tab.id, { offset: 0 });
  };
  const deletePoint = async (id: QdPoint["id"]) => {
    const e = await st.restWrite(conn.id, deletePointReq(tab.table, id), { help: `It deletes 1 point from ${tab.table}.`, label: "Delete" });
    if (e === null) {
      st.showToast("Deleted 1 point");
      read(tab.offset);
    } else if (e) st.showToast(e);
  };
  const readVectors = async (id: QdPoint["id"]) => {
    const k = String(id);
    setVecs((v) => ({ ...v, [k]: { busy: true } }));
    try {
      const p = await st.tabRead(conn.id, api.qdPoint(conn.id, tab.table, k));
      setVecs((v) => ({ ...v, [k]: { vec: vectorsOf(p) ?? {} } }));
    } catch (e) {
      setVecs((v) => ({ ...v, [k]: { err: errText(e) } }));
    }
  };
  // order_by on a field without a range index: the index it needs, typed from the values on screen
  const makeIndex = async (field: string) => {
    const e = await st.restWrite(conn.id, rangeIndexReq(tab.table, field, points), { help: `It adds a payload index to ${tab.table}. Qdrant builds it in the background.`, label: "Create index", safe: true });
    if (e === null) {
      void st.loadTableInfo(tab.id);
      read(0);
    } else if (e) st.showToast(e);
  };

  const optsSet = [tab.project?.trim(), browse && tab.sort?.trim(), !browse && qd.threshold?.trim(), qd.vectors, tab.limit && Number(tab.limit) !== rowLimit].filter(Boolean).length;
  const as = tab.as ?? "json";
  const seg = <ShowAs as={as} onAs={(a) => put({ as: a })} noun={`${QD_DOCS.noun}s`} cards={QD_REST.seg} />;
  const pager = (
    <Pager
      lead={<RowPick tab={tab} rowLimit={rowLimit} label="Points" />}
      range={
        <>
          {n ? `${tab.offset + 1} – ${tab.offset + n}` : "No points"}
          {n > 0 && browse && (
            <PagerTotal
              state={pagerCount}
              text={filterText}
              narrowed={!!filterText}
              est={est}
              estTitle="points_count from GET collections, approximate"
              countTitle={`Count the points this filter matches: one points/count on ${conn.name}, exact off`}
              countedTitle="points/count with exact off: Qdrant's estimate"
              count={() => st.tabRead(conn.id, api.qdCount(conn.id, tab.table, filterText || undefined))}
            />
          )}
        </>
      }
      onPrev={tab.offset === 0 ? undefined : () => read(Math.max(0, tab.offset - limit))}
      onNext={qt.more ? () => read(tab.offset + limit) : undefined}
    />
  );

  // a card: Find similar and Delete in its toolbar, a row per vector under its payload
  const extra: CardExtra = {
    noun: "point",
    acts: (at) =>
      vectors.length > 0 && (
        <button type="button" className="icon-btn" title={`Find points like this one${using?.name ? `, by ${using.name}` : ""}`} aria-label="Find similar" onClick={() => similar(points[at].id, using?.name)}>
          <ScanSearch {...ico} />
        </button>
      ),
    last: (at) => (
      <button type="button" className="icon-btn jv-danger" title="Delete point" aria-label="Delete point" onClick={() => void deletePoint(points[at].id)}>
        <Shredder {...ico} />
      </button>
    ),
    rows: (at) => {
      const id = points[at].id;
      const sent = vectorsOf(points[at]);
      return <VectorRows id={id} vectors={vectors} state={vecs[String(id)] ?? (sent ? { vec: sent } : {})} onRead={() => void readVectors(id)} onSimilar={(name) => similar(id, name)} />;
    },
  };

  const pointsBody = (
    <DocResults
      tab={tab}
      conn={conn}
      reading={`POST collections/${tab.table}/points/${browse ? "scroll" : "query"}, limit ${limit}`}
      set={set}
      shown={n > 0}
      table={as === "table"}
      lead={seg}
      pager={pager}
      label={`Points of ${tab.table}`}
      formats={QD_DOCS}
      cards={<DocCards docs={docs} label={`Points of ${tab.table}`} json extra={extra} />}
      // order_by on a field without a range index: the index it needs, behind the write guard
      error={({ page }, shown) =>
        shown(
          page?.kind === "needsIndex" && (
            <button type="button" className="btn" onClick={() => void makeIndex(page.field)}>
              Create an index on {page.field}…
            </button>
          ),
        )
      }
      empty={
        tab.offset > 0 ? (
          <EmptyState tone="empty" icon={Layers} title="No more points" line="The page before this one was the last." actions={<button type="button" className="btn" onClick={() => read(0)}>Back to the first page</button>} />
        ) : filterText || (!browse && qd.threshold?.trim()) ? (
          <EmptyState
            tone="match"
            icon={SearchX}
            title={
              <>
                No point in <Obj>{tab.table}</Obj> matches {filterText ? "this filter" : "this score"}
              </>
            }
            line={`The ${browse ? "scroll" : "search"} ran and found nothing. A match on a keyword has to be exact, case too.`}
            actions={
              <button type="button" className="link" onClick={reset}>
                Clear the filter
              </button>
            }
          />
        ) : (
          <EmptyState
            tone="empty"
            icon={Layers}
            title={
              <>
                <Obj>{tab.table}</Obj> has no points
              </>
            }
            line="A point shows here once something upserts it: PUT collections/<name>/points."
          />
        )
      }
    />
  );

  const ms = o && "ms" in o ? o.ms : null;
  return (
    <div className="work-body">
      <div className="mq-bar qd-bar" role="group" aria-label={`Find points in ${tab.table}`}>
        <div className="mq-row">
          <span className="seg qd-mode" role="group" aria-label="Find points by">
            {MODES.map(([m, label, title]) => (
              <button key={m} type="button" aria-pressed={qd.mode === m} title={title} disabled={m !== "browse" && !vectors.length && !!tree} onClick={() => setQd({ mode: m })}>
                {label}
              </button>
            ))}
          </span>
          <Box id={`mq-f-${tab.id}`} label="filter" icon={<Funnel {...icoC("mq-k-ico")} />} className="mq-filter" placeholder='{ "must": [ … ] }' value={tab.where} invalid={bad === "filter"} onChange={(v) => put({ where: v })} />
        </div>
        <div className="mq-actions">
          <button type="button" className="btn btn--quiet mq-more mq-ico-btn" aria-label="Options" aria-expanded={showOpts} aria-controls={`mq-opts-${tab.id} mq-paging-${tab.id}`} title="Payload, vectors, order and limit" onClick={() => setOptsOpen(!showOpts)}>
            <ChevronRight {...icoC("mq-more-ico")} />
            <SlidersHorizontal {...icoC("mq-narrow-ico")} />
            <span className="btn-label">Options</span>
            {!showOpts && optsSet > 0 && (
              <span className="mq-set" title={`${optsSet} option${optsSet > 1 ? "s" : ""} set`}>
                {optsSet}
              </span>
            )}
          </button>
          <button type="button" className="btn btn--quiet mq-ico-btn" title="Back to Browse with no filter" aria-label="Reset" onClick={reset}>
            <RotateCcw {...icoC("mq-narrow-ico")} />
            <span className="btn-label">Reset</span>
          </button>
          <button type="button" className="btn btn--quiet mq-ico-btn" title="Open this as a request in a new query tab" aria-label="Open as a request" onClick={() => void asRequest()}>
            <SquareCode {...ico} />
            <span className="btn-label">Open as a request</span>
          </button>
          <RefreshBtn title="Read this page again" disabled={busy || session.status !== "open"} onClick={() => read()} />
          <RunGroup busy={busy} disabled={session.status !== "open"} onRun={() => read(0)} kbd="⌘↵" />
        </div>
        {!browse && (
          <div className="mq-row qd-target">
            {qd.mode === "similar" ? (
              <label className="mq-field qd-point-f" htmlFor={`qd-p-${tab.id}`}>
                <span className="mq-k">point</span>
                <input id={`qd-p-${tab.id}`} className="mq-in" spellCheck={false} autoComplete="off" placeholder="a point's id, a number or a UUID" aria-invalid={bad === "point" || undefined} value={qd.point ?? ""} onChange={(e) => setQd({ point: e.target.value })} onKeyDown={(e) => e.key === "Enter" && read(0)} />
              </label>
            ) : (
              <Box id={`qd-v-${tab.id}`} label="vector" className="qd-vec-f" placeholder="[0.0213, -0.0871, …]" value={qd.vector ?? ""} invalid={bad === "vector"} onChange={(v) => setQd({ vector: v })} />
            )}
            {named && (
              <label className="mq-field mq-using" htmlFor={`qd-u-${tab.id}`}>
                <span className="mq-k">using</span>
                <select id={`qd-u-${tab.id}`} className="mq-sel" aria-label="Vector to search by" value={using?.name ?? ""} onChange={(e) => setQd({ using: e.target.value })}>
                  {vectors
                    .filter((v) => v.name)
                    .map((v) => (
                      <option key={v.name} value={v.name}>
                        {v.name} ({v.sparse ? "sparse" : v.size}
                        {v.distance ? `, ${v.distance}` : ""})
                      </option>
                    ))}
                </select>
                <ChevronDown {...icoC("mq-sel-chev")} />
              </label>
            )}
          </div>
        )}
        <div className="mq-row mq-opts" id={`mq-opts-${tab.id}`} hidden={!showOpts}>
          <Box id={`mq-p-${tab.id}`} label="payload" placeholder='["name", "price"]' value={tab.project ?? ""} invalid={bad === "payload"} onChange={(v) => put({ project: v })} />
          {browse ? (
            <Box id={`mq-s-${tab.id}`} label="order" className="qd-order" placeholder='{ "key": "price", "direction": "asc" }' value={tab.sort ?? ""} invalid={bad === "order"} onChange={(v) => put({ sort: v })} />
          ) : (
            <label className="mq-field mq-num qd-thr">
              <span className="mq-k">score ≥</span>
              <input className="mq-in" inputMode="decimal" placeholder="any" spellCheck={false} autoComplete="off" value={qd.threshold ?? ""} onChange={(e) => setQd({ threshold: e.target.value.replace(/[^\d.-]/g, "") })} onKeyDown={(e) => e.key === "Enter" && read(0)} />
            </label>
          )}
        </div>
        <div className="mq-paging" id={`mq-paging-${tab.id}`} hidden={!showOpts}>
          <label className="mq-field mq-num qd-vswitch" title="Off: each point's vectors are read when you open them. On: every page carries them">
            <span className="mq-k">vectors</span>
            <input type="checkbox" className="switch" role="switch" checked={!!qd.vectors} onChange={(e) => setQd({ vectors: e.target.checked })} />
          </label>
          <label className="mq-field mq-num">
            <span className="mq-k">limit</span>
            <input className="mq-in" inputMode="numeric" placeholder={String(rowLimit)} spellCheck={false} autoComplete="off" value={tab.limit ?? ""} onChange={(e) => put({ limit: e.target.value.replace(/\D/g, "") })} onKeyDown={(e) => e.key === "Enter" && read(0)} />
          </label>
        </div>
      </div>
      <div className="req-title">
        <span className="name name--static">{tab.table}</span>
        <span className="path">
          {conn.name} / {tab.table}
        </span>
      </div>
      <section className="response" aria-label={tab.table}>
        <nav className="subtabs" aria-label="Collection">
          <button type="button" className="subtab" aria-pressed={view === "rows"} onClick={() => put({ view: "rows" })}>
            Points
            {est !== null && (
              <span className="n" title="points_count from GET collections, approximate. Nothing is counted">
                ~{estimate(est)}
              </span>
            )}
          </button>
          <button type="button" className="subtab" aria-pressed={view === "columns"} onClick={() => put({ view: "columns" })}>
            Info
          </button>
          <button type="button" className="subtab" aria-pressed={view === "indexes"} onClick={() => put({ view: "indexes" })}>
            Payload index{qt.info && <span className="n">{qt.info.payloadIndex.length}</span>}
          </button>
          <span className="push meta">
            <span className="dim">{busy ? "reading" : ms !== null ? duration(ms) : ""}</span>
          </span>
        </nav>
        {view === "rows" ? pointsBody : !qt.info ? <InfoState what={view === "columns" ? "collection's info" : "payload indexes"} error={qt.infoError} /> : view === "columns" ? <QdInfoView tab={tab} info={qt.info} /> : <QdIndexView tab={tab} info={qt.info} />}
      </section>
    </div>
  );
}

/** A card's vector rows: each of the collection's vectors, as its kind until read, then its first values */
function VectorRows({ id, vectors, state, onRead, onSimilar }: { id: unknown; vectors: QdVector[]; state: VecState; onRead: () => void; onSimilar: (name?: string) => void }) {
  const read = state.vec !== undefined && state.vec !== null;
  return vectors.map((v, i) => {
    const val = state.vec?.[v.name];
    return (
      <div key={`vec/${v.name}`} className="jv-node">
        <div className="jv-row jv-ro qd-vrow" style={{ ["--d" as string]: 0 }} title={vecTitle(v)}>
          <span className="jv-caret-sp" />
          <span className="jv-k qd-vk">
            <MoveUpRight {...ico} />
            {v.name || "vector"}
          </span>
          <span className="jp">:</span>
          <span className="jv-v">
            {state.busy ? (
              <span className="qd-busy">
                <span className="spinner spinner--sm" aria-hidden="true" />
                reading
              </span>
            ) : state.err && i === 0 ? (
              <span className="qd-err" title={state.err}>
                couldn't read it
              </span>
            ) : read ? (
              val === undefined ? (
                <span className="jv-peek">not on this point</span>
              ) : (
                <>
                  <span className="jv-kind">{vectorKind(v, val)}</span>
                  <span className="jv-peek qd-peek">{vectorPeek(val)}</span>
                </>
              )
            ) : (
              <>
                <span className="jv-kind">{vectorKind(v)}</span>
                <span className="jv-peek">not read</span>
              </>
            )}
          </span>
          <span className="qd-vacts">
            {!read && !state.busy && i === 0 && (
              <button type="button" className="btn btn--quiet qd-vbtn" title={`Read this point's vectors${vectors.length > 1 ? `, all ${vectors.length}` : ""}: one GET points/${String(id)}`} onClick={onRead}>
                {state.err ? "Read again" : "Read vectors"}
              </button>
            )}
            {read && val !== undefined && (
              <>
                <button type="button" className="btn btn--quiet qd-vbtn" title="Copy the whole vector as JSON" onClick={() => void navigator.clipboard?.writeText(JSON.stringify(val)).then(() => useStore.getState().showToast(`Copied ${v.name || "the vector"}`))}>
                  Copy
                </button>
                <button type="button" className="btn btn--quiet qd-vbtn" title={`Find points near this one by ${v.name || "its vector"}`} onClick={() => onSimilar(v.name || undefined)}>
                  Find similar
                </button>
              </>
            )}
          </span>
        </div>
      </div>
    );
  });
}

/** Where Info and Payload index came from, and Read again */
function ReadAgain({ tab }: { tab: TableTab }) {
  return (
    <p className="fields-note">
      Read with GET collections/{tab.table} and GET collections/{tab.table}/aliases.{" "}
      <button type="button" className="link" onClick={() => void useStore.getState().loadTableInfo(tab.id)}>
        Read again
      </button>
    </p>
  );
}

const num = (n: number) => n.toLocaleString();

/** Info: the collection's status and counts, its vectors, its HNSW settings and the aliases that point to it */
function QdInfoView({ tab, info }: { tab: TableTab; info: QdInfo }) {
  const rows: [string, string, string?][] = [
    ["Status", info.status ?? "unknown", info.optimizer ? `optimizer: ${info.optimizer}` : undefined],
    ["Points", info.points !== null ? `~${num(info.points)}` : "unknown", "Qdrant calls it approximate"],
  ];
  if (info.indexedVectors !== null) rows.push(["Indexed vectors", num(info.indexedVectors), info.vectors.length > 1 ? "every vector together" : undefined]);
  if (info.segments !== null) rows.push(["Segments", num(info.segments)]);
  if (info.shards !== null) rows.push(["Shards", num(info.shards), info.replication !== null ? `each on ${num(info.replication)} peer${info.replication === 1 ? "" : "s"}` : undefined]);
  rows.push(["Payload", info.payloadOnDisk ? "on disk" : "in memory"]);
  const index: [string, number | null, string?][] = [
    ["hnsw m", info.hnswM],
    ["hnsw ef_construct", info.hnswEfConstruct],
    ["full_scan_threshold", info.fullScanThreshold, "below this many points, a search reads them all"],
    ["indexing_threshold", info.indexingThreshold, "the optimizer indexes a segment past this size"],
  ];
  return (
    <div className="structure">
      <h3>Collection</h3>
      <KvTable rows={rows} />
      <h3>Vectors</h3>
      {info.vectors.length ? (
        <div className="grid-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Size</th>
                <th scope="col">Distance</th>
                <th scope="col">Details</th>
              </tr>
            </thead>
            <tbody>
              {info.vectors.map((v) => (
                <tr key={v.name}>
                  <td className="mono">{v.name || <span className="muted">unnamed</span>}</td>
                  <td className={v.sparse ? undefined : "num"}>{v.sparse ? "sparse" : (v.size ?? "")}</td>
                  <td>{v.distance ?? ""}</td>
                  <td>{v.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyRow icon={MoveUpRight} title="No vectors configured." line="The collection's config names none." />
      )}
      <h3>Index</h3>
      <KvTable rows={index.flatMap(([k, v, note]) => (v === null ? [] : [[k, num(v), note] as [string, string, string?]]))} />
      {info.aliases.length > 0 && (
        <>
          <h3>Aliases</h3>
          <KvTable rows={info.aliases.map((a) => [a, "points here"])} />
        </>
      )}
      <ReadAgain tab={tab} />
    </div>
  );
}

/** Payload index: payload_schema's fields, their type and how many points each covers */
function QdIndexView({ tab, info }: { tab: TableTab; info: QdInfo }) {
  return (
    <div className="structure">
      <h3>Payload index</h3>
      <p className="fields-note">From payload_schema in GET collections/{tab.table}. A filter on any field works; an index makes it fast, and order_by needs a range index (integer, float or datetime).</p>
      {info.payloadIndex.length ? (
        <div className="grid-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th scope="col">Field</th>
                <th scope="col">Type</th>
                <th scope="col" className="num">
                  Points
                </th>
              </tr>
            </thead>
            <tbody>
              {info.payloadIndex.map((f) => (
                <tr key={f.field}>
                  <td className="fpath">{f.field}</td>
                  <td className="mono">{f.kind}</td>
                  <td className="num">{f.points?.toLocaleString() ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EmptyRow icon={ListTree} title="No payload indexes." line="Filters still work; they read every point's payload." />
      )}
      <ReadAgain tab={tab} />
    </div>
  );
}

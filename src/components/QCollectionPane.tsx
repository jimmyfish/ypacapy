import "./QCollectionPane.css";
import { useMemo, useState } from "react";
import { useStore } from "../store";
import { api, errText } from "../lib/api";
import { useCopied } from "../lib/copyText";
import { QD_TAB } from "../lib/docTab";
import { deletePointReq, pointDoc, pointsOf, qdOf, rangeIndexReq, searchVector, tabVectors, treeCollection, vectorKind, vectorPeek, vectorsOf } from "../lib/qdreq";
import { runIdOf } from "../lib/runState";
import { badBox } from "../lib/tabPages";
import { qdPointsReq } from "../lib/qdTab";
import type { QdFind, QdInfo, QdPoint, QdVector, TableTab } from "../types";
import { DocCards, type CardExtra } from "./DocCards";
import { Box, KvTable } from "./DocPaneKit";
import { DocTabPane, useDocTab } from "./DocTabPane";
import { Check, ChevronDown, ListTree, MoveUpRight, ScanSearch, Shredder, ico, icoC } from "./Icon";
import { EmptyRow, InfoState } from "./EmptyState";
import { InfoTable } from "./InfoTable";
import { SegThumb } from "./SegThumb";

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
  const qt = qdOf(tab);
  const qd = qt.find;
  // a read shows the points, from any subtab; Reset goes back to Browse
  const kit = useDocTab(tab, { resetTo: { qd: { ...qt, find: { mode: "browse", vectors: qd.vectors } } } });
  const { conn, session, st, limit, o, last: set, put, read } = kit;
  const points = useMemo(() => pointsOf(set), [set]);
  const docs = useMemo(() => points.map(pointDoc), [points]);
  const browse = qd.mode === "browse";
  const tree = session?.qd?.data;
  const coll = treeCollection(tree, tab.table);
  const vectors = tabVectors(tab, tree);
  const using = searchVector(vectors, qd.using);
  // "1 – 20 of N": Browse with no filter is points_count (~), never counted; with a filter, N waits for "count"
  // (one points/count, exact off). A search has no total: it's the best matches, as many as asked for
  const filterText = tab.where.trim();
  const est = coll?.points ?? null;

  if (!conn || !session) return null;
  const setQd = (patch: Partial<QdFind>) => put({ qd: { ...qt, find: { ...qd, ...patch } } });
  const bad = badBox(o);
  const n = set?.rows.length ?? 0;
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
  const similar = (id: QdPoint["id"], name?: string) => {
    setQd({ mode: "similar", point: String(id), ...(name !== undefined ? { using: name } : {}) });
    void st.readTable(tab.id, { offset: 0 });
  };
  // asked first, like a Redis key's Delete; then it runs behind the write guard (which asks again on Low and Strict)
  const askDelete = (id: QdPoint["id"]) =>
    st.openModal({
      kind: "confirm",
      title: "Delete this point?",
      message: `Capy deletes point ${id} from ${tab.table} on ${conn.name}.`,
      final: true,
      subject: { icon: "table-2", name: String(id), meta: tab.table, mono: true },
      onConfirm: () => void deletePoint(id),
    });
  const deletePoint = async (id: QdPoint["id"]) => {
    const e = await st.restWrite(conn.id, deletePointReq(tab.table, id), { help: `It deletes 1 point from ${tab.table}.`, label: "Delete" });
    if (e === null) {
      st.showToast("Deleted 1 point");
      read(tab.offset);
    } else if (e) st.showToast(e);
  };
  // order_by on a field without a range index: the index it needs, typed from the values on screen
  const makeIndex = async (field: string) => {
    const e = await st.restWrite(conn.id, rangeIndexReq(tab.table, field, points), { help: `It adds a payload index to ${tab.table}. Qdrant builds it in the background.`, label: "Create index", safe: true });
    if (e === null) {
      void st.loadTableInfo(tab.id);
      read(0);
    } else if (e) st.showToast(e);
  };

  return (
    <DocTabPane
      tab={tab}
      spec={QD_TAB}
      kit={kit}
      set={set}
      n={n}
      bad={bad}
      est={est}
      filterLead={
        // biome-ignore lint/a11y/useSemanticElements: an inline segmented control in the filter line; a <fieldset> would bring its own border, padding and block layout
        <span className="seg qd-mode" role="group" aria-label="Find points by">
          {MODES.map(([m, label, title]) => (
            <button key={m} type="button" aria-pressed={qd.mode === m} title={title} disabled={m !== "browse" && !vectors.length && !!tree} onClick={() => setQd({ mode: m })}>
              {label}
            </button>
          ))}
          <SegThumb />
        </span>
      }
      target={
        !browse && (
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
        )
      }
      // the order box on Browse; a search pages by score, so it takes a floor instead
      opts={
        <>
          <Box id={`mq-p-${tab.id}`} label="payload" placeholder='["name", "price"]' value={tab.project ?? ""} invalid={bad === "payload"} onChange={(v) => put({ project: v })} />
          {browse ? (
            <Box id={`mq-s-${tab.id}`} label="order" className="qd-order" placeholder='{ "key": "price", "direction": "asc" }' value={tab.sort ?? ""} invalid={bad === "order"} onChange={(v) => put({ sort: v })} />
          ) : (
            <label className="mq-field mq-num">
              <span className="mq-k">score ≥</span>
              <input className="mq-in" inputMode="decimal" placeholder="any" spellCheck={false} autoComplete="off" value={qd.threshold ?? ""} onChange={(e) => setQd({ threshold: e.target.value.replace(/[^\d.-]/g, "") })} onKeyDown={(e) => e.key === "Enter" && read(0)} />
            </label>
          )}
        </>
      }
      paging={
        <label className="mq-field mq-num qd-vswitch" title="Off: each point's vectors are read when you open them. On: every page carries them">
          <span className="mq-k">vectors</span>
          <input type="checkbox" className="switch" role="switch" aria-checked={!!qd.vectors} checked={!!qd.vectors} onChange={(e) => setQd({ vectors: e.target.checked })} />
        </label>
      }
      optsSet={[tab.project?.trim(), browse && tab.sort?.trim(), !browse && qd.threshold?.trim(), qd.vectors]}
      onOpen={() => void asRequest()}
      total={browse ? { text: filterText, narrowed: !!filterText, count: () => st.tabRead(conn.id, api.qdCount(conn.id, tab.table, filterText || undefined)) } : undefined}
      hasNext={!!qt.more}
      cards={<PointCards key={runIdOf(tab.run)} tab={tab} connId={conn.id} points={points} docs={docs} vectors={vectors} using={using} onSimilar={similar} onDelete={askDelete} />}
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
      narrowed={filterText ? "filter" : !browse && qd.threshold?.trim() ? "score" : null}
      badges={{ indexes: qt.info ? { n: qt.info.payloadIndex.length } : undefined }}
      info={!qt.info ? <InfoState what={tab.view === "columns" ? "collection's info" : "payload indexes"} error={qt.infoError} /> : tab.view === "columns" ? <QdInfoView tab={tab} info={qt.info} /> : <QdIndexView tab={tab} info={qt.info} />}
    />
  );
}

/**
 * The page's points as cards: Find similar and Delete in a card's toolbar, a row per vector under its payload. A
 * point's vectors are read when its card asks (one GET points/<id>) and kept for this page: the pane remounts it
 * for each read.
 */
function PointCards({ tab, connId, points, docs, vectors, using, onSimilar, onDelete }: { tab: TableTab; connId: string; points: QdPoint[]; docs: unknown[]; vectors: QdVector[]; using: QdVector | undefined; onSimilar: (id: QdPoint["id"], name?: string) => void; onDelete: (id: QdPoint["id"]) => void }) {
  const [vecs, setVecs] = useState<Record<string, VecState>>({});
  const readVectors = async (id: QdPoint["id"]) => {
    const k = String(id);
    setVecs((v) => ({ ...v, [k]: { busy: true } }));
    try {
      const st = useStore.getState();
      const p = await st.tabRead(connId, api.qdPoint(connId, tab.table, k));
      setVecs((v) => ({ ...v, [k]: { vec: vectorsOf(p) ?? {} } }));
    } catch (e) {
      setVecs((v) => ({ ...v, [k]: { err: errText(e) } }));
    }
  };
  const extra: CardExtra = {
    noun: "point",
    acts: (at) =>
      vectors.length > 0 && (
        <button type="button" className="icon-btn" title={`Find points like this one${using?.name ? `, by ${using.name}` : ""}`} aria-label="Find similar" onClick={() => onSimilar(points[at].id, using?.name)}>
          <ScanSearch {...ico} />
        </button>
      ),
    last: (at) => (
      <button type="button" className="icon-btn jv-danger" title="Delete point" aria-label="Delete point" onClick={() => onDelete(points[at].id)}>
        <Shredder {...ico} />
      </button>
    ),
    rows: (at) => {
      const id = points[at].id;
      const sent = vectorsOf(points[at]);
      return <VectorRows id={id} vectors={vectors} state={vecs[String(id)] ?? (sent ? { vec: sent } : {})} onRead={() => void readVectors(id)} onSimilar={(name) => onSimilar(id, name)} />;
    },
  };
  return <DocCards docs={docs} label={`Points of ${tab.table}`} json extra={extra} />;
}

/** A card's vector rows: each of the collection's vectors, as its kind until read, then its first values */
function VectorRows({ id, vectors, state, onRead, onSimilar }: { id: unknown; vectors: QdVector[]; state: VecState; onRead: () => void; onSimilar: (name?: string) => void }) {
  const read = state.vec !== undefined && state.vec !== null;
  // a vector's Copy: the check for a moment after it copies, keyed by the vector's name
  const { copied, copy } = useCopied();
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
                <button type="button" className="btn btn--quiet qd-vbtn" title="Copy the whole vector as JSON" data-copied={copied(v.name) || undefined} onClick={() => void copy(JSON.stringify(val), v.name || "the vector", v.name)}>
                  {copied(v.name) && <Check {...ico} />}
                  {copied(v.name) ? "Copied" : "Copy"}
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
      <InfoTable
        title="Vectors"
        rows={info.vectors}
        rowKey={(v) => v.name}
        cols={[
          { head: "Name", cls: "mono", cell: (v) => v.name || <span className="muted">unnamed</span> },
          { head: "Size", cls: (v) => (v.sparse ? undefined : "num"), cell: (v) => (v.sparse ? "sparse" : (v.size ?? "")) },
          { head: "Distance", cell: (v) => v.distance ?? "" },
          { head: "Details", cell: (v) => v.note },
        ]}
        empty={<EmptyRow icon={MoveUpRight} title="No vectors configured." line="The collection's config names none." />}
      />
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
      <InfoTable
        title="Payload index"
        note={<>From payload_schema in GET collections/{tab.table}. A filter on any field works; an index makes it fast, and order_by needs a range index (integer, float or datetime).</>}
        rows={info.payloadIndex}
        rowKey={(f) => f.field}
        cols={[
          { head: "Field", cls: "fpath", cell: (f) => f.field },
          { head: "Type", cls: "mono", cell: (f) => f.kind },
          { head: "Points", headClass: "num", cls: "num", cell: (f) => f.points?.toLocaleString() ?? "" },
        ]}
        empty={<EmptyRow icon={ListTree} title="No payload indexes." line="Filters still work; they read every point's payload." />}
      />
      <ReadAgain tab={tab} />
    </div>
  );
}

import "./RestSide.css";
import { useState, type ReactNode } from "react";
import { useCurrent, useStore } from "../store";
import { estimate } from "../lib/cells";
import { qdRowWaits } from "../lib/qdTab";
import type { EsIndex, QdCollection, Session } from "../types";
import { Row, type MenuItem } from "./SideRow";
import { Activity, Braces, Camera, ChevronDown, ChevronRight, Copy, Eye, EyeOff, Folder, Info, Layers, Link, ListTree, RefreshCw, Search, SearchX, Settings2, Shredder, SquareCode, icoC, ico } from "./Icon";
import { EmptyState, QueryChip } from "./EmptyState";

/**
 * The sidebars of the engines whose tree is a few flat groups, read in one go: Elasticsearch and OpenSearch
 * (indices, data streams, aliases) and Qdrant (collections, aliases). Nothing here writes: a delete opens the request
 * in a query tab, behind the write guard.
 */

/** onSeen: the row came into view (Qdrant reads a collection's own info then) */
type Leaf = { key: string; name: string; icon: ReactNode; indent: number; menu: MenuItem[]; extra?: ReactNode; count?: number | null; dim?: boolean; onSeen?: () => void };

/** What both trees build rows with: the filter's match, a leaf that opens its tab, a group that folds, and the
 *  menu's Copy and open-on-a-view */
function flatTree(id: string, session: Session, q: string, words: { count: string; opens: string }) {
  const st = useStore.getState();
  const activeTab = session.tabs.find((t) => t.id === session.activeTabId);
  const current = (name: string) => activeTab?.kind === "table" && activeTab.table === name;
  return {
    hits: (name: string) => !q || name.toLowerCase().includes(q),
    copy: (text: string) => void navigator.clipboard?.writeText(text).then(() => st.showToast(`Copied ${text}`)),
    /** the name's tab, on Info or its second view */
    openView: (name: string, view: "columns" | "indexes") => {
      st.openTable("", name);
      const t = useStore.getState().sessions[id]?.tabs.find((x) => x.kind === "table" && x.table === name);
      if (t) st.updateTab(t.id, { view });
    },
    leaf: ({ key, name, icon, indent, menu, extra, count, dim, onSeen }: Leaf) => (
      <Row key={key} indent={indent} current={current(name)} name={name} items={menu} className={dim ? "el-dim" : undefined} onSeen={onSeen}>
        <button type="button" className="row-main" title={`Open the ${words.opens} of ${name}`} onClick={() => st.openTable("", name)}>
          {icon}
          <span className="name">{name}</span>
          {extra}
          {count !== null && count !== undefined && (
            <span className="count est" title={words.count}>
              {estimate(count)}
            </span>
          )}
        </button>
      </Row>
    ),
    /** a group: starts open, and a folded one remembers it. folder: Elasticsearch's daily indices folded into one
     *  row inside a group, which starts closed */
    group: (path: string, label: string, n: number, folder = false) => {
      const open = !!q || (folder ? !!session.expanded[path] : session.expanded[path] !== false);
      return [
        open,
        <Row key={path} indent={folder ? 16 : undefined} className={folder ? undefined : "collection"}>
          <button type="button" className="row-main" aria-expanded={open} onClick={() => st.setExpanded(path, !open)}>
            {open ? <ChevronDown {...icoC("caret")} /> : <ChevronRight {...icoC("caret")} />}
            {folder && <Folder {...icoC("folder")} />}
            <span className="name">{label}</span>
            <span className="count">({n})</span>
          </button>
        </Row>,
      ] as const;
    },
  };
}

/** The frame both trees sit in: the head, the filter and Refresh (and any tool of the engine's), the tree's state
 *  lines, its rows, the empty and no-match states, and the footer */
function Frame({
  title,
  filter,
  setFilter,
  filterAria,
  tools,
  session,
  load,
  loaded,
  nothing,
  nothingLine,
  empty,
  foot,
  children,
}: {
  /** Indices, Collections */
  title: string;
  filter: string;
  setFilter: (f: string) => void;
  filterAria: string;
  tools?: ReactNode;
  session: Session;
  load?: { state: "loading" | "loaded" | "error"; error?: string };
  loaded: boolean;
  nothing: boolean;
  nothingLine: string;
  empty: ReactNode;
  foot?: ReactNode;
  children: ReactNode;
}) {
  const what = title.toLowerCase();
  return (
    <>
      <div className="side-head">
        <h2>{title}</h2>
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input className="field" placeholder={`Filter ${what}`} aria-label={filterAria} autoComplete="off" spellCheck={false} value={filter} onChange={(e) => setFilter(e.target.value)} />
        </div>
        {tools}
        <button type="button" className="icon-btn icon-btn--outline" title="Read the tree again" aria-label={`Refresh ${what}`} onClick={() => useStore.getState().refreshTree()}>
          <RefreshCw {...ico} />
        </button>
      </div>
      <div className="tree">
        {session.status === "opening" && <div className="tree-note">Connecting…</div>}
        {load?.state === "loading" && !loaded && <div className="tree-note">Reading {what}…</div>}
        {load?.state === "error" && <div className="tree-note err">{load.error}</div>}
        {loaded && !nothing && children}
        {empty}
        {nothing && (
          <EmptyState
            size="sm"
            tone="match"
            icon={SearchX}
            title={
              <>
                Nothing matches <QueryChip q={filter.trim()} onClear={() => setFilter("")} />
              </>
            }
            line={nothingLine}
          />
        )}
      </div>
      {foot && <div className="side-foot">{foot}</div>}
    </>
  );
}

/** Elasticsearch: daily (or monthly) indices that share a stem fold into one row: logs-2026.12.* */
function foldDaily(list: EsIndex[]): (EsIndex | { stem: string; items: EsIndex[] })[] {
  const stemOf = (n: string) => /^(.*?[-_.])\d{4}[-.]\d{2}([-.]\d{2})?$/.exec(n)?.[1];
  const byStem = new Map<string, EsIndex[]>();
  for (const i of list) {
    const s = stemOf(i.name);
    if (s) byStem.set(s, [...(byStem.get(s) ?? []), i]);
  }
  const out: (EsIndex | { stem: string; items: EsIndex[] })[] = [];
  const done = new Set<string>();
  for (const i of list) {
    const s = stemOf(i.name);
    const group = s ? byStem.get(s) : undefined;
    if (!s || !group || group.length < 2) out.push(i);
    else if (!done.has(s)) {
      done.add(s);
      // logs-2026.12.01 and logs-2026.12.02 fold as logs-2026.12.*; across months, logs-*
      const common = group.map((g) => g.name).reduce((a, b) => {
        let k = 0;
        while (k < a.length && a[k] === b[k]) k++;
        return a.slice(0, k);
      });
      out.push({ stem: common.replace(/[^-_.]*$/, ""), items: group });
    }
  }
  return out;
}

/**
 * Elasticsearch and OpenSearch: indices, data streams and aliases from one _cat/indices, _data_stream and _alias,
 * read when the connection opens and on Refresh. Counts are docs.count, the index's own number: nothing is counted.
 * Hidden and system indices (a leading dot) stay out until Show hidden. Health shows only when it isn't green.
 */
export function EsSide() {
  const { id, conn, session } = useCurrent();
  const [filter, setFilter] = useState("");
  const st = useStore.getState();
  if (!id || !conn || !session) return null;
  const es = session.es;
  const data = es?.data;
  const hidden = !!es?.hidden;
  const q = filter.trim().toLowerCase();
  const t = flatTree(id, session, q, { count: "docs.count from _cat/indices, the index's own number. Nothing is counted", opens: "documents" });
  const shown = <T extends { name: string; hidden: boolean }>(xs: T[]) => xs.filter((x) => (hidden || !x.hidden) && t.hits(x.name));
  const menu = (name: string, kind: "index" | "stream" | "alias"): MenuItem[] => [
    { label: "Open documents", icon: <Braces {...ico} />, run: () => st.openTable("", name) },
    { label: `New request on this ${kind === "stream" ? "data stream" : kind}`, icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`GET ${name}/_search\n{\n  "query": { "match_all": {} }\n}\n`, name) },
    { label: "Mapping", icon: <ListTree {...ico} />, run: () => t.openView(name, "columns") },
    { label: "Settings", icon: <Settings2 {...ico} />, run: () => t.openView(name, "indexes") },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => t.copy(name) },
    ...(kind === "alias"
      ? []
      : [
          { label: "sep", sep: true, run: () => {} },
          { label: kind === "stream" ? "Delete data stream…" : "Delete index…", icon: <Shredder {...ico} />, danger: true, run: () => st.newQueryTab(`DELETE ${kind === "stream" ? "_data_stream/" : ""}${name}\n`, "Delete " + name) },
        ]),
  ];
  const health = (i: EsIndex) =>
    i.status === "close" ? (
      <span className="el-health" data-h="closed" title="Closed: it keeps its data and takes no reads or writes">
        closed
      </span>
    ) : i.health && i.health !== "green" ? (
      <span className="el-health" data-h={i.health} title={i.health === "yellow" ? "A replica shard isn't assigned. Every primary is, so reads and writes work" : "A primary shard isn't assigned"}>
        {i.health}
      </span>
    ) : null;
  const indexRow = (i: EsIndex, indent: number) => t.leaf({ key: `idx/${i.name}`, name: i.name, icon: <Braces {...icoC("kind")} />, indent, menu: menu(i.name, "index"), extra: health(i), count: i.docs, dim: i.hidden });
  const indices = data ? shown(data.indices) : [];
  const streams = data ? shown(data.streams) : [];
  const aliases = data ? shown(data.aliases) : [];
  const [iOpen, iHead] = t.group("es/indices", "Indices", indices.length);
  const [sOpen, sHead] = t.group("es/streams", "Data streams", streams.length);
  const [aOpen, aHead] = t.group("es/aliases", "Aliases", aliases.length);
  const hideLabel = hidden ? "Hide hidden and system indices" : "Show hidden and system indices";

  return (
    <Frame
      title="Indices"
      filter={filter}
      setFilter={setFilter}
      filterAria="Filter indices, data streams and aliases"
      tools={
        <button type="button" className="icon-btn icon-btn--outline el-hidden" aria-pressed={hidden} title={hideLabel} aria-label={hideLabel} onClick={() => st.setEsHidden(!hidden)}>
          {hidden ? <Eye {...ico} /> : <EyeOff {...ico} />}
        </button>
      }
      session={session}
      load={es}
      loaded={!!data}
      nothing={!!data && q !== "" && !indices.length && !streams.length && !aliases.length}
      nothingLine={hidden ? "Searches the indices, data streams and aliases read so far, hidden ones too." : "Searches the indices, data streams and aliases read so far. Hidden ones too, once Show hidden is on."}
      empty={data && !q && !data.indices.length && !data.streams.length && <EmptyState size="sm" icon={Braces} title="No indices yet" line="An index shows here once something writes to it." />}
      foot={
        data?.health && (
          <div className="scan-more" title="From _cluster/health, read with the tree">
            <span>
              Cluster {data.cluster} is {data.health}
              {data.nodes !== null ? `, ${data.nodes} node${data.nodes === 1 ? "" : "s"}` : ""}
            </span>
          </div>
        )
      }
    >
      {(!q || indices.length > 0) && iHead}
      {iOpen &&
        foldDaily(indices).map((f) => {
          if (!("stem" in f)) return indexRow(f, 24);
          const path = `es/fold/${f.stem}`;
          // a folded group of daily indices starts closed
          const [open, head] = t.group(path, `${f.stem}*`, f.items.length, true);
          return (
            <div key={path}>
              {head}
              {open && f.items.map((i) => indexRow(i, 40))}
            </div>
          );
        })}
      {streams.length > 0 && sHead}
      {sOpen && streams.map((s) => t.leaf({ key: `ds/${s.name}`, name: s.name, icon: <Activity {...icoC("kind")} />, indent: 24, menu: menu(s.name, "stream"), count: s.docs, dim: s.hidden }))}
      {aliases.length > 0 && aHead}
      {aOpen &&
        aliases.map((a) => {
          const to = a.indices.length === 1 ? a.indices[0] : `${a.indices.length} indices`;
          const extra = (
            <span className="el-alias-to" title={`${a.name} points to ${to}`}>
              {to}
            </span>
          );
          return t.leaf({ key: `al/${a.name}`, name: a.name, icon: <Link {...icoC("kind")} />, indent: 24, menu: menu(a.name, "alias"), extra, dim: a.hidden });
        })}
    </Frame>
  );
}

/** Qdrant's status words: green says nothing; the rest show beside the name */
const QD_STATUS: Record<string, [string, string]> = {
  yellow: ["optimizing", "Optimizing. Reads and writes work; searches can be slower until it's done"],
  grey: ["pending", "Optimizations pending: Qdrant restarted and waits for the next write to start them"],
  red: ["error", "Something failed in this collection. Info says what"],
};

/**
 * Qdrant: collections and aliases by name, read when the connection opens and on Refresh. A collection's row reads
 * its own info (status when it isn't green, points_count) as it comes into view: one GET collections/<name>. Create
 * snapshot and Delete collection open the request in a query tab, behind the write guard.
 */
export function QdSide() {
  const { id, conn, session } = useCurrent();
  const [filter, setFilter] = useState("");
  const st = useStore.getState();
  if (!id || !conn || !session) return null;
  const qd = session.qd;
  const data = qd?.data;
  const q = filter.trim().toLowerCase();
  const t = flatTree(id, session, q, { count: "points_count from GET collections/<name>. Qdrant calls it approximate", opens: "points" });
  const menu = (name: string, alias: boolean): MenuItem[] => [
    { label: "Open points", icon: <Layers {...ico} />, run: () => st.openTable("", name) },
    { label: "New request on this collection", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`POST collections/${name}/points/scroll\n{\n  "limit": 20,\n  "with_payload": true\n}\n`, name) },
    { label: "Info", icon: <Info {...ico} />, run: () => t.openView(name, "columns") },
    { label: "Payload index", icon: <ListTree {...ico} />, run: () => t.openView(name, "indexes") },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => t.copy(name) },
    ...(alias
      ? []
      : [
          { label: "sep", sep: true, run: () => {} },
          { label: "Create snapshot…", icon: <Camera {...ico} />, run: () => st.newQueryTab(`POST collections/${name}/snapshots?wait=true\n`, "Snapshot " + name) },
          { label: "Delete collection…", icon: <Shredder {...ico} />, danger: true, run: () => st.newQueryTab(`DELETE collections/${name}\n`, "Delete " + name) },
        ]),
  ];
  const status = (c: QdCollection) =>
    c.error ? (
      <span className="el-health" data-h="red" title={c.error}>
        unread
      </span>
    ) : c.status && QD_STATUS[c.status] ? (
      <span className="el-health" data-h={c.status} title={QD_STATUS[c.status][1]}>
        {QD_STATUS[c.status][0]}
      </span>
    ) : null;

  // a row watches for view only while it waits to be read
  const colls = data ? data.collections.filter((c) => t.hits(c.name)) : [];
  const aliases = data ? data.aliases.filter((a) => t.hits(a.name) || t.hits(a.collection)) : [];
  const [cOpen, cHead] = t.group("qd/collections", "Collections", colls.length);
  const [aOpen, aHead] = t.group("qd/aliases", "Aliases", aliases.length);

  return (
    <Frame
      title="Collections"
      filter={filter}
      setFilter={setFilter}
      filterAria="Filter collections and aliases"
      session={session}
      load={qd}
      loaded={!!data}
      nothing={!!data && q !== "" && !colls.length && !aliases.length}
      nothingLine="Searches the collections and aliases read so far."
      empty={data && !q && !data.collections.length && <EmptyState size="sm" icon={Layers} title="No collections yet" line="A collection shows here once something creates it: PUT collections/<name> in a query tab." />}
      foot={
        data && (
          <div className="scan-more el-cluster" title="From GET / and GET cluster, read when ypacapy connected">
            <span>
              {data.server} {data.peers > 1 ? `on ${data.peers} peers` : "on one node"}
            </span>
          </div>
        )
      }
    >
      {(!q || colls.length > 0) && cHead}
      {cOpen &&
        colls.map((c) =>
          t.leaf({ key: `coll/${c.name}`, name: c.name, icon: <Layers {...icoC("kind")} />, indent: 24, menu: menu(c.name, false), extra: status(c), count: c.points, onSeen: qdRowWaits(session, c.name) ? () => void st.readTreeRow(id, c.name) : undefined }),
        )}
      {aliases.length > 0 && aHead}
      {aOpen &&
        aliases.map((a) => {
          const extra = (
            <span className="el-alias-to" title={`${a.name} points to ${a.collection}`}>
              {a.collection}
            </span>
          );
          return t.leaf({ key: `alias/${a.name}`, name: a.name, icon: <Link {...icoC("kind")} />, indent: 24, menu: menu(a.name, true), extra });
        })}
    </Frame>
  );
}

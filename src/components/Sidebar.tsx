import "./Sidebar.css";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useCurrent, useStore, type SideView } from "../store";
import { api, errText } from "../lib/api";
import { estimate } from "../lib/cells";
import { qualified } from "../lib/sql";
import { clockOf, dayLabel, startOfDay } from "../lib/time";
import { ttlLeft } from "../lib/time";
import type { Engine, Saved, ScanKey, TreeTable } from "../types";
import { caps } from "../lib/caps";
import { family, type Family } from "../lib/engines";
import { COPY } from "../lib/platform";
import { Row, type MenuItem } from "./SideRow";
import { EsSide, QdSide } from "./RestSide";
import { SideLink } from "./ConnStatus";
import { Bookmark, Braces, ChevronDown, ChevronRight, Copy, Database, Eye, Folder, HistoryIcon, Info, Key, KeyRound, Layers, Network, RefreshCw, Search, SearchX, Shredder, SquareCode, SquareFunction, SquareTerminal, Table2, Timer, TimerOff, icoC, ico } from "./Icon";
import { EmptyState, Keys, Obj, QueryChip } from "./EmptyState";

/** db.<name> when the name allows it, db.getCollection("…") otherwise */
export const mongoColl = (name: string) => (/^[A-Za-z_$][\w$]*$/.test(name) && !["getCollection", "runCommand"].includes(name) ? `db.${name}` : `db.getCollection(${JSON.stringify(name)})`);

/** Redis: an argument as redis-cli reads it, in double quotes when it has spaces or quotes */
export const redisArg = (k: string) => (/^[^\s"'\\]+$/.test(k) && k ? k : `"${k.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t")}"`);
/** Redis: the command that reads a key whole, by type */
export const READ_WHOLE: Record<string, (k: string) => string> = {
  string: (k) => `GET ${k}`,
  hash: (k) => `HGETALL ${k}`,
  list: (k) => `LRANGE ${k} 0 -1`,
  set: (k) => `SMEMBERS ${k}`,
  zset: (k) => `ZRANGE ${k} 0 -1 REV WITHSCORES`,
  stream: (k) => `XREVRANGE ${k} + - COUNT 100`,
};
/** Redis: a key's type as a badge, coloured from the connection palette (River, Amethyst, Emerald, Carrot, Sunflower, Turquoise) */
const TYPE_BADGE: Record<string, [string, number]> = { string: ["STR", 1], hash: ["HASH", 4], list: ["LIST", 2], set: ["SET", 3], zset: ["ZSET", 7], stream: ["STREAM", 5] };
export function RedisType({ type }: { type: string }) {
  const [label, n] = TYPE_BADGE[type] ?? [type.replace(/[^A-Za-z]/g, "").slice(0, 6).toUpperCase() || "?", 8];
  return (
    <span className="rtype" style={{ "--fg": `var(--proj-${n}-fg)`, "--bg": `var(--proj-${n}-bg)` } as React.CSSProperties} title={type}>
      {label}
    </span>
  );
}

type TreeKind = TreeTable["kind"];

/** What DROP calls a tree object; a materialized view is the engine's to say (ClickHouse drops one as a view) */
const DROP_WORD: Partial<Record<TreeKind, string>> = { view: "view", foreign: "foreign table", dictionary: "dictionary" };
const dropWord = (engine: Engine, kind: TreeKind): string => (kind === "matview" ? caps(engine).matview : (DROP_WORD[kind] ?? "table"));
/** a table proper, with rows of its own: the diagram draws it and Truncate empties it */
const isTable = (kind: TreeKind) => kind === "table" || kind === "foreign";

/** each engine family's tree: Redis's keys, Elasticsearch's indices, Qdrant's collections, else the schema */
const SIDES: Record<Family, () => React.JSX.Element | null> = { sql: SchemaSide, mongo: SchemaSide, redis: RedisSide, es: EsSide, qd: QdSide };

export function Sidebar({ view, onResizeStart }: { view: SideView; onResizeStart: (e: React.MouseEvent) => void }) {
  const { conn } = useCurrent();
  const Side = SIDES[family(conn?.engine).family];
  return (
    <aside className="sidebar">
      <div className="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide" onMouseDown={onResizeStart} />
      {view === "schema" ? <Side /> : view === "history" ? <HistorySide /> : <SavedSide />}
      <SideLink />
    </aside>
  );
}

/** "tables, views or functions": a list in words, the last joined with "or" */
const listWords = (w: string[]) => (w.length < 2 ? w.join("") : `${w.slice(0, -1).join(", ")} or ${w[w.length - 1]}`);

function SchemaSide() {
  const { id, conn, session } = useCurrent();
  const [filter, setFilter] = useState("");
  const st = useStore.getState();
  const activeTab = session?.tabs.find((t) => t.id === session.activeTabId);
  const q = filter.trim().toLowerCase();
  if (!id || !conn || !session) return null;
  const engine = conn.engine;
  const schemas = session.info?.schemas ?? [];
  const hits = (name: string) => !q || name.toLowerCase().includes(q);
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => st.showToast(`Copied ${text}`));

  const mongo = engine === "mongo";
  // ClickHouse: databases are the tree's top level, as MongoDB's are; no foreign keys, so no diagram. Cassandra's
  // keyspaces are, the same way.
  const can = caps(engine);
  const dbs = can.tree === "db";
  // a database or keyspace, in the tree's words
  const top = can.db.toLowerCase();
  // the engine's own databases (MongoDB) or keyspaces (Cassandra): last, folded
  const { system } = can;
  // MongoDB: a collection's menu. Drop opens db.x.drop() in a query tab, behind the write guard, never run here.
  const collMenu = (db: string, name: string, view: boolean): MenuItem[] => [
    { label: "Open documents", icon: <Braces {...ico} />, run: () => st.openTable(db, name) },
    { label: "New query on this collection", icon: <SquareCode {...ico} />, run: () => (db !== session.database ? void st.setDatabase(db).then(() => st.newQueryTab(`${mongoColl(name)}.find({})\n`)) : st.newQueryTab(`${mongoColl(name)}.find({})\n`)) },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
    { label: "Info", icon: <Info {...ico} />, run: () => st.openModal({ kind: "collInfo", connId: id, database: db, collection: name }) },
    { label: "sep", sep: true, run: () => {} },
    { label: view ? "Drop view" : "Drop collection", danger: true, run: () => st.newQueryTab(`${mongoColl(name)}.drop()\n`, "Drop " + name) },
  ];
  const tableMenu = (schema: string, name: string, kind: TreeKind): MenuItem[] => [
    { label: "Open rows", icon: <Table2 {...ico} />, run: () => st.openTable(schema, name) },
    { label: "New query on this table", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`select *\nfrom ${qualified(engine, schema, name)}\n`) },
    // views declare no keys and are never drawn
    ...(can.diagram && isTable(kind) ? [{ label: "Show diagram", icon: <Network {...ico} />, run: () => st.openDiagram(schema, name) }] : []),
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
    { label: "sep", sep: true, run: () => {} },
    // never run on the person's behalf: the statement opens in a query tab, behind the write guard
    ...(!isTable(kind) ? [] : [{ label: "Truncate", danger: true, run: () => st.newQueryTab(`truncate table ${qualified(engine, schema, name)};\n`, "Truncate " + name) }]),
    { label: "Drop", danger: true, run: () => st.newQueryTab(`drop ${dropWord(engine, kind)} ${qualified(engine, schema, name)};\n`, "Drop " + name) },
  ];

  let anyLeaf = false;
  // MongoDB: admin, config and local go last, under System databases, folded until opened; Cassandra's system_*
  const sysOpen = !!session.expanded["~system/"] || !!q;
  // what the filter searches, in the tree's words
  const [objects, names] = mongo ? ["collections and views", "collection and view names"] : engine === "mssql" ? ["tables, views, procedures and functions", "table, view, procedure and function names"] : ["tables, views and functions", "table, view and function names"];
  const renderSchema = (schema: string) => {
    const base = system.includes(schema) ? 16 : 0;
    const node = session.tree[schema];
    const open = !!session.expanded[schema] || (!!q && node?.state === "loaded");
    // a materialized view is listed with the tables unless the engine has no other kind of view (Cassandra)
    const isView = (k: TreeKind) => k === "view" || (k === "matview" && can.matviewsIn === "views");
    const tables = node?.data?.tables.filter((t) => !isView(t.kind)) ?? [];
    const views = node?.data?.tables.filter((t) => isView(t.kind)) ?? [];
    const fns = node?.data?.functions ?? [];
    const procs = node?.data?.procedures;
    type Group = [string, string, { name: string; est?: number | null; kind: TreeKind | "function" | "procedure" }[]];
    const groups: Group[] = [
      ["tables", mongo ? "Collections" : "Tables", tables.map((t) => ({ name: t.name, est: t.estimate, kind: t.kind }))],
      ["views", can.matviewsIn === "views" ? "Materialized views" : "Views", views.map((t) => ({ name: t.name, kind: t.kind }))],
      // stored procedures, from engines that list them (SQL Server), between views and functions as SSMS has them
      ...(procs ? [["procs", "Procedures", procs.map((p) => ({ name: p, kind: "procedure" }))] as Group] : []),
      ...(engine === "sqlite" || mongo ? [] : [["functions", can.functions, fns.map((f) => ({ name: f, kind: "function" }))] as Group]),
    ];
    const matching = groups.map(([k, l, items]) => [k, l, items.filter((i) => hits(i.name))] as const);
    const count = node?.data ? node.data.tables.length + node.data.functions.length + (procs?.length ?? 0) : null;
    if (q && node?.state === "loaded" && !matching.some(([, , items]) => items.length)) return null;
    if (q && node?.state !== "loaded") return null;
    return (
      <div key={schema}>
        <Row
          className={base ? undefined : "collection"}
          indent={base || undefined}
          name={schema}
          items={[
            { label: dbs ? `Refresh ${top}` : "Refresh schema", icon: <RefreshCw {...ico} />, run: () => void st.loadSchema(schema) },
            { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(schema) },
            // ER diagram: engines with foreign keys
            ...(can.diagram ? [{ label: "Show diagram", icon: <Network {...ico} />, run: () => st.openDiagram(schema, null) }] : []),
          ]}
        >
          <button type="button" className="row-main" aria-expanded={open} onClick={() => st.toggle(schema)}>
            {open ? <ChevronDown {...icoC("caret")} /> : <ChevronRight {...icoC("caret")} />}
            <span className="name">{schema}</span>
            {count !== null && <span className="count">({count})</span>}
            {node?.state === "loading" && <span className="spinner" aria-label="Loading" />}
          </button>
        </Row>
        {open && node?.state === "error" && (
          <div className="tree-note err" style={{ "--indent": `${base + 16}px` } as React.CSSProperties}>
            {node.error}
          </div>
        )}
        {/* nothing in it: one line in place of folders that each hold (0) */}
        {open && node?.state === "loaded" && count === 0 && (
          <EmptyState
            size="sm"
            tone="empty"
            icon={mongo ? Braces : Table2}
            title={
              <>
                <Obj>{schema}</Obj> is empty
              </>
            }
            line={`No ${listWords(groups.map(([, l]) => l.toLowerCase()))}.`}
          />
        )}
        {open &&
          node?.state === "loaded" &&
          count !== 0 &&
          matching.map(([key, label, items]) => {
            const path = `${schema}/${key}`;
            const gOpen = q ? items.length > 0 : !!session.expanded[path];
            if (q && !items.length) return null;
            return (
              <div key={key}>
                <Row indent={base + 16}>
                  <button type="button" className="row-main" aria-expanded={gOpen} onClick={() => st.toggle(path)}>
                    {gOpen ? <ChevronDown {...icoC("caret")} /> : <ChevronRight {...icoC("caret")} />}
                    <Folder {...icoC("folder")} />
                    <span className="name">{label}</span>
                    <span className="count">({items.length})</span>
                  </button>
                </Row>
                {gOpen &&
                  items.map((it) => {
                    anyLeaf = true;
                    // a function or procedure: its name to copy, nothing to open
                    const kind = it.kind;
                    const isFn = kind === "function" || kind === "procedure";
                    const cur = activeTab?.kind === "table" && activeTab.schema === schema && activeTab.table === it.name;
                    const Kind = kind === "procedure" ? SquareTerminal : isFn ? SquareFunction : kind === "view" ? Eye : isView(kind) ? Layers : mongo ? Braces : Table2;
                    return (
                      <Row
                        key={it.name}
                        indent={base + 40}
                        current={cur}
                        name={it.name}
                        items={isFn ? [{ label: "Copy name", icon: <Copy {...ico} />, run: () => copy(it.name) }] : mongo ? collMenu(schema, it.name, kind === "view") : tableMenu(schema, it.name, kind)}
                      >
                        <button type="button" className="row-main" onClick={() => (isFn ? copy(it.name) : st.openTable(schema, it.name))} title={isFn ? "Copy the name" : mongo ? `Open the documents of ${it.name}` : `Open the rows of ${it.name}`}>
                          <Kind {...icoC("kind")} />
                          <span className="name">{it.name}</span>
                          {it.est !== undefined && it.est !== null && (
                            <span className="count est" title={mongo ? "Estimated from collection metadata" : "From the catalog's statistics, never a count"}>
                              {estimate(it.est)}
                            </span>
                          )}
                        </button>
                      </Row>
                    );
                  })}
              </div>
            );
          })}
      </div>
    );
  };
  const userDbs = schemas.filter((x) => !system.includes(x));
  const sysDbs = schemas.filter((x) => system.includes(x));
  const body = (
    <>
      {/* no schema (database, keyspace) of the person's own: MongoDB still lists admin, config and local below */}
      {session.status === "open" && session.info && !q && !userDbs.length && (
        <EmptyState
          size="sm"
          icon={Database}
          title={`No ${dbs ? top : "schema"}s yet`}
          line={mongo ? "A database shows here once something writes to it." : "Create one in a query tab, then refresh."}
        />
      )}
      {userDbs.map(renderSchema)}
      {sysDbs.length > 0 && (
        <>
          <Row className="collection">
            <button type="button" className="row-main" aria-expanded={sysOpen} onClick={() => st.toggle("~system/")}>
              {sysOpen ? <ChevronDown {...icoC("caret")} /> : <ChevronRight {...icoC("caret")} />}
              <Database {...icoC("folder")} />
              <span className="name">System {top}s</span>
              <span className="count">({sysDbs.length})</span>
            </button>
          </Row>
          {sysOpen && sysDbs.map(renderSchema)}
        </>
      )}
    </>
  );

  return (
    <>
      <div className="side-head">
        <h2>{dbs ? `${can.db}s` : "Schema"}</h2>
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input
            className="field"
            placeholder={mongo ? "Filter collections" : "Filter tables"}
            aria-label={`Filter ${objects}`}
            autoComplete="off"
            spellCheck={false}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <button type="button" className="icon-btn icon-btn--outline" title={dbs ? `Refresh ${top}s` : "Refresh schema"} aria-label={dbs ? `Refresh ${top}s` : "Refresh schema"} onClick={() => st.refreshTree()}>
          <RefreshCw {...ico} />
        </button>
      </div>
      <div className="tree">
        {session.status === "opening" && <div className="tree-note">Connecting…</div>}
        {body}
        {q && !anyLeaf && (
          <EmptyState
            size="sm"
            tone="match"
            icon={SearchX}
            title={
              <>
                Nothing matches <QueryChip q={filter.trim()} onClear={() => setFilter("")} />
              </>
            }
            line={`Searches ${names} in the ${dbs ? `${top}s` : "schemas"} loaded so far.`}
          />
        )}
      </div>
    </>
  );
}

/** Redis: the keys read so far, put into folders on the key separator. A folder's count is of the keys read. */
interface KeyFolder {
  name: string;
  path: string;
  folders: KeyFolder[];
  keys: ScanKey[];
  count: number;
}
function foldKeys(keys: ScanKey[], sep: string): KeyFolder {
  const root: KeyFolder = { name: "", path: "", folders: [], keys: [], count: 0 };
  for (const k of keys) {
    const parts = sep ? k.key.split(sep) : [k.key];
    let at = root;
    at.count++;
    for (let i = 0; i < parts.length - 1; i++) {
      const path = parts.slice(0, i + 1).join(sep) + sep;
      let f = at.folders.find((x) => x.path === path);
      if (!f) at.folders.push((f = { name: parts[i] + sep, path, folders: [], keys: [], count: 0 }));
      f.count++;
      at = f;
    }
    at.keys.push(k);
  }
  const sort = (f: KeyFolder) => {
    f.folders.sort((a, b) => a.name.localeCompare(b.name));
    f.keys.sort((a, b) => a.key.localeCompare(b.key));
    f.folders.forEach(sort);
  };
  sort(root);
  return root;
}

/**
 * Redis: the connection's database, its keys read with SCAN (never KEYS), about Keys per scan at a time and more
 * only on Scan more. TYPE and PTTL come with each read, so the badges and timers cost nothing more. The filter
 * narrows the keys read so far; Enter scans the database for keys that match it.
 */
function RedisSide() {
  const { id, conn, session } = useCurrent();
  const [filter, setFilter] = useState("");
  const [ttlOnly, setTtlOnly] = useState(false);
  const st = useStore.getState();
  const keys = session?.keys;
  const sep = conn?.keySep ?? ":";
  const q = filter.trim().toLowerCase();
  const shown = useMemo(() => (keys?.keys ?? []).filter((k) => (!ttlOnly || k.ttlMs >= 0) && (!q || k.key.toLowerCase().includes(q))), [keys, ttlOnly, q]);
  const tree = useMemo(() => foldKeys(shown, sep), [shown, sep]);
  if (!id || !conn || !session) return null;
  const activeTab = session.tabs.find((t) => t.id === session.activeTabId);
  const db = `db${session.database || "0"}`;
  const copy = (text: string) => void navigator.clipboard?.writeText(text).then(() => st.showToast(`Copied ${text}`));
  // folders open on a click; a filter or Expiring only opens every one that holds a match
  const opened = (path: string) => !!q || ttlOnly || !!session.expanded[`k/${path}`];
  const read = keys?.readAt ? clockOf(keys.readAt) : "";
  const scanFor = () => {
    const t = filter.trim();
    // a pattern of its own, or the text anywhere in the key
    const pattern = !t ? "" : /[*?[]/.test(t) ? t : `*${t}*`;
    setFilter("");
    void st.scanKeys({ pattern });
  };
  const keyMenu = (k: ScanKey): MenuItem[] => [
    { label: "Open key", icon: <Key {...ico} />, run: () => st.openKey(k.key) },
    { label: "New command on this key", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`${(READ_WHOLE[k.type] ?? ((x: string) => `TYPE ${x}`))(redisArg(k.key))}\n`, k.key) },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(k.key) },
    { label: "Info", icon: <Info {...ico} />, run: () => st.openModal({ kind: "keyInfo", connId: id, key: k.key }) },
    { label: "sep", sep: true, run: () => {} },
    // asked first, then DEL runs behind the write guard (which asks again on Low and Strict)
    {
      label: "Delete key",
      danger: true,
      icon: <Shredder {...ico} />,
      run: () =>
        st.openModal({
          kind: "confirm",
          title: `Delete ${k.key}?`,
          message: `Capy runs DEL on ${conn.name}, ${db}.`,
          final: true,
          icon: "key",
          subject: { icon: "key", name: k.key, meta: `DEL ${redisArg(k.key)}`, mono: true },
          onConfirm: () => void st.deleteKey(k.key, `DEL ${redisArg(k.key)}`),
        }),
    },
  ];
  // inside a folder a key shows the part after the folder's path; the full key is on hover
  const leaf = (k: ScanKey, indent: number, folder = "") => {
    return (
      <Row key={k.key} indent={indent} current={activeTab?.kind === "key" && activeTab.key === k.key} name={k.key} items={keyMenu(k)}>
        <button type="button" className="row-main" title={k.key} onClick={() => st.openKey(k.key)}>
          <RedisType type={k.type} />
          <span className="name">{folder && k.key.startsWith(folder) ? k.key.slice(folder.length) || k.key : k.key}</span>
          {k.ttlMs >= 0 && (
            <span className="rttl" title={`Expires in ${ttlLeft(k.ttlMs)}, as of the scan at ${read}`}>
              <span className="visually-hidden">Expires in {ttlLeft(k.ttlMs)}</span>
              <Timer {...ico} />
            </span>
          )}
        </button>
      </Row>
    );
  };
  const folder = (f: KeyFolder, indent: number): ReactNode => {
    const open = opened(f.path);
    return (
      <div key={f.path}>
        <Row indent={indent}>
          <button type="button" className="row-main" aria-expanded={open} onClick={() => st.toggle(`k/${f.path}`)}>
            {open ? <ChevronDown {...icoC("caret")} /> : <ChevronRight {...icoC("caret")} />}
            <Folder {...icoC("folder")} />
            <span className="name">{f.name}</span>
            <span className="count">({f.count})</span>
          </button>
        </Row>
        {open && (
          <>
            {f.folders.map((x) => folder(x, indent + 16))}
            {f.keys.map((k) => leaf(k, indent + 24, f.path))}
          </>
        )}
      </div>
    );
  };
  const dbOpen = !session.expanded["k/~db"];
  const n = keys?.keys.length ?? 0;
  const expiring = (keys?.keys ?? []).filter((k) => k.ttlMs >= 0).length;
  const more = keys && keys.cursor !== "0";

  return (
    <>
      <div className="side-head">
        <h2>Keys</h2>
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input
            className="field"
            placeholder="Filter keys"
            aria-label="Filter keys"
            aria-describedby="key-filter-h"
            autoComplete="off"
            spellCheck={false}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && scanFor()}
          />
        </div>
        <button type="button" className="icon-btn icon-btn--outline ttl-only" aria-pressed={ttlOnly} title={ttlOnly ? "Show every key" : "Show only keys that expire"} aria-label="Expiring keys only" onClick={() => setTtlOnly(!ttlOnly)}>
          <Timer {...ico} />
        </button>
        <button type="button" className="icon-btn icon-btn--outline" title="Scan again from the start" aria-label="Scan keys again" onClick={() => void st.scanKeys()}>
          <RefreshCw {...ico} />
        </button>
      </div>
      <p className="sr-only" id="key-filter-h">
        Narrows the keys read so far. Enter scans the database for keys that match.
      </p>
      <div className="tree">
        {session.status === "opening" && <div className="tree-note">Connecting…</div>}
        {session.status === "open" && (
          <Row className="collection" name={db} items={[{ label: "Scan again", icon: <RefreshCw {...ico} />, run: () => void st.scanKeys() }, { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(db) }]}>
            <button type="button" className="row-main" aria-expanded={dbOpen} onClick={() => st.toggle("k/~db")}>
              {dbOpen ? <ChevronDown {...icoC("caret")} /> : <ChevronRight {...icoC("caret")} />}
              <span className="name">{db}</span>
              {keys && <span className="count" title="DBSIZE">({keys.total.toLocaleString()})</span>}
              {keys?.state === "loading" && <span className="spinner" aria-label="Loading" />}
            </button>
          </Row>
        )}
        {dbOpen && keys?.state === "error" && (
          <div className="tree-note err" style={{ "--indent": "16px" } as React.CSSProperties}>
            {keys.error}
          </div>
        )}
        {dbOpen && keys && (
          <>
            {tree.folders.map((f) => folder(f, 16))}
            {tree.keys.map((k) => leaf(k, 24))}
            {keys.state === "loaded" && !keys.total && (
              <EmptyState
                size="sm"
                tone="empty"
                icon={KeyRound}
                title={
                  <>
                    <Obj>{db}</Obj> has no keys
                  </>
                }
              />
            )}
          </>
        )}
        {(q || ttlOnly) && keys?.state === "loaded" && n > 0 && !shown.length && (
          <EmptyState
            size="sm"
            tone="match"
            icon={q ? SearchX : TimerOff}
            title={
              q ? (
                <>
                  Nothing matches <QueryChip q={filter.trim()} onClear={() => setFilter("")} />
                </>
              ) : (
                "No key read so far expires"
              )
            }
            line={
              q ? (
                <>
                  Searches the keys read so far. <Keys k="↵" /> scans <Obj>{db}</Obj> for keys that match.
                </>
              ) : more ? (
                "Scan more to read more keys."
              ) : (
                "None of the keys has a TTL."
              )
            }
          />
        )}
      </div>
      {/* what the scan has read, at the sidebar's foot whatever the tree's length */}
      {keys && (
        <div className="side-foot">
          {keys.pattern && (
            <div className="scan-more">
              <span>
                Keys matching <code>{keys.pattern}</code>
              </span>
              <button type="button" className="link" onClick={() => void st.scanKeys({ pattern: "" })}>
                Show all
              </button>
            </div>
          )}
          {keys.state !== "error" && (
            <div className="scan-more">
              <span>
                {ttlOnly
                  ? `${expiring} of the ${n} keys read expire`
                  : more
                    ? `${n.toLocaleString()} of ${keys.total.toLocaleString()} keys read`
                    : keys.pattern
                      ? `${n.toLocaleString()} key${n === 1 ? "" : "s"} match`
                      : `All ${n.toLocaleString()} key${n === 1 ? "" : "s"} read`}
              </span>
              {more && (
                <button type="button" className="link" disabled={keys.state === "loading"} title="SCAN from where the last call stopped" onClick={() => void st.scanKeys({ more: true })}>
                  Scan more
                </button>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );
}

// History belongs to the open connection: only its runs show, Clear empties only its list, and removing the
// connection removes its history. A run on another database than the picked one names that database.
function HistorySide() {
  const history = useStore((s) => s.history);
  const { id, conn, session } = useCurrent();
  const [search, setSearch] = useState("");
  const st = useStore.getState();
  useEffect(() => {
    const t = setTimeout(() => void useStore.getState().loadHistory(search.trim() || undefined), 200);
    return () => clearTimeout(t);
  }, [search, id]);
  const days = useMemo(() => {
    const out: [number, typeof history][] = [];
    for (const h of history) {
      const d = startOfDay(h.startedAt);
      const last = out[out.length - 1];
      if (last && last[0] === d) last[1].push(h);
      else out.push([d, [h]]);
    }
    return out;
  }, [history]);

  const name = conn?.name ?? "";
  const picked = session?.database ?? "";
  // opens on this connection, on the database it ran on
  const openEntry = async (sql: string, database: string) => {
    const s = useStore.getState();
    if (database && database !== picked) await s.setDatabase(database);
    useStore.getState().newQueryTab(sql);
  };

  return (
    <>
      <div className="side-head">
        <h2>History</h2>
        <button
          type="button"
          className="btn btn--quiet"
          disabled={!history.length}
          onClick={() =>
            st.openModal({
              kind: "confirm",
              title: `Clear ${name} history?`,
              message: `Capy deletes every query run on ${name} from ypacapy.db.`,
              confirmLabel: "Clear",
              final: true,
              icon: "history",
              effects: [
                ["keep", "history", "Other connections' history", "stays"],
                ["keep", "bookmark", "Saved queries", "stay"],
              ],
              onConfirm: () => {
                if (!id) return;
                api.clearHistory(id).then(
                  () => useStore.getState().loadHistory(),
                  (e) => useStore.getState().showToast(errText(e)),
                );
              },
            })
          }
        >
          Clear
        </button>
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input className="field" placeholder={`Search ${name} history`} aria-label={`Search ${name} history`} autoComplete="off" spellCheck={false} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <div className="tree">
        {!history.length && (
          <EmptyState
            size="sm"
            tone={search ? "match" : "yet"}
            icon={search ? SearchX : HistoryIcon}
            title={
              search ? (
                <>
                  Nothing matches <QueryChip q={search.trim()} label="Clear the search" onClear={() => setSearch("")} />
                </>
              ) : (
                <>
                  No queries on <Obj>{name}</Obj> yet
                </>
              )
            }
            line={search ? "Searches the SQL text." : `Each query you run is kept here, on ${COPY.here}.`}
          />
        )}
        {days.map(([d, items]) => (
          <div key={d}>
            <div className="day">{dayLabel(d)}</div>
            {items.map((h) => (
              <div className="row" key={h.id}>
                <button type="button" className="row-main" title={`${name}${h.database ? ` / ${h.database}` : ""}\n${h.sql}`} onClick={() => void openEntry(h.sql, h.database)}>
                  {h.database && h.database !== picked && <span className="hdb">{h.database}</span>}
                  <span className="name hq">{h.sql.replace(/\s+/g, " ").trim()}</span>
                  <span className="htime">{clockOf(h.startedAt)}</span>
                  <span className={`hstatus ${h.status === "ok" ? "rows" : "fail"}`}>{h.status === "ok" ? (h.rows ?? "ok") : h.status === "error" ? "error" : "cancelled"}</span>
                </button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}

function SavedSide() {
  const saved = useStore((s) => s.saved);
  const { session } = useCurrent();
  const [search, setSearch] = useState("");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const st = useStore.getState();
  const q = search.trim().toLowerCase();
  const folders = useMemo(() => {
    const m = new Map<string, Saved[]>();
    for (const s of saved) {
      if (q && !s.name.toLowerCase().includes(q) && !s.sql.toLowerCase().includes(q)) continue;
      m.set(s.folder, [...(m.get(s.folder) ?? []), s]);
    }
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [saved, q]);
  const activeSaved = session?.tabs.find((t) => t.id === session.activeTabId);
  const openSaved = (s: Saved) => {
    const ses = useStore.getState().sessions[useStore.getState().currentId ?? ""];
    const open = ses?.tabs.find((t) => t.kind === "query" && t.savedId === s.id);
    if (open) st.setActiveTab(open.id);
    else st.newQueryTab(s.sql, s.name, s);
  };
  const menu = (s: Saved): MenuItem[] => [
    { label: "Open", icon: <SquareCode {...ico} />, run: () => openSaved(s) },
    { label: "Rename", icon: undefined, run: () => st.openModal({ kind: "prompt", title: "Rename saved query", message: "Only the name changes. The SQL stays as it is.", label: "Name", fieldIcon: "bookmark", confirmLabel: "Rename", initial: s.name, onSubmit: (name) => void api.saveQuery({ ...s, name }).then(() => useStore.getState().loadSaved()) }) },
    { label: "sep", sep: true, run: () => {} },
    {
      label: "Delete",
      danger: true,
      icon: <Shredder {...ico} />,
      run: () =>
        st.openModal({
          kind: "confirm",
          title: `Delete ${s.name}?`,
          message: "Capy deletes it from ypacapy.db.",
          final: true,
          icon: "bookmark",
          subject: { icon: "square-code", name: s.name, meta: `Saved queries${s.folder ? ` / ${s.folder}` : ""}` },
          onConfirm: () => void api.deleteSaved(s.id).then(() => useStore.getState().loadSaved()),
        }),
    },
  ];

  return (
    <>
      <div className="side-head">
        <h2>Saved queries</h2>
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input className="field" placeholder="Search saved queries" aria-label="Search saved queries" autoComplete="off" spellCheck={false} value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>
      <div className="tree">
        {!folders.length && (
          <EmptyState
            size="sm"
            tone={q ? "match" : "yet"}
            icon={q ? SearchX : Bookmark}
            title={
              q ? (
                <>
                  Nothing matches <QueryChip q={search.trim()} label="Clear the search" onClear={() => setSearch("")} />
                </>
              ) : (
                "No saved queries"
              )
            }
            line={
              q ? (
                "Searches names and SQL."
              ) : (
                <>
                  Save a query from its tab with <Keys k="⌘S" /> to keep it here.
                </>
              )
            }
          />
        )}
        {folders.map(([folder, items]) =>
          folder ? (
            <div key={folder}>
              <div className="row collection">
                <button type="button" className="row-main" aria-expanded={!closed[folder]} onClick={() => setClosed({ ...closed, [folder]: !closed[folder] })}>
                  {closed[folder] ? <ChevronRight {...icoC("caret")} /> : <ChevronDown {...icoC("caret")} />}
                  <span className="name">{folder}</span>
                  <span className="count">({items.length})</span>
                </button>
              </div>
              {!closed[folder] &&
                items.map((s) => (
                  <Row key={s.id} indent={24} current={activeSaved?.kind === "query" && activeSaved.savedId === s.id} name={s.name} items={menu(s)}>
                    <button type="button" className="row-main" title={s.sql} onClick={() => openSaved(s)}>
                      <SquareCode {...icoC("kind")} />
                      <span className="name">{s.name}</span>
                    </button>
                  </Row>
                ))}
            </div>
          ) : (
            items.map((s) => (
              <Row key={s.id} current={activeSaved?.kind === "query" && activeSaved.savedId === s.id} name={s.name} items={menu(s)}>
                <button type="button" className="row-main" title={s.sql} onClick={() => openSaved(s)}>
                  <SquareCode {...icoC("kind")} />
                  <span className="name">{s.name}</span>
                </button>
              </Row>
            ))
          ),
        )}
      </div>
    </>
  );
}

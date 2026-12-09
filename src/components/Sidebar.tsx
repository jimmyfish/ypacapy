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
import { mongoColl } from "../lib/mongosh";
import { readWhole, redisArg } from "../lib/rediscli";
import { RedisType } from "./RedisType";
import { EngineIcon } from "./EngineIcon";
import { FolderRow, Row, SEP, type MenuItem } from "./SideRow";
import { EsSide, QdSide } from "./RestSide";
import { SideLink } from "./ConnStatus";
import { Bookmark, Braces, Copy, Database, Eye, Folder, Hash, HistoryIcon, Info, Key, KeyRound, Layers, Network, Package, RefreshCw, Search, SearchX, Shredder, SquareCode, SquareFunction, SquareTerminal, Table2, Timer, TimerOff, icoC, ico } from "./Icon";
import { EmptyState, Keys, Obj, QueryChip } from "./EmptyState";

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

/** what the schema tree lists, in its words and icons: tables and their rows, or MongoDB's collections and their
 *  documents (caps' `leaf`) */
const LEAF = {
  table: { group: "Tables", icon: Table2, open: "rows", est: "From the catalog's statistics, never a count", noDbs: "Create one in a query tab, then refresh." },
  collection: { group: "Collections", icon: Braces, open: "documents", est: "Estimated from collection metadata", noDbs: "A database shows here once something writes to it." },
} as const;

type CodeKind = "function" | "procedure" | "package" | "sequence";
type ItemKind = TreeKind | CodeKind;
type Group = [string, string, { name: string; est?: number | null; kind: ItemKind }[]];

/** the kinds that are code or a counter (a function, procedure, package, sequence) and their icons: a row of one is a
 *  name to copy, nothing to open */
const CODE_ICON: Record<CodeKind, typeof Table2> = {
  procedure: SquareTerminal,
  package: Package,
  sequence: Hash,
  function: SquareFunction,
};

/** a tree item's icon by its kind, where it isn't the leaf's (a table's, a collection's). A materialized view listed
 *  as a view (Cassandra's) is Layers; listed with the tables, it's the leaf's */
const KIND_ICON: Partial<Record<ItemKind, typeof Table2>> = { ...CODE_ICON, view: Eye };

/** a function, procedure, package or sequence (CODE_ICON's kinds) */
const isCode = (k: ItemKind): k is CodeKind => k in CODE_ICON;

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

  // ClickHouse: databases are the tree's top level, as MongoDB's are; no foreign keys, so no diagram. Cassandra's
  // keyspaces are, the same way.
  const can = caps(engine);
  const leaf = LEAF[can.leaf];
  const dbs = can.tree === "db";
  // a database or keyspace, in the tree's words
  const top = can.db.toLowerCase();
  // the engine's own databases (MongoDB), keyspaces (Cassandra) or schemas (Supabase's): last, folded
  const { system } = can;
  // MongoDB: a collection's menu. Drop opens db.x.drop() in a query tab, behind the write guard, never run here.
  const collMenu = (db: string, name: string, view: boolean): MenuItem[] => [
    { label: "Open documents", icon: <Braces {...ico} />, run: () => st.openTable(db, name) },
    { label: "New query on this collection", icon: <SquareCode {...ico} />, run: () => (db !== session.database ? void st.setDatabase(db).then(() => st.newQueryTab(`${mongoColl(name)}.find({})\n`)) : st.newQueryTab(`${mongoColl(name)}.find({})\n`)) },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
    { label: "Info", icon: <Info {...ico} />, run: () => st.openModal({ kind: "collInfo", connId: id, database: db, collection: name }) },
    SEP,
    { label: view ? "Drop view" : "Drop collection", danger: true, run: () => st.newQueryTab(`${mongoColl(name)}.drop()\n`, `Drop ${name}`) },
  ];
  // DynamoDB: the tree's one schema is the connection's region, with only tables in it, counted by DynamoDB itself
  const region = engine === "dynamodb";
  const est = region ? "DynamoDB's own count, updated about every six hours" : leaf.est;
  const tableMenu = (schema: string, name: string, kind: TreeKind): MenuItem[] => [
    { label: "Open rows", icon: <Table2 {...ico} />, run: () => st.openTable(schema, name) },
    { label: "New query on this table", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`select *\nfrom ${qualified(engine, schema, name)}\n`) },
    // views declare no keys and are never drawn
    ...(can.diagram && isTable(kind) ? [{ label: "Show diagram", icon: <Network {...ico} />, run: () => st.openDiagram(schema, name) }] : []),
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
    // never run on the person's behalf: the statement opens in a query tab, behind the write guard. An engine with no
    // DDL (DynamoDB's PartiQL has no truncate or drop) offers neither
    ...(!can.alter
      ? []
      : [
          SEP,
          ...(!isTable(kind) ? [] : [{ label: "Truncate", danger: true, run: () => st.newQueryTab(`truncate table ${qualified(engine, schema, name)};\n`, `Truncate ${name}`) }]),
          { label: "Drop", danger: true, run: () => st.newQueryTab(`drop ${dropWord(engine, kind)} ${qualified(engine, schema, name)};\n`, `Drop ${name}`) },
        ]),
  ];

  // MongoDB: admin, config and local go last, under System databases, folded until opened; Cassandra's system_*
  const sysOpen = !!session.expanded["~system/"] || !!q;
  // what the filter searches, in the tree's words
  const { objects, names } = can.treeWords;
  // a materialized view is listed with the tables unless the engine has no other kind of view (Cassandra)
  const isView = (k: TreeKind) => k === "view" || (k === "matview" && can.matviewsIn === "views");
  // each schema's groups, and what of them the filter finds: filtered before anything is drawn, so "Nothing matches"
  // knows up front
  const shape = (schema: string) => {
    const node = session.tree[schema];
    const tables = node?.data?.tables.filter((t) => !isView(t.kind)) ?? [];
    const views = node?.data?.tables.filter((t) => isView(t.kind)) ?? [];
    const fns = node?.data?.functions ?? [];
    const procs = node?.data?.procedures;
    // packages and sequences, from engines that list them (Oracle)
    const pkgs = node?.data?.packages;
    const seqs = node?.data?.sequences;
    const groups: Group[] = [
      ["tables", leaf.group, tables.map((t) => ({ name: t.name, est: t.estimate, kind: t.kind }))],
      // DynamoDB has no views
      ...(region ? [] : [["views", can.matviewsIn === "views" ? "Materialized views" : "Views", views.map((t) => ({ name: t.name, kind: t.kind }))] as Group]),
      // Oracle's packages, before its procedures and functions, as SQL Developer has them
      ...(pkgs ? [["packages", "Packages", pkgs.map((p) => ({ name: p, kind: "package" }))] as Group] : []),
      // stored procedures, from engines that list them (SQL Server), between views and functions as SSMS has them
      ...(procs ? [["procs", "Procedures", procs.map((p) => ({ name: p, kind: "procedure" }))] as Group] : []),
      ...(can.functions ? [["functions", can.functions, fns.map((f) => ({ name: f, kind: "function" }))] as Group] : []),
      ...(seqs ? [["sequences", "Sequences", seqs.map((q) => ({ name: q, kind: "sequence" }))] as Group] : []),
    ];
    const matching = groups.map(([k, l, items]) => [k, l, items.filter((i) => hits(i.name))] as const);
    const count = node?.data ? node.data.tables.length + node.data.functions.length + (procs?.length ?? 0) + (pkgs?.length ?? 0) + (seqs?.length ?? 0) : null;
    return { node, groups, matching, count, found: node?.state === "loaded" && matching.some(([, , items]) => items.length > 0) };
  };
  const shapes = new Map(schemas.map((s) => [s, shape(s)]));
  const anyMatch = [...shapes.values()].some((s) => s.found);
  const renderSchema = (schema: string) => {
    const base = system.includes(schema) ? 16 : 0;
    const { node, groups, matching, count, found } = shapes.get(schema) ?? shape(schema);
    const open = !!session.expanded[schema] || (!!q && node?.state === "loaded");
    if (q && !found) return null;
    return (
      <div key={schema}>
        <FolderRow
          className={base ? undefined : "collection"}
          indent={base || undefined}
          name={schema}
          items={[
            { label: dbs ? `Refresh ${top}` : region ? "Refresh tables" : "Refresh schema", icon: <RefreshCw {...ico} />, run: () => void st.loadSchema(schema) },
            { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(schema) },
            // ER diagram: engines with foreign keys
            ...(can.diagram ? [{ label: "Show diagram", icon: <Network {...ico} />, run: () => st.openDiagram(schema, null) }] : []),
          ]}
          open={open}
          onToggle={() => st.toggle(schema)}
          label={schema}
          count={count}
          loading={node?.state === "loading"}
        />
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
            icon={leaf.icon}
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
                <FolderRow indent={base + 16} open={gOpen} onToggle={() => st.toggle(path)} label={label} icon={<Folder {...icoC("folder")} />} count={items.length} />
                {gOpen &&
                  items.map((it) => {
                    // a function, procedure, package or sequence: its name to copy, nothing to open
                    const kind = it.kind;
                    const isFn = isCode(kind);
                    const cur = activeTab?.kind === "table" && activeTab.schema === schema && activeTab.table === it.name;
                    const Kind = KIND_ICON[kind] ?? (!isFn && isView(kind) ? Layers : leaf.icon);
                    return (
                      <Row
                        key={it.name}
                        indent={base + 40}
                        current={cur}
                        name={it.name}
                        items={isFn ? [{ label: "Copy name", icon: <Copy {...ico} />, run: () => copy(it.name) }] : can.leaf === "collection" ? collMenu(schema, it.name, kind === "view") : tableMenu(schema, it.name, kind)}
                      >
                        <button type="button" className="row-main" onClick={() => (isFn ? copy(it.name) : st.openTable(schema, it.name))} title={isFn ? "Copy the name" : `Open the ${leaf.open} of ${it.name}`}>
                          <Kind {...icoC("kind")} />
                          <span className="name">{it.name}</span>
                          {it.est !== undefined && it.est !== null && (
                            <span className="count est" title={est}>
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
  const refreshAll = dbs ? `Refresh ${top}s` : region ? "Refresh tables" : "Refresh schema";
  const userDbs = schemas.filter((x) => !system.includes(x));
  const sysDbs = schemas.filter((x) => system.includes(x));
  // an engine's own schemas fold in one group under its name and glyph (Supabase's, Oracle's): caps' systemGroup is
  // its tooltip. Any other engine's fold under System databases (or keyspaces)
  const ownGroup = can.systemGroup;
  const body = (
    <>
      {/* no schema (database, keyspace) of the person's own: MongoDB still lists admin, config and local below */}
      {session.status === "open" && session.info && !q && !userDbs.length && <EmptyState size="sm" icon={Database} title={`No ${dbs ? top : "schema"}s yet`} line={leaf.noDbs} />}
      {userDbs.map(renderSchema)}
      {sysDbs.length > 0 && (
        <>
          {/* Supabase, Oracle: the schemas it makes and manages, under its own name and glyph, a hairline above so the
              person's own schemas read as one block */}
          {ownGroup ? (
            <FolderRow className="collection tree-owngroup" title={ownGroup} open={sysOpen} onToggle={() => st.toggle("~system/")} label={can.name} icon={<EngineIcon engine={engine} size={14} />} count={sysDbs.length} />
          ) : (
            <FolderRow className="collection" open={sysOpen} onToggle={() => st.toggle("~system/")} label={`System ${top}s`} icon={<Database {...icoC("folder")} />} count={sysDbs.length} />
          )}
          {sysOpen && sysDbs.map(renderSchema)}
        </>
      )}
    </>
  );

  return (
    <>
      <div className="side-head">
        <h2>{dbs ? `${can.db}s` : region ? "Tables" : "Schema"}</h2>
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input
            className="field"
            placeholder={`Filter ${can.leaf}s`}
            aria-label={`Filter ${objects}`}
            autoComplete="off"
            spellCheck={false}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
        </div>
        <button type="button" className="icon-btn icon-btn--outline" title={refreshAll} aria-label={refreshAll} onClick={() => st.refreshTree()}>
          <RefreshCw {...ico} />
        </button>
      </div>
      <div className="tree">
        {session.status === "opening" && <div className="tree-note">Connecting…</div>}
        {body}
        {q && !anyMatch && (
          <EmptyState
            size="sm"
            tone="match"
            icon={SearchX}
            title={
              <>
                Nothing matches <QueryChip q={filter.trim()} onClear={() => setFilter("")} />
              </>
            }
            line={region ? `Searches the ${names} in this region.` : `Searches ${names} in the ${dbs ? `${top}s` : "schemas"} loaded so far.`}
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
      if (!f) {
        f = { name: parts[i] + sep, path, folders: [], keys: [], count: 0 };
        at.folders.push(f);
      }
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
    { label: "New command on this key", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`${readWhole(k.type, redisArg(k.key))}\n`, k.key) },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(k.key) },
    { label: "Info", icon: <Info {...ico} />, run: () => st.openModal({ kind: "keyInfo", connId: id, key: k.key }) },
    SEP,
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
        <FolderRow indent={indent} open={open} onToggle={() => st.toggle(`k/${f.path}`)} label={f.name} icon={<Folder {...icoC("folder")} />} count={f.count} />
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
          <FolderRow
            className="collection"
            name={db}
            items={[{ label: "Scan again", icon: <RefreshCw {...ico} />, run: () => void st.scanKeys() }, { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(db) }]}
            open={dbOpen}
            onToggle={() => st.toggle("k/~db")}
            label={db}
            count={keys?.total.toLocaleString()}
            countTitle="DBSIZE"
            loading={keys?.state === "loading"}
          />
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
  // DynamoDB has no databases: a run's place is the connection's region
  const place = (database: string) => database || (conn?.engine === "dynamodb" ? session?.schema || session?.info?.defaultSchema || "" : "");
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
                <button type="button" className="row-main" title={`${name}${place(h.database) ? ` / ${place(h.database)}` : ""}\n${h.sql}`} onClick={() => void openEntry(h.sql, h.database)}>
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
    SEP,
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
              <FolderRow className="collection" open={!closed[folder]} onToggle={() => setClosed({ ...closed, [folder]: !closed[folder] })} label={folder} count={items.length} />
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

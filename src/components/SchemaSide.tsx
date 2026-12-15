import "./SchemaSide.css";
import { useState } from "react";
import { useCurrent, useStore } from "../store";
import { estimate } from "../lib/cells";
import { qualified } from "../lib/sql";
import type { Engine, TreeTable } from "../types";
import { caps, isViewKind, refreshTreeLabel, treeOfDbs } from "../lib/caps";
import { copyText } from "../lib/copyText";
import { listOr } from "../lib/words";
import { mongoColl } from "../lib/mongosh";
import { EngineIcon } from "./EngineIcon";
import { FolderRow, Row, SEP, type MenuItem } from "./SideRow";
import { Braces, Columns3, Copy, Database, Eye, FileCode, Folder, FolderInput, HardDrive, Hash, Info, Layers, Network, Package, RefreshCw, Search, SearchX, SquareCode, SquareFunction, SquareTerminal, Table2, icoC, ico } from "./Icon";
import { EmptyState, Obj, QueryChip } from "./EmptyState";
import { csvImportable, startCsvImport } from "./CsvImport";
import { driverNeed } from "../lib/driverApi";

type TreeKind = TreeTable["kind"];

/** What DROP calls a tree object; a materialized view is the engine's to say (ClickHouse drops one as a view) */
const DROP_WORD: Partial<Record<TreeKind, string>> = { view: "view", foreign: "foreign table", dictionary: "dictionary" };
const dropWord = (engine: Engine, kind: TreeKind): string => (kind === "matview" ? (caps(engine).relational?.matview ?? "view") : (DROP_WORD[kind] ?? "table"));
/** a table proper, with rows of its own: the diagram draws it and Truncate empties it */
const isTable = (kind: TreeKind) => kind === "table" || kind === "foreign";

/** what the schema tree lists, in its words and icons: tables and their rows, or MongoDB's collections and their
 *  documents (caps' schemaTree `leaf`) */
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

/** the schema tree: SQL's schemas (or databases, keyspaces), MongoDB's databases */
export function SchemaSide() {
  const { id, conn, session } = useCurrent();
  const [filter, setFilter] = useState("");
  const st = useStore.getState();
  const activeTab = session?.tabs.find((t) => t.id === session.activeTabId);
  const q = filter.trim().toLowerCase();
  if (!id || !conn || !session) return null;
  const engine = conn.engine;
  const schemas = session.info?.schemas ?? [];
  const hits = (name: string) => !q || name.toLowerCase().includes(q);
  const copy = (text: string) => void copyText(text, text);

  // ClickHouse: databases are the tree's top level, as MongoDB's are; no foreign keys, so no diagram. Cassandra's
  // keyspaces are, the same way.
  const can = caps(engine);
  // the tree's own facts: only an engine that has them (SQL, MongoDB) has this sidebar
  const tree = can.schemaTree;
  if (!tree) return null;
  // SQL's views and functions; MongoDB has none of these
  const rel = can.relational;
  const leaf = LEAF[tree.leaf];
  const dbs = treeOfDbs(engine);
  // a database or keyspace, in the tree's words
  const top = can.db.toLowerCase();
  // the engine's own databases (MongoDB), keyspaces (Cassandra) or schemas (Supabase's): last, folded
  const { system } = tree;
  // MongoDB: a collection's menu. Drop opens db.x.drop() in a query tab, behind the write guard, never run here.
  const collMenu = (db: string, name: string, view: boolean): MenuItem[] => [
    { label: "Open documents", icon: <Braces {...ico} />, run: () => st.openTable(db, name) },
    { label: "New query on this collection", icon: <SquareCode {...ico} />, run: () => (db !== session.database ? void st.setDatabase(db).then(() => st.newQueryTab(`${mongoColl(name)}.find({})\n`)) : st.newQueryTab(`${mongoColl(name)}.find({})\n`)) },
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
    { label: "Info", icon: <Info {...ico} />, run: () => st.openModal({ kind: "collInfo", connId: id, database: db, collection: name }) },
    SEP,
    { label: view ? "Drop view" : "Drop collection", danger: true, run: () => st.newQueryTab(`${mongoColl(name)}.drop()\n`, `Drop ${name}`) },
  ];
  // one region per connection, as the tree's one schema (DynamoDB), with only tables in it, counted by the engine itself
  const region = can.scope === "region";
  const est = can.estimateTitle ?? leaf.est;
  const tableMenu = (schema: string, name: string, kind: TreeKind): MenuItem[] => [
    { label: "Open rows", icon: <Table2 {...ico} />, run: () => st.openTable(schema, name) },
    { label: "New query on this table", icon: <SquareCode {...ico} />, run: () => st.newQueryTab(`select *\nfrom ${qualified(engine, schema, name)}\n`) },
    // Import a CSV (T32): into a table proper, never a view, on an engine with grid edits
    ...(kind === "table" && csvImportable(conn) && session.status === "open" ? [{ label: "Import CSV…", icon: <FolderInput {...ico} />, run: () => void startCsvImport(id, schema, name) }] : []),
    // views declare no keys and are never drawn
    ...(can.diagram && isTable(kind) ? [{ label: "Show diagram", icon: <Network {...ico} />, run: () => st.openDiagram(schema, name) }] : []),
    // DDL from the catalog (T28): a table's opens its tab on the DDL view; a view has no tab of its own, so its
    // statement opens in the code dialog
    ...(can.ddl
      ? [
          {
            label: "Show DDL",
            icon: <FileCode {...ico} />,
            run: () => (isView(kind) ? st.openModal({ kind: "ddl", connId: id, database: session.database, schema, name, what: "view" }) : st.openTableDdl(schema, name, kind)),
          },
        ]
      : []),
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
    // never run on the person's behalf: the statement opens in a query tab, behind the write guard. An engine with no
    // DDL (DynamoDB's PartiQL has no truncate or drop) offers neither
    ...(can.noDdl
      ? []
      : [
          SEP,
          ...(!isTable(kind) ? [] : [{ label: "Truncate", danger: true, run: () => st.newQueryTab(`truncate table ${qualified(engine, schema, name)};\n`, `Truncate ${name}`) }]),
          { label: "Drop", danger: true, run: () => st.newQueryTab(`drop ${dropWord(engine, kind)} ${qualified(engine, schema, name)};\n`, `Drop ${name}`) },
        ]),
  ];

  // a function's, procedure's, package's or sequence's menu: its name to copy, and a function's or procedure's DDL
  // (T28) in the code dialog
  const codeMenu = (schema: string, name: string, kind: CodeKind): MenuItem[] => [
    ...(can.ddl && (kind === "function" || kind === "procedure")
      ? [{ label: "Show DDL", icon: <FileCode {...ico} />, run: () => st.openModal({ kind: "ddl", connId: id, database: session.database, schema, name, what: "routine" }) }]
      : []),
    { label: "Copy name", icon: <Copy {...ico} />, run: () => copy(name) },
  ];

  // MongoDB: admin, config and local go last, under System databases, folded until opened; Cassandra's system_*
  const sysOpen = !!session.expanded["~system/"] || !!q;
  // what the filter searches, in the tree's words
  const { objects, names } = tree.words;
  const isView = (k: TreeKind) => isViewKind(engine, k);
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
      ...(region ? [] : [["views", rel?.matviewsIn === "views" ? "Materialized views" : "Views", views.map((t) => ({ name: t.name, kind: t.kind }))] as Group]),
      // Oracle's packages, before its procedures and functions, as SQL Developer has them
      ...(pkgs ? [["packages", "Packages", pkgs.map((p) => ({ name: p, kind: "package" }))] as Group] : []),
      // stored procedures, from engines that list them (SQL Server), between views and functions as SSMS has them
      ...(procs ? [["procs", "Procedures", procs.map((p) => ({ name: p, kind: "procedure" }))] as Group] : []),
      ...(rel?.functions ? [["functions", rel.functions, fns.map((f) => ({ name: f, kind: "function" }))] as Group] : []),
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
            // sizes on disk, from the catalog (T27); DynamoDB's region has no schema read, only a table's
            ...(can.sizes && can.scope !== "region" ? [{ label: "Show sizes", icon: <HardDrive {...ico} />, run: () => st.openSizes(schema) }] : []),
            // the schema's DDL as one script, in a tab of its own (T28)
            ...(can.ddl && can.scope !== "region" ? [{ label: "Show DDL", icon: <FileCode {...ico} />, run: () => st.openDdl(schema) }] : []),
            // this schema against the same one on another connection of the engine (T34): the script that makes this side match
            ...(can.ddl && can.scope !== "region" ? [{ label: "Compare with…", icon: <Columns3 {...ico} />, run: () => st.openCompare(schema) }] : []),
          ]}
          open={open}
          onToggle={() => st.toggle(schema)}
          label={schema}
          count={count}
          loading={node?.state === "loading"}
        />
        {open && node?.state === "error" && duck && driverNeed(node.error) && noTree}
        {open && node?.state === "error" && !(duck && driverNeed(node.error)) && (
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
            line={`No ${listOr(groups.map(([, l]) => l.toLowerCase()))}.`}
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
                        items={isFn ? codeMenu(schema, it.name, kind) : tree.leaf === "collection" ? collMenu(schema, it.name, kind === "view") : tableMenu(schema, it.name, kind)}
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
  const refreshAll = refreshTreeLabel(engine);
  // DuckDB without its driver: nothing to read until it's installed and running (the work pane has Install)
  const duck = engine === "duckdb";
  const noTree = <EmptyState size="sm" icon={Package} title="No tables yet" line="They show once DuckDB is installed and running." />;
  const userDbs = schemas.filter((x) => !system.includes(x));
  const sysDbs = schemas.filter((x) => system.includes(x));
  // an engine's own schemas fold in one group under its name and glyph (Supabase's, Oracle's): caps' schemaTree.systemGroup is
  // its tooltip. Any other engine's fold under System databases (or keyspaces)
  const ownGroup = tree.systemGroup;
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
            placeholder={`Filter ${tree.leaf}s`}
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
        {session.status === "error" && duck && driverNeed(session.error) && noTree}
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

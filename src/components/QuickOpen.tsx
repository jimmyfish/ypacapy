import "./QuickOpen.css";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { topModal, useCurrent, useStore } from "../store";
import { tabName, tabUnsaved } from "../store/kit";
import type { Tab } from "../types";
import { caps, isViewKind, refreshTreeLabel } from "../lib/caps";
import { estimate } from "../lib/cells";
import { family, type Family } from "../lib/engines";
import { isMod, keyLabel } from "../lib/platform";
import { marks, score, words } from "../lib/quickOpen";
import { listAnd } from "../lib/words";
import { checkUpdates } from "../updates";
import { ConnTile } from "./ConnTile";
import { Dialog } from "./Dialog";
import {
  Activity,
  Bookmark,
  Braces,
  ChevronRight,
  CircleAlert,
  CircleArrowDown,
  CirclePlus,
  ClipboardPaste,
  Eye,
  Columns3,
  FileCode,
  Folder,
  HardDrive,
  HistoryIcon,
  House,
  Info,
  Key,
  Layers,
  Network,
  PanelLeftClose,
  PanelLeftOpen,
  Pin,
  PinOff,
  Play,
  PlugZap,
  Plus,
  RefreshCw,
  Save,
  Search,
  SearchX,
  Settings2,
  SquareCode,
  Table2,
  Unplug,
  X,
  icoC,
  ico,
} from "./Icon";

/** One row: its icon, its name and where it lives, and what sits on the right (an estimate, a key, Load). */
interface Item {
  id: string;
  group: string;
  icon: ReactNode;
  name: string;
  nameHits?: Set<number>;
  where?: string;
  whereHits?: Set<number>;
  dirty?: boolean;
  /** the tab in front */
  current?: boolean;
  trail?: ReactNode;
  score: number;
  /** a schema the tree hasn't read: Enter reads it and the box stays open */
  load?: boolean;
  spin?: boolean;
  run: () => void;
}

/** a table tab's icon, by what its engine's tables hold (as the tabs bar draws it) */
const TAB_ICONS: Record<Family, typeof Table2> = { sql: Table2, redis: Table2, mongo: Braces, es: Braces, qd: Layers };

/** The text with the matched letters marked. */
function Marked({ text, hits }: { text: string; hits?: Set<number> }) {
  return (
    <>
      {marks(text, hits).map((p, i) => (p.on ? <mark key={i}>{p.text}</mark> : p.text))}
    </>
  );
}

/** a saved query's folder, "Not saved", or the schema a table, diagram, sizes or DDL tab is in (a whole database's
 *  DDL: the database) */
function whereOf(t: Tab): string {
  if (t.kind === "query") return t.savedId ? `Saved queries${t.savedFolder ? ` / ${t.savedFolder}` : ""}` : "Not saved";
  if (t.kind === "table" || t.kind === "diagram" || t.kind === "sizes") return t.schema;
  if (t.kind === "ddl") return t.whole ? t.database || t.schema : t.schema;
  if (t.kind === "compare") return t.to.schema;
  return "";
}

/** run after the box has gone: some actions open another dialog or move the focus */
const later = (fn: () => void) => requestAnimationFrame(() => fn());

/**
 * ⌘P: find a table, view or open tab of the connection in front, from what the tree has read. Each opening re-reads
 * the loaded schemas once (only when tables are searched), and the list follows the store as that lands. ⇧⌘P, or ">"
 * typed first: run an app action. ⌘P and ⇧⌘P swap the mode on the same box; the same key again closes it.
 */
export function QuickOpen({ actions, onClose }: { actions?: boolean; onClose: () => void }) {
  const [q, setQ] = useState(actions ? ">" : "");
  const [sel, setSel] = useState(0);
  // the re-read of the loaded schemas: running, or why it couldn't (the cached list stays)
  const [check, setCheck] = useState<"idle" | "busy" | "fail">("idle");
  const fetched = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const { id: connId, conn, session } = useCurrent();
  const view = useStore((s) => s.view);
  const edits = useStore((s) => s.edits);
  const colEdits = useStore((s) => s.colEdits);
  const sidebarHidden = useStore((s) => !!s.settings.sidebarHidden);
  // the latest onClose, for what runs from the list and the keys
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  // tables are searched only on a connection's screen
  const inConn = view === "conn" && !!connId && !!session && !!conn;
  const can = caps(conn?.engine);
  const tree = inConn ? can.schemaTree : undefined;
  const actionMode = q.startsWith(">");
  const ws = words(q);

  // once per opening, and only once tables are shown: opened as actions, it waits for a switch to tables
  useEffect(() => {
    if (actionMode || fetched.current || !connId || !tree) return;
    fetched.current = true;
    setCheck("busy");
    useStore
      .getState()
      .quickOpenFetch(connId)
      .then(
        (ok) => setCheck(ok ? "idle" : "fail"),
        () => setCheck("fail"),
      );
  }, [actionMode, connId, tree]);

  // ⌘P and ⇧⌘P while open: the same mode again closes, the other swaps (⌘P only where there are tables to find)
  const latest = useRef({ actionMode, inConn });
  latest.current = { actionMode, inConn };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isMod(e) || e.altKey || e.key.toLowerCase() !== "p" || topModal(useStore.getState())?.kind !== "quickopen") return;
      e.preventDefault();
      const { actionMode, inConn } = latest.current;
      if (actionMode === e.shiftKey) closeRef.current();
      else if (e.shiftKey || inConn) {
        setQ(e.shiftKey ? ">" : "");
        setSel(0);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const items = useMemo<Item[]>(() => {
    const st = useStore.getState();
    const ws = words(q);
    // close first, then run once the box has gone
    const go = (fn: () => void) => {
      closeRef.current();
      later(fn);
    };
    const active = session?.tabs.find((t) => t.id === session.activeTabId);
    if (actionMode) {
      const open = inConn && session?.status === "open";
      const id = connId ?? "";
      const leaf = can.schemaTree;
      const list: { group: string; icon: ReactNode; name: string; where?: string; keys?: string; run: () => void; when?: boolean }[] = [
        // ⌘↵ (the statement at the cursor) and Format live in the editor; everything in the tab is the store's
        { group: "Query", icon: <Play {...ico} />, name: "Run all", keys: "⇧⌘↵", run: () => active && void st.run(active.id), when: open && active?.kind === "query" && active.run.status !== "running" },
        { group: "Query", icon: <Save {...ico} />, name: "Save query", keys: "⌘S", run: () => active && void st.saveTab(active.id), when: inConn && active?.kind === "query" },
        { group: "Tabs", icon: <Plus {...ico} />, name: "New query tab", keys: "⌘T", run: () => st.newQueryTab(), when: open },
        { group: "Tabs", icon: <Save {...ico} />, name: "Save diagram", keys: "⌘S", run: () => active && void st.saveTab(active.id), when: inConn && active?.kind === "diagram" },
        { group: "Tabs", icon: <X {...ico} />, name: "Close tab", keys: "⌘W", run: () => active && st.closeTab(active.id), when: inConn && !!active && !active.pinned },
        {
          group: "Tabs",
          icon: active?.pinned ? <PinOff {...ico} /> : <Pin {...ico} />,
          name: active?.pinned ? "Unpin tab" : "Pin tab",
          run: () => active && st.pinTab(active.id, !active.pinned),
          when: inConn && !!active && active.kind !== "diagram" && active.kind !== "sizes" && active.kind !== "ddl" && active.kind !== "compare",
        },
        { group: "Connection", icon: <RefreshCw {...ico} />, name: refreshTreeLabel(conn?.engine), run: () => st.refreshTree(), when: open && !!leaf },
        { group: "Connection", icon: <Network {...ico} />, name: "Show diagram", where: session?.schema, run: () => session && st.openDiagram(session.schema, null), when: open && can.diagram && !!session?.schema },
        { group: "Connection", icon: <PlugZap {...ico} />, name: "Reconnect", run: () => void st.reconnect(id), when: inConn },
        { group: "Connection", icon: <Unplug {...ico} />, name: "Close connection", run: () => void st.closeConn(id), when: inConn },
        {
          group: "View",
          icon: sidebarHidden ? <PanelLeftOpen {...ico} /> : <PanelLeftClose {...ico} />,
          name: sidebarHidden ? "Show sidebar" : "Hide sidebar",
          keys: "⌘\\",
          run: () => void st.setSettings({ sidebarHidden: !useStore.getState().settings.sidebarHidden }),
          when: view === "conn",
        },
        { group: "View", icon: <HistoryIcon {...ico} />, name: "History", run: () => st.setSide("history"), when: view === "conn" },
        { group: "View", icon: <Bookmark {...ico} />, name: "Saved queries", run: () => st.setSide("saved"), when: view === "conn" },
        { group: "App", icon: <Settings2 {...ico} />, name: "Settings", keys: "⌘,", run: () => st.openModal({ kind: "settings" }) },
        { group: "App", icon: <CirclePlus {...ico} />, name: "New connection", run: () => st.openModal({ kind: "connect" }) },
        { group: "App", icon: <ClipboardPaste {...ico} />, name: "Import from clipboard", run: () => void st.importClipboard() },
        { group: "App", icon: <Activity {...ico} />, name: "Task manager", keys: "⌥⌘A", run: () => st.openModal({ kind: "tasks" }) },
        { group: "App", icon: <CircleArrowDown {...ico} />, name: "Check for updates", run: () => void checkUpdates() },
        { group: "App", icon: <House {...ico} />, name: "Go to Home", run: () => st.goHome(), when: view === "conn" },
        { group: "App", icon: <Info {...ico} />, name: "About ypacapy", run: () => st.openModal({ kind: "about" }) },
      ];
      const all = list
        .filter((a) => a.when !== false)
        .flatMap((a, i): Item[] => {
          const m = ws.length ? score(`${a.name} ${a.group}`, "", ws) : { score: -i, name: new Set<number>() };
          if (!m) return [];
          return [{ id: `a${i}`, group: a.group, icon: a.icon, name: a.name, nameHits: m.name, where: a.where, trail: a.keys && <kbd>{keyLabel(a.keys)}</kbd>, score: m.score, run: () => go(a.run) }];
        });
      // typed: one list by best match, no groups
      return ws.length ? all.sort((a, b) => b.score - a.score).map((x) => ({ ...x, group: "" })) : all;
    }

    if (!inConn || !session || !conn) return [];
    const TabKindIcon = TAB_ICONS[family(conn.engine).family];
    const tabItems = session.tabs.flatMap((t, i): Item[] => {
      const name = tabName(t);
      const where = whereOf(t);
      const m = ws.length ? score(name, where, ws) : { score: -i, name: undefined, where: undefined };
      if (!m) return [];
      return [
        {
          id: `t${t.id}`,
          group: "Open tabs",
          icon: t.kind === "query" ? <SquareCode {...ico} /> : t.kind === "key" ? <Key {...ico} /> : t.kind === "diagram" ? <Network {...ico} /> : t.kind === "sizes" ? <HardDrive {...ico} /> : t.kind === "ddl" ? <FileCode {...ico} /> : t.kind === "compare" ? <Columns3 {...ico} /> : <TabKindIcon {...ico} />,
          name,
          nameHits: m.name,
          where,
          whereHits: m.where,
          dirty: tabUnsaved(t, { edits, colEdits, diagrams: session.diagrams }),
          current: t.id === session.activeTabId,
          trail: t.pinned ? <Pin {...icoC("pin-ico")} /> : undefined,
          score: m.score,
          run: () => go(() => st.setActiveTab(t.id)),
        },
      ];
    });
    const byScore = (a: Item, b: Item) => b.score - a.score;
    if (!tree) return ws.length ? tabItems.sort(byScore) : tabItems;

    // tables already open as a tab are listed with the tabs
    const openTables = new Set(session.tabs.flatMap((t) => (t.kind === "table" ? [`${t.schema}\u0000${t.table}`] : [])));
    const leafIcon = tree.leaf === "collection" ? Braces : Table2;
    const things = can.scope === "region" ? "Tables" : `${tree.leaf === "collection" ? "Collections" : "Tables"} and views`;
    const objs: Item[] = [];
    for (const [schema, node] of Object.entries(session.tree)) {
      // nothing typed: the query line's schema only
      if (!node.data || (!ws.length && schema !== session.schema)) continue;
      for (const t of node.data.tables) {
        if (openTables.has(`${schema}\u0000${t.name}`)) continue;
        const m = ws.length ? score(t.name, schema, ws) : { score: 0, name: undefined, where: undefined };
        if (!m) continue;
        const Kind = t.kind === "view" ? Eye : isViewKind(conn.engine, t.kind) ? Layers : leafIcon;
        const est = estimate(t.estimate);
        objs.push({
          id: `o${schema}\u0000${t.name}`,
          group: ws.length ? things : `${things} in ${schema}`,
          icon: <Kind {...ico} />,
          name: t.name,
          nameHits: m.name,
          where: ws.length ? schema : undefined,
          whereHits: m.where,
          trail: est ? (
            <span className="tag" title={can.estimateTitle ?? "Estimate from table statistics"}>
              {est}
            </span>
          ) : undefined,
          score: m.score,
          run: () => go(() => st.openTable(schema, t.name)),
        });
      }
    }
    if (!ws.length) return [...tabItems, ...objs.sort((a, b) => a.name.localeCompare(b.name))];

    // a schema the tree hasn't read: one row that reads it, the same as opening it in the tree
    const unread = (session.info?.schemas ?? []).flatMap((schema): Item[] => {
      const node = session.tree[schema];
      if (node?.state === "loaded") return [];
      const loading = node?.state === "loading";
      return [
        {
          id: `l${schema}`,
          group: "Not loaded yet",
          icon: loading ? <span className="spinner" aria-hidden="true" /> : <Folder {...ico} />,
          name: loading ? `Loading ${schema}'s tables…` : schema,
          where: loading ? undefined : "tables not loaded yet",
          trail: loading ? undefined : <span className="tag">Load</span>,
          score: 0,
          load: true,
          spin: loading,
          run: () => {
            if (!loading) void st.loadSchema(schema, connId ?? undefined);
          },
        },
      ];
    });
    return [...tabItems.sort(byScore), ...objs.sort(byScore).slice(0, 50), ...unread];
  }, [q, actionMode, can, tree, session, conn, connId, inConn, view, edits, colEdits, sidebarHidden]);

  const cur = Math.max(0, Math.min(sel, items.length - 1));
  // the picked row stays in view as it moves and as the list changes under it
  useEffect(() => {
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  });

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (items.length) setSel((cur + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length);
    } else if (e.key === "Enter" && !e.metaKey && !e.ctrlKey) {
      e.preventDefault();
      items[cur]?.run();
    }
  };

  const rows: ReactNode[] = [];
  items.forEach((it, i) => {
    if (it.group && it.group !== items[i - 1]?.group) rows.push(<div key={`g-${it.group}`} className="qo-grp">{it.group}</div>);
    rows.push(
      <button
        key={it.id}
        id={`qo-${i}`}
        type="button"
        tabIndex={-1}
        className={`qo-row${it.load ? " qo-row--load" : ""}`}
        role="option"
        aria-selected={i === cur}
        aria-current={it.current || undefined}
        aria-busy={it.spin || undefined}
        onMouseMove={() => i !== cur && setSel(i)}
        onClick={it.run}
      >
        {it.icon}
        <span className="qo-txt">
          <span className="name">
            <Marked text={it.name} hits={it.nameHits} />
          </span>
          {it.dirty && <span className="dirty" role="img" aria-label="Unsaved changes" />}
          {it.where && (
            <span className="where">
              <Marked text={it.where} hits={it.whereHits} />
            </span>
          )}
        </span>
        {it.trail}
      </button>,
    );
  });

  const typed = q.replace(/^>/, "").trim();
  const database = session?.database ?? "";
  const loaded = Object.entries(session?.tree ?? {}).flatMap(([s, n]) => (n.state === "loaded" ? [s] : []));
  // only where the tree is a database's schemas: one where it's the databases themselves searches every loaded one
  const otherDbs = can.scope === "schemas" || can.scope === "schemaPick";
  const empty = actionMode ? (
    <strong>No action matches “{typed}”</strong>
  ) : !inConn ? (
    <>
      <strong>No connection open</strong>
      <span>Open a connection, then find its tables and tabs here.</span>
    </>
  ) : !ws.length ? (
    <>
      <strong>Nothing open yet</strong>
      <span>{tree ? "Open a tab, or load a schema in the tree." : "Open a tab from the tree."}</span>
    </>
  ) : (
    <>
      <strong>Nothing matches “{typed}”</strong>
      <span>
        {tree
          ? `Searched ${loaded.length ? listAnd(loaded) : "the open tabs"}${database ? ` in ${database}` : ""}.${otherDbs ? " Other databases aren't searched: switch with the database picker first." : ""}`
          : "Searched the open tabs."}
      </span>
    </>
  );

  const things = tree?.leaf === "collection" ? "collection" : "table";
  const verb = items[cur]?.load ? "load" : actionMode ? "run" : "open";
  return (
    // Dialog: the backdrop's press and Escape close it, as they do the other dialogs
    <Dialog bare className={`qo${actionMode ? " qo--actions" : ""}`} backdrop="qo-backdrop" label={actionMode ? "Actions" : "Quick open"} onClose={onClose}>
      <div className="qo-in">
        {actionMode ? <ChevronRight {...ico} /> : <Search {...ico} />}
        <input
          autoFocus
          value={q}
          placeholder={actionMode ? "Run an action" : tree ? `Find a ${things}, view or open tab` : "Find an open tab"}
          aria-label={actionMode ? "Search actions" : tree ? `Search ${things}s, views and open tabs` : "Search open tabs"}
          role="combobox"
          aria-expanded="true"
          aria-controls="qo-list"
          aria-activedescendant={items.length ? `qo-${cur}` : undefined}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={onKey}
        />
        {!actionMode && inConn && conn && (
          <span className="qo-scope" title={`Searching ${conn.name}${database ? `, database ${database}` : ""}`}>
            <ConnTile conn={conn} small typed />
            <strong>{conn.name}</strong>
            {database}
          </span>
        )}
      </div>
      <div className="qo-list" id="qo-list" role="listbox" aria-label={actionMode ? "Actions" : "Results"} ref={listRef}>
        {items.length ? (
          rows
        ) : (
          <div className="qo-empty">
            <SearchX {...ico} />
            {empty}
          </div>
        )}
      </div>
      <div className="qo-foot">
        {items.length > 0 && (
          <>
            <span>
              <kbd>↑</kbd>
              <kbd>↓</kbd> move
            </span>
            <span>
              <kbd>{keyLabel("↵")}</kbd> {verb}
            </span>
          </>
        )}
        <span>
          <kbd>esc</kbd> close
        </span>
        {!actionMode && check === "busy" && (
          <span className="qo-check" role="status">
            <span className="spinner" aria-hidden="true" />
            Checking {database || conn?.name} for changes
          </span>
        )}
        {!actionMode && check === "fail" && (
          <span className="qo-check qo-check--fail" role="status">
            <CircleAlert {...ico} />
            Couldn't check for changes, showing the last list
          </span>
        )}
        {actionMode && inConn && (
          <span className="push">
            Delete <kbd>&gt;</kbd> to find {tree ? `${things}s` : "tabs"}
          </span>
        )}
      </div>
    </Dialog>
  );
}

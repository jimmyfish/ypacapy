import "./Sidebar.css";
import { useEffect, useMemo, useState } from "react";
import { useCurrent, useStore, type SideView } from "../store";
import { api, errText } from "../lib/api";
import { clockOf, dayLabel, startOfDay } from "../lib/time";
import type { Saved } from "../types";
import { caps } from "../lib/caps";
import { family } from "../lib/engines";
import { COPY } from "../lib/platform";
import { FolderRow, Row, SEP, type MenuItem } from "./SideRow";
import { SideLink } from "./ConnStatus";
import { FAMILY_UI } from "./familyUi";
import { Bookmark, HistoryIcon, Search, SearchX, Shredder, SquareCode, icoC, ico } from "./Icon";
import { EmptyState, Keys, Obj, QueryChip } from "./EmptyState";

export function Sidebar({ view, onResizeStart }: { view: SideView; onResizeStart: (e: React.MouseEvent) => void }) {
  const { conn } = useCurrent();
  // each engine family's tree: Redis's keys, Elasticsearch's indices, Qdrant's collections, else the schema
  const Side = FAMILY_UI[family(conn?.engine).family].Side;
  return (
    <aside className="sidebar">
      {/* biome-ignore lint/a11y/useSemanticElements: a drag grip, not a rule; an <hr> would bring its own border and margin */}
      <div className="side-resize" role="separator" aria-orientation="vertical" aria-label="Resize sidebar" title="Drag to resize, drag past the edge to hide" onMouseDown={onResizeStart} />
      {view === "schema" ? <Side /> : view === "history" ? <HistorySide /> : <SavedSide />}
      <SideLink />
    </aside>
  );
}

// History belongs to the open connection: only its runs show, Clear empties only its list, and removing the
// connection removes its history. A run on another database than the picked one names that database.
function HistorySide() {
  const history = useStore((s) => s.history);
  const { id, conn, session } = useCurrent();
  const [search, setSearch] = useState("");
  const st = useStore.getState();
  // biome-ignore lint/correctness/useExhaustiveDependencies: id is the trigger: switching connection reloads its history, which loadHistory reads from the store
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
  // DynamoDB has no databases: a run's place is the connection's region (the tree's one schema)
  const place = (database: string) => database || (caps(conn?.engine).scope === "region" ? session?.schema || session?.info?.defaultSchema || "" : "");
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

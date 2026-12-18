import "./App.css";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { topModal, useCurrent, useStore, type SideView } from "./store";
import { Sidebar } from "./components/Sidebar";
import { TabsBar } from "./components/TabsBar";
import { QueryPane } from "./components/QueryPane";
import { DiagramPane } from "./components/DiagramPane";
import { SizesPane } from "./components/SizesPane";
import { DdlPane } from "./components/DdlPane";
import { ComparePane } from "./components/ComparePane";
import { KeyPane } from "./components/KeyPane";
import { FAMILY_UI } from "./components/familyUi";
import { Modals } from "./components/Modals";
import { Home } from "./components/Home";
import { ConnTile } from "./components/ConnTile";
import { DEFAULT_SCHEME, findScheme, isDark } from "./lib/themes";
import { schemeTokens, sideCss } from "./lib/themes";
import { connColorId } from "./lib/connColors";
import { MONO_FALLBACK, UI_FALLBACK, stack } from "./lib/fonts";
import { checkUpdates, useUpdates } from "./updates";
import { UpdateChip } from "./components/UpdateChip";
import { RunsChip } from "./components/TaskManager";
import { LinkBar, TabLink } from "./components/ConnStatus";
import { ConsoleHistory } from "./components/ConsoleHistory";
import { listenConsole, useConsoleLog } from "./lib/consoleLog";
import { listenProgress } from "./lib/progress";
import { driverNeed } from "./lib/driverApi";
import { listenDrivers, updateDriverQuietly } from "./drivers";
import { DriverInstall } from "./components/DriverInstall";
import type { LinkEvent } from "./bindings/LinkEvent";
import { family } from "./lib/engines";
import { Bookmark, Database, FolderOpen, HistoryIcon, House, ListTree, Settings2, SquareCode, X, ico, icoLg } from "./components/Icon";
import { EmptyState, Keys } from "./components/EmptyState";
import { isMac, isMod, isOtherMod, keyLabel } from "./lib/platform";
import { calm } from "./lib/motion";
import { SegThumb } from "./components/SegThumb";

export const SIDEBAR_DEFAULT = 296;
const SIDEBAR_MIN = 220;
const SIDEBAR_MAX = 560;
/** dragging the edge this far below the minimum hides the sidebar */
const SIDEBAR_HIDE_AT = SIDEBAR_MIN - 80;

/** Close tab (⌘W from the native menu on macOS, Ctrl+W on Windows/Linux): an open dialog closes first. */
function closeTabOrModal() {
  const s = useStore.getState();
  if (topModal(s)) s.closeModal();
  else if (s.view === "conn" && s.currentId) {
    const ses = s.sessions[s.currentId];
    if (ses?.activeTabId) s.closeTab(ses.activeTabId);
  }
}
/** Close connection (⇧⌘W from the native menu on macOS, Ctrl+Shift+W on Windows/Linux): an open dialog closes first. */
function closeConnOrModal() {
  const s = useStore.getState();
  if (topModal(s)) s.closeModal();
  else if (s.view === "conn" && s.currentId) void s.closeConn(s.currentId);
}
/** Settings (⌘, from the native menu on macOS, Ctrl+, on Windows/Linux). */
const openSettings = () => useStore.getState().openModal({ kind: "settings" });


/**
 * Theme picks the look (Auto follows the OS), the look picks a slot, the slot holds a colour scheme.
 * Built-in schemes are tokens.css under data-theme; any other scheme also writes its tokens inline on :root.
 * While the Settings picker highlights a scheme (themePeek), that scheme shows instead of the saved one.
 */
function useTheme() {
  const theme = useStore((st) => st.settings.theme) ?? "auto";
  const lightScheme = useStore((st) => st.settings.lightScheme) ?? DEFAULT_SCHEME.light;
  const darkScheme = useStore((st) => st.settings.darkScheme) ?? DEFAULT_SCHEME.dark;
  const peek = useStore((st) => st.themePeek);
  const [osDark, setOsDark] = useState(() => window.matchMedia("(prefers-color-scheme: dark)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => setOsDark(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  useEffect(() => {
    const root = document.documentElement;
    const look = theme === "auto" ? (osDark ? "dark" : "light") : theme;
    const id = peek ?? (look === "dark" ? darkScheme : lightScheme);
    const scheme = findScheme(id);
    const vars = scheme ? schemeTokens(scheme) : {};
    root.dataset.theme = scheme ? (isDark(scheme) ? "dark" : "light") : id === "ypacapy-dark" ? "dark" : id === "ypacapy-light" ? "light" : look;
    for (const [k, v] of Object.entries(vars)) root.style.setProperty(k, v);
    // a scheme with its own side colour (Slack's aubergine) recolours the window frame and the sidebar
    const tint = document.head.appendChild(document.createElement("style"));
    tint.textContent = sideCss(scheme);
    return () => {
      for (const k of Object.keys(vars)) root.style.removeProperty(k);
      tint.remove();
    };
  }, [theme, osDark, lightScheme, darkScheme, peek]);
}

/** The three user fonts and their sizes, and compact mode, as tokens on <html>; empty settings keep the CSS defaults. */
function useTypeTokens() {
  const s = useStore((st) => st.settings);
  useEffect(() => {
    const root = document.documentElement.style;
    const set = (prop: string, v: string | undefined) => (v ? root.setProperty(prop, v) : root.removeProperty(prop));
    set("--font-ui", stack(s.fontUi, UI_FALLBACK));
    set("--font-table", stack(s.fontTable, MONO_FALLBACK));
    set("--font-mono", stack(s.fontMono, MONO_FALLBACK));
    set("--font-size-ui", s.fontSizeUi ? `${s.fontSizeUi}px` : undefined);
    set("--font-size-table", s.fontSizeTable ? `${s.fontSizeTable}px` : undefined);
    set("--font-size-code", s.fontSizeCode ? `${s.fontSizeCode}px` : undefined);
  }, [s.fontUi, s.fontTable, s.fontMono, s.fontSizeUi, s.fontSizeTable, s.fontSizeCode]);
  useEffect(() => {
    const root = document.documentElement;
    if (s.compact) root.dataset.density = "compact";
    else delete root.dataset.density;
  }, [s.compact]);
}

/** Title strip: Home and the open connections, beside the native macOS traffic lights. Drag it to move the window. */
function AppStrip() {
  const conns = useStore((s) => s.conns);
  const openIds = useStore((s) => s.openIds);
  const view = useStore((s) => s.view);
  const current = useStore((s) => s.currentId);
  const settingsOpen = useStore((s) => s.modals.some((x) => x.m.kind === "settings"));
  const st = useStore.getState();

  return (
    <div className="app-strip" data-tauri-drag-region>
      <nav className="ptabs" aria-label="Connections" data-tauri-drag-region>
        <button type="button" className="ptab" aria-current={view === "home" ? "page" : undefined} onClick={() => st.goHome()}>
          <House {...ico} />
          Home
        </button>
        {openIds.length > 0 && <span className="ptab-sep" aria-hidden="true" />}
        {openIds.map((id) => {
          const c = conns.find((x) => x.id === id);
          if (!c) return null;
          const n = connColorId(c.color);
          // the tab wears the connection's colour (fill, ring, tile), so a production connection is seen at a glance
          return (
            <div
              key={id}
              className="ptab ptab--project"
              style={{ "--fg": `var(--proj-${n}-fg)`, "--bg": `var(--proj-${n}-bg)` } as React.CSSProperties}
              aria-current={view === "conn" && current === id ? "page" : undefined}
            >
              <button type="button" className="ptab-main" onClick={() => st.openConn(id)}>
                <ConnTile conn={c} small typed />
                {c.name}
                <TabLink conn={c} />
              </button>
              <button type="button" className="icon-btn ptab-close" aria-label={`Close ${c.name}`} onClick={() => void st.closeConn(id)}>
                <X {...ico} />
              </button>
            </div>
          );
        })}
      </nav>
      <div className="strip-end">
        <RunsChip />
        <UpdateChip />
        <button type="button" className="icon-btn strip-settings" title={`Settings  ${keyLabel("⌘,")}`} aria-label="Settings" aria-expanded={settingsOpen} onClick={() => st.openModal({ kind: "settings" })}>
          <Settings2 {...ico} />
        </button>
      </div>
    </div>
  );
}

function ConnWork() {
  const { session, conn } = useCurrent();
  const tab = session?.tabs.find((t) => t.id === session.activeTabId);
  const st = useStore.getState();
  if (!session) return null;
  if (session.status === "opening")
    return (
      <div className="state">
        <div className="empty">
          <span className="spinner" />
          <strong>Connecting</strong>
        </div>
      </div>
    );
  // DuckDB without its driver: Install in place of Could not connect; it opens again once installed (src/drivers.ts)
  const need = session.status === "error" ? driverNeed(conn?.engine, session.error) : null;
  if (need) return <DriverInstall need={need} />;
  if (session.status === "error")
    return (
      <div className="state">
        <div className="error-box">
          <strong>Could not connect</strong>
          <span className="msg">{session.error}</span>
          <div className="actions">
            <button type="button" className="btn" onClick={() => st.currentId && st.reconnect(st.currentId)}>
              Try again
            </button>
          </div>
        </div>
      </div>
    );
  if (!tab)
    return (
      <div className="state">
        <EmptyState
          capy
          title="No tab open"
          line={family(conn?.engine).noTab}
          actions={
            <>
              <button type="button" className="btn btn--primary" onClick={() => st.newQueryTab()}>
                <SquareCode {...ico} />
                New query
              </button>
              <span className="es-hint" title="New query">
                <Keys k="⌘T" />
              </span>
            </>
          }
        />
      </div>
    );
  if (tab.kind === "query") return <QueryPane key={tab.id} tab={tab} />;
  // Redis: a key, read for its type
  if (tab.kind === "key") return <KeyPane key={tab.id} tab={tab} />;
  // an ER diagram of picked tables (SQL engines)
  if (tab.kind === "diagram") return <DiagramPane key={tab.id} tab={tab} />;
  // a schema's tables by what they take on disk (T27)
  if (tab.kind === "sizes") return <SizesPane key={tab.id} tab={tab} />;
  // a schema's DDL as one script, or the whole database's (T28)
  if (tab.kind === "ddl") return <DdlPane key={tab.id} tab={tab} />;
  // what it takes to make one schema match another, as a script that never runs from here (T34)
  if (tab.kind === "compare") return <ComparePane key={tab.id} tab={tab} />;
  // A table tab's pane, by engine family (components/familyUi.tsx). MongoDB: a collection under the query bar, not a
  // where clause. Elasticsearch and OpenSearch: an index's Query DSL box, its mapping and its settings. Qdrant: a
  // collection's points under a find bar (browse, similar to a point, a pasted vector), its info.
  const Pane = FAMILY_UI[family(conn?.engine).family].Pane;
  return <Pane key={tab.id} tab={tab} />;
}

export default function App() {
  const loaded = useStore((s) => s.loaded);
  const appView = useStore((s) => s.view);
  const toast = useStore((s) => s.toast);
  const toastAction = useStore((s) => s.toastAction);
  const side = useStore((s) => s.side);
  const settings = useStore((s) => s.settings);
  // while the edge is dragged the width lives here; it is saved to settings on release
  const [liveSide, setLiveSide] = useState<{ width: number; hidden: boolean } | null>(null);
  const sideWidth = liveSide?.width ?? settings.sidebarWidth ?? SIDEBAR_DEFAULT;
  const sideHidden = liveSide?.hidden ?? !!settings.sidebarHidden;
  // Hiding or showing the sidebar slides its column (App.css); the sidebar clips its content only while it slides or
  // is hidden, so its resize grip can still reach past the edge. A drag hides it at once (no slide while dragging).
  const [sideMoving, setSideMoving] = useState(false);
  const sideWas = useRef(sideHidden);
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs only when sideHidden flips; liveSide changes on every drag move, and re-running would clear the slide's timer and leave sideMoving stuck
  useLayoutEffect(() => {
    if (sideWas.current === sideHidden) return;
    sideWas.current = sideHidden;
    if (liveSide || calm()) return setSideMoving(false);
    setSideMoving(true);
    const t = setTimeout(() => setSideMoving(false), 260);
    return () => clearTimeout(t);
  }, [sideHidden]);
  useTypeTokens();
  useTheme();

  useEffect(() => {
    void useStore.getState().init();
  }, []);
  // every statement Rust sends, for the console history bar
  useEffect(() => listenConsole(), []);
  useEffect(() => listenProgress(), []);
  // Drivers: install progress, and the driver's status for Settings > Drivers and the connections
  useEffect(() => listenDrivers(), []);
  // Settings > Console history > Statements to keep: a lower number drops the oldest at once
  useEffect(() => useConsoleLog.getState().setCap(settings.consoleKeep), [settings.consoleKeep]);

  // Updates: one quiet check once settings have loaded (autoUpdateCheck: false turns it off).
  // Dev builds never check (src/updates.ts). The title-strip chip shows what it finds.
  useEffect(() => {
    if (!loaded || useStore.getState().settings.autoUpdateCheck === false) return;
    void useUpdates.getState().check({ quiet: true });
  }, [loaded]);
  // Drivers: after ypacapy updated itself, the matching DuckDB driver comes in the background (Update with ypacapy)
  useEffect(() => {
    if (loaded) void updateDriverQuietly();
  }, [loaded]);

  // app-wide keys: ⌘T new query, ⌘\ sidebar, ⌘S save, ⌘P quick open, ⇧⌘P actions; ⌘W, ⇧⌘W and ⌘, come from the native menu
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = useStore.getState();
      if (!isMod(e)) return;
      // no app menu on Windows/Linux: Ctrl+W, Ctrl+Shift+W and Ctrl+, do what the macOS menu items do
      if (!isMac && !isOtherMod(e) && !e.altKey && e.shiftKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        closeConnOrModal();
        return;
      }
      if (!isMac && !isOtherMod(e) && !e.altKey && !e.shiftKey) {
        const k = e.key.toLowerCase();
        if (k === "w" || k === ",") {
          e.preventDefault();
          if (k === "w") closeTabOrModal();
          else openSettings();
          return;
        }
      }
      // quick open over another dialog never opens; while it's open, its own keys swap or close it (QuickOpen.tsx)
      if (topModal(s)) return;
      if (e.key.toLowerCase() === "p" && !e.altKey) {
        e.preventDefault();
        // ⌘P finds the tables of the connection in front, so only there; ⇧⌘P's actions open anywhere
        const ses = s.currentId ? s.sessions[s.currentId] : undefined;
        if (e.shiftKey || (s.view === "conn" && ses)) s.openModal({ kind: "quickopen", actions: e.shiftKey });
      } else if (e.key === "t" && s.view === "conn") {
        e.preventDefault();
        s.newQueryTab();
      } else if (e.key === "\\") {
        e.preventDefault();
        void s.setSettings({ sidebarHidden: !s.settings.sidebarHidden });
      } else if (e.key === "s" && s.view === "conn" && s.currentId) {
        e.preventDefault();
        const ses = s.sessions[s.currentId];
        if (ses?.activeTabId) void s.saveTab(ses.activeTabId);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const offs = [
      listen("menu:close-tab", closeTabOrModal),
      listen("menu:close-conn", closeConnOrModal),
      listen("menu:settings", openSettings),
      // the heartbeat's word on each open connection: the status on its tab and in the sidebar
      listen<LinkEvent>("conn:link", (e) => useStore.getState().setLink(e.payload.id, e.payload.state)),
      // "About ypacapy" opens our own dialog instead of the native panel
      listen("menu:about", () => useStore.getState().openModal({ kind: "about" })),
      listen("menu:check-updates", checkUpdates),
      // File > Import connections… and Export connections…
      listen("menu:import-conns", () => void useStore.getState().importConnsFile()),
      listen("menu:export-conns", () => useStore.getState().exportConns()),
    ];
    return () => {
      for (const p of offs) p.then((off) => off());
    };
  }, []);

  /** Drag the sidebar's right edge: resize between the limits, hide past the minimum, come back when dragged out again. */
  const startSideResize = (e: React.MouseEvent) => {
    e.preventDefault();
    const x0 = e.clientX;
    const w0 = sideWidth;
    let state = { width: w0, hidden: false };
    document.body.classList.add("col-resizing");
    const move = (ev: MouseEvent) => {
      const w = w0 + ev.clientX - x0;
      state = w < SIDEBAR_HIDE_AT ? { width: w0, hidden: true } : { width: Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)), hidden: false };
      setLiveSide(state);
    };
    const up = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      document.body.classList.remove("col-resizing");
      void useStore.getState().setSettings({ sidebarWidth: state.width, sidebarHidden: state.hidden });
      setLiveSide(null);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  if (!loaded) return <div className="boot" />;

  const rail = (v: SideView, label: string, Icon: typeof ListTree) => (
    <button type="button" className="rail-item" aria-label={label} title={label} aria-current={side === v ? "page" : undefined} onClick={() => useStore.getState().setSide(v)}>
      <Icon {...icoLg} />
    </button>
  );

  return (
    <div className="app">
      <AppStrip />
      {appView === "home" ? (
        <Home />
      ) : (
        <>
          <nav className="rail" aria-label="Sections">
            <div className="rail-mark" aria-hidden="true">
              <Database {...ico} />
            </div>
            {rail("schema", "Schema", ListTree)}
            {rail("history", "History", HistoryIcon)}
            {rail("saved", "Saved queries", Bookmark)}
            <SegThumb />
          </nav>
          {/* the sidebar stays mounted when hidden: its column goes to 0px and it slides under the edge (App.css) */}
          <div
            className={sideHidden ? "panel no-side" : "panel"}
            data-drag={liveSide ? "" : undefined}
            data-moving={sideMoving ? "" : undefined}
            style={{ gridTemplateColumns: `${sideHidden ? 0 : sideWidth}px minmax(0, 1fr)`, "--side-w": `${sideWidth}px` } as React.CSSProperties}
          >
            <Sidebar view={side} onResizeStart={startSideResize} />
            <main className="work">
              <TabsBar />
              <LinkBar />
              <ConnWork />
              <ConsoleHistory />
            </main>
          </div>
        </>
      )}
      <Modals />
      {toast && (
        // the pointer on it holds it, so its button can be reached
        // biome-ignore lint/a11y/noNoninteractiveElementInteractions: hover only pauses the toast's timer; nothing happens on it
        <div className={toastAction ? "toast toast--act" : "toast"} role="status" onMouseEnter={() => useStore.getState().holdToast(true)} onMouseLeave={() => useStore.getState().holdToast(false)}>
          {toastAction ? <span className="toast-msg">{toast}</span> : toast}
          {toastAction && (
            <button
              type="button"
              className="toast-act"
              onClick={() => {
                toastAction.run();
                // the toast goes with the click; the pointer leaves with it, so the hold does too
                useStore.setState({ toast: null, toastAction: null });
                useStore.getState().holdToast(false);
              }}
            >
              <FolderOpen {...ico} />
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

import "./SettingsModal.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useStore, type SettingsSection } from "../store";
import type { Conn } from "../types";
import { COPY } from "../lib/platform";
import { Dialog } from "./Dialog";
import { CircleArrowDown, Lock, Package, Settings2, ShieldCheck, SquareTerminal, Terminal, Type, X, ico } from "./Icon";
import { ConnQueriesPane, ConnSecurityPane } from "./settings/ConnPanes";
import { AppearancePane } from "./settings/AppearancePane";
import { QueriesPane } from "./settings/QueriesPane";
import { ConsolePane } from "./settings/ConsolePane";
import { SecurityPane } from "./settings/SecurityPane";
import { DataPane } from "./settings/DataPane";
import { DriversPane } from "./settings/DriversPane";
import { UpdatesPane } from "./settings/UpdatesPane";
import { SegThumb } from "./SegThumb";
import { followHeight } from "../lib/motion";

// ---------- Settings ----------
// The shell (nav, head, Escape) and the PANES table; each pane is its own file in ./settings.

/** A section of Settings: its nav row and its pane; conn: the open connection's own, shown only from its tab */
type Pane = { key: SettingsSection; label: string; icon: typeof Type } & ({ conn: true; Pane: (p: { conn: Conn }) => ReactNode } | { conn?: false; Pane: () => ReactNode });

const PANES: Pane[] = [
  { key: "conn-security", label: "Security", icon: ShieldCheck, conn: true, Pane: ConnSecurityPane },
  { key: "conn-queries", label: "Queries", icon: Terminal, conn: true, Pane: ConnQueriesPane },
  { key: "appearance", label: "Appearance", icon: Type, Pane: AppearancePane },
  { key: "queries", label: "Queries", icon: Terminal, Pane: QueriesPane },
  { key: "console", label: "Console history", icon: SquareTerminal, Pane: ConsolePane },
  { key: "security", label: "Security", icon: ShieldCheck, Pane: SecurityPane },
  { key: "data", label: COPY.dataNav, icon: Lock, Pane: DataPane },
  { key: "drivers", label: "Drivers", icon: Package, Pane: DriversPane },
  { key: "updates", label: "Updates", icon: CircleArrowDown, Pane: UpdatesPane },
];

// Opened from a connection tab, Settings starts with that connection's own settings, in a group above the app-wide
// ones (Global). Opened from Home there is no connection: only Global shows, without its heading.
export function SettingsModal({ section: initial, onClose }: { section?: SettingsSection; onClose: () => void }) {
  const conn = useStore((s) => (s.view === "conn" && s.currentId ? s.conns.find((c) => c.id === s.currentId) : undefined));
  const [section, setSection] = useState<SettingsSection>(initial ?? (conn ? "conn-security" : "appearance"));
  // the dialog eases to a new height when a pane, or what shows in it, needs more or less room
  const boxRef = useRef<HTMLDivElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  useEffect(() => (boxRef.current && bodyRef.current ? followHeight(boxRef.current, bodyRef.current) : undefined), []);
  const navItem = (p: Pane) => (
    <li key={p.key}>
      <button type="button" aria-current={section === p.key} onClick={() => setSection(p.key)}>
        <p.icon {...ico} />
        {p.label}
      </button>
    </li>
  );
  // a connection's section with no connection open (Settings opened from Home) falls back to Appearance
  const pane = PANES.find((p) => p.key === section && (!p.conn || conn)) ?? PANES.find((p) => p.key === "appearance")!;
  // The head: a tinted tile and the title, close at the right. No sub line: the nav's Connection group
  // names the connection
  const head = (
    <div className="sh-head">
      <span className="sh-tile">
        <Settings2 {...ico} />
      </span>
      <div className="sh-title">
        <h2 id="set-t">Settings</h2>
      </div>
      <button type="button" className="icon-btn sh-close" aria-label="Close" title="Close  Esc" onClick={onClose}>
        <X {...ico} />
      </button>
    </div>
  );
  return (
    <Dialog className="wide set-dlg" labelledBy="set-t" head={head} onClose={onClose} boxRef={boxRef}>
      <div ref={bodyRef} className="vars settings">
        <ul>
          {conn && (
            <li className="group">
              <span>Connection</span>
              <span className="cx-h-note">{conn.name}</span>
            </li>
          )}
          {conn && PANES.filter((p) => p.conn).map(navItem)}
          {conn && <li className="group">Global</li>}
          {PANES.filter((p) => !p.conn).map(navItem)}
          <SegThumb />
        </ul>
        {pane.conn ? conn && <pane.Pane key={conn.id} conn={conn} /> : <pane.Pane />}
      </div>
    </Dialog>
  );
}

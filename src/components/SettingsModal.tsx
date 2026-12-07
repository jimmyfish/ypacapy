import "./SettingsModal.css";
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";
import { useStore, type SettingsSection } from "../store";
import { DEFAULT_ROW_LIMIT } from "../lib/connDefaults";
import { api, errText } from "../lib/api";
import { highlightInline } from "../lib/sql";
import { systemFonts } from "../lib/fonts";
import { BUILTIN, DEFAULT_SCHEME, FAMILIES, SCHEMES, schemeSwatch, type BuiltinId } from "../lib/themes";
import { DEFAULT_LEVEL, type Conn, type Settings } from "../types";
import { Select } from "./Select";
import { LevelSelect } from "./LevelPicker";
import { ago, when } from "../lib/time";
import { useUpdates } from "../updates";
import { RELEASES_URL, mb, releaseDate } from "../lib/updater";
import { DEV_BUILD } from "../build";
import { useLowerLevel, type PassKind } from "./AuthDialog";
import { Dialog } from "./Dialog";
import { NumField, digits, inRange, useNumDraft } from "./NumField";
import { Onsen } from "./Onsen";
import { heartbeatOn } from "../lib/heartbeat";
import { COPY } from "../lib/platform";
import { CONSOLE_KEEP, validKeep } from "../lib/consoleLog";
import { Info, SquareTerminal, CircleArrowDown, CircleCheck, ExternalLink, FolderOpen, LoaderCircle, Lock, ShieldCheck, Terminal, TriangleAlert, Type, ico, RefreshCw } from "./Icon";
import { SetItem, WARNINGS, useProtectLock } from "./ConnFields";
import { ConnOptions } from "./ConnOptions";
import { optionsOf, savedOptions, type ConnOptions as ConnOptionsT } from "../lib/connDraft";

// ---------- Settings ----------

const UI_FONTS = ["SF Pro", "Helvetica Neue", "Avenir Next", "Inter", "Georgia"];
const MONO_FONTS = ["SF Mono", "Menlo", "Monaco", "Courier New", "JetBrains Mono"];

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
  { key: "updates", label: "Updates", icon: CircleArrowDown, Pane: UpdatesPane },
];

// Opened from a connection tab, Settings starts with that connection's own settings, in a group above the app-wide
// ones (Global). Opened from Home there is no connection: only Global shows, without its heading.
export function SettingsModal({ section: initial, onClose }: { section?: SettingsSection; onClose: () => void }) {
  const conn = useStore((s) => (s.view === "conn" && s.currentId ? s.conns.find((c) => c.id === s.currentId) : undefined));
  const [section, setSection] = useState<SettingsSection>(initial ?? (conn ? "conn-security" : "appearance"));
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
  return (
    <Dialog className="wide" label="Settings" head={<h2>Settings</h2>} onClose={onClose}>
      <div className="vars settings">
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
        </ul>
        {pane.conn ? conn && <pane.Pane key={conn.id} conn={conn} /> : <pane.Pane />}
      </div>
    </Dialog>
  );
}

/** Settings › Connection: saves the open connection as its fields change, one save after another. */
function useConnSave(id: string) {
  const chain = useRef(Promise.resolve());
  const [err, setErr] = useState("");
  /** reconnect: a live session reconnects once it's saved, to pick the change up */
  const save = (patch: Partial<Conn>, opts: { reconnect?: boolean; failed?: () => void } = {}) => {
    chain.current = chain.current.then(async () => {
      const st = useStore.getState();
      const cur = st.conns.find((c) => c.id === id);
      if (!cur) return;
      try {
        // null keeps the keychain password as it is
        await st.saveConn({ ...cur, ...patch }, null, { reconnect: opts.reconnect });
        setErr("");
      } catch (e) {
        setErr(errText(e));
        opts.failed?.();
      }
    });
  };
  return [save, err] as const;
}

/** Settings › Connection: the Options rows of the open connection, saved as they change. A number saves once typing
 *  pauses (and when the pane closes); a save that fails (Strict still locked) puts back what is saved. */
function useConnOptions(conn: Conn) {
  const [save, err] = useConnSave(conn.id);
  const [opts, setOpts] = useState(() => optionsOf(conn, conn.engine, conn.level));
  const now = useRef(opts);
  // what was sent last: a save sends what changed since
  const sent = useRef(opts);
  const send = useRef(() => {});
  send.current = () => {
    const next = now.current;
    const was = savedOptions(sent.current, conn.engine);
    const is = savedOptions(next, conn.engine);
    const patch = Object.fromEntries(Object.entries(is).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(was[k as keyof Conn]))) as Partial<Conn>;
    if (!Object.keys(patch).length) return;
    sent.current = next;
    // the heartbeat and the consistency are read when the connection opens: a live one reconnects to pick them up
    save(patch, { reconnect: "heartbeat" in patch || "consistency" in patch, failed: revert });
  };
  const revert = () => {
    const c = useStore.getState().conns.find((x) => x.id === conn.id);
    if (!c) return;
    const o = optionsOf(c, c.engine, c.level);
    now.current = sent.current = o;
    setOpts(o);
  };
  const typing = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(
    () => () => {
      clearTimeout(typing.current);
      send.current();
    },
    [],
  );
  const onChange = (patch: Partial<ConnOptionsT>) => {
    now.current = { ...now.current, ...patch };
    setOpts(now.current);
    clearTimeout(typing.current);
    if ("rowLimit" in patch || "statementTimeout" in patch) typing.current = setTimeout(() => send.current(), 500);
    else send.current();
  };
  return { opts, onChange, err };
}

/** Settings › Connection › Security (the level, what it asks about, the SQL warnings) or Queries (the values that
 *  follow Global › Queries while empty). */
function ConnPane({ conn, part }: { conn: Conn; part: "security" | "queries" }) {
  const { opts, onChange, err } = useConnOptions(conn);
  return (
    <div className="set-pane conn-pane">
      <ConnOptions
        id="cn"
        engine={conn.engine}
        conn={conn}
        value={opts}
        onChange={onChange}
        part={part}
        title={
          part === "security" ? (
            <>
              Security <span className="cx-h-note">{conn.name} only</span>
            </>
          ) : (
            <>
              Queries <span className="cx-h-note">{conn.name} only · empty uses Global</span>
            </>
          )
        }
      />
      {err && (
        <p className="help err" role="alert">
          {err}
        </p>
      )}
    </div>
  );
}

/** Settings › Connection › Security; a Strict connection stays open for lowering only while this pane is open */
function ConnSecurityPane({ conn }: { conn: Conn }) {
  useProtectLock();
  return <ConnPane conn={conn} part="security" />;
}

/** Settings › Connection › Queries */
function ConnQueriesPane({ conn }: { conn: Conn }) {
  return <ConnPane conn={conn} part="queries" />;
}

function SchemeRow(p: { id: string; label: string; value: string; onChange: (id: string) => void }) {
  const [bg, ...dots] = schemeSwatch(p.value);
  return (
    <SetItem label={p.label} htmlFor={p.id}>
      <span className="scheme-dots" aria-hidden="true" style={{ background: bg }}>
        {dots.map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </span>
      <Select id={p.id} className="field set-scheme" value={p.value} onChange={(e) => p.onChange(e.target.value)}>
        <optgroup label="ypacapy">
          {(Object.keys(BUILTIN) as BuiltinId[]).map((id) => (
            <option key={id} value={id}>
              {BUILTIN[id].name}
            </option>
          ))}
        </optgroup>
        {FAMILIES.map((f) => (
          <optgroup key={f} label={f}>
            {SCHEMES.filter((s) => s.family === f).map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </optgroup>
        ))}
      </Select>
    </SetItem>
  );
}

function FontRow(p: { id: string; label: string; placeholder: string; fonts: string[]; font?: string; size: number; sizes: number[]; onFont: (v: string | undefined) => void; onSize: (n: number) => void }) {
  return (
    <SetItem label={p.label} htmlFor={p.id}>
      <input
        id={p.id}
        className="field set-font"
        list={`${p.id}-list`}
        placeholder={p.placeholder}
        spellCheck={false}
        value={p.font ?? ""}
        onChange={(e) => p.onFont(e.target.value.trim() ? e.target.value : undefined)}
      />
      <datalist id={`${p.id}-list`}>
        {p.fonts.map((f) => (
          <option key={f} value={f} />
        ))}
      </datalist>
      <Select className="field set-size" aria-label={`${p.label} size`} value={p.size} onChange={(e) => p.onSize(Number(e.target.value))}>
        {p.sizes.map((n) => (
          <option key={n} value={n}>
            {n}
          </option>
        ))}
      </Select>
    </SetItem>
  );
}

function AppearancePane() {
  const settings = useStore((s) => s.settings);
  const set = useStore((s) => s.setSettings);
  const theme = settings.theme ?? "auto";
  const [fonts, setFonts] = useState({ all: UI_FONTS, mono: MONO_FONTS });
  useEffect(() => {
    let live = true;
    void systemFonts().then((f) => {
      if (live && f.all.length) setFonts({ all: f.all, mono: f.mono.length ? f.mono : MONO_FONTS });
    });
    return () => {
      live = false;
    };
  }, []);
  const size = (def: number, key: keyof Settings) => (n: number) => void set({ [key]: n === def ? undefined : n });
  return (
    <div className="set-pane">
      <h3>Appearance</h3>
      <div className="set-list">
        <SetItem label="Theme">
          <div className="seg seg--lg" role="group" aria-label="Theme">
            {(["auto", "light", "dark"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={theme === t} onClick={() => void set({ theme: t === "auto" ? undefined : t })}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
          </div>
        </SetItem>
        {theme === "auto" ? (
          <>
            <SchemeRow id="set-scheme-light" label="Light theme" value={settings.lightScheme ?? DEFAULT_SCHEME.light} onChange={(lightScheme) => void set({ lightScheme })} />
            <SchemeRow id="set-scheme-dark" label="Dark theme" value={settings.darkScheme ?? DEFAULT_SCHEME.dark} onChange={(darkScheme) => void set({ darkScheme })} />
          </>
        ) : (
          <SchemeRow
            id="set-scheme"
            label="Color scheme"
            value={(theme === "dark" ? settings.darkScheme : settings.lightScheme) ?? DEFAULT_SCHEME[theme]}
            onChange={(v) => void set(theme === "dark" ? { darkScheme: v } : { lightScheme: v })}
          />
        )}
        <SetItem label="Compact mode" htmlFor="set-compact">
          <input id="set-compact" className="switch" type="checkbox" role="switch" checked={settings.compact === true} onChange={(e) => void set({ compact: e.target.checked || undefined })} />
        </SetItem>
        <FontRow id="set-ui-font" label="Interface font" placeholder="System default" fonts={fonts.all} font={settings.fontUi} size={settings.fontSizeUi ?? 14} sizes={[12, 13, 14, 15, 16]} onFont={(fontUi) => void set({ fontUi })} onSize={size(14, "fontSizeUi")} />
        <FontRow id="set-table-font" label="Table font" placeholder="System monospace" fonts={fonts.all} font={settings.fontTable} size={settings.fontSizeTable ?? 13} sizes={[11, 12, 13, 14, 15, 16]} onFont={(fontTable) => void set({ fontTable })} onSize={size(13, "fontSizeTable")} />
        <FontRow id="set-console-font" label="Editor font" placeholder="System monospace" fonts={fonts.mono} font={settings.fontMono} size={settings.fontSizeCode ?? 13} sizes={[11, 12, 13, 14, 15, 16, 18]} onFont={(fontMono) => void set({ fontMono })} onSize={size(13, "fontSizeCode")} />
        <div className="set-sample" aria-label="Sample">
          <span className="set-sample-ui">
            Refunds by customer <span className="muted">Saved queries / Reports</span>
          </span>
          <code dangerouslySetInnerHTML={{ __html: highlightInline("select c.email, count(*) from orders") }} />
          <code style={{ fontFamily: "var(--font-table)", fontSize: "var(--text-table)" }}>10482   4,820.00   2026-11-14 09:41:07+07</code>
        </div>
      </div>
      <button
        type="button"
        className="link set-reset"
        onClick={() =>
          void set({ theme: undefined, lightScheme: undefined, darkScheme: undefined, compact: undefined, fontUi: undefined, fontTable: undefined, fontMono: undefined, fontSizeUi: undefined, fontSizeTable: undefined, fontSizeCode: undefined })
        }
      >
        Reset to defaults
      </button>
    </div>
  );
}

function QueriesPane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  return (
    <div className="set-pane">
      <h3>Queries</h3>
      <div className="set-list">
        <SetItem label="Row limit" desc="Added to a select that has no limit of its own" htmlFor="set-limit">
          <NumField id="set-limit" value={s.rowLimit ?? DEFAULT_ROW_LIMIT} unit="rows" clean={digits} accept={inRange(1, 100000)} onCommit={(n) => void set({ rowLimit: n === DEFAULT_ROW_LIMIT ? undefined : n })} />
        </SetItem>
        <SetItem label="Statement timeout" htmlFor="set-timeout" desc="0 lets a statement run as long as it takes">
          <NumField id="set-timeout" value={s.statementTimeout ?? 30} unit="s" clean={digits} accept={inRange(0, 86400)} onCommit={(n) => void set({ statementTimeout: n === 30 ? undefined : n })} />
        </SetItem>
        <SetItem label="Keep query history" htmlFor="set-hist">
          <input id="set-hist" className="switch" type="checkbox" role="switch" checked={s.keepHistory !== false} onChange={(e) => void set({ keepHistory: e.target.checked ? undefined : false })} />
        </SetItem>
        <SetItem label="Connection heartbeat" desc="Keeps idle connections open, for servers that drop them" htmlFor="set-beat">
          <input id="set-beat" className="switch" type="checkbox" role="switch" checked={heartbeatOn(s)} onChange={(e) => void set({ heartbeat: e.target.checked ? undefined : false })} />
        </SetItem>
        {heartbeatOn(s) && (
          <SetItem label="Every" desc="Below the server idle timeout" htmlFor="set-beat-every" sub>
            <NumField id="set-beat-every" value={s.heartbeatEvery ?? 30} unit="s" clean={digits} accept={inRange(5, 3600)} onCommit={(n) => void set({ heartbeatEvery: n === 30 ? undefined : n })} />
          </SetItem>
        )}
      </div>
    </div>
  );
}

// Settings > Console history: how many statements each connection keeps, and whether rows open one at a time (an
// accordion) or as many as you like. The log lives in memory only, so quitting clears it whatever the number says.
const KEEP_RE = /^(-1|0|[1-9]\d*)$/;
function ConsolePane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  const saved = s.consoleKeep !== undefined && validKeep(s.consoleKeep) ? s.consoleKeep : CONSOLE_KEEP;
  const keep = useNumDraft(saved);
  const t = keep.text.trim();
  const ok = KEEP_RE.test(t);
  const one = s.consoleOpenRows === "one";
  const keepDesc = !ok
    ? "Use -1, 0 or a whole number above 0"
    : t === "0"
      ? "Per connection. 0 keeps none, so nothing is logged"
      : t === "-1"
        ? "Per connection. -1 keeps all of them, until ypacapy quits"
        : "Per connection. -1 keeps all of them, 0 keeps none";
  return (
    <div className="set-pane">
      <h3>Console history</h3>
      <div className="set-list">
        <SetItem label="Statements to keep" desc={keepDesc} htmlFor="set-ch-keep">
          {/* a value that is not -1, 0 or above 0 is refused: the field turns red and the last good number stays */}
          <NumField
            id="set-ch-keep"
            className="field set-num"
            value={saved}
            draft={keep}
            accept={(x) => KEEP_RE.test(x.trim())}
            invalid
            onCommit={(n) => void set({ consoleKeep: n === CONSOLE_KEEP ? undefined : n })}
          />
        </SetItem>
        <SetItem label="Open rows" desc={one ? "Opening a row closes the one that's open" : "Open as many as you like; Collapse all closes them"}>
          <div className="seg seg--lg" role="group" aria-label="Open rows">
            <button type="button" aria-pressed={one} onClick={() => void set({ consoleOpenRows: "one" })}>
              One at a time
            </button>
            <button type="button" aria-pressed={!one} onClick={() => void set({ consoleOpenRows: undefined })}>
              Many at once
            </button>
          </div>
        </SetItem>
      </div>
      <p className="set-note">
        <Info {...ico} />
        <span>Console history lives in memory only. Quitting ypacapy always clears it, whatever you keep here.</span>
      </p>
    </div>
  );
}

function SecurityPane() {
  const s = useStore((st) => st.settings);
  const set = useStore((st) => st.setSettings);
  const passSet = useStore((st) => st.pass.set);
  const level = s.defaultLevel ?? DEFAULT_LEVEL;
  // lowering the default from Strict asks for the passphrase, as lowering a connection does
  const lower = useLowerLevel();

  return (
    <div className="set-pane">
      <h3>Security</h3>
      <p className="pane-note">
        The passphrase is one for the whole app. Each connection keeps its own security level (None, Low or Strict) and the statements it asks about, set in its
        Options or the tabs bar. The warnings here hold for every SQL connection that does not set its own.
      </p>
      <div className="set-list">
        <SetItem label="Default security level for new connections" desc="Existing connections keep their own" htmlFor="sec-level">
          <LevelSelect
            id="sec-level"
            value={level}
            passHint="Set a passphrase below first"
            onChange={(v) => (level === "strict" && v !== "strict" && passSet ? lower({ defaults: true, to: v, submit: (a) => set({ defaultLevel: v }, a) }) : void set({ defaultLevel: v }))}
          />
        </SetItem>
      </div>
      <PassphraseManager />
      <h3 className="cx-h">
        Warnings <span className="cx-h-note">For every connection that does not set its own</span>
      </h3>
      <div className="set-list">
        {WARNINGS.map(([k, key, label, desc]) => (
          <SetItem key={k} label={label} desc={desc} htmlFor={`sec-warn-${k}`}>
            <input id={`sec-warn-${k}`} className="switch" type="checkbox" role="switch" checked={s[key] !== false} onChange={(e) => void set({ [key]: e.target.checked ? undefined : false })} />
          </SetItem>
        ))}
      </div>
    </div>
  );
}

/** The passphrase, one for the whole app: set, change, disable, or reset with macOS authentication. Managed only here. */
function PassphraseManager() {
  const s = useStore((st) => st.settings);
  const pass = useStore((st) => st.pass);
  const set = useStore((st) => st.setSettings);
  // each opens over Settings; once it worked, the store and the passphrase's state are read again
  const openPass = (kind: PassKind) =>
    useStore.getState().pushModal({
      kind: "passphrase",
      pass: kind,
      onDone: async (k) => {
        if (k === "reset") await set({ passphraseResetAt: Date.now() });
        if (k === "disable") {
          // the backend turned every connection's protection off
          await set({ passphraseResetAt: undefined });
          await useStore.getState().refreshConns();
        }
        await refreshPass();
      },
    });
  const refreshPass = async () => useStore.setState({ pass: await api.passphraseStatus() });
  // only macOS can reset a forgotten passphrase in the app; elsewhere the row says where to remove it instead
  const canReset = pass.resetAvailable || !COPY.forgotNote;

  return (
    <>
      <div className="set-list">
        <div className="set-item set-item--pass">
          <div className="set-text">
            <span className="set-label">Passphrase</span>
            <span className="desc">
              {pass.set ? `Set, in ${COPY.store}` : "Not set. With one, the statements you pick ask for it before they run"}
              {/* a reset cannot be prevented (the Mac's owner can always do it), so it is never silent */}
              {pass.set && canReset && s.passphraseResetAt && <span className="pass-reset"> Reset with Touch ID or your login password {when(s.passphraseResetAt)}.</span>}
            </span>
            {pass.set &&
              (canReset ? (
                <button type="button" className="pass-forgot" onClick={() => openPass("reset")}>
                  Forgot passphrase?
                </button>
              ) : (
                <span className="pass-forgot-note" title={COPY.forgotNoteTitle ?? undefined}>
                  {COPY.forgotNote}
                </span>
              ))}
          </div>
          {pass.set ? (
            <div className="set-ctl" data-pass="set">
              <button type="button" className="btn" onClick={() => openPass("change")}>
                Change passphrase
              </button>
              <button type="button" className="btn btn--danger" onClick={() => openPass("disable")}>
                Disable passphrase
              </button>
            </div>
          ) : (
            <div className="set-ctl" data-pass="none">
              <button type="button" className="btn" onClick={() => openPass("new")}>
                Set passphrase
              </button>
            </div>
          )}
        </div>
      </div>
    </>
  );
}

const releaseLink = (label: string) => (
  <button type="button" className="upd-link" onClick={() => void openUrl(RELEASES_URL)}>
    {label}
    <ExternalLink {...ico} />
  </button>
);

/**
 * Settings > Updates (voidHTTP's UpdatesPane), drawn as an onsen (preview .hallmark/preview/settings.html, Updates):
 * the capy soaking in the middle as in About, the version under it, the updater's state as a pill, one line of detail,
 * the action below. Then the launch check and release notes. A dev build never checks, so an update never replaces it.
 */
function UpdatesPane() {
  const auto = useStore((s) => s.settings.autoUpdateCheck !== false);
  const setSettings = useStore((s) => s.setSettings);
  const u = useUpdates();
  const st = u.state;
  const checkAgain = (
    <button type="button" className="btn" disabled={st.kind === "checking"} onClick={() => void u.check()}>
      <RefreshCw {...ico} />
      Check again
    </button>
  );
  const spin = <LoaderCircle {...ico} className="ico upd-spin" />;

  let pill: [string, ReactNode, ReactNode];
  let sub: string;
  let action: ReactNode = checkAgain;
  let progress: number | undefined;
  if (DEV_BUILD) {
    pill = ["dev", null, "dev build"];
    sub = DEV_BUILD.branch ? `Branch ${DEV_BUILD.branch} · updates are off here` : "Updates are off here";
    action = releaseLink("Get the release");
  } else if (st.kind === "checking") {
    pill = ["busy", spin, "Checking"];
    sub = "Asking GitHub what's new…";
  } else if (st.kind === "current") {
    pill = ["ok", <CircleCheck {...ico} />, "Up to date"];
    sub = `Nothing newer out there.${u.checkedAt ? ` Checked ${ago(u.checkedAt)}.` : ""}`;
  } else if (st.kind === "available") {
    const date = releaseDate(st.date);
    pill = ["new", <CircleArrowDown {...ico} />, `${st.version} is out`];
    sub = date ? `Released ${date}. Grab it whenever.` : "Grab it whenever.";
    action = (
      <button type="button" className="btn btn--primary" onClick={() => void u.install()}>
        <CircleArrowDown {...ico} />
        Install update
      </button>
    );
  } else if (st.kind === "downloading") {
    const pct = st.total ? Math.floor((st.received / st.total) * 100) : undefined;
    pill = ["busy", spin, `Downloading ${st.version}${pct !== undefined ? ` · ${pct}%` : "…"}`];
    sub = `${st.total ? `${mb(st.received)} of ${mb(st.total)} MB` : `${mb(st.received)} MB`} · go on, keep working`;
    action = null;
    progress = pct ?? 0;
  } else if (st.kind === "installing") {
    pill = ["busy", spin, `Installing ${st.version}`];
    sub = "Downloaded, signature checks out";
    action = null;
    progress = 100;
  } else if (st.kind === "ready") {
    pill = ["ok", <CircleCheck {...ico} />, `${st.version} is in`];
    sub = "Restart ypacapy to commit it.";
    action = (
      <button type="button" className="btn btn--primary" onClick={() => void u.restart()}>
        <RefreshCw {...ico} />
        Restart now
      </button>
    );
  } else if (st.kind === "error") {
    const install = u.failed === "install";
    pill = ["bad", <TriangleAlert {...ico} />, install ? `Couldn't install ${u.target ?? "the update"}` : "Couldn't check for updates"];
    sub = st.message;
    if (install)
      action = (
        <button type="button" className="btn" onClick={() => void u.install()}>
          Try again
        </button>
      );
  } else {
    pill = ["", null, "Not checked yet"];
    sub = "Hit the button to take a look.";
  }

  return (
    <div className="set-pane">
      <h3>Updates</h3>
      <div className="upd-hero" aria-live="polite">
        {/* a click on the capy drops it back into the water, as in About */}
        <Onsen className="upd-onsen" />
        <div className="upd-hero-name">
          ypa<span>capy</span> <code>{DEV_BUILD?.describe || u.version}</code>
        </div>
        <span className={`upd-pill ${pill[0]}`}>
          {pill[1]}
          {pill[2]}
        </span>
        <p className="upd-hero-sub" title={sub}>
          {sub}
        </p>
        {progress !== undefined && <i className="upd-hero-prog" style={{ "--p": `${progress}%` } as CSSProperties} />}
        {action && <div className="upd-hero-ctl">{action}</div>}
      </div>
      <div className="set-list">
        <div className="set-item" aria-disabled={DEV_BUILD ? "true" : undefined}>
          <div className="set-text">
            <label htmlFor="set-auto-update">Check automatically</label>
            <span className="desc">{DEV_BUILD ? "Off in dev builds, so nothing overwrites this one" : "Peek for a new version every time Capy wakes up"}</span>
          </div>
          <div className="set-ctl">
            {DEV_BUILD ? (
              <input id="set-auto-update" className="switch" type="checkbox" role="switch" checked={false} disabled readOnly />
            ) : (
              <input
                id="set-auto-update"
                className="switch"
                type="checkbox"
                role="switch"
                checked={auto}
                onChange={(e) => void setSettings({ autoUpdateCheck: e.target.checked ? undefined : false })}
              />
            )}
          </div>
        </div>
        <SetItem label="Release notes" desc="What's new, version by version">
          {releaseLink("Open on GitHub")}
        </SetItem>
      </div>
    </div>
  );
}

function DataPane() {
  const [dir, setDir] = useState("");
  useEffect(() => {
    void api.configPath().then(setDir, () => {});
  }, []);
  const show = (p: string) => <span className="set-path">{p}</span>;
  return (
    <div className="set-pane">
      <h3>{COPY.dataNav}</h3>
      <div className="set-list">
        <SetItem label="Settings">{show(COPY.dataFile("settings.toml"))}</SetItem>
        <SetItem label="Connections" desc="No passwords">
          {show(COPY.dataFile("connections.toml"))}
        </SetItem>
        <SetItem label="History and saved queries">{show(COPY.dataFile("ypacapy.db"))}</SetItem>
        <SetItem label="Console history" desc="Cleared when ypacapy quits">
          Memory only
        </SetItem>
        <SetItem label="Passwords" desc={COPY.storeNote}>
          {COPY.storeValue}
        </SetItem>
        <SetItem label="Network">The databases you add, and GitHub for updates</SetItem>
      </div>
      <button type="button" className="btn" disabled={!dir} onClick={() => void revealItemInDir(dir).catch((e) => useStore.getState().showToast(errText(e)))}>
        <FolderOpen {...ico} />
        {COPY.reveal}
      </button>
    </div>
  );
}

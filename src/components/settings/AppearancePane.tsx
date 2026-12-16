import "./AppearancePane.css";
import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { useStore } from "../../store";
import { highlightInline } from "../../lib/dialect";
import { MONO_FALLBACK, UI_FALLBACK, stack, systemFonts } from "../../lib/fonts";
import { COPY } from "../../lib/platform";
import { BUILTIN, DEFAULT_SCHEME, SCHEMES, isDark, schemeInk, schemeSwatch, type BuiltinId } from "../../lib/themes";
import type { Settings } from "../../types";
import { SetItem } from "../ConnFields";
import { SearchPicker, type SearchLook } from "../Picker";
import { Hl, SetPicker, type PickItem } from "../SetPicker";
import { Check, ChevronDown, CodeXml, RotateCcw, Table2, Type, ico } from "../Icon";
import { SegThumb } from "../SegThumb";

/** Fallback suggestions when the system font list is unavailable (browser dev build). */
const UI_FONTS = ["SF Pro", "Helvetica Neue", "Avenir Next", "Inter", "Georgia"];
const MONO_FONTS = ["SF Mono", "Menlo", "Monaco", "Courier New", "JetBrains Mono"];
/** A font family as a CSS font-family value: the family quoted, then the generic fallback. */
const face = (f: string, mono: boolean) => `"${f.replace(/"/g, "")}", ${mono ? "monospace" : "sans-serif"}`;
/** What a font or size menu has highlighted, shown on the sample until the menu closes. A font of "" is the default. */
type Peek = { fontUi?: string; fontTable?: string; fontMono?: string; sizeUi?: number; sizeTable?: number; sizeCode?: number };

/** Every scheme the picker offers: the two built-ins first, then the others in their families' order */
type SchemeOpt = { id: string; name: string; family: string; dark: boolean };
const SCHEME_OPTS: SchemeOpt[] = [
  ...(Object.keys(BUILTIN) as BuiltinId[]).map((id) => ({ id, name: BUILTIN[id].name, family: "ypacapy", dark: BUILTIN[id].dark })),
  ...SCHEMES.map((s) => ({ id: s.id, name: s.name, family: s.family, dark: isDark(s) })),
];
const schemeOpt = (id: string) => SCHEME_OPTS.find((x) => x.id === id) ?? SCHEME_OPTS[0];

/** A scheme's chip: three lines of code in its own colours on its own background, as the editor would colour them */
function SchemeChip({ id }: { id: string }) {
  const [bg, green, yellow, blue, red] = schemeSwatch(id);
  const style = { "--sw-bg": bg, "--sw-fg": schemeInk(id), "--sw-1": green, "--sw-2": yellow, "--sw-3": blue, "--sw-4": red } as CSSProperties;
  return (
    <span className="scheme-chip" aria-hidden="true" style={style}>
      <span>
        <b className="k" />
        <b className="t" />
      </span>
      <span>
        <b className="t2" />
        <b className="s" />
      </span>
      <span>
        <b className="n" />
        <b className="e" />
      </span>
    </span>
  );
}

/** Searchable, grouped by family: a SearchPicker that keeps focus in its search and previews what it highlights */
const SCHEME_LOOK = (tone: "light" | "dark"): SearchLook => ({
  root: "ths",
  trigger: "field ths-trigger",
  pop: "menu ths-menu",
  popLabel: `Pick a ${tone} scheme`,
  find: "search",
  findText: "Search themes",
  list: "ths-list",
  listLabel: `${tone === "dark" ? "Dark" : "Light"} schemes`,
  head: "ths-group",
  empty: "ths-empty",
  emptyText: "No scheme matches",
});

/*
 * One colour scheme slot: a trigger and a searchable menu. The light slot lists light schemes, the
 * dark slot dark ones (a saved pick of the other tone stays listed). Type to filter by name or family, arrows move,
 * Enter or a click picks, Esc puts the saved one back. The highlighted scheme shows on the whole app until then
 * (themePeek); opening puts the highlight on the saved scheme and nothing previews until the highlight moves.
 */
function SchemeRow(p: { id: string; slot: "light" | "dark"; label: string; desc: string; value: string; onChange: (id: string) => void }) {
  const setPeek = useStore((s) => s.setThemePeek);
  const pool = SCHEME_OPTS.filter((x) => x.dark === (p.slot === "dark") || x.id === p.value);
  return (
    <SetItem label={p.label} desc={p.desc} htmlFor={p.id}>
      <SchemeChip id={p.value} />
      <SearchPicker
        id={p.id}
        options={pool}
        value={p.value}
        keyOf={(x) => x.id}
        groupOf={(x) => x.family}
        // every word must hit the name or the family: "mono", "gruv", "pro spec"
        matches={(x, q) => q.split(/\s+/).every((w) => `${x.name} ${x.family}`.toLowerCase().includes(w))}
        onPick={(x) => p.onChange(x.id)}
        onHighlight={setPeek}
        look={SCHEME_LOOK(p.slot === "dark" ? "dark" : "light")}
        nav="highlight"
        field={
          <>
            <span className="name">{schemeOpt(p.value).name}</span>
            <ChevronDown {...ico} />
          </>
        }
        renderOption={(x, { current, query }) => (
          <>
            {current ? <Check {...ico} /> : <span className="tick-gap" />}
            <SchemeChip id={x.id} />
            <span className="name">
              <Hl name={x.name} q={query} />
            </span>
          </>
        )}
      />
    </SetItem>
  );
}

/*
 * One font row: a font picker (a glyph, the family in its own face; search, the default first, the families
 * in their own faces, Use "…" for one the scan missed) and a size picker that marks the default. Both peek on the sample.
 */
function FontRow(p: {
  id: string;
  label: string;
  desc: string;
  placeholder: string;
  /** group heading over the installed families */
  heading: string;
  mono: boolean;
  lead: ReactNode;
  fonts: string[];
  font?: string;
  size: number;
  sizes: number[];
  defaultSize: number;
  onFont: (v: string | undefined) => void;
  onSize: (n: number) => void;
  /** the highlighted family, "" for the default, null when nothing is highlighted */
  onPeekFont: (v: string | null) => void;
  onPeekSize: (n: number | null) => void;
}) {
  // every word must hit the family; no search shows the default first. A family the scan missed can be typed in.
  const fontItems = (q: string): PickItem[] => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const rows: PickItem[] = words.length ? [] : [{ value: "", label: p.placeholder, group: "Default", unset: true }];
    for (const f of p.fonts) if (words.every((w) => f.toLowerCase().includes(w))) rows.push({ value: f, label: f, group: p.heading, style: { fontFamily: face(f, p.mono) } });
    const typed = q.trim();
    if (typed && !p.fonts.some((f) => f.toLowerCase() === typed.toLowerCase())) rows.push({ value: typed, label: typed, use: true });
    return rows;
  };
  return (
    <SetItem label={p.label} desc={p.desc} htmlFor={p.id}>
      <SetPicker
        id={p.id}
        label={p.label}
        className="set-font"
        menuClass="set-font-menu"
        lead={p.lead}
        face={
          p.font ? (
            <span className="name" style={{ fontFamily: face(p.font, p.mono) }}>
              {p.font}
            </span>
          ) : (
            <span className="name unset">{p.placeholder}</span>
          )
        }
        value={p.font ?? ""}
        items={fontItems}
        search="Search fonts"
        empty="No font matches"
        onPick={(v) => p.onFont(v.trim() ? v.trim() : undefined)}
        onPeek={p.onPeekFont}
      />
      <SetPicker
        id={`${p.id}-size`}
        label={`${p.label} size`}
        className="set-size"
        menuClass="set-size-menu"
        face={<span className="name">{p.size}</span>}
        value={String(p.size)}
        items={() => p.sizes.map((n) => ({ value: String(n), label: String(n), meta: n === p.defaultSize ? "default" : undefined }))}
        onPick={(v) => p.onSize(Number(v))}
        onPeek={(v) => p.onPeekSize(v === null ? null : Number(v))}
      />
    </SetItem>
  );
}

/** Settings › Appearance: theme and colour schemes, compact mode, the three fonts and their sizes */
export function AppearancePane() {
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
  const [peek, setPeek] = useState<Peek>({});
  const peekKey = <K extends keyof Peek>(k: K) => (v: Peek[K] | null) => setPeek((x) => ({ ...x, [k]: v ?? undefined }));
  // the highlighted font or size on a sample line; nothing highlighted leaves the line on the app's own
  const peekStyle = (font: string | undefined, fallback: string, size: number | undefined): CSSProperties => ({
    ...(font !== undefined && { fontFamily: stack(font, fallback) ?? fallback }),
    ...(size && { fontSize: `${size}px` }),
  });
  return (
    <div className="set-pane">
      <h3>Appearance</h3>
      <div className="set-list">
        <SetItem label="Theme" desc={`Auto follows ${COPY.here}'s appearance`}>
          {/* biome-ignore lint/a11y/useSemanticElements: .seg is a flex row of toggle buttons; a <fieldset> would add UA border, padding and min-width and break it */}
          <div className="seg seg--lg" role="group" aria-label="Theme">
            {(["auto", "light", "dark"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={theme === t} onClick={() => void set({ theme: t === "auto" ? undefined : t })}>
                {t[0].toUpperCase() + t.slice(1)}
              </button>
            ))}
            <SegThumb />
          </div>
        </SetItem>
        {theme === "auto" ? (
          <>
            <SchemeRow id="set-scheme-light" slot="light" label="Light theme" desc={`Used while ${COPY.here} is light`} value={settings.lightScheme ?? DEFAULT_SCHEME.light} onChange={(lightScheme) => void set({ lightScheme })} />
            <SchemeRow id="set-scheme-dark" slot="dark" label="Dark theme" desc={`Used while ${COPY.here} is dark`} value={settings.darkScheme ?? DEFAULT_SCHEME.dark} onChange={(darkScheme) => void set({ darkScheme })} />
          </>
        ) : (
          <SchemeRow
            id="set-scheme"
            slot={theme}
            label="Color scheme"
            desc={`Any ${theme} scheme`}
            value={(theme === "dark" ? settings.darkScheme : settings.lightScheme) ?? DEFAULT_SCHEME[theme]}
            onChange={(v) => void set(theme === "dark" ? { darkScheme: v } : { lightScheme: v })}
          />
        )}
        <SetItem label="Compact mode" desc="UI elements take up less screen space" htmlFor="set-compact">
          <input id="set-compact" className="switch" type="checkbox" role="switch" checked={settings.compact === true} aria-checked={settings.compact === true} onChange={(e) => void set({ compact: e.target.checked || undefined })} />
        </SetItem>
        <FontRow id="set-ui-font" label="Interface font" desc="Menus, tabs and dialogs" placeholder="System default" heading="Installed" mono={false} lead={<Type {...ico} />} fonts={fonts.all} font={settings.fontUi} size={settings.fontSizeUi ?? 14} sizes={[12, 13, 14, 15, 16]} defaultSize={14} onFont={(fontUi) => void set({ fontUi })} onSize={size(14, "fontSizeUi")} onPeekFont={peekKey("fontUi")} onPeekSize={peekKey("sizeUi")} />
        <FontRow id="set-table-font" label="Table font" desc="Result grids and row details" placeholder="System monospace" heading="Installed" mono lead={<Table2 {...ico} />} fonts={fonts.all} font={settings.fontTable} size={settings.fontSizeTable ?? 13} sizes={[11, 12, 13, 14, 15, 16]} defaultSize={13} onFont={(fontTable) => void set({ fontTable })} onSize={size(13, "fontSizeTable")} onPeekFont={peekKey("fontTable")} onPeekSize={peekKey("sizeTable")} />
        <FontRow id="set-console-font" label="Editor font" desc="The query editor and console" placeholder="System monospace" heading="Monospaced" mono lead={<CodeXml {...ico} />} fonts={fonts.mono} font={settings.fontMono} size={settings.fontSizeCode ?? 13} sizes={[11, 12, 13, 14, 15, 16, 18]} defaultSize={13} onFont={(fontMono) => void set({ fontMono })} onSize={size(13, "fontSizeCode")} onPeekFont={peekKey("fontMono")} onPeekSize={peekKey("sizeCode")} />
        {/* biome-ignore lint/a11y/useSemanticElements: a labelled font preview, not a form; a <fieldset> would add UA border and padding */}
        <div className="set-sample" role="group" aria-label="Sample">
          <span className="set-sample-ui" style={peekStyle(peek.fontUi, UI_FALLBACK, peek.sizeUi)}>
            Refunds by customer <span className="muted">Saved queries / Reports</span>
          </span>
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: highlightInline escapes its input, and the input here is a fixed SQL literal */}
          <code style={peekStyle(peek.fontMono, MONO_FALLBACK, peek.sizeCode)} dangerouslySetInnerHTML={{ __html: highlightInline("select c.email, count(*) from orders") }} />
          <code style={{ fontFamily: "var(--font-table)", fontSize: "var(--text-table)", ...peekStyle(peek.fontTable, MONO_FALLBACK, peek.sizeTable) }}>10482   4,820.00   2026-11-14 09:41:07+07</code>
        </div>
      </div>
      <button
        type="button"
        className="btn set-reset"
        onClick={() =>
          void set({ theme: undefined, lightScheme: undefined, darkScheme: undefined, compact: undefined, fontUi: undefined, fontTable: undefined, fontMono: undefined, fontSizeUi: undefined, fontSizeTable: undefined, fontSizeCode: undefined })
        }
      >
        <RotateCcw {...ico} />
        Reset to defaults
      </button>
    </div>
  );
}

/**
 * The ER diagram tab's dialogs (DiagramPane.tsx): the table picker before drawing, Export image, and the Mermaid or
 * DBML listing. Each closes on Esc and on a click outside it.
 */
import "./DiagramDialogs.css";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { save as saveDialog } from "@tauri-apps/plugin-dialog";
import { api, errText } from "../lib/api";
import { estimate } from "../lib/cells";
import { withLinked, type DiagramDetail, type DiagramLayout, type DiagramModel } from "../lib/diagram";
import { diagramSvg, svgToImage, toDbml, toMermaid, type DiagramPalette } from "../lib/diagramExport";
import { useStore } from "../store";
import type { DiagramTab } from "../types";
import { Copy, Download, FileCode, ImageIcon, Link, LoaderCircle, Network, Search, SearchX, Table2, icoC, ico } from "./Icon";
import { EmptyState, Obj, QueryChip } from "./EmptyState";
import { basename } from "../lib/platform";

/** The theme's colours as the canvas paints them, for the image export */
function palette(): DiagramPalette {
  const probe = document.createElement("span");
  document.body.append(probe);
  const css = (v: string) => {
    probe.style.color = `var(${v})`;
    return getComputedStyle(probe).color;
  };
  const p = { background: css("--color-paper-3"), box: css("--color-paper"), head: css("--color-paper-2"), border: css("--color-field-edge"), ink: css("--color-ink"), muted: css("--color-muted"), line: css("--color-muted"), pk: css("--color-warn"), fk: css("--color-link") };
  probe.remove();
  return p;
}

const blobBase64 = (b: Blob) =>
  new Promise<string>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(b);
  });
export const fileName = (path: string) => basename(path);

/** Esc closes a dialog of this pane (App's Modals only know the store's modal) */
function useEscape(close: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
}

/**
 * The table picker: the schema's tables as the tree has them (no extra read to open it), a filter, Select all and
 * Unselect all (the shown rows while filtering), Add linked tables (one read of the schema's keys, on demand).
 */
export function DiagramPicker({ tab, connId, allTables, loadingTree }: { tab: DiagramTab; connId: string; allTables: { name: string; estimate: number | null }[]; loadingTree: "loading" | "loaded" | "error" | undefined }) {
  const st = useStore.getState();
  const names = useMemo(() => allTables.map((t) => t.name), [allTables]);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(() => new Set(tab.tables.length ? tab.tables : (tab.preset ?? [])));
  const touched = useRef(false);
  // a table's diagram: its links arrive after the picker opens; they tick until the person ticks something
  useEffect(() => {
    if (!touched.current && tab.preset && !tab.tables.length) setTicked(new Set(tab.preset));
  }, [tab.preset, tab.tables.length]);
  const [q, setQ] = useState("");
  const shown = useMemo(() => {
    const f = q.trim().toLowerCase();
    return f ? allTables.filter((t) => t.name.toLowerCase().includes(f)) : allTables;
  }, [allTables, q]);
  const links = useRef<[string, string][] | null>(null);
  const [linking, setLinking] = useState(false);
  const [linkErr, setLinkErr] = useState<string | null>(null);
  const set = (next: Set<string>) => {
    touched.current = true;
    setTicked(next);
  };
  const cancel = useCallback(() => st.pickDiagramTables(tab.id, null), [st, tab.id]);
  useEscape(cancel);
  const addLinked = async () => {
    setLinkErr(null);
    if (!links.current) {
      setLinking(true);
      try {
        links.current = await api.schemaLinks(connId, tab.database, tab.schema);
      } catch (e) {
        setLinkErr(errText(e));
        return;
      } finally {
        setLinking(false);
      }
    }
    set(new Set(withLinked(names, [...ticked], links.current)));
  };
  const n = names.filter((x) => ticked.has(x)).length;
  const filtering = !!q.trim();
  const connName = useStore((s) => s.conns.find((c) => c.id === connId)?.name);
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && cancel()}>
      <div className="dialog auth ask ep-dlg" role="dialog" aria-modal="true" aria-labelledby="ep-title">
        <div className="auth-head">
          <span className="auth-badge">
            <Network {...ico} />
          </span>
          <div className="auth-head-text">
            <h2 id="ep-title">Tables to draw</h2>
            <p>
              Tables of <strong>{tab.schema}</strong>
              {connName ? ` on ${connName}` : ""}. Only the tables you pick are read from the catalog and drawn.
            </p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (n) st.pickDiagramTables(tab.id, names.filter((x) => ticked.has(x)));
          }}
        >
          <label className="auth-field ep-filter">
            <span className="auth-input ask-input">
              <Search {...ico} />
              <input className="field" type="search" placeholder="Filter tables" aria-label="Filter tables" autoComplete="off" spellCheck={false} value={q} autoFocus onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Escape" && q && (e.preventDefault(), e.stopPropagation(), setQ(""))} />
            </span>
          </label>
          <div className="ep-tools">
            <button type="button" className="ep-tool" onClick={() => set(new Set([...ticked, ...shown.map((t) => t.name)]))}>
              {filtering ? "Pick shown" : "Pick all"}
            </button>
            <button type="button" className="ep-tool" onClick={() => set(new Set([...ticked].filter((x) => !shown.some((t) => t.name === x))))}>
              {filtering ? "Clear shown" : "Clear all"}
            </button>
            <button type="button" className="ep-tool" disabled={!n} aria-busy={linking || undefined} title="Pick every table one foreign key away from a ticked one (reads the schema's foreign keys)" onClick={() => !linking && void addLinked()}>
              {linking ? <LoaderCircle {...icoC("spin")} /> : <Link {...ico} />}
              Add linked tables
            </button>
            <span className="ep-n" aria-live="polite">
              {n} of {names.length} picked
            </span>
          </div>
          {linkErr && <p className="help err">{linkErr}</p>}
          <div className="ep-list" role="group" aria-label={`Tables of ${tab.schema}`}>
            {loadingTree !== "loaded" && !allTables.length ? (
              <p className="ep-empty">{loadingTree === "error" ? `Could not read the tables of ${tab.schema}` : <>Reading the tables of {tab.schema}…</>}</p>
            ) : !allTables.length ? (
              <EmptyState
                size="sm"
                tone="empty"
                icon={Table2}
                title={
                  <>
                    <Obj>{tab.schema}</Obj> has no tables
                  </>
                }
              />
            ) : !shown.length ? (
              <EmptyState
                size="sm"
                tone="match"
                icon={SearchX}
                title={
                  <>
                    No table matches <QueryChip q={q.trim()} onClear={() => setQ("")} />
                  </>
                }
              />
            ) : (
              shown.map((t) => (
                <label key={t.name} className="ep-row">
                  <input
                    type="checkbox"
                    checked={ticked.has(t.name)}
                    onChange={(e) => {
                      const next = new Set(ticked);
                      if (e.target.checked) next.add(t.name);
                      else next.delete(t.name);
                      set(next);
                    }}
                  />
                  <Table2 {...icoC("ep-ico")} />
                  <span className="ep-name">{t.name}</span>
                  {t.estimate !== null && (
                    <span className="ep-est" title="Estimate from table statistics">
                      {estimate(t.estimate)}
                    </span>
                  )}
                </label>
              ))
            )}
          </div>
          <footer className="auth-actions">
            <button type="button" className="btn auth-btn" onClick={cancel}>
              Cancel
            </button>
            <button type="submit" className="btn auth-btn auth-btn--primary" disabled={!n}>
              <Network {...ico} />
              {n ? `Show diagram (${n})` : "Show diagram"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

/** Export image: PNG with the diagram's background or transparent; JPG has no transparency, so nothing to choose */
export function ImageDialog({ model, layout, detail, name, onClose }: { model: DiagramModel; layout: DiagramLayout; detail: DiagramDetail; name: string; onClose: () => void }) {
  const [fmt, setFmt] = useState<"png" | "jpg">("png");
  const [fill, setFill] = useState(true);
  const [busy, setBusy] = useState(false);
  useEscape(onClose);
  const n = model.tables.length;
  const go = async () => {
    const path = await saveDialog({ defaultPath: `${name}.${fmt}`, title: "Export diagram as image", filters: [{ name: fmt.toUpperCase(), extensions: [fmt] }] }).catch(() => null);
    if (!path) return;
    setBusy(true);
    try {
      const p = palette();
      const bg = fmt === "jpg" || fill ? p.background : null;
      const blob = await svgToImage(diagramSvg(model, layout, detail, p, !!bg), layout.width, layout.height, fmt, bg);
      await api.writeBinaryFile(path, await blobBase64(blob));
      onClose();
      useStore.getState().showToast(`Saved ${fileName(path)}`);
    } catch (e) {
      useStore.getState().showToast(errText(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog auth ask ei-dlg" role="dialog" aria-modal="true" aria-labelledby="ei-title">
        <div className="auth-head">
          <span className="auth-badge">
            <ImageIcon {...ico} />
          </span>
          <div className="auth-head-text">
            <h2 id="ei-title">Export image</h2>
            <p>
              The whole diagram as drawn: {n} {n === 1 ? "table" : "tables"}, {{ all: "all columns", keys: "key columns", none: "table names only" }[detail]}. Exported at twice its size so the text stays sharp.
            </p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy) void go();
          }}
        >
          <div className="ei-cards ei-format" role="radiogroup" aria-label="Format">
            {(
              [
                ["png", "Can be transparent"],
                ["jpg", "No transparency, always filled"],
              ] as const
            ).map(([f, note]) => (
              <button key={f} type="button" className="ei-card" role="radio" aria-checked={fmt === f} onClick={() => setFmt(f)}>
                <strong>{f.toUpperCase()}</strong>
                <small>{note}</small>
              </button>
            ))}
          </div>
          {fmt === "png" && (
            <fieldset className="ei-bgs">
              <legend>Background</legend>
              <div className="ei-cards">
                <label className="ei-card ei-swatch-card">
                  <input type="radio" name="ei-bg" checked={fill} onChange={() => setFill(true)} />
                  <span className="ei-swatch ei-swatch--fill" aria-hidden="true">
                    <span />
                    <span />
                  </span>
                  <span>Fill with the diagram's background</span>
                </label>
                <label className="ei-card ei-swatch-card">
                  <input type="radio" name="ei-bg" checked={!fill} onChange={() => setFill(false)} />
                  <span className="ei-swatch ei-swatch--none" aria-hidden="true">
                    <span />
                    <span />
                  </span>
                  <span>Transparent</span>
                </label>
              </div>
            </fieldset>
          )}
          <footer className="auth-actions">
            <button type="button" className="btn auth-btn" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn auth-btn auth-btn--primary" aria-busy={busy || undefined} autoFocus>
              {busy ? <LoaderCircle {...icoC("spin")} /> : <Download {...ico} />}
              Export {fmt.toUpperCase()}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

const CODE = {
  mermaid: { title: "Mermaid code", ext: "mmd", help: "Paste it where Mermaid renders: a Markdown file on GitHub or GitLab, Notion, or the Mermaid live editor. It lists every column of the tables drawn." },
  dbml: { title: "DBML for dbdiagram.io", ext: "dbml", help: "Paste it into the editor at dbdiagram.io (Capy never goes there or sends it anything). It lists every column of the tables drawn, their keys and references." },
} as const;

/**
 * The listing's colours: one line at a time, in the editor's SQL roles (tables, types, keywords, strings).
 * Copy and Save as file take the plain text, never these spans. The lines are numbered by CSS.
 */
function mermaidLine(l: string): ReactNode {
  let m: RegExpMatchArray | null;
  if (l === "erDiagram") return <span className="q-k">{l}</span>;
  if ((m = l.match(/^(\s*)(\S+) (\S+) (\S+) : (".*")$/)))
    return (
      <>
        {m[1]}
        <span className="q-tb">{m[2]}</span> <span className="q-f">{m[3]}</span> <span className="q-tb">{m[4]}</span> <span className="q-c mm-p">:</span> <span className="q-s">{m[5]}</span>
      </>
    );
  if ((m = l.match(/^(\s*)(\S+) \{$/)))
    return (
      <>
        {m[1]}
        <span className="q-tb">{m[2]}</span> {"{"}
      </>
    );
  if ((m = l.match(/^(\s*)(\S+) (\S+)((?: (?:PK|FK|UK))*)(.*)$/)))
    return (
      <>
        {m[1]}
        <span className="q-t">{m[2]}</span> {m[3]}
        {m[4]
          .split(" ")
          .filter(Boolean)
          .map((k, i) => (
            <span key={i}>
              {" "}
              <span className={`mm-key mm-key--${k.toLowerCase()}`}>{k}</span>
            </span>
          ))}
        {m[5] && <span className="q-s">{m[5]}</span>}
      </>
    );
  return l;
}
function dbmlLine(l: string): ReactNode {
  let m: RegExpMatchArray | null;
  if ((m = l.match(/^(\s*)(Table|Ref|indexes)\b(.*)$/))) {
    const rest = m[3].match(/^ ([^{:]+)(.*)$/);
    return (
      <>
        {m[1]}
        <span className="q-k">{m[2]}</span>
        {rest ? (
          <>
            {" "}
            <span className="q-tb">{rest[1]}</span>
            {rest[2]}
          </>
        ) : (
          m[3]
        )}
      </>
    );
  }
  if ((m = l.match(/^(\s+)(\S+) (\S+)( \[.*\])?$/)) && !l.trim().startsWith("("))
    return (
      <>
        {m[1]}
        {m[2]} <span className="q-t">{m[3]}</span>
        {m[4] && <span className="q-c mm-p">{m[4]}</span>}
      </>
    );
  return l;
}

/** Mermaid or DBML of the tables drawn: Copy, or Save as file */
export function CodeDialog({ kind, model, schema, name, onClose }: { kind: "mermaid" | "dbml"; model: DiagramModel; schema: string; name: string; onClose: () => void }) {
  const c = CODE[kind];
  const text = useMemo(() => (kind === "mermaid" ? toMermaid(model) : toDbml(model, schema)), [kind, model, schema]);
  useEscape(onClose);
  const st = useStore.getState();
  const saveFile = async () => {
    const path = await saveDialog({ defaultPath: `${name}.${c.ext}`, title: `Save ${c.title}`, filters: [{ name: c.title, extensions: [c.ext] }] }).catch(() => null);
    if (!path) return;
    try {
      await api.writeTextFile(path, text);
      st.showToast(`Saved ${fileName(path)}`);
    } catch (e) {
      st.showToast(errText(e));
    }
  };
  return (
    <div className="backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog auth ask ec-dlg" role="dialog" aria-modal="true" aria-labelledby="ec-title">
        <div className="auth-head">
          <span className="auth-badge">
            <FileCode {...ico} />
          </span>
          <div className="auth-head-text">
            <h2 id="ec-title">{c.title}</h2>
            <p>{c.help}</p>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void navigator.clipboard?.writeText(text).then(() => st.showToast(`Copied the ${kind === "mermaid" ? "Mermaid code" : "DBML"}`));
          }}
        >
          <div className="ask-what ec-card">
            <pre className="ec-code" tabIndex={0} aria-label="Code">
              {text.split("\n").map((l, i) => (
                <span key={i} className="l">
                  {(kind === "mermaid" ? mermaidLine : dbmlLine)(l)}
                </span>
              ))}
            </pre>
          </div>
          <footer className="ec-actions">
            <button type="button" className="btn auth-btn ask-alt" onClick={() => void saveFile()}>
              <Download {...ico} />
              Save as file…
            </button>
            <span className="grow" />
            <button type="button" className="btn auth-btn" onClick={onClose}>
              Close
            </button>
            <button type="submit" className="btn auth-btn auth-btn--primary" autoFocus>
              <Copy {...ico} />
              Copy
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
}

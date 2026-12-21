import "./CodeEditor.css";
import { Fragment, forwardRef, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { kindOf, type Kind } from "../lib/cells";
import { TYPE_ICON as SHARED_TYPE_ICON, type TypeIcon } from "../lib/typeIcons";
import { completeContext, suggest, type Ctx, type Item, type Source } from "../lib/complete";
import { sqlMistakes, type Mistake } from "../lib/lint";
import { INDENT, applyEdit, insertAt, shiftLines, toggleComment, wrapSelection, type Edit } from "../lib/textEdit";
import { Braces, CircleAlert, CircleDot, Clover, Eye, Folder, KeyRound, LoaderCircle, Play, Table2, Type, ico, icoC } from "./Icon";
import { isMod } from "../lib/platform";
import { placePopup } from "../lib/popup";
import { caps } from "../lib/caps";
import { myWire } from "../lib/sql";

/** Above this the colouring is skipped: plain text, still line-numbered. Autocomplete and the gutter's plays stop here too. */
export const HIGHLIGHT_LIMIT = 200 * 1024;
/** Above this the text isn't checked for mistakes: it runs on every keystroke */
const LINT_LIMIT = 100 * 1024;

/** where autocomplete reads names from, and how it asks for a table's columns */
export type Completer = Source & { load(schema: string, table: string): void };

interface Props {
  value: string;
  onChange: (v: string) => void;
  label: string;
  tools?: ReactNode;
  empty?: ReactNode;
  /** table and column names as you type; leave out for no autocomplete */
  complete?: Completer;
  /** the colouring: highlightSql, highlightMongo, highlightRedis, highlightJson, ... */
  highlight: (src: string, cur?: number) => string;
  /** the line-comment mark ⌘/ toggles ("--", "//", "#"); leave out and ⌘/ does nothing */
  comment?: string;
  /** after a failed run, where the server stopped (by: the engine's name), underlined; null or left out: none */
  spot?: Spot | null;
  /** a play beside the number on each statement's first line (the query console); leave out for a plain gutter */
  plays?: Plays;
}

export type Spot = { from: number; to: number; message: string; by: string };

/** spans: each statement's lines, 0-based (from: its first code line, where the play sits; to: its last). running:
 *  the play whose run is out (it turns); disabled: a run is out, every play is off; bandAll: Run all is hovered or
 *  running, so every statement is banded */
export type Plays = { spans: { from: number; to: number }[]; running: number | null; disabled: boolean; bandAll: boolean; onPlay: (i: number) => void };

const QUOTES = ["'", '"', "`"];

/** the shared type icons, but completions keep their own two: text for an objectId, and braces for an array (a
 *  ClickHouse Array(…) column), as the list has always drawn them */
const TYPE_ICON: Record<Kind, TypeIcon> = { ...SHARED_TYPE_ICON, oid: Type, arr: Braces };

function ItemIcon({ it }: { it: Item }) {
  if (it.kind === "value") return <CircleDot {...ico} />;
  if (it.kind === "table") return <Table2 {...ico} />;
  if (it.kind === "view") return <Eye {...ico} />;
  if (it.kind === "schema") return <Folder {...ico} />;
  if (it.primary) return <KeyRound {...icoC("pk")} />;
  const I = TYPE_ICON[kindOf(it.meta)];
  return <I {...ico} />;
}

/** the typed part of a name in bold */
function Marked({ name, word }: { name: string; word: string }) {
  const i = word ? name.toLowerCase().indexOf(word) : -1;
  if (i < 0) return <>{name}</>;
  return (
    <>
      {name.slice(0, i)}
      <b>{name.slice(i, i + word.length)}</b>
      {name.slice(i + word.length)}
    </>
  );
}

/** an underline: a mistake the catalog shows, or the spot the server named (never with a fix) */
type Mark = Mistake | ({ kind: "server"; fix: null } & Spot);
const quoted = (v: string) => `'${v.replace(/'/g, "''")}'`;
/** how long the tip takes to fade out (CodeEditor.css's ea-out) */
const TIP_OUT = 150;

function markKey(m: Mark): string {
  const base = `${m.kind}:${m.from}:${m.to}:${m.fix ?? ""}`;
  switch (m.kind) {
    case "keyword":
      return `${base}:${m.word}`;
    case "table":
      return `${base}:${m.word}:${m.schema}`;
    case "column":
      return `${base}:${m.word}:${m.table}`;
    case "enum":
      return `${base}:${m.value}:${m.type}`;
    case "server":
      return `${base}:${m.by}:${m.message}`;
  }
}

/** the server's spot over any mistake it overlaps, in text order; each cut at its line's end, and never empty */
function marksOf(value: string, bad: Mistake[], spot: Spot | null | undefined): Mark[] {
  const all: Mark[] = spot ? [...bad.filter((m) => m.to <= spot.from || spot.to <= m.from), { kind: "server", fix: null, ...spot }] : bad;
  const out: Mark[] = [];
  for (const m of [...all].sort((a, b) => a.from - b.from)) {
    const nl = value.indexOf("\n", m.from);
    const to = Math.min(m.to, nl < 0 ? value.length : nl);
    if (to > m.from && (!out.length || out[out.length - 1].to <= m.from)) out.push(to === m.to ? m : { ...m, to });
  }
  return out;
}

/** the engine as it names itself in the tips */
const says = (e: Source["engine"]) => caps(e).says ?? caps(e).name;

/** the coloured html with each mark's text in a red-underlined span (data-bad: where it starts). Each `.l` after
 *  the first is a line break; a mark never spans one */
function markMistakes(html: string, bad: Mark[]): string {
  if (!bad.length) return html;
  let out = "";
  let pos = 0;
  let i = 0;
  let inside = false;
  let first = true;
  for (const [tok] of html.matchAll(/<[^>]*>|&\w+;|[^<&]+/g)) {
    if (tok[0] === "<") {
      if (/^<span class="l[ "]/.test(tok)) {
        if (!first) pos++;
        first = false;
      }
      out += tok;
      continue;
    }
    // an entity is one character: cut before or after it, never inside
    const ent = tok[0] === "&";
    const len = ent ? 1 : tok.length;
    const piece = (x: number, y: number) => (ent ? (y > x ? tok : "") : tok.slice(x, y));
    let done = 0;
    for (let b = bad[i]; b; b = bad[i]) {
      const at = (inside ? b.to : b.from) - pos;
      if (inside ? at <= 0 || at > len : at < 0 || at >= len) break;
      out += piece(done, at) + (inside ? "</span>" : `<span class="q-err ea-bad" data-bad="${b.from}">`);
      done = at;
      if (inside) i++;
      inside = !inside;
    }
    out += piece(done, len);
    pos += len;
  }
  return out;
}

/** why a mark is underlined, in the tip */
function TipWhy({ m, engine }: { m: Mark; engine?: Source["engine"] }) {
  switch (m.kind) {
    case "keyword":
      return (
        <span>
          <code>{m.word}</code> isn't a SQL keyword.
        </span>
      );
    case "table":
      return (
        <span>
          <code>{m.word}</code> isn't a table in <code>{m.schema}</code>.
        </span>
      );
    case "column":
      return (
        <span>
          <code>{m.table}</code> has no column <code>{m.word}</code>.
        </span>
      );
    case "enum":
      return (
        <span>
          {/* MySQL and MariaDB don't refuse it in a WHERE: the comparison just finds no row */}
          {quoted(m.value)} isn't a value of <code>{m.type}</code>.{" "}
          {myWire(engine) ? "It won't match any row." : engine ? `${says(engine)} will refuse it.` : ""}
        </span>
      );
    case "server":
      return (
        <span>
          {m.by} stopped here: <code>{m.message}</code>.
        </span>
      );
  }
}

/**
 * A coloured, line-numbered <pre> under a transparent <textarea> in one grid cell,
 * so caret, selection, typing and undo stay native. The caret's line is marked.
 */
export const CodeEditor = forwardRef<HTMLTextAreaElement, Props>(function CodeEditor({ value, onChange, label, tools, empty, complete, highlight, comment, spot, plays }, ref) {
  const [line, setLine] = useState(0);
  const plain = value.length > HIGHLIGHT_LIMIT;

  // ---- the gutter's plays ----
  // They sit in a layer over the textarea (which covers the coloured layer, so nothing inside that could be clicked),
  // one line height apart: lines never wrap here. The lines a play would run get a band under the coloured layer.
  const gutter = plain ? undefined : plays;
  const [hot, setHot] = useState<number | null>(null);
  // a run started under the mouse turns the plays off, and a disabled button may never hear the mouse leave
  if (hot !== null && (!gutter || gutter.disabled)) setHot(null);
  const hasGutter = !!gutter;
  const lineCount = useMemo(() => (hasGutter ? value.split("\n").length : 0), [hasGutter, value]);
  // the caret's statement: its play in the accent
  const here = gutter ? gutter.spans.findIndex((s) => s.from <= line && line <= s.to) : -1;
  const banded = gutter ? (gutter.running ?? hot) : null;
  const bands = !gutter ? [] : gutter.bandAll ? gutter.spans : banded !== null && gutter.spans[banded] ? [gutter.spans[banded]] : [];
  // keywords, tables, columns and enum values the catalog doesn't have, and the server's spot: underlined, with a tip
  // at the caret or under the mouse
  const mistakes = useMemo(() => (complete && value.length <= LINT_LIMIT ? sqlMistakes(value, complete) : []), [value, complete]);
  // the word being typed at the caret isn't judged yet: `selec` on its way to `select` gets no red
  const [typing, setTyping] = useState(-1);
  // the same, for handlers that run before the next render
  const typingAt = useRef(-1);
  const bad = useMemo(() => (plain ? [] : marksOf(value, typing < 0 ? mistakes : mistakes.filter((m) => m.to !== typing), spot)), [value, mistakes, spot, plain, typing]);
  const html = useMemo(() => (plain ? "" : markMistakes(highlight(value, line), bad)), [value, line, plain, highlight, bad]);
  const input = useRef<HTMLTextAreaElement>(null);
  useImperativeHandle(ref, () => input.current!, []);

  // ---- the caret ----
  // WebKit draws a textarea's caret from the bottom of the line above on every line but the first, so with this
  // editor's line height it floats up into the gap. The native caret is hidden and this one is drawn instead, at
  // the same offset in the coloured layer (which holds the same text), the same height on every line.
  const pre = useRef<HTMLPreElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [caret, setCaret] = useState<{ x: number; y: number; h: number; n: number } | null>(null);
  const caretN = useRef(0);
  const placeCaret = () => {
    const el = input.current;
    const p = pre.current;
    const g = grid.current;
    if (!el || !p || !g || document.activeElement !== el || el.selectionStart !== el.selectionEnd) return setCaret(null);
    const before = el.value.slice(0, el.selectionStart);
    const row = before.split("\n").length - 1;
    let col = before.length - before.lastIndexOf("\n") - 1;
    const line = p.querySelectorAll<HTMLElement>(".l")[row];
    if (!line) return setCaret(null);
    const gr = g.getBoundingClientRect();
    const lr = line.getBoundingClientRect();
    const cs = getComputedStyle(line);
    const lh = parseFloat(cs.lineHeight) || lr.height;
    const h = Math.round(parseFloat(cs.fontSize) * 1.3);
    // the text node and offset the column falls in; at a line's start (or an empty line) the text's left edge
    let x = lr.left + parseFloat(cs.paddingLeft);
    const walk = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    for (let t = walk.nextNode() as Text | null; t; t = walk.nextNode() as Text | null) {
      if (col <= t.length) {
        const r = document.createRange();
        r.setStart(t, col);
        r.setEnd(t, col);
        const rect = r.getClientRects()[0] ?? r.getBoundingClientRect();
        if (rect && (rect.left || rect.top)) x = rect.left;
        break;
      }
      col -= t.length;
    }
    caretN.current++;
    setCaret({ x: x - gr.left, y: lr.top - gr.top + (lh - h) / 2, h, n: caretN.current });
  };
  const placeCaretRef = useRef(placeCaret);
  placeCaretRef.current = placeCaret;
  // a move restarts the blink; the coloured layer is drawn before this runs
  // biome-ignore lint/correctness/useExhaustiveDependencies: placed again only when the text or its coloured layer changes; placeCaret is a fresh closure each render and would rerun it every render
  useLayoutEffect(() => {
    if (document.activeElement === input.current) placeCaret();
  }, [value, html]);
  useEffect(() => {
    const on = () => document.activeElement === input.current && placeCaretRef.current();
    document.addEventListener("selectionchange", on);
    return () => document.removeEventListener("selectionchange", on);
  }, []);

  // ---- autocomplete ----
  const [ac, setAc] = useState<{ ctx: Ctx; sel: number } | null>(null);
  const menu = useRef<HTMLDivElement>(null);
  const quiet = useRef(false);
  const listId = useId();
  const sug = useMemo(() => (ac && complete ? suggest(ac.ctx, complete) : null), [ac, complete]);
  const shown = !!ac && !!sug && (sug.items.length > 0 || sug.waiting.length > 0 || !!sug.notLoaded);
  const sel = sug && ac ? Math.min(ac.sel, Math.max(0, sug.items.length - 1)) : 0;

  // the first time a statement names a table, its columns are read; the store keeps them until Refresh
  useEffect(() => {
    if (complete && sug) for (const m of sug.missing) complete.load(m.schema, m.table);
  }, [sug, complete]);

  /** after a keystroke: what fits at the caret, and whether the list should be up */
  const update = (el: HTMLTextAreaElement, force: boolean, typed: string) => {
    if (!complete || el.value.length > HIGHLIGHT_LIMIT || el.selectionStart !== el.selectionEnd) return setAc(null);
    const ctx = completeContext(el.value, el.selectionStart, complete);
    if (!ctx) return setAc(null);
    const go =
      force ||
      (/^[\w$]$/.test(typed) && !!ctx.word) ||
      (typed === "." && ctx.qual !== null) ||
      (/^\s$/.test(typed) && ctx.afterKw && !ctx.word) ||
      (ctx.mode === "values" && !!typed) ||
      (!!ac && (!!ctx.word || ctx.qual !== null || ctx.afterKw || ctx.mode === "values"));
    if (!go) return setAc(null);
    setAc((prev) => ({ ctx, sel: prev && prev.ctx.wordStart === ctx.wordStart && prev.ctx.word === ctx.word ? prev.sel : 0 }));
  };

  /** every change the editor makes itself goes through here: on the undo stack, no autocomplete, the list closed */
  const apply = (el: HTMLTextAreaElement, ed: Edit) => {
    quiet.current = true;
    applyEdit(el, ed, onChange);
    quiet.current = false;
    setAc(null);
  };

  const accept = (i: number) => {
    const el = input.current;
    const it = sug?.items[i];
    if (!el || !it || !ac) return;
    apply(el, insertAt(ac.ctx.wordStart, ac.ctx.mode === "values" ? ac.ctx.end : el.selectionStart, it.insert));
    // picked a schema: list its tables
    if (it.kind === "schema") requestAnimationFrame(() => update(el, true, ""));
  };

  // under the start of the word, names lined up with what is typed; above the line when there is no room below
  const charWidth = useRef<{ key: string; cw: number } | null>(null);
  const place = () => {
    const el = input.current;
    const m = menu.current;
    if (!el || !m || !ac) return;
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    const fontKey = `${cs.fontFamily}|${cs.fontSize}`;
    let cw: number;
    if (charWidth.current?.key === fontKey) {
      cw = charWidth.current.cw;
    } else {
      const probe = document.createElement("span");
      probe.textContent = "0".repeat(40);
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font-family:${cs.fontFamily};font-size:${cs.fontSize}`;
      document.body.append(probe);
      cw = probe.getBoundingClientRect().width / 40;
      probe.remove();
      charWidth.current = { key: fontKey, cw };
    }
    const lh = parseFloat(cs.lineHeight);
    const upto = el.value.slice(0, ac.ctx.wordStart);
    const row = upto.split("\n").length - 1;
    const col = upto.slice(upto.lastIndexOf("\n") + 1).replace(/\t/g, "  ").length;
    const name = m.querySelector(".ac-name");
    const shift = name ? name.getBoundingClientRect().left - m.getBoundingClientRect().left : 12;
    const lineTop = r.top + parseFloat(cs.paddingTop) + row * lh;
    const { left, top } = placePopup(r.left + parseFloat(cs.paddingLeft) + col * cw - shift, lineTop + lh + 2, lineTop - 2, m.offsetWidth, m.offsetHeight);
    m.style.left = `${left}px`;
    m.style.top = `${top}px`;
  };
  const acItemCount = sug?.items.length ?? 0;
  const acWaitCount = sug?.waiting.length ?? 0;
  const acNotLoaded = !!sug?.notLoaded;
  // biome-ignore lint/correctness/useExhaustiveDependencies: reposition only when opened, word start moves, or popup content changes height; place is a fresh closure each render
  useLayoutEffect(() => {
    if (shown) place();
  }, [shown, ac?.ctx.wordStart, acItemCount, acWaitCount, acNotLoaded]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: sel is the trigger: the highlighted item scrolls into view each time the selection moves
  useEffect(() => {
    if (shown) menu.current?.querySelector(`[aria-selected="true"]`)?.scrollIntoView({ block: "nearest" });
  }, [shown, sel]);
  useEffect(() => {
    if (!ac) return;
    const close = () => setAc(null);
    window.addEventListener("resize", close);
    return () => window.removeEventListener("resize", close);
  }, [ac]);
  // a new tab, a new connection: the list goes
  const hasComplete = complete !== undefined;
  const [hadComplete, setHadComplete] = useState(hasComplete);
  if (hadComplete !== hasComplete) {
    setHadComplete(hasComplete);
    setAc(null);
  }

  const track = (el: HTMLTextAreaElement) => {
    const n = el.value.slice(0, el.selectionStart).split("\n").length - 1;
    if (n !== line) setLine(n);
    setPos(el.selectionStart === el.selectionEnd ? el.selectionStart : -1);
    if (el.selectionStart !== typingAt.current) {
      typingAt.current = -1;
      setTyping(-1);
    }
  };

  // ---- a mark's tip, under it, while the caret is in it or the mouse is on it ----
  const [pos, setPos] = useState(-1);
  const [hover, setHover] = useState<number | null>(null);
  const hoverOff = useRef(0);
  const tipEl = useRef<HTMLDivElement>(null);
  const target = shown ? undefined : (bad.find((b) => b.from < pos && pos <= b.to) ?? bad.find((b) => b.from === hover));
  const targetKey = target ? markKey(target) : "";
  const [tip, setTip] = useState<{ m: Mark; key: string; out: boolean } | null>(null);
  if (target ? !tip || tip.out || tip.key !== targetKey : tip && !tip.out) {
    setTip(target ? { m: target, key: targetKey, out: false } : { ...tip!, out: true });
  }
  useEffect(() => {
    if (!tip?.out) return;
    const t = setTimeout(() => setTip(null), TIP_OUT);
    return () => clearTimeout(t);
  }, [tip]);
  // the mouse leaving the mark has a moment to reach the tip
  const hoverAt = (at: number | null) => {
    clearTimeout(hoverOff.current);
    if (at !== null) setHover(at);
    else hoverOff.current = window.setTimeout(() => setHover(null), 300);
  };
  useEffect(() => () => clearTimeout(hoverOff.current), []);
  const placeTip = () => {
    const el = tipEl.current;
    const mark = tip && !tip.out ? pre.current?.querySelector(`[data-bad="${tip.m.from}"]`) : null;
    if (!el || !mark) return;
    const r = mark.getBoundingClientRect();
    const { left, top } = placePopup(r.left, r.bottom + 4, r.top - 4, el.offsetWidth, el.offsetHeight);
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: reposition only when the active tip or its fade-out state changes; placeTip is a fresh closure each render
  useLayoutEffect(() => {
    if (tip) placeTip();
  }, [tip?.key, tip?.out]);
  const fix = (m: Mark) => {
    const el = input.current;
    if (el && m.fix !== null) apply(el, insertAt(m.from, m.to, m.kind === "enum" ? quoted(m.fix) : m.fix));
    setHover(null);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    const el = e.currentTarget;
    // Ctrl+Space asks for names wherever the caret is
    if (e.ctrlKey && e.code === "Space") {
      e.preventDefault();
      update(el, true, "");
      return;
    }
    if (ac) {
      const n = shown && sug ? sug.items.length : 0;
      if ((e.key === "ArrowDown" || e.key === "ArrowUp") && n) {
        e.preventDefault();
        setAc({ ...ac, sel: (sel + (e.key === "ArrowDown" ? 1 : -1) + n) % n });
        return;
      }
      if (n && ((e.key === "Enter" && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) || (e.key === "Tab" && !e.shiftKey && !isMod(e) && !e.altKey))) {
        // the name is already typed in full: Enter goes on to a new line, Tab only closes the list
        // (a value still gets its closing quote)
        if (ac.ctx.mode !== "values" && sug!.items[sel].name.toLowerCase() === ac.ctx.word.toLowerCase()) {
          setAc(null);
          if (e.key === "Tab") e.preventDefault();
          return;
        }
        e.preventDefault();
        accept(sel);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setAc(null);
        return;
      }
      if (isMod(e) || /^(ArrowLeft|ArrowRight|ArrowUp|ArrowDown|Home|End|PageUp|PageDown)$/.test(e.key)) setAc(null);
    }
    // the editor's own keys: the key is taken even when there is nothing to change (Tab never moves focus)
    const { selectionStart: s, selectionEnd: end } = el;
    const take = (ed: Edit | null) => {
      e.preventDefault();
      if (ed) apply(el, ed);
    };
    // ⌘/ toggles the comment mark on the selected lines
    if (comment && (e.metaKey || e.ctrlKey) && (e.key === "/" || e.code === "Slash")) return take(toggleComment(value, s, end, comment));
    // a quote typed over a selection wraps it instead of replacing it
    if (QUOTES.includes(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey && s !== end) return take(wrapSelection(value, s, end, e.key));
    // Tab: a selection, or Shift, moves the lines as a block; a plain caret gets two spaces
    if (e.key === "Tab" && !isMod(e) && !e.altKey) return take(e.shiftKey || s !== end ? shiftLines(value, s, end, e.shiftKey) : insertAt(s, end, INDENT));
  };

  return (
    <div className="editor">
      {tools && <div className="editor-bar">{tools}</div>}
      {empty && !value && <div className="editor-empty">{empty}</div>}
      <div
        className={`code-edit${gutter ? " code-edit--plays" : ""}${bands.length ? " code-edit--band" : ""}`}
        // the number column as wide as the longest number, so a play never touches one
        style={gutter ? ({ "--rg-digits": String(lineCount).length } as CSSProperties) : undefined}
        onScroll={() => { if (shown) place(); if (tip) placeTip(); }}
      >
        <div className="code-edit-grid" ref={grid}>
          {bands.length > 0 && (
            <div className="rg-bands" aria-hidden="true">
              {bands.map((s) => (
                <div key={s.from} style={{ "--rg-from": s.from, "--rg-n": s.to - s.from + 1 } as CSSProperties} />
              ))}
            </div>
          )}
          {plain ? (
            <pre className="code" aria-hidden="true" ref={pre}>
              {value.split("\n").map((l, i) => (
                <span className="l" key={i}>
                  {l}
                </span>
              ))}
            </pre>
          ) : (
            // biome-ignore lint/security/noDangerouslySetInnerHtml: our own highlighter output: every highlight escapes the source text (esc) and markMistakes only wraps those escaped runs in spans
            <pre className="code" aria-hidden="true" ref={pre} dangerouslySetInnerHTML={{ __html: html }} />
          )}
          <textarea
            ref={input}
            className="code-input"
            aria-label={label}
            aria-autocomplete={complete ? "list" : undefined}
            aria-controls={shown ? listId : undefined}
            aria-activedescendant={shown && sug?.items.length ? `${listId}-${sel}` : undefined}
            spellCheck={false}
            autoCorrect="off"
            autoCapitalize="off"
            wrap="off"
            value={value}
            onChange={(e) => {
              const ne = e.nativeEvent as InputEvent;
              const typed = ne.inputType === "insertText" && /\w$/.test(ne.data ?? "") ? e.target.selectionStart : -1;
              typingAt.current = typed;
              setTyping(typed);
              onChange(e.target.value);
              if (typed < 0) track(e.target);
              else {
                const n = e.target.value.slice(0, typed).split("\n").length - 1;
                if (n !== line) setLine(n);
                setPos(typed);
              }
              if (quiet.current) return;
              update(e.target, false, ne.inputType === "insertText" ? (ne.data ?? "").slice(-1) : ne.inputType === "insertLineBreak" ? "\n" : "");
            }}
            onSelect={(e) => track(e.currentTarget)}
            onKeyDown={onKeyDown}
            onMouseDown={() => setAc(null)}
            onMouseMove={(e) => {
              if (!bad.length) return;
              const m = document.elementsFromPoint(e.clientX, e.clientY).find((x): x is HTMLElement => x instanceof HTMLElement && x.dataset.bad !== undefined);
              hoverAt(m ? Number(m.dataset.bad) : null);
            }}
            onMouseLeave={() => hoverAt(null)}
            onFocus={placeCaret}
            onBlur={() => { setAc(null); setCaret(null); setPos(-1); }}
          />
          {gutter && (
            <div className="rg-plays">
              {gutter.spans.map((s, i) => (
                <button
                  key={s.from}
                  type="button"
                  className={`rg-play${i === here ? " rg-here" : ""}`}
                  style={{ "--rg-line": s.from } as CSSProperties}
                  // ⌘↵ is the keyboard's way; the mouse leaves the focus (and the caret) in the text
                  tabIndex={-1}
                  aria-label={`Run statement ${i + 1}`}
                  title="Run this statement"
                  aria-busy={gutter.running === i || undefined}
                  disabled={gutter.disabled}
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setHot(i)}
                  onMouseLeave={() => setHot((h) => (h === i ? null : h))}
                  onClick={() => gutter.onPlay(i)}
                >
                  {gutter.running === i ? <LoaderCircle {...icoC("rg-spin")} /> : <Play {...icoC("rg-ico")} />}
                </button>
              ))}
            </div>
          )}
          {caret && <span className="code-caret" key={caret.n} aria-hidden="true" style={{ left: caret.x, top: caret.y, height: caret.h }} />}
        </div>
      </div>
      {shown &&
        sug &&
        createPortal(
          <div className="menu ac-menu" id={listId} role="listbox" aria-label="Suggestions" ref={menu} onMouseDown={(e) => e.preventDefault()}>
            <p className="menu-note ac-head">
              <span>
                {sug.head.label}{" "}
                {sug.head.parts.map((p, i) => (
                  <Fragment key={`${p.alias}|${p.name}`}>
                    {i > 0 && ", "}
                    <b>{p.name}</b>
                    {p.alias && ` ${p.alias}`}
                  </Fragment>
                ))}
              </span>
              {sug.count ? (
                <span className="ac-count">{sug.count}</span>
              ) : (
                sug.total > sug.items.length && (
                  <span className="ac-count">
                    {sug.items.length} of {sug.total}
                  </span>
                )
              )}
            </p>
            <div className="ac-list">
              {sug.items.map((it, i) => (
                <button key={it.key} type="button" role="option" id={`${listId}-${i}`} className="ac-item" tabIndex={-1} aria-selected={i === sel} onClick={() => accept(i)}>
                  <ItemIcon it={it} />
                  {it.kind === "value" ? (
                    <span className="ac-name ea-val">
                      {"'"}
                      <Marked name={it.name} word={sug.word} />
                      {"'"}
                    </span>
                  ) : (
                    <span className="ac-name">
                      <Marked name={it.name} word={sug.word} />
                    </span>
                  )}
                  {it.src && <span className="ac-src">{it.src}</span>}
                  {it.meta && <span className="ac-meta">{it.meta}</span>}
                </button>
              ))}
              {sug.waiting.map((t) => (
                <div className="ac-wait" role="status" key={t}>
                  <span className="spinner" aria-hidden="true" />
                  Reading the columns of {t}
                </div>
              ))}
              {sug.notLoaded && (
                <p className="menu-note ac-note">
                  <b>{sug.notLoaded}</b> isn't loaded yet. Open it in the sidebar and its tables come up here.
                </p>
              )}
            </div>
            {sug.items.length > 0 && (
              <div className="ac-foot">
                <span>
                  <kbd>↑</kbd>
                  <kbd>↓</kbd> choose
                </span>
                <span>
                  <kbd>↵</kbd> or <kbd>Tab</kbd> insert
                </span>
                <span>
                  <kbd>esc</kbd> close
                </span>
              </div>
            )}
          </div>,
          document.body,
        )}
      {tip &&
        createPortal(
          // biome-ignore lint/a11y/noNoninteractiveElementInteractions: the mouse on the tip keeps it open, on its way to the button
          <div
            className={`ea-tip${tip.out ? " ea-tip--out" : ""}`}
            role="tooltip"
            ref={tipEl}
            onMouseEnter={() => clearTimeout(hoverOff.current)}
            onMouseLeave={() => hoverAt(null)}
          >
            <p className="ea-tip-why">
              <CircleAlert {...ico} />
              <TipWhy m={tip.m} engine={complete?.engine} />
            </p>
            {tip.m.fix !== null && (
              <button type="button" className="btn btn--quiet ea-fix" onMouseDown={(e) => e.preventDefault()} onClick={() => fix(tip.m)}>
                <Clover {...ico} />
                Use <code>{tip.m.kind === "enum" ? quoted(tip.m.fix) : tip.m.fix}</code>
              </button>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
});

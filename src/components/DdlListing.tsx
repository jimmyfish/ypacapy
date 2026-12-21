import "./DdlListing.css";
import { useLayoutEffect, useMemo, useRef, type CSSProperties } from "react";
import { family } from "../lib/engines";
import { useCopied } from "../lib/copyText";
import { useStore } from "../store";
import type { Engine } from "../types";
import { Check, Copy, Download, SquareCode, ico } from "./Icon";

/** A line to show: the listing scrolls it to the top and marks it. A new object each time, so the same chip twice
 *  jumps again */
export type DdlAt = { line: number };

const escAttr = (s: string) => s.replace(/[&"<>]/g, (c) => ({ "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;" })[c]!);

/**
 * DDL as a numbered listing in the editor's colours (T28): the table's DDL view, the schema's DDL tab, the view and
 * routine dialog. The whole text is coloured at once, so a comment or string over several lines keeps its colour;
 * the line numbers are a CSS counter, so selecting the text copies none of them.
 */
export function DdlListing({ text, engine, label, at, lineKinds }: { text: string; engine: Engine | undefined; label: string; at?: DdlAt | null; lineKinds?: readonly string[] }) {
  const pre = useRef<HTMLPreElement>(null);
  const highlight = family(engine).syntax.highlight;
  // the text ends in a newline: without it the last line would be an empty numbered one
  const src = text.endsWith("\n") ? text.slice(0, -1) : text;
  const baseHtml = useMemo(() => highlight(src), [highlight, src]);
  const kindKey = lineKinds?.some(Boolean) ? lineKinds.join("\0") : "";
  const html = useMemo(() => {
    if (!kindKey) return baseHtml;
    const kinds = kindKey.split("\0");
    let i = 0;
    return baseHtml.replace(/<span class="l(?=[ "])/g, (m) => {
      const k = kinds[i++];
      return k ? `<span data-k="${escAttr(k)}" class="l` : m;
    });
  }, [baseHtml, kindKey]);
  // the numbers' column fits the last line's number
  const width = { "--ddl-w": `${Math.max(2, String(src.split("\n").length).length)}ch` } as CSSProperties;

  // biome-ignore lint/correctness/useExhaustiveDependencies: html is the trigger: a new listing replaces the lines, so the mark goes back on the new line nodes
  useLayoutEffect(() => {
    const p = pre.current;
    if (!p) return;
    for (const l of p.querySelectorAll(".l.ddl-at")) l.classList.remove("ddl-at");
    const line = at ? (p.children[at.line] as HTMLElement | undefined) : undefined;
    if (!line) return;
    line.classList.add("ddl-at");
    p.scrollTop += line.getBoundingClientRect().top - p.getBoundingClientRect().top - 8;
  }, [at, html]);

  return (
    // biome-ignore lint/a11y/useSemanticElements: a labelled region that has to stay a <pre> for its whitespace and the line counter
    // biome-ignore lint/a11y/noNoninteractiveTabindex: a scrolling listing, focusable so the keys scroll it and select its text
    // biome-ignore lint/security/noDangerouslySetInnerHtml: the engine's highlighter output, which escapes the text and adds only its own spans
    <pre ref={pre} className="ddl-code" role="region" style={width} tabIndex={0} aria-label={label} dangerouslySetInnerHTML={{ __html: html }} />
  );
}

/**
 * The buttons over a listing: Open in a console (a new query tab with the text, nothing run), Save as .sql… where
 * there's a save, then Copy, which shows its check for 1.2 s.
 */
export function DdlButtons({ text, title, onSave }: { text: string; title: string; onSave?: () => void }) {
  const { copied, copy } = useCopied();
  return (
    <>
      <button type="button" className="btn" title="A new query tab with this text. Nothing runs until you hit Run" onClick={() => useStore.getState().newQueryTab(text, title)}>
        <SquareCode {...ico} />
        Open in a console
      </button>
      {onSave && (
        <button type="button" className="btn" onClick={onSave}>
          <Download {...ico} />
          Save as .sql…
        </button>
      )}
      <button type="button" className="btn" title={copied() ? "Copied" : "Copy the DDL"} data-copied={copied() || undefined} onClick={() => void copy(text, "the DDL")}>
        {copied() ? <Check {...ico} /> : <Copy {...ico} />}
        {copied() ? "Copied" : "Copy"}
      </button>
    </>
  );
}

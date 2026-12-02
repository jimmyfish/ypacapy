/**
 * Editor commands as plain text changes. Each one says which range to replace, with what, and where the selection
 * lands afterwards; applyEdit makes the change in a textarea through insertText, so it stays on the native undo stack.
 */

/** replace [from, to) with text, then select sel */
export interface Edit {
  from: number;
  to: number;
  text: string;
  sel: [number, number];
}

/** what Tab puts in, and what Shift+Tab takes out */
export const INDENT = "  ";

/** the whole lines the selection [s, end] touches; a selection that ends at a line's start leaves that line out */
function lineSpan(value: string, s: number, end: number) {
  const from = s > 0 ? value.lastIndexOf("\n", s - 1) + 1 : 0;
  const nl = value.indexOf("\n", end > s && value[end - 1] === "\n" ? end - 1 : end);
  const to = nl < 0 ? value.length : nl;
  return { from, to, lines: value.slice(from, to).split("\n") };
}

/** text typed at a caret, or over a selection */
export function insertAt(s: number, end: number, text: string): Edit {
  return { from: s, to: end, text, sel: [s + text.length, s + text.length] };
}

/** a quote typed over a selection goes on both sides of it; the text inside stays selected */
export function wrapSelection(value: string, s: number, end: number, quote: string): Edit {
  return { from: s, to: end, text: quote + value.slice(s, end) + quote, sel: [s + 1, end + 1] };
}

/** ⌘/: comments the selected lines with mark, or uncomments them when every non-blank one already has it */
export function toggleComment(value: string, s: number, end: number, mark: string): Edit {
  const { from, to, lines } = lineSpan(value, s, end);
  const m = mark.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const has = new RegExp(`^\\s*${m}`);
  const strip = new RegExp(`^(\\s*)${m} ?`);
  const allOn = lines.every((l) => !l.trim() || has.test(l));
  const text = lines.map((l) => (allOn ? l.replace(strip, "$1") : l.trim() ? l.replace(/^(\s*)/, `$1${mark} `) : l)).join("\n");
  return { from, to, text, sel: [from, from + text.length] };
}

/** how much Shift+Tab takes off a line: a leading tab, or up to two spaces */
const outdentBy = (l: string) => (l.startsWith("\t") ? 1 : (/^ {1,2}/.exec(l)?.[0].length ?? 0));

/**
 * Tab / Shift+Tab over the lines the selection touches: each gains INDENT, or loses what outdentBy says.
 * Blank lines in a block of several aren't indented. Null when no line changes.
 */
export function shiftLines(value: string, s: number, end: number, out: boolean): Edit | null {
  const { from, to, lines } = lineSpan(value, s, end);
  const delta = lines.map((l) => (out ? -outdentBy(l) : lines.length > 1 && !l.trim() ? 0 : INDENT.length));
  if (delta.every((d) => d === 0)) return null;
  const text = lines.map((l, i) => (delta[i] < 0 ? l.slice(-delta[i]) : " ".repeat(delta[i]) + l)).join("\n");
  // a position follows its text and never lands inside a margin that was taken out. With anchorAtLineStart, a
  // position at column 0 stays there, so a selection that starts at a line's start keeps the whole line selected.
  const at = (p: number, anchorAtLineStart: boolean) => {
    let start = from;
    let shift = 0;
    for (let i = 0; i < lines.length; i++) {
      const col = p - start;
      if (col <= lines[i].length) return p + shift + (delta[i] < 0 ? Math.max(delta[i], -col) : anchorAtLineStart && col === 0 ? 0 : delta[i]);
      shift += delta[i];
      start += lines[i].length + 1;
    }
    // past the block: the selection ended at the start of the line after it
    return p + shift;
  };
  return { from, to, text, sel: [at(s, s !== end), at(end, false)] };
}

/**
 * Makes the change in the textarea with insertText, so one ⌘Z takes it back. Where insertText isn't available,
 * onChange gets the new value instead. The selection is set on the next frame, after React has rendered the value.
 */
export function applyEdit(el: HTMLTextAreaElement, ed: Edit, onChange: (value: string) => void) {
  el.focus();
  el.setSelectionRange(ed.from, ed.to);
  if (!document.execCommand("insertText", false, ed.text)) onChange(el.value.slice(0, ed.from) + ed.text + el.value.slice(ed.to));
  requestAnimationFrame(() => el.setSelectionRange(...ed.sel));
}

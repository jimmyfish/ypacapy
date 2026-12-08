import type { KeyboardEvent } from "react";

/**
 * Auto-pairing for the query forms' boxes (a document tab's filter, project and sort, a table's where): typing an
 * opening bracket or a quote puts its closing mark after the caret, typing that closing mark steps over it, and
 * Backspace between an empty pair takes both. A bracket or quote typed over a selection wraps it. Every change goes
 * through insertText, so one ⌘Z takes it back.
 */

const OPEN: Record<string, string> = { "(": ")", "[": "]", "{": "}" };
const QUOTES = new Set(["'", '"', "`"]);
const CLOSE = new Set([")", "]", "}"]);

/** a pair is only added before nothing, a space, or punctuation: typing in front of a word types the one mark */
const roomAfter = (c: string | undefined) => c === undefined || /[\s)\]},;:]/.test(c);

type Box = HTMLInputElement | HTMLTextAreaElement;

/** replace [from, to) with text, then put the selection at [a, b] */
function put(el: Box, from: number, to: number, text: string, a: number, b: number, onChange: (v: string) => void) {
  el.setSelectionRange(from, to);
  if (!document.execCommand("insertText", false, text)) onChange(el.value.slice(0, from) + text + el.value.slice(to));
  el.setSelectionRange(a, b);
  // the fallback's render moves the caret to the end; put it back after
  requestAnimationFrame(() => el.setSelectionRange(a, b));
}

/** a box's keydown: true when the key was taken */
export function pairKey(e: KeyboardEvent<Box>, onChange: (v: string) => void): boolean {
  if (e.metaKey || e.ctrlKey || e.altKey || e.nativeEvent.isComposing) return false;
  const el = e.currentTarget;
  const { value } = el;
  const s = el.selectionStart ?? 0;
  const end = el.selectionEnd ?? s;
  const prev = value[s - 1];
  const next = value[end];
  const k = e.key;
  const take = () => {
    e.preventDefault();
    return true;
  };

  if (k === "Backspace" && s === end && s > 0 && (OPEN[prev] === next || (QUOTES.has(prev) && prev === next))) {
    put(el, s - 1, s + 1, "", s - 1, s - 1, onChange);
    return take();
  }
  const close = OPEN[k] ?? (QUOTES.has(k) ? k : undefined);
  if (close !== undefined && s !== end) {
    put(el, s, end, k + value.slice(s, end) + close, s + 1, end + 1, onChange);
    return take();
  }
  // a closing mark or quote typed in front of the same mark steps over it
  if ((CLOSE.has(k) || QUOTES.has(k)) && s === end && next === k) {
    el.setSelectionRange(s + 1, s + 1);
    return take();
  }
  if (close === undefined || !roomAfter(next)) return false;
  // a quote right after a word or a backslash is one mark (don't, \')
  if (QUOTES.has(k) && prev !== undefined && /[\w\\]/.test(prev)) return false;
  put(el, s, end, k + close, s + 1, s + 1, onChange);
  return take();
}

/**
 * JSON text in coloured runs, for every place that colours it (the REST console's bodies, a Redis string's editor and
 * JSON view, a grid's JSON cell). Each place maps the kinds to its own classes, so each keeps its look. Text that
 * isn't JSON is coloured as far as it reads; nothing is parsed.
 */

/** key: a string a colon follows; lit: true, false or null; punct: braces, brackets, commas and colons */
export type JsonKind = "key" | "str" | "num" | "lit" | "punct";
export type JsonToken = { t: string; k?: JsonKind };

const TOKEN = /("(?:[^"\\\n]|\\.)*"?)(\s*)(:)?|\b(true|false|null)\b|(-?\b\d+(?:\.\d+)?(?:[eE][-+]?\d+)?\b)|([{}[\],:])/g;

/** The runs of src, in order; text between tokens (spaces, anything not JSON) has no kind */
export function jsonTokens(src: string): JsonToken[] {
  const out: JsonToken[] = [];
  let at = 0;
  const plain = (t: string) => t && out.push({ t });
  for (const m of src.matchAll(TOKEN)) {
    plain(src.slice(at, m.index));
    at = m.index + m[0].length;
    if (m[1] !== undefined) {
      // a string followed by a colon is a key
      out.push({ t: m[1], k: m[3] ? "key" : "str" });
      plain(m[2]);
      if (m[3]) out.push({ t: ":", k: "punct" });
    } else if (m[4]) out.push({ t: m[4], k: "lit" });
    else if (m[5]) out.push({ t: m[5], k: "num" });
    else out.push({ t: m[6], k: "punct" });
  }
  plain(src.slice(at));
  return out;
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");

/** The runs as HTML, each kind in its class (none: plain text) */
export const jsonHtml = (src: string, cls: Partial<Record<JsonKind, string>>): string =>
  jsonTokens(src)
    .map(({ t, k }) => (k && cls[k] ? `<span class="${cls[k]}">${esc(t)}</span>` : esc(t)))
    .join("");

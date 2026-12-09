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

/** One `.l` block per line (the caret's line marked), each line's runs coloured by cls: a code editor's highlight */
export const jsonLinesHtml = (src: string, cls: Partial<Record<JsonKind, string>>, cur?: number): string =>
  src
    .split("\n")
    .map((l, i) => `<span class="l${i === cur ? " cur" : ""}">${jsonHtml(l, cls)}</span>`)
    .join("");

export const isJson = (t: string) => {
  try {
    JSON.parse(t);
    return true;
  } catch {
    return false;
  }
};

/** JSON text without the whitespace between its tokens; strings and numbers stay exactly as written */
export function minifyJson(text: string): string {
  let out = "";
  let inStr = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inStr) {
      out += ch;
      if (ch === "\\") out += text[++i] ?? "";
      else if (ch === '"') inStr = false;
    } else if (ch === '"') {
      inStr = true;
      out += ch;
    } else if (!/\s/.test(ch)) out += ch;
  }
  return out;
}

/**
 * JSON text, pretty (two spaces); null when the text is not JSON. Reindented token by token, never parsed and
 * printed again, so numbers too big for a double and strings stay exactly as written (a Redis string's Save writes
 * this text).
 */
export function prettyJson(text: string): string | null {
  const t = text.trim();
  if (!/^[{[]/.test(t) || !isJson(t)) return null;
  const m = minifyJson(t);
  let out = "";
  let depth = 0;
  const nl = () => `\n${"  ".repeat(depth)}`;
  for (let i = 0; i < m.length; i++) {
    const ch = m[i];
    if (ch === '"') {
      // a whole string, escapes and all
      let j = i + 1;
      while (j < m.length && m[j] !== '"') j += m[j] === "\\" ? 2 : 1;
      out += m.slice(i, j + 1);
      i = j;
    } else if (ch === "{" || ch === "[") {
      // an empty object or array stays on one line
      if (m[i + 1] === (ch === "{" ? "}" : "]")) {
        out += ch + m[++i];
        continue;
      }
      depth++;
      out += ch + nl();
    } else if (ch === "}" || ch === "]") {
      depth--;
      out += nl() + ch;
    } else if (ch === ",") out += `,${nl()}`;
    else if (ch === ":") out += ": ";
    else out += ch;
  }
  return out;
}

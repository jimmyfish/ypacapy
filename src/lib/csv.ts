/**
 * Reading a CSV file's text (T32, Import CSV): its delimiter, its rows as RFC 4180 has them, and whether its first row
 * is a header. Pure: the file is read on this Mac and handed here as text.
 */

export type Delim = "," | ";" | "\t" | "|";

const DELIMS: Delim[] = [",", ";", "\t", "|"];

/** a number as a cell writes it: digits with an optional point, sign and exponent */
const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;

/** line breaks in a piece of text: CRLF counts once, a lone CR or LF once */
function breaks(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c === 10) n++;
    else if (c === 13) {
      n++;
      if (s.charCodeAt(i + 1) === 10) i++;
    }
  }
  return n;
}

/** The delimiter of the first lines (up to 20): the candidate giving the same number (>1) of fields on most lines, quotes respected; comma when nothing wins. */
export function sniffDelimiter(text: string): Delim {
  // the first 64 KB is plenty for 20 lines; a row cut at the end of it is dropped
  const cut = text.length > 65536;
  const head = cut ? text.slice(0, 65536) : text;
  let best: Delim = ",";
  let bestScore = 0;
  for (const d of DELIMS) {
    let { rows } = parseCsv(head, d);
    if (cut && rows.length > 1) rows = rows.slice(0, -1);
    rows = rows.slice(0, 20);
    const counts = new Map<number, number>();
    for (const r of rows) if (r.length > 1) counts.set(r.length, (counts.get(r.length) ?? 0) + 1);
    let score = 0;
    for (const n of counts.values()) score = Math.max(score, n);
    // ties keep the earlier candidate: comma, semicolon, tab, pipe
    if (score > bestScore) {
      best = d;
      bestScore = score;
    }
  }
  return best;
}

/** RFC 4180: quotes, "" inside quotes, CRLF/LF/CR, newlines inside quotes. Strips a leading BOM. Drops one trailing empty line. lines[i] = 1-based file line where row i starts. */
export function parseCsv(text: string, delim: Delim): { rows: string[][]; lines: number[] } {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const rows: string[][] = [];
  const lines: number[] = [];
  const n = text.length;
  if (!n) return { rows, lines };
  let i = 0;
  let line = 1;
  let row: string[] = [];
  let rowLine = 1;
  for (;;) {
    let val = "";
    if (text[i] === '"') {
      i++;
      for (;;) {
        const q = text.indexOf('"', i);
        const seg = text.slice(i, q < 0 ? n : q);
        val += seg;
        line += breaks(seg);
        if (q < 0) {
          // no closing quote: the rest of the file is this cell
          i = n;
          break;
        }
        if (text[q + 1] === '"') {
          val += '"';
          i = q + 2;
          continue;
        }
        i = q + 1;
        break;
      }
    }
    // an unquoted cell, or what follows a closing quote before the delimiter (kept, as most readers do)
    let j = i;
    while (j < n) {
      const c = text[j];
      if (c === delim || c === "\n" || c === "\r") break;
      j++;
    }
    if (j > i) val += text.slice(i, j);
    i = j;
    row.push(val);
    if (i >= n) {
      rows.push(row);
      lines.push(rowLine);
      break;
    }
    if (text[i] === delim) {
      i++;
      continue;
    }
    i += text[i] === "\r" && text[i + 1] === "\n" ? 2 : 1;
    line++;
    rows.push(row);
    lines.push(rowLine);
    row = [];
    rowLine = line;
    // the file's last line break ends the last row: no empty row after it
    if (i >= n) break;
  }
  return { rows, lines };
}

/** First row reads as a header when none of its cells is a number (and it has at least one non-empty cell). */
export function looksLikeHeader(first: string[]): boolean {
  let any = false;
  for (const cell of first) {
    const s = cell.trim();
    if (!s) continue;
    if (NUMBER.test(s)) return false;
    any = true;
  }
  return any;
}

// Quick open's matching (⌘P, ⇧⌘P): what was typed as words, where each word sits in a name, and the runs of text
// to draw with the matched letters marked. Pure: no React, no store.

/** What was typed, as lowercase words: one leading ">" (actions) dropped, split on spaces and dots ("audit.log"). */
export function words(q: string): string[] {
  return (q.startsWith(">") ? q.slice(1) : q)
    .trim()
    .toLowerCase()
    .split(/[\s.]+/)
    .filter(Boolean);
}

/** Where `w` (lowercase) sits in `text`, case-insensitive: as one run (best, more so at a word start), else letter
 *  by letter in order (fewer gaps, earlier first letter score higher). Null when a letter isn't found. */
export function fuzzy(text: string, w: string): { score: number; hits: number[] } | null {
  const t = text.toLowerCase();
  const at = t.indexOf(w);
  if (at >= 0) {
    const wordStart = at === 0 || /[\s/_.-]/.test(t[at - 1]);
    return { score: 1000 - at + (wordStart ? 100 : 0), hits: Array.from({ length: w.length }, (_, i) => at + i) };
  }
  const hits: number[] = [];
  let gaps = 0;
  for (let i = 0, j = 0; i < t.length && j < w.length; i++) {
    if (t[i] !== w[j]) continue;
    if (hits.length) gaps += i - hits[hits.length - 1] - 1;
    hits.push(i);
    j++;
  }
  if (hits.length < w.length) return null;
  return { score: 400 - gaps * 4 - hits[0], hits };
}

/** Every word hits the name or where it lives ("pub rev": public's revenue); where counts for less, and the name wins
 *  a tie. Each word's letters go to the side it hit. Null when a word hits neither. */
export function score(name: string, where: string, ws: string[]): { score: number; name: Set<number>; where: Set<number> } | null {
  const out = { score: 0, name: new Set<number>(), where: new Set<number>() };
  for (const w of ws) {
    const a = fuzzy(name, w);
    const b = where ? fuzzy(where, w) : null;
    if (!a && !b) return null;
    if (a && (!b || a.score >= b.score * 0.6)) {
      out.score += a.score;
      for (const h of a.hits) out.name.add(h);
    } else if (b) {
      out.score += b.score * 0.6;
      for (const h of b.hits) out.where.add(h);
    }
  }
  return out;
}

/** The text in runs, matched (on) or not, to draw the matched letters marked. */
export function marks(text: string, hits?: Set<number>): Array<{ text: string; on: boolean }> {
  if (!hits?.size) return text ? [{ text, on: false }] : [];
  const out: Array<{ text: string; on: boolean }> = [];
  let i = 0;
  while (i < text.length) {
    const on = hits.has(i);
    let j = i;
    while (j < text.length && hits.has(j) === on) j++;
    out.push({ text: text.slice(i, j), on });
    i = j;
  }
  return out;
}

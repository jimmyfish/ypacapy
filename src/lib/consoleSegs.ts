/**
 * Console history's statements in coloured runs (components/ConsoleHistory.tsx): SQL in the engine's colours, an
 * Elasticsearch request line as the console colours it, anything else as sent; and the name an error complains about
 * marked where the statement first uses it.
 */
import { caps } from "./caps";
import { runs } from "./dialect";
import type { FamilySpec } from "./engines";
import { requestSegs, type Seg } from "./esreq";
import type { Engine } from "../types";

/** how a family's statements show: "sql" coloured as SQL, "rest" as a request line, null as sent */
export type Hist = FamilySpec["history"];

/** the opened statement, one array of coloured runs per line: SQL is coloured whole, in the engine's dialect (its own
 *  words too: Oracle's sysdate, rownum), then cut at the newlines */
export function lineSegs(text: string, history: Hist, engine?: Engine): Seg[][] {
  if (history === "sql") {
    const lines: Seg[][] = [[]];
    for (const [c, t] of runs(text, engine && caps(engine).sql?.keywords)) {
      t.split("\n").forEach((part, i) => {
        if (i) lines.push([]);
        if (part) lines[lines.length - 1].push([c, part]);
      });
    }
    return lines;
  }
  return text.split("\n").map((l) => (history === "rest" && requestSegs(l)) || [["", l]]);
}

/** the name an error complains about ("column "totl"", "[match_phrse]"): underlined where the statement first uses it */
export function markErr(lines: Seg[][], error?: string): Seg[][] {
  const m = error && /"([^"\n]+)"|\[([^\]\n]+)\]/.exec(error);
  const tok = m ? m[1] ?? m[2] : "";
  if (!tok) return lines;
  const re = new RegExp(`(^|[^\\w$])(${tok.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})(?![\\w$])`);
  for (const line of lines) {
    for (let i = 0; i < line.length; i++) {
      const [c, t] = line[i];
      const hit = re.exec(t);
      if (!hit) continue;
      const at = hit.index + hit[1].length;
      line.splice(i, 1, [c, t.slice(0, at)], [`${c} q-err`.trim(), tok], [c, t.slice(at + tok.length)]);
      return lines;
    }
  }
  return lines;
}

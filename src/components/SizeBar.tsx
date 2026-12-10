import "./SizeBar.css";
import type { CSSProperties } from "react";
import { fmtSize } from "../lib/sizes";

/**
 * Sizes on disk (T27): the total in big type with what it covers, one bar split into table data, indexes and the
 * engine's third part (TOAST, LOBs), and what each part takes. A part the engine doesn't report (null) is left out.
 */
export function SizeBar({ data, indexes, other, otherLabel, line }: { data: number; indexes: number | null; other: number | null; otherLabel: string | null; line: string }) {
  const all: [string, string, number | null][] = [
    ["data", "Table data", data],
    ["idx", "Indexes", indexes],
    ["other", otherLabel ?? "Other", other],
  ];
  const parts = all.filter((p): p is [string, string, number] => p[2] !== null);
  const total = parts.reduce((a, p) => a + p[2], 0);
  return (
    <div className="sz-head">
      <p className="sz-total">
        <strong>{fmtSize(total)}</strong>
        <span>{line}</span>
      </p>
      <div className="sz-bar" role="img" aria-label={parts.map(([, label, b]) => `${label} ${fmtSize(b)}`).join(", ")}>
        {parts.map(([k, , b]) => (
          <span key={k} className={`sz-seg sz-${k}`} style={{ "--w": `${total > 0 ? ((b / total) * 100).toFixed(1) : 0}%` } as CSSProperties} />
        ))}
      </div>
      <dl className="sz-legend">
        {parts.map(([k, label, b]) => (
          <div key={k}>
            <dt>
              <span className={`sz-key sz-${k}`} aria-hidden="true" />
              {label}
            </dt>
            <dd>{fmtSize(b)}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

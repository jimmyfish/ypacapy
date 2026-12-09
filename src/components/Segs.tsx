import type { Seg } from "../lib/esreq";

/** Coloured runs of text: a run with a class in its own span, a run without one as plain text */
export function Segs({ segs }: { segs: Seg[] }) {
  return <>{segs.map(([c, t], i) => (c ? <span key={i} className={c}>{t}</span> : t))}</>;
}

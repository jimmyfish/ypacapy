/**
 * The rows of a fixed-height list to draw for a scroll position: those in view plus `overscan` either side.
 * start inclusive, end exclusive, both within [0, count]. scrollTop and viewport are the body's own (below any
 * sticky head). No row height known yet (rowH <= 0): every row, the safe fallback.
 */
export function rowWindow(scrollTop: number, viewport: number, rowH: number, count: number, overscan = 10): { start: number; end: number } {
  if (count <= 0) return { start: 0, end: 0 };
  if (rowH <= 0) return { start: 0, end: count };
  const start = Math.min(count, Math.max(0, Math.floor(scrollTop / rowH) - overscan));
  const end = Math.max(start, Math.min(count, Math.ceil((scrollTop + viewport) / rowH) + overscan));
  return { start, end };
}

/** Bytes as the sizes panes show them, 1024-based: "512 B", "296 kB" (whole), "5.1 MB" and "214 MB" (one decimal
 *  below 100), up to TB */
export function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["kB", "MB", "GB", "TB"];
  let n = bytes / 1024;
  let i = 0;
  // kB shows whole, the rest to one decimal: step up on the shown value, so 1023.6 kB reads 1.0 MB, not 1024 kB
  const shown = () => (i === 0 ? Math.round(n) : Math.round(n * 10) / 10);
  while (shown() >= 1024 && i < units.length - 1) {
    n /= 1024;
    i++;
  }
  // kB whole; above it one decimal while it's under 100 (rounding up to 100 drops it too)
  const one = Math.round(n * 10) / 10;
  return i === 0 || one >= 100 ? `${Math.round(n)} ${units[i]}` : `${one.toFixed(1)} ${units[i]}`;
}

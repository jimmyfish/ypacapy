/**
 * Where a popup (a right-click menu, a cell's list, autocomplete) goes, kept 8 px inside the window: at x, pulled left
 * near the right edge; at `below`, or flipped to end at `above` when there's no room under it.
 */
export function placePopup(x: number, below: number, above: number, w: number, h: number): { left: number; top: number } {
  return { left: Math.max(8, Math.min(x, innerWidth - w - 8)), top: below + h > innerHeight - 8 ? Math.max(8, above - h) : below };
}

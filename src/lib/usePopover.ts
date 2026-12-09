import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

/** Where a portalled menu goes, from its field's box and the menu as it is now (null before its first paint) */
export type Place = (trigger: DOMRect, menu: HTMLElement | null) => CSSProperties;

/**
 * Closes an open popover (a menu, a chip's card) on a press outside it or Escape: the one dismiss every popover uses.
 * The popover and what opens it sit in the returned ref; `also` is one more box that counts as inside (a menu portalled
 * to <body>). Escape is marked used (preventDefault), so the dialog under the popover stays open (Dialog skips a used
 * key); `onEscape` runs in place of `close` when Escape should do more (give focus back to the field).
 */
export function useDismiss<T extends HTMLElement = HTMLDivElement>(open: boolean, close: () => void, opts: { also?: RefObject<HTMLElement | null>; onEscape?: () => void } = {}) {
  const ref = useRef<T>(null);
  // the latest callbacks, so the listeners stay put while the popover is open
  const latest = useRef({ close, ...opts });
  latest.current = { close, ...opts };
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !latest.current.also?.current?.contains(t)) latest.current.close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      (latest.current.onEscape ?? latest.current.close)();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return ref;
}

/**
 * A menu kept in its field's box but fixed to the window beside the field: right edges lined up, under it, or above it
 * when only that side has room (pinned by its bottom edge, so the menu shrinking as a search narrows keeps it against
 * the field). Placed every render while `on` (the menu's height follows the search); the page moving under it (a scroll
 * outside it, a resize) calls `drift`, while its own list may scroll.
 */
export function useBeside(on: boolean, triggerRef: RefObject<HTMLElement | null>, menuRef: RefObject<HTMLElement | null>, drift: () => void) {
  const latest = useRef(drift);
  latest.current = drift;
  useLayoutEffect(() => {
    const m = menuRef.current, t = triggerRef.current;
    if (!on || !m || !t) return;
    const a = t.getBoundingClientRect(), r = m.getBoundingClientRect();
    const room = innerHeight - a.bottom - 12;
    m.style.left = `${Math.max(8, a.right - r.width)}px`;
    if (r.height > room && a.top - 12 > room) {
      m.style.top = "";
      m.style.bottom = `${innerHeight - a.top + 4}px`;
    } else {
      m.style.bottom = "";
      m.style.top = `${a.bottom + 4}px`;
    }
  });
  useEffect(() => {
    if (!on) return;
    const onMove = (e: Event) => {
      if (!(e.target instanceof Node && menuRef.current?.contains(e.target))) latest.current();
    };
    window.addEventListener("scroll", onMove, true);
    window.addEventListener("resize", onMove);
    return () => {
      window.removeEventListener("scroll", onMove, true);
      window.removeEventListener("resize", onMove);
    };
  }, [on, menuRef]);
}

/**
 * A menu that opens from a field or button: open and close, a press outside closes it, Escape closes it and gives focus
 * back to its field (useDismiss: Escape is marked used, so the dialog under it stays open).
 * The menu sits in `rootRef` with its field, or in `menuRef` when it's portalled to <body>; then `place` puts it
 * against the field (`pos`) and follows it as anything scrolls or the window resizes, and Tab from inside it goes
 * back to the field first, so focus moves on to the field after it, not the end of <body>.
 */
export function usePopover<R extends HTMLElement = HTMLDivElement>(triggerRef: RefObject<HTMLElement>, place?: Place) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const placeRef = useRef(place);
  placeRef.current = place;

  const show = useCallback(() => setOpen(true), []);
  const close = useCallback(
    (refocus = true) => {
      setOpen(false);
      if (refocus) triggerRef.current?.focus();
    },
    [triggerRef],
  );
  const rootRef = useDismiss<R>(open, () => close(false), { also: menuRef, onEscape: () => close() });

  useLayoutEffect(() => {
    if (!open || !placeRef.current) return setPos(null);
    const run = () => {
      const r = triggerRef.current?.getBoundingClientRect();
      if (r && placeRef.current) setPos(placeRef.current(r, menuRef.current));
    };
    run();
    window.addEventListener("scroll", run, true);
    window.addEventListener("resize", run);
    return () => {
      window.removeEventListener("scroll", run, true);
      window.removeEventListener("resize", run);
    };
  }, [open, triggerRef]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Tab" && menuRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  return { open, show, close, pos, menuRef, rootRef };
}

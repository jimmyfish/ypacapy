import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from "react";

/** Where a portalled menu goes, from its field's box and the menu as it is now (null before its first paint) */
export type Place = (trigger: DOMRect, menu: HTMLElement | null) => CSSProperties;

/**
 * A menu that opens from a field or button: open and close, a press outside closes it, Escape closes it and gives focus
 * back to its field. Escape is marked used (preventDefault), so the dialog under it stays open (Dialog skips a used key).
 * The menu sits in `rootRef` with its field, or in `menuRef` when it's portalled to <body>; then `place` puts it
 * against the field (`pos`) and follows it as anything scrolls or the window resizes, and Tab from inside it goes
 * back to the field first, so focus moves on to the field after it, not the end of <body>.
 */
export function usePopover<R extends HTMLElement = HTMLDivElement>(triggerRef: RefObject<HTMLElement>, place?: Place) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const rootRef = useRef<R>(null);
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
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!rootRef.current?.contains(t) && !menuRef.current?.contains(t)) close(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Tab" && menuRef.current?.contains(e.target as Node)) close();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, close]);

  return { open, show, close, pos, menuRef, rootRef };
}

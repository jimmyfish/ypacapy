import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { placePopup } from "../lib/popup";
import { type MenuSep, SEP } from "./menuSep";
import { useDismiss } from "./useDismiss";

/** A menu's line: an action (its icon, shortcut and tooltip), a rule between groups, or a quiet heading over them */
export type MenuItem = { label: string; run: () => void; kbd?: string; icon?: ReactNode; title?: string; disabled?: boolean } | MenuSep | { note: string };

export { SEP };

/**
 * A right-click menu, opened at the pointer (a result cell's, a diagram's table box): kept inside the window, the
 * first enabled item focused. A click, Escape, a click outside, a scroll or a resize closes it; an item closes it,
 * then runs.
 */
export function PointerMenu({ x, y, label, items, onClose }: { x: number; y: number; label: string; items: MenuItem[]; onClose: () => void }) {
  const ref = useDismiss(true, onClose);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const r = m.getBoundingClientRect();
    setPos(placePopup(x, y, y, r.width, r.height));
    m.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
  }, [x, y, ref]);
  // a scroll or resize moves what was clicked away from the menu
  useEffect(() => {
    window.addEventListener("resize", onClose);
    document.addEventListener("scroll", onClose, true);
    return () => {
      window.removeEventListener("resize", onClose);
      document.removeEventListener("scroll", onClose, true);
    };
  }, [onClose]);
  return createPortal(
    <div className="menu ctx-menu" role="menu" aria-label={label} ref={ref} style={pos} onContextMenu={(e) => e.preventDefault()}>
      {items.map((it, i) =>
        "sep" in it ? (
          <hr key={i} />
        ) : "note" in it ? (
          <p key={i} className="menu-note">
            {it.note}
          </p>
        ) : (
          <button
            key={i}
            type="button"
            role="menuitem"
            disabled={it.disabled}
            title={it.title}
            onClick={() => {
              onClose();
              it.run();
            }}
          >
            {it.icon}
            {it.label}
            {it.kbd && <kbd>{it.kbd}</kbd>}
          </button>
        ),
      )}
    </div>,
    document.body,
  );
}

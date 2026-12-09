import "./PointerMenu.css";
import { useEffect, useLayoutEffect, useState } from "react";
import { createPortal } from "react-dom";
import { placePopup } from "../lib/popup";
import { useDismiss } from "../lib/usePopover";
import { MenuList, type MenuItem } from "./MenuList";

export { SEP, type MenuItem } from "./MenuList";

/**
 * A right-click menu, opened at the pointer (a result cell's, a diagram's table box, a tab's): kept inside the window,
 * the first enabled item focused. A click, Escape, a click outside, a scroll or a resize closes it; an item closes it,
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
    <MenuList className="ctx-menu" label={label} items={items} onDone={onClose} menuRef={ref} style={pos} onContextMenu={(e) => e.preventDefault()} />,
    document.body,
  );
}

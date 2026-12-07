import type { PointerEvent as ReactPointerEvent } from "react";

/**
 * A drag on a divider or grip that resizes rows: the pointer is captured, the page shows the row-resize cursor and
 * selects no text while it lasts. move gets each pointer move; done gets the last event (pointerup, or
 * pointercancel when the drag was taken away).
 */
export function dragResize(e: ReactPointerEvent<HTMLElement>, move: (ev: PointerEvent) => void, done?: (ev: PointerEvent) => void) {
  const grip = e.currentTarget;
  // no text selection: left to the browser, a press here starts one that the drag stretches across the pane
  e.preventDefault();
  grip.setPointerCapture(e.pointerId);
  document.body.classList.add("row-resizing");
  const up = (ev: PointerEvent) => {
    grip.removeEventListener("pointermove", move);
    grip.removeEventListener("pointerup", up);
    grip.removeEventListener("pointercancel", up);
    document.body.classList.remove("row-resizing");
    done?.(ev);
  };
  grip.addEventListener("pointermove", move);
  grip.addEventListener("pointerup", up);
  grip.addEventListener("pointercancel", up);
}

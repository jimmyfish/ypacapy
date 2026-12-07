import { useEffect } from "react";

/*
 * Escape closes a dialog that isn't the store's modal (Modals closes that one). Two ways, because the dialogs stack
 * differently:
 * - useEscapeOnTop: a dialog over another dialog (the guard's ask over Settings or the connection form). It listens in
 *   the capture phase and stops the key there, so Modals' own Escape, added earlier, never sees it: only the ask closes.
 * - useEscapeAfterInner: a dialog whose fields use Escape themselves (the diagram picker's filter clears on it). It
 *   listens in the bubble phase and skips a key already handled (defaultPrevented), so the field goes first.
 */

/** Escape closes the topmost ask only, not the Settings or connection dialog under it. */
export function useEscapeOnTop(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);
}

/** Esc closes a dialog of this pane (App's Modals only know the store's modal), unless something inside it used the key first */
export function useEscapeAfterInner(close: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      e.preventDefault();
      close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close]);
}

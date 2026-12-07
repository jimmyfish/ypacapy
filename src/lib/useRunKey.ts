import { useEffect, useRef } from "react";
import { topModal, useStore } from "../store";
import { isMod } from "./platform";

/**
 * ⌘ and a key (⌘↵, ⌘S, ⌘R, ⌘J) anywhere in the window, while no dialog is open. match: the key as KeyboardEvent
 * names it, or a test of the event. run gets the event (⇧⌘↵ runs everything). capture: ahead of the listeners
 * below it, which then never see the key.
 */
export function useModKey(match: string | ((e: KeyboardEvent) => boolean), run: (e: KeyboardEvent) => void, capture = false) {
  // the latest run and match, so the listener is added once and still reads this render's state
  const latest = useRef({ match, run });
  latest.current = { match, run };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { match, run } = latest.current;
      if (!isMod(e) || !(typeof match === "string" ? e.key === match : match(e)) || topModal(useStore.getState())) return;
      e.preventDefault();
      if (capture) e.stopPropagation();
      run(e);
    };
    window.addEventListener("keydown", onKey, capture);
    return () => window.removeEventListener("keydown", onKey, capture);
  }, [capture]);
}

/** ⌘↵ from anywhere in the tab, while no dialog is open */
export const useRunKey = (run: (e: KeyboardEvent) => void) => useModKey("Enter", run);

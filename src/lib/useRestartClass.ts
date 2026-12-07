import { useCallback, useRef, type RefObject } from "react";

/**
 * A class whose animation plays again each time it's asked for (a miss shakes the passphrase ask, a click on the capy
 * drops it back into the water). Taking the class off and reading the layout in between restarts the animation.
 */
export function useRestartClass<T extends HTMLElement = HTMLDivElement>(cls: string): [RefObject<T>, () => void] {
  const ref = useRef<T>(null);
  const restart = useCallback(() => {
    const el = ref.current;
    if (!el) return;
    el.classList.remove(cls);
    void el.offsetWidth;
    el.classList.add(cls);
  }, [cls]);
  return [ref, restart];
}

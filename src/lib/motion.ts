import { flushSync } from "react-dom";

/**
 * Motion: what opens and shuts glides, it doesn't jump. glide notes where each row of a box sits, makes the change
 * (React commits it at once), and before the next paint moves each row from its old place to its new one; a row that
 * comes fades in, a row that goes fades out where it was, out of the flow. transform and opacity only. Reduced
 * motion: the change, at once.
 */

/** the Mac's Reduce motion is on */
export const calm = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** --ease-out's curve, for element.animate */
export const EASE = "cubic-bezier(0.16, 1, 0.3, 1)";

const seen = (el: HTMLElement) => el.isConnected && !el.hidden && el.getClientRects().length > 0;

/** each box's leaving rows still fading: a new glide on the box ends them at once */
const ghosts = new WeakMap<HTMLElement, Set<() => void>>();

/** a leaving row stays a moment where it was (a). One React took away goes back into the box until it has faded */
function leave(box: HTMLElement, el: HTMLElement, a: DOMRect) {
  const attached = el.isConnected;
  const wasHidden = el.hidden;
  const style = el.getAttribute("style");
  const aria = el.getAttribute("aria-hidden");
  const inert = el.inert;
  if (!attached) box.append(el);
  el.hidden = false;
  el.setAttribute("aria-hidden", "true");
  el.inert = true;
  Object.assign(el.style, { position: "absolute", width: `${a.width}px`, pointerEvents: "none", margin: "0" });
  // placed against what holds it (the box, which CSS positions), counting its scroll
  const p = (el.offsetParent as HTMLElement | null) ?? box;
  const b = p.getBoundingClientRect();
  el.style.top = `${a.top - b.top - p.clientTop + p.scrollTop}px`;
  el.style.left = `${a.left - b.left - p.clientLeft + p.scrollLeft}px`;
  const anim = el.animate([{ opacity: 1 }, { opacity: 0, transform: "translateY(-4px)" }], { duration: 140, easing: "ease-in", fill: "forwards" });
  const set = ghosts.get(box) ?? new Set();
  ghosts.set(box, set);
  const done = () => {
    if (!set.delete(done)) return;
    anim.cancel();
    if (!attached) return el.remove();
    // a row only hidden is put back as it was
    el.hidden = wasHidden;
    el.inert = inert;
    if (style === null) el.removeAttribute("style");
    else el.setAttribute("style", style);
    if (aria === null) el.removeAttribute("aria-hidden");
    else el.setAttribute("aria-hidden", aria);
  };
  set.add(done);
  anim.onfinish = done;
}

/** Make change (a React state update) and glide the box's rows (sel) to where it puts them */
export function glide(box: HTMLElement | null | undefined, change: () => void, sel = ".row"): void {
  if (!box || calm()) {
    change();
    return;
  }
  ghosts.get(box)?.forEach((done) => {
    done();
  });
  const was = new Map<HTMLElement, DOMRect>();
  box.querySelectorAll<HTMLElement>(sel).forEach((el) => {
    if (seen(el)) was.set(el, el.getBoundingClientRect());
  });
  flushSync(change);
  requestAnimationFrame(() => {
    if (!box.isConnected) return;
    const now = new Set<HTMLElement>();
    box.querySelectorAll<HTMLElement>(sel).forEach((el) => {
      if (seen(el)) now.add(el);
    });
    // cancelled first, so a row still moving from the last click is measured where it really is
    now.forEach((el) => {
      for (const x of el.getAnimations()) x.cancel();
    });
    now.forEach((el) => {
      const a = was.get(el);
      if (a) {
        const dy = a.top - el.getBoundingClientRect().top;
        if (Math.abs(dy) > 0.5) el.animate([{ transform: `translateY(${dy}px)` }, { transform: "none" }], { duration: 220, easing: EASE });
      } else {
        el.animate([{ opacity: 0, transform: "translateY(-4px)" }, { opacity: 1, transform: "none" }], { duration: 180, delay: 40, easing: EASE, fill: "backwards" });
      }
    });
    was.forEach((a, el) => {
      if (!now.has(el)) leave(box, el, a);
    });
  });
}

/** where a subtab strip's ink sits under its picked tab t, as wide as t */
export const inkTransform = (t: { offsetLeft: number; offsetTop: number; offsetHeight: number; offsetWidth: number }): string =>
  `translate(${t.offsetLeft}px, ${t.offsetTop + t.offsetHeight - 2}px) scaleX(${t.offsetWidth})`;

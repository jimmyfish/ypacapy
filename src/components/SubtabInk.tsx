import "./SubtabInk.css";
import { useLayoutEffect, useRef } from "react";
import { calm, inkTransform } from "../lib/motion";

const PICKED = '.subtab[aria-pressed="true"], .subtab[aria-selected="true"]';

/**
 * The bar under a subtab strip's picked tab (Rows, Columns, Indexes; Results, Messages): one bar per strip that slides
 * from tab to tab and takes the picked tab's width, instead of one tab's border going off and the next one's on. Put
 * it last in the strip; it marks the strip data-ink, which hands the tabs' own borders to it (SubtabInk.css). Not for
 * the Connect form's tabs: those are pills, not an underline.
 */
export function SubtabInk() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const ink = ref.current;
    const strip = ink?.parentElement;
    if (!ink || !strip) return;
    strip.dataset.ink = "";
    // slide: a tab was picked; else (the strip resized, a tab's text changed) it goes straight there
    // a place it already has changes nothing: the resize that follows a pick (the picked tab turns bold) would else
    // turn the transition off mid-slide and the bar would jump
    const place = (slide: boolean) => {
      const t = strip.querySelector<HTMLElement>(PICKED);
      const to = t ? inkTransform(t) : ink.style.transform;
      const op = t?.offsetWidth ? "1" : "0";
      if (to === ink.style.transform && op === ink.style.opacity) return;
      ink.style.transition = slide && !calm() ? "" : "none";
      ink.style.opacity = op;
      ink.style.transform = to;
    };
    const ro = new ResizeObserver(() => place(false));
    const watch = () => {
      ro.observe(strip);
      for (const t of strip.querySelectorAll<HTMLElement>(".subtab")) ro.observe(t);
    };
    place(false);
    watch();
    const mo = new MutationObserver((records) => {
      if (records.some((r) => r.type === "childList")) watch();
      place(records.some((r) => r.type === "attributes"));
    });
    mo.observe(strip, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["aria-pressed", "aria-selected"] });
    return () => {
      mo.disconnect();
      ro.disconnect();
      delete strip.dataset.ink;
    };
  }, []);
  return <span className="sub-ink" aria-hidden="true" ref={ref} />;
}

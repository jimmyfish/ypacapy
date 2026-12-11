import "./SegThumb.css";
import { useLayoutEffect, useRef } from "react";
import { calm, EASE } from "../lib/motion";

type Box = { x: number; y: number; w: number; h: number };

/**
 * The fill under a switch's picked option (.seg: This schema / Whole database, All / You / ypacapy, Light / Dark):
 * one thumb per switch that slides to the picked button and takes its width, instead of one button's fill going off
 * and the next one's on. Put it last in the .seg; it marks the switch data-thumb, which hands the picked button's
 * own fill to it (SegThumb.css). It's sized to where it goes and slides from where it was, transform only.
 */
export function SegThumb() {
  const ref = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    const th = ref.current;
    const seg = th?.parentElement;
    if (!th || !seg) return;
    seg.dataset.thumb = "";
    let at: Box | null = null;
    // slide: an option was picked; else (the switch resized) it goes straight there. A place it already has changes
    // nothing, so the resize that follows a pick (the picked text turns bold) doesn't cut the slide short
    const place = (slide: boolean) => {
      const b = seg.querySelector<HTMLElement>('button[aria-pressed="true"]');
      if (!b?.offsetWidth) {
        th.style.opacity = "0";
        at = null;
        return;
      }
      const to: Box = { x: b.offsetLeft, y: b.offsetTop, w: b.offsetWidth, h: b.offsetHeight };
      if (at && at.x === to.x && at.y === to.y && at.w === to.w && at.h === to.h) return;
      Object.assign(th.style, { opacity: "1", width: `${to.w}px`, height: `${to.h}px`, transform: `translate(${to.x}px, ${to.y}px)` });
      if (slide && at && !calm()) th.animate([{ transform: `translate(${at.x}px, ${at.y}px) scaleX(${at.w / to.w})` }, { transform: `translate(${to.x}px, ${to.y}px)` }], { duration: 220, easing: EASE });
      at = to;
    };
    place(false);
    const ro = new ResizeObserver(() => place(false));
    ro.observe(seg);
    const mo = new MutationObserver((records) => place(records.some((r) => r.type === "attributes")));
    mo.observe(seg, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed"] });
    return () => {
      mo.disconnect();
      ro.disconnect();
      delete seg.dataset.thumb;
    };
  }, []);
  return <span className="seg-thumb" aria-hidden="true" ref={ref} />;
}

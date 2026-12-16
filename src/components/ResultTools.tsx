import "./ResultTools.css";
import { createContext, useContext, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronLeft, ChevronRight, ico } from "./Icon";
import type { RunOutcome } from "../types";

/** The pane's subtabs line, where its results' toolbar goes; null until it is mounted. Absent: in place. */
const Slot = createContext<HTMLElement | null | undefined>(undefined);

/**
 * A pane that keeps its results' toolbar on its subtabs line (Results, Rows): `slot` goes on that line, and every
 * Toolbar inside `<ToolbarSlot at={at}>` lands in it.
 */
export function useToolbarSlot(): { slot: ReactNode; at: HTMLElement | null } {
  const [at, setAt] = useState<HTMLDivElement | null>(null);
  return { slot: <div className="res-tools sub-tools" ref={setAt} />, at };
}

export function ToolbarSlot({ at, children }: { at: HTMLElement | null; children: ReactNode }) {
  return <Slot.Provider value={at}>{children}</Slot.Provider>;
}

/** A result's toolbar: on its pane's subtabs line when the pane has one, else in place */
export function Toolbar({ children }: { children: ReactNode }) {
  const el = useContext(Slot);
  if (el === undefined) return <div className="res-tools">{children}</div>;
  return el && createPortal(children, el);
}

/** Whether Next has a page to go to: not when the run says there's no paging (SQL Server without an order by); where
 *  the engine knows whether one follows (Cassandra's and DynamoDB's paging state), as it says, even after a page that
 *  found nothing (a DynamoDB scan can read a page of items and keep none); else not after an empty page */
export const hasNextPage = (o: RunOutcome | undefined, rows: number) => {
  const done = o?.kind === "done" ? o : undefined;
  if (done?.noPaging) return false;
  return done?.more !== undefined ? done.more : rows > 0;
};

/**
 * Paging: what comes first (a hint, the rows per page), the range on screen, Previous and Next. Nothing is counted,
 * so Next stays on until a page comes back empty (hasNextPage). No onPrev / onNext: that button is off. prevLabel and
 * nextLabel name the buttons where pages run another way (a Redis stream's Newer and Older).
 */
export function Pager({ lead, range, onPrev, onNext, prevLabel = "Previous page", nextLabel = "Next page" }: { lead?: ReactNode; range: ReactNode; onPrev?: () => void; onNext?: () => void; prevLabel?: string; nextLabel?: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: the pager's buttons sit in the toolbar row; a <fieldset> brings UA border, padding and min-width
    <div className="pager" role="group" aria-label="Pages">
      {lead}
      <span className="pager-n" aria-live="polite">
        {range}
      </span>
      <button type="button" className="icon-btn" title={prevLabel} aria-label={prevLabel} disabled={!onPrev} onClick={onPrev}>
        <ChevronLeft {...ico} />
      </button>
      <button type="button" className="icon-btn" title={nextLabel} aria-label={nextLabel} disabled={!onNext} onClick={onNext}>
        <ChevronRight {...ico} />
      </button>
    </div>
  );
}

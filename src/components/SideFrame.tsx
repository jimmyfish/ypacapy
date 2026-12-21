import type { KeyboardEvent, ReactNode } from "react";
import { RefreshCw, Search, SearchX, ico } from "./Icon";
import { EmptyState, QueryChip } from "./EmptyState";

export interface SideFrameProps {
  title: string;
  /** extra control in the header (e.g. History's Clear button) */
  headAction?: ReactNode;
  filter: string;
  onFilter: (value: string) => void;
  filterPlaceholder: string;
  filterAria: string;
  filterHint?: { id: string; text: string };
  onFilterKeyDown?: (e: KeyboardEvent<HTMLInputElement>) => void;
  /** extra buttons in .side-tools before Refresh */
  tools?: ReactNode;
  /** when set, renders the Refresh button in .side-tools */
  refresh?: { title: string; label: string; onClick: () => void };
  /** shows the "Connecting…" note at the top of .tree */
  connecting?: boolean;
  /** when set, renders the standard "Nothing matches <QueryChip>" empty state at the bottom of .tree */
  noMatch?: { line: ReactNode } | false;
  foot?: ReactNode;
  children: ReactNode;
}

/** Shared sidebar shell: head, filter/tools bar, scrollable tree with optional connecting & no-match states, and optional footer */
export function SideFrame({
  title,
  headAction,
  filter,
  onFilter,
  filterPlaceholder,
  filterAria,
  filterHint,
  onFilterKeyDown,
  tools,
  refresh,
  connecting,
  noMatch,
  foot,
  children,
}: SideFrameProps) {
  return (
    <>
      <div className="side-head">
        <h2>{title}</h2>
        {headAction}
      </div>
      <div className="side-tools">
        <div className="search">
          <Search {...ico} />
          <input
            className="field"
            placeholder={filterPlaceholder}
            aria-label={filterAria}
            aria-describedby={filterHint?.id}
            autoComplete="off"
            spellCheck={false}
            value={filter}
            onChange={(e) => onFilter(e.target.value)}
            onKeyDown={onFilterKeyDown}
          />
        </div>
        {tools}
        {refresh && (
          <button type="button" className="icon-btn icon-btn--outline" title={refresh.title} aria-label={refresh.label} onClick={refresh.onClick}>
            <RefreshCw {...ico} />
          </button>
        )}
      </div>
      {filterHint && (
        <p className="sr-only" id={filterHint.id}>
          {filterHint.text}
        </p>
      )}
      <div className="tree">
        {connecting && <div className="tree-note">Connecting…</div>}
        {children}
        {noMatch && (
          <EmptyState
            size="sm"
            tone="match"
            icon={SearchX}
            title={
              <>
                Nothing matches <QueryChip q={filter.trim()} onClear={() => onFilter("")} />
              </>
            }
            line={noMatch.line}
          />
        )}
      </div>
      {foot && <div className="side-foot">{foot}</div>}
    </>
  );
}

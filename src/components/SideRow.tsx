import "./SideRow.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDismiss } from "./useDismiss";
import { Ellipsis, ico } from "./Icon";

export interface MenuItem {
  label: string;
  icon?: ReactNode;
  danger?: boolean;
  sep?: boolean;
  run: () => void;
}

/** A tree row's "…" menu, inside the row (voidHTTP's row menu). */
function RowMore({ name, items, open, setOpen }: { name: string; items: MenuItem[]; open: boolean; setOpen: (open: boolean) => void }) {
  const ref = useDismiss(open, () => setOpen(false));
  return (
    // display: contents keeps the button and menu where the row's CSS expects them; the span only scopes outside clicks
    <span ref={ref} style={{ display: "contents" }}>
      <button
        type="button"
        className="icon-btn row-more"
        aria-label={`More actions for ${name}`}
        aria-haspopup="menu"
        aria-expanded={open}
        title="More actions"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(!open);
        }}
      >
        <Ellipsis {...ico} />
      </button>
      {open && (
        <div className="menu row-menu" role="menu" aria-label={`Actions for ${name}`}>
          {items.map((it) =>
            it.sep ? (
              <hr key={it.label} />
            ) : (
              <button
                key={it.label}
                type="button"
                role="menuitem"
                className={it.danger ? "danger" : undefined}
                onClick={() => {
                  setOpen(false);
                  it.run();
                }}
              >
                {it.icon}
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </span>
  );
}

/** onSeen runs while the row is on screen, until it is taken away: a row that reads its own details then */
function useSeen(onSeen: (() => void) | undefined) {
  const ref = useRef<HTMLDivElement>(null);
  const latest = useRef(onSeen);
  latest.current = onSeen;
  const watching = !!onSeen;
  useEffect(() => {
    const el = ref.current;
    if (!watching || !el) return;
    const io = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && latest.current?.());
    io.observe(el);
    return () => io.disconnect();
  }, [watching]);
  return ref;
}

/** One tree row; its "…" menu (name + items) marks the row while open. A right-click opens the same menu. */
export function Row({ indent, current, className = "", children, name, items, onSeen }: { indent?: number; current?: boolean; className?: string; children: ReactNode; name?: string; items?: MenuItem[]; onSeen?: () => void }) {
  const [menuOpen, setMenuOpen] = useState(false);
  const hasMenu = !!(name && items);
  const seen = useSeen(onSeen);
  return (
    <div
      ref={seen}
      className={`row ${className}${menuOpen ? " menu-open" : ""}`.trim()}
      style={indent ? ({ "--indent": `${indent}px` } as React.CSSProperties) : undefined}
      aria-current={current ? "page" : undefined}
      onContextMenu={
        hasMenu
          ? (e) => {
              e.preventDefault();
              setMenuOpen(true);
            }
          : undefined
      }
    >
      {children}
      {hasMenu && <RowMore name={name!} items={items!} open={menuOpen} setOpen={setMenuOpen} />}
    </div>
  );
}

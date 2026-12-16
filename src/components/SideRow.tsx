import "./SideRow.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDismiss } from "../lib/usePopover";
import { glide } from "../lib/motion";
import { MenuList, type MenuItem } from "./MenuList";
import { ChevronRight, Ellipsis, ico, icoC } from "./Icon";

export { SEP, type MenuItem } from "./MenuList";

/** A tree row's "…" menu, inside the row. */
function RowMore({ name, items, open, setOpen }: { name: string; items: MenuItem[]; open: boolean; setOpen: (open: boolean) => void }) {
  const ref = useDismiss<HTMLSpanElement>(open, () => setOpen(false));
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
      {open && <MenuList className="row-menu" label={`Actions for ${name}`} items={items} onDone={() => setOpen(false)} />}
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

/** title: what hovering the row says (the Supabase group's schemas) */
type RowProps = { indent?: number; current?: boolean; className?: string; title?: string; children: ReactNode; name?: string; items?: MenuItem[]; onSeen?: () => void };

/** One tree row; its "…" menu (name + items) marks the row while open. A right-click opens the same menu. */
export function Row({ indent, current, className = "", title, children, name, items, onSeen }: RowProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const hasMenu = !!(name && items);
  const seen = useSeen(onSeen);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the row holds nested buttons, so it can't be a <button>; right-click is a shortcut for its ⋯ menu button
    // biome-ignore lint/a11y/noNoninteractiveElementInteractions: same: the context menu handler mirrors the row's own ⋯ button
    <div
      ref={seen}
      className={`row ${className}${menuOpen ? " menu-open" : ""}`.trim()}
      style={indent ? ({ "--indent": `${indent}px` } as React.CSSProperties) : undefined}
      aria-current={current ? "page" : undefined}
      title={title}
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

/** A folder's row in a tree: its caret, an icon, its label and how many it holds (countTitle on hover); a click opens
 *  or closes it. The rest is the Row's: its indent, class and "…" menu */
export function FolderRow({
  open,
  onToggle,
  label,
  icon,
  count,
  countTitle,
  loading,
  ...row
}: Omit<RowProps, "children"> & { open: boolean; onToggle: () => void; label: ReactNode; icon?: ReactNode; count?: ReactNode; countTitle?: string; loading?: boolean }) {
  return (
    <Row {...row}>
      {/* the caret turns by CSS (aria-expanded); the rows under it glide in, the rows below glide down */}
      <button type="button" className="row-main" aria-expanded={open} onClick={(e) => glide(e.currentTarget.closest<HTMLElement>(".tree"), onToggle)}>
        <ChevronRight {...icoC("caret")} />
        {icon}
        <span className="name">{label}</span>
        {count !== undefined && count !== null && (
          <span className="count" title={countTitle}>
            ({count})
          </span>
        )}
        {loading && <span className="spinner" role="img" aria-label="Loading" />}
      </button>
    </Row>
  );
}

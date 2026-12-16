import { useEffect, useLayoutEffect, useState, type CSSProperties, type MouseEvent, type ReactNode, type Ref } from "react";
import { useDismiss } from "../lib/usePopover";
import { Check, icoC } from "./Icon";

/**
 * Every menu's lines, one model for all of them: the tree's "…" menus, Home's card and group menus, the right-click
 * menus at the pointer, Run's options, the results' Copy and Export, the security level and group pickers.
 * The shells around them (MenuButton here, PointerMenu, a field's usePopover) only open, place and close the list.
 */

/** an action: its icon, label and, at the right, more about it (`end`), a shortcut (`kbd`) or a tick (`checked`) */
export interface MenuAction {
  label: string;
  run: () => void;
  icon?: ReactNode;
  /** the shortcut at the right (⌘W) */
  kbd?: string;
  /** a muted line under the label: what it does (a security level's) */
  desc?: string;
  /** after the label (a column's type in the results' Columns menu) */
  end?: ReactNode;
  /** what hovering says (why it's greyed out) */
  title?: string;
  disabled?: boolean;
  /** red: it deletes for good */
  danger?: boolean;
  /** a radio among its neighbours: the picked one is ticked */
  checked?: boolean;
}
/** a line between a menu's groups of items */
export interface MenuSep {
  sep: true;
}
/** a quiet line naming the items under it ("Move to group", "Export as"), or a note after them */
export interface MenuNote {
  note: string;
  className?: string;
}
export type MenuItem = MenuAction | MenuSep | MenuNote;

export const SEP: MenuSep = { sep: true };

/**
 * A menu's box and its lines. Picking an item runs onDone first (the shell closes), then the item. The box is .menu
 * with `className` after it; `menuRef`, `style` and `onContextMenu` are for a shell that places it itself.
 */
export function MenuList({
  items,
  onDone,
  label,
  className,
  menuRef,
  style,
  onContextMenu,
}: {
  items: MenuItem[];
  onDone?: () => void;
  /** the menu's accessible name */
  label: string;
  className?: string;
  menuRef?: Ref<HTMLDivElement>;
  style?: CSSProperties;
  onContextMenu?: (e: MouseEvent) => void;
}) {
  return (
    <div className={`menu${className ? ` ${className}` : ""}`} role="menu" aria-label={label} ref={menuRef} style={style} onContextMenu={onContextMenu}>
      {items.map((it, i) =>
        "sep" in it ? (
          <hr key={i} />
        ) : "note" in it ? (
          <p key={i} className={`menu-note${it.className ? ` ${it.className}` : ""}`}>
            {it.note}
          </p>
        ) : (
          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: aria-checked is set only when it.checked is defined, which is exactly when the role is menuitemradio
          <button
            key={i}
            type="button"
            role={it.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={it.checked}
            className={it.danger ? "danger" : undefined}
            disabled={it.disabled}
            title={it.title}
            onClick={() => {
              onDone?.();
              it.run();
            }}
          >
            {it.icon}
            {it.desc !== undefined ? (
              <span className="menu-desc">
                <span>{it.label}</span>
                <small>{it.desc}</small>
              </span>
            ) : (
              <span className="menu-name">{it.label}</span>
            )}
            {it.end}
            {it.kbd && <kbd>{it.kbd}</kbd>}
            {it.checked !== undefined && <Check {...icoC("tick")} />}
          </button>
        ),
      )}
    </div>
  );
}

/**
 * An icon button with its menu below it (Home's card and group menus, the results' Copy, Export and Columns).
 * `items` draws the menu; `children` draws one of its own, given the close. autoFocus puts focus on the first item as
 * it opens. menuLabel names the menu when it isn't the button's label.
 */
export function MenuButton({
  label,
  title,
  icon,
  items,
  menuClass,
  menuLabel,
  autoFocus,
  onOpenChange,
  children,
}: {
  label: string;
  title: string;
  icon: ReactNode;
  items?: MenuItem[];
  menuClass?: string;
  menuLabel?: string;
  autoFocus?: boolean;
  onOpenChange?: (open: boolean) => void;
  children?: (close: () => void) => ReactNode;
}) {
  const [open, setOpenRaw] = useState(false);
  const setOpen = (v: boolean) => {
    setOpenRaw(v);
    onOpenChange?.(v);
  };
  const close = () => setOpen(false);
  const ref = useDismiss(open, close);
  // no room under the button (a card in the last row): open the menu above it instead of stretching the page
  const [up, setUp] = useState(false);
  useLayoutEffect(() => {
    const a = ref.current, m = a?.querySelector<HTMLElement>(".menu");
    if (!open || !a || !m) return setUp(false);
    const h = m.getBoundingClientRect().height, top = a.getBoundingClientRect().top;
    setUp(m.getBoundingClientRect().bottom > innerHeight - 8 && top - h - 8 >= 8);
  }, [open, ref]);
  useEffect(() => {
    if (open && autoFocus) ref.current?.querySelector<HTMLButtonElement>(".menu button")?.focus();
  }, [open, autoFocus, ref]);
  return (
    <div className={up ? "menu-anchor menu-anchor--up" : "menu-anchor"} ref={ref}>
      <button type="button" className="icon-btn" title={title} aria-label={label} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>
        {icon}
      </button>
      {open && (children ? children(close) : items && <MenuList items={items} onDone={close} label={menuLabel ?? label} className={menuClass} />)}
    </div>
  );
}

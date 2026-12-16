import { useEffect, useId, useRef, type ReactNode, type Ref } from "react";
import type { AskTone } from "../store";

/*
 * Escape closes the dialog on top, and only that one: every open Dialog joins this list as it mounts, so the last one
 * in it is the one in front (the store's stack, or a pane's own dialog). One listener for all of them, in the bubble
 * phase, skipping a key something inside already used (defaultPrevented): an open menu or popover closes itself first
 * (useDismiss, on document, so it hears the key before this listener on window), a filter clears itself first.
 */
const open: { close: () => void }[] = [];
const onKey = (e: KeyboardEvent) => {
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const top = open[open.length - 1];
  if (!top) return;
  e.preventDefault();
  top.close();
};

/**
 * A dialog: the backdrop (a press on it closes), the box with its role and name, the head, and Escape. The head is the
 * asks' shape (.auth-head): a tinted badge (or a connection's tile in its place), the title and the line under it.
 * A dialog with a head of its own passes `head` and the id of its title in `labelledBy`, or `label`.
 */
export function Dialog({
  onClose,
  className,
  bare,
  backdrop,
  title,
  sub,
  badge,
  tone,
  tile,
  headClass,
  headEnd,
  head,
  label,
  labelledBy,
  titleId,
  footer,
  boxRef,
  children,
}: {
  onClose: () => void;
  /** classes after .dialog on the box */
  className?: string;
  /** the box is className alone, without .dialog (About draws its own) */
  bare?: boolean;
  /** a class for the backdrop as well */
  backdrop?: string;
  title?: ReactNode;
  sub?: ReactNode;
  /** the badge's icon, in .auth-badge */
  badge?: ReactNode;
  /** the badge's tint: amber (warn) or red (danger); blue without */
  tone?: AskTone;
  /** in place of the badge: a connection's tile */
  tile?: ReactNode;
  headClass?: string;
  /** after the title, at the head's right (Import from clipboard) */
  headEnd?: ReactNode;
  /** a head of its own, in place of the asks' head */
  head?: ReactNode;
  /** the dialog's name when it shows no title */
  label?: string;
  /** the id of the title in a head of its own */
  labelledBy?: string;
  /** the asks' head title's id, when something else in the dialog names it too */
  titleId?: string;
  footer?: ReactNode;
  boxRef?: Ref<HTMLDivElement>;
  children?: ReactNode;
}) {
  const id = useId();
  const tId = titleId ?? `${id}t`;
  const dId = `${id}d`;
  // the latest onClose, for the Escape list
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    const me = { close: () => closeRef.current() };
    if (!open.length) window.addEventListener("keydown", onKey);
    open.push(me);
    return () => {
      open.splice(open.indexOf(me), 1);
      if (!open.length) window.removeEventListener("keydown", onKey);
    };
  }, []);

  const asksHead = !head && title !== undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only catches clicks outside the dialog to close it; Escape is handled by the keydown listener above
    <div role="presentation" className={`backdrop${backdrop ? ` ${backdrop}` : ""}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        ref={boxRef}
        className={bare ? className : `dialog${className ? ` ${className}` : ""}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        aria-labelledby={asksHead ? tId : labelledBy}
        aria-describedby={asksHead && sub ? dId : undefined}
      >
        {asksHead ? (
          <div className={`auth-head${headClass ? ` ${headClass}` : ""}`}>
            {tile ?? <span className={`auth-badge${tone ? ` auth-badge--${tone}` : ""}`}>{badge}</span>}
            <div className="auth-head-text">
              <h2 id={tId}>{title}</h2>
              {sub && <p id={dId}>{sub}</p>}
            </div>
            {headEnd}
          </div>
        ) : (
          head
        )}
        {children}
        {footer}
      </div>
    </div>
  );
}

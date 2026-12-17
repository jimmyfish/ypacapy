import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import type { AskTone } from "../store";

/*
 * Escape closes the dialog on top, and only that one: every open Dialog joins this list as it mounts, so the last one
 * in it is the one in front (the store's stack, or a pane's own dialog). One listener for all of them, in the bubble
 * phase, skipping a key something inside already used (defaultPrevented): an open menu or popover closes itself first
 * (useDismiss, on document, so it hears the key before this listener on window), a filter clears itself first.
 */
const open: { close: () => void; box: () => HTMLElement | null }[] = [];
const onKey = (e: KeyboardEvent) => {
  if (e.key === "Tab") return trap(e);
  if (e.key !== "Escape" || e.defaultPrevented) return;
  const top = open[open.length - 1];
  if (!top) return;
  e.preventDefault();
  top.close();
};

/*
 * Tab and ⇧Tab stay in the dialog on top: the last field goes round to the first and back, and focus that got out
 * (a press on the backdrop) comes back in. The trap moves focus itself, over the list below, rather than leave it to
 * the browser: WKWebView's Tab skips buttons unless "Press Tab to highlight each item" is on. A key something inside
 * already used (an editor's indent) is left alone.
 */
const FOCUSABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"]), [contenteditable]:not([contenteditable="false"])';
const focusables = (box: HTMLElement) =>
  Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) =>
      !el.matches(':disabled, [tabindex="-1"], [inert] *') &&
      el.getClientRects().length > 0 &&
      getComputedStyle(el).visibility !== "hidden" &&
      // a radio group is one stop, as the browser has it: the checked one, or each when none is
      !(el instanceof HTMLInputElement && el.type === "radio" && !el.checked && box.querySelector(`input[type="radio"][name="${CSS.escape(el.name)}"]:checked`)),
  );
const trap = (e: KeyboardEvent) => {
  const box = open[open.length - 1]?.box();
  if (!box || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  e.preventDefault();
  const all = focusables(box);
  if (!all.length) return;
  const at = document.activeElement instanceof HTMLElement && box.contains(document.activeElement) ? document.activeElement : null;
  const n = all.length;
  let i = at ? all.indexOf(at) : -1;
  if (at && i < 0) {
    // focus on something inside that isn't a stop (the box, a row): go on from where it sits
    const after = all.findIndex((el) => at.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    i = (after < 0 ? n : after) - (e.shiftKey ? 0 : 1);
  }
  const next = !at ? (e.shiftKey ? n - 1 : 0) : (((e.shiftKey ? i - 1 : i + 1) % n) + n) % n;
  all[next].focus();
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
  // the backdrop, for the trap: the box is its child
  const back = useRef<HTMLDivElement>(null);
  // what had focus as the dialog opened, read while it renders: by its effect an autoFocus field has taken it
  const [opener] = useState(() => document.activeElement);
  useEffect(() => {
    const me = { close: () => closeRef.current(), box: () => back.current?.firstElementChild as HTMLElement | null };
    if (!open.length) window.addEventListener("keydown", onKey);
    open.push(me);
    return () => {
      open.splice(open.indexOf(me), 1);
      if (!open.length) window.removeEventListener("keydown", onKey);
      // focus goes back where it was, once the dialogs that open in this one's place (openModal) have mounted, and only
      // when focus went with this dialog (to the body) and the opener is still there, under the dialog now on top if any
      queueMicrotask(() => {
        const top = open[open.length - 1]?.box();
        const lost = !document.activeElement || document.activeElement === document.body;
        if (lost && opener instanceof HTMLElement && opener !== document.body && opener.isConnected && (!top || top.contains(opener))) opener.focus();
      });
    };
  }, [opener]);

  const asksHead = !head && title !== undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the backdrop only catches clicks outside the dialog to close it; Escape is handled by the keydown listener above
    <div ref={back} role="presentation" className={`backdrop${backdrop ? ` ${backdrop}` : ""}`} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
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

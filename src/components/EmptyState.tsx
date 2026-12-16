import "./EmptyState.css";
import type { ReactNode } from "react";
import type { IconType } from "./Icon";
import { RotateCcw, TriangleAlert, X, ico } from "./Icon";
import { keyParts } from "../lib/platform";
import { Onsen } from "./Onsen";

/**
 * Empty states: one family in three sizes (preview .hallmark/preview/empty.html). A tinted mark in water rings, like
 * the icon's onsen; the title with the thing's name in mono (<Obj>); one line; the way out as a real button. The tone
 * says why it's empty: yet (Turquoise) nothing yet, empty (River) the read worked and came back empty, match (Carrot)
 * a filter found nothing. A run's outcome uses it too: done (Emerald) says what the statement did, stop (Asphalt) what
 * happened to it, error (Alizarin) a read that failed outside the error box. Loading and .error-box keep their own.
 * The capybara (capy) only greets: no connections, no tab open.
 */
export function EmptyState({
  tone = "yet",
  icon: Icon,
  capy,
  title,
  line,
  keys,
  actions,
  extra,
  size,
}: {
  tone?: "yet" | "empty" | "match" | "done" | "stop" | "error";
  icon?: IconType;
  capy?: boolean;
  title: ReactNode;
  line?: ReactNode;
  /** shortcut, then what it runs: [["⌘↵", "the whole editor"]] */
  keys?: [string, ReactNode][];
  actions?: ReactNode;
  /** under the line: the server's own reply to a write, as <pre className="db-says es-says"> */
  extra?: ReactNode;
  /** sm: a sidebar or a list in a dialog; xl: Home */
  size?: "sm" | "xl";
}) {
  return (
    <div className={`es${size ? ` es--${size}` : ""}`} data-tone={tone}>
      {capy ? (
        <Onsen className="es-capy" still />
      ) : (
        Icon && (
          <span className="es-mark" aria-hidden="true">
            <i />
            <i />
            <Icon {...ico} />
          </span>
        )
      )}
      <strong className="es-title">{title}</strong>
      {line && <p className="es-line">{line}</p>}
      {extra}
      {keys && (
        <dl className="es-keys">
          {keys.map(([k, d]) => (
            <div key={k}>
              <dt>
                <Keys k={k} />
              </dt>
              <dd>{d}</dd>
            </div>
          ))}
        </dl>
      )}
      {actions && <div className="es-actions">{actions}</div>}
    </div>
  );
}

/** A shortcut drawn as keys: one cap per symbol on macOS (<Keys k="⇧⌘↵" />), one per word elsewhere (Ctrl Shift Enter). */
export function Keys({ k }: { k: string }) {
  return (
    <>
      {keyParts(k).map((c, i) => (
        <kbd key={i}>{c}</kbd>
      ))}
    </>
  );
}

/** A name in a title: the table, the key, the schema. */
export function Obj({ children }: { children: ReactNode }) {
  return <code className="es-obj">{children}</code>;
}

/** What was typed, as a chip; its × clears it. */
export function QueryChip({ q, label = "Clear the filter", onClear }: { q: string; label?: string; onClear: () => void }) {
  return (
    <span className="es-q">
      <code>{q}</code>
      <button type="button" className="es-q-x" aria-label={label} title={label} onClick={onClear}>
        <X {...ico} />
      </button>
    </span>
  );
}

/** A line where a list would be (no indexes, no fields): a dashed slot. */
export function EmptyRow({ icon: Icon, title, line }: { icon: IconType; title: ReactNode; line?: ReactNode }) {
  return (
    <div className="es-row">
      <Icon {...ico} />
      <p>
        <strong>{title}</strong>
        {line && <> {line}</>}
      </p>
    </div>
  );
}

/** A pane's place while it reads or runs: a spinner, what it does, and any line or button under that. bare: the pane
 * already puts it in its own .state */
export function ReadingState({ title, bare, children }: { title: string; bare?: boolean; children?: ReactNode }) {
  const empty = (
    <div className="empty">
      <span className="spinner" />
      <strong>{title}</strong>
      {children}
    </div>
  );
  return bare ? empty : <div className="state">{empty}</div>;
}

/** A read that failed: what couldn't be read, the server's reply, and Try again. says: a class added to the reply */
export function FailState({ title, error, says, onRetry }: { title: ReactNode; error: string; says?: string; onRetry: () => void }) {
  return (
    <EmptyState
      tone="error"
      icon={TriangleAlert}
      title={title}
      extra={<pre className={`db-says es-says${says ? ` ${says}` : ""}`}>{error}</pre>}
      actions={
        <button type="button" className="btn" onClick={onRetry}>
          <RotateCcw {...ico} />
          Try again
        </button>
      }
    />
  );
}

/** An Info view's place while it reads, or why it couldn't */
export function InfoState({ what, error }: { what: string; error?: string }) {
  return error ? (
    <div className="state">
      <div className="error-box">
        <strong>Could not read the {what}</strong>
        <span className="msg">{error}</span>
      </div>
    </div>
  ) : (
    <ReadingState title={`Reading the ${what}`} />
  );
}

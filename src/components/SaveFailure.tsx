import "./SaveFailure.css";
import { useState } from "react";
import type { RunOutcome } from "../types";
import { CircleAlert, icoC } from "./Icon";

export type SaveError = Extract<RunOutcome, { kind: "error" }>;

/**
 * Why a grid save failed, at the top of the inspector: the row it stopped at (by its key, else its number) or
 * "Nothing was saved", the database's words, and its full text behind Details. item: DynamoDB's items, saved as one
 * transaction, so a failed item means nothing in the save was written; one changed since the page was read says so.
 */
export function SaveFailure({ err, row, item }: { err: SaveError; row: { name: string; deleted: boolean } | null; item?: boolean }) {
  // the failure whose details are open: a new failure starts with its details closed
  const [openFor, setOpenFor] = useState<SaveError | null>(null);
  const open = openFor === err;
  const changedSince = !!item && !!row && /changed since/i.test(err.title);
  return (
    <div className="ins-fail" role="alert">
      <p className="ins-fail-head">
        <CircleAlert {...icoC("ins-fail-ico")} />
        {changedSince ? (
          <>
            <strong>Item {row.name} changed since this page was read.</strong>{" "}
            <span>DynamoDB refused the change and nothing in this save was written: it all goes as one transaction. Read the page again to see it as it is.</span>
          </>
        ) : (
          <>
            <strong>{row ? `${item ? "Item" : "Row"} ${row.name} ${row.deleted ? "wasn't deleted" : "wasn't saved"}.` : "Nothing was saved."}</strong> <span>{err.title || err.message}</span>
            {item && row && <span> Nothing in this save was written: it all goes as one transaction.</span>}
          </>
        )}
        {err.hint && !changedSince && <span className="ins-fail-hint"> {err.hint}</span>}
        {err.says && (
          <>
            {" "}
            <button type="button" className="ins-fail-more" aria-expanded={open} onClick={() => setOpenFor(open ? null : err)}>
              {open ? "Hide details" : "Details"}
            </button>
          </>
        )}
      </p>
      {open && err.says && <pre className="db-says">{err.says}</pre>}
    </div>
  );
}

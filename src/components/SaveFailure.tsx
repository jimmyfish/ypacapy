import "./SaveFailure.css";
import { useState } from "react";
import type { RunOutcome } from "../types";
import type { FailWords } from "../lib/edit";
import { CircleAlert, icoC } from "./Icon";

export type SaveError = Extract<RunOutcome, { kind: "error" }>;

/**
 * Why a grid save failed, at the top of the inspector: the row it stopped at (by its key, else its number) or
 * "Nothing was saved", the database's words, and its full text behind Details. rowWord: what a row is called (the
 * grid's EditWay's row). words: how the engine's save speaks of a failed row (EditWay's failed: DynamoDB's items,
 * saved as one transaction, so a failed item means nothing in the save was written; one changed since the page was
 * read says so).
 */
export function SaveFailure({ err, row, rowWord, words }: { err: SaveError; row: { name: string; deleted: boolean } | null; rowWord: string; words?: FailWords }) {
  // the failure whose details are open: a new failure starts with its details closed
  const [openFor, setOpenFor] = useState<SaveError | null>(null);
  const open = openFor === err;
  const Row = rowWord.charAt(0).toUpperCase() + rowWord.slice(1);
  const changedSince = !!words && !!row && words.changed.match.test(err.title);
  return (
    <div className="ins-fail" role="alert">
      <p className="ins-fail-head">
        <CircleAlert {...icoC("ins-fail-ico")} />
        {changedSince ? (
          <>
            <strong>
              {Row} {row.name} changed since this page was read.
            </strong>{" "}
            <span>{words.changed.line}</span>
          </>
        ) : (
          <>
            <strong>{row ? `${Row} ${row.name} ${row.deleted ? "wasn't deleted" : "wasn't saved"}.` : "Nothing was saved."}</strong> <span>{err.title || err.message}</span>
            {words && row && <span>{words.whole}</span>}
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

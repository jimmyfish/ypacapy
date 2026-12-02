import "./SaveFailure.css";
import { useEffect, useState } from "react";
import type { RunOutcome } from "../types";
import { CircleAlert, icoC } from "./Icon";

export type SaveError = Extract<RunOutcome, { kind: "error" }>;

/**
 * Why a grid save failed, at the top of the inspector: the row it stopped at (by its key, else its number) or
 * "Nothing was saved", the database's words, and its full text behind Details.
 */
export function SaveFailure({ err, row }: { err: SaveError; row: { name: string; deleted: boolean } | null }) {
  const [open, setOpen] = useState(false);
  // a new failure starts with its details closed
  useEffect(() => setOpen(false), [err]);
  return (
    <div className="ins-fail" role="alert">
      <p className="ins-fail-head">
        <CircleAlert {...icoC("ins-fail-ico")} />
        <strong>{row ? `Row ${row.name} ${row.deleted ? "wasn't deleted" : "wasn't saved"}.` : "Nothing was saved."}</strong> <span>{err.title || err.message}</span>
        {err.hint && <span className="ins-fail-hint"> {err.hint}</span>}
        {err.says && (
          <>
            {" "}
            <button type="button" className="ins-fail-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
              {open ? "Hide details" : "Details"}
            </button>
          </>
        )}
      </p>
      {open && err.says && <pre className="db-says">{err.says}</pre>}
    </div>
  );
}

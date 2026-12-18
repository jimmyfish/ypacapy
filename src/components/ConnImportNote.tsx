import "./ConnImportNote.css";
import { useState } from "react";
import { MISSING_LABEL, type ImportSeed } from "../lib/connImport";
import { ClipboardCheck, FileDown, Pencil, TriangleAlert, X, ico, icoC } from "./Icon";

/** "a", "a and b", "a, b and c" */
const andList = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

/** The note under New connection's head after an import: what it filled, from which keys, and what wasn't there. `guess`:
 *  the engine wasn't there, so the form's PostgreSQL is a guess. In a Review from the import list, `changed` names what
 *  differs from the clipboard's values and `onUndo` puts them back. `from`: a .ypacapy file's name, when the import came
 *  from one (it has no keys to show) */
export function ConnImportNote({ imported, from, guess, onHide, changed = [], onUndo }: { imported: ImportSeed; from?: string; guess: boolean; onHide: () => void; changed?: string[]; onUndo?: () => void }) {
  const { cand } = imported;
  // its keys list starts closed
  const [impKeys, setImpKeys] = useState(false);
  // "a Laravel .env", "key and value rows", "JSON" (rows and JSON take no "a"), as the import list says it
  const impFrom = imported.label === "key and value rows" || imported.label === "JSON" ? imported.label : `a ${imported.label}`;
  return (
    <div className="cxn-imp" role="status">
      <div className="cxn-imp-top">
        {from ? <FileDown {...icoC("cxn-imp-ico")} /> : <ClipboardCheck {...icoC("cxn-imp-ico")} />}
        <p>
          <strong>Filled from {from ?? "the clipboard"}.</strong>{" "}
          {from ? null : cand.keys.length === 0 ? (
            <>From {impFrom}.</>
          ) : (
            <>
              {cand.keys.length} {cand.keys.length === 1 ? "key" : "keys"}
              {cand.prefix ? (
                <>
                  {" "}
                  starting with <code>{cand.prefix}</code>,
                </>
              ) : null}{" "}
              from {impFrom}.
            </>
          )}
        </p>
        {!from && (
          <button type="button" className="btn btn--quiet cxn-imp-more" aria-expanded={impKeys} aria-controls="c-imp-map" onClick={() => setImpKeys(!impKeys)}>
            {impKeys ? "Hide keys" : "Show keys"}
          </button>
        )}
        <button type="button" className="icon-btn cxn-imp-x" aria-label="Hide this note" title="Hide this note" onClick={onHide}>
          <X {...ico} />
        </button>
      </div>
      {cand.missing.length > 0 && (
        <p className="cxn-imp-miss">
          <TriangleAlert {...ico} />
          <span>
            Not in the clipboard: {andList(cand.missing.map((m) => MISSING_LABEL[m]))}.{guess ? " PostgreSQL is only a guess, so check it." : ""}
          </span>
        </p>
      )}
      <dl className="cxn-imp-map" id="c-imp-map" hidden={!impKeys}>
        {cand.keys.map((k) => (
          <div key={k.key}>
            <dt>
              <code>{k.key}</code>
            </dt>
            <dd>
              {k.to}
              {k.note && <small>{k.note}</small>}
            </dd>
          </div>
        ))}
        {imported.unused.length > 0 && (
          <div className="cxn-imp-unused">
            <dt>Not used</dt>
            <dd>
              {imported.unused.map((u) => (
                <code key={u}>{u}</code>
              ))}
            </dd>
          </div>
        )}
      </dl>
      {changed.length > 0 && (
        <p className="cxn-imp-chg">
          <Pencil {...ico} />
          <span>You changed {andList(changed)} here. It goes back to the list unsaved.</span>
          <button type="button" className="btn btn--quiet" onClick={onUndo}>
            {from ? "Put back the file's values" : "Put back the clipboard's values"}
          </button>
        </p>
      )}
    </div>
  );
}

import "./DdlDialog.css";
import { useEffect, useRef, useState } from "react";
import { useStore, type Modal } from "../store";
import { api, errText } from "../lib/api";
import { caps } from "../lib/caps";
import { useCopied } from "../lib/copyText";
import type { Ddl } from "../types";
import { Dialog } from "./Dialog";
import { DdlListing } from "./DdlListing";
import { Check, Copy, Eye, RotateCcw, SquareCode, SquareFunction, SquareTerminal, ico } from "./Icon";

/**
 * Show DDL on a view or a routine (T28): they have no tab of their own, so the statement opens in the code dialog
 * (the diagram's Mermaid dialog shape), read when it opens. Copy, Open in a console, Close.
 */
export function DdlDialog({ m, onClose }: { m: Extract<Modal, { kind: "ddl" }>; onClose: () => void }) {
  const conn = useStore((s) => s.conns.find((c) => c.id === m.connId));
  // a procedure is the tree's own word where it lists them apart (SQL Server); a function the engine's (DuckDB's macros)
  const proc = useStore((s) => m.what === "routine" && !!s.sessions[m.connId]?.tree[m.schema]?.data?.procedures?.includes(m.name));
  const [ddl, setDdl] = useState<Ddl | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const { copied, copy } = useCopied();
  const read = () => {
    setDdl(null);
    setErr(null);
    api.objectDdl(m.connId, m.database, m.schema, { kind: m.what === "view" ? "view" : "routine", name: m.name }).then(setDdl, (e) => setErr(errText(e)));
  };
  useEffect(read, [m.connId, m.database, m.schema, m.name, m.what]);
  // Copy can't take the focus while there's nothing to copy: it takes it once the text is in
  const copyBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (ddl) copyBtn.current?.focus();
  }, [ddl]);

  const word = m.what === "view" ? "A view" : proc ? "A procedure" : caps(conn?.engine).relational?.functions === "Macros" ? "A macro" : "A function";
  const Badge = m.what === "view" ? Eye : proc ? SquareTerminal : SquareFunction;
  const sub = `${word} in ${m.schema}.${ddl ? ` ${ddl.source}` : ""}`;
  const toConsole = () => {
    if (!ddl) return;
    onClose();
    useStore.getState().newQueryTab(ddl.text, `${m.name} DDL`);
  };

  return (
    <Dialog className="auth ask ddl-dlg" badge={<Badge {...ico} />} title={m.name} sub={sub} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (ddl) void copy(ddl.text, "the DDL");
        }}
      >
        <div className="ask-what ddl-dlg-card">
          {ddl ? (
            <DdlListing text={ddl.text} engine={conn?.engine} label={`DDL of ${m.name}`} />
          ) : err ? (
            <div className="error-box">
              <strong>Couldn't read the DDL</strong>
              <span className="msg">{err}</span>
              <div className="actions">
                <button type="button" className="btn" onClick={read}>
                  <RotateCcw {...ico} />
                  Try again
                </button>
              </div>
            </div>
          ) : (
            <div className="empty">
              <span className="spinner" />
              <strong>Reading the DDL</strong>
            </div>
          )}
        </div>
        <footer className="ddl-dlg-actions">
          <button type="button" className="btn auth-btn ask-alt" title="A new query tab with this text. Nothing runs until you hit Run" disabled={!ddl} onClick={toConsole}>
            <SquareCode {...ico} />
            Open in a console
          </button>
          <span className="grow" />
          <button type="button" className="btn auth-btn" onClick={onClose}>
            Close
          </button>
          <button ref={copyBtn} type="submit" className="btn auth-btn auth-btn--primary" disabled={!ddl} data-copied={copied() || undefined}>
            {copied() ? <Check {...ico} /> : <Copy {...ico} />}
            {copied() ? "Copied" : "Copy"}
          </button>
        </footer>
      </form>
    </Dialog>
  );
}

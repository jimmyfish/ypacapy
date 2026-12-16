import type { ReactNode } from "react";
import { runIdOf } from "../lib/runState";
import { shellPretty } from "../lib/bson";
import type { FamilySpec, ResultView } from "../lib/engines";
import type { QueryTab, ResultSet, RunOutcome } from "../types";
import { ShellText } from "./ResultCells";
import { DocsActions } from "./ResultExport";
import { Toolbar } from "./ResultTools";
import { CircleCheck, CircleSlash } from "./Icon";
import { EmptyState, Obj } from "./EmptyState";
import { DocCards } from "./DocCards";
import { SegThumb } from "./SegThumb";

/*
 * A query tab's done run as a family shows it before the shared table (QueryResults' rowsBody): a REST engine's
 * response or hits, a Redis reply, MongoDB's documents. components/familyUi.tsx says which family has which. Their
 * classes are QueryResults.css's.
 *
 * The bodies are called, not rendered as components: each gives the `.state` it always gave, so React keeps that div
 * (and an EmptyState in it) from one state to the next, as it did when they were one if-else chain.
 */

/** The result-set picker on a run with more than one: Result 1, Result 2, … in the engine's noun */
export function ResultSetSeg({ sets, shown, onPick, noun, label = noun }: { sets: ResultSet[]; shown?: ResultSet; onPick: (i: number) => void; noun: string; label?: string }) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: a segmented control; a <fieldset> brings UA border, padding and min-width that would shift the seg
    <div className="seg" role="group" aria-label={label}>
      {sets.map((_, i) => (
        <button key={i} type="button" aria-pressed={shown === sets[i]} onClick={() => onPick(i)}>
          {noun} {i + 1}
        </button>
      ))}
      <SegThumb />
    </div>
  );
}

/** A write that says what it did, with the server's reply under it */
export function WriteDone({ title, line, says }: { title: ReactNode; line?: ReactNode; says?: string }) {
  return (
    <div className="state">
      <EmptyState tone="done" icon={CircleCheck} title={title} line={line} extra={says !== undefined && <pre className="db-says es-says">{says}</pre>} />
    </div>
  );
}

export type Done = Extract<RunOutcome, { kind: "done" }>;

/** What a finished run's view draws on, worked out once in QueryResults */
export interface DoneView {
  tab: QueryTab;
  o: Done;
  fam: FamilySpec;
  /** the sets as they came (a REST engine's reply and hits, MongoDB's BSON), and as columns and rows */
  raw: ResultSet[];
  sets: ResultSet[];
  shown?: ResultSet;
  shownIdx: number;
  onPick: (i: number) => void;
  as: ResultView;
  /** the JSON | Table | Response (or Raw) picker; nothing on SQL */
  asSeg: ReactNode;
  pager: ReactNode;
  /** a REST engine's hits or points as their cards show them; none when the reply has no documents */
  restDocs: unknown[] | undefined;
  /** a line above the rows (DynamoDB: the scan it was, what it read, and the index a Query could use) */
  above?: ReactNode;
  /** a write's own Done, in its engine's words (DynamoDB: Updated 1 item in orders); none: the shared one */
  written?: ReactNode;
}

/** Elasticsearch, OpenSearch and Qdrant: a write, the response as the server sent it, or the hits as cards; undefined
 *  leaves the rest to the table */
export function restBody({ tab, o, fam, raw, sets, shown, shownIdx, onPick, as, asSeg, restDocs }: DoneView): ReactNode {
  const rest = fam.rest;
  if (!rest) return undefined;
  // Elasticsearch: a write says what it did, with the server's reply under it
  if (!o.lastIsQuery) return <WriteDone title={rest.writeTitle(raw[raw.length - 1]?.raw)} line={rest.writeNote} says={raw[raw.length - 1]?.raw || undefined} />;
  if (shown && as === "raw")
    return (
      <div className="state">
        <Toolbar>
          {sets.length > 1 ? (
            <ResultSetSeg sets={sets} shown={shown} onPick={onPick} noun="Request" />
          ) : (
            <span className="muted">As the server sent it</span>
          )}
          {asSeg}
        </Toolbar>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: focusable so the long response scrolls by keyboard */}
        <pre className="code docs raw" role="document" tabIndex={0} aria-label={`Response to ${tab.title}`}>
          {(raw[shownIdx]?.raw ?? "").split("\n").map((l, i) => (
            <span key={i} className="l">
              {shown.columns.length && !restDocs ? l : <ShellText s={l} />}
            </span>
          ))}
        </pre>
      </div>
    );
  if (shown && fam.docs && as === "json" && restDocs)
    return (
      <div className="state">
        <Toolbar>
          {asSeg}
          {sets.length > 1 && <ResultSetSeg sets={sets} shown={shown} onPick={onPick} noun="Request" />}
          <DocsActions set={shown} exportName={tab.title} formats={fam.docs} />
        </Toolbar>
        {shown.note && <p className="el-from">{shown.note}</p>}
        <DocCards key={`${runIdOf(tab.run)}:${shownIdx}`} docs={restDocs} label={`${rest.cards} of ${tab.title}`} json extra={rest.noun ? { noun: rest.noun } : undefined} />
      </div>
    );
  return undefined;
}

/** Redis: a write, a nil, or the reply as redis-cli prints it; undefined leaves the rest to the table */
export function redisBody({ tab, o, sets, shown, onPick, as, asSeg }: DoneView): ReactNode {
  // Redis: a write says what it did, with the reply as redis-cli prints it
  if (!o.lastIsQuery) return <WriteDone title={[...o.messages].reverse().find((m) => / replied /.test(m.text))?.text ?? "Done"} says={shown?.raw} />;
  // Redis: the reply was nil (the key does not exist)
  if (shown?.raw === "(nil)")
    return (
      <div className="state">
        <EmptyState tone="empty" icon={CircleSlash} title={<Obj>(nil)</Obj>} line="No value: the key does not exist, or it expired." />
      </div>
    );
  if (shown && as === "raw")
    return (
      <div className="state">
        <Toolbar>
          {sets.length > 1 ? (
            <ResultSetSeg sets={sets} shown={shown} onPick={onPick} noun="Reply" />
          ) : (
            <span className="muted">As redis-cli prints it</span>
          )}
          {asSeg}
        </Toolbar>
        {/* biome-ignore lint/a11y/noNoninteractiveTabindex: focusable so the long reply scrolls by keyboard */}
        <pre className="code docs raw" role="document" tabIndex={0} aria-label={`Reply to ${tab.title}`}>
          {(shown.raw ?? "").split("\n").map((l, i) => {
            const m = /^(\s*\d+[)#] )+/.exec(l);
            return (
              <span key={i} className="l">
                {m && <span className="idx">{m[0]}</span>}
                <span className={/^"/.test(l.slice(m?.[0].length ?? 0)) ? "j-str" : /^\((integer|double)\)/.test(l.slice(m?.[0].length ?? 0)) ? "j-num" : undefined}>{l.slice(m?.[0].length ?? 0)}</span>
              </span>
            );
          })}
        </pre>
      </div>
    );
  return undefined;
}

/** MongoDB: a write, or the documents as mongosh prints them; undefined leaves the rest to the table */
export function mongoBody({ tab, o, shown, shownIdx, as, asSeg, pager }: DoneView): ReactNode {
  // MongoDB: a write says what it changed, with the server's own reply under it
  if (o.affected !== null) return <WriteDone title={o.messages[0]?.text ?? "Done"} says={shown?.docs?.[0] !== undefined ? shellPretty(shown.docs[0]) : undefined} />;
  if (shown && as === "json")
    return (
      <div className="state">
        <Toolbar>
          {asSeg}
          {shown.truncated ? <span className="muted">First {shown.rows.length} documents; the rest were left unread</span> : <span className="muted">{shown.rows.length} documents</span>}
          {pager}
        </Toolbar>
        <DocCards key={`${runIdOf(tab.run)}:${shownIdx}`} docs={shown.docs ?? []} label={`Documents of ${tab.title}`} />
      </div>
    );
  return undefined;
}

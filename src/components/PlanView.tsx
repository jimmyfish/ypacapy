import "./PlanView.css";
import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useStore } from "../store";
import { api } from "../lib/api";
import { caps } from "../lib/caps";
import { useCopied } from "../lib/copyText";
import { glide } from "../lib/motion";
import { fullScan, parsePlan, rowsOff, selfCost, topStep, type Plan, type PlanStep } from "../lib/plan";
import { duration } from "../lib/time";
import { isWrite, stripLead } from "../lib/writeTag";
import { lostRun, type Conn, type Engine, type PlanRun, type QueryTab } from "../types";
import { Toolbar } from "./ResultTools";
import { RunBody } from "./RunBody";
import { Elapsed } from "./RunKit";
import { SegThumb } from "./SegThumb";
import { EmptyState, Obj } from "./EmptyState";
import { Check, ChevronRight, Copy, FileCode, Info, ListTree, Timer, TriangleAlert, ico } from "./Icon";

/*
 * Explain's Plan tab (T30): the plan as a tree, each step with its own cost (its total minus the steps under it) and
 * its share of the plan, and the planner's row guess. It opens on the costliest step (with ANALYZE: the slowest),
 * picked, with its details on the right; with no costs (SQLite) on the first full scan. Carets fold a step's rows
 * away and the rows glide; the arrow keys walk the tree. Raw shows the plan as the server sent it, Copy copies that.
 */

type Done = Extract<PlanRun, { status: "done" }>;

/** each plan's parse, once per answer: the Plan tab and its meta both read it. A string: why it couldn't be read */
const parsed = new WeakMap<Done, Plan | string>();
function planOf(p: Done): Plan | string | null {
  if (p.outcome.kind !== "done") return null;
  let v = parsed.get(p);
  if (v === undefined) {
    try {
      v = parsePlan(p.form, p.outcome.sets, p.analyze);
    } catch (e) {
      v = e instanceof Error ? e.message : String(e);
    }
    parsed.set(p, v);
  }
  return v;
}

/** a cost: tenths below 100, whole numbers from there */
const f1 = (v: number) => (v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1));
/** the planner's row guess, "~38"; "" where the engine gives none */
const guess = (v: number | null) => (v === null ? "" : v === 0 ? "0" : `~${v < 10 ? +v.toFixed(1) : Math.round(v).toLocaleString()}`);
const count = (n: number) => n.toLocaleString();
/** a time the server measured, in ms */
const msText = (v: number) => (v < 1 ? "under 1 ms" : v < 10 ? `${v.toFixed(1)} ms` : v < 1000 ? `${Math.round(v)} ms` : duration(Math.round(v)));

/** One step of the tree, flattened in order: id is its path of kid indexes ("0.1.2"), as topStep gives it */
type Row = { id: string; depth: number; s: PlanStep; self: number | null; kids: number };
function flatten(plan: Plan): Row[] {
  const out: Row[] = [];
  const walk = (s: PlanStep, id: string, depth: number) => {
    out.push({ id, depth, s, self: selfCost(s), kids: s.kids.length });
    s.kids.forEach((k, i) => {
      walk(k, `${id}.${i}`, depth + 1);
    });
  };
  plan.steps.forEach((s, i) => {
    walk(s, String(i), 0);
  });
  return out;
}

function Name({ s }: { s: PlanStep }) {
  return (
    <>
      {s.op}
      {s.on && (
        <>
          {" "}
          <span className="xp-on">{s.on}</span>
        </>
      )}
    </>
  );
}

/** The engine's word for itself in the notes and the toast: Postgres, not PostgreSQL */
const wordOf = (e: Engine) => caps(e).says ?? caps(e).name;

/** The line under the tree: what ran (nothing, for a plain EXPLAIN) and how to read the figures, in the engine's words.
 *  write: the statement's first word when it writes (DELETE), for the notes that say what happened to it */
function noteOf(e: Engine, p: Done, write: string | null): string {
  const word = wordOf(e);
  if (write) {
    if (!p.analyze) {
      const then = caps(e).explain !== "analyze" ? "" : e === "mysql" || e === "mariadb" ? " Run with ANALYZE asks, times it and rolls it back where the table can." : " Run with ANALYZE asks, times it and rolls it back.";
      return `Plain EXPLAIN: the ${write} was planned, not run. Nothing changed, so the guard didn't ask.${then}`;
    }
    return p.rolledBack ? `EXPLAIN ANALYZE ran the ${write} inside a transaction and rolled it back, so nothing changed.` : `EXPLAIN ANALYZE ran the ${write} for real to time it, so its changes stay.`;
  }
  const timed = "EXPLAIN ANALYZE ran the query to time each step. Its rows weren't kept. A step's time is its own, the steps under it left out.";
  switch (e) {
    case "mysql":
      return p.analyze ? "EXPLAIN ANALYZE (MySQL 8.0.18 or later) ran the query to time each step. Its rows weren't kept. A step's time is its own, the steps under it left out." : "MySQL's tree, from EXPLAIN FORMAT=TREE (MySQL 8.0.16 or later). A step under a nested loop runs once per outer row; its cost here is for all of them.";
    case "mariadb":
      return p.analyze ? "ANALYZE FORMAT=JSON ran the query to time each step. Its rows weren't kept." : "MariaDB's plan, from EXPLAIN FORMAT=JSON. Nothing ran and no row was read. Costs are its own units, not ms.";
    case "sqlite":
      return "SQLite's EXPLAIN QUERY PLAN says what it does, with no costs or row guesses. SCAN reads every row; SEARCH goes through an index.";
    case "cockroach":
      return p.analyze ? "EXPLAIN ANALYZE ran the query to time each step. Its rows weren't kept." : "CockroachDB's EXPLAIN gives row guesses but no costs. Nothing ran and no row was read.";
    case "duckdb":
      return p.analyze ? timed : "Plain EXPLAIN: DuckDB planned it. Nothing ran and no row was read. Its row guesses come without costs.";
    default:
      return p.analyze ? timed : `Plain EXPLAIN: ${word} planned it. Nothing ran and no row was read. Costs are the planner's own units, not ms.`;
  }
}

/** The Plan tab's chip and timing on the results strip, as RunMeta is the run's */
export function PlanMeta({ plan }: { plan: PlanRun }) {
  let chip: [string, string, string | null];
  if (plan.status === "running") chip = ["dim", plan.analyze ? "Running" : "Planning", null];
  else if (plan.status === "none") chip = ["dim", "Not planned", null];
  else {
    const o = plan.outcome;
    const p = planOf(plan);
    chip =
      o.kind === "error"
        ? ["fail", lostRun(o) ? "Disconnected" : "Error", duration(o.ms)]
        : o.kind === "cancelled"
          ? ["dim", o.timeout ? "Timed out" : "Cancelled", null]
          : o.kind !== "done" || typeof p !== "object" || !p
            ? ["fail", "Error", null]
            : plan.analyze
              ? ["ok", "OK", msText(p.executionMs ?? o.ms)]
              : ["ok", "Planned", msText(p.planningMs ?? o.ms)];
  }
  return (
    <span className="push meta">
      <span className={chip[0]}>{chip[1]}</span>
      {chip[2] && <span className="dim">{chip[2]}</span>}
    </span>
  );
}

/** "There's no plan for CREATE INDEX": the statement's words in mono */
function whyTitle(why: string): ReactNode {
  const m = /^(There's no plan for )(.+?)\.?$/.exec(why);
  return m ? (
    <>
      {m[1]}
      <Obj>{m[2]}</Obj>
    </>
  ) : (
    why
  );
}

/**
 * The Plan tab's body for the tab's plan: planning (or running it, with ANALYZE), nothing to plan, the server's error
 * as the Results tab shows one, stopped, or the plan. onExplain: Explain again at the cursor (the stale banner).
 */
export function PlanView({ tab, conn, onExplain }: { tab: QueryTab; conn: Conn; onExplain?: () => void }) {
  const p = tab.plan;
  if (!p) return null;
  const st = useStore.getState();
  if (p.status === "none")
    return (
      <div className="state">
        <EmptyState icon={ListTree} title={whyTitle(p.why)} line={/^There's no plan for /.test(p.why) ? "Put the cursor on a SELECT, INSERT, UPDATE or DELETE and Explain again." : undefined} />
      </div>
    );
  // the same statement again, as it went (the stopped screen, CockroachDB's Run again, after Reconnect)
  const again = () => void st.explain(tab.id, { stmt: p.stmt, analyze: p.analyze });
  const plan = p.status === "done" ? planOf(p) : null;
  return (
    <RunBody
      conn={conn}
      busy={p.status === "running"}
      o={p.status === "done" ? p.outcome : undefined}
      reading={{
        title: p.analyze ? `Running it on ${conn.name} to time each step` : `Planning on ${conn.name}`,
        children:
          p.status === "running" && p.analyze ? (
            <>
              <span>
                <Elapsed since={p.startedAt} />. Its rows aren't kept
              </span>
              <button type="button" className="btn" onClick={() => void api.cancelQuery(p.runId)}>
                Cancel
              </button>
            </>
          ) : (
            <span>Only EXPLAIN. Nothing runs</span>
          ),
      }}
      reread={again}
      again={p.analyze ? "Run with ANALYZE again" : "Explain again"}
      onRetry={again}
    >
      {p.status !== "done" || plan === null ? null : typeof plan === "string" ? (
        <div className="state">
          <EmptyState tone="error" icon={ListTree} title="Couldn't read the plan" line={plan} />
        </div>
      ) : !plan.steps.length ? (
        <div className="state">
          <EmptyState tone="empty" icon={ListTree} title="The plan came back empty" />
        </div>
      ) : (
        <PlanBody key={p.runId} tab={tab} conn={conn} run={p} plan={plan} onExplain={onExplain} />
      )}
    </RunBody>
  );
}

function PlanBody({ tab, conn, run, plan, onExplain }: { tab: QueryTab; conn: Conn; run: Done; plan: Plan; onExplain?: () => void }) {
  const st = useStore.getState();
  const can = caps(conn.engine);
  const word = wordOf(conn.engine);
  const analyze = plan.analyze;
  const rows = useMemo(() => flatten(plan), [plan]);
  // what the tree reads by: each step's own cost, or with ANALYZE its own time (as topStep picks the top one)
  const timed = analyze && rows.some((r) => r.s.actual !== null);
  const val = (r: Row) => (timed ? (r.s.actual?.ms ?? null) : r.self);
  const sum = rows.reduce((a, r) => a + (val(r) ?? 0), 0);
  const topId = useMemo(() => topStep(plan)?.join(".") ?? null, [plan]);
  const top = topId === null ? undefined : rows.find((r) => r.id === topId);
  const firstScan = rows.find((r) => fullScan(r.s));
  const [as, setAs] = useState<"tree" | "raw">("tree");
  const [picked, setPicked] = useState(() => (top ?? firstScan ?? rows[0]).id);
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const { copied, copy } = useCopied();
  const body = useRef<HTMLTableSectionElement>(null);
  // after a pick or a fold, the focus goes to the step's name (or its caret), once React has drawn it
  const focusTo = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!focusTo.current) return;
    body.current?.querySelector<HTMLElement>(focusTo.current)?.focus();
    focusTo.current = null;
  });
  const hidden = (id: string) => [...folded].some((f) => id.startsWith(`${f}.`));
  const shown = rows.filter((r) => !hidden(r.id));
  const at = rows.find((r) => r.id === picked) ?? rows[0];

  const pick = (id: string) => {
    setPicked(id);
    focusTo.current = `[data-xp-pick="${id}"]`;
  };
  // folding glides the rows under it, as the sidebar tree does; a pick under it moves up to it
  const fold = (id: string, shut: boolean, focus: string) => {
    focusTo.current = focus;
    glide(
      body.current,
      () => {
        setFolded((f) => {
          const n = new Set(f);
          if (shut) n.add(id);
          else n.delete(id);
          return n;
        });
        if (shut && picked.startsWith(`${id}.`)) setPicked(id);
      },
      ":scope > tr",
    );
  };
  // the head's step: the folds over it open, and it's picked
  const goTo = (id: string) => {
    const over = [...folded].filter((f) => id.startsWith(`${f}.`));
    if (over.length)
      glide(
        body.current,
        () =>
          setFolded((f) => {
            const n = new Set(f);
            for (const x of over) n.delete(x);
            return n;
          }),
        ":scope > tr",
      );
    pick(id);
  };
  const onKey = (e: KeyboardEvent<HTMLTableSectionElement>) => {
    const ids = shown.map((r) => r.id);
    const i = ids.indexOf(picked);
    const go = (id: string) => {
      e.preventDefault();
      pick(id);
    };
    if (e.key === "ArrowDown" && i < ids.length - 1) go(ids[i + 1]);
    else if (e.key === "ArrowUp" && i > 0) go(ids[i - 1]);
    else if (e.key === "ArrowLeft") {
      if (at.kids && !folded.has(at.id)) {
        e.preventDefault();
        fold(at.id, true, `[data-xp-pick="${at.id}"]`);
      } else if (at.id.includes(".")) go(at.id.replace(/\.\d+$/, ""));
    } else if (e.key === "ArrowRight" && folded.has(at.id)) {
      e.preventDefault();
      fold(at.id, false, `[data-xp-pick="${at.id}"]`);
    }
  };

  const root = plan.steps[0];
  const hasGuess = rows.some((r) => r.s.rows !== null);
  const shares = rows.some((r) => val(r) !== null);
  const cols = analyze ? [...(hasGuess ? ["Rows, guessed"] : []), "Rows", "Loops", "Time"] : [...(hasGuess ? ["Rows, guessed"] : []), ...(plan.costs ? ["Cost"] : [])];
  const unit = timed ? "time" : "cost";
  const write = isWrite(conn.engine, run.stmt) ? (/^\w+/.exec(stripLead(run.stmt))?.[0].toUpperCase() ?? null) : null;
  const json = run.form === "pgJson" || run.form === "mariaJson" || run.form === "duckJson";

  const head = !top ? (
    // no costs (SQLite, CockroachDB without ANALYZE): the first full scan, if there is one
    <p className="xp-top">
      {firstScan ? (
        <>
          <span className="xp-top-k">Full scan</span>
          <button type="button" className="xp-top-name" onClick={() => goTo(firstScan.id)}>
            <Name s={firstScan.s} />
          </button>
          <span className="xp-top-v">reads every row. {word} gives no costs</span>
        </>
      ) : (
        <span className="xp-top-k">No full scan. {word} gives no costs</span>
      )}
    </p>
  ) : (
    <>
      <p className="xp-top">
        <span className="xp-top-k">{timed ? "Slowest step" : "Costliest step"}</span>
        <button type="button" className="xp-top-name" onClick={() => goTo(top.id)}>
          <Name s={top.s} />
        </button>
        <span className="xp-top-v">
          <strong>{sum ? Math.round(((val(top) ?? 0) / sum) * 100) : 0}%</strong> of the {unit}
        </span>
      </p>
      <dl className="sz-legend xp-figs">
        {(analyze
          ? [
              ["Execution", plan.executionMs === null ? null : msText(plan.executionMs)],
              ["Planning", plan.planningMs === null ? null : msText(plan.planningMs)],
              ["Rows", root.actual ? count(root.actual.rows) : null],
            ]
          : [
              ["Total cost", root.cost ? f1(root.cost.total) : null],
              ["Rows, guessed", root.rows === null ? null : guess(root.rows)],
              ["Planning", plan.planningMs === null ? null : msText(plan.planningMs)],
            ]
        )
          .filter((f): f is [string, string] => f[1] !== null)
          .map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
      </dl>
    </>
  );

  const off = analyze ? rowsOff(at.s) : null;
  const kv: [string, string][] = [];
  if (at.s.cost) kv.push(["Cost of this step", f1(at.self ?? 0)], ["With the steps under it", f1(at.s.cost.total)]);
  if (at.s.rows !== null) kv.push(["Rows, guessed", guess(at.s.rows)]);
  if (analyze && at.s.actual) kv.push(["Time", `${at.s.actual.ms.toFixed(1)} ms`], ["Rows", count(at.s.actual.rows)], ["Loops", count(at.s.actual.loops)]);
  const stats = conn.engine === "mysql" || conn.engine === "mariadb" ? "ANALYZE TABLE" : "ANALYZE";

  return (
    <div className="state xp-state">
      <Toolbar>
        <div className="xp-tools">
          {/* biome-ignore lint/a11y/useSemanticElements: a segmented control; a <fieldset> brings UA border, padding and min-width that would shift the seg */}
          <span className="seg" role="group" aria-label="Show the plan as">
            <button type="button" aria-pressed={as === "tree"} onClick={() => setAs("tree")}>
              <ListTree {...ico} />
              Tree
            </button>
            <button type="button" aria-pressed={as === "raw"} onClick={() => setAs("raw")}>
              <FileCode {...ico} />
              Raw
            </button>
            <SegThumb />
          </span>
          <button type="button" className="icon-btn" title="Copy the plan as the server sent it" aria-label="Copy the plan" data-copied={copied() || undefined} onClick={() => void copy(plan.raw, `the plan as ${word} sent it${json ? " (JSON)" : ""}`)}>
            {copied() ? <Check {...ico} /> : <Copy {...ico} />}
          </button>
          {can.explain === "analyze" && (
            <button type="button" className="btn" title="Runs the statement to time each step. Its rows aren't kept" disabled={analyze || tab.run.status === "running"} onClick={() => void st.explain(tab.id, { stmt: run.stmt, analyze: true })}>
              <Timer {...ico} />
              <span>Run with ANALYZE</span>
            </button>
          )}
        </div>
      </Toolbar>
      {tab.sql !== run.tabSql && (
        <p className="xp-stale">
          <Info {...ico} />
          <span>You changed the SQL after this plan.</span>
          {onExplain && (
            <button type="button" className="btn btn--quiet" onClick={onExplain}>
              Explain again
            </button>
          )}
        </p>
      )}
      <div className="xp-head">{head}</div>
      {as === "tree" ? (
        <div className={`xp-split${!plan.costs && !analyze ? " xp-split--nocost" : ""}`}>
          <div className="grid-wrap xp-wrap" tabIndex={-1}>
            <table className="grid xp-grid" aria-label="Plan steps">
              <thead>
                <tr>
                  <th scope="col">Step</th>
                  {cols.map((c) => (
                    <th scope="col" className="num" key={c}>
                      {c}
                    </th>
                  ))}
                  {shares && (
                    <th scope="col" className="xp-share-h">
                      <span className="sr-only">Share of the {unit}</span>
                    </th>
                  )}
                </tr>
              </thead>
              {/* biome-ignore lint/a11y/noNoninteractiveElementInteractions: one handler for the rows' keys; the focus sits on the row buttons inside */}
              <tbody ref={body} onKeyDown={onKey}>
                {shown.map((r) => {
                  const open = !folded.has(r.id);
                  const v = val(r) ?? 0;
                  const isTop = r.id === top?.id;
                  const x = analyze ? rowsOff(r.s) : null;
                  const a = r.s.actual;
                  const cells: ReactNode[] = analyze
                    ? [
                        ...(hasGuess ? [guess(r.s.rows)] : []),
                        a ? (
                          <>
                            {count(a.rows)}
                            {x !== null && (
                              <span className="xp-off" title={`The planner guessed ${guess(r.s.rows)}`}>
                                {x >= 1 ? `×${Math.round(x)}` : `÷${Math.round(1 / x)}`}
                              </span>
                            )}
                          </>
                        ) : (
                          ""
                        ),
                        a ? count(a.loops) : "",
                        a ? `${a.ms.toFixed(1)} ms` : "",
                      ]
                    : [...(hasGuess ? [guess(r.s.rows)] : []), ...(plan.costs ? [r.self === null ? "" : f1(r.self)] : [])];
                  return (
                    <tr key={r.id} aria-selected={picked === r.id || undefined}>
                      <td className="xp-step">
                        <span className="xp-in" style={{ "--d": r.depth } as React.CSSProperties}>
                          {r.kids ? (
                            <button type="button" className="xp-caret" aria-expanded={open} aria-label={`${open ? "Fold" : "Unfold"} ${r.s.op}`} onClick={() => fold(r.id, open, `[data-xp-fold="${r.id}"]`)} data-xp-fold={r.id}>
                              <ChevronRight {...ico} />
                            </button>
                          ) : (
                            <span className="xp-caret" aria-hidden="true" />
                          )}
                          <button type="button" className="xp-name" data-xp-pick={r.id} onClick={() => pick(r.id)}>
                            <Name s={r.s} />
                          </button>
                          {isTop && <span className="xp-tag xp-tag--top">{timed ? "slowest" : "costliest"}</span>}
                          {fullScan(r.s) && <span className="xp-tag xp-tag--scan">full scan</span>}
                          {!open && <span className="xp-tag">{r.kids} under it</span>}
                        </span>
                      </td>
                      {cells.map((c, i) => (
                        <td className="num" key={i}>
                          {c}
                        </td>
                      ))}
                      {shares && (
                        <td className="xp-share">
                          <span className={`xp-bar${isTop ? " xp-bar--top" : ""}`} style={{ "--w": `${sum ? ((v / sum) * 100).toFixed(1) : 0}%` } as React.CSSProperties} />
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <aside className="xp-detail" aria-live="polite" aria-label="Step details">
            <h3 className="xp-d-title">
              <Name s={at.s} />
            </h3>
            {off !== null && at.s.actual && (
              <p className="xp-d-warn">
                <TriangleAlert {...ico} />
                <span>
                  {word} guessed {guess(at.s.rows)} rows and got {at.s.actual.loops > 1 ? `${count(Math.round(at.s.actual.rows / at.s.actual.loops))} a loop` : count(at.s.actual.rows)}. A plan built on a guess that far off can pick the wrong join. Running {stats} on the table refreshes the stats it guesses from.
                </span>
              </p>
            )}
            <dl className="xp-d">
              {kv.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>{v}</dd>
                </div>
              ))}
              {at.s.props.map(([k, v], i) => (
                <div key={`${k}-${i}`}>
                  <dt>{k}</dt>
                  <dd>
                    <code>{v}</code>
                  </dd>
                </div>
              ))}
            </dl>
          </aside>
        </div>
      ) : (
        // biome-ignore lint/a11y/noNoninteractiveTabindex: focusable so the long plan scrolls by keyboard
        <pre className="ddl-code xp-raw" role="document" tabIndex={0} aria-label="The plan as the server sent it">
          {plan.raw}
        </pre>
      )}
      <p className="sz-note xp-note">
        <Info {...ico} />
        <span>{noteOf(conn.engine, run, write)}</span>
      </p>
    </div>
  );
}

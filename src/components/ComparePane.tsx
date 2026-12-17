import "./ComparePane.css";
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { useStore } from "../store";
import { errText } from "../lib/api";
import { ENGINE_NAME } from "../lib/caps";
import { useCopied } from "../lib/copyText";
import { basename, keyLabel } from "../lib/platform";
import { saveText } from "../lib/saveText";
import { useRunKey } from "../lib/useRunKey";
import { compareScript, objTick, pgLike, sameCompareEngine, statementCount, type CmpChange, type CmpKind, type CmpObject, type CmpRow, type CompareResult } from "../lib/compare";
import { runError, type CompareSide, type CompareTab, type Conn, type Engine } from "../types";
import { DdlListing } from "./DdlListing";
import { EmptyState, Obj } from "./EmptyState";
import { EngineIcon } from "./EngineIcon";
import {
  ArrowUpDown,
  Check,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  CircleDot,
  Columns3,
  Copy,
  Download,
  Eye,
  Info,
  Link,
  Pencil,
  Plus,
  RotateCcw,
  Shredder,
  SquareCode,
  SquareFunction,
  Table2,
  TriangleAlert,
  X,
  ico,
  icoC,
  type IconType,
} from "./Icon";

/**
 * Schema compare (T34, preview .hallmark/preview/compare.html): one schema against the same schema on another saved
 * connection of the engine. To is the side the script changes, From the one it's made to match. Compare reads both
 * catalogs (only on Compare or Refresh), then lists what's only on one side, what changed and what's the same; the
 * picked object's detail has one tick per change, and the script under it is the ticked changes, live. Nothing runs
 * from here: Copy, Save as .sql…, Open in a console.
 */
export function ComparePane({ tab }: { tab: CompareTab }) {
  const st = useStore.getState();
  const conns = useStore((s) => s.conns);
  const toConn = conns.find((c) => c.id === tab.to.connId);
  const fromConn = tab.from ? conns.find((c) => c.id === tab.from?.connId) : undefined;
  const engine: Engine = toConn?.engine ?? "postgres";
  // the dropdowns list only this engine's saved connections (Postgres and Supabase count as one)
  const mates = conns.filter((c) => sameCompareEngine(engine, c.engine));
  const busy = tab.run.status === "running";
  const error = runError(tab.run);
  // one flag per side: a pick finishing on one side mustn't clear the other side's wait
  const [picking, setPicking] = useState({ from: false, to: false });
  const setSidePicking = (key: "from" | "to", on: boolean) => setPicking((p) => ({ ...p, [key]: on }));
  const from = tab.from;
  const sameSide = !!from && from.connId === tab.to.connId && from.database === tab.to.database && from.schema === tab.to.schema;
  const canRun = !!from && !!from.schema && !!tab.to.schema && !sameSide && !busy && !picking.from && !picking.to;
  const run = () => {
    if (canRun) void st.runCompare(tab.id);
  };
  useRunKey(run);

  const toName = toConn?.name ?? "To";
  const fromName = fromConn?.name ?? "From";

  // each side's latest pick: an answer that lands after a newer pick on its side is dropped
  const picks = useRef({ from: 0, to: 0 });
  // a side's connection changed: its database and schema follow the other side's names where it has them
  const pickConn = async (key: "from" | "to", connId: string) => {
    const seq = ++picks.current[key];
    if (!connId) {
      setSidePicking(key, false);
      if (key === "from") st.setCompareSide(tab.id, "from", null);
      return;
    }
    const c = conns.find((x) => x.id === connId);
    const other = key === "from" ? tab.to : tab.from;
    setSidePicking(key, true);
    let database = c?.database ?? "";
    let schema = other?.schema ?? "";
    try {
      const o = await st.compareOptions(connId);
      if (o.databases.length) {
        database = other && o.databases.includes(other.database) ? other.database : database && o.databases.includes(database) ? database : o.databases[0];
        const s = await st.compareOptions(connId, database);
        schema = pickSchema(s.schemas, other?.schema);
      } else {
        schema = pickSchema(o.schemas, other?.schema);
      }
    } catch (e) {
      if (seq === picks.current[key]) st.showToast(errText(e));
    }
    if (seq !== picks.current[key]) return;
    setSidePicking(key, false);
    st.setCompareSide(tab.id, key, { connId, database, schema });
  };
  const pickDb = async (key: "from" | "to", side: CompareSide, database: string) => {
    const seq = ++picks.current[key];
    const other = key === "from" ? tab.to : tab.from;
    setSidePicking(key, true);
    let schema = side.schema;
    try {
      const o = await st.compareOptions(side.connId, database);
      schema = pickSchema(o.schemas, other?.schema ?? side.schema);
    } catch (e) {
      if (seq === picks.current[key]) st.showToast(errText(e));
    }
    if (seq !== picks.current[key]) return;
    setSidePicking(key, false);
    st.setCompareSide(tab.id, key, { ...side, database, schema });
  };

  const swap = () => {
    if (!from) return;
    st.swapCompare(tab.id);
    st.showToast(`Swapped. Compare again: the script would now change ${fromName}.`);
  };

  const engines = ENGINE_NAME;
  const which = pgLike(engine) ? `${engines.postgres} and ${engines.supabase}` : engines[engine];

  let body: ReactNode;
  if (busy) {
    body = (
      <div className="state">
        <div className="cmp-loading">
          {[
            [fromName, from?.schema],
            [toName, tab.to.schema],
          ].map(([n, s], i) => (
            <p key={i}>
              <span className="spinner" />
              <span>
                <strong>{n}</strong> reading the catalog of {s}
              </span>
            </p>
          ))}
        </div>
      </div>
    );
  } else if (error) {
    body = (
      <div className="state">
        <EmptyState
          tone="error"
          icon={TriangleAlert}
          title="Couldn't read both sides"
          line="Nothing's compared until both are read."
          extra={<pre className="db-says es-says">{error}</pre>}
          actions={
            <button type="button" className="btn" disabled={!canRun} onClick={run}>
              <RotateCcw {...ico} />
              Try again
            </button>
          }
        />
      </div>
    );
  } else if (tab.result && !tab.result.objects.length) {
    body = (
      <div className="state">
        <EmptyState
          tone="done"
          icon={CircleCheck}
          title={
            <>
              <Obj>{tab.to.schema}</Obj> is the same on both
            </>
          }
          line="Tables, columns, keys, indexes, enum types, views, functions and comments all match. Grants and owners aren't compared."
        />
      </div>
    );
  } else if (tab.result && from) {
    body = <Compared tab={tab} r={tab.result} engine={engine} from={from} fromName={fromName} toName={toName} />;
  } else {
    body = (
      <div className="state">
        <EmptyState
          icon={Columns3}
          title={
            <>
              Compare <Obj>{tab.to.schema}</Obj> on {toName} with another connection
            </>
          }
          line={`From lists your saved ${which} connections. It's opened just for the read, catalog only.`}
          keys={from ? [["⌘↵", "read both catalogs and compare"]] : undefined}
        />
      </div>
    );
  }

  return (
    <div className="work-body cmp-body">
      <div className="cmp-pick">
        <SidePicker k="from" side={from} engine={fromConn?.engine ?? engine} conns={mates} toEngine={engine} blocked={tab.to.connId} disabled={busy} onConn={(v) => void pickConn("from", v)} onDb={(s, v) => void pickDb("from", s, v)} onSchema={(s, v) => st.setCompareSide(tab.id, "from", { ...s, schema: v })} />
        <button type="button" className="icon-btn cmp-swap" aria-label="Swap From and To" title="Swap From and To" disabled={!from || busy} onClick={swap}>
          <ArrowUpDown {...ico} />
        </button>
        <SidePicker k="to" side={tab.to} engine={engine} conns={mates} toEngine={engine} disabled={busy} onConn={(v) => void pickConn("to", v)} onDb={(s, v) => void pickDb("to", s, v)} onSchema={(s, v) => st.setCompareSide(tab.id, "to", { ...s, schema: v })} />
        <span className="grow" />
        <button type="button" className="btn btn--primary" title={`Read both catalogs and compare  ${keyLabel("⌘↵")}`} disabled={!canRun} onClick={run}>
          <Columns3 {...ico} />
          <span>{tab.result ? "Compare again" : "Compare"}</span>
        </button>
      </div>
      {from && (
        <p className="cmp-say">
          The script changes <strong>{toName}</strong> to match <strong>{fromName}</strong>. Nothing runs from here.
        </p>
      )}
      {body}
    </div>
  );
}

/** the other side's schema where this side has it, else the first */
const pickSchema = (schemas: string[], want: string | undefined) => (want && schemas.includes(want) ? want : (schemas[0] ?? want ?? ""));

/** a side's databases and schemas, read for its dropdowns when its connection or database changes */
function useSideOptions(side: CompareSide | null) {
  const [opts, setOpts] = useState<{ databases: string[]; schemas: string[] } | null>(null);
  const connId = side?.connId;
  const database = side?.database;
  useEffect(() => {
    setOpts(null);
    if (!connId) return;
    let live = true;
    useStore
      .getState()
      .compareOptions(connId, database || undefined)
      .then(
        (o) => live && setOpts(o),
        () => live && setOpts({ databases: [], schemas: [] }),
      );
    return () => {
      live = false;
    };
  }, [connId, database]);
  return opts;
}

/** what a select lists: the options read, with the side's own value first in line if they lack it */
const withValue = (list: string[] | undefined, v: string) => (v && !(list ?? []).includes(v) ? [v, ...(list ?? [])] : (list ?? []));

function SidePicker({
  k,
  side,
  engine,
  conns,
  toEngine,
  blocked,
  disabled,
  onConn,
  onDb,
  onSchema,
}: {
  k: "from" | "to";
  side: CompareSide | null;
  engine: Engine;
  conns: Conn[];
  toEngine: Engine;
  /** From's list shows To's own connection, but it can't be picked */
  blocked?: string;
  disabled: boolean;
  onConn: (connId: string) => void;
  onDb: (side: CompareSide, database: string) => void;
  onSchema: (side: CompareSide, schema: string) => void;
}) {
  const opts = useSideOptions(side);
  const word = k === "from" ? "From" : "To";
  const dbs = side ? withValue(opts?.databases, side.database) : [];
  const schemas = side ? withValue(opts?.schemas, side.schema) : [];
  return (
    <div className="cmp-side">
      <span className="cmp-side-k">{word}</span>
      <span className="cmp-eng">
        <EngineIcon engine={engine} size={14} />
      </span>
      <span className="ctx-select">
        <select aria-label={`${word}: connection`} value={side?.connId ?? ""} disabled={disabled} onChange={(e) => onConn(e.target.value)}>
          {k === "from" && <option value="">Pick a connection</option>}
          {conns.map((c) => (
            <option key={c.id} value={c.id} disabled={c.id === blocked} title={c.id === blocked ? "That's the To side" : undefined}>
              {c.engine !== toEngine ? `${c.name} (${ENGINE_NAME[c.engine]})` : c.name}
            </option>
          ))}
        </select>
        <ChevronDown {...ico} />
      </span>
      {side && dbs.length > 0 && (
        <>
          <span className="cmp-slash">/</span>
          <span className="ctx-select">
            <select aria-label={`${word}: database`} value={side.database} disabled={disabled} onChange={(e) => onDb(side, e.target.value)}>
              {dbs.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <ChevronDown {...ico} />
          </span>
        </>
      )}
      {side && schemas.length > 0 && (
        <>
          <span className="cmp-slash">/</span>
          <span className="ctx-select">
            <select aria-label={`${word}: schema`} value={side.schema} disabled={disabled} onChange={(e) => onSchema(side, e.target.value)}>
              {schemas.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <ChevronDown {...ico} />
          </span>
        </>
      )}
    </div>
  );
}

// ---------- compared: the list, the picked object, the script ----------

const KIND: Record<CmpKind, [IconType, string]> = {
  table: [Table2, "Table"],
  view: [Eye, "View"],
  enum: [CircleDot, "Enum type"],
  routine: [SquareFunction, "Function"],
};

function Compared({ tab, r, engine, from, fromName, toName }: { tab: CompareTab; r: CompareResult; engine: Engine; from: CompareSide; fromName: string; toName: string }) {
  const ticked = useMemo(() => new Set(tab.ticked ?? []), [tab.ticked]);
  const byId = useMemo(() => new Map(r.changes.map((c) => [c.id, c])), [r.changes]);
  const picked = r.objects.find((o) => o.name === tab.picked) ?? r.objects[0];
  const [sameOpen, setSameOpen] = useState(false);
  const detail = useRef<HTMLDivElement>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: picked?.name is the trigger: the detail scrolls back to the top when another object is picked
  useEffect(() => {
    if (detail.current) detail.current.scrollTop = 0;
  }, [picked?.name]);

  const n = (side: CmpObject["side"]) => r.objects.filter((o) => o.side === side).length;
  const groups: [CmpObject["side"], string][] = [
    ["from", `Only on ${fromName}`],
    ["changed", "Changed"],
    ["to", `Only on ${toName}`],
  ];
  const ctx: Ctx = { tab, r, ticked, byId, fromName, toName };

  return (
    <div className="state cmp-state">
      <div className="cmp-main">
        <nav className="cmp-list" aria-label="Differences">
          <p className="cmp-tally">
            {n("from")} only on {fromName}, {n("changed")} changed, {n("to")} only on {toName}
          </p>
          {groups.map(([side, label]) => {
            const list = r.objects.filter((o) => o.side === side);
            return list.length ? (
              <section key={side} className="cmp-group" data-group={side}>
                <h3>
                  {label}
                  <span className="n">{list.length}</span>
                </h3>
                {list.map((o) => (
                  <ListItem key={`${o.kind}:${o.name}`} o={o} ctx={ctx} current={o === picked} />
                ))}
              </section>
            ) : null;
          })}
          {r.same.length > 0 && (
            <section className="cmp-group cmp-group--same">
              <h3>
                <button type="button" className="cmp-fold" aria-expanded={sameOpen} onClick={() => setSameOpen(!sameOpen)}>
                  <ChevronRight {...icoC("caret")} />
                  Same on both
                  <span className="n">{r.same.length}</span>
                </button>
              </h3>
              {/* folded: grid rows 0fr to 1fr, hidden from focus and the accessibility tree while shut */}
              <div className="cmp-same-wrap" data-open={sameOpen || undefined}>
                <ul className="cmp-same">
                  {r.same.map((s) => {
                    const Ico = KIND[s.kind][0];
                    return (
                      <li key={`${s.kind}:${s.name}`}>
                        <Ico {...icoC("cmp-k")} />
                        {s.name}
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          )}
        </nav>
        <div className="cmp-right">
          <div className="cmp-detail" ref={detail}>
            {picked && <Detail key={`${picked.kind}:${picked.name}`} o={picked} ctx={ctx} engine={engine} />}
          </div>
          <Script tab={tab} r={r} engine={engine} ticked={ticked} from={from} fromName={fromName} toName={toName} />
        </div>
      </div>
    </div>
  );
}

type Ctx = { tab: CompareTab; r: CompareResult; ticked: Set<string>; byId: Map<string, CmpChange>; fromName: string; toName: string };

/** a checkbox whose mixed state follows `mixed` (it's a DOM property, not an attribute) */
function TriBox({ checked, mixed, ...rest }: { checked: boolean; mixed: boolean } & Omit<InputHTMLAttributes<HTMLInputElement>, "type" | "checked">) {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.indeterminate = mixed;
  }, [mixed]);
  return <input ref={ref} type="checkbox" checked={checked} {...rest} />;
}

function ListItem({ o, ctx, current }: { o: CmpObject; ctx: Ctx; current: boolean }) {
  const st = useStore.getState();
  const [Ico, kname] = KIND[o.kind];
  const t = objTick(ctx.r, ctx.ticked, o.name);
  const can = o.changes.some((id) => (ctx.byId.get(id)?.sql.length ?? 0) > 0);
  return (
    <div className="cmp-item" aria-current={current || undefined}>
      <TriBox checked={t === "all"} mixed={t === "some"} disabled={!can} aria-label={`Put ${o.name} in the script`} onChange={(e) => st.setCompareObjTick(ctx.tab.id, o.name, e.target.checked)} />
      <button type="button" className="cmp-item-main" onClick={() => st.pickCompare(ctx.tab.id, o.name)}>
        <Ico {...icoC("cmp-k")} />
        <span className="cmp-item-name">{o.name}</span>
        <span className="cmp-item-sum">{o.summary}</span>
        {o.side === "to" && <Shredder {...icoC("cmp-shred")} />}
        <span className="sr-only">, {kname}</span>
      </button>
    </div>
  );
}

/** one change's tick */
function Tick({ c, ctx, label }: { c: CmpChange; ctx: Ctx; label?: string }) {
  return (
    <input
      type="checkbox"
      checked={ctx.ticked.has(c.id)}
      disabled={!c.sql.length}
      aria-label={label ?? c.label}
      title={c.reason}
      onChange={(e) => useStore.getState().setCompareTick(ctx.tab.id, c.id, e.target.checked)}
    />
  );
}

/** what a change needs, in its own words: "coupon_code", "'disputed' in order_status" */
const needWord = (c: CmpChange, of: CmpChange) => `${of.label.replace(/^(Add|Create) (column |value |index )?/i, "")}${of.obj !== c.obj ? ` in ${of.obj}` : ""}`;

/** a change's notes: why it can fail, what it needs, why it has no statement */
function Notes({ c, ctx }: { c: CmpChange; ctx: Ctx }) {
  const need = c.needs ? ctx.byId.get(c.needs) : undefined;
  return (
    <>
      {c.warn && (
        <p className="cmp-warn">
          <TriangleAlert {...ico} />
          <span>{c.warn}</span>
        </p>
      )}
      {need && (
        <p className="cmp-need">
          <Link {...ico} />
          <span>Needs {needWord(c, need)}: ticking this ticks it too.</span>
        </p>
      )}
      {c.reason && (
        <p className="cmp-warn">
          <Info {...ico} />
          <span>{c.reason}</span>
        </p>
      )}
    </>
  );
}

/** a change as one ticked line over the detail: Create, Drop, Replace */
function One({ c, ctx }: { c: CmpChange; ctx: Ctx }) {
  return (
    <>
      {/* biome-ignore lint/a11y/noLabelWithoutControl: the control is Tick's checkbox inside the label, which Biome can't see through the component */}
      <label className={`cmp-one${c.drop ? " cmp-one--drop" : ""}`}>
        <Tick c={c} ctx={ctx} />
        {c.drop && <Shredder {...ico} />}
        {c.label}
      </label>
      <Notes c={c} ctx={ctx} />
    </>
  );
}

const NONE = <span className="cmp-none">not there</span>;
const mark = (r: CmpRow): ["add" | "drop" | "change", IconType, string] =>
  r.from && !r.to ? ["add", Plus, "Only on From"] : !r.from && r.to ? ["drop", X, "Only on To"] : ["change", Pencil, "Different"];

function Rows({ rows, cap, ctx }: { rows: CmpRow[]; cap: string; ctx: Ctx }) {
  if (!rows.length) return null;
  return (
    <table className="cmp-cols">
      <caption>{cap}</caption>
      <thead>
        <tr>
          <th className="cmp-t">
            <span className="sr-only">In the script</span>
          </th>
          <th>Name</th>
          <th>{ctx.fromName}</th>
          <th>{ctx.toName}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => {
          const c = r.change ? ctx.byId.get(r.change) : undefined;
          if (!c)
            return (
              <tr key={r.name} className="cmp-same-row">
                <td className="cmp-t" />
                <td className="cmp-n">{r.name}</td>
                <td>{r.from || NONE}</td>
                <td>{r.to || NONE}</td>
              </tr>
            );
          const [k, Mark, t] = mark(r);
          const notes = !!(c.warn || c.needs || c.reason);
          return (
            <Fragment key={r.name}>
            <tr className="cmp-row" data-k={k}>
              <td className="cmp-t">
                <Tick c={c} ctx={ctx} />
              </td>
              <td className="cmp-n">
                <span className="cmp-mark" title={t}>
                  {c.drop ? <Shredder {...ico} /> : <Mark {...ico} />}
                </span>
                {r.name}
              </td>
              <td>{r.from || NONE}</td>
              <td>{r.to || NONE}</td>
            </tr>
            {notes && (
              <tr className="cmp-note-row">
                <td />
                <td colSpan={3}>
                  <Notes c={c} ctx={ctx} />
                </td>
              </tr>
            )}
            </Fragment>
          );
        })}
      </tbody>
    </table>
  );
}

/** two DDLs side by side, the lines only one of them has tinted */
function TwoUp({ o, ctx, engine }: { o: CmpObject; ctx: Ctx; engine: Engine }) {
  const a = o.fromDdl ?? "";
  const b = o.toDdl ?? "";
  const la = new Set(lines(a).map(norm));
  const lb = new Set(lines(b).map(norm));
  return (
    <div className="cmp-two">
      <div>
        <h3>{ctx.fromName}</h3>
        <Tinted text={a} engine={engine} label={`${o.name} on ${ctx.fromName}`} kinds={lines(a).map((l) => (lb.has(norm(l)) ? "" : "add"))} className="cmp-def" />
      </div>
      <div>
        <h3>{ctx.toName}</h3>
        <Tinted text={b} engine={engine} label={`${o.name} on ${ctx.toName}`} kinds={lines(b).map((l) => (la.has(norm(l)) ? "" : "drop"))} className="cmp-def" />
      </div>
    </div>
  );
}

const lines = (t: string) => (t.endsWith("\n") ? t.slice(0, -1) : t).split("\n");
const norm = (l: string) => l.trim();

/** DdlListing with some of its lines tinted (add, drop, warn): the marks go on the listing's own line spans */
function Tinted({ text, engine, label, kinds, className }: { text: string; engine: Engine; label: string; kinds: string[]; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  const key = kinds.join(",");
  // biome-ignore lint/correctness/useExhaustiveDependencies: text re-renders the listing's lines, key compares kinds by value (a fresh array each render would retint every time)
  useLayoutEffect(() => {
    const pre = box.current?.querySelector("pre");
    if (!pre) return;
    Array.from(pre.children).forEach((l, i) => {
      if (kinds[i]) l.setAttribute("data-k", kinds[i]);
      else l.removeAttribute("data-k");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, key]);
  return (
    <div ref={box} className={`ddl-card cmp-tinted${className ? ` ${className}` : ""}`}>
      <DdlListing text={text} engine={engine} label={label} />
    </div>
  );
}

function Detail({ o, ctx, engine }: { o: CmpObject; ctx: Ctx; engine: Engine }) {
  const { fromName: F, toName: T } = ctx;
  const [Ico, kname] = KIND[o.kind];
  const changes = o.changes.map((id) => ctx.byId.get(id)).filter((c): c is CmpChange => !!c);
  // every change has a tick somewhere: the ones no row of the tables carries go over them as lines
  const inRows = new Set([...(o.columns ?? []), ...(o.indexes ?? []), ...(o.keys ?? []), ...(o.comments ?? [])].map((r) => r.change).filter(Boolean));
  const loose = changes.filter((c) => !inRows.has(c.id));
  const ones = loose.map((c) => <One key={c.id} c={c} ctx={ctx} />);
  const tables = (
    <>
      <Rows rows={o.columns ?? []} cap="Columns" ctx={ctx} />
      <Rows rows={o.indexes ?? []} cap="Indexes" ctx={ctx} />
      <Rows rows={o.keys ?? []} cap="Foreign keys" ctx={ctx} />
      <Rows rows={o.comments ?? []} cap={o.comments?.length === 1 ? "Comment" : "Comments"} ctx={ctx} />
    </>
  );

  let line: string;
  let body: ReactNode;
  if (o.side === "from") {
    line = `Only on ${F}. The script creates it on ${T}.`;
    const text = o.fromDdl ?? changes.flatMap((c) => c.sql).join("\n\n");
    body = (
      <>
        {ones}
        {text && <Tinted text={text} engine={engine} label={`${o.name} as it would be created`} kinds={[]} />}
      </>
    );
  } else if (o.side === "to") {
    line = `Only on ${T}.`;
    body = (
      <>
        {ones}
        {o.kind === "table" ? tables : o.toDdl ? <Tinted text={o.toDdl} engine={engine} label={`${o.name} on ${T}`} kinds={[]} /> : null}
      </>
    );
  } else if (o.kind === "enum") {
    const added = (o.values ?? []).filter((v) => v.added).length;
    line = added ? `${F} has ${added === 1 ? "one value" : `${added} values`} ${T} doesn't.` : `The values differ.`;
    body = (
      <>
        {ones}
        <ol className="cmp-vals">
          {(o.values ?? []).map((v) => (
            <li key={v.value} data-k={v.added ? "add" : v.removed ? "drop" : undefined}>
              {v.added && <Plus {...ico} />}
              {v.removed && <X {...ico} />}'{v.value}'
            </li>
          ))}
        </ol>
        {changes.some((c) => c.section === "type" && c.sql.length) && (
          <p className="cmp-warn">
            <Info {...ico} />
            <span>Postgres can add a value but can't take one away or reorder. This runs on its own, before the rest: a new value can't be used in the transaction that adds it.</span>
          </p>
        )}
      </>
    );
  } else if (o.ddlOnly) {
    line = "The DDL differs, but not in anything compare writes a statement for. Both are below.";
    body = <TwoUp o={o} ctx={ctx} engine={engine} />;
  } else if (o.kind === "view" || o.kind === "routine") {
    const a = new Set(lines(o.toDdl ?? "").map(norm));
    const d = lines(o.fromDdl ?? "").filter((l) => !a.has(norm(l))).length;
    line = d === 1 ? "The definitions differ in one line." : d ? `The definitions differ in ${d} lines.` : "The definitions differ.";
    body = (
      <>
        {ones}
        <TwoUp o={o} ctx={ctx} engine={engine} />
      </>
    );
  } else {
    line = `${changes.length === 1 ? "One difference" : `${changes.length} differences`}. Same columns are shown dim, for context.`;
    body = (
      <>
        {ones}
        {tables}
      </>
    );
  }

  return (
    <div className="cmp-det">
      <header className="cmp-det-head">
        <Ico {...icoC("cmp-det-ico")} />
        <h2>{o.name}</h2>
        <span className="cmp-det-kind">{kname}</span>
        <p>{line}</p>
      </header>
      {body}
    </div>
  );
}

function Script({ tab, r, engine, ticked, from, fromName, toName }: { tab: CompareTab; r: CompareResult; engine: Engine; ticked: Set<string>; from: CompareSide; fromName: string; toName: string }) {
  const st = useStore.getState();
  const { copied, copy } = useCopied();
  const path = (name: string, s: CompareSide) => [name, s.database, s.schema].filter(Boolean).join(" / ");
  // the names the store took at compare time ("conn / db / schema"), else the sides as they stand
  const head = tab.names ?? { from: path(fromName, from), to: path(toName, tab.to) };
  // biome-ignore lint/correctness/useExhaustiveDependencies: head is a fresh object each render; its two strings are what the script depends on
  const text = useMemo(() => compareScript(engine, r, ticked, head), [engine, r, ticked, head.from, head.to]); // eslint-disable-line react-hooks/exhaustive-deps
  const n = statementCount(r, ticked);
  // the ticked drops' and warned changes' lines are tinted, and the comments over them
  const kinds = useMemo(() => {
    const k = new Map<string, string>();
    for (const c of r.changes) {
      if (!ticked.has(c.id) || !(c.drop || c.warn)) continue;
      for (const l of c.sql.flatMap((s) => s.split("\n"))) if (l.trim().length > 3) k.set(l.trimEnd(), c.drop ? "drop" : "warn");
    }
    return lines(text).map((l) => (l.startsWith("-- Drops") ? "drop" : l.startsWith("-- Can fail") ? "warn" : (k.get(l.trimEnd()) ?? "")));
  }, [r.changes, ticked, text]);
  const drops = r.changes.filter((c) => c.drop);
  const dropsIn = drops.filter((c) => ticked.has(c.id)).length;

  const save = async () => {
    const saved = await saveText(`${toName}-${tab.to.schema}-changes`, "sql", "Save the script", text, "SQL");
    if (saved) st.showToast(`Saved ${basename(saved)}`);
  };
  const toConsole = () => {
    void st.compareToConsole(tab.id, text);
    st.showToast(`Opened in a console on ${toName}. Nothing runs until you hit Run.`);
  };

  return (
    <section className="cmp-script" aria-label="Script">
      <div className="cmp-script-head">
        <h3>
          Script for {toName}
          {n > 0 && (
            <span className="n">
              {n} statement{n === 1 ? "" : "s"}
            </span>
          )}
        </h3>
        <span className="grow" />
        <button type="button" className="btn" disabled={!n} title={`A new query tab on ${toName} with this text. Nothing runs until you hit Run`} onClick={toConsole}>
          <SquareCode {...ico} />
          Open in a console
        </button>
        <button type="button" className="btn" disabled={!n} onClick={() => void save()}>
          <Download {...ico} />
          Save as .sql…
        </button>
        <button type="button" className="btn" disabled={!n} title={copied() ? "Copied" : "Copy the script"} data-copied={copied() || undefined} onClick={() => void copy(text, "the script")}>
          {copied() ? <Check {...ico} /> : <Copy {...ico} />}
          {copied() ? "Copied" : "Copy"}
        </button>
      </div>
      <Tinted text={text} engine={engine} label={`Script for ${toName}`} kinds={kinds} className="cmp-script-card" />
      {drops.length > 0 && (
        <p className="cmp-drops" data-in={dropsIn ? "1" : undefined}>
          <Shredder {...ico} />
          <span>
            {dropsIn
              ? `${dropsIn} drop${dropsIn > 1 ? "s" : ""} in. Running this deletes data on ${toName}.`
              : `${drops.length} drop${drops.length > 1 ? "s" : ""} left out: they'd delete data. Tick them in the list to add them.`}
          </span>
        </p>
      )}
    </section>
  );
}

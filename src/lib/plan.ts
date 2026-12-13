/**
 * EXPLAIN plans (T30): the rows each engine's EXPLAIN sends, read into one tree of steps for the Plan tab. Plain
 * EXPLAIN only plans; with ANALYZE each step also carries its own time. Pure, so tests feed it the engines' output.
 */
import type { PlanForm } from "../bindings/PlanForm";
import type { ResultSet } from "../bindings/ResultSet";

/** one step of a plan */
export interface PlanStep {
  /** the operation: "Seq Scan", "Hash Join", "Table scan", "SCAN", "HASH_JOIN" */
  op: string;
  /** what it works on, with its own preposition, as the UI prints it after op: "on orders o", "using idx_post", "e" */
  on: string;
  /** the planner's cost, startup and total (total includes the steps under it); null where the engine gives none */
  cost: { startup: number; total: number } | null;
  /** the planner's row guess for this step; null where the engine gives none */
  rows: number | null;
  /** the step's other details, label and value, in the engine's order: Filter, Index cond, Hash cond, Sort key … */
  props: [string, string][];
  /** with ANALYZE: this step's own time over all its loops in ms (the steps under it left out, never below 0),
   *  the rows it returned (per loop × loops for Postgres), its loops; null without ANALYZE or where the engine gives none */
  actual: { ms: number; rows: number; loops: number } | null;
  kids: PlanStep[];
}

export interface Plan {
  /** top steps (Postgres: one; SQLite: its top-level lines, no QUERY PLAN root) */
  steps: PlanStep[];
  /** the engine gave costs (false: SQLite, CockroachDB) */
  costs: boolean;
  analyze: boolean;
  planningMs: number | null;
  executionMs: number | null;
  /** the plan as the server sent it, for Raw and Copy: the JSON cell, or the text lines joined with \n */
  raw: string;
}

/** throws an Error with a readable message when the rows aren't a plan it can read */
export function parsePlan(form: PlanForm, sets: ResultSet[], analyze: boolean): Plan {
  switch (form) {
    case "pgJson":
      return pgJson(sets, analyze);
    case "crdbText":
      return crdbText(sets, analyze);
    case "mysqlTree":
      return mysqlTree(sets, analyze);
    case "mariaJson":
      return mariaJson(sets, analyze);
    case "sqliteEqp":
      return sqliteEqp(sets);
    case "duckJson":
      return duckJson(sets, analyze);
    default:
      throw new Error(`ypacapy can't read a ${String(form)} plan`);
  }
}

/** a step's own cost: its total minus its kids' totals, never below 0; null without costs */
export function selfCost(s: PlanStep): number | null {
  if (!s.cost) return null;
  return round(Math.max(0, s.cost.total - s.kids.reduce((a, k) => a + costUnder(k), 0)));
}

/** a kid's total; a kid MySQL gives no cost (a scan of its temporary table) passes on the costs under it */
function costUnder(s: PlanStep): number {
  return s.cost ? s.cost.total : s.kids.reduce((a, k) => a + costUnder(k), 0);
}

/** the step with the biggest own cost (analyze: own time) as a path of kid indexes from plan.steps ([0,0,1]),
 *  or null when the plan has neither (SQLite) */
export function topStep(plan: Plan): number[] | null {
  const timed = plan.analyze && some(plan.steps, (s) => s.actual !== null);
  const score = (s: PlanStep) => (timed ? (s.actual?.ms ?? null) : selfCost(s));
  const best: { path: number[] | null; v: number } = { path: null, v: -1 };
  const walk = (list: PlanStep[], path: number[]) =>
    list.forEach((s, i) => {
      const here = [...path, i], v = score(s);
      // the first of equals wins, so a tie picks the step nearer the top
      if (v !== null && v > best.v) Object.assign(best, { path: here, v });
      walk(s.kids, here);
    });
  walk(plan.steps, []);
  return best.path;
}

/** a full scan: reads every row of a table (Seq Scan, Table scan, SCAN <t> without USING, MariaDB access_type ALL,
 *  DuckDB SEQ_SCAN / TABLE_SCAN, CockroachDB "scan" with "FULL SCAN") */
export function fullScan(s: PlanStep): boolean {
  if (/^(Parallel )?Seq Scan$/.test(s.op) || s.op === "SEQ_SCAN" || s.op === "TABLE_SCAN") return true;
  // MySQL's scan of its own temporary table isn't a table read
  if (s.op === "Table scan") return !s.on.includes("<temporary>");
  if (s.op === "SCAN") return !/\bUSING\b|CONSTANT ROW/.test(s.on);
  if (s.op === "scan") return s.props.some(([k, v]) => k === "Spans" && v.includes("FULL SCAN"));
  return s.props.some(([k, v]) => k === "Access" && v === "ALL");
}

/** analyze: how far the row guess was off, actual / guessed, when it's 5× or more either way; else null.
 *  Both are per loop and floored at one row, so a guess of 1 that found none isn't flagged */
export function rowsOff(s: PlanStep): number | null {
  if (!s.actual || s.rows === null || s.actual.loops <= 0) return null;
  const x = Math.max(s.actual.rows / s.actual.loops, 1) / Math.max(s.rows, 1);
  return x >= 5 || x <= 0.2 ? round(x) : null;
}

// ---------- shared ----------

type J = Record<string, unknown>;
const isObj = (v: unknown): v is J => typeof v === "object" && v !== null && !Array.isArray(v);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const round = (v: number) => Math.round(v * 1e6) / 1e6;
const step = (op: string, on = ""): PlanStep => ({ op, on, cost: null, rows: null, props: [], actual: null, kids: [] });

function some(list: PlanStep[], f: (s: PlanStep) => boolean): boolean {
  return list.some((s) => f(s) || some(s.kids, f));
}

/** a number as the engine writes it: 12, "1,000", "2.1", "1.2e+6", "~38"; null when there's none */
function num(v: unknown): number | null {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  const m = v.replace(/,/g, "").match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/i);
  return m ? Number(m[0]) : null;
}

/** a detail value as the aside prints it: lists joined, numbers grouped */
function text(v: unknown): string {
  if (typeof v === "string") return v;
  if (typeof v === "number") return v.toLocaleString("en-US", { maximumFractionDigits: 3 });
  if (typeof v === "boolean") return v ? "yes" : "no";
  if (Array.isArray(v)) return v.map(text).join(", ");
  return JSON.stringify(v);
}

/** a condition without the one pair of parentheses the engine wraps it in: "(a = b)" reads "a = b" */
function unwrap(s: string): string {
  const t = s.trim();
  if (!t.startsWith("(") || !t.endsWith(")")) return t;
  let depth = 0;
  for (let i = 0; i < t.length; i++) {
    if (t[i] === "(") depth++;
    else if (t[i] === ")" && --depth === 0 && i < t.length - 1) return t; // "(a) AND (b)": not one pair
  }
  return t.slice(1, -1).trim();
}

/** the first non-null cell of each row, every set in order (DuckDB's explain_value column when it has one) */
function cells(sets: ResultSet[]): string[] {
  const out: string[] = [];
  for (const set of sets ?? []) {
    const vi = set.columns.findIndex((c) => c.name === "explain_value");
    for (const row of set.rows) {
      const v = vi >= 0 ? row[vi] : row.find((c) => c !== null);
      if (v !== null && v !== undefined) out.push(v);
    }
  }
  return out;
}

/** the JSON cell the engine sent, as sent */
function jsonCell(sets: ResultSet[], engine: string): string {
  const all = cells(sets);
  if (!all.length) throw new Error(`${engine} sent no plan`);
  const cell = all.find((c) => /^\s*[[{]/.test(c));
  if (cell === undefined) throw new Error(`${engine}'s answer isn't a JSON plan`);
  return cell;
}

function parseJson(raw: string, engine: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    throw new Error(`${engine}'s plan isn't valid JSON`);
  }
}

/** The forms that give each step its time with its kids' in it (Postgres, MySQL, MariaDB) read in that time first:
 *  this turns it into the step's own, never below 0, and returns the inclusive time for the parent's sum */
function ownTime(s: PlanStep): number {
  const kids = s.kids.reduce((a, k) => a + ownTime(k), 0);
  if (!s.actual) return kids;
  const incl = s.actual.ms;
  s.actual.ms = round(Math.max(0, incl - kids));
  // a step can't take less than the steps under it (MariaDB's filesort is timed apart from the join it sorts)
  return Math.max(incl, kids);
}

// ---------- Postgres (and Supabase): EXPLAIN (FORMAT JSON) ----------

/** keys read into props, in this order, with their label */
const PG_PROPS: [string, string][] = [
  ["Subplan Name", "Subplan"],
  ["Join Type", "Join"],
  ["Hash Cond", "Hash cond"],
  ["Merge Cond", "Merge cond"],
  ["Index Cond", "Index cond"],
  ["Recheck Cond", "Recheck cond"],
  ["TID Cond", "TID cond"],
  ["Join Filter", "Join filter"],
  ["Filter", "Filter"],
  ["One-Time Filter", "One-time filter"],
  ["Sort Key", "Sort key"],
  ["Presorted Key", "Presorted key"],
  ["Group Key", "Group key"],
  ["Cache Key", "Cache key"],
  ["Command", "Command"],
  ["Sort Method", "Sort method"],
  ["Hash Buckets", "Buckets"],
  ["Hash Batches", "Batches"],
  ["Workers Planned", "Workers planned"],
  ["Workers Launched", "Workers launched"],
  ["Heap Fetches", "Heap fetches"],
];
/** BUFFERS keys: every node has them all, so only the ones that aren't 0 */
const PG_BUFFERS: [string, string][] = [
  ["Shared Hit Blocks", "Shared hit"],
  ["Shared Read Blocks", "Shared read"],
  ["Shared Dirtied Blocks", "Shared dirtied"],
  ["Shared Written Blocks", "Shared written"],
  ["Local Hit Blocks", "Local hit"],
  ["Local Read Blocks", "Local read"],
  ["Temp Read Blocks", "Temp read"],
  ["Temp Written Blocks", "Temp written"],
];
const PG_REMOVED: [string, string][] = [
  ["Rows Removed by Filter", "Removed by filter"],
  ["Rows Removed by Join Filter", "Removed by join filter"],
  ["Rows Removed by Index Recheck", "Removed by index recheck"],
];

function pgJson(sets: ResultSet[], analyze: boolean): Plan {
  const raw = jsonCell(sets, "Postgres");
  const doc = parseJson(raw, "Postgres");
  const top = Array.isArray(doc) ? doc[0] : doc;
  if (!isObj(top) || !isObj(top.Plan)) throw new Error("Postgres sent something that isn't a plan");
  const root = pgStep(top.Plan, analyze);
  ownTime(root);
  return { steps: [root], costs: true, analyze, planningMs: num(top["Planning Time"]), executionMs: num(top["Execution Time"]), raw };
}

function pgStep(n: J, analyze: boolean): PlanStep {
  const s = step(pgOp(n), pgOn(n));
  const startup = num(n["Startup Cost"]), total = num(n["Total Cost"]);
  if (total !== null) s.cost = { startup: startup ?? 0, total };
  s.rows = num(n["Plan Rows"]);
  for (const [k, label] of PG_PROPS) {
    if (n[k] === undefined || n[k] === null) continue;
    const v = k === "Join Type" ? text(n[k]).toLowerCase() : text(n[k]);
    s.props.push([label, k.endsWith("Cond") || k.endsWith("Filter") ? unwrap(v) : v]);
  }
  if (n["Sort Space Used"] !== undefined) s.props.push(["Sort space", `${text(n["Sort Space Used"])} kB, ${text(n["Sort Space Type"] ?? "").toLowerCase()}`.replace(/, $/, "")]);
  if (n["Peak Memory Usage"] !== undefined) s.props.push(["Memory", `${text(n["Peak Memory Usage"])} kB`]);
  const loops = num(n["Actual Loops"]);
  // Postgres gives removed rows per loop: say so when it looped
  for (const [k, label] of PG_REMOVED) {
    const v = num(n[k]);
    if (v !== null) s.props.push([label, `${text(v)} rows${loops !== null && loops > 1 ? " a loop" : ""}`]);
  }
  for (const [k, label] of PG_BUFFERS) {
    const v = num(n[k]);
    if (v) s.props.push([label, `${text(v)} blocks`]);
  }
  // Actual Total Time and Actual Rows are per loop: times the loops for the step's whole share (ownTime takes the kids out)
  if (analyze && loops !== null) {
    s.actual = { ms: (num(n["Actual Total Time"]) ?? 0) * loops, rows: Math.round((num(n["Actual Rows"]) ?? 0) * loops), loops };
  }
  s.kids = arr(n.Plans).filter(isObj).map((k) => pgStep(k, analyze));
  return s;
}

const PG_AGG: Record<string, string> = { Hashed: "HashAggregate", Sorted: "GroupAggregate", Mixed: "MixedAggregate" };

/** the node's name as Postgres's text EXPLAIN prints it: HashAggregate, Parallel Seq Scan, Delete */
function pgOp(n: J): string {
  const type = text(n["Node Type"] ?? "Step");
  let op = type;
  if (type === "ModifyTable" && typeof n.Operation === "string") op = n.Operation;
  else if (type === "Aggregate") op = PG_AGG[text(n.Strategy)] ?? "Aggregate";
  else if (type === "SetOp" && n.Strategy === "Hashed") op = "HashSetOp";
  if (n["Scan Direction"] === "Backward") op += " Backward";
  if (n["Partial Mode"] === "Partial" || n["Partial Mode"] === "Finalize") op = `${n["Partial Mode"]} ${op}`;
  if (n["Parallel Aware"] === true) op = `Parallel ${op}`;
  return op;
}

/** "using orders_pkey on orders o", "on orders", "on idx" for a bitmap index scan */
function pgOn(n: J): string {
  const rel = n["Relation Name"] ?? n["CTE Name"] ?? n["Function Name"] ?? n["Tuplestore Name"] ?? n["Table Function Name"];
  const alias = typeof n.Alias === "string" ? n.Alias : "";
  const index = typeof n["Index Name"] === "string" ? n["Index Name"] : "";
  if (typeof rel === "string") return `${index ? `using ${index} ` : ""}on ${rel}${alias && alias !== rel ? ` ${alias}` : ""}`;
  if (index) return `on ${index}`;
  return alias ? `on ${alias}` : "";
}

// ---------- CockroachDB: EXPLAIN / EXPLAIN ANALYZE text ----------

/** Go's durations as CockroachDB prints them: "50µs", "1.2ms", "1m2.5s" */
function goMs(v: string): number | null {
  const unit: Record<string, number> = { ns: 1e-6, us: 1e-3, "µs": 1e-3, "μs": 1e-3, ms: 1, s: 1e3, m: 6e4, h: 3.6e6 };
  let total = 0, any = false;
  for (const m of v.matchAll(/(\d+(?:\.\d+)?)(ns|us|µs|μs|ms|s|m|h)/g)) {
    any = true;
    total += Number(m[1]) * unit[m[2]];
  }
  return any ? round(total) : null;
}

function crdbText(sets: ResultSet[], analyze: boolean): Plan {
  const lines = cells(sets).flatMap((c) => c.split("\n"));
  const raw = lines.join("\n");
  const steps: PlanStep[] = [], stack: { col: number; s: PlanStep }[] = [];
  let cur: PlanStep | null = null, planningMs: number | null = null, executionMs: number | null = null;
  for (const line of lines) {
    const b = line.indexOf("•");
    if (b >= 0) {
      // a kid's bullet sits 4 columns right of its parent's
      const s = step(line.slice(b + 1).trim());
      while (stack.length && stack[stack.length - 1].col >= b) stack.pop();
      (stack.length ? stack[stack.length - 1].s.kids : steps).push(s);
      stack.push({ col: b, s });
      cur = s;
      continue;
    }
    const t = line.replace(/^[\s│├└─]+/, "").trim();
    if (!t || /^diagram:/i.test(t)) continue;
    const kv = t.match(/^([^:]+):\s*(.*)$/);
    const key = kv ? kv[1].trim().toLowerCase() : "", val = kv ? kv[2].trim() : t;
    // the lines above the tree are the statement's own: planning and execution time
    if (!cur) {
      if (key === "planning time") planningMs = goMs(val);
      else if (key === "execution time") executionMs = goMs(val);
      continue;
    }
    if (!kv) cur.props.push(["Note", t]);
    else if (key === "estimated row count") cur.rows = num(val);
    else if (key === "table") cur.on = `on ${val}`;
    else if (key === "actual row count" || key === "execution time") {
      if (!analyze) continue;
      cur.actual ??= { ms: 0, rows: 0, loops: 1 };
      // its execution time is the operator's own, so it isn't run through ownTime
      if (key === "actual row count") cur.actual.rows = num(val) ?? 0;
      else cur.actual.ms = goMs(val) ?? 0;
    } else cur.props.push([kv[1].trim().charAt(0).toUpperCase() + kv[1].trim().slice(1), val]);
  }
  if (!steps.length) throw new Error("There's no plan in what CockroachDB sent");
  return { steps, costs: false, analyze, planningMs, executionMs, raw };
}

// ---------- MySQL 8: EXPLAIN FORMAT=TREE / EXPLAIN ANALYZE ----------

const N = String.raw`\d+(?:\.\d+)?(?:e[+-]?\d+)?`;
const MY_COST = new RegExp(String.raw`\s*\(cost=(${N})(?:\.\.(${N}))? rows=(${N})\)`, "i");
const MY_ACTUAL = new RegExp(String.raw`\s*\(actual time=(${N})\.\.(${N}) rows=(${N}) loops=(${N})\)`, "i");
const MY_ACTUAL_ROWS = new RegExp(String.raw`\s*\(actual rows=(${N}) loops=(${N})\)`, "i");
/** what the text after "Op: " is, by op */
const MY_LABEL: Record<string, string> = { Filter: "Condition", Sort: "Sort key", Limit: "Limit", Aggregate: "Aggregates", "Group aggregate": "Aggregates" };

function mysqlTree(sets: ResultSet[], analyze: boolean): Plan {
  const raw = cells(sets).join("\n");
  // a step's text can run over lines (a string literal with a newline): a line without -> goes on the one before
  const entries: { indent: number; text: string }[] = [];
  for (const line of raw.split("\n")) {
    const m = line.match(/^(\s*)-> (.*)$/);
    if (m) entries.push({ indent: m[1].length, text: m[2] });
    else if (entries.length && line.trim()) entries[entries.length - 1].text += ` ${line.trim()}`;
  }
  if (!entries.length) throw new Error("There's no plan in what MySQL sent");
  const steps: PlanStep[] = [], stack: { indent: number; s: PlanStep }[] = [];
  for (const e of entries) {
    const s = mysqlStep(e.text, analyze);
    while (stack.length && stack[stack.length - 1].indent >= e.indent) stack.pop();
    (stack.length ? stack[stack.length - 1].s.kids : steps).push(s);
    stack.push({ indent: e.indent, s });
  }
  steps.forEach(perLoop);
  const incl = steps.reduce((a, s) => a + ownTime(s), 0);
  return { steps, costs: some(steps, (s) => s.cost !== null), analyze, planningMs: null, executionMs: analyze ? round(incl) : null, raw };
}

/** The inner side of a nested loop gives its cost for one loop: times the outer side's row guess, its whole subtree,
 *  so its total holds all the loops and the join's own cost comes out right. Top down, so nested loops multiply */
function perLoop(s: PlanStep): void {
  const [outer, ...inner] = s.kids;
  if (/^Nested loop/i.test(s.op) && outer?.rows != null) {
    const by = outer.rows;
    const scale = (k: PlanStep) => {
      if (k.cost) k.cost = { startup: round(k.cost.startup * by), total: round(k.cost.total * by) };
      k.kids.forEach(scale);
    };
    inner.forEach(scale);
  }
  s.kids.forEach(perLoop);
}

function mysqlStep(line: string, analyze: boolean): PlanStep {
  let d = line;
  let cost: PlanStep["cost"] = null, rows: number | null = null, actual: PlanStep["actual"] = null;
  const c = d.match(MY_COST);
  if (c) {
    // one number is the total; a..b is startup..total (newer servers)
    cost = c[2] !== undefined ? { startup: Number(c[1]), total: Number(c[2]) } : { startup: 0, total: Number(c[1]) };
    rows = Number(c[3]);
    d = d.replace(MY_COST, "");
  }
  // actual time is per loop and holds the steps under it: times the loops here, ownTime takes the kids out
  const a = d.match(MY_ACTUAL), ar = a ? null : d.match(MY_ACTUAL_ROWS);
  if (a) {
    const loops = Number(a[4]);
    actual = { ms: Number(a[2]) * loops, rows: Math.round(Number(a[3]) * loops), loops };
    d = d.replace(MY_ACTUAL, "");
  } else if (ar) {
    const loops = Number(ar[2]);
    actual = { ms: 0, rows: Math.round(Number(ar[1]) * loops), loops };
    d = d.replace(MY_ACTUAL_ROWS, "");
  } else if (/\(never executed\)/.test(d)) {
    actual = { ms: 0, rows: 0, loops: 0 };
    d = d.replace(/\s*\(never executed\)/, "");
  }
  const s = step("");
  Object.assign(s, mysqlDesc(d.trim()), { cost, rows, actual: analyze ? actual : null });
  return s;
}

/** "Filter: (p.status = 'published')", "Index lookup on c using idx_post (post_id=p.id)", "Inner hash join (a = b)" */
function mysqlDesc(d: string): Pick<PlanStep, "op" | "on" | "props"> {
  const colon = d.indexOf(": ");
  if (colon > 0 && !d.slice(0, colon).includes("(")) {
    const op = d.slice(0, colon);
    return { op, on: "", props: [[MY_LABEL[op] ?? "Detail", unwrap(d.slice(colon + 2))]] };
  }
  const props: [string, string][] = [];
  let rest = d;
  // a closing parenthesised group: the lookup key, the join condition, the range
  if (rest.endsWith(")")) {
    let depth = 0, at = -1;
    for (let i = rest.length - 1; i >= 0; i--) {
      if (rest[i] === ")") depth++;
      else if (rest[i] === "(" && --depth === 0) {
        at = i;
        break;
      }
    }
    if (at > 0) {
      const group = rest.slice(at + 1, -1).trim();
      rest = rest.slice(0, at).trim();
      const over = / over$/.test(rest);
      if (over) rest = rest.slice(0, -5).trim();
      const low = rest.toLowerCase();
      const label = over || low.includes("range scan") ? "Range" : /hash (semi|anti)?join/.test(low) ? "Hash cond" : low.includes("lookup") ? "Lookup" : low.includes("join") ? "Condition" : "Detail";
      props.push([label, group]);
    }
  }
  const m = rest.match(/^(.*?) ((?:on|using|from) .*)$/);
  return m ? { op: m[1], on: m[2], props } : { op: rest, on: "", props };
}

// ---------- MariaDB: EXPLAIN FORMAT=JSON / ANALYZE FORMAT=JSON ----------

const MARIA_ACCESS: Record<string, string> = {
  ALL: "Table scan",
  index: "Index scan",
  range: "Range scan",
  ref: "Index lookup",
  ref_or_null: "Index lookup",
  eq_ref: "Unique lookup",
  const: "Const row",
  system: "System row",
  index_merge: "Index merge",
  fulltext: "Fulltext lookup",
  unique_subquery: "Unique subquery",
  index_subquery: "Index subquery",
};
/** table keys read into props, in this order, with their label */
const MARIA_TABLE: [string, string][] = [
  ["access_type", "Access"],
  ["possible_keys", "Possible keys"],
  ["key_length", "Key length"],
  ["used_key_parts", "Key parts"],
  ["ref", "Ref"],
  ["partitions", "Partitions"],
  ["index_condition", "Index cond"],
  ["attached_condition", "Condition"],
  ["using_index", "Covering index"],
  ["using_index_for_group_by", "Index for group by"],
  ["distinct", "Distinct"],
  ["first_match", "First match"],
  ["loose_scan", "Loose scan"],
  ["message", "Message"],
];
const MARIA_BLOCK: [string, string][] = [
  ["having_condition", "Having"],
  ["outer_ref_condition", "Outer ref cond"],
  ["const_condition", "Const cond"],
];

function mariaJson(sets: ResultSet[], analyze: boolean): Plan {
  const raw = jsonCell(sets, "MariaDB");
  const doc = parseJson(raw, "MariaDB");
  if (!isObj(doc) || !isObj(doc.query_block)) throw new Error("MariaDB sent something that isn't a plan");
  const root = mariaBlock(doc.query_block, analyze);
  sumCosts(root);
  const costs = some([root], (s) => s.cost !== null);
  const incl = ownTime(root);
  // newer servers time the optimizer beside the block
  const planningMs = analyze && isObj(doc.query_optimization) ? num(doc.query_optimization.r_total_time_ms) : null;
  return { steps: [root], costs, analyze, planningMs, executionMs: analyze ? (num(doc.query_block.r_total_time_ms) ?? round(incl)) : null, raw };
}

/** A step ypacapy made up to hold others (nested loop, temporary table) has no cost of its own: the sum of its kids',
 *  so its own cost reads 0 and its parent's stays right. Only when every kid has one (MariaDB 11 gives costs) */
function sumCosts(s: PlanStep): void {
  s.kids.forEach(sumCosts);
  if (!s.cost && s.kids.length && s.kids.every((k) => k.cost)) s.cost = { startup: 0, total: round(s.kids.reduce((a, k) => a + k.cost!.total, 0)) };
}

function mariaBlock(qb: J, analyze: boolean): PlanStep {
  const s = step(qb.select_id !== undefined ? `Select #${text(qb.select_id)}` : "Select");
  const cost = num(qb.cost);
  if (cost !== null) s.cost = { startup: 0, total: cost };
  for (const [k, label] of MARIA_BLOCK) if (qb[k] !== undefined) s.props.push([label, text(qb[k])]);
  s.kids = mariaKids(qb, analyze);
  if (analyze && qb.r_loops !== undefined) {
    // the block gives no row count: its one kid's, when it has one
    const only = s.kids.length === 1 ? s.kids[0].actual : null;
    s.actual = { ms: num(qb.r_total_time_ms) ?? 0, rows: only?.rows ?? 0, loops: num(qb.r_loops) ?? 1 };
  }
  return s;
}

/** the steps inside a MariaDB object, in its key order */
function mariaKids(o: J, analyze: boolean): PlanStep[] {
  const out: PlanStep[] = [];
  const wrap = (op: string, v: unknown, props: [string, string][] = []) => {
    const s = step(op);
    s.props = props;
    s.kids = isObj(v) ? mariaKids(v, analyze) : arr(v).filter(isObj).flatMap((e) => mariaKids(e, analyze));
    return s;
  };
  for (const [k, v] of Object.entries(o)) {
    if (k === "query_block" && isObj(v)) out.push(mariaBlock(v, analyze));
    else if (k === "table" && isObj(v)) out.push(mariaTable(v, analyze));
    else if ((k === "block-nl-join" || k === "bka-join") && isObj(v)) out.push(mariaJoinBuffer(v, analyze));
    else if (k === "nested_loop") {
      const kids = arr(v).filter(isObj).flatMap((e) => mariaKids(e, analyze));
      if (kids.length > 1) {
        const s = step("Nested loop");
        s.kids = kids;
        out.push(s);
      } else out.push(...kids);
    } else if (k === "filesort" && isObj(v)) out.push(mariaFilesort(v, analyze));
    else if (k === "temporary_table") out.push(wrap("Temporary table", v));
    else if (k === "read_sorted_file") out.push(wrap("Read sorted file", v));
    else if (k === "duplicates_removal") out.push(wrap("Duplicates removal", v));
    else if (k === "window_functions_computation") out.push(wrap("Window functions", v));
    else if (k === "expression_cache") out.push(wrap("Expression cache", v));
    else if (k === "union_result" && isObj(v)) {
      const s = wrap("Union result", v.query_specifications);
      if (typeof v.table_name === "string") s.on = `on ${v.table_name}`;
      out.push(s);
    } else if (isObj(v) || Array.isArray(v)) {
      // subqueries, materialized and the rest hold steps somewhere inside
      out.push(...(isObj(v) ? mariaKids(v, analyze) : arr(v).filter(isObj).flatMap((e) => mariaKids(e, analyze))));
    }
  }
  return out;
}

function mariaTable(t: J, analyze: boolean): PlanStep {
  const name = typeof t.table_name === "string" ? t.table_name : "";
  const access = typeof t.access_type === "string" ? t.access_type : "";
  const op = access ? (MARIA_ACCESS[access] ?? (access.startsWith("hash_") ? "Hash join" : access)) : typeof t.message === "string" ? t.message : "Table";
  const s = step(op, [name && `on ${name}`, typeof t.key === "string" && `using ${t.key}`].filter(Boolean).join(" "));
  for (const [k, label] of MARIA_TABLE) {
    if (t[k] === undefined || t[k] === null || (k === "message" && !access)) continue;
    s.props.push([label, text(t[k])]);
  }
  if (t.filtered !== undefined) s.props.push(["Filtered", `${text(t.filtered)}%`]);
  if (analyze && t.r_filtered !== undefined) s.props.push(["Filtered, actual", `${text(t.r_filtered)}%`]);
  s.rows = num(t.rows);
  const cost = num(t.cost);
  if (cost !== null) s.cost = { startup: 0, total: cost };
  if (analyze && t.r_loops !== undefined) {
    const loops = num(t.r_loops) ?? 1;
    // r_rows is per loop; the times are over all loops
    const ms = num(t.r_total_time_ms) ?? (num(t.r_table_time_ms) ?? 0) + (num(t.r_other_time_ms) ?? 0);
    s.actual = { ms, rows: Math.round((num(t.r_rows) ?? 0) * loops), loops };
  }
  s.kids = mariaKids(t, analyze);
  // a DELETE or UPDATE reads its table: the write on top, the read under it
  const write = t.delete ? "Delete" : t.update ? "Update" : "";
  if (!write) return s;
  const w = step(write, name ? `on ${name}` : "");
  w.cost = s.cost;
  w.kids = [s];
  return w;
}

/** a join buffer step: the table it reads, with how it joins */
function mariaJoinBuffer(j: J, analyze: boolean): PlanStep {
  const inner = isObj(j.table) ? mariaTable(j.table, analyze) : step("Join buffer");
  const props: [string, string][] = [];
  if (j.join_type !== undefined) props.push(["Join", `${text(j.join_type)}${j.buffer_type !== undefined ? `, ${text(j.buffer_type)} buffer` : ""}`]);
  if (j.attached_condition !== undefined) props.push(["Join cond", text(j.attached_condition)]);
  inner.props.push(...props);
  const rest = mariaKids({ ...j, table: undefined }, analyze);
  inner.kids.push(...rest);
  return inner;
}

function mariaFilesort(f: J, analyze: boolean): PlanStep {
  const s = step("Filesort");
  if (f.sort_key !== undefined) s.props.push(["Sort key", text(f.sort_key)]);
  if (analyze && f.r_sort_mode !== undefined) s.props.push(["Sort mode", text(f.r_sort_mode)]);
  if (analyze && f.r_used_priority_queue !== undefined) s.props.push(["Priority queue", text(f.r_used_priority_queue)]);
  s.kids = mariaKids(f, analyze);
  if (analyze && f.r_loops !== undefined) {
    const only = s.kids.length === 1 ? s.kids[0].actual : null;
    s.actual = { ms: num(f.r_total_time_ms) ?? 0, rows: num(f.r_output_rows) ?? only?.rows ?? 0, loops: num(f.r_loops) ?? 1 };
  }
  return s;
}

// ---------- SQLite: EXPLAIN QUERY PLAN ----------

function sqliteEqp(sets: ResultSet[]): Plan {
  const set = sets?.find((s) => s.rows.length);
  if (!set) throw new Error("SQLite sent no plan");
  const col = (name: string, at: number) => {
    const i = set.columns.findIndex((c) => c.name.toLowerCase() === name);
    return i >= 0 ? i : at;
  };
  // id, parent, notused, detail; before SQLite 3.24 there's no parent and the plan is flat
  const hasParent = set.columns.some((c) => c.name.toLowerCase() === "parent");
  const id = col("id", 0), parent = col("parent", 1), detail = col("detail", set.columns.length - 1);
  const byId = new Map<string, PlanStep>(), steps: PlanStep[] = [];
  for (const row of set.rows) {
    const d = row[detail];
    if (d === null || d === undefined) continue;
    const s = sqliteStep(d);
    const p = hasParent ? byId.get(String(row[parent])) : undefined;
    (p ? p.kids : steps).push(s);
    if (row[id] !== null) byId.set(String(row[id]), s);
  }
  if (!steps.length) throw new Error("There's no plan in what SQLite sent");
  // raw as the sqlite3 shell prints it
  const lines = ["QUERY PLAN"];
  const draw = (list: PlanStep[], pre: string) =>
    list.forEach((s, i) => {
      const last = i === list.length - 1;
      lines.push(`${pre}${last ? "`--" : "|--"}${s.props[0][1]}`);
      draw(s.kids, `${pre}${last ? "   " : "|  "}`);
    });
  draw(steps, "");
  return { steps, costs: false, analyze: false, planningMs: null, executionMs: null, raw: lines.join("\n") };
}

/** "SCAN e" reads SCAN on e; "USE TEMP B-TREE FOR GROUP BY" reads USE TEMP B-TREE on FOR GROUP BY */
function sqliteStep(detail: string): PlanStep {
  const d = detail.trim();
  let op: string, on: string;
  // old servers say SCAN TABLE t
  const sc = d.match(/^(SCAN|SEARCH)(?: TABLE)?(?: (.*))?$/);
  if (sc) {
    op = sc[1];
    on = sc[2] ?? "";
  } else {
    // the op is its leading capitals, up to a USING, FOR or ON that starts what it works on
    const words = d.split(" ");
    let n = 0;
    while (n < words.length && /^[A-Z][A-Z0-9-]*$/.test(words[n]) && !(n > 0 && /^(USING|FOR|ON)$/.test(words[n]))) n++;
    op = n ? words.slice(0, n).join(" ") : d;
    on = n ? words.slice(n).join(" ") : "";
  }
  const s = step(op, on);
  s.props = [["Detail", d]];
  return s;
}

// ---------- DuckDB: EXPLAIN (FORMAT JSON) / EXPLAIN (ANALYZE, FORMAT JSON) ----------

/** steps DuckDB puts on top that say nothing of their own */
const DUCK_WRAP = new Set(["EXPLAIN_ANALYZE", "EXPLAIN", "QUERY", "RESULT_COLLECTOR"]);

function duckJson(sets: ResultSet[], analyze: boolean): Plan {
  const raw = jsonCell(sets, "DuckDB");
  const doc = parseJson(raw, "DuckDB");
  const isNode = (v: unknown) => isObj(v) && (v.name !== undefined || v.operator_name !== undefined || v.operator_type !== undefined);
  // ANALYZE's profile is a root object (latency in seconds) over the operators
  const root = isObj(doc) && !isNode(doc) ? doc : null;
  const nodes = Array.isArray(doc) ? doc : root ? arr(root.children) : [doc];
  const steps = nodes.filter((v): v is J => isNode(v)).flatMap((n) => duckStep(n, analyze));
  if (!steps.length) throw new Error("There's no plan in what DuckDB sent");
  const latency = root ? num(root.latency) : null;
  return { steps, costs: false, analyze, planningMs: null, executionMs: analyze && latency !== null ? round(latency * 1000) : null, raw };
}

function duckStep(n: J, analyze: boolean): PlanStep[] {
  const name = text(n.operator_name ?? n.name ?? n.operator_type ?? "").trim();
  const info = n.extra_info;
  const kids = arr(n.children).filter(isObj).flatMap((k) => duckStep(k, analyze));
  const empty = info === undefined || info === null || (typeof info === "string" ? !info.trim() : isObj(info) && !Object.keys(info).length);
  if (DUCK_WRAP.has(name.toUpperCase()) && empty) return kids;
  const s = step(name);
  if (isObj(info)) {
    for (const [k, v] of Object.entries(info)) {
      if (k === "Table") s.on = `on ${text(v)}`;
      else if (k === "Estimated Cardinality") s.rows = num(v);
      else s.props.push([k, text(v)]);
    }
  } else if (typeof info === "string" && info.trim()) {
    // older servers send extra_info as one text, its row guess on an EC: line
    const ec = info.match(/(?:^|\n)\s*(?:EC|Estimated Cardinality):\s*~?([\d,.]+)/);
    if (ec) s.rows = num(ec[1]);
    s.props.push(["Info", info.trim()]);
  }
  if (analyze) {
    // operator_timing is the operator's own, in seconds
    const t = num(n.operator_timing ?? n.timing), c = num(n.operator_cardinality ?? n.cardinality);
    if (t !== null || c !== null) s.actual = { ms: round((t ?? 0) * 1000), rows: c ?? 0, loops: 1 };
  }
  s.kids = kids;
  return [s];
}

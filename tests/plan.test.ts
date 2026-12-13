// Tests for the EXPLAIN plan parser (T30, src/lib/plan.ts): each engine's plan rows read into the same tree of steps,
// a step's own cost and time, the costliest (or slowest) step, full scans, and row guesses 5× off or more.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import type { ResultSet } from "../src/bindings/ResultSet";
import { fullScan, parsePlan, rowsOff, selfCost, topStep, type Plan, type PlanStep } from "../src/lib/plan";

/** one result set: its columns as [name, type], its rows as the driver gives them (text) */
const set = (columns: [string, string][], rows: (string | null)[][]): ResultSet => ({
  columns: columns.map(([name, type]) => ({ name, type })),
  rows,
  truncated: false,
});

/** a one-cell result set, the way Postgres, MySQL and MariaDB send their plan */
const cell = (column: string, type: string, text: string) => set([[column, type]], [[text]]);

/** every step of the plan, depth first, in order */
const flat = (plan: Plan): PlanStep[] => {
  const out: PlanStep[] = [];
  const walk = (s: PlanStep) => {
    out.push(s);
    s.kids.forEach(walk);
  };
  plan.steps.forEach(walk);
  return out;
};

/** the step at a path of kid indexes from plan.steps, as topStep gives it */
const at = (plan: Plan, path: number[]): PlanStep => {
  let s = plan.steps[path[0]];
  for (const i of path.slice(1)) s = s.kids[i];
  return s;
};

/** the one step whose op (trimmed) is `op` */
const byOp = (plan: Plan, op: string): PlanStep => {
  const found = flat(plan).filter((s) => s.op.trim() === op);
  if (found.length !== 1) throw new Error(`${found.length} steps are ${op}: ${flat(plan).map((s) => s.op).join(", ")}`);
  return found[0];
};

/** the one step whose row guess is `rows` */
const byRows = (plan: Plan, rows: number): PlanStep => {
  const found = flat(plan).filter((s) => s.rows === rows);
  if (found.length !== 1) throw new Error(`${found.length} steps guess ${rows} rows`);
  return found[0];
};

/** a step built by hand, for the helpers alone */
const step = (s: Partial<PlanStep>): PlanStep => ({ op: "Seq Scan", on: "on t", cost: null, rows: null, props: [], actual: null, kids: [], ...s });

// ---------------------------------------------------------------- Postgres (FORMAT JSON)

/** EXPLAIN (FORMAT JSON) select … from orders o join customers c … where o.status = 'paid' order by o.total */
const PG_PLAIN = JSON.stringify(
  [
    {
      Plan: {
        "Node Type": "Sort",
        "Parallel Aware": false,
        "Async Capable": false,
        "Startup Cost": 115.0,
        "Total Cost": 115.5,
        "Plan Rows": 200,
        "Plan Width": 48,
        "Sort Key": ["o.total DESC"],
        Plans: [
          {
            "Node Type": "Hash Join",
            "Parent Relationship": "Outer",
            "Parallel Aware": false,
            "Async Capable": false,
            "Join Type": "Inner",
            "Startup Cost": 25.0,
            "Total Cost": 110.0,
            "Plan Rows": 200,
            "Plan Width": 48,
            "Inner Unique": true,
            "Hash Cond": "(o.customer_id = c.id)",
            Plans: [
              {
                "Node Type": "Seq Scan",
                "Parent Relationship": "Outer",
                "Parallel Aware": false,
                "Async Capable": false,
                "Relation Name": "orders",
                Alias: "o",
                "Startup Cost": 0.0,
                "Total Cost": 70.0,
                "Plan Rows": 1000,
                "Plan Width": 24,
                Filter: "(status = 'paid'::text)",
              },
              {
                "Node Type": "Hash",
                "Parent Relationship": "Inner",
                "Parallel Aware": false,
                "Async Capable": false,
                "Startup Cost": 20.0,
                "Total Cost": 20.0,
                "Plan Rows": 500,
                "Plan Width": 32,
                Plans: [
                  {
                    "Node Type": "Index Scan",
                    "Parent Relationship": "Outer",
                    "Parallel Aware": false,
                    "Async Capable": false,
                    "Scan Direction": "Forward",
                    "Index Name": "customers_pkey",
                    "Relation Name": "customers",
                    Alias: "c",
                    "Startup Cost": 0.28,
                    "Total Cost": 20.0,
                    "Plan Rows": 500,
                    "Plan Width": 32,
                  },
                ],
              },
            ],
          },
        ],
      },
    },
  ],
  null,
  2,
);

/** EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) of a nested loop: its inner side runs once per outer row (loops 4) */
const PG_ANALYZE = JSON.stringify(
  [
    {
      Plan: {
        "Node Type": "Nested Loop",
        "Parallel Aware": false,
        "Async Capable": false,
        "Join Type": "Inner",
        "Startup Cost": 0.29,
        "Total Cost": 50.4,
        "Plan Rows": 50,
        "Plan Width": 40,
        "Actual Startup Time": 0.03,
        "Actual Total Time": 0.5,
        "Actual Rows": 4,
        "Actual Loops": 1,
        "Inner Unique": false,
        "Shared Hit Blocks": 14,
        "Shared Read Blocks": 0,
        Plans: [
          {
            "Node Type": "Seq Scan",
            "Parent Relationship": "Outer",
            "Parallel Aware": false,
            "Async Capable": false,
            "Relation Name": "customers",
            Alias: "c",
            "Startup Cost": 0.0,
            "Total Cost": 10.5,
            "Plan Rows": 50,
            "Plan Width": 36,
            "Actual Startup Time": 0.01,
            "Actual Total Time": 0.05,
            "Actual Rows": 4,
            "Actual Loops": 1,
            Filter: "(country = 'NZ'::text)",
            "Rows Removed by Filter": 96,
            "Shared Hit Blocks": 2,
            "Shared Read Blocks": 0,
          },
          {
            "Node Type": "Index Scan",
            "Parent Relationship": "Inner",
            "Parallel Aware": false,
            "Async Capable": false,
            "Scan Direction": "Forward",
            "Index Name": "orders_customer_idx",
            "Relation Name": "orders",
            Alias: "o",
            "Startup Cost": 0.29,
            "Total Cost": 0.79,
            "Plan Rows": 1,
            "Plan Width": 8,
            "Actual Startup Time": 0.02,
            "Actual Total Time": 0.1,
            "Actual Rows": 1,
            "Actual Loops": 4,
            "Index Cond": "(customer_id = c.id)",
            "Rows Removed by Index Recheck": 0,
            "Shared Hit Blocks": 12,
            "Shared Read Blocks": 0,
          },
        ],
      },
      Planning: { "Shared Hit Blocks": 8, "Shared Read Blocks": 0 },
      "Planning Time": 0.25,
      Triggers: [],
      "Execution Time": 0.62,
    },
  ],
  null,
  2,
);

/** a Limit that stopped its scan early: rounding gives the scan more time than the Limit over it */
const PG_LIMIT = JSON.stringify([
  {
    Plan: {
      "Node Type": "Limit",
      "Startup Cost": 0.0,
      "Total Cost": 0.15,
      "Plan Rows": 10,
      "Actual Startup Time": 0.008,
      "Actual Total Time": 0.01,
      "Actual Rows": 10,
      "Actual Loops": 1,
      Plans: [
        {
          "Node Type": "Seq Scan",
          "Parent Relationship": "Outer",
          "Relation Name": "orders",
          Alias: "orders",
          "Startup Cost": 0.0,
          "Total Cost": 15.0,
          "Plan Rows": 1000,
          "Actual Startup Time": 0.007,
          "Actual Total Time": 0.012,
          "Actual Rows": 10,
          "Actual Loops": 1,
        },
      ],
    },
    "Planning Time": 0.05,
    "Execution Time": 0.03,
  },
]);

const pg = (json: string) => [cell("QUERY PLAN", "json", json)];

describe("Postgres", () => {
  test("plain: the tree, its costs and row guesses, no actuals", () => {
    const plan = parsePlan("pgJson", pg(PG_PLAIN), false);
    expect(plan.steps.length).toBe(1);
    expect(plan.costs).toBe(true);
    expect(plan.analyze).toBe(false);
    expect(plan.planningMs).toBeNull();
    expect(plan.executionMs).toBeNull();
    expect(plan.raw).toBe(PG_PLAIN);

    const sort = plan.steps[0];
    expect(sort.op).toBe("Sort");
    expect(sort.cost).toEqual({ startup: 115.0, total: 115.5 });
    expect(sort.rows).toBe(200);
    expect(sort.kids.length).toBe(1);

    const join = sort.kids[0];
    expect(join.op).toBe("Hash Join");
    expect(join.cost).toEqual({ startup: 25.0, total: 110.0 });
    expect(join.kids.map((k) => k.op)).toEqual(["Seq Scan", "Hash"]);
    expect(join.props.some(([label, value]) => /hash cond/i.test(label) && value.includes("o.customer_id = c.id"))).toBe(true);

    const scan = join.kids[0];
    expect(scan.on).toBe("on orders o");
    expect(scan.cost).toEqual({ startup: 0, total: 70 });
    expect(scan.rows).toBe(1000);
    expect(scan.kids).toEqual([]);
    expect(scan.props.some(([label, value]) => /^filter/i.test(label) && value.includes("'paid'"))).toBe(true);

    const hash = join.kids[1];
    expect(hash.kids.map((k) => k.op)).toEqual(["Index Scan"]);
    expect(hash.kids[0].rows).toBe(500);

    for (const s of flat(plan)) expect(s.actual).toBeNull();
  });

  test("plain: own costs, the costliest step, full scans", () => {
    const plan = parsePlan("pgJson", pg(PG_PLAIN), false);
    const [sort, join, scan, hash, index] = flat(plan);
    expect(selfCost(sort)).toBeCloseTo(5.5);
    expect(selfCost(join)).toBeCloseTo(20);
    expect(selfCost(scan)).toBeCloseTo(70);
    expect(selfCost(hash)).toBeCloseTo(0);
    expect(selfCost(index)).toBeCloseTo(20);
    expect(topStep(plan)).toEqual([0, 0, 0]);
    expect(flat(plan).map(fullScan)).toEqual([false, false, true, false, false]);
    // without ANALYZE there's nothing to compare the guess with
    for (const s of flat(plan)) expect(rowsOff(s)).toBeNull();
  });

  test("analyze: own time over all loops, rows times loops, planning and execution time", () => {
    const plan = parsePlan("pgJson", pg(PG_ANALYZE), true);
    expect(plan.analyze).toBe(true);
    expect(plan.costs).toBe(true);
    expect(plan.planningMs).toBeCloseTo(0.25);
    expect(plan.executionMs).toBeCloseTo(0.62);
    expect(plan.raw).toBe(PG_ANALYZE);

    const loop = plan.steps[0];
    expect(loop.op).toBe("Nested Loop");
    const [outer, inner] = loop.kids;
    expect(outer.op).toBe("Seq Scan");
    expect(inner.op).toBe("Index Scan");

    // the inner side: 0.1 ms a loop, 4 loops, no steps under it
    expect(inner.actual?.ms).toBeCloseTo(0.4);
    expect(inner.actual?.rows).toBe(4);
    expect(inner.actual?.loops).toBe(4);
    expect(outer.actual?.ms).toBeCloseTo(0.05);
    expect(outer.actual?.rows).toBe(4);
    expect(outer.actual?.loops).toBe(1);
    // the loop's own: 0.5 ms, less the outer side's 0.05 and the inner side's 4 × 0.1
    expect(loop.actual?.ms).toBeCloseTo(0.05);
    expect(loop.actual?.rows).toBe(4);
    expect(loop.actual?.loops).toBe(1);

    // by cost the loop itself is the costliest (50.4 − 10.5 − 0.79); with ANALYZE the slowest step wins
    expect(selfCost(loop)).toBeCloseTo(39.11);
    expect(topStep(plan)).toEqual([0, 1]);
  });

  test("analyze: row guesses 5× off are flagged, close ones aren't", () => {
    const plan = parsePlan("pgJson", pg(PG_ANALYZE), true);
    const [loop, outer, inner] = flat(plan);
    // guessed 50, got 4: 12.5× too many
    expect(rowsOff(outer)).toBeCloseTo(4 / 50);
    expect(rowsOff(loop)).toBeCloseTo(4 / 50);
    // guessed 1 a loop, got 1 a loop
    expect(rowsOff(inner)).toBeNull();
  });

  test("analyze: a step's own time is never below 0", () => {
    const plan = parsePlan("pgJson", pg(PG_LIMIT), true);
    const limit = plan.steps[0];
    expect(limit.actual?.ms).toBe(0);
    expect(limit.kids[0].actual?.ms).toBeCloseTo(0.012);
    // the Limit's cost is under its scan's total: its own cost is 0, not negative
    expect(selfCost(limit)).toBe(0);
    expect(fullScan(limit.kids[0])).toBe(true);
    expect(topStep(plan)).toEqual([0, 0]);
  });
});

// ---------------------------------------------------------------- CockroachDB (EXPLAIN, rows of text)

const CRDB_PLAIN = [
  "distribution: local",
  "vectorized: true",
  "",
  "• sort",
  "│ estimated row count: 210",
  "│ order: +total",
  "│",
  "└── • filter",
  "    │ estimated row count: 210",
  "    │ filter: status = 'paid'",
  "    │",
  "    └── • scan",
  "          estimated row count: 1,000 (100% of the table; stats collected 2 hours ago)",
  "          table: orders@orders_pkey",
  "          spans: FULL SCAN",
];

const CRDB_POINT = [
  "distribution: local",
  "vectorized: true",
  "",
  "• scan",
  "  estimated row count: 1 (<0.01% of the table; stats collected 2 hours ago)",
  "  table: orders@orders_pkey",
  "  spans: [/42 - /42]",
];

const CRDB_ANALYZE = [
  "planning time: 1ms",
  "execution time: 5ms",
  "distribution: local",
  "vectorized: true",
  "rows decoded from KV: 1,000 (78 KiB, 2 gRPC calls)",
  "cumulative time spent in KV: 3ms",
  "maximum memory usage: 60 KiB",
  "network usage: 0 B (0 messages)",
  "sql cpu time: 2ms",
  "isolation level: serializable",
  "priority: normal",
  "quality of service: regular",
  "",
  "• sort",
  "│ sql nodes: n1",
  "│ actual row count: 210",
  "│ estimated max memory allocated: 20 KiB",
  "│ estimated row count: 210",
  "│ order: +total",
  "│",
  "└── • filter",
  "    │ sql nodes: n1",
  "    │ actual row count: 210",
  "    │ execution time: 1ms",
  "    │ estimated row count: 210",
  "    │ filter: status = 'paid'",
  "    │",
  "    └── • scan",
  "          sql nodes: n1",
  "          kv nodes: n1",
  "          actual row count: 1,000",
  "          execution time: 4ms",
  "          KV time: 3ms",
  "          KV contention time: 0µs",
  "          KV rows decoded: 1,000",
  "          KV bytes read: 78 KiB",
  "          KV gRPC calls: 2",
  "          estimated max memory allocated: 30 KiB",
  "          estimated row count: 1,000 (100% of the table; stats collected 2 hours ago)",
  "          table: orders@orders_pkey",
  "          spans: FULL SCAN",
];

const crdb = (lines: string[]) => [set([["info", "text"]], lines.map((l) => [l]))];

describe("CockroachDB", () => {
  test("plain: the tree from the text, row guesses, no costs", () => {
    const plan = parsePlan("crdbText", crdb(CRDB_PLAIN), false);
    expect(plan.costs).toBe(false);
    expect(plan.analyze).toBe(false);
    expect(plan.raw).toBe(CRDB_PLAIN.join("\n"));
    // the header lines aren't steps
    expect(plan.steps.length).toBe(1);

    const sort = plan.steps[0];
    expect(sort.op).toBe("sort");
    expect(sort.rows).toBe(210);
    expect(sort.kids.length).toBe(1);
    const filter = sort.kids[0];
    expect(filter.op).toBe("filter");
    expect(filter.rows).toBe(210);
    expect(filter.kids.length).toBe(1);
    const scan = filter.kids[0];
    expect(scan.op).toBe("scan");
    // "1,000 (100% of the table; …)" reads as 1000
    expect(scan.rows).toBe(1000);
    expect(scan.kids).toEqual([]);

    for (const s of flat(plan)) {
      expect(s.cost).toBeNull();
      expect(selfCost(s)).toBeNull();
      expect(s.actual).toBeNull();
    }
    // no costs and no times: nothing to pick
    expect(topStep(plan)).toBeNull();
  });

  test("a scan is full only with FULL SCAN", () => {
    const full = parsePlan("crdbText", crdb(CRDB_PLAIN), false);
    expect(flat(full).map(fullScan)).toEqual([false, false, true]);
    const point = parsePlan("crdbText", crdb(CRDB_POINT), false);
    expect(point.steps.length).toBe(1);
    expect(point.steps[0].op).toBe("scan");
    expect(point.steps[0].rows).toBe(1);
    expect(fullScan(point.steps[0])).toBe(false);
  });

  test("analyze: actual rows and execution time, planning and execution time from the head", () => {
    const plan = parsePlan("crdbText", crdb(CRDB_ANALYZE), true);
    expect(plan.analyze).toBe(true);
    expect(plan.costs).toBe(false);
    expect(plan.raw).toBe(CRDB_ANALYZE.join("\n"));
    expect(plan.planningMs).toBe(1);
    expect(plan.executionMs).toBe(5);
    expect(plan.steps.length).toBe(1);

    const scan = plan.steps[0].kids[0].kids[0];
    expect(scan.op).toBe("scan");
    expect(scan.rows).toBe(1000);
    expect(scan.actual?.ms).toBe(4);
    expect(scan.actual?.rows).toBe(1000);
    expect(fullScan(scan)).toBe(true);
    // the scan is the slowest step whether a node's execution time counts the nodes under it or not
    expect(topStep(plan)).toEqual([0, 0, 0]);
    // guessed 1,000, read 1,000
    expect(rowsOff(scan)).toBeNull();
  });
});

// ---------------------------------------------------------------- MySQL (EXPLAIN FORMAT=TREE, one cell)

const MY_PLAIN = [
  "-> Nested loop inner join  (cost=13.75 rows=30)",
  "    -> Filter: (c.country = 'NZ')  (cost=10.25 rows=10)",
  "        -> Table scan on c  (cost=10.25 rows=100)",
  "    -> Index lookup on o using idx_customer (customer_id=c.id)  (cost=0.25 rows=3)",
  "",
].join("\n");

const MY_ANALYZE = [
  "-> Nested loop inner join  (cost=13.75 rows=30) (actual time=0.120..0.950 rows=28 loops=1)",
  "    -> Filter: (c.country = 'NZ')  (cost=10.25 rows=10) (actual time=0.080..0.400 rows=7 loops=1)",
  "        -> Table scan on c  (cost=10.25 rows=100) (actual time=0.060..0.300 rows=100 loops=1)",
  "    -> Index lookup on o using idx_customer (customer_id=c.id)  (cost=0.25 rows=3) (actual time=0.050..0.070 rows=4 loops=7)",
  "",
].join("\n");

const my = (text: string) => [cell("EXPLAIN", "text", text)];

describe("MySQL", () => {
  test("plain: nesting by indent, costs, the inner side's cost times the outer side's rows", () => {
    const plan = parsePlan("mysqlTree", my(MY_PLAIN), false);
    expect(plan.costs).toBe(true);
    expect(plan.analyze).toBe(false);
    expect(plan.raw).toBe(MY_PLAIN);
    expect(plan.steps.length).toBe(1);

    const loop = plan.steps[0];
    expect(loop.op).toStartWith("Nested loop");
    expect(loop.cost?.total).toBeCloseTo(13.75);
    expect(loop.rows).toBe(30);
    expect(loop.kids.length).toBe(2);

    const [filter, lookup] = loop.kids;
    expect(filter.op).toStartWith("Filter");
    expect(filter.rows).toBe(10);
    expect(filter.kids.length).toBe(1);
    const scan = filter.kids[0];
    expect(scan.op).toBe("Table scan");
    expect(scan.cost?.total).toBeCloseTo(10.25);
    expect(scan.rows).toBe(100);
    // 0.25 a loop, once for each of the outer side's 10 rows
    expect(lookup.cost?.total).toBeCloseTo(2.5);
    expect(lookup.rows).toBe(3);
    expect(lookup.kids).toEqual([]);

    expect(selfCost(loop)).toBeCloseTo(1.0);
    expect(selfCost(filter)).toBeCloseTo(0);
    expect(selfCost(scan)).toBeCloseTo(10.25);
    expect(selfCost(lookup)).toBeCloseTo(2.5);
    expect(topStep(plan)).toEqual([0, 0, 0]);

    expect(fullScan(scan)).toBe(true);
    expect(fullScan(lookup)).toBe(false);
    expect(fullScan(filter)).toBe(false);
    for (const s of flat(plan)) expect(s.actual).toBeNull();
  });

  test("analyze: own time over all loops", () => {
    const plan = parsePlan("mysqlTree", my(MY_ANALYZE), true);
    expect(plan.analyze).toBe(true);
    expect(plan.raw).toBe(MY_ANALYZE);
    const loop = plan.steps[0];
    const [filter, lookup] = loop.kids;
    const scan = filter.kids[0];

    // 0.070 ms a loop, 7 loops
    expect(lookup.actual?.loops).toBe(7);
    expect(lookup.actual?.ms).toBeCloseTo(0.49);
    expect(scan.actual?.ms).toBeCloseTo(0.3);
    expect(scan.actual?.rows).toBe(100);
    expect(scan.actual?.loops).toBe(1);
    // the filter's own: 0.4 less the scan's 0.3
    expect(filter.actual?.ms).toBeCloseTo(0.1);
    expect(filter.actual?.rows).toBe(7);
    // the loop's own: 0.95 less the filter's 0.4 and the lookup's 7 × 0.07
    expect(loop.actual?.ms).toBeCloseTo(0.06);
    expect(loop.actual?.rows).toBe(28);

    // the lookup's 7 loops make it the slowest step, though one loop of it is quicker than the scan
    expect(topStep(plan)).toEqual([0, 1]);
    // guessed 10, got 7; guessed 100, got 100
    expect(rowsOff(filter)).toBeNull();
    expect(rowsOff(scan)).toBeNull();
  });
});

// ---------------------------------------------------------------- MariaDB (EXPLAIN FORMAT=JSON, one cell)

const MARIA_PLAIN = JSON.stringify(
  {
    query_block: {
      select_id: 1,
      cost: 0.0402,
      filesort: {
        sort_key: "o.total desc",
        temporary_table: {
          nested_loop: [
            {
              table: {
                table_name: "c",
                access_type: "ALL",
                possible_keys: ["PRIMARY"],
                loops: 1,
                rows: 100,
                cost: 0.0175,
                filtered: 10,
                attached_condition: "c.country = 'NZ'",
              },
            },
            {
              table: {
                table_name: "o",
                access_type: "ref",
                possible_keys: ["idx_customer"],
                key: "idx_customer",
                key_length: "4",
                used_key_parts: ["customer_id"],
                ref: ["shop.c.id"],
                loops: 10,
                rows: 3,
                cost: 0.0227,
                filtered: 100,
              },
            },
          ],
        },
      },
    },
  },
  null,
  2,
);

const MARIA_ANALYZE = JSON.stringify(
  {
    query_optimization: { r_total_time_ms: 0.12 },
    query_block: {
      select_id: 1,
      cost: 0.0402,
      r_loops: 1,
      r_total_time_ms: 1.25,
      filesort: {
        sort_key: "o.total desc",
        r_loops: 1,
        r_total_time_ms: 0.05,
        r_used_priority_queue: false,
        r_output_rows: 28,
        r_buffer_size: "2Kb",
        r_sort_mode: "sort_key,rowid",
        temporary_table: {
          nested_loop: [
            {
              table: {
                table_name: "c",
                access_type: "ALL",
                possible_keys: ["PRIMARY"],
                loops: 1,
                r_loops: 1,
                rows: 100,
                r_rows: 100,
                cost: 0.0175,
                r_table_time_ms: 0.3,
                r_other_time_ms: 0.05,
                r_engine_stats: { pages_accessed: 2 },
                filtered: 10,
                r_filtered: 7,
                attached_condition: "c.country = 'NZ'",
              },
            },
            {
              table: {
                table_name: "o",
                access_type: "ref",
                possible_keys: ["idx_customer"],
                key: "idx_customer",
                key_length: "4",
                used_key_parts: ["customer_id"],
                ref: ["shop.c.id"],
                loops: 10,
                r_loops: 7,
                rows: 3,
                r_rows: 4,
                cost: 0.0227,
                r_table_time_ms: 0.6,
                r_other_time_ms: 0.01,
                r_engine_stats: { pages_accessed: 14 },
                filtered: 100,
                r_filtered: 100,
              },
            },
          ],
        },
      },
    },
  },
  null,
  2,
);

const maria = (json: string) => [cell("EXPLAIN", "text", json)];

describe("MariaDB", () => {
  test("plain: a step per table, nested under the sort, row guesses, ALL is a full scan", () => {
    const plan = parsePlan("mariaJson", maria(MARIA_PLAIN), false);
    expect(plan.analyze).toBe(false);
    expect(plan.raw).toBe(MARIA_PLAIN);
    expect(plan.steps.length).toBeGreaterThan(0);

    const c = byRows(plan, 100);
    const o = byRows(plan, 3);
    expect(fullScan(c)).toBe(true);
    expect(fullScan(o)).toBe(false);
    // the tables sit under something (the sort, the loop), not at the top
    expect(plan.steps.includes(c)).toBe(false);
    expect(plan.steps.includes(o)).toBe(false);
    for (const s of flat(plan)) expect(s.actual).toBeNull();
  });

  test("analyze: each table's loops and time", () => {
    const plan = parsePlan("mariaJson", maria(MARIA_ANALYZE), true);
    expect(plan.analyze).toBe(true);
    expect(plan.raw).toBe(MARIA_ANALYZE);
    const c = byRows(plan, 100);
    const o = byRows(plan, 3);
    expect(c.actual?.loops).toBe(1);
    expect(o.actual?.loops).toBe(7);
    for (const s of [c, o]) expect(s.actual!.ms).toBeGreaterThanOrEqual(0);
    expect(fullScan(c)).toBe(true);
    expect(topStep(plan)).not.toBeNull();
  });
});

// ---------------------------------------------------------------- SQLite (EXPLAIN QUERY PLAN rows)

/** select … from employees e join depts d … where e.salary > (select avg(salary) from salaries s where …) order by e.name */
const LITE_ROWS = [
  ["3", "0", "0", "SCAN e"],
  ["7", "0", "0", "SEARCH d USING INTEGER PRIMARY KEY (rowid=?)"],
  ["12", "0", "0", "CORRELATED SCALAR SUBQUERY 1"],
  ["16", "12", "0", "SEARCH s USING INDEX salaries_emp (emp_id=?)"],
  ["40", "0", "0", "USE TEMP B-TREE FOR ORDER BY"],
];

const lite = (rows: string[][]) => [
  set(
    [
      ["id", "integer"],
      ["parent", "integer"],
      ["notused", "integer"],
      ["detail", "text"],
    ],
    rows,
  ),
];

describe("SQLite", () => {
  test("its top-level lines are the top steps, a subquery's lines its kids", () => {
    const plan = parsePlan("sqliteEqp", lite(LITE_ROWS), false);
    expect(plan.costs).toBe(false);
    expect(plan.analyze).toBe(false);
    expect(plan.planningMs).toBeNull();
    expect(plan.executionMs).toBeNull();
    // no QUERY PLAN root
    expect(plan.steps.length).toBe(4);
    expect(plan.steps.map((s) => s.kids.length)).toEqual([0, 0, 1, 0]);

    const scan = plan.steps[0];
    expect(scan.op).toBe("SCAN");
    expect(scan.on).toBe("e");
    for (const s of flat(plan)) {
      expect(s.cost).toBeNull();
      expect(s.rows).toBeNull();
      expect(s.actual).toBeNull();
      expect(selfCost(s)).toBeNull();
    }
    expect(topStep(plan)).toBeNull();
    for (const line of ["SCAN e", "CORRELATED SCALAR SUBQUERY 1", "SEARCH s USING INDEX salaries_emp (emp_id=?)"]) {
      expect(plan.raw).toContain(line);
    }
  });

  test("SCAN without USING is a full scan; SEARCH and a covering index scan aren't", () => {
    const plan = parsePlan("sqliteEqp", lite(LITE_ROWS), false);
    expect(flat(plan).map(fullScan)).toEqual([true, false, false, false, false]);
    const covering = parsePlan("sqliteEqp", lite([["2", "0", "0", "SCAN t USING COVERING INDEX t_ab"]]), false);
    expect(covering.steps.length).toBe(1);
    expect(fullScan(covering.steps[0])).toBe(false);
  });
});

// ---------------------------------------------------------------- DuckDB (EXPLAIN (FORMAT JSON))

// DuckDB pads some operator names ("SEQ_SCAN "): the parser has to read them trimmed
const DUCK_PLAIN = JSON.stringify(
  [
    {
      name: "PROJECTION",
      children: [
        {
          name: "HASH_JOIN",
          children: [
            {
              name: "SEQ_SCAN ",
              children: [],
              extra_info: {
                Table: "orders",
                Type: "Sequential Scan",
                Projections: ["customer_id", "total"],
                Filters: "status='paid'",
                "Estimated Cardinality": "200",
              },
            },
            {
              name: "SEQ_SCAN ",
              children: [],
              extra_info: { Table: "customers", Type: "Sequential Scan", Projections: ["id", "name"], "Estimated Cardinality": "500" },
            },
          ],
          extra_info: { "Join Type": "INNER", Conditions: "customer_id = id", "Estimated Cardinality": "180" },
        },
      ],
      extra_info: { Projections: ["name", "total"], "Estimated Cardinality": "180" },
    },
  ],
  null,
  4,
);

/** EXPLAIN (ANALYZE, FORMAT JSON): the profiler's tree, its timings in seconds. Its nodes name themselves in
 *  operator_name and operator_type (not name), under a root for the query and an EXPLAIN_ANALYZE node */
const duckNode = (name: string, seconds: number, rows: number, extra: Record<string, unknown>, children: unknown[] = []) => ({
  cpu_time: seconds,
  extra_info: extra,
  cumulative_cardinality: rows,
  operator_type: name.trim(),
  operator_cardinality: rows,
  cumulative_rows_scanned: 0,
  operator_rows_scanned: rows,
  operator_timing: seconds,
  result_set_size: rows * 16,
  operator_name: name,
  children,
});

const DUCK_ANALYZE = JSON.stringify(
  {
    query_name: "select c.name, o.total from orders o join customers c on o.customer_id = c.id where o.status = 'paid'",
    blocked_thread_time: 0.0,
    latency: 0.002,
    rows_returned: 180,
    result_set_size: 2880,
    cumulative_rows_scanned: 700,
    cumulative_cardinality: 1060,
    cpu_time: 0.0019,
    extra_info: {},
    children: [
      duckNode("EXPLAIN_ANALYZE", 0.000001, 0, {}, [
        duckNode("PROJECTION", 0.00001, 180, { Projections: ["name", "total"], "Estimated Cardinality": "180" }, [
          duckNode("HASH_JOIN", 0.0004, 180, { "Join Type": "INNER", Conditions: "customer_id = id", "Estimated Cardinality": "180" }, [
            duckNode("TABLE_SCAN", 0.0012, 200, { Table: "orders", Type: "Sequential Scan", Filters: "status='paid'", "Estimated Cardinality": "200" }),
            duckNode("TABLE_SCAN", 0.0003, 500, { Table: "customers", Type: "Sequential Scan", "Estimated Cardinality": "500" }),
          ]),
        ]),
      ]),
    ],
  },
  null,
  4,
);

const duck = (key: string, json: string) => [
  set(
    [
      ["explain_key", "varchar"],
      ["explain_value", "varchar"],
    ],
    [[key, json]],
  ),
];

describe("DuckDB", () => {
  test("plain: the operator tree, its cardinality guesses, no costs", () => {
    const plan = parsePlan("duckJson", duck("physical_plan", DUCK_PLAIN), false);
    expect(plan.costs).toBe(false);
    expect(plan.analyze).toBe(false);
    expect(plan.raw).toBe(DUCK_PLAIN);
    expect(plan.steps.length).toBe(1);

    const projection = plan.steps[0];
    expect(projection.op.trim()).toBe("PROJECTION");
    expect(projection.rows).toBe(180);
    const join = projection.kids[0];
    expect(join.op.trim()).toBe("HASH_JOIN");
    expect(join.kids.length).toBe(2);
    expect(join.kids.map((k) => k.rows)).toEqual([200, 500]);
    expect(join.kids.map(fullScan)).toEqual([true, true]);
    expect(fullScan(join)).toBe(false);
    expect(fullScan(projection)).toBe(false);

    for (const s of flat(plan)) {
      expect(s.cost).toBeNull();
      expect(s.actual).toBeNull();
    }
    expect(topStep(plan)).toBeNull();
  });

  test("analyze: each operator's timing in ms and its rows, the slowest picked", () => {
    const plan = parsePlan("duckJson", duck("analyzed_plan", DUCK_ANALYZE), true);
    expect(plan.analyze).toBe(true);
    expect(plan.raw).toBe(DUCK_ANALYZE);

    const scans = flat(plan).filter((s) => s.op.trim() === "TABLE_SCAN");
    expect(scans.length).toBe(2);
    const [orders, customers] = scans;
    expect(orders.actual?.ms).toBeCloseTo(1.2);
    expect(orders.actual?.rows).toBe(200);
    expect(customers.actual?.ms).toBeCloseTo(0.3);
    expect(customers.actual?.rows).toBe(500);
    expect(scans.map(fullScan)).toEqual([true, true]);
    // guessed what it got
    expect(rowsOff(orders)).toBeNull();

    const join = byOp(plan, "HASH_JOIN");
    expect(join.actual!.ms).toBeGreaterThanOrEqual(0);
    // the orders scan is the slowest whether a timing counts the operators under it or not
    const top = topStep(plan);
    expect(top).not.toBeNull();
    expect(at(plan, top!)).toBe(orders);
  });
});

// ---------------------------------------------------------------- the helpers, on steps built by hand

describe("selfCost", () => {
  test("total minus the kids' totals", () => {
    const s = step({
      cost: { startup: 5, total: 100 },
      kids: [step({ cost: { startup: 0, total: 30 } }), step({ cost: { startup: 0, total: 45.5 } })],
    });
    expect(selfCost(s)).toBeCloseTo(24.5);
  });

  test("never below 0", () => {
    // a Limit reads only the first rows of the scan under it: its total is under the scan's
    const s = step({ op: "Limit", cost: { startup: 0, total: 0.5 }, kids: [step({ cost: { startup: 0, total: 100 } })] });
    expect(selfCost(s)).toBe(0);
  });

  test("null without costs", () => {
    expect(selfCost(step({ op: "SCAN", on: "e" }))).toBeNull();
  });

  test("a leaf's own cost is its total", () => {
    expect(selfCost(step({ cost: { startup: 0, total: 12.25 } }))).toBeCloseTo(12.25);
  });
});

describe("fullScan", () => {
  test("by op", () => {
    expect(fullScan(step({ op: "Seq Scan", on: "on orders o" }))).toBe(true);
    expect(fullScan(step({ op: "Table scan", on: "on c" }))).toBe(true);
    expect(fullScan(step({ op: "SCAN", on: "e" }))).toBe(true);
    expect(fullScan(step({ op: "Index Scan", on: "using orders_pkey on orders" }))).toBe(false);
    expect(fullScan(step({ op: "Index Only Scan", on: "using orders_pkey on orders" }))).toBe(false);
    expect(fullScan(step({ op: "Hash Join", on: "" }))).toBe(false);
    expect(fullScan(step({ op: "SEARCH", on: "d" }))).toBe(false);
  });
});

describe("rowsOff", () => {
  const analyzed = (guess: number | null, got: number, loops = 1) => step({ rows: guess, actual: { ms: 1, rows: got, loops } });

  test("5× or more either way: actual over guessed", () => {
    expect(rowsOff(analyzed(100, 500))).toBeCloseTo(5);
    expect(rowsOff(analyzed(100, 1200))).toBeCloseTo(12);
    expect(rowsOff(analyzed(100, 20))).toBeCloseTo(0.2);
    expect(rowsOff(analyzed(1000, 100))).toBeCloseTo(0.1);
  });

  test("under 5× either way: null", () => {
    expect(rowsOff(analyzed(100, 100))).toBeNull();
    expect(rowsOff(analyzed(100, 499))).toBeNull();
    expect(rowsOff(analyzed(100, 21))).toBeNull();
  });

  test("null without ANALYZE or without a guess", () => {
    expect(rowsOff(step({ rows: 100 }))).toBeNull();
    expect(rowsOff(analyzed(null, 500))).toBeNull();
  });
});

describe("topStep", () => {
  const plan = (steps: PlanStep[], analyze: boolean, costs = true): Plan => ({ steps, costs, analyze, planningMs: null, executionMs: null, raw: "" });

  test("by own cost, as a path of kid indexes", () => {
    const steps = [
      step({
        cost: { startup: 0, total: 100 },
        kids: [step({ cost: { startup: 0, total: 10 } }), step({ cost: { startup: 0, total: 60 }, kids: [step({ cost: { startup: 0, total: 5 } })] })],
      }),
    ];
    // own costs: 30, 10, 55, 5
    expect(topStep(plan(steps, false))).toEqual([0, 1]);
  });

  test("with analyze, by own time", () => {
    const steps = [
      step({
        cost: { startup: 0, total: 100 },
        actual: { ms: 0.1, rows: 1, loops: 1 },
        kids: [
          step({ cost: { startup: 0, total: 10 }, actual: { ms: 9, rows: 1, loops: 1 } }),
          step({ cost: { startup: 0, total: 60 }, actual: { ms: 2, rows: 1, loops: 1 } }),
        ],
      }),
    ];
    expect(topStep(plan(steps, true))).toEqual([0, 0]);
  });

  test("null when the plan has neither costs nor times", () => {
    expect(topStep(plan([step({ op: "SCAN", on: "e" }), step({ op: "SEARCH", on: "d" })], false, false))).toBeNull();
  });
});

// ---------------------------------------------------------------- rows that aren't a plan

describe("garbage", () => {
  const forms = ["pgJson", "crdbText", "mysqlTree", "mariaJson", "sqliteEqp", "duckJson"] as const;

  test("no result set at all throws, on every form", () => {
    for (const form of forms) expect(() => parsePlan(form, [], false)).toThrow();
  });

  test("a result set with no rows throws, on every form", () => {
    for (const form of forms) expect(() => parsePlan(form, [set([["QUERY PLAN", "text"]], [])], false)).toThrow();
  });

  test("text that isn't the form's JSON throws", () => {
    expect(() => parsePlan("pgJson", pg("not json at all"), false)).toThrow();
    expect(() => parsePlan("pgJson", pg('{"a": 1}'), false)).toThrow();
    expect(() => parsePlan("mariaJson", maria("{oops"), false)).toThrow();
    expect(() => parsePlan("duckJson", duck("physical_plan", "[{"), false)).toThrow();
  });

  test("a MySQL cell with no steps throws", () => {
    expect(() => parsePlan("mysqlTree", my("hello there"), false)).toThrow();
  });

  test("the error has a message to show", () => {
    try {
      parsePlan("pgJson", pg("not json at all"), false);
      throw new Error("parsePlan didn't throw");
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      expect((e as Error).message.length).toBeGreaterThan(0);
      expect((e as Error).message).not.toBe("parsePlan didn't throw");
    }
  });
});

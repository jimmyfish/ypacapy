// Tests for what each tab kind says about itself (src/store/tabKinds.ts): its name, its title (the tab's tooltip and the
// Task Manager's label), why it can't be pinned, and its subject in an ask. The tabs bar, Task Manager and kit.ts each
// had their own ladder over the kinds and they drifted: the Task Manager labelled a sizes tab "Diagram".
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, mock, test } from "bun:test";
import type { Tab } from "../src/types";

// nothing here calls Rust, but the module may reach the store's imports: keep Tauri out of it
mock.module("@tauri-apps/api/core", () => ({ invoke: async () => null }));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { tabName, tabTitle, tabPinNote, tabSubject } = await import("../src/store/tabKinds");

const run = { status: "idle" } as const;

/** one minimal tab of each kind */
const TABS = {
  query: { id: "q", kind: "query", title: "Query 1", sql: "select 1", run },
  table: { id: "t", kind: "table", schema: "public", table: "orders", where: "", offset: 0, view: "rows", run },
  key: { id: "k", kind: "key", key: "user:1", pattern: "*", starts: [], page: 0, run },
  diagram: { id: "d", kind: "diagram", database: "shop", schema: "public", origin: null, tables: [], detail: "all", moves: {}, run },
  sizes: { id: "s", kind: "sizes", database: "shop", schema: "public", run },
  ddl: { id: "x", kind: "ddl", database: "shop", schema: "public", whole: false, run },
  compare: { id: "c", kind: "compare", to: { connId: "c1", database: "shop", schema: "public" }, from: null, run },
} as unknown as Record<Tab["kind"], Tab>;

describe("tabTitle", () => {
  test("a sizes tab is titled by its schema, not Diagram", () => {
    expect(tabTitle(TABS.sizes)).toBe("Sizes of public");
  });

  test("the other kinds", () => {
    expect(tabTitle(TABS.query)).toBe("Query 1");
    expect(tabTitle(TABS.table)).toBe("public.orders");
    expect(tabTitle(TABS.diagram)).toBe("Diagram of public");
    expect(tabTitle(TABS.ddl)).toBe("DDL of public");
    expect(tabTitle(TABS.compare)).toBe("Compare public");
  });
});

describe("tabName", () => {
  test("a sizes tab", () => {
    expect(tabName(TABS.sizes)).toBe("public sizes");
  });

  test("a whole-database DDL tab is named and titled by its database", () => {
    const whole = { ...TABS.ddl, whole: true } as Tab;
    expect(tabName(whole)).toBe("shop DDL");
    expect(tabTitle(whole)).toBe("DDL of shop");
  });
});

describe("tabPinNote", () => {
  test("query, table and key tabs can be pinned: no note", () => {
    for (const k of ["query", "table", "key"] as const) expect(tabPinNote(TABS[k])).toBeUndefined();
  });

  test("diagram, sizes, DDL and compare tabs can't: a note says why", () => {
    for (const k of ["diagram", "sizes", "ddl", "compare"] as const) {
      const note = tabPinNote(TABS[k]);
      expect(typeof note).toBe("string");
      expect(note!.length).toBeGreaterThan(0);
    }
  });
});

describe("tabSubject", () => {
  test("names a sizes tab as tabName does", () => {
    expect(tabSubject(TABS.sizes).name).toBe("public sizes");
  });
});

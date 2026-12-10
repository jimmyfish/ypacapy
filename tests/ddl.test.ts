// Tests for DDL from the catalog (T28): the store's DDL actions (src/store/ddl.ts): opening a schema's DDL tab, reading
// it, its Whole database switch, Show DDL on a table, and a table tab's DDL view read.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Ddl } from "../src/bindings/Ddl";

/** what object_ddl answers: a schema read on PostgreSQL */
const DDL: Ddl = {
  text: "-- shop_prod / shop / public\n-- Rebuilt from the catalog\n\n-- Tables\ncreate table public.orders (\n  id bigint not null\n);\n\ncreate table public.users (\n  id bigint not null\n);\n",
  parts: [{ label: "Tables", count: 2, line: 3 }],
  source: "Rebuilt from the catalog.",
};

/** object_ddl throws this when set, as Rust's errors arrive (a string) */
let failWith: string | null = null;
/** object_ddl holds its answer while set: each held call's resolve waits here */
let holding = false;
let held: ((d: Ddl) => void)[] = [];
/** every invoke since the test began: the command and its arguments */
let calls: { cmd: string; args: Record<string, unknown> }[] = [];

// the store calls Rust through invoke: object_ddl answers DDL (a new copy each time), holds, or throws failWith; every
// other command (a table tab's rows and Info, opened beside its DDL view) fails, which those reads already handle
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd !== "object_ddl") throw `${cmd} isn't answered in this test`;
    if (holding) return new Promise<Ddl>((r) => held.push(r));
    if (failWith !== null) throw failWith;
    return structuredClone(DDL);
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { emptySession, newQuery, readDone, uid } = await import("../src/store/kit");
const { runError } = await import("../src/types");

const session = () => useStore.getState().sessions.c1;
const ddlTabs = () => session().tabs.filter((t) => t.kind === "ddl");
const ddlCalls = () => calls.filter((c) => c.cmd === "object_ddl");
const tabById = (id: string) => session().tabs.find((t) => t.id === id)!;

/** Waits until every answer the mock gave has landed (the mock answers at once, so a few turns is plenty). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

/** One open connection c1 on `engine`, on database shop with public loaded in the tree, and `tabs` open (the first
 *  active) */
function seed(engine = "postgres", tabs: unknown[] = [newQuery(1)]) {
  failWith = null;
  holding = false;
  held = [];
  useStore.setState({
    conns: [{ id: "c1", name: "local", engine }] as never,
    view: "conn",
    openIds: ["c1"],
    currentId: "c1",
    sessions: {
      c1: {
        ...emptySession(),
        status: "open",
        database: "shop",
        schema: "public",
        tree: {
          public: {
            state: "loaded",
            data: {
              tables: [
                { name: "orders", kind: "table", estimate: 100 },
                { name: "open_orders", kind: "view", estimate: null },
              ],
              functions: [],
            },
          },
        },
        tabs: tabs as never,
        activeTabId: (tabs[0] as { id: string } | undefined)?.id ?? null,
      },
    },
    modals: [],
  });
  calls = [];
}

/** a schema's DDL tab, not read yet */
const ddlTab = (id: string, whole = false) => ({ id, kind: "ddl", database: "shop", schema: "public", whole, run: { status: "idle" } });

describe("openDdl", () => {
  beforeEach(() => seed());

  test("adds one DDL tab for the session's database and schema, activates it, and reads the schema", async () => {
    useStore.getState().openDdl("public");
    await settle();
    const tabs = ddlTabs();
    expect(tabs).toHaveLength(1);
    const tab = tabs[0];
    expect(tab).toMatchObject({ kind: "ddl", database: "shop", schema: "public", whole: false });
    expect(session().activeTabId).toBe(tab.id);
    expect(ddlCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", target: { kind: "schema" } }]);
    if (tab.kind !== "ddl") throw new Error("not a DDL tab");
    expect(tab.data).toEqual(DDL);
    expect(tab.run.status).toBe("done");
    expect(runError(tab.run)).toBeUndefined();
  });

  test("again with the same schema: the open tab is activated, no second tab and no second read", async () => {
    useStore.getState().openDdl("public");
    await settle();
    const first = ddlTabs()[0].id;
    const other = session().tabs.find((t) => t.kind === "query")!.id;
    useStore.setState({ sessions: { c1: { ...session(), activeTabId: other } } });
    useStore.getState().openDdl("public");
    await settle();
    expect(ddlTabs().map((t) => t.id)).toEqual([first]);
    expect(session().activeTabId).toBe(first);
    expect(ddlCalls()).toHaveLength(1);
  });
});

describe("readDdl", () => {
  test("the run goes running, then done with the answer as data", async () => {
    const id = uid();
    seed("postgres", [ddlTab(id)]);
    const read = useStore.getState().readDdl(id);
    const during = tabById(id);
    if (during.kind !== "ddl") throw new Error("not a DDL tab");
    expect(during.run.status).toBe("running");
    await read;
    await settle();
    const tab = tabById(id);
    if (tab.kind !== "ddl") throw new Error("not a DDL tab");
    expect(tab.run.status).toBe("done");
    expect(runError(tab.run)).toBeUndefined();
    expect(tab.data).toEqual(DDL);
  });

  test("a read that fails leaves the tab's run in error with the message, and no data", async () => {
    const id = uid();
    seed("postgres", [ddlTab(id)]);
    failWith = "permission denied for schema public";
    await useStore.getState().readDdl(id);
    await settle();
    const tab = tabById(id);
    if (tab.kind !== "ddl") throw new Error("not a DDL tab");
    expect(tab.run.status).toBe("done");
    expect(tab.run.outcome?.kind).toBe("error");
    expect(runError(tab.run)).toBe("permission denied for schema public");
    expect(tab.data).toBeUndefined();
  });

  test("a read started since: the older read's answer is dropped when it lands", async () => {
    const id = uid();
    seed("postgres", [ddlTab(id)]);
    holding = true;
    const older = useStore.getState().readDdl(id);
    await settle();
    expect(held).toHaveLength(1);
    holding = false;
    await useStore.getState().readDdl(id);
    await settle();
    // the older one lands last, with another script: it must not replace the newer one's
    held[0]({ text: "-- stale\n", parts: [], source: "stale" });
    await older;
    await settle();
    const tab = tabById(id);
    if (tab.kind !== "ddl") throw new Error("not a DDL tab");
    expect(tab.data).toEqual(DDL);
    expect(tab.run.status).toBe("done");
    expect(runError(tab.run)).toBeUndefined();
    expect(ddlCalls()).toHaveLength(2);
  });
});

describe("setDdlWhole", () => {
  test("turning it on patches whole, clears data, and reads the whole database", async () => {
    const id = uid();
    seed("postgres", [{ ...ddlTab(id), data: structuredClone(DDL), run: { status: "done", runId: "r0", outcome: readDone(5) } }]);
    useStore.getState().setDdlWhole(id, true);
    const now = tabById(id);
    if (now.kind !== "ddl") throw new Error("not a DDL tab");
    expect(now.whole).toBe(true);
    expect(now.data).toBeUndefined();
    await settle();
    expect(ddlCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", target: { kind: "database" } }]);
    const tab = tabById(id);
    if (tab.kind !== "ddl") throw new Error("not a DDL tab");
    expect(tab.data).toEqual(DDL);
  });

  test("the same value again: nothing is read", async () => {
    const id = uid();
    seed("postgres", [ddlTab(id, true)]);
    useStore.getState().setDdlWhole(id, true);
    await settle();
    expect(ddlCalls()).toEqual([]);
    const tab = tabById(id);
    if (tab.kind !== "ddl") throw new Error("not a DDL tab");
    expect(tab.whole).toBe(true);
  });

  test("turning it back off reads the schema again", async () => {
    const id = uid();
    seed("postgres", [ddlTab(id, true)]);
    useStore.getState().setDdlWhole(id, false);
    await settle();
    expect(ddlCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", target: { kind: "schema" } }]);
  });
});

/** a table tab on public.orders (or `table`), on its rows */
const tableTab = (id: string, table = "orders", treeKind: string | undefined = "table") => ({
  id,
  kind: "table",
  schema: "public",
  table,
  ...(treeKind ? { treeKind } : {}),
  where: "",
  offset: 0,
  view: "rows",
  run: { status: "idle" },
});

describe("openTableDdl", () => {
  test("a table not open yet: one table tab, active, on the DDL view", async () => {
    seed();
    useStore.getState().openTableDdl("public", "orders", "table");
    await settle();
    const tabs = session().tabs.filter((t) => t.kind === "table");
    expect(tabs).toHaveLength(1);
    const tab = tabs[0];
    expect(tab).toMatchObject({ kind: "table", schema: "public", table: "orders", view: "ddl" });
    expect(session().activeTabId).toBe(tab.id);
  });

  test("a table already open: that tab comes forward on the DDL view, no second tab", async () => {
    const id = uid();
    seed("postgres", [newQuery(1), tableTab(id)]);
    useStore.getState().openTableDdl("public", "orders", "table");
    await settle();
    expect(session().tabs.filter((t) => t.kind === "table").map((t) => t.id)).toEqual([id]);
    expect(session().activeTabId).toBe(id);
    expect(tabById(id)).toMatchObject({ view: "ddl" });
  });
});

describe("loadTableDdl", () => {
  test("a PostgreSQL table tab: reads the table's DDL into ddl and clears ddlError", async () => {
    const id = uid();
    seed("postgres", [{ ...tableTab(id), view: "ddl", ddlError: "an old error" }]);
    await useStore.getState().loadTableDdl(id);
    await settle();
    expect(ddlCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", target: { kind: "table", name: "orders" } }]);
    const tab = tabById(id);
    if (tab.kind !== "table") throw new Error("not a table tab");
    expect(tab.ddl).toEqual(DDL);
    expect(tab.ddlError).toBeUndefined();
  });

  test("a view's tab (treeKind view): asks for a view", async () => {
    const id = uid();
    seed("postgres", [{ ...tableTab(id, "open_orders", "view"), view: "ddl" }]);
    await useStore.getState().loadTableDdl(id);
    await settle();
    expect(ddlCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", target: { kind: "view", name: "open_orders" } }]);
  });

  test("a read that fails: ddlError says why and ddl stays undefined", async () => {
    const id = uid();
    seed("postgres", [{ ...tableTab(id), view: "ddl" }]);
    failWith = "permission denied for table orders";
    await useStore.getState().loadTableDdl(id);
    await settle();
    const tab = tabById(id);
    if (tab.kind !== "table") throw new Error("not a table tab");
    expect(tab.ddlError).toBe("permission denied for table orders");
    expect(tab.ddl).toBeUndefined();
  });

  test("ddl already there: nothing is read; force reads it again", async () => {
    const id = uid();
    seed("postgres", [{ ...tableTab(id), view: "ddl", ddl: { text: "-- older\n", parts: [], source: "older" } }]);
    await useStore.getState().loadTableDdl(id);
    await settle();
    expect(ddlCalls()).toEqual([]);
    await useStore.getState().loadTableDdl(id, true);
    await settle();
    expect(ddlCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", target: { kind: "table", name: "orders" } }]);
    const tab = tabById(id);
    if (tab.kind !== "table") throw new Error("not a table tab");
    expect(tab.ddl).toEqual(DDL);
  });

  for (const engine of ["mongo", "redis"]) {
    test(`an engine without DDL (${engine}): no object_ddl call, no ddl`, async () => {
      const id = uid();
      seed(engine, [{ ...tableTab(id, "orders", undefined), view: "ddl" }]);
      await useStore.getState().loadTableDdl(id);
      await settle();
      expect(ddlCalls()).toEqual([]);
      const tab = tabById(id);
      if (tab.kind !== "table") throw new Error("not a table tab");
      expect(tab.ddl).toBeUndefined();
    });
  }
});

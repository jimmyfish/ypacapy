// Tests for table and schema sizes (T27): fmtSize's wording (src/lib/sizes.ts), and the store's sizes actions
// (src/store/sizes.ts): opening a schema's sizes tab, reading it, and a table tab's size read with its info.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { Sizes } from "../src/bindings/Sizes";

/** what object_sizes answers: a schema read on PostgreSQL */
const SIZES: Sizes = {
  tables: [
    { name: "orders", data: 224395264, indexes: 41943040, other: 8192, total: 266346496 },
    { name: "users", data: 303104, indexes: 65536, other: null, total: 368640 },
  ],
  indexes: [],
  database: 1288490189,
  otherLabel: "TOAST",
};

/** object_sizes throws this when set, as Rust's errors arrive (a string) */
let failWith: string | null = null;
/** every invoke since the test began: the command and its arguments */
let calls: { cmd: string; args: Record<string, unknown> }[] = [];

// the store calls Rust through invoke: object_sizes answers SIZES (a new copy each time) or throws failWith; every
// other command answers nothing
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd !== "object_sizes") return null;
    if (failWith !== null) throw failWith;
    return structuredClone(SIZES);
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { emptySession, newQuery, uid } = await import("../src/store/kit");
const { fmtSize } = await import("../src/lib/sizes");
const { runError } = await import("../src/types");

const KB = 1024;
const MB = 1024 * KB;
const GB = 1024 * MB;

describe("fmtSize", () => {
  test("bytes below 1024 are bytes", () => {
    expect(fmtSize(512)).toBe("512 B");
  });

  test("kB is a whole number", () => {
    expect(fmtSize(296 * KB)).toBe("296 kB");
  });

  test("MB and GB: one decimal below 100, a whole number at 100 or more", () => {
    expect(fmtSize(Math.round(5.1 * MB))).toBe("5.1 MB");
    expect(fmtSize(214 * MB)).toBe("214 MB");
    expect(fmtSize(100 * MB)).toBe("100 MB");
    expect(fmtSize(Math.round(1.2 * GB))).toBe("1.2 GB");
  });
});

const session = () => useStore.getState().sessions.c1;
const sizesTabs = () => session().tabs.filter((t) => t.kind === "sizes");
const sizesCalls = () => calls.filter((c) => c.cmd === "object_sizes");

/** Waits until every answer the mock gave has landed (the mock answers at once, so a few turns is plenty). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

/** One open connection c1 on `engine`, on database shop with public loaded in the tree, and `tabs` open (the first
 *  active) */
function seed(engine = "postgres", tabs: unknown[] = [newQuery(1)]) {
  failWith = null;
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
        tree: { public: { state: "loaded", data: { tables: [{ name: "orders", kind: "table", estimate: 100 }], functions: [] } } },
        tabs: tabs as never,
        activeTabId: (tabs[0] as { id: string } | undefined)?.id ?? null,
      },
    },
    modals: [],
  });
  calls = [];
}

describe("openSizes", () => {
  beforeEach(() => seed());

  test("adds one sizes tab for the session's database and schema, activates it, and reads every table", async () => {
    useStore.getState().openSizes("public");
    await settle();
    const tabs = sizesTabs();
    expect(tabs).toHaveLength(1);
    const tab = tabs[0];
    expect(tab).toMatchObject({ kind: "sizes", database: "shop", schema: "public" });
    expect(session().activeTabId).toBe(tab.id);
    expect(sizesCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", table: null }]);
    if (tab.kind !== "sizes") throw new Error("not a sizes tab");
    expect(tab.data).toEqual(SIZES);
    expect(tab.run.status).toBe("done");
    expect(runError(tab.run)).toBeUndefined();
  });

  test("again with the same schema: the open tab is activated, no second tab and no second read", async () => {
    useStore.getState().openSizes("public");
    await settle();
    const first = sizesTabs()[0].id;
    const other = session().tabs.find((t) => t.kind === "query")!.id;
    useStore.setState({ sessions: { c1: { ...session(), activeTabId: other } } });
    useStore.getState().openSizes("public");
    await settle();
    expect(sizesTabs().map((t) => t.id)).toEqual([first]);
    expect(session().activeTabId).toBe(first);
    expect(sizesCalls()).toHaveLength(1);
  });
});

describe("readSizes", () => {
  test("a read that fails leaves the tab's run in error with the message", async () => {
    const id = uid();
    seed("postgres", [{ id, kind: "sizes", database: "shop", schema: "public", run: { status: "idle" } }]);
    failWith = "permission denied for schema public";
    await useStore.getState().readSizes(id);
    await settle();
    const tab = session().tabs.find((t) => t.id === id)!;
    if (tab.kind !== "sizes") throw new Error("not a sizes tab");
    expect(tab.run.status).toBe("done");
    expect(tab.run.outcome?.kind).toBe("error");
    expect(runError(tab.run)).toBe("permission denied for schema public");
    expect(tab.data).toBeUndefined();
  });
});

describe("loadTableSize", () => {
  const tableTab = (id: string) => ({ id, kind: "table", schema: "public", table: "orders", where: "", offset: 0, view: "rows", sizeError: "an old error", run: { status: "idle" } });

  test("a PostgreSQL table tab: reads that table's sizes into size and clears sizeError", async () => {
    const id = uid();
    seed("postgres", [tableTab(id)]);
    await useStore.getState().loadTableSize(id);
    await settle();
    expect(sizesCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public", table: "orders" }]);
    const tab = session().tabs.find((t) => t.id === id)!;
    if (tab.kind !== "table") throw new Error("not a table tab");
    expect(tab.size).toEqual(SIZES);
    expect(tab.sizeError).toBeUndefined();
  });

  test("an engine without table sizes (CockroachDB): no object_sizes call, no size", async () => {
    const id = uid();
    seed("cockroach", [{ ...tableTab(id), sizeError: undefined }]);
    await useStore.getState().loadTableSize(id);
    await settle();
    expect(sizesCalls()).toEqual([]);
    const tab = session().tabs.find((t) => t.id === id)!;
    if (tab.kind !== "table") throw new Error("not a table tab");
    expect(tab.size).toBeUndefined();
  });
});

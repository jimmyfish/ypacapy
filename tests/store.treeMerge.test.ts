// Tests for reading a schema again into the tree that shows it (src/store.ts loadSchema, refreshTree, quickOpenFetch;
// src/store/kit.ts lostRunLink): a loaded schema never flickers to loading, what didn't change keeps its object, the
// columns of dropped tables go, and a failed read keeps what was there.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { SchemaObjects } from "../src/bindings/SchemaObjects";

/** what load_schema answers per schema; a schema in `failing` throws instead */
let answers: Record<string, SchemaObjects> = {};
let failing = new Set<string>();
/** every invoke since the test began: the command and its arguments */
let calls: { cmd: string; args: Record<string, unknown> }[] = [];

// the store calls Rust through invoke: load_schema answers from `answers` (a new copy each time, as Rust's answer is);
// every other command answers nothing
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd !== "load_schema") return null;
    if (failing.has(args.schema)) throw new Error(`can't read ${args.schema}`);
    return structuredClone(answers[args.schema]);
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { emptySession, lostRunLink } = await import("../src/store/kit");

const t = (name: string, estimate: number | null = 10) => ({ name, kind: "table" as const, estimate });

const PUBLIC: SchemaObjects = { tables: [t("orders", 100), t("users", 5)], functions: ["now_utc"] };
const SALES: SchemaObjects = { tables: [t("invoices", 40)], functions: [] };

const session = () => useStore.getState().sessions.c1;
const tree = () => session().tree;
const loadSchemaCalls = () => calls.filter((c) => c.cmd === "load_schema");

/** Waits until every answer the mock gave has landed (the mock answers at once, so a few turns is plenty). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

/** Records every state a schema's tree entry goes through, until the returned function is called. */
function watchStates(schema: string) {
  const seen: string[] = [];
  const off = useStore.subscribe((st) => {
    const e = st.sessions.c1?.tree[schema];
    if (e) seen.push(e.state);
  });
  return { seen, off };
}

/** One open connection c1 on `engine`; `tree` and `columns` as given. The read answers what the tree holds unless a
 *  test says otherwise. */
function seed(engine = "postgres", treeEntries: Record<string, unknown> = {}, columns: Record<string, unknown> = {}) {
  answers = { public: PUBLIC, sales: SALES };
  failing = new Set();
  useStore.setState({
    conns: [{ id: "c1", name: "local", engine }] as never,
    view: "conn",
    openIds: ["c1"],
    currentId: "c1",
    sessions: { c1: { ...emptySession(), status: "open", database: "shop", schema: "public", tree: treeEntries, columns } },
    modals: [],
  });
  calls = [];
}

/** both schemas loaded, as copies of what the read answers, and columns read for three tables */
function seedLoaded(engine = "postgres") {
  seed(
    engine,
    { public: { state: "loaded", data: structuredClone(PUBLIC) }, sales: { state: "loaded", data: structuredClone(SALES) } },
    {
      "public.orders": { state: "loaded", cols: [] },
      "public.users": { state: "loaded", cols: [] },
      "sales.invoices": { state: "loaded", cols: [] },
    },
  );
}

describe("loadSchema on a schema not loaded yet", () => {
  beforeEach(() => seed());

  test("loading, then loaded; resolves true; asks Rust with the session's database", async () => {
    const w = watchStates("public");
    const ok = await useStore.getState().loadSchema("public", "c1");
    w.off();
    expect(ok).toBe(true);
    expect(w.seen[0]).toBe("loading");
    expect(tree().public).toEqual({ state: "loaded", data: PUBLIC });
    expect(loadSchemaCalls().map((c) => c.args)).toEqual([{ id: "c1", database: "shop", schema: "public" }]);
  });

  test("a failed read: loading, then error; resolves false", async () => {
    failing.add("public");
    const w = watchStates("public");
    const ok = await useStore.getState().loadSchema("public", "c1");
    w.off();
    expect(ok).toBe(false);
    expect(w.seen[0]).toBe("loading");
    expect(tree().public.state).toBe("error");
  });
});

describe("loadSchema on a schema already loaded", () => {
  beforeEach(() => seedLoaded());

  test("never shows loading", async () => {
    answers.public = { ...PUBLIC, tables: [...PUBLIC.tables, t("payments")] };
    const w = watchStates("public");
    await useStore.getState().loadSchema("public", "c1");
    w.off();
    expect(w.seen).not.toContain("loading");
  });

  test("nothing changed: the tree entry is the same object; resolves true", async () => {
    const before = tree().public;
    const ok = await useStore.getState().loadSchema("public", "c1");
    expect(ok).toBe(true);
    expect(tree().public).toBe(before);
  });

  test("one row changed: the rest keep their objects, the changed one shows the new estimate", async () => {
    const before = tree().public as Extract<ReturnType<typeof tree>[string], { state: "loaded" }>;
    answers.public = { ...PUBLIC, tables: [t("orders", 999), t("users", 5)] };
    await useStore.getState().loadSchema("public", "c1");
    const after = tree().public as typeof before;
    expect(after.state).toBe("loaded");
    expect(after.data.tables[0]).toEqual(t("orders", 999));
    expect(after.data.tables[1]).toBe(before.data.tables[1]);
    expect(after.data.functions).toBe(before.data.functions);
  });

  test("a dropped table's columns go; the other tables' (this schema's and another's) stay", async () => {
    const cols = session().columns;
    answers.public = { ...PUBLIC, tables: [t("users", 5)] };
    await useStore.getState().loadSchema("public", "c1");
    const after = session().columns;
    expect(Object.keys(after).sort()).toEqual(["public.users", "sales.invoices"]);
    expect(after["public.users"]).toBe(cols["public.users"]);
    expect(after["sales.invoices"]).toBe(cols["sales.invoices"]);
  });

  test("nothing dropped: columns stay as they were", async () => {
    const cols = session().columns;
    answers.public = { ...PUBLIC, tables: [...PUBLIC.tables, t("payments")] };
    await useStore.getState().loadSchema("public", "c1");
    expect(session().columns).toEqual(cols);
    expect(session().columns["public.orders"]).toBe(cols["public.orders"]);
  });

  test("a failed read keeps the loaded data and resolves false", async () => {
    const before = tree().public as Extract<ReturnType<typeof tree>[string], { state: "loaded" }>;
    failing.add("public");
    const w = watchStates("public");
    const ok = await useStore.getState().loadSchema("public", "c1");
    w.off();
    expect(ok).toBe(false);
    expect(w.seen).not.toContain("loading");
    expect(tree().public.state).toBe("loaded");
    expect((tree().public as typeof before).data).toBe(before.data);
    expect(Object.keys(session().columns)).toHaveLength(3);
  });
});

describe("refreshTree", () => {
  beforeEach(() => seedLoaded());

  test("no loaded schema goes to loading; columns empty at once", async () => {
    const w = watchStates("public");
    useStore.getState().refreshTree("c1");
    expect(tree().public.state).toBe("loaded");
    expect(tree().sales.state).toBe("loaded");
    expect(session().columns).toEqual({});
    // the reads it started land before the next test seeds
    await settle();
    w.off();
    expect(w.seen).not.toContain("loading");
  });

  test("every schema in the tree reads again and merges: unchanged rows keep their objects, new ones show", async () => {
    const pub = tree().public as Extract<ReturnType<typeof tree>[string], { state: "loaded" }>;
    const sales = tree().sales;
    answers.public = { ...PUBLIC, tables: [...PUBLIC.tables, t("payments")] };
    const w = watchStates("public");
    useStore.getState().refreshTree("c1");
    await settle();
    w.off();
    expect(w.seen).not.toContain("loading");
    expect(loadSchemaCalls().map((c) => c.args.schema).sort()).toEqual(["public", "sales"]);
    const after = tree().public as typeof pub;
    expect(after.data.tables.map((x) => x.name)).toEqual(["orders", "users", "payments"]);
    expect(after.data.tables[0]).toBe(pub.data.tables[0]);
    expect(after.data.tables[1]).toBe(pub.data.tables[1]);
    // sales didn't change at all: its entry is the one it had
    expect(tree().sales).toBe(sales);
  });

  test("a schema whose read fails keeps what it showed", async () => {
    const pub = tree().public as Extract<ReturnType<typeof tree>[string], { state: "loaded" }>;
    failing.add("public");
    useStore.getState().refreshTree("c1");
    await settle();
    expect(tree().public.state).toBe("loaded");
    expect((tree().public as typeof pub).data).toBe(pub.data);
  });
});

describe("quickOpenFetch", () => {
  test("reads only the loaded schemas again; resolves true", async () => {
    seed("postgres", {
      public: { state: "loaded", data: structuredClone(PUBLIC) },
      sales: { state: "error", error: "nope" },
      archive: { state: "loading" },
    });
    const ok = await useStore.getState().quickOpenFetch("c1");
    expect(ok).toBe(true);
    expect(loadSchemaCalls().map((c) => c.args.schema)).toEqual(["public"]);
    expect(tree().sales).toEqual({ state: "error", error: "nope" });
  });

  test("merges: a new table shows, unchanged rows keep their objects, no schema goes to loading", async () => {
    seedLoaded();
    const pub = tree().public as Extract<ReturnType<typeof tree>[string], { state: "loaded" }>;
    const sales = tree().sales;
    answers.public = { ...PUBLIC, tables: [...PUBLIC.tables, t("payments")] };
    const w = watchStates("public");
    await useStore.getState().quickOpenFetch("c1");
    w.off();
    expect(w.seen).not.toContain("loading");
    const after = tree().public as typeof pub;
    expect(after.data.tables.map((x) => x.name)).toEqual(["orders", "users", "payments"]);
    expect(after.data.tables[0]).toBe(pub.data.tables[0]);
    expect(tree().sales).toBe(sales);
  });

  test("keeps the columns cache (unlike Refresh); only a dropped table's columns go", async () => {
    seedLoaded();
    const cols = session().columns;
    answers.public = { ...PUBLIC, tables: [t("users", 5)] };
    await useStore.getState().quickOpenFetch("c1");
    expect(Object.keys(session().columns).sort()).toEqual(["public.users", "sales.invoices"]);
    expect(session().columns["public.users"]).toBe(cols["public.users"]);
    expect(session().columns["sales.invoices"]).toBe(cols["sales.invoices"]);
  });

  test("one read failing: resolves false; that schema keeps its data, the other still merges", async () => {
    seedLoaded();
    const pub = tree().public as Extract<ReturnType<typeof tree>[string], { state: "loaded" }>;
    failing.add("public");
    answers.sales = { ...SALES, tables: [...SALES.tables, t("refunds")] };
    const ok = await useStore.getState().quickOpenFetch("c1");
    expect(ok).toBe(false);
    expect((tree().public as typeof pub).data).toBe(pub.data);
    expect((tree().sales as typeof pub).data.tables.map((x) => x.name)).toEqual(["invoices", "refunds"]);
  });

  test("MongoDB reads its loaded databases the same way", async () => {
    seed("mongo", { shop: { state: "loaded", data: { tables: [{ name: "carts", kind: "collection", estimate: 3 }], functions: [] } } });
    answers.shop = { tables: [{ name: "carts", kind: "collection", estimate: 3 }], functions: [] };
    const before = tree().shop;
    const ok = await useStore.getState().quickOpenFetch("c1");
    expect(ok).toBe(true);
    expect(loadSchemaCalls().map((c) => c.args.schema)).toEqual(["shop"]);
    expect(tree().shop).toBe(before);
  });

  for (const engine of ["redis", "elasticsearch", "qdrant"]) {
    test(`${engine} has no schema tree: true, and Rust isn't asked anything`, async () => {
      seed(engine);
      const ok = await useStore.getState().quickOpenFetch("c1");
      expect(ok).toBe(true);
      expect(calls).toEqual([]);
    });
  }
});

describe("a run that loses the connection", () => {
  test("keeps the tree, clears the columns", () => {
    seedLoaded();
    const s = session();
    const after = { ...s, ...lostRunLink(s) };
    expect(after.tree).toBe(s.tree);
    expect(after.columns).toEqual({});
    expect(after.link).toBe("disconnected");
  });
});

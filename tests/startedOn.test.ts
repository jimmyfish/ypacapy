// Tests for what a run or write started on being what it goes on with, whatever the window switched to meanwhile: a
// run's, a table page's and an Info's database (src/store.ts run, src/store/families.ts), a Redis folder delete's
// connection, and its Stop when the connection closes or reconnects (src/store/redis.ts, conns.ts); and a
// table's DDL still being read when the tree refreshes (src/store.ts refreshTree, src/store/ddl.ts).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { PrefixOutcome } from "../src/bindings/PrefixOutcome";
import type { RunOutcome } from "../src/bindings/RunOutcome";

/** what each command answers, called while the store waits on it; a command not in here answers nothing */
let answers: Record<string, (args: Record<string, unknown>) => unknown> = {};
/** every invoke since the test began: the command and its arguments */
let calls: { cmd: string; args: Record<string, unknown> }[] = [];

mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    return answers[cmd]?.(args) ?? null;
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { emptySession } = await import("../src/store/kit");

const DONE: RunOutcome = { kind: "done", sets: [], messages: [], ms: 3, affected: null, ddl: false, lastIsQuery: true, server: "", limit: null };
const ASK: PrefixOutcome = { kind: "ask", kinds: ["delete"], level: "low", touchId: false, unreadable: false, error: null, final: true };
const GONE: PrefixOutcome = { kind: "done", gone: 1, total: 0, deleted: ["cart:1"], stopped: false, error: null, lost: false };

const st = () => useStore.getState();
const tab = () => st().sessions.c1.tabs[0];
const callsOf = (cmd: string) => calls.filter((c) => c.cmd === cmd);
const reqOf = (cmd: string, i = 0) => callsOf(cmd)[i].args.req as Record<string, unknown>;

/** Waits until every answer the mock gave has landed (the mock answers at once, so a few turns is plenty). */
const settle = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};

/** Two open connections on `engine`, c1 in front; each session has `more` besides */
function seed(engine: string, more: Record<string, unknown>) {
  const session = () => ({ ...emptySession(), status: "open", link: "connected", database: "shop", schema: "public", ...structuredClone(more) });
  const conns = ["c1", "c2"].map((id) => ({ id, name: id, engine }));
  answers = { list_connections: () => conns };
  useStore.setState({ conns: conns as never, view: "conn", openIds: ["c1", "c2"], currentId: "c1", sessions: { c1: session(), c2: session() } as never, modals: [] });
  calls = [];
}

/** c1's session goes to another database and schema */
const switchDb = () => useStore.setState((s) => ({ sessions: { ...s.sessions, c1: { ...s.sessions.c1, database: "archive", schema: "old" } } }));

describe("a run, a page and an Info keep the database they were sent to", () => {
  test("run: the done run has the database and schema sent, though the session's changed while it was out", async () => {
    seed("postgres", { tabs: [{ id: "q1", kind: "query", title: "Query 1", sql: "select 1", run: { status: "idle" } }], activeTabId: "q1" });
    answers.run_query = () => {
      switchDb();
      return DONE;
    };
    await st().run("q1");
    expect(reqOf("run_query")).toMatchObject({ database: "shop", schema: "public" });
    expect(st().sessions.c1.database).toBe("archive");
    expect(tab().run).toMatchObject({ status: "done", database: "shop", schema: "public" });
  });

  const TABLE = { tabs: [{ id: "t1", kind: "table", schema: "public", table: "orders", where: "", offset: 0, view: "rows", run: { status: "idle" } }], activeTabId: "t1" };

  test("readTable: the page's run has the database sent", async () => {
    seed("postgres", TABLE);
    answers.run_query = () => {
      switchDb();
      return DONE;
    };
    await st().readTable("t1");
    expect(reqOf("run_query").database).toBe("shop");
    expect(st().sessions.c1.database).toBe("archive");
    expect(tab().run).toMatchObject({ status: "done", database: "shop" });
  });

  test("loadTableInfo: the tab gets the database the Info was read on", async () => {
    seed("postgres", TABLE);
    answers.table_info = () => {
      switchDb();
      return { columns: [], indexes: [], foreignKeys: [] };
    };
    await st().loadTableInfo("t1");
    expect(callsOf("table_info")[0].args.database).toBe("shop");
    expect(st().sessions.c1.database).toBe("archive");
    expect(tab()).toMatchObject({ infoDatabase: "shop", info: { columns: [] } });
  });
});

describe("a Redis folder delete stays on its connection", () => {
  const KEYS = { state: "loaded", keys: [{ key: "cart:1" }], cursor: "0", total: 1, pattern: "", readAt: 0 };
  const DELETING = { keys: { ...KEYS, deleting: { prefix: "cart:", runId: "del1", gone: 0, pct: 0 } } };
  beforeEach(() => seed("redis", { keys: KEYS }));

  test("approved with another connection in front: the second call still goes to the first", async () => {
    const outs = [ASK, GONE];
    answers.redis_delete_prefix = () => outs.shift();
    await st().deletePrefix("cart:");
    expect(st().modals.map((x) => x.m.kind)).toEqual(["guard"]);
    useStore.setState({ currentId: "c2" });
    st().approveGuard({ kind: "confirm" });
    await settle();
    expect(callsOf("redis_delete_prefix")).toHaveLength(2);
    expect(reqOf("redis_delete_prefix", 1)).toMatchObject({ connId: "c1", prefix: "cart:", approval: { kind: "confirm" } });
    expect(st().sessions.c1.keys?.keys).toEqual([]);
    expect(st().sessions.c2.keys?.keys).toHaveLength(1);
  });

  /** the running delete was stopped, by its runId, before the pool closed */
  const stoppedFirst = () => {
    expect(callsOf("cancel_query").map((c) => c.args)).toEqual([{ runId: "del1" }]);
    const order = calls.map((c) => c.cmd).filter((c) => c === "cancel_query" || c === "close_connection");
    expect(order.slice(0, 2)).toEqual(["cancel_query", "close_connection"]);
  };

  test("closing the connection stops a delete still running, before the pool closes", async () => {
    seed("redis", DELETING);
    await st().closeConn("c1", true);
    stoppedFirst();
  });

  test("reconnecting stops it too", async () => {
    seed("redis", DELETING);
    await st().reconnect("c1");
    stoppedFirst();
    // nothing kept for c1 (its workspace counts as read once it opens) waits for the next test
    await st().closeConn("c1", true);
    await settle();
  });
});

describe("refreshTree and a table tab's DDL", () => {
  const ddlTab = (more = {}) => ({ tabs: [{ id: "t1", kind: "table", schema: "public", table: "orders", where: "", offset: 0, view: "ddl", run: { status: "idle" }, ...more }], activeTabId: "t1" });

  test("a read still out is read again, and its first answer dropped", async () => {
    seed("postgres", ddlTab());
    const answer: ((ddl: unknown) => void)[] = [];
    answers.object_ddl = () => new Promise((r) => answer.push(r));
    void st().loadTableDdl("t1");
    await settle();
    st().refreshTree("c1");
    await settle();
    expect(callsOf("object_ddl")).toHaveLength(2);
    answer[0]({ text: "old" });
    await settle();
    expect(tab()).not.toHaveProperty("ddl.text", "old");
    answer[1]({ text: "new" });
    await settle();
    expect(tab()).toMatchObject({ ddl: { text: "new" } });
  });

  test("one already read is dropped, and left to its view to read again", async () => {
    seed("postgres", ddlTab({ ddl: { text: "old" } }));
    st().refreshTree("c1");
    await settle();
    expect(callsOf("object_ddl")).toHaveLength(0);
    expect((tab() as { ddl?: unknown }).ddl).toBeUndefined();
  });

  test("compareToConsole: MySQL's console goes to the database compared, which SHOW CREATE TABLE doesn't name", async () => {
    seed("mysql", { schema: "shop", tabs: [{ id: "cmp", kind: "compare", to: { connId: "c1", database: "shop", schema: "shop_prod" }, from: null, run: { status: "idle" } }], activeTabId: "cmp" });
    answers.open_connection = () => ({ database: "shop_prod", databases: ["shop", "shop_prod"], schemas: ["shop", "shop_prod"], defaultSchema: "shop_prod" });
    await st().compareToConsole("cmp", "CREATE TABLE `carts` (`id` int);");
    expect(st().sessions.c1.database).toBe("shop_prod");
    expect(st().sessions.c1.tabs.at(-1)).toMatchObject({ kind: "query", sql: "CREATE TABLE `carts` (`id` int);" });
  });

  test("reconnect: after one that failed, the next still opens the database the session was on", async () => {
    seed("postgres", { database: "shop_staging", info: { database: "shop_staging", databases: [], schemas: ["public"], defaultSchema: "public" } });
    answers.open_connection = () => Promise.reject(new Error("no answer"));
    await st().reconnect("c1");
    await st().reconnect("c1");
    await st().reconnect("c1");
    expect(callsOf("open_connection").map((c) => c.args.database)).toEqual(["shop_staging", "shop_staging", "shop_staging"]);
  });

  test("scanKeys more: a key deleted while it reads doesn't come back", async () => {
    const key = (k: string) => ({ key: k, type: "string" });
    seed("redis", { keys: { state: "loaded", keys: [key("a"), key("b")], cursor: "7", total: 3, pattern: "", readAt: 1 } });
    answers.redis_scan = () => {
      const s = st().sessions.c1;
      useStore.setState({ sessions: { ...st().sessions, c1: { ...s, keys: { ...s.keys, keys: [key("b")] } } } as never });
      return { keys: [key("c")], cursor: "0", total: 2 };
    };
    await st().scanKeys({ more: true });
    expect(st().sessions.c1.keys?.keys.map((k) => k.key)).toEqual(["b", "c"]);
  });

  test("deletePrefix: a connection lost on the way marks the session disconnected", async () => {
    seed("redis", { keys: { state: "loaded", keys: [], cursor: "0", total: 0, pattern: "", readAt: 1 } });
    answers.redis_delete_prefix = () => ({ ...GONE, total: -1, error: "broken pipe", lost: true });
    await st().deletePrefix("cart:");
    expect(st().sessions.c1.link).toBe("disconnected");
  });
});

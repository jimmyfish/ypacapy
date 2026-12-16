// Tests for the store's applyEdits (src/store/writes.ts): grid edits, the column editor and CSV import send their
// statements through it. It turns a call that threw into an error outcome, marks the session disconnected when the run
// lost its connection, and hands a guard's ask back to the caller (each opens it its own way).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";
import type { RunOutcome } from "../src/bindings/RunOutcome";

/** what apply_edits answers, one per call in order; a string is thrown instead (as Rust's errors arrive) */
let answers: (RunOutcome | string)[] = [];
/** every invoke since the test began: the command and its arguments */
let calls: { cmd: string; args: Record<string, unknown> }[] = [];

// the store calls Rust through invoke: apply_edits answers the next of `answers`; every other command answers nothing
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd !== "apply_edits") return null;
    const next = answers.shift();
    if (typeof next === "string") throw next;
    return structuredClone(next ?? null);
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { emptySession } = await import("../src/store/kit");

const DONE: RunOutcome = { kind: "done", sets: [], messages: [], ms: 3, affected: 1, ddl: false, lastIsQuery: false, server: "", limit: null };
const ASK: RunOutcome = { kind: "ask", kinds: ["delete"], level: "low", touchId: false, unreadable: false, error: null, final: true };
const LOST: RunOutcome = { kind: "error", title: "The connection was lost", says: null, message: "connection reset", hint: null, ms: 0, recover: { kind: "reconnect" } };

const REQ = { database: "shop", statements: ["delete from orders where id = 1"], table: "orders" };

const session = () => useStore.getState().sessions.c1;
const applyCalls = () => calls.filter((c) => c.cmd === "apply_edits");
const sentReq = (i: number) => applyCalls()[i].args.req as Record<string, unknown>;

/** One open, connected connection c1 on PostgreSQL, database shop */
function seed() {
  answers = [];
  useStore.setState({
    conns: [{ id: "c1", name: "local", engine: "postgres" }] as never,
    view: "conn",
    openIds: ["c1"],
    currentId: "c1",
    sessions: { c1: { ...emptySession(), status: "open", link: "connected", database: "shop", schema: "public" } as never },
    modals: [],
  });
  calls = [];
}

describe("applyEdits", () => {
  beforeEach(() => seed());

  test("sends the request with the connection and approval, and resolves to Rust's outcome", async () => {
    answers = [DONE];
    const out = await useStore.getState().applyEdits("c1", REQ);
    expect(out).toEqual(DONE);
    expect(applyCalls()).toHaveLength(1);
    expect(sentReq(0)).toMatchObject({ connId: "c1", ...REQ });
    expect(sentReq(0).approval).toBeUndefined();
  });

  test("an error that lost the connection marks the session disconnected", async () => {
    answers = [LOST];
    const out = await useStore.getState().applyEdits("c1", REQ);
    expect(out.kind).toBe("error");
    expect(session().link).toBe("disconnected");
  });

  test("a guard's ask comes back to the caller; nothing opens and the session stays connected", async () => {
    answers = [ASK];
    const out = await useStore.getState().applyEdits("c1", REQ);
    expect(out).toEqual(ASK);
    expect(useStore.getState().modals).toHaveLength(0);
    expect(session().link).toBe("connected");
  });

  test("a call that threw resolves to an error outcome with its text; the connection isn't marked lost", async () => {
    answers = ["Couldn't reach the server"];
    const out = await useStore.getState().applyEdits("c1", REQ);
    expect(out).toMatchObject({ kind: "error", title: "Couldn't reach the server", message: "Couldn't reach the server" });
    expect(session().link).toBe("connected");
  });
});

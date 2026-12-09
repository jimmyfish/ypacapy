// Tests for closing tabs and connections in the store: nothing per tab stays behind (src/store/tabs.ts, conns.ts).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";

// the store calls Rust through invoke; here every command answers nothing
mock.module("@tauri-apps/api/core", () => ({ invoke: async () => null }));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { emptySession, newQuery } = await import("../src/store/kit");

/** What the store keeps per tab id, outside the tab itself */
const PER_TAB = ["edits", "colEdits", "strongReads", "pageRows"] as const;

const kept = (tabId: string) => PER_TAB.filter((k) => tabId in useStore.getState()[k]);

/** Two connections: c1 with tabs a and b, c2 with tab c; every per-tab map holds an entry for each tab */
function seed() {
  const [a, b, c] = [newQuery(1), newQuery(2), newQuery(3)];
  const session = (tabs) => ({ ...emptySession(), status: "open", tabs, activeTabId: tabs[0].id });
  const each = (v) => Object.fromEntries([a, b, c].map((t) => [t.id, v]));
  useStore.setState({
    view: "conn",
    openIds: ["c1", "c2"],
    currentId: "c1",
    sessions: { c1: session([a, b]), c2: session([c]) },
    edits: each({ 0: { cells: {}, deleted: {} } }),
    colEdits: each([{ op: "add" }]),
    strongReads: each(true),
    pageRows: each({ 0: 50 }),
    modals: [],
  });
  return { a: a.id, b: b.id, c: c.id };
}

describe("closing tabs drops everything kept for them", () => {
  let ids: { a: string; b: string; c: string };
  beforeEach(() => {
    ids = seed();
  });

  test("closeTab: the tab's edits, column edits, Reads and page row counts go; the others' stay", () => {
    useStore.getState().closeTab(ids.a, true);
    expect(useStore.getState().sessions.c1.tabs.map((t) => t.id)).toEqual([ids.b]);
    expect(kept(ids.a)).toEqual([]);
    expect(kept(ids.b)).toEqual([...PER_TAB]);
    expect(kept(ids.c)).toEqual([...PER_TAB]);
  });

  test("closeTab is one store change: the tab and what was kept for it leave together", () => {
    let changes = 0;
    const off = useStore.subscribe(() => changes++);
    useStore.getState().closeTab(ids.a, true);
    off();
    expect(changes).toBe(1);
  });

  test("closing a connection: none of its tabs keep an entry; another connection's tab keeps its own", async () => {
    await useStore.getState().closeConn("c1", true);
    const st = useStore.getState();
    expect(st.sessions.c1).toBeUndefined();
    expect(st.openIds).toEqual(["c2"]);
    expect(kept(ids.a)).toEqual([]);
    expect(kept(ids.b)).toEqual([]);
    expect(kept(ids.c)).toEqual([...PER_TAB]);
  });

  test("closing every connection leaves no per-tab entry at all", async () => {
    await useStore.getState().closeConns(["c1", "c2"], true);
    const st = useStore.getState();
    for (const k of PER_TAB) expect(Object.keys(st[k])).toEqual([]);
    expect(st.view).toBe("home");
  });
});

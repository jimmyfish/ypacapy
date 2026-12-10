// Tests for Review on the "Import from clipboard" list: reviewChanges (src/lib/connDraft.ts), the words the row and
// the note use for what Review changed, and the store's saveImported (src/store/conns.ts) with what Review kept per
// row. Helpers and fixtures: importKit.ts.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { beforeEach, describe, expect, mock, test } from "bun:test";

// the store calls Rust through invoke; here every call is recorded, save_connection answers the conn it was given
// and list_connections (refreshConns) an empty list
type Call = { cmd: string; args: Record<string, unknown> | undefined };
let calls: Call[] = [];
mock.module("@tauri-apps/api/core", () => ({
  invoke: async (cmd: string, args?: Record<string, unknown>) => {
    calls.push({ cmd, args });
    if (cmd === "list_connections") return [];
    if (cmd === "save_connection") return { ...(args?.conn as object), id: `id${calls.length}` };
    return null;
  },
}));
mock.module("@tauri-apps/api/event", () => ({ listen: async () => () => {}, emit: async () => {} }));

const { useStore } = await import("../src/store");
const { buildConn, draftTls, newDraft, reviewChanges } = await import("../src/lib/connDraft");
const { toConn } = await import("../src/lib/connImport");
const { byName, INFISICAL_TSV, parse, POSTGRES_AND_WAREHOUSE } = await import("./importKit");

import type { ConnDraft } from "../src/lib/connDraft";
import type { ImportCandidate, ReviewKept } from "../src/lib/connImport";
import type { Engine } from "../src/types";

// ---------- reviewChanges ----------

/** The form as the clipboard filled it: a MySQL connection with every field the note names on its own */
const origin = (): ConnDraft =>
  newDraft({ name: "shop", engine: "mysql", host: "mysql-prod.internal", port: 3306, database: "shop", user: "shop_app" }, { color: 1, imported: true, level: "none" });

describe("reviewChanges", () => {
  test("nothing changed: empty", () => {
    expect(reviewChanges(origin(), origin(), false, "Database")).toEqual([]);
  });

  test("a copy with new objects but the same values is not a change", () => {
    const o = origin();
    expect(reviewChanges(o, structuredClone(o), false, "Database")).toEqual([]);
  });

  test("the name: Name", () => {
    expect(reviewChanges(origin(), { ...origin(), name: "shop-prod" }, false, "Database")).toEqual(["Name"]);
  });

  test("name, host and password: in the form's order, Password after the named fields", () => {
    const d = { ...origin(), host: "mysql-replica.internal", name: "shop-replica" };
    expect(reviewChanges(origin(), d, true, "Database")).toEqual(["Name", "Host", "Password"]);
  });

  test("the password alone: Password", () => {
    expect(reviewChanges(origin(), origin(), true, "Database")).toEqual(["Password"]);
  });

  test("the database goes by the label it's given", () => {
    expect(reviewChanges(origin(), { ...origin(), database: "ORCLPDB1" }, false, "Service name")).toEqual(["Service name"]);
    expect(reviewChanges(origin(), { ...origin(), database: "shop_test" }, false, "Database")).toEqual(["Database"]);
  });

  test("an Options change: other settings", () => {
    const o = origin();
    expect(reviewChanges(o, { ...o, opts: { ...o.opts, level: o.opts.level === "strict" ? "low" : "strict" } }, false, "Database")).toEqual(["other settings"]);
    expect(reviewChanges(o, { ...o, opts: { ...o.opts, rowLimit: "1234" } }, false, "Database")).toEqual(["other settings"]);
  });

  test("an SSL mode change: other settings", () => {
    const o = origin();
    expect(reviewChanges(o, { ...o, sslMode: o.sslMode === "require" ? "disable" : "require" }, false, "Database")).toEqual(["other settings"]);
  });

  test("an engine's own field: other settings", () => {
    const o = origin();
    expect(reviewChanges(o, { ...o, srv: !o.srv }, false, "Database")).toEqual(["other settings"]);
  });

  test("the engine: Engine, and not other settings", () => {
    const r = reviewChanges(origin(), { ...origin(), engine: "mariadb" }, false, "Database");
    expect(r).toContain("Engine");
    expect(r).not.toContain("other settings");
  });

  test("everything at once, in order", () => {
    const o = origin();
    const d: ConnDraft = {
      ...o,
      name: "x",
      color: o.color + 1,
      group: "prod",
      engine: "mariadb",
      file: "/tmp/x",
      host: "h",
      port: "3307",
      user: "u",
      database: "d",
      appName: "capy",
    };
    expect(reviewChanges(o, d, true, "Database")).toEqual(["Name", "Color", "Group", "Engine", "File", "Host", "Port", "User", "Password", "Database", "other settings"]);
  });
});

// ---------- saveImported with what Review kept ----------

/** What Review keeps for a row, built as the form builds it: the candidate's fields with a new name (and an engine,
 *  for one the clipboard didn't name) */
function keptFor(c: ImportCandidate, name: string, secret: string | null, engine?: Engine): ReviewKept {
  const draft = newDraft({ ...c.conn, name, engine: engine ?? c.engine ?? undefined }, { color: 5, imported: true, missing: c.missing, level: "none" });
  const conn = buildConn(draft, { id: "", tls: draftTls(draft, false), cloud: !!draft.cloudId });
  return { draft, password: secret ?? "", conn, secret, changed: ["Name"] };
}

/** the save_connection calls, as { conn, password } */
const saves = () => calls.filter((c) => c.cmd === "save_connection").map((c) => c.args as { conn: { name: string }; password: string | null });

describe("saveImported with kept", () => {
  beforeEach(() => {
    calls = [];
    useStore.setState({ settings: {}, conns: [], pass: { set: false, touchIdAvailable: false, resetAvailable: false }, toast: null });
  });

  test("a kept row saves the kept conn and secret; the other row saves toConn's conn and its own password", async () => {
    const r = parse(INFISICAL_TSV);
    const cands = r.candidates;
    const si = cands.indexOf(byName(r, "source"));
    const ti = cands.indexOf(byName(r, "target"));
    const kept: (ReviewKept | undefined)[] = [];
    kept[si] = keptFor(cands[si], "loans-source", "newpw");
    const colors = [3, 4];

    await useStore.getState().saveImported(cands, colors, kept);

    const s = saves();
    expect(s.length).toBe(2);
    const source = s.find((x) => x.conn.name === "loans-source");
    expect(source).toBeDefined();
    expect(source!.conn).toEqual(kept[si]!.conn);
    expect(source!.password).toBe("newpw");

    const target = s.find((x) => x.conn.name === "target");
    expect(target).toBeDefined();
    expect(target!.conn).toEqual(toConn(cands[ti], colors[ti], "none"));
    expect(target!.password).toBe("Tgt!pw2");

    expect(s.some((x) => x.conn.name === "source")).toBe(false);
    expect(calls.some((c) => c.cmd === "list_connections")).toBe(true);
    expect(useStore.getState().toast).toBe("Saved 2 connections");
  });

  test("a kept row whose secret is null saves no password", async () => {
    const r = parse(INFISICAL_TSV);
    const cands = r.candidates;
    const si = cands.indexOf(byName(r, "source"));
    const kept: (ReviewKept | undefined)[] = [];
    kept[si] = keptFor(cands[si], "loans-source", null);

    await useStore.getState().saveImported(cands, [1, 2], kept);

    const source = saves().find((x) => x.conn.name === "loans-source");
    expect(source).toBeDefined();
    expect(source!.password).toBe("");
  });

  test("an engine-less row without kept is skipped", async () => {
    const r = parse(POSTGRES_AND_WAREHOUSE);
    const cands = r.candidates;
    expect(byName(r, "warehouse").engine).toBeNull();
    const pi = cands.indexOf(byName(r, "shop_dev"));

    await useStore.getState().saveImported(cands, [1, 2]);

    const s = saves();
    expect(s.length).toBe(1);
    expect(s[0].conn).toEqual(toConn(cands[pi], [1, 2][pi], "none"));
    expect(s[0].password).toBe("devpw");
    expect(useStore.getState().toast).toBe("Saved 1 connection");
  });

  test("an engine-less row with kept (Review picked the engine) is saved", async () => {
    const r = parse(POSTGRES_AND_WAREHOUSE);
    const cands = r.candidates;
    const wi = cands.indexOf(byName(r, "warehouse"));
    const kept: (ReviewKept | undefined)[] = [];
    kept[wi] = keptFor(cands[wi], "dw", "whpw2", "postgres");

    await useStore.getState().saveImported(cands, [1, 2], kept);

    const s = saves();
    expect(s.length).toBe(2);
    const dw = s.find((x) => x.conn.name === "dw");
    expect(dw).toBeDefined();
    expect(dw!.conn).toEqual(kept[wi]!.conn);
    expect((dw!.conn as { engine?: string }).engine).toBe("postgres");
    expect(dw!.password).toBe("whpw2");
    expect(s.some((x) => x.conn.name === "shop_dev")).toBe(true);
    expect(useStore.getState().toast).toBe("Saved 2 connections");
  });
});

// Tests for what the connection dialog's Save and Test send of a connection's secrets (src/lib/connDraft.ts
// connSecret): the password Save stores, the one Test signs in with, and DynamoDB's session token on an edit.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { connSecret, newDraft } from "../src/lib/connDraft";
import type { Conn, Engine } from "../src/types";

/** the dialog's fields for a connection seeded with `seed` (engine postgres unless it says) */
const draft = (seed: Partial<Conn> = {}) => newDraft(seed, { color: 1, level: "none" });

/** a saved connection, as an edit opens it */
const saved = (engine: Engine, more: Partial<Conn> = {}): Conn => ({ id: "c1", name: "saved", engine, color: 1, ...more }) as Conn;

describe("connSecret: a server's password", () => {
  test("a new connection stores what's typed, and tests with it", () => {
    expect(connSecret(draft(), { password: "pw" })).toMatchObject({ save: "pw", test: "pw" });
  });

  test("a new connection without a password stores none, and tests without one", () => {
    expect(connSecret(draft(), { password: "" })).toMatchObject({ save: "", test: null });
  });

  test("an edit with the field empty (Unchanged) keeps the keychain's", () => {
    const conn = saved("postgres");
    expect(connSecret(draft(conn), { conn, password: "" })).toMatchObject({ save: null, test: null });
  });

  test("an edit with a new password stores it", () => {
    const conn = saved("postgres");
    expect(connSecret(draft(conn), { conn, password: "new" })).toMatchObject({ save: "new", test: "new" });
  });

  test("anything but DynamoDB leaves buildConn's session token alone", () => {
    const conn = saved("postgres");
    expect(connSecret(draft(conn), { conn, password: "pw" }).token).toStrictEqual({});
  });
});

describe("connSecret: a file on this Mac", () => {
  test("SQLite and DuckDB store nothing in the keychain, new or edited", () => {
    for (const engine of ["sqlite", "duckdb"] as const) {
      expect(connSecret(draft({ engine }), { password: "" }).save).toBeNull();
      const conn = saved(engine);
      expect(connSecret(draft(conn), { conn, password: "" }).save).toBeNull();
    }
  });
});

describe("connSecret: DynamoDB", () => {
  test("a new profile keeps no secret and tests without one", () => {
    const s = connSecret(draft({ engine: "dynamodb", awsAuth: "profile" }), { password: "typed" });
    expect(s).toMatchObject({ save: "", test: null });
    // a new connection: buildConn's token stands
    expect(s.token).toStrictEqual({});
  });

  test("a new access key stores the secret typed", () => {
    const s = connSecret(draft({ engine: "dynamodb", awsAuth: "keys", sessionToken: "tok" }), { password: "secret" });
    expect(s).toMatchObject({ save: "secret", test: "secret" });
    // a new connection: buildConn's token (the one typed) stands
    expect(s.token).toStrictEqual({});
  });

  test("an edit from an access key to a profile drops the kept secret and its token", () => {
    const conn = saved("dynamodb", { awsAuth: "keys" });
    const s = connSecret(draft({ ...conn, awsAuth: "profile" }), { conn, password: "" });
    expect(s).toMatchObject({ save: "", test: null });
    expect(s.token).toStrictEqual({ sessionToken: "" });
  });

  test("an edit that stays on a profile changes nothing in the keychain", () => {
    const conn = saved("dynamodb", { awsAuth: "profile" });
    const s = connSecret(draft(conn), { conn, password: "" });
    expect(s.save).toBeNull();
    expect(s.token).toStrictEqual({ sessionToken: undefined });
  });

  test("an edit on an access key: a token typed is sent trimmed", () => {
    const conn = saved("dynamodb", { awsAuth: "keys" });
    const s = connSecret(draft({ ...conn, sessionToken: "  tok  " }), { conn, password: "" });
    expect(s).toMatchObject({ save: null, test: null });
    expect(s.token).toStrictEqual({ sessionToken: "tok" });
  });

  test("an edit on an access key: a new secret typed without a token drops the old secret's token", () => {
    const conn = saved("dynamodb", { awsAuth: "keys" });
    const s = connSecret(draft(conn), { conn, password: "new" });
    expect(s).toMatchObject({ save: "new", test: "new" });
    expect(s.token).toStrictEqual({ sessionToken: "" });
  });

  test("an edit on an access key with neither a token nor a secret typed keeps both", () => {
    const conn = saved("dynamodb", { awsAuth: "keys" });
    expect(connSecret(draft(conn), { conn, password: "" }).token).toStrictEqual({ sessionToken: undefined });
  });
});

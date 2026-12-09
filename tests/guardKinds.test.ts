// The word lists What to protect shows for the document, key and REST engines (src/types/vocab.ts: each kind's
// methods, commands or endpoints and its tag) hold the guard's kinds as Rust generates them (GUARD_KINDS): the same
// names in the same order. Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { GUARD_KINDS } from "../src/bindings/guardKinds";
import { ES_KINDS, MONGO_KINDS, QD_KINDS, REDIS_KINDS } from "../src/types/vocab";

const names = (rows: [string, string[], string?][]) => rows.map(([k]) => k);

describe("the word lists are the guard's kinds", () => {
  test("MongoDB", () => expect(names(MONGO_KINDS)).toEqual([...GUARD_KINDS.mongo]));
  test("Redis", () => expect(names(REDIS_KINDS)).toEqual([...GUARD_KINDS.redis]));
  test("Elasticsearch and OpenSearch", () => {
    expect(names(ES_KINDS)).toEqual([...GUARD_KINDS.elasticsearch]);
    expect(names(ES_KINDS)).toEqual([...GUARD_KINDS.opensearch]);
  });
  test("Qdrant", () => expect(names(QD_KINDS)).toEqual([...GUARD_KINDS.qdrant]));
});

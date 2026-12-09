// The ask's words for one Elasticsearch or Qdrant request (src/lib/esreq.ts esAskWords, src/lib/qdreq.ts qdAskWords):
// a drop says what it deletes from the target Rust names (Ask.target), an endpoint by its op as Rust labels it.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { esAskWords } from "../src/lib/esreq";
import { qdAskWords } from "../src/lib/qdreq";

describe("esAskWords", () => {
  test("an index drop names the index", () => {
    expect(esAskWords("DELETE customers", { kind: "index", name: "customers" })).toEqual({ sub: "It deletes the index customers and every document in it.", label: "Delete index" });
  });
  test("a data stream drop names the stream", () => {
    expect(esAskWords("DELETE _data_stream/logs", { kind: "dataStream", name: "logs" })?.label).toBe("Delete data stream");
  });
  test("an endpoint by its op", () => {
    expect(esAskWords("_delete_by_query")?.label).toBe("Delete");
    expect(esAskWords("_bulk")?.label).toBeUndefined();
  });
  test("a drop Rust names no target for has no words of its own", () => {
    expect(esAskWords("DELETE _index_template/x")).toBeNull();
  });
});

describe("qdAskWords", () => {
  test("a collection drop names the collection", () => {
    expect(qdAskWords("DELETE collections/kb", { kind: "collection", name: "kb" })?.sub).toBe("It deletes the collection kb, every point in it and its payload indexes. Snapshots stay.");
  });
  test("a payload index", () => {
    expect(qdAskWords("PUT collections/kb/index", { kind: "payloadIndex" })?.label).toBe("Create index");
  });
  test("an endpoint by its op, the query string left off", () => {
    expect(qdAskWords("points/delete?wait=true")?.label).toBe("Delete");
  });
});

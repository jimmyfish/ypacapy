// Tests for the Elasticsearch, OpenSearch and Qdrant console's method line (src/lib/esreq.ts requestLine), written
// against its contract: [indent, method as typed, gap, path, rest], or null when the text doesn't start with a method.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { requestLine } from "../src/lib/esreq";

describe("requestLine", () => {
  test.each([
    ["GET orders/_search", ["", "GET", " ", "orders/_search", ""]],
    ["  POST orders/_doc/1?refresh=true", ["  ", "POST", " ", "orders/_doc/1?refresh=true", ""]],
    ["PUT orders", ["", "PUT", " ", "orders", ""]],
    ["DELETE orders/_doc/1", ["", "DELETE", " ", "orders/_doc/1", ""]],
    ["HEAD orders", ["", "HEAD", " ", "orders", ""]],
    ["PATCH collections/products", ["", "PATCH", " ", "collections/products", ""]],
    ["GET\t_cat/indices?v  # all of them", ["", "GET", "\t", "_cat/indices?v", "  # all of them"]],
  ] as [string, string[]][])("%s", (text, parts) => {
    expect(requestLine(text)).toEqual(parts);
  });

  test("the method keeps the case it was typed in", () => {
    expect(requestLine("get orders/_search")).toEqual(["", "get", " ", "orders/_search", ""]);
    expect(requestLine("Patch collections/products")?.[1]).toBe("Patch");
  });

  test("a body after the method line is the rest, newlines and all", () => {
    const text = 'POST orders/_search\n{\n  "query": { "match_all": {} }\n}';
    expect(requestLine(text)).toEqual(["", "POST", " ", "orders/_search", '\n{\n  "query": { "match_all": {} }\n}']);
  });

  test("a method with no path yet: empty path, gap kept", () => {
    expect(requestLine("GET ")).toEqual(["", "GET", " ", "", ""]);
  });

  test.each([
    [""],
    ["GET"],
    ["GETS orders"],
    ["orders/_search"],
    ["# GET orders"],
    ["// POST orders"],
    ['{ "query": {} }'],
    ["FETCH orders"],
  ])("%p is no method line", (text) => {
    expect(requestLine(text)).toBeNull();
  });
});

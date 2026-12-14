// Tests for reading a CSV file for import (src/lib/csv.ts, T32): finding the delimiter from the first lines
// (sniffDelimiter), RFC 4180 parsing with the line each row starts on (parseCsv), and whether the first row is a
// header (looksLikeHeader).
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { looksLikeHeader, parseCsv, sniffDelimiter } from "../src/lib/csv";

describe("sniffDelimiter", () => {
  test("comma", () => {
    expect(sniffDelimiter("id,name,total\n1,Ann,4.5\n2,Bo,7\n")).toBe(",");
  });

  test("semicolon", () => {
    expect(sniffDelimiter("id;name;total\n1;Ann;4,5\n2;Bo;7\n")).toBe(";");
  });

  test("tab", () => {
    expect(sniffDelimiter("id\tname\ttotal\n1\tAnn\t4.5\n2\tBo\t7\n")).toBe("\t");
  });

  test("pipe", () => {
    expect(sniffDelimiter("id|name|total\n1|Ann|4.5\n2|Bo|7\n")).toBe("|");
  });

  test("a comma inside quotes doesn't count", () => {
    const text = 'name;city\n"Lee, Ann";"Jakarta, ID"\n"Bo, Kim";"Bandung, ID"\n';
    expect(sniffDelimiter(text)).toBe(";");
  });

  test("the candidate that agrees on most lines wins over one that appears more often but unevenly", () => {
    // commas appear on some lines only (inside free text), pipes give 3 fields on every line
    const text = "a|b|c\n1|x, y, z|3\n2|plain|4\n3|w|5\n";
    expect(sniffDelimiter(text)).toBe("|");
  });

  test("falls back to comma when nothing splits the lines", () => {
    expect(sniffDelimiter("name\nAnn\nBo\n")).toBe(",");
  });

  test("falls back to comma on empty text", () => {
    expect(sniffDelimiter("")).toBe(",");
  });

  test("looks at the first 20 lines only", () => {
    const head = Array.from({ length: 20 }, (_, i) => `${i};x`).join("\n");
    const tail = Array.from({ length: 100 }, (_, i) => `${i},y,z`).join("\n");
    expect(sniffDelimiter(`${head}\n${tail}\n`)).toBe(";");
  });
});

describe("parseCsv", () => {
  test("plain rows, LF, one trailing newline dropped", () => {
    const r = parseCsv("a,b\nc,d\n", ",");
    expect(r.rows).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(r.lines).toEqual([1, 2]);
  });

  test("no trailing newline gives the same rows", () => {
    expect(parseCsv("a,b\nc,d", ",").rows).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
  });

  test("CRLF", () => {
    const r = parseCsv("a,b\r\nc,d\r\n", ",");
    expect(r.rows).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(r.lines).toEqual([1, 2]);
  });

  test("CR only", () => {
    const r = parseCsv("a,b\rc,d\r", ",");
    expect(r.rows).toEqual([
      ["a", "b"],
      ["c", "d"],
    ]);
    expect(r.lines).toEqual([1, 2]);
  });

  test("a leading BOM is stripped", () => {
    const r = parseCsv("﻿id,name\n1,Ann\n", ",");
    expect(r.rows[0][0]).toBe("id");
    expect(r.rows).toEqual([
      ["id", "name"],
      ["1", "Ann"],
    ]);
  });

  test("quotes, a delimiter inside them and doubled quotes", () => {
    const r = parseCsv('"a, b","say ""hi""",c\n', ",");
    expect(r.rows).toEqual([["a, b", 'say "hi"', "c"]]);
  });

  test("empty cells, quoted and not", () => {
    const r = parseCsv('a,,c\n,"",\n', ",");
    expect(r.rows).toEqual([
      ["a", "", "c"],
      ["", "", ""],
    ]);
  });

  test("a newline inside quotes stays in the cell; the next row's line counts it", () => {
    const r = parseCsv('id,note\n1,"line one\nline two"\n2,ok\n', ",");
    expect(r.rows).toEqual([
      ["id", "note"],
      ["1", "line one\nline two"],
      ["2", "ok"],
    ]);
    // header line 1, the quoted row spans lines 2-3, the next row starts on line 4
    expect(r.lines).toEqual([1, 2, 4]);
  });

  test("a CRLF inside quotes counts as one line", () => {
    const r = parseCsv('a,"x\r\ny"\r\nb,z\r\n', ",");
    expect(r.rows[0][1]).toBe("x\r\ny");
    expect(r.lines).toEqual([1, 3]);
  });

  test("a row after a three-line cell", () => {
    const r = parseCsv('"1\n2\n3",a\nb,c\n', ",");
    expect(r.rows).toEqual([
      ["1\n2\n3", "a"],
      ["b", "c"],
    ]);
    expect(r.lines).toEqual([1, 4]);
  });

  test("another delimiter: semicolon, commas are plain text", () => {
    expect(parseCsv("a;1,5\nb;2,25\n", ";").rows).toEqual([
      ["a", "1,5"],
      ["b", "2,25"],
    ]);
  });

  test("tab", () => {
    expect(parseCsv("a\tb\n", "\t").rows).toEqual([["a", "b"]]);
  });

  test("pipe", () => {
    expect(parseCsv("a|b|\n", "|").rows).toEqual([["a", "b", ""]]);
  });

  test("lines and rows line up in length", () => {
    const r = parseCsv('h\n"x\ny"\nz', ",");
    expect(r.lines.length).toBe(r.rows.length);
    expect(r.lines).toEqual([1, 2, 4]);
  });
});

describe("looksLikeHeader", () => {
  test("names, no numbers: a header", () => {
    expect(looksLikeHeader(["id", "customer_id", "Status"])).toBe(true);
  });

  test("a whole number in the row: not a header", () => {
    expect(looksLikeHeader(["20001", "3397", "paid"])).toBe(false);
  });

  test("a decimal or negative number: not a header", () => {
    expect(looksLikeHeader(["total", "48.20"])).toBe(false);
    expect(looksLikeHeader(["delta", "-3"])).toBe(false);
  });

  test("all empty: not a header", () => {
    expect(looksLikeHeader(["", ""])).toBe(false);
    expect(looksLikeHeader([])).toBe(false);
  });

  test("some empty cells and a name: a header", () => {
    expect(looksLikeHeader(["", "name"])).toBe(true);
  });

  test("a name with digits in it is still a name", () => {
    expect(looksLikeHeader(["address2", "col_3"])).toBe(true);
  });
});

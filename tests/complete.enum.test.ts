// Tests for the SQL editor's enum values (src/lib/complete.ts): after `col = ` or `col in (` on an enum column the
// autocomplete offers the type's labels, the column a `:var` is compared with, quoted labels that aren't in the
// enum (with the closest label as a fix), and the closest label itself.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { comparedColumn, completeContext, suggest, type Source } from "../src/lib/complete";
import { closestLabel, enumMistakes } from "../src/lib/lint";

const LABELS = ["pending", "paid", "shipped", "refunded", "cancelled"];

/** postgres, schema public, one table orders(id int8 primary, status order_status enum) */
const src: Source = {
  engine: "postgres",
  schema: "public",
  schemas: ["public"],
  tables: (schema) => (schema === "public" ? [{ name: "orders", kind: "table", estimate: null }] : undefined),
  columns: (schema, table) =>
    schema === "public" && table === "orders"
      ? ({
          state: "loaded",
          cols: [
            { name: "id", type: "int8", primary: true },
            { name: "status", type: "order_status", primary: false, enumValues: LABELS },
          ],
        } as ReturnType<Source["columns"]>)
      : undefined,
};

/** the suggestion at the end of text (the caret after its last character) */
const at = (text: string) => {
  const ctx = completeContext(text, text.length, src);
  return ctx ? suggest(ctx, src) : null;
};

describe("values after an enum column", () => {
  test("o.status = | offers all 5 labels, quoted, under Values of", () => {
    const s = at("select * from orders o where o.status = ");
    expect(s).not.toBeNull();
    expect(s!.head.label).toBe("Values of");
    expect(s!.items.map((i) => i.insert).sort()).toEqual(LABELS.map((l) => `'${l}'`).sort());
    expect(s!.items.every((i) => i.kind === "value")).toBe(true);
  });

  test("o.status = 're| puts refunded first", () => {
    const s = at("select * from orders o where o.status = 're");
    expect(s).not.toBeNull();
    expect(s!.head.label).toBe("Values of");
    expect(s!.items.length).toBeGreaterThan(0);
    expect(s!.items[0].insert).toContain("refunded");
  });

  test("o.status in ('paid', | offers the other 4, not paid", () => {
    const s = at("select * from orders o where o.status in ('paid', ");
    expect(s).not.toBeNull();
    expect(s!.head.label).toBe("Values of");
    expect(s!.items).toHaveLength(4);
    expect(s!.items.map((i) => i.insert)).not.toContain("'paid'");
  });

  test("a column that isn't an enum (o.id = |) is not values mode", () => {
    const text = "select * from orders o where o.id = ";
    const ctx = completeContext(text, text.length, src);
    expect((ctx as { mode?: string } | null)?.mode).not.toBe("values");
    const s = ctx ? suggest(ctx, src) : null;
    expect(s?.head.label).not.toBe("Values of");
  });
});

describe("comparedColumn", () => {
  test(":status in o.status = :status is public.orders.status", () => {
    const text = "select * from orders o where o.status = :status";
    expect(comparedColumn(text, text.indexOf(":status"), src)).toEqual({ schema: "public", table: "orders", column: "status" });
  });

  test("a bare status = :s with one table in from", () => {
    const text = "select * from orders where status = :s";
    expect(comparedColumn(text, text.indexOf(":s"), src)).toEqual({ schema: "public", table: "orders", column: "status" });
  });
});

describe("enumMistakes", () => {
  test("'refundd' is not in order_status: fix refunded", () => {
    const text = "select * from orders o where o.status = 'refundd'";
    const ms = enumMistakes(text, src);
    expect(ms).toHaveLength(1);
    expect(ms[0].value).toBe("refundd");
    expect(ms[0].type).toBe("order_status");
    expect(ms[0].fix).toBe("refunded");
    expect(text.slice(ms[0].from, ms[0].to)).toContain("refundd");
  });

  test("'paid' is a label: no mistakes", () => {
    expect(enumMistakes("select * from orders o where o.status = 'paid'", src)).toEqual([]);
  });

  test("'zzzzzz' is nowhere near a label: fix null", () => {
    const ms = enumMistakes("select * from orders o where o.status = 'zzzzzz'", src);
    expect(ms).toHaveLength(1);
    expect(ms[0].value).toBe("zzzzzz");
    expect(ms[0].fix).toBeNull();
  });
});

describe("closestLabel", () => {
  test("refundd is closest to refunded", () => {
    expect(closestLabel("refundd", LABELS)).toBe("refunded");
  });

  test("PAID matches paid, case ignored", () => {
    expect(closestLabel("PAID", LABELS)).toBe("paid");
  });

  test("a tie between two labels gives null", () => {
    expect(closestLabel("caz", ["cat", "car"])).toBeNull();
  });

  test("more than 2 edits away gives null", () => {
    expect(closestLabel("pendxxx", LABELS)).toBeNull();
    expect(closestLabel("zzzzzz", LABELS)).toBeNull();
  });
});

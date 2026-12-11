// The UI icons (src/components/Icon.tsx, drawings in src/components/phosphor.ts): Phosphor duotone on its 256 grid,
// with x, plus and check ours. Reads Icon.tsx as text so the test needs neither JSX nor its CSS import.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { PH } from "../src/components/phosphor";

const iconTsx = readFileSync(new URL("../src/components/Icon.tsx", import.meta.url), "utf8");
const used = [...iconTsx.matchAll(/<PhIcon \{\.\.\.p\} name="([a-z0-9-]+)"/g)].map((m) => m[1]);

describe("icons", () => {
  test("every icon Icon.tsx exports has a drawing", () => {
    expect(used.length).toBeGreaterThan(100);
    for (const name of used) expect(PH[name as keyof typeof PH]).toBeTruthy();
  });
  test("every drawing is only SVG shapes, nothing that runs", () => {
    for (const body of Object.values(PH)) {
      expect(body.startsWith("<")).toBe(true);
      expect(body).not.toMatch(/<script|<foreignObject|\son[a-z]+=|javascript:/i);
    }
  });
  test("x, plus and check are ours: a line, no square behind them", () => {
    for (const name of ["x", "plus", "check"] as const) {
      expect(PH[name]).toContain('stroke="currentColor"');
      expect(PH[name]).not.toContain('opacity=".2"');
    }
  });
  test("the MIT notice ships with the drawings", () => {
    const src = readFileSync(new URL("../src/components/phosphor.ts", import.meta.url), "utf8");
    expect(src.startsWith("/*! @license Phosphor Icons")).toBe(true);
    expect(src).toContain("Copyright (c) 2023 Phosphor Icons");
  });
});

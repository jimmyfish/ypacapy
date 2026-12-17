// Tests for the grid's row window (src/lib/rowWindow.ts): which rows of a virtualized grid get rendered for a scroll
// position. start is inclusive, end exclusive, both kept inside [0, count], with `overscan` extra rows on each side.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { describe, expect, test } from "bun:test";
import { rowWindow } from "../src/lib/rowWindow";

const ROWS = 10_000;
const VIEW = 600;
const ROW_H = 24;

function sane(w: { start: number; end: number }, count: number) {
  expect(w.start).toBeGreaterThanOrEqual(0);
  expect(w.start).toBeLessThanOrEqual(w.end);
  expect(w.end).toBeLessThanOrEqual(count);
}

describe("rowWindow", () => {
  test("top of a 10,000-row grid renders the visible rows plus overscan below", () => {
    expect(rowWindow(0, VIEW, ROW_H, ROWS)).toEqual({ start: 0, end: 35 });
  });

  test("middle of the grid adds overscan on both sides", () => {
    expect(rowWindow(24_000, VIEW, ROW_H, ROWS)).toEqual({ start: 990, end: 1035 });
  });

  test("bottom of the grid clamps end to count", () => {
    const w = rowWindow(ROWS * ROW_H - VIEW, VIEW, ROW_H, ROWS);
    expect(w).toEqual({ start: 9965, end: ROWS });
    sane(w, ROWS);
  });

  test("scrollTop past the end (stale after a smaller result) stays inside the rows", () => {
    const w = rowWindow(ROWS * ROW_H, VIEW, ROW_H, 50);
    expect(w.end).toBe(50);
    sane(w, 50);
  });

  test("fractional scrollTop floors the start and ceils the end", () => {
    // 2412.5 / 24 = 100.52 -> 100 - 10; (2412.5 + 600) / 24 = 125.52 -> 126 + 10
    expect(rowWindow(2412.5, VIEW, ROW_H, ROWS)).toEqual({ start: 90, end: 136 });
  });

  test("overscan 0 renders only the visible rows", () => {
    expect(rowWindow(24_000, VIEW, ROW_H, ROWS, 0)).toEqual({ start: 1000, end: 1025 });
  });

  test("count smaller than the viewport renders every row", () => {
    expect(rowWindow(0, VIEW, ROW_H, 5)).toEqual({ start: 0, end: 5 });
  });

  test("count 0 renders nothing, whatever the scroll", () => {
    expect(rowWindow(0, VIEW, ROW_H, 0)).toEqual({ start: 0, end: 0 });
    expect(rowWindow(24_000, VIEW, ROW_H, 0)).toEqual({ start: 0, end: 0 });
  });

  test("rowH 0 or below falls back to every row", () => {
    expect(rowWindow(24_000, VIEW, 0, ROWS)).toEqual({ start: 0, end: ROWS });
    expect(rowWindow(24_000, VIEW, -1, ROWS)).toEqual({ start: 0, end: ROWS });
  });
});

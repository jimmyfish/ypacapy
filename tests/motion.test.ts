// The motion helpers (src/lib/motion.ts): calm reads the reduced-motion setting, glide runs the change at once
// when there's no box or the user asked for less motion, inkTransform places the tab underline, EASE is the shared curve.
// Outside src/ on purpose so tsc (include: ["src"]) doesn't see bun:test. Run: bun test tests/

import { afterEach, describe, expect, test } from "bun:test";
import { EASE, calm, glide, inkTransform } from "../src/lib/motion";

const g = globalThis as { matchMedia?: unknown };
const had = "matchMedia" in g;
const before = g.matchMedia;

function reduce() {
  g.matchMedia = () => ({ matches: true });
}

afterEach(() => {
  if (had) g.matchMedia = before;
  else delete g.matchMedia;
});

// A box that throws on any read, so a test fails if glide touches it.
const untouchable = new Proxy({}, {
  get() { throw new Error("box was read"); },
  has() { throw new Error("box was read"); },
}) as HTMLElement;

describe("calm", () => {
  test("no window in bun, so no reduced motion", () => {
    expect(calm()).toBe(false);
  });
  test("true when the user asks for reduced motion", () => {
    reduce();
    expect(calm()).toBe(true);
  });
});

describe("glide", () => {
  test("no box: the change runs once, right away", () => {
    for (const box of [null, undefined]) {
      let runs = 0;
      expect(glide(box, () => { runs++; })).toBeUndefined();
      expect(runs).toBe(1);
    }
  });
  test("reduced motion: the change runs once, right away, and the box isn't read", () => {
    reduce();
    let runs = 0;
    expect(glide(untouchable, () => { runs++; }, ".tab")).toBeUndefined();
    expect(runs).toBe(1);
  });
});

describe("inkTransform", () => {
  test("sits 2px above the tab's bottom edge and spans its width", () => {
    expect(inkTransform({ offsetLeft: 16, offsetTop: 0, offsetHeight: 40, offsetWidth: 76 })).toBe("translate(16px, 38px) scaleX(76)");
  });
  test("a tab lower down adds its top", () => {
    expect(inkTransform({ offsetLeft: 92, offsetTop: 8, offsetHeight: 32, offsetWidth: 120 })).toBe("translate(92px, 38px) scaleX(120)");
  });
});

describe("EASE", () => {
  test("is the shared curve", () => {
    expect(EASE).toBe("cubic-bezier(0.16, 1, 0.3, 1)");
  });
});

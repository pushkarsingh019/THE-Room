// Where the string of lamps hangs: one lamp for every day, for years.
import { describe, expect, test } from "bun:test";
import { hang, HOOKS } from "../../src/client/wall/hang";

const days = (n: number) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2026, 7, 1 + i)).toISOString().slice(0, 10));

describe("the string of lamps", () => {
  test("the first lamp hangs from the middle hook", () => {
    expect(hang(days(1)).lamps.map((l) => l.x)).toEqual([800]);
  });

  test("a short string is gathered round the middle, and spreads as it fills", () => {
    const wide = (n: number) => {
      const xs = hang(days(n)).lamps.map((l) => l.x);
      return Math.max(...xs) - Math.min(...xs);
    };
    expect(wide(3)).toBeLessThan(400);
    expect(wide(12)).toBeGreaterThan(wide(3));
    expect(wide(44)).toBeGreaterThan(1300);
  });

  for (const n of [1, 5, 30, 44, 45, 57, 88, 132, 133, 400, 1100]) {
    test(`${n} days: a lamp for each, in order, on the cable, and clear of what hangs below`, () => {
      const d = days(n);
      const { lamps, rows, foot } = hang(d);
      expect(lamps.map((l) => l.day)).toEqual(d);
      expect(rows.length).toBeLessThanOrEqual(3);
      expect(foot).toBeLessThan(165);
      for (const l of lamps) {
        expect(l.x).toBeGreaterThan(HOOKS[0]);
        expect(l.x).toBeLessThan(HOOKS[2]);
        const row = rows[l.row]!;
        expect(l.y).toBeCloseTo(row.y[Math.round(l.x) - row.from]!, 4);
        // it hangs down from its hooks, never up
        expect(l.y).toBeGreaterThan(row.hooks[0]!.y);
      }
      // along a row, each to the right of the one before
      for (let i = 1; i < lamps.length; i++) if (lamps[i]!.row === lamps[i - 1]!.row) expect(lamps[i]!.x).toBeGreaterThan(lamps[i - 1]!.x);
    });
  }

  test("more lamps pull the cable down where they hang, and it stays as long as it was", () => {
    const long = (y: Float32Array) => y.reduce((sum, v, i) => (i ? sum + Math.hypot(1, v - y[i - 1]!) : 0), 0);
    const [few, many] = [hang(days(5)).rows[0]!.y, hang(days(40)).rows[0]!.y];
    expect(Math.abs(long(few) - long(many))).toBeLessThan(2);
  });
});

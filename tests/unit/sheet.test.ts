// How a sheet of paper hangs: a little different for each, and always the same.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { hang, outline } from "../../src/client/wall/sheet";

const root = join(import.meta.dir, "../..");
const thing = (type: "note" | "photo", i: number, w = 220, h = 160) => ({ id: `${type}-${i}`, type, w, h });
const numbers = (text: string) => (text.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("a sheet of paper", () => {
  test("hangs the same way every time, and not all alike", () => {
    const all = () => Array.from({ length: 60 }, (_, i) => hang(thing("note", i)));
    expect(all()).toEqual(all());
    expect(new Set(all().map((h) => h.shape))).toEqual(new Set(["one", "both", "foot"]));
    expect(new Set(all().map((h) => h.crease)).size).toBe(3);
    for (const h of all()) expect(Math.abs(h.tilt)).toBeLessThan(1); // easy to read
    for (let i = 0; i < 20; i++) expect(hang(thing("photo", i)).shape).toBe("print");
  });

  test("its outline goes once round it, whatever its size, and never past its edge", () => {
    for (const type of ["note", "photo"] as const) {
      for (const [w, h] of [[60, 60], [90, 400], [220, 160], [1200, 90], [900, 900]] as const) {
        for (let i = 0; i < 12; i++) {
          const o = thing(type, i, w, h);
          expect(outline(o)).toBe(outline(o));
          const at = numbers(outline(o));
          expect(at.length).toBeGreaterThan(60);
          let twice = 0;
          for (let k = 0; k < at.length; k += 2) {
            const [x, y] = [at[k]!, at[k + 1]!];
            expect(x).toBeWithin(-0.01, w + 0.01);
            expect(y).toBeWithin(-0.01, h + 0.01);
            const n = (k + 2) % at.length;
            twice += x * at[n + 1]! - at[n]! * y;
          }
          // (clockwise, or where it overlaps something else neither would be lit)
          expect(twice / 2).toBeGreaterThan(w * h * 0.9);
        }
      }
    }
  });

  test("the art and the browser bend it the same way", () => {
    const [ts, py] = ["src/client/wall/sheet.ts", "art/paper.py"].map((f) => readFileSync(join(root, f), "utf8")) as [string, string];
    for (const name of ["one", "both", "foot", "print"]) {
      const here = new RegExp(`^  ${name}: (.*)$`, "m").exec(ts)![1]!;
      const there = new RegExp(`^ +"${name}": (.*)$`, "m").exec(py)![1]!;
      // (how far off the wall it stands is only the art's business)
      expect(numbers(here)).toEqual(numbers(there.replace(/off=[\d.]+/, "")));
    }
    const [, corner, top] = /^CORNER, TOP = (\d+), (\d+)/m.exec(py)!;
    expect([/^const CORNER = (\d+)/m, /^const TOP = (\d+)/m].map((r) => r.exec(ts)![1]!)).toEqual([corner!, top!]);
  });
});

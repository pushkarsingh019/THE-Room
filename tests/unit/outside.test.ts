// What is outside the windows, apart from the painting itself (tests/e2e/outside.test.mjs looks at that).
import { describe, expect, test } from "bun:test";
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import made from "../../src/client/lifelike/outside/outside.json";
import { between, cloudsAt, HORIZON, HOURS, orbAt, starsAt } from "../../src/client/lifelike/sky-picture";
import { moonAge, moonLit, skyAt } from "../../src/client/sky";

const dir = join(import.meta.dir, "../../src/client/lifelike/outside");
const SIDES = ["a", "b"] as const;
const minutes = Array.from({ length: 24 * 60 }, (_, m) => m / 60);

describe("outside the windows", () => {
  test("every hour has its photograph, none is left over, and all of them together are under 2 MB", () => {
    const pictures = readdirSync(dir).filter((f) => f.endsWith(".webp"));
    const needed = new Set(["sky.webp", "moon.webp"]);
    for (const side of SIDES) {
      for (const part of ["shape", "clouds"]) needed.add(`${side}-${part}.webp`);
      for (const { land } of HOURS[side]) {
        needed.add(`${side}-${land}.webp`);
        expect(made.land[side].keys).toHaveProperty(land);
      }
    }
    expect(pictures.sort()).toEqual([...needed].sort());
    expect(pictures.reduce((n, f) => n + statSync(join(dir, f)).size, 0)).toBeLessThan(2_000_000);
  });

  test("the hours go round without a gap: each fades into the next, and midnight is midnight", () => {
    for (const side of SIDES) {
      const keys = HOURS[side];
      expect(keys[0]!.h).toBe(0);
      expect(keys.at(-1)!.h).toBe(24);
      expect({ ...keys.at(-1)!, h: 0 }).toEqual(keys[0]!);
      for (const [i, k] of keys.slice(1).entries()) expect(k.h).toBeGreaterThan(keys[i]!.h);
      const k = (h: number) => {
        const [a, b, t] = between(keys, h);
        return a.k + (b.k - a.k) * t;
      };
      for (const h of minutes) expect(Math.abs(k(h + 1 / 60) - k(h)), `${side} at ${h}`).toBeLessThan(0.03);
    }
  });

  test("the sun and the moon stand where their light comes into the room from", () => {
    for (const h of minutes) {
      const { across, up, moon } = skyAt(h, 0).orb;
      const o = orbAt(h);
      expect(o.moon).toBe(moon);
      expect(o.x).toBeCloseTo(0.5 + across * 0.34, 6);
      if (moon || (h > 5.9 && h < 19.2)) expect(Math.abs(o.y - (HORIZON - up * HORIZON * 0.74)), `at ${h}`).toBeLessThan(0.05);
      else expect(o.y).toBeGreaterThan(HORIZON - 0.01); // the sun is behind the hills
    }
  });

  test("the moon is as full as the real one", () => {
    // from the almanac: the moment, and how far through its month the moon is then
    const known: [string, number][] = [
      ["2024-04-08T18:21Z", 0], // the eclipse over America
      ["2025-03-14T06:55Z", 0.5],
      ["2026-08-12T17:37Z", 0], // the eclipse over Spain
      ["2026-12-24T01:28Z", 0.5],
    ];
    for (const [when, age] of known) {
      const off = Math.abs(moonAge(Date.parse(when)) - age);
      expect(Math.min(off, 1 - off), when).toBeLessThan(0.025); // within 18 hours
      expect(moonLit(Date.parse(when))).toBeCloseTo(age ? 1 : 0, 1);
    }
    // a week after a new moon it is a growing half
    expect(moonAge(Date.parse("2026-08-20T03:00Z"))).toBeCloseTo(0.25, 1);
  });

  test("the stars are the real ones: Orion stands in the south at midnight in the middle of December", () => {
    const sky = starsAt(0, Date.parse("2026-12-14T23:59Z"));
    const near = (x: number, y: number, r: number) => sky.filter((s) => Math.hypot((s[0] - x) * made.wide, (s[1] - y) * made.wide * 0.75) < r);
    // his belt: three alike, in a row, a degree and a half apart
    const belt = near(0.5, HORIZON - (90 - 66 - 1.2) / (made.wide * 0.75), 4).filter((s) => s[2] < 2.6).sort((p, q) => p[0] - q[0]);
    expect(belt.length).toBeGreaterThanOrEqual(3);
    const at = belt.slice(0, 3).map((s) => [s[0] * made.wide, s[1] * made.wide * 0.75] as const);
    for (const i of [0, 1]) expect(Math.hypot(at[i + 1]![0] - at[i]![0], at[i + 1]![1] - at[i]![1])).toBeCloseTo(1.4, 0);
    // and half a year later he is gone from the night
    const june = starsAt(0, Date.parse("2026-06-15T00:00Z"));
    expect(june.some((s) => s[2] < 2.6 && Math.abs(s[0] - belt[1]![0]) < 0.01 && Math.abs(s[1] - belt[1]![1]) < 0.01)).toBe(false);
  });

  test("the stars turn slowly and all night long, and there are always some", () => {
    const t = Date.parse("2026-12-23T12:00Z");
    for (const h of [21, 23, 1, 3, 4.5]) expect(starsAt(h, t).length, `at ${h}`).toBeGreaterThan(40);
    const [one, two] = [starsAt(22, t), starsAt(22 + 1 / 60, t)];
    const moved = one.map((s) => Math.min(...two.filter((o) => o[2] === s[2] && o[3] === s[3]).map((o) => Math.hypot(o[0] - s[0], o[1] - s[1]))));
    expect(moved.filter((d) => d < 0.01).length).toBeGreaterThan(one.length * 0.97);
  });

  test("clouds come and go over hours, never at once, and each of you has your own", () => {
    const from = Date.parse("2026-12-23T00:00Z");
    const all = Array.from({ length: 14 * 24 * 12 }, (_, i) => from + i * 300_000);
    for (const side of SIDES) {
      const c = all.map((t) => cloudsAt(side, t));
      expect(Math.max(...c) - Math.min(...c)).toBeGreaterThan(0.5);
      c.slice(1).forEach((v, i) => expect(Math.abs(v - c[i]!)).toBeLessThan(0.03));
    }
    expect(all.filter((t) => Math.abs(cloudsAt("a", t) - cloudsAt("b", t)) > 0.1).length).toBeGreaterThan(all.length / 3);
  });
});

import { describe, expect, test } from "bun:test";
import { contrast, inkOn, luminance, skyAt } from "../../src/client/sky";

describe("the sky", () => {
  test("contrast is measured the way WCAG measures it", () => {
    expect(luminance("#ffffff")).toBeCloseTo(1, 5);
    expect(luminance("#000000")).toBeCloseTo(0, 5);
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 1);
    expect(inkOn("#ffc400")).toBe("#14121c");
    expect(inkOn("#1b1a6b")).toBe("#ffffff");
  });

  test("at every minute of the day, what is written on the wall and on the floor can be read", () => {
    for (let m = 0; m < 24 * 60; m++) {
      const s = skyAt(m / 60, 0);
      expect(contrast(s.ink, s.ground), `wall at ${s.part}`).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.floorInk, s.floor), `floor at ${s.part}`).toBeGreaterThanOrEqual(4.5);
      // the sun or moon is a shape, not words: it only has to stand clear of the wall behind it
      expect(contrast(s.orb.color, s.ground), `sun at ${s.part}`).toBeGreaterThanOrEqual(2);
    }
  });

  test("the sun is up by day and the moon by night, and each rises and sets on the horizon", () => {
    expect(skyAt(12).orb.moon).toBe(false);
    expect(skyAt(12).orb.up).toBeGreaterThan(0.95);
    expect(skyAt(1).orb.moon).toBe(true);
    for (const h of [5.9, 19.2]) expect(skyAt(h).orb.up).toBeLessThan(0.02);
    for (let m = 0; m < 24 * 60; m += 7) {
      const { across, up } = skyAt(m / 60).orb;
      expect(Math.abs(across)).toBeLessThanOrEqual(1);
      expect(up).toBeGreaterThanOrEqual(0);
      expect(up).toBeLessThanOrEqual(1);
    }
  });
});

// The marigold blanket over somebody who sits on the sofa: round their shoulders, and never over their face.
import { describe, expect, test } from "bun:test";
import { Cloth, dropped } from "../../src/client/lifelike/throw/cloth";
import { inSight, reach } from "../../src/client/lifelike/throw/hand";
import { CHIN } from "../../src/client/lifelike/throw/world";
import { shouldersOf } from "../../src/client/lifelike/cut/person";
import { CELL_X, NX, NY, readShape, TASSEL, writeShape } from "../../src/shared/throw";

const EYE = [0, -2.6, 1.274] as [number, number, number];
const fall = (c: Cloth, most = 700) => {
  let n = 0;
  while (!c.still && n < most) (c.on(), n++);
  return n / 60;
};
/** How much longer each thread across is than it was woven, on the whole. */
const stretch = (at: Float32Array) => {
  let sum = 0;
  for (let j = TASSEL; j < NY - TASSEL; j++) for (let i = 0; i + 1 < NX; i++) sum += Math.hypot(...[0, 1, 2].map((c) => at[(j * NX + i) * 3 + c]! - at[(j * NX + i + 1) * 3 + c]!)) / CELL_X;
  return sum / ((NY - TASSEL * 2) * (NX - 1));
};
const sound = (at: Float32Array) => {
  expect(at.every(Number.isFinite)).toBe(true);
  expect(stretch(at)).toBeGreaterThan(0.9);
  expect(stretch(at)).toBeLessThan(1.04);
};

describe("over somebody", () => {
  // (wherever the hand is while it lets go: beside them, on them, right in front of their face)
  for (const [x, y] of [[520, 600], [490, 500], [600, 560]] as const)
    test(`over somebody's shoulders from ${x}, ${y}: neither in the hand nor lying there is it over their face`, () => {
      const c = new Cloth();
      const who = { x: -0.42, top: 1.23, sh: 0.42, here: 1 };
      c.world.setBodies([who]);
      const face = () => {
        let n = 0;
        for (let k = 0; k < c.at.length; k += 3) if (Math.abs(c.at[k]! - who.x) < 0.12 && c.at[k + 1]! < -0.27 && c.at[k + 2]! > who.top - CHIN + 0.015) n++;
        return n;
      };
      // from the back of the sofa beside them, as when it is pulled over
      c.put(dropped("sofa", 0, 0.2));
      for (let i = 0; i < 90; i++) c.on();
      c.hold(30 * NX + 8, ...reach(c.world, x, y, EYE));
      for (let i = 0; i < 60; i++) c.on();
      expect(face()).toBeLessThan(12);
      c.hold(null);
      fall(c);
      sound(c.at);
      expect(face()).toBe(0);
      expect(inSight(c.at)).toBeGreaterThan(0.1);
    }, 30_000);
  test("they hold it round their shoulders, take it along, and it lies over the sofa while they are not there", () => {
    const [ana, ben] = [{ x: -0.42, top: 1.23, sh: 0.36, here: 1 }, { x: 0.42, top: 1.17, sh: 0.4, here: 1 }];
    const c = new Cloth();
    c.world.setBodies([ben, ana]);
    c.put(dropped("hand", -0.42, 0.35, 0.92));
    c.hold(44 * NX + 32, -0.42, -0.35, 0.92);
    for (let i = 0; i < 20; i++) c.on();
    c.hold(null);
    fall(c);
    sound(c.at);
    const round = (x: number) => {
      let n = 0;
      for (let k = 0; k < c.at.length; k += 3) if (Math.abs(c.at[k]! - x) < 0.3 && c.at[k + 2]! > 0.72) n++;
      return n / (NX * NY);
    };
    expect(round(ana.x)).toBeGreaterThan(0.2);
    const kept = readShape(writeShape(c.at));
    // the other one gets up, and she moves along
    for (let i = 1; i <= 20; i++) {
      c.world.setBodies([{ ...ana, x: ana.x - i * 0.01 }]);
      c.wake();
      for (let k = 0; k < 4; k++) c.on();
    }
    for (let i = 0; i < 40; i++) c.on();
    expect(round(ana.x - 0.2)).toBeGreaterThan(0.2);
    // where nobody is seen to sit it lies over the sofa, and round her again when she is
    c.world.setBodies([]);
    c.put(kept);
    fall(c);
    expect(round(ana.x)).toBeGreaterThan(0.1);
    expect(inSight(c.at)).toBeGreaterThan(0.25);
    expect([...c.at].filter((_, k) => k % 3 === 1 && c.at[k]! > -0.16).length).toBeGreaterThan(NX * NY * 0.12);
    c.world.setBodies([ana]);
    c.put(kept);
    for (let i = 0; i < 60; i++) c.on();
    let far = 0;
    for (let k = 0; k < NY; k++) far = Math.max(far, Math.min(...[k * NX, (NX * NY - 1) - k * NX].map((p) => Math.hypot(c.at[p * 3]! - kept[p * 3]!, c.at[p * 3 + 2]! - kept[p * 3 + 2]!))));
    expect(far).toBeLessThan(0.02);
  }, 30_000);
  test("where their shoulders are is read from their outline, with a hand up beside the head or without", () => {
    const [w, h] = [200, 150];
    const outline = (hand: boolean) => {
      const m = new Uint8Array(w * h);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const head = ((x - 100) / 15) ** 2 + ((y - 40) / 20) ** 2 < 1;
          const body = y > 80 && Math.abs(x - 100) < 50;
          if (head || body || (hand && y > 20 && y < 60 && x > 128 && x < 136)) m[y * w + x] = 255;
        }
      return m;
    };
    const shape = { top: 20 / h, x: 0.5, width: 30 / w };
    for (const hand of [false, true]) expect(shouldersOf(outline(hand), w, h, shape)).toBeCloseTo(2, 1);
    expect(shouldersOf(new Uint8Array(w * h), w, h, shape)).toBeNull();
  });
});

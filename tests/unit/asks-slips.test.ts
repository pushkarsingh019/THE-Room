// Where the slips hang, and what they look like in the light the room is in: only the sums, with no page around them.
import { describe, expect, test } from "bun:test";
import { hangClear, threadTo, type Box, type Hung, type Paper } from "../../src/client/decorate/hanging";
import { inkOf, paperAt } from "../../src/client/decorate/paper";
import { contrast, luminance } from "../../src/client/sky";

const edge = { l: -100, r: 1100, t: -40, b: 640 };
const none = { never: [], others: [], own: [] };
const box = (l: number, t: number, w: number, h: number): Box => ({ l, r: l + w, t, b: t + h });
const boxOf = (p: Paper, { up, step, aside }: Hung): Box => box(p.l + aside, up ? p.from - step - p.h : p.from + step, p.w, p.h);
const cover = (a: Box, b: Box) => a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t;

describe("where a slip hangs", () => {
  const paper: Paper = { l: 300, w: 220, h: 80, x: 410, from: 300, low: false };

  test("with nothing in the way right at its pin: down from it, or up when that is low in the room", () => {
    expect(hangClear(paper, edge, none)).toEqual({ up: false, step: 0, aside: 0 });
    expect(hangClear({ ...paper, from: 580, low: true }, edge, none)).toEqual({ up: true, step: 0, aside: 0 });
    // low down but not said to be so: there is no room under it
    expect(hangClear({ ...paper, from: 600 }, edge, none).up).toBe(true);
  });

  test("clear of what was asked for on it, on whichever side that is nearer", () => {
    const lamp = box(350, 240, 100, 90); // from a little over the pin to under it
    const at = hangClear(paper, edge, { ...none, own: [lamp] });
    expect(cover(boxOf(paper, at), lamp)).toBe(false);
    expect(at).toEqual({ up: false, step: 36, aside: 0 });
    const tall = box(350, 280, 100, 220);
    expect(hangClear(paper, edge, { ...none, own: [tall] })).toEqual({ up: true, step: 26, aside: 0 });
  });

  test("beside it on a slanting thread, when there is no room over it nor under it", () => {
    // a lamp on the table, on a laptop with the tray open: its pin at its foot, one's own switches over it
    const lamp = box(320, 387, 111, 162);
    const p: Paper = { l: 292, w: 226, h: 107, x: 381, from: 585, low: true };
    const low = { l: -205, r: 1075, t: -10, b: 627 };
    const switches = box(230, 268, 60, 30);
    const at = hangClear(p, low, { never: [switches], others: [], own: [lamp] });
    const b = boxOf(p, at);
    expect(cover(b, lamp) || cover(b, switches)).toBe(false);
    expect(b.t >= low.t && b.b <= low.b && b.l >= low.l && b.r <= low.r).toBe(true);
    const thread = threadTo(p, at);
    expect(thread.long).toBeLessThan(80);
    // it ends on the paper, wherever that is
    const end = { x: p.x - Math.sin(thread.turn) * thread.long, y: p.from + Math.cos(thread.turn) * thread.long };
    expect(end.x >= b.l - 0.01 && end.x <= b.r + 0.01 && end.y >= b.t - 0.01 && end.y <= b.b + 0.01).toBe(true);
    // straight up and straight down it is as it always was
    expect(threadTo(paper, { up: false, step: 36, aside: 0 }).long).toBe(36);
    expect(threadTo(paper, { up: false, step: 36, aside: 0 }).turn).toBeCloseTo(0);
    expect(Math.abs(threadTo(paper, { up: true, step: 26, aside: 0 }).turn)).toBeCloseTo(Math.PI);
  });

  test("no thread is drawn across a switch, when it can hang beside it", () => {
    const switches = box(370, 330, 100, 40);
    const [low, top] = [{ ...paper, h: 120 }, { ...edge, t: 200 }]; // (and no room up from its pin)
    const at = hangClear(low, top, { ...none, never: [switches] });
    expect(cover(boxOf(low, at), switches)).toBe(false);
    const { long, turn } = threadTo(low, at);
    for (let i = 0; i <= 20; i++) {
      const [x, y] = [low.x - (Math.sin(turn) * long * i) / 20, low.from + (Math.cos(turn) * long * i) / 20];
      expect(x > switches.l && x < switches.r && y > switches.t && y < switches.b).toBe(false);
    }
    // on a screen with no room at either side it is drawn there after all, and the paper still keeps clear
    const narrow = hangClear(low, { ...top, l: 280, r: 540 }, { ...none, never: [switches] });
    expect(narrow.aside).toBe(0);
    expect(cover(boxOf(low, narrow), switches)).toBe(false);
    // up from its pin nothing is in the way: then that is nearer than any side
    expect(hangClear({ ...paper, low: true }, edge, { ...none, never: [switches] })).toEqual({ up: true, step: 0, aside: 0 });
  });

  test("where there is no room for that, clear of the other slips at least", () => {
    const all = box(0, -40, 900, 680); // a window as large as the screen
    const other = box(300, 300, 220, 80);
    const at = hangClear(paper, edge, { ...none, others: [other], own: [all] });
    expect(cover(boxOf(paper, at), other)).toBe(false);
    expect(at.step).toBeLessThan(100);
  });

  test("whatever else there is: never over the switches of your camera and microphone, and on the screen when it can be", () => {
    let seed = 7;
    const r = (from: number, to: number) => from + ((seed = (seed * 48271) % 2147483647) / 2147483647) * (to - from);
    let off = 0;
    for (let i = 0; i < 30_000; i++) {
      const [l, w] = [r(-20, 700), r(34, 310)];
      const p: Paper = { l, w, h: r(24, i % 5 ? 220 : 560), x: l + w * r(0, 1), from: r(-10, 620), low: r(0, 1) > 0.6 };
      const three = r(0, 1) > 0.5;
      const never = [box(r(0, 800), r(0, 590), three ? 150 : 100, 50)];
      const some = (n: number) => Array.from({ length: Math.floor(r(0, n)) }, () => box(r(0, 800), r(-20, 600), r(30, 300), r(20, 300)));
      const at = hangClear(p, edge, { never, others: some(9), own: some(4) });
      const b = boxOf(p, at);
      if (cover(b, never[0]!)) throw new Error(`over the switches: ${JSON.stringify({ p, never, at })}`);
      if (b.t < edge.t - 1 || b.b > edge.b + 1) off += 1;
    }
    // (a slip nearly as high as the screen, with the switches in the middle of it, has nowhere to be seen whole)
    expect(off / 30_000).toBeLessThan(0.12);
  });
});

describe("the paper of a slip", () => {
  const people = ["#ff5a3c", "#2f6fed", "#ffd400", "#11a36a", "#ffffff", "#000000", "#c9a2ff"];

  test("is white by day, dimmer and warmer by night, and dimmer still with a film on", () => {
    expect(paperAt(12, 12, false).paper).toBe("#fffdf8");
    const [noon, dusk, night, film] = [paperAt(12, 12, false), paperAt(19, 19, false), paperAt(23, 23, false), paperAt(12, 12, true)].map((p) => luminance(p.paper)) as [number, number, number, number];
    expect(noon).toBeGreaterThan(dusk);
    expect(dusk).toBeGreaterThan(night);
    expect(night).toBeGreaterThan(film);
    // evening at one of them only: something in between
    const half = luminance(paperAt(12, 23, false).paper);
    expect(half < noon && half > night).toBe(true);
  });

  test("what is on it can be read at any hour, in anybody's colour", () => {
    for (let a = 0; a < 24; a += 0.5)
      for (const [b, film] of [[a, false], [(a + 9.5) % 24, false], [a, true]] as const) {
        const { paper, ink, soft } = paperAt(a, b, film);
        expect(contrast(ink, paper)).toBeGreaterThan(5);
        expect(contrast(soft, paper)).toBeGreaterThanOrEqual(4.5);
        for (const c of people) expect(contrast(inkOf(c, paper), paper)).toBeGreaterThanOrEqual(4.9);
      }
  });
});

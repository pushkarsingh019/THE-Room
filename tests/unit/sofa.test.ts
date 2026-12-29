// Two devices with a line between them: what each of them hears of first is never quite the same, and still both have to
// end up showing the two people in the same places. The real sofa.ts runs on both, with a clock that can be wound on.
import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { CLOSE, TOUCH, type Seen } from "../../src/client/lifelike/seat-place";

const STORE = ["get", "set", "setView", "sitAt", "subscribe"];
const contents = STORE.map((k) => `export const ${k} = (...a) => store.${k}(...a);`).join("\n");
const built = await Bun.build({
  entrypoints: [join(import.meta.dir, "../../src/client/lifelike/sofa.ts")],
  plugins: [
    {
      name: "a store for each",
      setup(b) {
        b.onResolve({ filter: /\/store$/ }, () => ({ path: "store", namespace: "each" }));
        b.onLoad({ filter: /.*/, namespace: "each" }, () => ({ loader: "js", contents }));
      },
    },
  ],
});
const code = (await built.outputs[0]!.text()).replace(/export\s*\{[^}]*\};?/, "return { closerOrBack, lookAfterMyPlace, moveTo };");

class Clock {
  now = 1000;
  private todo: { t: number; id: number; f: () => void }[] = [];
  private n = 0;
  in(ms: number, f: () => void) {
    this.todo.push({ t: this.now + ms, id: ++this.n, f });
    return this.n;
  }
  not(id: number) {
    this.todo = this.todo.filter((e) => e.id !== id);
  }
  wait(ms: number) {
    const end = this.now + ms;
    for (;;) {
      const next = this.todo.filter((e) => e.t <= end).sort((p, q) => p.t - q.t || p.id - q.id)[0];
      if (!next) break;
      this.not(next.id);
      this.now = next.t;
      next.f();
    }
    this.now = end;
  }
}
interface Board {
  x: number;
  y: number;
}
type User = "a" | "b";

class Device {
  s: any;
  private subs: (() => void)[] = [];
  private kept: Map<string, string>;
  does!: { closerOrBack(): void; moveTo(x: number): void; lookAfterMyPlace(): () => void };
  other!: Device;
  private open = true;
  constructor(private clock: Clock, private me: User, private far: number, was?: Device) {
    this.kept = was?.kept ?? new Map();
    const phone = { vw: 390, vh: 844, view: { cx: 800, cy: 400, zoom: 0.5 }, fit: 0.24 };
    this.s = { me, place: null, way: false, peers: {}, cam: false, camHeld: false, rear: false, seat: true, seated: { a: false, b: false }, doc: was ? null : { objects: {} }, focus: null, ...phone };
    const world = {
      store: {
        get: () => this.s,
        set: (p: object) => this.set(p),
        setView: (view: object) => this.set({ view: { ...view } }),
        sitAt: (place: number | null, way = false) => (this.set({ place, way }), this.tell()),
        subscribe: (f: () => void) => (this.subs.push(f), () => {}),
      },
      localStorage: { getItem: (k: string) => this.kept.get(k) ?? null, setItem: (k: string, v: string) => this.kept.set(k, v), removeItem: (k: string) => this.kept.delete(k) },
      performance: { now: () => clock.now },
      setTimeout: (f: () => void, ms = 0) => clock.in(ms, f),
      clearTimeout: (id: number) => clock.not(id),
      requestAnimationFrame: (f: (t: number) => void) => clock.in(16, () => f(clock.now)),
      cancelAnimationFrame: (id: number) => clock.not(id),
      matchMedia: () => ({ matches: false }),
      addEventListener() {},
      document: {},
    };
    this.does = new Function(...Object.keys(world), code)(...Object.values(world));
    this.does.lookAfterMyPlace();
  }
  set(p: object) {
    this.s = { ...this.s, ...p };
    for (const f of [...this.subs]) f();
  }
  private tell() {
    const { cam, seat, place, way } = this.s;
    this.clock.in(this.far + this.other.far, () => this.open && this.other.set({ peers: { [this.me]: { user: this.me, session: this.me, cam, seat, place, way } } }));
  }
  sitDown() {
    this.set({ cam: true });
    this.tell();
  }
  /** Hang the chess board there, or take it down: here at once, and there when they hear of it. */
  board(at: Board | null) {
    const doc = { objects: at ? { o: { id: "o", type: "activity", w: 440, h: 566, ...at } } : {} };
    this.set({ doc });
    this.clock.in(this.far + this.other.far, () => this.other.set({ doc }));
  }
  drag(from: Board, to: Board, ms: number) {
    for (let t = 0; t < ms; t += 16) {
      this.board({ x: from.x + ((to.x - from.x) * t) / ms, y: from.y + ((to.y - from.y) * t) / ms });
      this.clock.wait(16);
    }
    this.board(to);
  }
  /** The page is loaded again: what it knew is gone, except what the device remembers. */
  again() {
    const fresh = new Device(this.clock, this.me, this.far, this);
    this.open = false;
    [fresh.other, this.other.other] = [this.other, fresh];
    this.other.set({ peers: {} });
    fresh.set({ doc: this.other.s.doc });
    this.other.tell();
    this.clock.wait(800);
    fresh.sitDown();
    return fresh;
  }
}

/** Where the two of them are, as each of them sees it; the same on both, or this says so. */
async function shown(ana: Device, ben: Device) {
  const { places } = await import("../../src/client/lifelike/seat-place");
  const [p, q] = [places(ana.s as Seen), places(ben.s as Seen)];
  expect(q).toEqual(p);
  return [p.a, p.b];
}
function two(farAna = 15, farBen = 40) {
  const clock = new Clock();
  const [ana, ben] = [new Device(clock, "a", farAna), new Device(clock, "b", farBen)];
  [ana.other, ben.other] = [ben, ana];
  ana.sitDown();
  ben.sitDown();
  clock.wait(1000);
  return { clock, ana, ben };
}
const LOW = { x: 580, y: 112 };

describe("two devices, one sofa", () => {
  test("they sit close, a board is hung and taken down again, and they are back where they were", async () => {
    const { clock, ana, ben } = two();
    ana.does.closerOrBack();
    ben.does.closerOrBack();
    clock.wait(2000);
    expect(await shown(ana, ben)).toEqual([652, 948]);
    ben.board(LOW);
    clock.wait(3000);
    expect(await shown(ana, ben)).toEqual([230, 526]);
    ana.board(null);
    clock.wait(3000);
    expect(await shown(ana, ben)).toEqual([652, 948]);
  });

  test("whoever drags the board about does not leave the other behind, however fast", async () => {
    for (const [to, ms] of [[{ x: 480, y: 20 }, 400], [{ x: 480, y: 0 }, 800], [{ x: 480, y: 20 }, 1500], [{ x: 440, y: 20 }, 300]] as const)
      for (const who of ["ana", "ben"] as const) {
        const { clock, ana, ben } = two();
        ana.does.closerOrBack();
        ben.does.closerOrBack();
        clock.wait(2000);
        const it = { ana, ben }[who];
        it.board(LOW);
        clock.wait(3000);
        it.drag(LOW, to, ms);
        clock.wait(3000);
        const [a, b] = await shown(ana, ben);
        expect([who, ms, b! - a! >= TOUCH && b! - a! < CLOSE]).toEqual([who, ms, true]);
      }
  });

  test("one of them loads the page again while the board hangs: still beside each other, then and afterwards", async () => {
    for (const who of ["ana", "ben"] as const) {
      let { clock, ana, ben } = two();
      ana.does.closerOrBack();
      ben.does.closerOrBack();
      clock.wait(2000);
      ben.board(LOW);
      clock.wait(3000);
      if (who === "ana") ana = ana.again();
      else ben = ben.again();
      clock.wait(3000);
      expect([who, ...(await shown(ana, ben))]).toEqual([who, 230, 526]);
      ana.board(null);
      clock.wait(3000);
      expect([who, ...(await shown(ana, ben))]).toEqual([who, 652, 948]);
    }
  });

  test("an upright phone looks at where they are now, also when they have to move twice in a moment", async () => {
    for (const wait of [0, 150, 300, 450, 600, 900]) {
      const { clock, ana, ben } = two();
      ana.does.closerOrBack();
      ben.does.closerOrBack();
      clock.wait(2000);
      ben.board(LOW);
      clock.wait(3000);
      ben.drag(LOW, { x: 440, y: 112 }, 300);
      clock.wait(wait);
      ben.drag({ x: 440, y: 112 }, { x: 440, y: 20 }, 200);
      clock.wait(4000);
      const [a, b] = await shown(ana, ben);
      for (const { s } of [ana, ben]) {
        const half = s.vw / s.view.zoom / 2;
        expect([wait, s.view.cx - half <= a! - 100, s.view.cx + half >= b! + 100]).toEqual([wait, true, true]);
      }
    }
  });
});

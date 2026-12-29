// Which events move somebody between the sofa and their window, and which do not; and what is seen of them meanwhile.
import { describe, expect, test } from "bun:test";
import { CANNOT, GONE, HOLD, LOOKS, placeFor, Stay, Trial, type Look } from "../../src/client/lifelike/stay";

/** Somebody's evening on the sofa: so many milliseconds of pictures that show this, a picture every `every`. */
class Evening {
  t = 1000;
  stay = new Stay();
  /** each time they appeared or were gone, and when */
  changes: [boolean, number][] = [];
  painted = 0;
  on(ms: number, look: Look | null, every = 40) {
    for (const end = this.t + ms; this.t < end; ) {
      this.t += every;
      const was = this.stay.there;
      if (look) this.painted += this.stay.picture(look, this.t) ? 1 : 0;
      else this.stay.time(this.t);
      if (this.stay.there !== was) this.changes.push([this.stay.there, this.t]);
    }
    return this;
  }
}
const seated = () => {
  const e = new Evening().on(2000, "whole");
  expect(e.stay.there).toBe(true);
  e.changes = [];
  e.painted = 0;
  return e;
};

describe("the sofa or the window", () => {
  test("it is what they chose, unless this device cannot show it; there is nothing else it goes by", () => {
    expect(placeFor(true, false)).toBe("sofa");
    expect(placeFor(false, false)).toBe("window");
    expect(placeFor(true, true)).toBe("window");
    expect(placeFor.length).toBe(2);
  });
});

describe("whoever is on the sofa", () => {
  test("appears after a few good pictures, on a slow device after a few fewer, and not for one", () => {
    const e = new Evening().on(40 * (LOOKS - 1), "whole");
    expect(e.stay.there).toBe(false);
    expect(e.on(40, "whole").stay.there).toBe(true);
    expect(new Evening().on(400 * 4, "whole", 400).stay.there).toBe(true);
    expect(new Evening().on(400 * 2, "whole", 400).stay.there).toBe(false);
    const flicker = new Evening();
    for (let i = 0; i < 40; i++) flicker.on(120, "whole").on(40, "nobody");
    expect(flicker.changes).toEqual([]);
  });
  test("does not come with half a face, and does not go for one", () => {
    expect(new Evening().on(5000, "partly").stay.there).toBe(false);
    const e = seated().on(60_000, "partly");
    expect(e.changes).toEqual([]);
    expect(e.painted).toBe(1500);
  });
  test("a hiccup is not noticed: the last good picture stands", () => {
    const e = seated();
    for (const pause of [300, 1300, 4000]) e.on(pause, null).on(200, "whole");
    for (let i = 0; i < 20; i++) e.on(GONE - 200, "nobody").on(40, "whole");
    expect(e.changes).toEqual([]);
  });
  test("a device that takes seconds for each picture does not make them come and go", () => {
    expect(seated().on(120_000, "whole", 1500).changes).toEqual([]);
    expect(seated().on(120_000, "whole", 4000).changes).toEqual([]);
  });
  test("nobody sits there like a statue: without pictures they fade after a while, and are back with the next good ones", () => {
    const e = seated();
    const from = e.t;
    e.on(20_000, null).on(1000, "whole");
    expect(e.changes.map(([there]) => there)).toEqual([false, true]);
    expect(e.changes[0]![1] - from).toBeGreaterThan(HOLD);
    expect(e.changes[0]![1] - from).toBeLessThan(HOLD + 100);
    expect(e.changes[1]![1] - from - 20_000).toBeLessThan(500);
  });
  test("when they get up they are gone soon, once, however long it takes them to come back", () => {
    const e = seated();
    const from = e.t;
    e.on(60_000, "nobody").on(1000, "whole");
    expect(e.changes.map(([there]) => there)).toEqual([false, true]);
    expect(e.changes[0]![1] - from).toBeLessThan(GONE + 100);
  });
  test("a phone held the other way: what was painted stands until they are found in the new picture", () => {
    const e = seated();
    e.stay.turn();
    expect(e.stay.picture("whole", (e.t += 40))).toBe(false);
    e.on(1000, "whole");
    expect(e.painted).toBeGreaterThan(10);
    expect(e.changes).toEqual([]);
    // and when they are not found in it, it does not stand for ever
    e.stay.turn();
    e.on(8000, "partly");
    expect(e.changes.map(([there]) => there)).toEqual([false]);
  });
  test("a graphics chip that has lost everything has lost what was painted too, and nobody has moved", () => {
    const e = seated();
    e.stay.empty();
    expect(e.stay.there).toBe(false);
    e.on(1000, "whole");
    expect(e.changes.map(([there]) => there)).toEqual([true]);
  });
  test("a tab in the background: coming back to it, they are still there", () => {
    const e = seated();
    e.t += 600_000;
    e.stay.back(e.t);
    e.on(400, null).on(1000, "whole");
    expect(e.changes).toEqual([]);
  });
});

describe("a device that cannot show the sofa", () => {
  const tries = (trial: Trial, from: number, ms: number) => {
    for (let t = from; t < from + ms; t += 200) if (trial.tries(t)) return t - from;
    return null;
  };
  test("is given up once it has tried for a while, and not before", () => {
    expect(tries(new Trial(), 1000, CANNOT - 1000)).toBeNull();
    expect(tries(new Trial(), 1000, 10 * CANNOT)).toBe(CANNOT + 200);
  });
  test("a chip that is back in time, again and again, is never given up; nor does time count in which nobody tries", () => {
    const trial = new Trial();
    for (let i = 0; i < 20; i++) {
      expect(tries(trial, i * 40_000, CANNOT - 5000)).toBeNull();
      trial.fine();
    }
    const idle = new Trial();
    for (let i = 0; i < 20; i++) expect(tries(idle, i * 60_000, 2000)).toBeNull();
  });
});

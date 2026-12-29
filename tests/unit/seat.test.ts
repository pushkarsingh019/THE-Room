// Who may sit at the table, going by their outline alone; how a body goes on where the picture cuts it off; and where
// each of them sits along the sofa.
import { beforeEach, describe, expect, test } from "bun:test";
import { cameraOn } from "../../src/client/came-on";
import { Beside } from "../../src/client/lifelike/cut/beside";
import { beyondOf, steadier } from "../../src/client/lifelike/cut/beyond";
import { Again } from "../../src/client/lifelike/cut/again";
import { Pace } from "../../src/client/lifelike/cut/pace";
import { shapeOf, Steady, wholeOf } from "../../src/client/lifelike/cut/person";
import { Stir } from "../../src/client/lifelike/cut/stir";
import { tidy } from "../../src/client/lifelike/cut/tidy";
import { Scoot } from "../../src/client/lifelike/scoot";
import { canCloser, halfWay, makeWay, mayGo, movedCloser, places, rememberedPlace, rememberPlace, settled, SOFA, TOUCH, wayDown, middleOf, wordsAt, type Seen } from "../../src/client/lifelike/seat-place";

const N = 256;
/** A drawn outline: a head, a neck and shoulders, as parts of the picture. */
function person({ x = 0.5, top = 0.2, head = 0.2, shoulders = 0.6, hair = false } = {}) {
  const m = new Uint8Array(N * N);
  const fill = (inside: (x: number, y: number) => boolean) => {
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if (inside((i + 0.5) / N, (j + 0.5) / N)) m[j * N + i] = 255;
  };
  const cy = top + head * 0.65;
  if (head) fill((a, b) => ((a - x) / (head / 2)) ** 2 + ((b - cy) / (head * 0.65)) ** 2 < 1);
  if (hair) fill((a, b) => Math.abs(a - x) < head / 2 && b > cy && b < cy + head * 1.2);
  if (shoulders) {
    fill((a, b) => Math.abs(a - x) < head * 0.28 && b > cy);
    fill((a, b) => Math.abs(a - x) < shoulders / 2 && b > cy + head * 1.1);
  }
  return m;
}

describe("sitting at the table", () => {
  test("someone in front of a camera is found: the top of their head, its middle and its width", () => {
    const s = shapeOf(person({ x: 0.4, top: 0.15, head: 0.22 }), N)!;
    expect(s.top).toBeCloseTo(0.15, 1);
    expect(s.x).toBeCloseTo(0.4, 1);
    expect(Math.abs(s.width - 0.22)).toBeLessThan(0.03);
  });
  test("long hair that hides the neck does not make the head as wide as the shoulders", () => {
    const s = shapeOf(person({ hair: true, head: 0.24 }), N)!;
    expect(s.width).toBeGreaterThan(0.12);
    expect(s.width).toBeLessThan(0.3);
  });
  test("a hand that is waved above the head, or held beside it, is not taken for a head", () => {
    const calm = shapeOf(person(), N)!;
    const wave = person();
    // an arm from the shoulder up past the head, and a hand at the end of it
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((x / N > 0.68 && x / N < 0.76 && y / N > 0.08) || ((x / N - 0.72) / 0.07) ** 2 + ((y / N - 0.12) / 0.09) ** 2 < 1) wave[y * N + x] = 255;
    const s = shapeOf(wave, N, N, calm)!;
    expect(s.top).toBeCloseTo(calm.top, 1);
    expect(s.x).toBeCloseTo(calm.x, 1);
    expect(s.width).toBeCloseTo(calm.width, 1);
    const cheek = person();
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (((x / N - 0.62) / 0.08) ** 2 + ((y / N - 0.36) / 0.1) ** 2 < 1) cheek[y * N + x] = 255;
    expect(Math.abs(shapeOf(cheek, N, N, calm)!.width - calm.width)).toBeLessThan(0.05);
  });
  test("whoever leans out of their picture stays as large as they were, and is known by where their head would be", () => {
    const calm = shapeOf(person(), N)!;
    let was = calm;
    let x = 0.5;
    for (let lean = 0.5; lean > 0.03; lean -= 0.02) {
      const s = wholeOf(shapeOf(person({ x: lean }), N, N, was)!, calm, 1)!;
      expect(Math.abs(s.width - calm.width)).toBeLessThan(0.025);
      expect(Math.abs(s.x - lean)).toBeLessThan(0.025);
      expect(s.x).toBeLessThanOrEqual(x + 0.004);
      [was, x] = [s, s.x];
    }
    // the head is out, and a shoulder is all there is
    const shoulder = shapeOf(person({ x: -0.12, shoulders: 0.7 }), N);
    expect(shoulder && wholeOf(shoulder, calm, 1)).toBeNull();
  });
  test("a head without shoulders does not sit down: it would float", () => {
    expect(shapeOf(person({ shoulders: 0 }), N)).toBeNull();
  });
  test("an empty room, and a speck, are nobody", () => {
    expect(shapeOf(new Uint8Array(N * N), N)).toBeNull();
    const speck = new Uint8Array(N * N);
    speck[N * 40 + 100] = 255;
    expect(shapeOf(speck, N)).toBeNull();
  });
  test("small movements do not move the seat, and a real one is followed", () => {
    const s = new Steady(0.02, 1);
    s.step(0.5, 0.04);
    expect(s.step(0.515, 0.04)).toBe(0.5);
    let v = 0;
    for (let i = 0; i < 200; i++) v = s.step(0.7, 0.04);
    expect(v).toBeCloseTo(0.68, 2);
  });
});

describe("a clean outline", () => {
  test("crumbs and pinholes go; a hand in the air and the gap under an arm stay", () => {
    const m = person();
    const spot = (x: number, y: number, r: number, v: number) => {
      for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) if ((i / N - x) ** 2 + (j / N - y) ** 2 < r * r) m[j * N + i] = v;
    };
    const at = (x: number, y: number) => m[Math.round(y * N) * N + Math.round(x * N)]!;
    spot(0.1, 0.1, 0.02, 255); // a lamp
    spot(0.5, 0.8, 0.015, 0); // a button
    spot(0.04, 0.5, 0.07, 255); // a hand that comes in from the side
    spot(0.87, 0.3, 0.05, 255); // a lamp shade
    spot(0.35, 0.85, 0.06, 0); // under the arm
    tidy(m, N, N);
    expect([at(0.1, 0.1), at(0.5, 0.8), at(0.05, 0.5), at(0.87, 0.3), at(0.35, 0.85)]).toEqual([0, 255, 255, 0, 0]);
  });

  test("a chair that was told apart from them does not come back when they lean against it", () => {
    const [chair, shirt, wall] = [90, 200, 40];
    const isChair = (x: number, y: number) => x > 0.02 && x < 0.3 && y > 0.6;
    const view = (body: Uint8Array) => {
      const px = new Uint8ClampedArray(N * N * 4);
      for (let j = 0; j < N * N; j++) px.fill(body[j] ? shirt : isChair((j % N) / N, Math.floor(j / N) / N) ? chair : wall, j * 4, j * 4 + 4);
      return px;
    };
    const beside = new Beside(N, N);
    const [apart, against] = [person({ shoulders: 0.3 }), person({ x: 0.42, shoulders: 0.4 })];
    const places = Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => isChair((j % N) / N, Math.floor(j / N) / N));
    beside.takeOut(apart.slice(), view(apart), 0);
    beside.remember(places, view(apart), 0);
    // now they touch, and the model takes the two for one
    const m = against.slice();
    for (const j of places) m[j] = 255;
    beside.takeOut(m, view(against), 100);
    const at = (x: number, y: number) => m[Math.round(y * N) * N + Math.round(x * N)];
    expect([at(0.1, 0.8), at(0.2, 0.7), at(0.26, 0.9), at(0.42, 0.8), at(0.42, 0.33)]).toEqual([0, 255 * +!!against[Math.round(0.7 * N) * N + Math.round(0.2 * N)]!, 255 * +!!against[Math.round(0.9 * N) * N + Math.round(0.26 * N)]!, 255, 255]);
    // long afterwards it is forgotten, for somebody may have carried it off
    const later = against.slice();
    for (const j of places) later[j] = 255;
    beside.takeOut(later, view(against), 60_000);
    expect(later[Math.round(0.8 * N) * N + Math.round(0.1 * N)]).toBe(255);
  });

  test("what stands beside them is still known when the picture gets a little smaller, and not when it shows something else", () => {
    const beside = new Beside(448, 256);
    const view = (w: number, h: number) => {
      const px = new Uint8ClampedArray(w * h * 4);
      for (let j = 0; j < w * h; j++) px.fill((j % w) / w < 0.3 ? 90 : 200, j * 4, j * 4 + 4);
      return px;
    };
    const left = (w: number, h: number) => Int32Array.from({ length: w * h }, (_, j) => j).filter((j) => (j % w) / w < 0.3);
    beside.takeOut(new Uint8Array(448 * 256), view(448, 256), 0);
    beside.remember(left(448, 256), view(448, 256), 0);
    const remains = (w: number, h: number) => {
      const m = new Uint8Array(w * h).fill(255);
      beside.sized(w, h).takeOut(m, view(w, h), 100);
      return [m[Math.floor(h / 2) * w + Math.floor(w * 0.15)], m[Math.floor(h / 2) * w + Math.floor(w * 0.6)]];
    };
    expect(remains(320, 192)).toEqual([0, 255]);
    expect(remains(256, 448)).toEqual([255, 255]);
  });

  test("beside them, a hand that has moved stays, and a chair that has not goes", () => {
    const chair = (x: number, y: number) => x < 0.14 && y > 0.6;
    const hand = (x: number, y: number) => x > 0.86 && y > 0.6;
    const stir = new Stir(N, N);
    const whole = person({ shoulders: 0.5 });
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (chair(x / N, y / N) || hand(x / N, y / N)) whole[y * N + x] = 255;
    let m = whole;
    const at = (x: number, y: number) => m[Math.round(y * N) * N + Math.round(x * N)];
    // a camera's picture, a little noisy all over, in which only the hand moves; and then holds still for a second
    for (let t = 0; t < 40; t++) {
      const p = new Uint8ClampedArray(N * N * 4);
      for (let i = 0; i < N * N; i++) p.fill(120 + ((i * 7 + t) % 5) + (hand((i % N) / N, Math.floor(i / N) / N) && t < 14 && t % 2 ? 60 : 0), i * 4, i * 4 + 4);
      stir.see(p, 0.04);
      m = whole.slice();
      tidy(m, N, N, (places) => stir.what(places) === "theirs");
      stir.settle(m);
      // (told as soon as anything can be told: nobody is shown before that, see Seats.tsx)
      if (t === 9) expect(at(0.07, 0.8)).toBe(0);
    }
    expect([at(0.07, 0.8), at(0.5, 0.8), at(0.93, 0.8)]).toEqual([0, 255, 255]);
    // and where nobody was, it is left out at once
    const lamp = person({ shoulders: 0.5 });
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (x < 0.14 * N && y < 0.4 * N) lamp[y * N + x] = 255;
    m = lamp;
    tidy(m, N, N, (places) => stir.what(places) === "theirs");
    expect(at(0.07, 0.2)).toBe(0);
  });

  test("an arm held still that comes loose for a moment is still their arm, and a chair that comes and goes is a chair", () => {
    const stir = new Stir(N, N);
    const p = new Uint8ClampedArray(N * N * 4).fill(120);
    const places = Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => j % N < 0.14 * N && j > 0.6 * N * N);
    const [without, along] = [new Uint8Array(N * N), new Uint8Array(N * N)];
    for (const j of places) along[j] = 255;
    // one picture, in which they hang together with the body, or are apart from it
    const next = (loose: boolean) => {
      stir.see(p, 0.04);
      const what = loose ? stir.what(places) : "theirs";
      stir.settle(what === "theirs" ? along : without);
      return what;
    };
    for (let t = 0; t < 100; t++) next(false);
    expect(Array.from({ length: 5 }, () => next(true))).toEqual(Array(5).fill("theirs"));
    for (let t = 0; t < 50; t++) next(false);
    expect(Array.from({ length: 60 }, () => next(true)).at(-1)).toBe("thing");
    // now it is known to come and go, and gets no such patience again
    for (let t = 0; t < 10; t++) next(false);
    expect(next(true)).toBe("thing");
  });

  test("an arm that comes loose just after they sat down, or when the line was held up, is not taken for a thing", () => {
    const p = new Uint8ClampedArray(N * N * 4).fill(120);
    const places = Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => j % N < 0.14 * N && j > 0.6 * N * N);
    const along = new Uint8Array(N * N);
    for (const j of places) along[j] = 255;
    for (const [pictures, gap] of [[10, 0.04], [20, 0.04], [100, 0.6], [100, 1.4]] as const) {
      const stir = new Stir(N, N);
      for (let t = 0; t < pictures; t++) {
        stir.see(p, 0.04);
        stir.settle(along);
      }
      stir.see(p, gap);
      expect(stir.what(places)).toBe("theirs");
    }
  });

  test("a chair they have leaned over and left again is not a hand that has moved", () => {
    const [chair, shirt, wall] = [50, 130, 90];
    const stir = new Stir(N, N);
    const isChair = (x: number, y: number) => x < 0.3 && y > 0.5;
    const places = Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => isChair((j % N) / N, Math.floor(j / N) / N));
    // how far to the left their shoulder reaches
    const next = (edge: number) => {
      const px = new Uint8ClampedArray(N * N * 4);
      const body = new Uint8Array(N * N);
      for (let j = 0; j < N * N; j++) {
        const [x, y] = [(j % N) / N, Math.floor(j / N) / N];
        if (x > edge && x < 0.8 && y > 0.4) body[j] = 255;
        px.fill(body[j] ? shirt : isChair(x, y) ? chair : wall, j * 4, j * 4 + 4);
      }
      stir.see(px, 0.04);
      const what = edge > 0.3 ? stir.what(places) : null;
      stir.settle(body);
      return what;
    };
    for (let t = 0; t < 40; t++) next(0.4);
    for (let t = 0; t < 13; t++) next(0.4 - t * 0.03);
    for (let t = 0; t < 50; t++) next(0);
    for (let t = 0; t < 13; t++) next(t * 0.03);
    // it goes after a moment, and not after a quarter of a minute
    const after = Array.from({ length: 90 }, () => next(0.4));
    expect(after.findIndex((w) => w !== "theirs") * 0.04).toBeLessThan(2.5);
    expect(after.at(-1)).toBe("thing");
  });
  test("the same when they leave it slowly", () => {
    const [chair, shirt, wall] = [50, 130, 90];
    const stir = new Stir(N, N);
    const places = Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => j % N < 0.3 * N && j > 0.5 * N * N);
    const next = (edge: number) => {
      const px = new Uint8ClampedArray(N * N * 4);
      const body = new Uint8Array(N * N);
      for (let j = 0; j < N * N; j++) {
        const [x, y] = [(j % N) / N, Math.floor(j / N) / N];
        if (x > edge && x < 0.8 && y > 0.4) body[j] = 255;
        px.fill(body[j] ? shirt : x < 0.3 && y > 0.5 ? chair : wall, j * 4, j * 4 + 4);
      }
      stir.see(px, 0.04);
      const what = edge > 0.3 ? stir.what(places) : null;
      stir.settle(body);
      return what;
    };
    for (let t = 0; t < 40; t++) next(0.4);
    for (let t = 0; t <= 20; t++) next(0.4 - t * 0.02);
    for (let t = 0; t <= 100; t++) next(t * 0.004);
    expect(Array.from({ length: 90 }, () => next(0.4)).findIndex((w) => w === "thing") * 0.04).toBeLessThan(3);
  });

  test("a hand that has been raised and is held up stays, however loosely it hangs together with the arm", () => {
    const [skin, wall] = [170, 60];
    const isHand = (x: number, y: number, up: number) => Math.abs(x - 0.84) < 0.06 && y > up && y < up + 0.24;
    const body = person({ shoulders: 0.5 });
    // raised in half a second, and then held still; when it is loose there is a gap at the cuff
    const seen = (loose: (t: number) => boolean) => {
      const [stir, beside] = [new Stir(N, N), new Beside(N, N)];
      const gone: number[] = [];
      for (let k = 0; k < 140; k++) {
        const t = k * 0.04 - 0.5;
        const up = t < 0 ? 1.1 : Math.max(0.3, 1.1 - 1.6 * t);
        const px = new Uint8ClampedArray(N * N * 4);
        const mask = body.slice();
        for (let j = 0; j < N * N; j++) {
          const [x, y] = [(j % N) / N, Math.floor(j / N) / N];
          const hand = isHand(x, y, up);
          const arm = !hand && Math.abs(x - 0.84) < 0.04 && y > up + 0.24;
          const across = y > 0.9 && x > 0.5 && x < 0.88;
          if (hand || ((arm || across) && !(loose(t) && y > up + 0.24 && y < up + 0.3))) mask[j] = 255;
          px.fill((hand ? skin : arm || body[j] ? 120 : wall) + ((j * 7 + k) % 5), j * 4, j * 4 + 4);
        }
        stir.see(px, 0.04);
        beside.takeOut(mask, px, k * 40);
        tidy(mask, N, N, (places) => {
          const what = stir.what(places);
          if (what === "thing") beside.remember(places, px, k * 40);
          return what === "theirs";
        });
        stir.settle(mask);
        if (t > 0.6 && !mask[Math.round(0.42 * N) * N + Math.round(0.84 * N)]) gone.push(t);
      }
      return gone;
    };
    expect(seen((t) => t > 1.5 && t < 1.8)).toEqual([]);
    expect(seen((t) => Math.round(t * 25) % 10 === 0)).toEqual([]);
    expect(seen((t) => t > 1)).toEqual([]);
  });

  test("what has only just come there is not remembered as standing there, unless it stays; a chair is at once", () => {
    const beside = new Beside(N, N);
    const places = Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => j % N < 0.2 * N && j > 0.5 * N * N);
    const view = (there: number) => {
      const px = new Uint8ClampedArray(N * N * 4).fill(60);
      for (const j of places) px.fill(there, j * 4, j * 4 + 4);
      return px;
    };
    const kept = (there: number, at: number) => {
      const m = new Uint8Array(N * N).fill(255);
      beside.takeOut(m, view(there), at);
      return m[places[places.length >> 1]!]! > 0;
    };
    beside.takeOut(new Uint8Array(N * N), view(60), 0);
    beside.remember(places, view(180), 1000);
    beside.remember(places, view(180), 3000);
    expect(kept(180, 3100)).toBe(true);
    for (let at = 4000; at <= 24_000; at += 1000) beside.remember(places, view(180), at);
    expect(kept(180, 24_100)).toBe(false);
  });

  test("a bag that was carried off is forgotten, although the chair on the other side is still there", () => {
    const beside = new Beside(N, N);
    const at = (from: number, to: number) => Int32Array.from({ length: N * N }, (_, j) => j).filter((j) => j % N >= from * N && j % N < to * N && j > 0.5 * N * N);
    const [chair, bag] = [at(0, 0.2), at(0.8, 1)];
    const view = (right: number) => {
      const px = new Uint8ClampedArray(N * N * 4).fill(200);
      for (const j of chair) px.fill(90, j * 4, j * 4 + 4);
      for (const j of bag) px.fill(right, j * 4, j * 4 + 4);
      return px;
    };
    beside.remember(chair, view(50), 0);
    beside.remember(bag, view(50), 0);
    const mask = (...of: Int32Array[]) => {
      const m = new Uint8Array(N * N);
      for (const places of of) for (const j of places) m[j] = 255;
      return m;
    };
    // the bag is gone, and the wall there is seen
    for (let t = 100; t < 60_000; t += 500) beside.takeOut(mask(chair), view(205), t);
    // now they lean over there, in a shirt as pale as the wall
    const m = mask(chair, bag);
    beside.takeOut(m, view(208), 60_100);
    expect([m[chair[100]!], m[bag[100]!]]).toEqual([0, 255]);
  });
});

describe("a body that leaves the picture", () => {
  const see = (o: Parameters<typeof person>[0]) => {
    const m = person(o);
    return beyondOf(m, N, N, 1, shapeOf(m, N)!);
  };
  test("the arm goes on as far as it would for a head that size, whichever side is cut off", () => {
    // the head is near the left of the picture: more is missing there
    const { left, right } = see({ x: 0.2, head: 0.24, shoulders: 1.4 });
    expect(left.reach).toBeGreaterThan(right.reach);
    expect(0.2 + left.reach).toBeCloseTo(0.24 * 1.42, 1);
    // and a shoulder that only just touches the edge still rounds off, and does not end there
    expect(right.reach).toBeGreaterThan(0.05);
  });
  test("an elbow that is out ends round, and only what reaches down to the table is carried on as an arm", () => {
    const m = person({ shoulders: 0.5 });
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (x / N < 0.3 && y / N > 0.62 && y / N < 0.74) m[y * N + x] = 255;
    const b = beyondOf(m, N, N, 1, shapeOf(m, N)!);
    expect(b.left.from).toBeGreaterThan(1);
    expect(b.right.from).toBeGreaterThan(1);
    expect(b.arms[0].length).toBe(1);
    expect(b.arms[0][0]!.at).toBeCloseTo(0.68, 1);
    expect(b.arms[0][0]!.rise).toBeLessThan(0.12);
    expect(b.arms[1]).toEqual([]);
  });
  test("leaning back out of the top of the picture, a head does not keep its old crown on", () => {
    const b = beyondOf(person(), N, N, 1, shapeOf(person(), N)!);
    const top = (half: number, rise: number) => ({ ...b, tops: [{ at: 0.5, half, rise, hair: 0 }] });
    const next = steadier(top(0.2, 0.12), top(0.05, 0.005), 1 / 25);
    expect(next.tops[0]!.rise).toBeLessThan(0.012);
    expect(next.tops[0]!.half).toBe(0.05);
  });
  test("a hand that comes up in the corner is a hand, and not a shoulder", () => {
    const m = person({ shoulders: 0.5 });
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (x / N < 0.12 && y / N > 0.7) m[y * N + x] = 255;
    const b = beyondOf(m, N, N, 1, shapeOf(m, N)!);
    expect(b.left.from).toBeGreaterThan(1);
    expect(b.arms[0].length).toBe(1);
    // and one arm that hangs beside the body is part of it
    const n = person({ shoulders: 0.8 });
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (y / N > 0.62 && (x / N < 0.08 || (x / N > 0.1 && x / N < 0.12))) n[y * N + x] = 255;
    expect(beyondOf(n, N, N, 1, shapeOf(n, N)!).left.from).toBeCloseTo(0.62, 1);
  });
  test("a head that is partly out at a side is closed as a head, not carried on as a shoulder", () => {
    const m = person({ x: 0.06 });
    const b = beyondOf(m, N, N, 1, shapeOf(m, N)!);
    expect(b.head).not.toBeNull();
    expect(b.left.from).toBeGreaterThan(0.4);
    expect(see({ x: 0.5 }).head).toBeNull();
  });
  test("a shoulder that slopes goes on at that slope", () => {
    const m = person({ shoulders: 0 });
    const slope = 0.5;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (y / N > 0.6 + Math.abs(x / N - 0.5) * slope) m[y * N + x] = 255;
    const { left, right } = beyondOf(m, N, N, 1, shapeOf(m, N)!);
    expect(left.slope).toBeCloseTo(slope, 1);
    expect(right.slope).toBeCloseTo(slope, 1);
  });
  test("a head cut off at the top is closed as a head, and one that is whole is left alone", () => {
    expect(see({ top: 0.15 }).tops).toEqual([]);
    const cut = see({ top: -0.06, head: 0.3 });
    expect(cut.tops.length).toBe(1);
    expect(cut.tops[0]!.at).toBeCloseTo(0.5, 1);
    expect(cut.tops[0]!.rise).toBeGreaterThan(0.02);
    expect(cut.tops[0]!.rise).toBeLessThan(0.16);
  });
  test("a hand held up at the side, with the forearm outside the picture, gets an arm; one that hangs together with them does not", () => {
    const hand = (joined: boolean, raised = false) => {
      const m = person({ shoulders: 1.4, head: 0.24 });
      const put = (l: number, r: number, t: number, b: number, what = 255) => {
        for (let y = Math.round(t * N); y < b * N; y++) for (let x = Math.round(l * N); x < r * N; x++) m[y * N + x] = what;
      };
      if (raised) put(0, 0.08, 0.95, 1, 0);
      put(0, 0.14, 0.12, 0.24);
      if (joined) put(0.08, 0.14, 0.24, 0.7);
      return beyondOf(m, N, N, 1, shapeOf(m, N)!);
    };
    const [left, right] = hand(false).bends;
    expect(right).toBeNull();
    expect(left!.at).toBeCloseTo(0.18, 1);
    // the elbow is below the hand, and out there, but by less than a head
    expect(left!.to).toBeGreaterThan(left!.at + 0.1);
    expect(left!.out).toBeGreaterThan(0.05);
    expect(left!.out + left!.wide).toBeLessThan(0.24);
    expect(hand(true).bends).toEqual([null, null]);
    // the same when the arm is raised so high that a little of the wall shows under it, in the corner
    expect(hand(false, true).left.from).toBeGreaterThan(1);
    expect(hand(false, true).bends[0]!.from).toBeCloseTo(left!.from, 1);
    expect(hand(true, true).bends).toEqual([null, null]);
    // it grows out of the hand, and goes back into it; and without the hand it is gone
    const grown = [...Array(5)].reduce((b) => steadier(b, hand(false), 0.04), steadier(hand(true), hand(false), 0.04));
    expect(steadier(hand(true), hand(false), 0.04).bends[0]!.grown).toBeLessThan(0.5);
    expect(grown.bends[0]!.grown).toBeGreaterThan(0.8);
    expect(steadier(grown, hand(true), 0.04).bends[0]!.grown).toBeLessThan(grown.bends[0]!.grown);
    expect(steadier(grown, see({ shoulders: 1.4, head: 0.24 }), 0.04).bends[0]).toBeNull();
  });
  test("what the graphics chip has let go of is tried again soon, then less and less often, and never not at all", () => {
    const again = new Again();
    let [now, tries] = [0, 0];
    const pauses: number[] = [];
    // Chrome gives a page nothing for two minutes, after the chip had to be started again
    while (now < 120_000) {
      pauses.push(again.failed(now));
      expect(again.rests(now)).toBe(pauses.at(-1)!);
      now += pauses.at(-1)!;
      expect(again.rests(now)).toBe(0);
      tries++;
    }
    expect(pauses[0]).toBeLessThan(3000);
    expect(tries).toBeLessThan(8);
    expect(now).toBeLessThan(190_000);
    for (let i = 0; i < 20; i++) expect(again.failed(now)).toBeLessThanOrEqual(60_000);
    // a moment in which it works is not enough: nobody should come and go all evening
    again.works(now + 61_000);
    expect(again.failed(now + 70_000)).toBe(60_000);
    again.works(now + 10 * 60_000);
    expect(again.failed(now + 10 * 60_000)).toBe(pauses[0]!);
    // somebody presses the button: then at once
    again.forgive();
    expect(again.rests(now + 10 * 60_000)).toBe(0);
  });
  // (the sizes the finder works with, see cut/size.ts; lengths in picture heights, from the left)
  const drawn = (mw: number, mh: number, parts: (x: number, y: number) => number) => {
    const m = new Uint8Array(mw * mh);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) m[y * mw + x] = parts((x + 0.5) / mh, (y + 0.5) / mh);
    return m;
  };
  const inOval = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1;
  const flip = (m: Uint8Array, mw: number) => m.map((_, i) => m[i - (i % mw) + mw - 1 - (i % mw)]!);
  for (const [mw, mh] of [[448, 256], [320, 192], [320, 256]] as const)
    test(`only a raised hand gets an arm, wherever somebody sits in their picture (${mw} by ${mh})`, () => {
      for (let cx = 0.1; cx < 0.5; cx += 0.0025) {
        const m = drawn(mw, mh, (x, y) => (inOval(x, y, cx, 0.45, 0.16, 0.21) || (Math.abs(x - cx) < 0.07 && y > 0.45) || inOval(x, y, cx, 1.02, 0.42, 0.3) ? 255 : 0));
        for (const k of [m, flip(m, mw)]) expect(beyondOf(k, mw, mh, mw / mh, shapeOf(k, mw, mh)!).bends).toEqual([null, null]);
      }
    });
  test("a waving hand has the same arm from one picture to the next", () => {
    const [mw, mh, cx] = [448, 256, 0.85];
    // a fist on a slanted forearm that leaves the picture at the left, some of the way in and out again
    const at = (reach: number, blur = 255) =>
      drawn(mw, mh, (x, y) => {
        if (inOval(x, y, cx, 0.45, 0.16, 0.21) || (Math.abs(x - cx) < 0.07 && y > 0.45) || inOval(x, y, cx - 0.2, 1.1, 0.8, 0.42)) return 255;
        if (inOval(x, y, reach, 0.3, 0.09, 0.1)) return 255;
        const down = 0.3 + (reach - x) * 1.1;
        return x < reach && Math.abs(y - down) < 0.07 ? (x < 0.03 ? blur : 255) : 0;
      });
    const look = (m: Uint8Array) => beyondOf(m, mw, mh, mw / mh, shapeOf(m, mw, mh)!);
    let was: ReturnType<typeof look> | null = null;
    for (let t = 0; t < 40; t++) {
      const now = steadier(was, look(at(0.15 + 0.045 * Math.sin(t / 4), t % 7 === 3 ? 60 : 255)), 0.04);
      const [p, q] = [was?.bends[0], now.bends[0]];
      if (t > 0) expect(q).not.toBeNull();
      if (p && q) {
        expect(Math.abs(q.at - p.at)).toBeLessThan(0.06);
        expect(Math.abs(q.half - p.half)).toBeLessThan(0.03);
      }
      expect(q?.half ?? 0).toBeLessThan(0.1);
      was = now;
    }
    // when it is seen to hang together with them after all, it draws back and is not gone at once
    const m = at(0.15);
    for (let y = Math.round(0.4 * mh); y < 0.95 * mh; y++) for (let x = Math.round(0.06 * mh); x < 0.12 * mh; x++) m[y * mw + x] = 255;
    expect(look(m).bends[0]).toBeNull();
    const next = steadier(was, look(m), 0.04).bends[0]!;
    expect(next.at).toBe(was!.bends[0]!.at);
    expect(next.grown).toBeLessThan(0.7);
    expect(next.grown).toBeGreaterThan(0.3);
    // a hand that is all in the picture, with some wall beside it, has its arm in the picture as well
    const free = drawn(mw, mh, (x, y) => (inOval(x, y, cx, 0.45, 0.16, 0.21) || (Math.abs(x - cx) < 0.07 && y > 0.45) || inOval(x, y, cx - 0.2, 1.1, 0.8, 0.42) || inOval(x, y, 0.13, 0.35, 0.11, 0.12) ? 255 : 0));
    expect(look(free).bends).toEqual([null, null]);
  });
  test("what goes on past the edge does not shake when the outline does", () => {
    const [p, q] = [see({ x: 0.12 }), see({ x: 0.2 })];
    const next = steadier(p, q, 0.04);
    expect(Math.abs(next.left.reach - p.left.reach)).toBeLessThan(Math.abs(q.left.reach - p.left.reach) * 0.3);
    expect(steadier(null, q, 0.04)).toEqual(q);
  });
});

describe("a device that cannot keep up", () => {
  /** So many seconds of pictures that take so long each. What it says, and after how many seconds. It can ease twice. */
  const watch = (parts: [seconds: number, ms: number][], eases = 2, pace = new Pace()) => {
    const said: string[] = [];
    let now = 1000;
    for (const [seconds, ms] of parts)
      for (const end = now + seconds * 1000; now < end; now += Math.max(20, ms / 2)) {
        const what = pace.took(ms, now - ms, now, 0, eases);
        if (what === "easier") eases--;
        if (what) said.push(`${what} ${Math.round((now - 1000) / 1000)}`);
      }
    return said;
  };
  test("one that is quick stays as it is, also when a film holds it up for a moment", () => {
    expect(watch([[60, 35]])).toEqual([]);
    expect(watch([[20, 35], [2, 300], [40, 35]], 0)).toEqual([]);
    expect(watch([[1.5, 280], [60, 35]], 0)).toEqual([]);
    expect(watch([[60, 35], [2, 300], [60, 35]])).toEqual([]);
    expect(watch([[1.5, 280], [60, 35]])).toEqual([]);
  });
  test("one that is slow gets less detail, down to the least, and is never sent away for it", () => {
    expect(watch([[60, 90]])).toEqual(["easier 4"]);
    // (the least shows some of the wall round a head: only for one that would stutter otherwise)
    expect(watch([[600, 90]], 1)).toEqual([]);
    expect(watch([[60, 200]], 1)).toEqual(["easier 4"]);
    expect(watch([[600, 280]]).map((w) => w.split(" ")[0]!)).toEqual(["easier", "easier"]);
    expect(watch([[600, 280]], 0)).toEqual([]);
  });
  test("one that can do no more than a few stills is told so, early and once", () => {
    const said = watch([[600, 900]]);
    expect(said.map((w) => w.split(" ")[0]!)).toEqual(["easier", "easier", "cannot"]);
    expect(Number(said[2]!.split(" ")[1])).toBeLessThan(25);
  });
  test("one that has kept up stays with it, however busy it gets later; only somebody new is a new question", () => {
    const pace = new Pace();
    expect(watch([[60, 35], [600, 900]], 0, pace)).toEqual([]);
    pace.anew(0);
    expect(watch([[30, 900]], 0, pace)[0]).toStartWith("cannot");
  });
  test("getting ready does not count", () => {
    const pace = new Pace();
    for (let t = 0; t < 20_000; t += 200) expect(pace.took(280, t, t + 280, 30_000, 2)).toBeNull();
  });
});

describe("along the sofa", () => {
  /** What Ana's device knows. `a` and `b`: where each chose to sit, null for their usual place, undefined when not at the table. */
  const seen = (a: number | null | undefined, b: number | null | undefined, on: { x: number; y: number; w: number; h: number } | null = null): Seen =>
    ({
      me: "a",
      cam: a !== undefined,
      camHeld: false,
      rear: false,
      seat: true,
      place: a ?? null,
      peers: b === undefined ? {} : { s1: { session: "s1", user: "b", cam: true, seat: true, place: b } },
      doc: { objects: on ? { film: { id: "film", type: "activity", boxed: null, ...on } } : {} },
    }) as unknown as Seen;
  /** The same moment on Ben's device. */
  const fromHis = (a: number | null, b: number | null) => ({ ...seen(b, undefined), me: "b", place: b, cam: true, peers: { s2: { session: "s2", user: "a", cam: true, seat: true, place: a } } }) as unknown as Seen;
  const FILM = { x: 480, y: 112, w: 640, h: 398 };

  test("both screens show the same places", () => {
    for (const [a, b] of [[null, null], [652, null], [700, 1000], [800, 820]] as const) expect(places(seen(a, b))).toEqual(places(fromHis(a, b)));
  });
  test("somebody on two devices sits where the one sits whose camera came on last, for that is the face that is seen", () => {
    const on = (session: string, place: number | null) => ({ session, user: "a", cam: true, seat: true, place });
    const his = { ...seen(null, null), me: "b", cam: false, peers: { laptop: on("laptop", 652), phone: on("phone", null) } } as unknown as Seen;
    cameraOn("phone");
    cameraOn("laptop");
    expect(places(his).a).toBe(652);
    cameraOn("phone");
    expect(places(his).a).toBe(530);
  });
  test("each going half way, they sit shoulder to shoulder in the middle", () => {
    const [a, b] = [halfWay(seen(null, null)), halfWay(fromHis(null, null))];
    expect((a + b) / 2).toBe(800);
    expect(b - a).toBe(TOUCH);
    expect(places(seen(a, b))).toEqual({ a, b });
    expect(movedCloser(seen(a, b))).toBe(true);
    expect(movedCloser(seen(null, b))).toBe(false);
  });
  test("nobody can push the other along, or climb over them", () => {
    const before = places(seen(null, 900)).b;
    const to = mayGo(seen(null, 900), 1300);
    expect(to).toBe(900 - TOUCH);
    expect(places(seen(to, 900)).b).toBe(before);
    expect(mayGo(seen(null, 900), -500)).toBe(SOFA[0]);
  });
  test("sitting down again finds a place beside them, and does not push them along", () => {
    // he had sat at 948 beside her; while his camera was off she has moved to 900
    const his = fromHis(900, 948);
    const to = mayGo(his, 948);
    expect(places({ ...his, place: to })).toEqual({ a: 900, b: 900 + TOUCH });
  });
  test("something else in the room changes, or the film goes on: nobody is moved along the sofa", () => {
    for (const [a, b] of [[null, null], [552, 848], [400, 1200], [752, 1048], [540, 840]] as const) {
      const was = seen(a, b, FILM);
      const doc = { objects: { film: { ...was.doc!.objects.film!, props: { playing: true } }, lamp: { id: "lamp", type: "piece" } } } as unknown as Seen["doc"];
      expect(makeWay(was, { ...was, doc }, undefined)).toBeUndefined();
    }
  });
  test("two who meet on the way settle there, and from then on only whoever moves is moved", () => {
    // both pull themselves along at once, and neither has heard yet how far the other has come
    let [a, b] = [760, 901];
    const shown = places(seen(a, b));
    [a, b] = [settled(seen(a, b))!, settled(fromHis(a, b))!];
    expect(Math.abs(a - shown.a) + Math.abs(b - shown.b)).toBeLessThan(2);
    expect([settled(seen(a, b)), settled(fromHis(a, b))]).toEqual([null, null]);
    expect(places(seen(mayGo(seen(a, b), a - 24), b)).b).toBe(b);
    // also when one device hears of it later than the other
    let [c, d] = [760, 901];
    for (let i = 0; i < 40; i++) {
      c = settled(seen(c, d)) ?? c;
      d = settled(fromHis(c, d)) ?? d;
    }
    expect(d - c).toBeGreaterThanOrEqual(TOUCH);
    // whoever finds somebody in their usual place sits beside them, and that is then their own place
    const e = settled(fromHis(1074, null))!;
    expect(e).toBe(SOFA[1]);
    expect(settled(seen(1074, null))).toBeNull();
    expect(mayGo(seen(1074, e), 1050)).toBe(1050);
  });
  test("the button is there only when it leads somewhere", () => {
    expect(canCloser(seen(null, null))).toBe(true);
    expect(canCloser(seen(null, 826))).toBe(false); // (he sits right beside her usual place)
  });
  test("alone, the whole sofa is free, except the last place: they may yet come", () => {
    expect(mayGo(seen(null, undefined), 1300)).toBe(SOFA[1] - TOUCH);
    // and whoever then comes in sits down beside, without moving anyone
    expect(places(seen(SOFA[1] - TOUCH, null))).toEqual({ a: SOFA[1] - TOUCH, b: SOFA[1] });
  });
  test("both sitting down on the same spot at once give half each", () => {
    const { a, b } = places(seen(800, 820));
    expect(b - a).toBe(TOUCH);
    expect((a + b) / 2).toBe(810);
  });

  test("a film in the middle sends them to the sides, and those who sit close to the middle, together", () => {
    const apart = places(seen(null, null, FILM));
    expect(apart.a).toBeLessThan(FILM.x);
    expect(apart.b).toBeGreaterThan(FILM.x + FILM.w);
    // far apart: my own device has nothing to decide
    expect(makeWay(seen(null, null), seen(null, null, FILM), null)).toBeUndefined();
    // she had sat down beside him: her device takes her to her half of the middle, and his takes him to his
    const near = 1070 - TOUCH;
    const a = makeWay(seen(near, null), seen(near, null, FILM), null)!;
    const b = makeWay(fromHis(near, null), { ...fromHis(near, null), doc: seen(null, null, FILM).doc }, null)!;
    expect(a + b).toBe(1600);
    expect(b - a).toBe(TOUCH);
    // a little closer than usual, but not together: to the side for the film, and back to that place after it
    expect(makeWay(seen(600, null), seen(600, null, FILM), null)).toBeNull();
    expect(makeWay(seen(null, null, FILM), seen(null, null), 600)).toBe(600);
    // who had not chosen a place goes back to the usual one, and who has chosen one meanwhile stays there
    expect(makeWay(seen(652, 948, FILM), seen(652, 948), null)).toBeNull();
    expect(makeWay(seen(652, 948, FILM), seen(652, 948), undefined)).toBeUndefined();
  });
  test("a board too low to sit under is watched from beside it, together", () => {
    const CHESS = { x: 580, y: 112, w: 440, h: 566 };
    const [a, b] = [makeWay(seen(652, 948), seen(652, 948, CHESS), undefined)!, makeWay(fromHis(652, 948), { ...fromHis(652, 948), doc: seen(652, 948, CHESS).doc }, undefined)!];
    expect(b - a).toBe(TOUCH);
    expect(b + 44).toBeLessThanOrEqual(CHESS.x); // nobody's head is in front of it
    // hung higher, there is room under it
    const high = { ...CHESS, y: 20 };
    expect(makeWay(seen(a, b, CHESS), seen(a, b, high), 652)! + TOUCH / 2).toBe(800);
    // and when they sit at its two sides, the button takes me over to theirs
    const to = halfWay(seen(null, null, CHESS));
    expect(places(seen(to, null, CHESS))).toEqual({ a: SOFA[1] - TOUCH, b: SOFA[1] });
    expect(to - 44).toBeGreaterThanOrEqual(CHESS.x + CHESS.w - 1);
  });
  describe("both devices decide alike, whatever they hear of first", () => {
    const CHESS = { x: 580, y: 112, w: 440, h: 566 };
    /** One of them has made way, and goes back when it is gone. */
    const way = (s: Seen, mine: boolean, his: boolean) => ({ ...s, way: mine, peers: Object.fromEntries(Object.entries(s.peers).map(([k, p]) => [k, { ...p, way: his }])) }) as Seen;
    const his = (a: number | null, b: number | null, on: typeof CHESS | null = null) => ({ ...fromHis(a, b), doc: seen(null, null, on).doc }) as Seen;

    test("a board that is taken down again leaves two who sat together together", () => {
      // each hears that it is gone while the other still sits beside it
      const hers = makeWay(way(seen(230, 526, CHESS), true, true), way(seen(230, 526), true, true), 652);
      const mine = makeWay(way(his(230, 526, CHESS), true, true), way(his(230, 526), true, true), 948);
      expect([hers, mine]).toEqual([652, 948]);
      // on the way there nobody jumps, and nothing is settled that is not meant to stay
      const between = way(seen(652, 526), false, true);
      expect(places(between)).toEqual({ a: 652, b: 652 + TOUCH });
      expect(settled(between)).toBeNull();
      // but somebody who has chosen that place meanwhile keeps it
      expect(makeWay(way(seen(230, 700, CHESS), true, false), way(seen(230, 700), true, false), 652)).toBe(700 - TOUCH);
    });
    test("a board that is pulled in front of them: he hears that she has made way before he hears of the board", () => {
      const hers = makeWay(seen(652, 948), seen(652, 948, CHESS), undefined)!;
      const mine = makeWay(way(his(hers, 948), false, true), way(his(hers, 948, CHESS), false, true), undefined, 800)!;
      expect(mine - hers).toBe(TOUCH);
      // the same when it hung there already, high up, and is pulled down
      const high = { ...CHESS, y: 20 };
      expect(makeWay(seen(652, 948, high), seen(652, 948, CHESS), undefined)).toBe(hers);
      expect(makeWay(way(his(hers, 948, high), false, true), way(his(hers, 948, CHESS), false, true), undefined, 800)).toBe(mine);
    });
    test("one of them has moved a little by himself: the two still go together, and nobody is pushed", () => {
      const high = { ...CHESS, y: 20 };
      const hers = makeWay(way(seen(230, 550, CHESS), true, false), way(seen(230, 550, high), true, false), 652)!;
      const mine = makeWay(way(his(230, 550, CHESS), false, true), way(his(230, 550, high), false, true), undefined)!;
      expect([hers, mine]).toEqual([652, 948]);
      // and two who sit somewhere else by their own choice are left alone
      expect(makeWay(seen(1000, 1300, high), seen(1000, 1300, { ...high, x: 460 }), undefined)).toBeUndefined();
    });
    test("beside a board there is only room where there is room", () => {
      const left = { ...CHESS, x: 440 };
      expect(canCloser(his(null, null, left))).toBe(false); // (at her end the board is in the way)
      expect(canCloser(seen(null, null, left))).toBe(true); // (at his there is room: she can come over)
      expect(halfWay(seen(null, null, left))).toBe(SOFA[1] - TOUCH);
    });
    test("both coming over to the other's end at once end up at one of them, not in front of the board", () => {
      const [a, b] = [halfWay(seen(null, null, CHESS)), halfWay(his(null, null, CHESS))];
      const p = places(seen(a, b, CHESS));
      expect(p).toEqual(places(his(a, b, CHESS)));
      expect(p.b + 44).toBeLessThanOrEqual(CHESS.x);
      expect([settled(seen(a, b, CHESS)) ?? a, settled(his(a, b, CHESS)) ?? b]).toEqual([p.a, p.b]);
    });
    test("somebody who has just sat down beside me is where I see them, not where they usually are", () => {
      const s = { ...seen(1074, null), seated: { a: true, b: true } } as Seen;
      expect(mayGo(s, 1050)).toBe(1050);
      expect(mayGo(s, 1300)).toBe(1074);
    });
  });
  test("a page that has just been opened with a film on leaves everybody where they are", () => {
    expect(makeWay({ ...seen(652, 948), doc: null }, seen(652, 948, FILM), null)).toBeUndefined();
  });
  test("in front of a film they sit low enough not to cover it, and beside it they need not", () => {
    const on = middleOf(seen(null, null, FILM).doc)!;
    expect(480 + wayDown(on, 652, 480)).toBeGreaterThanOrEqual(FILM.y + FILM.h);
    expect(wayDown(on, 318, 480)).toBe(0);
    expect(wayDown(null, 652, 480)).toBe(0);
    // a board that hangs very low: they do not sink under the table for it
    expect(480 + wayDown({ x: 580, w: 440, foot: 780 }, 652, 480)).toBeLessThan(640);
  });
  test("what they type lies in front of each of them, never on the other's words", () => {
    const s = seen(652, 948);
    const [a, b] = [wordsAt(s, "a"), wordsAt(s, "b")];
    expect(a.left + a.width).toBeLessThan(b.left);
    expect(wordsAt(seen(null, null), "a").width).toBe(440);
  });
});

describe("remembering the place", () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    (globalThis as any).localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
  });
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour, 30).getTime();
  test("for the evening, also past midnight, and not until tomorrow", () => {
    rememberPlace(652, at(23, 21));
    expect(rememberedPlace(at(23, 23))).toBe(652);
    expect(rememberedPlace(at(24, 1))).toBe(652);
    expect(rememberedPlace(at(24, 19))).toBeNull();
  });
  test("going back to the usual place is remembered as nothing, and nonsense is nothing", () => {
    rememberPlace(652, at(23, 21));
    rememberPlace(null, at(23, 21));
    expect(kept.size).toBe(0);
    kept.set("room-place", "{oh");
    expect(rememberedPlace(at(23, 21))).toBeNull();
  });
});

describe("scooting over", () => {
  test("they get there without overshooting, lift a little on the way, and sit still at the end", () => {
    const s = new Scoot(530);
    let most = 0;
    let rose = 0;
    let t = 0;
    for (; t < 4 && !s.still(652); t += 1 / 60) {
      const p = s.step(652, 1 / 60);
      most = Math.max(most, p.x);
      rose = Math.max(rose, p.up);
    }
    expect(most).toBeLessThanOrEqual(652.01);
    expect(rose).toBeGreaterThan(0.5);
    expect(t).toBeGreaterThan(0.4);
    expect(t).toBeLessThan(1.8);
    expect(s.step(652, 1 / 60)).toEqual({ x: 652, up: 0, lean: 0 });
  });
  test("a slow device gets to the same place", () => {
    const s = new Scoot(530);
    for (let i = 0; i < 30; i++) s.step(948, 0.2);
    expect(s.step(948, 0.2).x).toBe(948);
  });
  test("pulled by the hand, they follow it closely", () => {
    const [free, held] = [new Scoot(530), new Scoot(530)];
    for (let i = 0; i < 12; i++) {
      free.step(600, 1 / 60);
      held.step(600, 1 / 60, true);
    }
    expect(held.step(600, 1 / 60, true).x).toBeGreaterThan(free.step(600, 1 / 60).x + 15);
  });
});

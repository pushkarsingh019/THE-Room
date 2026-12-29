// The marigold blanket: what is kept of it, how it falls, and that it never ends up where nobody can see it.
import { describe, expect, test } from "bun:test";
import { standFree, takeBack, turnInto, whatChanged } from "../../src/server/asks-check";
import { Cloth, dropped } from "../../src/client/lifelike/throw/cloth";
import { inSight, reach } from "../../src/client/lifelike/throw/hand";
import { World } from "../../src/client/lifelike/throw/world";
import { applyOp, createRoom, type Doc, type Op } from "../../src/shared/doc";
import { cleanPiece, furnish, pieceBox, type PieceProps } from "../../src/shared/pieces";
import { CELL_X, isShape, middleOf, NX, NY, readShape, SHAPE_LETTERS, TASSEL, writeShape } from "../../src/shared/throw";

const EYE = [0, -2.6, 1.274] as [number, number, number];
const T = 1_700_000_000_000;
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

describe("how it lies is kept", () => {
  const at = dropped("sofa", 0.2, 0.2);
  const shape = writeShape(at);
  test("to within a hair, and always in as many letters", () => {
    expect(shape.length).toBe(SHAPE_LETTERS);
    expect(isShape(shape)).toBe(true);
    // (from what was kept once it is kept the same for ever)
    expect(writeShape(readShape(shape))).toBe(shape);
  });
  test("whatever is written there, it is somewhere in the room", () => {
    for (const letter of ["A", "_", "9"]) {
      const b = pieceBox({ kind: "throw", on: "sofa", u: 0, v: 0.2, size: 1, turn: 0, shape: letter.repeat(SHAPE_LETTERS) });
      expect(Object.values(b).every(Number.isFinite)).toBe(true);
      expect(Math.abs(b.x) + b.w).toBeLessThan(9000);
    }
    for (const no of ["", "A", shape + "A", shape.slice(1) + "!", 7, null, {}]) expect(isShape(no)).toBe(false);
  });
  test("the room takes only a whole one, and moved somewhere else it falls afresh", () => {
    const p = cleanPiece({ kind: "throw", on: "sofa", u: 0, v: 0.2, size: 1, turn: 0, shape })!;
    expect(p.shape).toBe(shape);
    expect(cleanPiece({ shape: "nonsense" }, p)).toBeNull();
    expect(cleanPiece({ size: 0.8 }, p)!.shape).toBe(shape);
    expect(cleanPiece({ u: 0.5 }, p)!.shape).toBeUndefined();
    // and nothing else can be given one
    expect(cleanPiece({ kind: "mug", on: "table", u: 0, v: 1, size: 1, turn: 0, shape, hold: [1, 0, 0, 1, 1] })!).not.toHaveProperty("shape");
  });
});

describe("it falls", () => {
  test("over the back of the sofa: on both sides of it, and there it stays", () => {
    const c = new Cloth();
    c.put(dropped("sofa", 0, 0.2));
    expect(fall(c)).toBeLessThan(6);
    sound(c.at);
    const behind = [...c.at].filter((_, k) => k % 3 === 1 && c.at[k]! > -0.16).length;
    expect(behind).toBeGreaterThan(NX * NY * 0.12);
    expect(inSight(c.at)).toBeGreaterThan(0.25);
  });
  test("on the table: on it, and not through it", () => {
    const c = new Cloth();
    c.put(dropped("table", 0, 0.9));
    fall(c);
    sound(c.at);
    let under = 0;
    for (let k = 0; k < c.at.length; k += 3) if (Math.abs(c.at[k]!) < 1 && c.at[k + 1]! < -0.55 && c.at[k + 1]! > -1.4 && c.at[k + 2]! < 0.735) under++;
    expect(under).toBeLessThan(20);
    expect(middleOf(c.at)[1]).toBeLessThan(-0.5);
  });
  // (these are the places a hand let go of it and it was never seen again)
  for (const [x, y] of [[300, 560], [800, 700], [1300, 560]] as const)
    test(`let go over the sofa at ${x}, ${y} it can still be seen`, () => {
      const c = new Cloth();
      const p = reach(c.world, x, y, EYE);
      c.put(dropped("hand", p[0], -p[1], p[2]));
      c.hold(44 * NX + 32, ...p);
      for (let i = 0; i < 40; i++) c.on();
      c.hold(null);
      expect(fall(c)).toBeLessThan(6);
      sound(c.at);
      expect(inSight(c.at)).toBeGreaterThan(0.25);
    });
  test("it does not stir for what happens elsewhere in the room", () => {
    const w = new World();
    const low = [-0.3, -0.5, 0.5];
    const high = [0.3, -0.05, 1];
    const was = w.touching(low, high);
    w.setBodies([{ x: 1, top: 1.23, sh: 0.42, here: 1 }]);
    expect(w.touching(low, high)).toBe(was);
    w.setBodies([{ x: 0.2, top: 1.23, sh: 0.42, here: 1 }]);
    expect(w.touching(low, high)).not.toBe(was);
  });
});

describe("asked for in words", () => {
  const apply = (doc: Doc, ops: Op[]) => ops.reduce((d, op) => applyOp(d, op, "a", T + 5).doc, doc);
  const turn = (d: Doc, ...changes: any[]) => turnInto(d, d, { changes, later: "", say: "", look: false }, { by: "a", about: null }, [], T + 5).ops;
  const it = (d: Doc) => Object.values(d.objects).find((o) => o.props.kind === "throw")!;
  const room = furnish(createRoom("Ana & Ben", { a: "Ana", b: "Ben" }, T), T);

  test("it needs no room of its own, and nothing makes room for it", () => {
    const cloth = { kind: "throw", on: "table", u: 0, v: 0.9, size: 1, turn: 0 } as PieceProps;
    const mug = { kind: "mug", on: "table", u: 0, v: 0.9, size: 1, turn: 0, who: "a" } as PieceProps;
    expect(standFree(cloth, [mug])).toEqual(cloth);
    expect(standFree(mug, [cloth])).toEqual(mug);
  });
  test("moved by the helper and come to rest there, it can still be taken back, to just how it lay", () => {
    const [first, second] = [writeShape(dropped("sofa", 0, 0.2)), writeShape(dropped("table", 0, 0.9))];
    let d = apply(room, turn(room, { do: "add", kind: "throw", on: "sofa", u: 0, v: 0.2, size: 1 }));
    // (brought out by the helper, and fallen: that is still nobody's doing but the helper's)
    const out = whatChanged(room, d);
    d = apply(d, [{ op: "patch", id: it(d).id, props: { shape: first } }]);
    expect(takeBack(d, out)).toEqual({ ops: [{ op: "patch", id: it(d).id, set: { boxed: 1 } }], kept: 0 });

    const before = d;
    d = apply(d, turn(d, { do: "piece", id: it(d).id, on: "table", u: 0, v: 0.9 }));
    const c = whatChanged(before, d);
    expect(it(d).props.shape).toBeUndefined();
    d = apply(d, [{ op: "patch", id: it(d).id, props: { shape: second } }]);
    const back = takeBack(d, c);
    expect(back.kept).toBe(0);
    expect(it(apply(d, back.ops)).props).toEqual(it(before).props);
  });
});

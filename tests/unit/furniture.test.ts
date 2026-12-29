// Furniture as it is drawn and handled in the browser: what a finger points at, what is in the way of what, how a piece
// comes to rest, and that the light of the room is shared out rightly wherever a piece stands.
import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { cleanPiece, modelOf, modelsOf, PIECES, REACH, type PieceProps } from "../../src/shared/pieces";
import { around, lampShares, mixed, onLobes, weights, WAYS, type Probes } from "../../src/client/lifelike/gl/probe";
import { unpack } from "../../src/client/lifelike/gl/file";
import { Settling } from "../../src/client/lifelike/pieces/hold";
import { eyeAt, inPiece, inRoom, pieceAt, seenBy, standing, type Standee, type V3 } from "../../src/client/lifelike/pieces/place";
import { apart, beside, footSeen, freePlace, guessFoot, planOf, pointedAt, surfaceAt } from "../../src/client/lifelike/pieces/room-for";
import { footOf, readMeshes, rimOf, type ShapeHead } from "../../src/client/lifelike/pieces/shape";

const EYE = eyeAt({ x: 0, y: 0, z: 0 });
const MOVED = eyeAt({ x: 0.12, y: 0.05, z: -0.06 });
const piece = (p: Partial<PieceProps> & { kind: string }) => cleanPiece({ u: 0, v: 0.8, ...p })!;
const foot = () => null;

/** A box, as a piece's shape is kept. */
function box(low: V3, high: V3): Standee["meshes"][number] {
  const at = new Float32Array(24);
  for (let i = 0; i < 8; i++) at.set([i & 1 ? high[0] : low[0], i & 2 ? high[1] : low[1], i & 4 ? high[2] : low[2]], i * 3);
  const index = new Uint16Array([0, 1, 3, 0, 3, 2, 4, 5, 7, 4, 7, 6, 0, 1, 5, 0, 5, 4, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 3, 7, 1, 7, 5]);
  return { at, index, part: { part: "body", pivot: [0, 0, 0] } as any };
}
const standee = (id: string, p: PieceProps, low: V3 = [-0.1, -0.1, 0], high: V3 = [0.1, 0.1, 0.3]): Standee => ({ id, stand: standing(p, id), head: { low, high }, meshes: [box(low, high)], rim: rimOf([box(low, high)]) });

describe("what a finger points at", () => {
  test("a place on each surface and where it is seen are each other's opposite, wherever the eye is", () => {
    for (const eye of [EYE, MOVED])
      for (const s of [{ on: "table", u: 0.4, v: 0.9 }, { on: "table", u: -0.9, v: 0.6 }, { on: "sofa", u: -0.7, v: 0.2 }, { on: "wall", u: 0.3, v: 1.7 }] as const) {
        const at = footSeen(eye, s);
        const back = pointedAt(eye, s.on, at.x, at.y);
        expect(back.u).toBeCloseTo(s.u, 2);
        expect(back.v).toBeCloseTo(s.v, 2);
      }
  });
  test("past the edge of the table a piece stays on it, and still follows along the edge", () => {
    const far = pointedAt(EYE, "table", 1000, 300);
    expect(far.v).toBe(REACH.table.v[0]);
    expect(far.u).toBeGreaterThan(0.2);
    expect(pointedAt(EYE, "table", 1100, 300).u).toBeGreaterThan(far.u);
  });
  test("the surface under a finger is the one a thing goes on, when it can stand there", () => {
    expect(surfaceAt(EYE, "mug", 100)).toBe("table");
    expect(surfaceAt(EYE, "cushion", 900)).toBe("sofa");
  });
  test("the nearest of two things that are seen at one point is the one that is meant", () => {
    const back = standee("back", piece({ kind: "plant", v: 0.6 }));
    const front = standee("front", piece({ kind: "plant", v: 1.1 }));
    const p = seenBy(EYE, inRoom(front.stand, [0, 0, 0.15]));
    expect(pieceAt(EYE, p.x, p.y, [back, front])).toBe("front");
    expect(pieceAt(EYE, p.x, p.y, [front, back])).toBe("front");
  });
  test("a finger may be a little beside it, and nothing is meant where nothing is", () => {
    const it = standee("it", piece({ kind: "plant" }));
    const edge = seenBy(EYE, inRoom(it.stand, [0.1, -0.1, 0.15]));
    expect(pieceAt(EYE, edge.x + 8, edge.y, [it])).toBeNull();
    expect(pieceAt(EYE, edge.x + 8, edge.y, [it], 14)).toBe("it");
    expect(pieceAt(EYE, edge.x + 80, edge.y, [it], 14)).toBeNull();
  });
  test("turned and made bigger, it is still found where it is seen", () => {
    const p = piece({ kind: "plant", u: 0.5, size: 1.5, turn: 3 });
    const it = standee("it", p, [0, -0.02, 0], [0.3, 0.02, 0.1]);
    for (const eye of [EYE, MOVED]) {
      const end = seenBy(eye, inRoom(it.stand, [0.27, 0, 0.05]));
      expect(pieceAt(eye, end.x, end.y, [it])).toBe("it");
      const other = seenBy(eye, inRoom(standing({ ...p, turn: 15 }), [0.27, 0, 0.05]));
      expect(pieceAt(eye, other.x, other.y, [it])).toBeNull();
    }
    const q: V3 = [0.1, 0.2, 0.3];
    inPiece(it.stand, inRoom(it.stand, q)).forEach((v, i) => expect(v).toBeCloseTo(q[i]!, 9));
  });
});

describe("room for things", () => {
  test("two things that touch are told apart the short way, and turned ones by how they lie", () => {
    const f = [-0.1, -0.02, 0.1, 0.02] as const;
    const a = piece({ kind: "plant", u: 0, v: 0.8 });
    const b = piece({ kind: "plant", u: 0, v: 0.83 });
    const push = apart(planOf(a, f), planOf(b, f))!;
    expect(Math.abs(push[0])).toBeLessThan(1e-9);
    expect(push[1]).toBeGreaterThan(0);
    // (turned a quarter round, side by side they are clear of each other)
    expect(apart(planOf({ ...a, turn: 6 }, f), planOf({ ...b, u: 0.06, turn: 6 }, f))).toBeNull();
    expect(apart(planOf(a, f), planOf({ ...b, v: 0.8, u: 0.06 }, f))).not.toBeNull();
  });
  test("a thing put down on another ends up beside it, on the table", () => {
    const there = [piece({ kind: "plant", u: 0.2, v: 0.8 }), piece({ kind: "mug", u: 0.0, v: 0.8 })];
    const mine = piece({ kind: "lamp", u: 0.18, v: 0.82 });
    const at = beside(mine, there, foot)!;
    expect(at).not.toBeNull();
    for (const o of there) expect(apart(planOf({ ...mine, ...at }, guessFoot("lamp")), planOf(o, guessFoot(o.kind)), 0)).toBeNull();
    expect(Math.hypot(at.u - mine.u, at.v - mine.v)).toBeLessThan(0.45);
  });
  test("cushions may lie over each other", () => {
    const c = piece({ kind: "cushion", u: 0.1, v: 0.2 });
    expect(beside(c, [c], foot)).toMatchObject({ u: 0.1, v: 0.2 });
  });
  test("something new goes to a free place near what is being looked at, and ten of them all find one", () => {
    const all: PieceProps[] = [];
    for (const kind of ["plant", "lamp", "mug", "mug", "plant", "lamp", "mug", "mug", "mug", "mug"]) {
      const p = { kind, on: "table" as const, size: 1, turn: 0 };
      const at = freePlace(p, all, foot, 0.5);
      const mine = planOf({ ...p, ...at }, guessFoot(kind));
      for (const o of all) expect(apart(mine, planOf(o, guessFoot(o.kind)), 0)).toBeNull();
      all.push({ ...p, ...at });
    }
    expect(Math.abs(all[0]!.u - 0.5)).toBeLessThan(0.08);
  });
  test("where everything is full, the next one goes where there is most room, and never into another", () => {
    const sofa: PieceProps[] = [];
    for (let i = 0; i < 12; i++) {
      const p = { kind: "cushion", on: "sofa" as const, size: 1, turn: 0 };
      sofa.push({ ...p, ...freePlace(p, sofa, foot, 0) });
    }
    const us = sofa.map((c) => c.u).sort((a, b) => a - b);
    for (let i = 1; i < us.length; i++) expect(us[i]! - us[i - 1]!).toBeGreaterThan(0.1);
  });
});

describe("how a piece comes to rest", () => {
  const run = (s: Settling, all: { id: string; props: PieceProps }[], seconds: number, hand: string | null = null, calm = false) => {
    let busy = false;
    for (let t = 0; t < seconds; t += 1 / 60) busy = s.on(all, 1 / 60, calm, hand);
    return busy;
  };
  const p = piece({ kind: "mug", u: 0, v: 0.8 });

  test("what stood there when the room opened simply stands; nothing goes on moving", () => {
    const s = new Settling();
    expect(s.on([{ id: "m", props: p }], 1 / 60, false, null)).toBe(false);
    expect(s.of("m")).toEqual({ props: p, lift: 0 });
  });
  test("in the hand it is exactly under the finger and off the table; let go, it settles and then keeps still", () => {
    const s = new Settling();
    s.on([{ id: "m", props: p }], 1 / 60, false, null);
    const moved = { ...p, u: 0.3 };
    s.on([{ id: "m", props: moved }], 1 / 60, false, "m");
    expect(s.of("m")!.props.u).toBe(0.3);
    run(s, [{ id: "m", props: moved }], 0.4, "m");
    expect(s.of("m")!.lift).toBeGreaterThan(0.02);
    expect(run(s, [{ id: "m", props: moved }], 1.5)).toBe(false);
    expect(s.of("m")).toEqual({ props: moved, lift: 0 });
  });
  test("moved by the other person it glides, and is lifted while they carry it", () => {
    const s = new Settling();
    s.on([{ id: "m", props: p }], 1 / 60, false, null);
    let last = p;
    let before = 0;
    for (let i = 1; i <= 12; i++) {
      last = { ...p, u: i * 0.02 };
      run(s, [{ id: "m", props: last }], 0.05);
      const u = s.of("m")!.props.u;
      expect(u).toBeGreaterThan(before);
      expect(u).toBeLessThan(last.u);
      before = u;
    }
    expect(s.of("m")!.lift).toBeGreaterThan(0.015);
    expect(run(s, [{ id: "m", props: last }], 2)).toBe(false);
    expect(s.of("m")).toEqual({ props: last, lift: 0 });
  });
  test("it turns round the short way", () => {
    const s = new Settling();
    s.on([{ id: "m", props: { ...p, turn: 23 } }], 1 / 60, false, null);
    s.on([{ id: "m", props: { ...p, turn: 1 } }], 1 / 60, false, null);
    const t = s.of("m")!.props.turn;
    expect(t > 23 || t < 1).toBe(true);
    run(s, [{ id: "m", props: { ...p, turn: 1 } }], 1.5);
    expect(s.of("m")!.props.turn).toBe(1);
  });
  test("for somebody who asked for less movement it is simply there", () => {
    const s = new Settling();
    s.on([{ id: "m", props: p }], 1 / 60, true, null);
    s.on([{ id: "m", props: { ...p, u: 0.5 } }], 1 / 60, true, null);
    expect(s.of("m")).toEqual({ props: { ...p, u: 0.5 }, lift: 0 });
  });
});

describe("the room's light on a piece", () => {
  const lobes: V3[] = [[0, 0, 1]];
  for (let i = 0; i < 4; i++) lobes.push([Math.cos((i * Math.PI) / 2) * 0.67, Math.sin((i * Math.PI) / 2) * 0.67, 0.74]);
  for (let i = 0; i < 7; i++) lobes.push([Math.cos((i * 2 * Math.PI) / 7) * 0.97, Math.sin((i * 2 * Math.PI) / 7) * 0.97, 0.24]);
  const PX = WAYS.length;
  /** Two lights: the first the same from everywhere, the second only from the left. Twice as bright at the right end. */
  const probes: Probes = { lights: 2, on: { table: { us: [-1, 1], vs: [0.5, 1.2], zs: [0.8], values: new Float32Array(2 * 2 * 2 * PX * 3) } } };
  for (let place = 0; place < 4; place++)
    for (let i = 0; i < PX; i++) {
      const k = place % 2 ? 2 : 1;
      const at = (place * 2 * PX + i) * 3;
      probes.on.table!.values.set([k, k, k], at);
      const left = Math.max(0, -WAYS[i]!.d[0]) * k;
      probes.on.table!.values.set([left, left, left], at + PX * 3);
    }
  const stand = (turn: number) => standing(piece({ kind: "mug", turn }));
  const on = (u: number, turn: number) => onLobes(around(probes, "table", u, 0.8, 0.8), 2, weights(lobes, 5, stand(turn)));

  test("an even light is as bright from every way, and changes smoothly from one place to the next", () => {
    for (const [u, want] of [[-1, 1], [0, 1.5], [1, 2], [5, 2]] as const) for (let k = 0; k < 12; k++) expect(on(u, 0)[k * 3]).toBeCloseTo(want, 4);
  });
  test("light from the left stays on the left when the piece is turned", () => {
    const lit = (turn: number) => {
      const all = on(-1, turn).slice(36);
      const s = stand(turn);
      // which way, in the room, most of it comes from
      const sum = [0, 0];
      lobes.forEach((l, k) => {
        const w = inRoom({ ...s, at: [0, 0, 0] }, l);
        sum[0]! += w[0] * all[k * 3]!;
        sum[1]! += w[1] * all[k * 3]!;
      });
      return sum;
    };
    for (const turn of [0, 5, 12, 17]) {
      const [x, y] = lit(turn);
      expect(x!).toBeLessThan(-0.5);
      expect(Math.abs(y! / x!)).toBeLessThan(0.12);
    }
  });
  test("lights add up, each at its own colour", () => {
    const into = new Float32Array(36);
    mixed(on(-1, 0), [[1, 0.5, 0], [0, 0, 0]], into);
    expect([into[0], into[1], into[2]].map((v) => Math.round(v! * 1000) / 1000)).toEqual([1, 0.5, 0]);
  });
  test("what a lamp throws back into the room is shared between the places it was made for", () => {
    const bounce = { table: [[-0.9, 0, 0.9], [0.6, 1.1]], wall: [[-1, 1], [1.2, 1.9]] } as { table: [number[], number[]]; wall: [number[], number[]] };
    for (const [on, u, v] of [["table", 0.3, 0.7], ["table", -3, 0.1], ["wall", 0.1, 1.5]] as const) {
      const s = lampShares(bounce, on, u, v);
      expect(s.length).toBe(10);
      expect(s.reduce((x, y) => x + y, 0)).toBeCloseTo(1, 6);
      expect(s.every((x) => x >= 0)).toBe(true);
    }
  });
});

describe("the pieces that ship", () => {
  const dir = "src/client/lifelike/room/pieces/";
  const kindOf = (model: string) => Object.keys(PIECES).find((k) => modelsOf(k).includes(model))!;
  const kinds = readdirSync(dir).filter((f) => f.endsWith(".piece")).map((f) => f.replace(".piece", ""));

  test("of a pair each person has their own, and nothing else is told apart by whose it is", () => {
    expect(modelOf({ kind: "cushion", who: "a" })).toBe("cushion");
    expect(modelOf({ kind: "cushion", who: "b" })).toBe("cushion-b");
    expect(modelOf({ kind: "cushion" })).toBe("cushion");
    expect(modelOf({ kind: "mug", who: "b" })).toBe("mug-b");
    expect(modelOf({ kind: "plant", who: "b" })).toBe("plant");
    // a cushion of theirs from before there were two of them is the same thing in the saved room
    expect(cleanPiece({ kind: "cushion", u: 0.3, v: 0.2, who: "b", colour: "#aa8833", turn: 3 })).toMatchObject({ kind: "cushion", who: "b", colour: "#aa8833", turn: 3 });
    expect(cleanPiece({ kind: "cushion-b", u: 0, v: 0.2 })).toBeNull();
    // and so is a mug from before there were cups: the same id, place, size and turn, seen as the cup of whose it is
    const mug = { kind: "mug", on: "table", u: 0.41, v: 0.93, size: 1.3, turn: 17, who: "b" } as const;
    expect(cleanPiece({}, mug)).toEqual(mug);
    expect(cleanPiece({ kind: "mug-b", u: 0, v: 0.9 })).toBeNull();
  });
  test("the cups are found by what the two of them would call them", () => {
    for (const word of ["cup", "mug", "chai", "tea"]) expect(PIECES.mug!.also).toContain(word);
  });
  test("each is a kind there is, has its picture for the tray, and is small enough to fetch", () => {
    const pictures = JSON.parse(readFileSync(dir + "kinds.json", "utf8"));
    // (the marigold blanket has no shape of its own to fetch: it falls)
    const cloth = Object.keys(PIECES).filter((k) => PIECES[k]!.falls);
    for (const k of cloth) expect(statSync(dir + k + ".webp").size).toBeGreaterThan(500);
    expect(Object.keys(pictures).sort()).toEqual([...kinds, ...cloth].sort());
    expect([...kinds, ...cloth].sort()).toEqual(Object.keys(PIECES).flatMap(modelsOf).sort()); // (the helper offers every kind there is)
    for (const k of kinds) {
      const is = PIECES[kindOf(k)]!;
      expect(statSync(dir + k + ".webp").size).toBeGreaterThan(500);
      if (is.who || is.colour) expect(statSync(dir + k + "-worn.webp").size).toBeGreaterThan(200);
      expect(statSync(dir + k + ".piece").size).toBeLessThan(520 * 1024);
    }
  });
  for (const k of kinds)
    test(`${k}: whole, as big as it is said to be, and standing on its foot`, async () => {
      const file = readFileSync(dir + k + ".piece");
      const p = unpack<ShapeHead>(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer);
      const bytes = new Uint8Array(await new Response(new Blob([p.part("mesh").slice()]).stream().pipeThrough(new DecompressionStream("deflate-raw"))).arrayBuffer());
      const meshes = readMeshes(p.head, bytes);
      let [low, high] = [[9, 9, 9], [-9, -9, -9]];
      for (const m of meshes) {
        const n = m.at.length / 3;
        expect(m.index.length % 3).toBe(0);
        for (const i of m.index) if (i >= n) throw new Error(`corner ${i} of ${n}`);
        for (let i = 0; i < m.at.length; i++) {
          const v = m.at[i]! + m.part.pivot[i % 3]!;
          low[i % 3] = Math.min(low[i % 3]!, v);
          high[i % 3] = Math.max(high[i % 3]!, v);
        }
      }
      const is = PIECES[kindOf(k)]!;
      const size = is.size;
      for (let c = 0; c < 3; c++) {
        const long = high[c]! - low[c]!;
        // (what the tray and the server go by is about right)
        expect(long).toBeGreaterThan(size[c]! * 0.6);
        expect(long).toBeLessThan(size[c]! * 1.45);
      }
      if (is.on.includes("table")) expect(Math.abs(low[2]!)).toBeLessThan(0.006);
      const f = footOf(meshes);
      expect(f[2] - f[0]).toBeGreaterThan(0.02);
      expect(p.head.lobes.length).toBe(12);
      // the first of them is out of what it stands on: up, or on the sofa and the wall towards us
      expect(p.head.lobes[0]![is.on[0] === "table" ? 2 : 1]).toBeCloseTo(is.on[0] === "table" ? 1 : -1, 3);
      // and what a person's colour is laid on is marked, all over or in a grey of its own
      if (is.who) expect(meshes.some((m) => m.made.some((v, i) => i % 8 === 2 && v > 0))).toBe(true);
    });
});

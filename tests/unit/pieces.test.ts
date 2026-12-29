// The furniture: where it can stand, how big it looks there, and that it is put in once.
import { describe, expect, test } from "bun:test";
import { applyOp, createRoom, migrate, projectOps, SCHEMA, type Doc, type Op } from "../../src/shared/doc";
import { cleanPiece, furnish, nearness, pieceBox, PIECES, REACH, seenAt, standAt, HEIGHT, type PieceProps } from "../../src/shared/pieces";
import { apart, guessFoot, planOf } from "../../src/client/lifelike/pieces/room-for";
import { standFree } from "../../src/server/asks-check";

const bare = () => createRoom("ours", { a: "Ana", b: "Ben" }, 1000);
const room = () => furnish(bare(), 1000);
const put = (props: Record<string, any>, id = "p1"): Op => ({ op: "put", obj: { id, type: "piece", v: 1, x: 0, y: 0, w: 1, h: 1, rot: 9, z: 0, by: "a", at: 0, boxed: null, props } });
const ok = (d: Doc, op: Op) => {
  const r = applyOp(d, op, "a", 2000);
  expect(r.reason).toBeUndefined();
  return r.doc;
};

describe("where furniture stands", () => {
  test("a place on the table and the point where it is seen are each other's opposite", () => {
    for (const on of ["table", "sofa"] as const) {
      for (const [u, v] of [[0, REACH[on].v[0]], [-0.7, REACH[on].v[1]], [0.61, (REACH[on].v[0] + REACH[on].v[1]) / 2]] as const) {
        const p = seenAt(u, v, HEIGHT[on]);
        const back = standAt(on, p.x, p.y);
        expect(back.u).toBeCloseTo(u, 2);
        expect(back.v).toBeCloseTo(v, 2);
      }
    }
    const p = seenAt(0.4, 0, 1.7);
    expect(standAt("wall", p.x, p.y)).toEqual({ on: "wall", u: 0.4, v: 1.7 });
  });
  test("pointing past the table keeps it on the table", () => {
    expect(standAt("table", 800, 100).v).toBe(REACH.table.v[0]);
    expect(standAt("table", 800, 5000).v).toBe(REACH.table.v[1]);
    expect(standAt("table", -9000, 800).u).toBe(REACH.table.u[0]);
  });
  test("wherever it is put, everybody can bring it into view, and it does not hang off the end of the table", () => {
    for (const k of Object.values(PIECES).filter((k) => k.on.includes("table")))
      for (const v of [0.54, 0.7, 0.99, 1.2])
        for (const u of [-3, 3])
          for (const size of [0.5, 1, 1.8]) {
            const p = cleanPiece({ kind: k.id, on: "table", u, v, size })!;
            const x = seenAt(p.u, p.v, HEIGHT.table).x;
            expect(x).toBeGreaterThan(30);
            expect(x).toBeLessThan(1570);
            // (what stands on all of its width, that is; a plant's leaves may)
            if (k.broad) expect(Math.abs(p.u) + (k.size[0] * size) / 2).toBeLessThan(1.101);
          }
  });
  test("what every room begins with stands where it always did", () => {
    const at = (id: string) => room().objects[id]!.props;
    expect(at("own-lamp")).toMatchObject({ u: 0.97, v: 0.72 });
    expect(at("own-plant")).toMatchObject({ u: -0.97, v: 0.7 });
    expect(at("own-mug-b")).toMatchObject({ u: 0.8, v: 0.99 });
  });
  test("the table's far edge is where the people sit down behind it", () => {
    expect(seenAt(0, 0.5, HEIGHT.table).y).toBeCloseTo(800, 0);
  });
  test("nearer to us it looks bigger, and it stands on its foot", () => {
    const far = pieceBox(cleanPiece({ kind: "plant", on: "table", u: 0, v: 0.6 })!);
    const near = pieceBox(cleanPiece({ kind: "plant", on: "table", u: 0, v: 1.1 })!);
    expect(near.h / far.h).toBeCloseTo(nearness(1.1) / nearness(0.6), 2);
    expect(near.y + near.h).toBeGreaterThan(far.y + far.h);
  });
});

describe("furniture in the room", () => {
  test("moving, sizing and turning it goes by where it stands; its box follows", () => {
    let d = ok(room(), put({ kind: "plant", on: "table", u: 0.1, v: 0.8 }));
    expect(d.objects.p1).toMatchObject({ rot: 0, ...pieceBox(d.objects.p1!.props as any) });
    d = ok(d, { op: "patch", id: "p1", props: { u: 0.4, size: 9 }, set: { x: 3, rot: 40 } });
    expect(d.objects.p1!.props).toMatchObject({ u: 0.4, v: 0.8, size: 1.8 });
    expect(d.objects.p1).toMatchObject({ rot: 0, ...pieceBox(d.objects.p1!.props as any) });
  });
  test("it cannot become something else, stand where its kind does not, or be nothing known", () => {
    const d = ok(room(), put({ kind: "plant", on: "table", u: 0, v: 0.8 }));
    for (const props of [{ kind: "lamp" }, { on: "sofa" }, { u: "left" }]) expect(applyOp(d, { op: "patch", id: "p1", props }, "a", 1).ok).toBe(false);
    for (const props of [{ kind: "elephant", u: 0, v: 1 }, { kind: "constructor", u: 0, v: 1 }, { kind: "plant" }]) expect(applyOp(d, put(props, "p2"), "a", 1).ok).toBe(false);
  });
  test("a colour, an owner and a light are kept only where they mean something", () => {
    expect(cleanPiece({ kind: "plant", u: 0, v: 0.8, who: "a", colour: "#ffffff", lit: true })).toEqual({ kind: "plant", on: "table", u: 0, v: 0.8, size: 1, turn: 0 });
    expect(cleanPiece({ kind: "lamp", u: 0, v: 0.8, lit: false })).toMatchObject({ lit: false });
    expect(cleanPiece({ kind: "mug", u: 0, v: 0.8, who: "c" })).toBeNull();
    expect(cleanPiece({ kind: "cushion", u: 0, v: 0.2, colour: "red" })).toBeNull();
  });
  test("a blanket hangs over the back of the sofa: it goes along it, and never comes off it", () => {
    const d = ok(room(), put({ kind: "blanket", on: "sofa", u: 0.3, v: 0.36, turn: 5 }));
    expect(d.objects.p1!.props).toMatchObject({ u: 0.3, v: 0.2, turn: 0 });
    expect(ok(d, { op: "patch", id: "p1", props: { u: -0.4, v: 0.12 } }).objects.p1!.props).toMatchObject({ u: -0.4, v: 0.2 });
  });
  test("every kind has a name in plain words, a surface, and a size to stand there", () => {
    for (const k of Object.values(PIECES)) {
      expect(k.name).toMatch(/^[a-z][a-z ]+$/);
      expect(k.on.length).toBeGreaterThan(0);
      for (const v of k.size) expect(v).toBeGreaterThan(0.02);
      expect(k.turns === 1 || k.turns === 24).toBe(true);
      if (k.on.includes("wall")) expect(k.turns).toBe(1);
    }
  });
  test("it goes in the box and comes out where it was", () => {
    let d = ok(room(), { op: "patch", id: "own-lamp", set: { boxed: 1 } });
    expect(d.objects["own-lamp"]!.boxed).toBe(2000);
    d = ok(d, { op: "patch", id: "own-lamp", set: { boxed: null } });
    expect(d.objects["own-lamp"]).toEqual(room().objects["own-lamp"]!);
  });
});

describe("furnishing", () => {
  test("an older room gets its furniture once, and what was put away or erased does not come back", () => {
    const old = JSON.parse(JSON.stringify(bare()));
    delete old.look.paint;
    let d = furnish(migrate(old), 5);
    expect(d.schema).toBe(SCHEMA);
    expect(Object.values(d.objects).filter((o) => o.type === "piece").every((o) => Object.hasOwn(PIECES, o.props.kind))).toBe(true);
    d = ok(d, { op: "erase", id: "own-plant" });
    expect(furnish(migrate(JSON.parse(JSON.stringify(d))), 9)).toEqual(d);
  });
  test("what the two have hung on the wall is not hidden by it: what would stand in front of that comes in smaller", () => {
    const hang = (type: string, x: number, y: number, w: number, h: number, more: object = {}) => {
      const d = bare();
      d.objects.mine = { id: "mine", type, v: 1, x, y, w, h, rot: 0, z: 5, by: "a", at: 1, boxed: null, props: {}, ...more } as any;
      return furnish(d, 5).objects;
    };
    const as = room().objects;
    const b = as["own-plant"]!;
    // a photo low at the left, half behind where the plant stands
    const o = hang("photo", b.x - 20, b.y - 100, 300, 200);
    expect(o["own-plant"]!.props.size).toBeLessThan(0.95);
    expect(o["own-plant"]!.props.size).toBeGreaterThanOrEqual(0.5);
    expect(o["own-plant"]!.y).toBeGreaterThan(o.mine!.y + 200 - 8);
    expect([o["own-plant"]!.props.u, o["own-plant"]!.props.v]).toEqual([b.props.u, b.props.v]);
    expect(o["own-lamp"]!.props).toEqual(as["own-lamp"]!.props);
    // a window of theirs counts like a photo; of a board the edge may be behind it; and what is in the box is not in the way
    expect(hang("tile", b.x - 20, b.y - 100, 300, 200)["own-plant"]!.props).toEqual(o["own-plant"]!.props);
    for (const other of [hang("activity", b.x - 600, b.y - 400, 650, 500), hang("photo", b.x - 20, b.y - 100, 300, 200, { boxed: 3 })]) {
      expect(other["own-plant"]).toMatchObject({ boxed: null, props: b.props });
    }
  });
  test("where even the smallest would hide something, a piece begins in the box and what hangs there stays in sight", () => {
    const as = room().objects;
    const over = (id: string) => {
      const d = bare();
      const b = as[id]!;
      d.objects.mine = { id: "mine", type: "sticker", v: 1, x: b.x + b.w / 2 - 55, y: b.y + b.h - 110, w: 110, h: 110, rot: 0, z: 5, by: "a", at: 1, boxed: null, props: {} };
      return furnish(d, 5).objects;
    };
    const o = over("own-plant");
    expect(o["own-plant"]).toMatchObject({ boxed: 5, props: as["own-plant"]!.props });
    expect(Object.values(o).filter((x) => x.boxed).length).toBe(1);
    // the player takes its sleeve along, and they come out together again
    let d = bare();
    d.objects = over("own-record-player");
    expect([d.objects["own-record-player"]!.boxed, d.objects["own-record-sleeve"]!.boxed]).toEqual([5, 5]);
    d = ok(d, { op: "patch", id: "own-record-player", set: { boxed: null } });
    expect(d.objects["own-record-sleeve"]!.boxed).toBeNull();
  });
  test("a record player that nobody has touched becomes small and goes to the side, once", () => {
    const first = room();
    const now = first.objects["own-record-player"]!;
    expect([now.props.size, now.props.u > 0.55, now.props.v < 0.7]).toEqual([0.55, true, true]);
    // (a room from the time when it stood life size nearer the middle)
    const old = (set: object = {}, more: object = {}) => {
      const d = JSON.parse(JSON.stringify(first));
      Object.assign(d.objects["own-record-player"], { by: "a", at: 7, ...more }).props = { kind: "record-player", on: "table", u: 0.5, v: 0.76, size: 1, turn: 0, ...set };
      return { ...d, furnished: 1 };
    };
    const after = furnish(old(), 5);
    expect(after.objects["own-record-player"]).toEqual({ ...now, z: now.z, at: 7 });
    expect(furnish(after, 9)).toBe(after);
    // (also while it is in the box)
    expect(furnish(old({}, { boxed: 3 }), 5).objects["own-record-player"]).toMatchObject({ boxed: 3, props: { size: 0.55 } });
    // one that was moved, turned or made bigger stays as they left it, and one made life size again later on too
    for (const set of [{ u: 0.52 }, { v: 0.8 }, { turn: 1 }, { size: 1.1 }]) expect(furnish(old(set), 5).objects).toEqual(old(set).objects);
    const back = ok(after, { op: "patch", id: "own-record-player", props: { u: 0.5, v: 0.76, size: 1, turn: 0 } });
    expect(furnish(JSON.parse(JSON.stringify(back)), 9).objects["own-record-player"]!.props.size).toBe(1);
    // and where something else stands there by now, it finds a place beside that
    const d = old();
    d.objects["own-mug-b"].props = { ...d.objects["own-mug-b"].props, u: now.props.u, v: now.props.v };
    const { u, v } = furnish(d, 5, standFree).objects["own-record-player"]!.props;
    expect(Math.hypot(u - now.props.u, v - now.props.v)).toBeGreaterThan(0.1);
    // a room without one does not get one
    const none = old();
    delete none.objects["own-record-player"];
    expect(furnish(none, 5).objects).toEqual(none.objects);
  });
  test("a room from before the sleeve was a piece of its own gets it once, beside wherever its player stands", () => {
    const old = (set: object = {}, more: object = {}) => {
      const d = JSON.parse(JSON.stringify(room()));
      delete d.objects["own-record-sleeve"];
      Object.assign(d.objects["own-record-player"], more).props = { kind: "record-player", on: "table", u: -0.2, v: 0.9, size: 1, turn: 0, ...set };
      return { ...d, furnished: 2 };
    };
    const sleeve = (d: ReturnType<typeof furnish>) => Object.values(d.objects).filter((o) => o.props.kind === "record-sleeve");
    const one = furnish(old(), 5);
    expect(sleeve(one).map((o) => [o.props.u, o.props.v, o.props.size, o.boxed])).toEqual([[-0.6, 0.81, 1, null]]);
    expect(one.objects["own-record-player"]).toEqual(old().objects["own-record-player"]);
    expect(furnish(one, 9)).toBe(one);
    // turned half round, it is on the other side of it; and it is as big as the player is
    expect(sleeve(furnish(old({ turn: 12, size: 0.6 }), 5))[0]!.props).toMatchObject({ u: 0.04, turn: 12, size: 0.6 });
    // with the player in the box it is in there too, and comes out with it
    const away = furnish(old({}, { boxed: 77 }), 5);
    expect(sleeve(away)[0]!.boxed).toBe(77);
    expect(sleeve(ok(away, { op: "patch", id: "own-record-player", set: { boxed: null } }))[0]!.boxed).toBe(null);
    // and without a player there is no sleeve
    const none = old();
    delete none.objects["own-record-player"];
    expect(sleeve(furnish(none, 5))).toEqual([]);
  });
  test("the record player and its sleeve go into the box together and come out again where they stood, unless they were parted", () => {
    const [P, S] = ["own-record-player", "own-record-sleeve"];
    const away = (d: Doc) => [!!d.objects[P]!.boxed, !!d.objects[S]!.boxed];
    const put = (d: Doc, id: string, boxed: number | null, at: number) => {
      const op = { op: "patch", id, set: { boxed } } as const;
      const r = applyOp(d, op, "a", at);
      expect(r.ok).toBe(true);
      // (what a browser shows before the room has answered is the same)
      expect(projectOps(d, [op], "a", at)).toEqual(r.doc);
      return r.doc;
    };
    const d = room();
    let e = put(d, P, 1, 100);
    expect(away(e)).toEqual([true, true]);
    e = put(e, P, 1, 150); // (both of them put it away at once)
    expect(away((e = put(e, P, null, 200)))).toEqual([false, false]);
    expect([e.objects[P]!.props, e.objects[S]!.props]).toEqual([d.objects[P]!.props, d.objects[S]!.props]);
    // the sleeve by itself; and then it does not come out with the player
    e = put(d, S, 1, 100);
    expect(away(e)).toEqual([false, true]);
    e = put(e, P, 1, 200);
    expect(away((e = put(e, P, null, 300)))).toEqual([false, true]);
    // taken out by itself while the player is away, it stays out; and the next time they go together again
    e = put(put(d, P, 1, 100), S, null, 200);
    expect(away(e)).toEqual([true, false]);
    e = put(e, P, null, 300);
    expect(away((e = put(e, P, 1, 400)))).toEqual([true, true]);
    // taken out by itself and put back (or that undone) while the player is still away, it is with the player again
    e = put(put(put(d, P, 1, 100), S, null, 200), S, 1, 300);
    expect(away(e)).toEqual([true, true]);
    expect(away(put(e, P, null, 400))).toEqual([false, false]);
    // moving or turning the player leaves the sleeve alone
    expect(ok(d, { op: "patch", id: P, props: { u: 0 } }).objects[S]).toEqual(d.objects[S]!);
  });
  test("what every room begins with stands on the table without touching", () => {
    const on = Object.values(room().objects).filter((o) => o.props.on === "table").map((o) => o.props as PieceProps);
    // (as big as each is at its foot: art/ says how far the stand of the sleeve reaches)
    const foot = (k: string) => (k === "record-player" ? ([-0.21, -0.175, 0.21, 0.175] as const) : k === "record-sleeve" ? ([-0.158, -0.061, 0.158, 0.061] as const) : guessFoot(k));
    for (const a of on) for (const b of on) if (a !== b) expect([a.kind, b.kind, apart(planOf(a, foot(a.kind)), planOf(b, foot(b.kind)), 0)]).toEqual([a.kind, b.kind, null]);
  });
  test("nothing on the table hangs over its edges, however it is turned", () => {
    for (const [kind, is] of Object.entries(PIECES))
      if (is.on[0] === "table")
        for (let turn = 0; turn < is.turns; turn++)
          for (const size of [0.55, 1, 1.8])
            for (const [u, v] of [[-3, 0], [3, 0], [0, 0], [-3, 9]] as const) {
              const p = cleanPiece({ kind, on: "table", u, v, size, turn })!;
              // (where its foot ends: all of a broad thing, and the middle of any other)
              const [w, d] = [(is.size[0] * size * (is.broad ? 1 : 0.6)) / 2, (is.size[1] * size * (is.broad ? 1 : 0.6)) / 2];
              const a = (turn * Math.PI) / 12;
              for (const [x, y] of [[w, d], [w, -d], [-w, d], [-w, -d]] as const) {
                expect(p.v - (x * Math.sin(a) + y * Math.cos(a))).toBeGreaterThan(0.499);
                expect(Math.abs(p.u + x * Math.cos(a) - y * Math.sin(a))).toBeLessThan(1.101);
              }
            }
  });
  test("a record player may be smaller than other things may", () => {
    const small = (kind: string) => cleanPiece({ kind, on: "table", u: 0, v: 0.8, size: 0.1 })!.size;
    expect([small("record-player"), small("plant")]).toEqual([0.4, 0.5]);
  });
  test("the schema has not moved: the poster room and the release before this one still open the room", () => expect(SCHEMA).toBe(3));
  test("the room's own finishes take a colour, or nothing for as they were made", () => {
    const d = ok(room(), { op: "look", set: { paint: "#AABBCC" } });
    expect(d.look.paint).toBe("#aabbcc");
    expect(ok(d, { op: "look", set: { paint: "" } }).look.paint).toBe("");
    expect(applyOp(d, { op: "look", set: { ink: "" } }, "a", 1).ok).toBe(false);
  });
});

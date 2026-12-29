// The kavad: the painted box that is made of the two of them and their room. What is painted on it is true, it is kept
// as one photo that older rooms can show as well, and it is hung where it covers nothing.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { factsOf, nth, type Told } from "../../src/client/kavad/facts";
import { pack, unpack, type Head } from "../../src/client/kavad/file";
import { BOX, freeSpot } from "../../src/client/kavad/spot";
import { skyFor } from "../../src/client/sky";
import { startRoom, type Room } from "../../src/server/room";
import { applyOp, assetsIn, createRoom, LIMITS, migrate, SCHEMA, type Obj, type UserId } from "../../src/shared/doc";
import { until } from "./two-people";

const ASSET = `${"ab".repeat(16)}.jpg`;
const thing = (type: string, id: string, props: any = {}, more: Partial<Obj> = {}): Obj =>
  ({ id, type, v: 1, x: 100, y: 100, w: 200, h: 180, rot: 0, z: 1, by: "a", at: 0, boxed: null, props, ...more }) as Obj;

const AT = Date.UTC(2026, 11, 23, 18, 42);
const told = (more: Partial<Told> = {}): Told => ({
  at: AT,
  by: "a",
  people: { a: { name: "Ana", color: "#c8315a", tz: "Europe/Paris" }, b: { name: "Ben", color: "#2b57b8", tz: "Asia/Kolkata" } } as any,
  skies: { a: skyFor(AT, "Europe/Paris"), b: skyFor(AT, "Asia/Kolkata") },
  here: { a: true, b: true },
  objects: [],
  days: 12,
  song: null,
  ...more,
});

describe("what is painted on it", () => {
  test("is the hour and the day where each of them is, which need not be the same day", () => {
    const f = factsOf(told());
    expect([f.a.weekday, f.a.day, f.a.year, f.a.clock]).toEqual(["Wednesday", "23 December", "2026", "7:42 pm"]);
    expect([f.b.weekday, f.b.day, f.b.clock]).toEqual(["Thursday", "24 December", "12:12 am"]);
    // (in the sky of the room the sun is still going down over her, and he has the moon)
    expect([f.a.moon, f.b.moon]).toEqual([false, true]);
  });

  test("is only what is in the room, and nothing that was put away", () => {
    const f = factsOf(
      told({
        objects: [thing("note", "n1"), thing("note", "n2", {}, { boxed: { by: "a", at: 1 } as any }), thing("photo", "p1"), thing("sticker", "s1"), thing("activity", "c1", { activity: "chess" }), thing("tile", "tile-a")],
        song: { name: "  Kettle ", by: "Marlow" },
      }),
    );
    expect(f.wall).toEqual({ notes: 1, photos: 1, stickers: 1, boards: ["chess"] });
    expect(f.song).toEqual({ name: "Kettle", by: "Marlow" });
    expect(factsOf(told({ song: { name: "  " } })).song).toBeNull();
  });

  test("never says what is written on a note", () => {
    expect(JSON.stringify(factsOf(told({ objects: [thing("note", "n1", { text: "only for you" })] })))).not.toContain("only for you");
  });

  test("counts as people do", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 102, 111].map(nth)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "102nd", "111th"]);
  });
});

describe("the file it is kept in", () => {
  const head: Head = { facts: factsOf(told()), edge: 0.235, a: { aspect: 1.18, head: { w: 0.2, x: 0.5, top: 0.14 }, stir: null }, b: null };
  const bytes = (n: number, v: number) => new Blob([new Uint8Array(n).fill(v)]);

  test("begins as a photo, and gives back every part of it", async () => {
    const front = new Blob([new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9])]);
    const file = pack(front, head, { wall: bytes(40, 1), "still-a": bytes(7, 2), shut: bytes(19, 3) });
    expect(file.type).toBe("image/jpeg");
    expect([...new Uint8Array(await file.slice(0, 7).arrayBuffer())]).toEqual([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]);
    const back = (await unpack(file))!;
    expect(back.head).toEqual(head);
    expect(Object.keys(back.parts).sort()).toEqual(["shut", "still-a", "wall"]);
    expect([...new Uint8Array(await back.parts["still-a"]!.arrayBuffer())]).toEqual(Array(7).fill(2));
    expect(back.parts.wall!.size).toBe(40);
  });

  test("any other photo, or half of a file, is no kavad", async () => {
    expect(await unpack(bytes(5, 1))).toBeNull();
    expect(await unpack(bytes(5000, 1))).toBeNull();
    const whole = pack(bytes(100, 1), head, { wall: bytes(4000, 1) });
    expect(await unpack(whole.slice(0, whole.size - 30))).toBeNull();
    expect(await unpack(whole.slice(3000))).toBeNull(); // (its beginning is missing)
  });
});

describe("in the room", () => {
  const room = () => createRoom("Home", { a: "Ana", b: "Ben" }, 1000);
  const hung = () => applyOp(room(), { op: "put", obj: thing("photo", "k1", { asset: ASSET, ar: 0.735, kavad: AT }) }, "a", 1).doc;
  const slip = (doc: any, u: UserId, words: unknown) => applyOp(doc, { op: "patch", id: "k1", props: { slips: { [u]: words } } }, u, 2);

  test("it is a photo to a room that knows nothing of it, and the shape of the saved room is the same", () => {
    const o = hung().objects.k1!;
    expect(o.type).toBe("photo");
    expect(o.props).toEqual({ asset: ASSET, ar: 0.735, kavad: AT });
    expect(SCHEMA).toBe(3);
    expect(assetsIn(hung())).toContain(ASSET);
    expect(migrate(JSON.parse(JSON.stringify(hung()))).objects.k1!.props).toEqual(o.props);
  });

  test("each puts a slip in its drawer without touching the other's, and may take it out again", () => {
    let d = slip(hung(), "a", "the light was on your face").doc;
    d = slip(d, "b", "you laughed at the tea").doc;
    expect(d.objects.k1!.props.slips).toEqual({ a: "the light was on your face", b: "you laughed at the tea" });
    d = slip(d, "a", "  ").doc;
    expect(d.objects.k1!.props.slips).toEqual({ b: "you laughed at the tea" });
    d = slip(d, "b", "").doc;
    expect(d.objects.k1!.props.slips).toBeUndefined();
    expect(d.objects.k1!.props.kavad).toBe(AT);
  });

  test("a slip is a slip: not a book, and nothing but words", () => {
    expect(slip(hung(), "a", "x".repeat(999)).doc.objects.k1!.props.slips.a).toHaveLength(LIMITS.slipText);
    expect(slip(hung(), "a", { no: 1 }).ok).toBe(false);
    expect(applyOp(hung(), { op: "patch", id: "k1", props: { kavad: "soon" } }, "a", 2).ok).toBe(false);
  });
});

describe("where it is hung", () => {
  const over = (at: { x: number; y: number }, o: Obj) => Math.max(0, Math.min(at.x + BOX.w / 2, o.x + o.w) - Math.max(at.x - BOX.w / 2, o.x)) * Math.max(0, Math.min(at.y + BOX.h / 2, o.y + o.h) - Math.max(at.y - BOX.h / 2, o.y));

  test("in the middle of an empty wall, and beside what is there otherwise", () => {
    const first = freeSpot([], BOX.w, BOX.h);
    expect(Math.abs(first.x - 800)).toBeLessThan(30);
    const there = [thing("photo", "p1", {}, { x: 650, y: 120, w: 300, h: 260 }), thing("tile", "tile-a", {}, { x: 380, y: 250, w: 240, h: 320 }), thing("tile", "tile-b", {}, { x: 980, y: 250, w: 240, h: 320 })];
    const at = freeSpot(there, BOX.w, BOX.h);
    for (const o of there) expect(over(at, o)).toBe(0);
  });

  test("what was put away takes no room", () => {
    expect(freeSpot([thing("photo", "p1", {}, { x: 600, y: 100, w: 400, h: 400, boxed: { by: "a", at: 1 } as any })], BOX.w, BOX.h)).toEqual(freeSpot([], BOX.w, BOX.h));
  });
});

describe("the button", () => {
  const open: { room: Room; dir: string }[] = [];
  afterEach(async () => {
    for (const { room, dir } of open.splice(0)) {
      await room.stop().catch(() => {});
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("tells both of them the same moment, a little ahead, and only once however often it is pressed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "room-kavad-"));
    const room = await startRoom({ data: dir, dist: join(dir, "dist"), port: 0, actPort: 0, quiet: true, build: "test" });
    room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
    open.push({ room, dir });
    const base = `http://127.0.0.1:${room.port}`;
    const device = async (who: UserId) => {
      const got: any[] = [];
      const ws = new WebSocket(`${base.replace("http", "ws")}/ws`, { headers: { cookie: `room=${room.members![who].key}`, origin: base } } as any);
      ws.onmessage = (e) => got.push(JSON.parse(String(e.data)));
      await until(() => got.find((m) => m.t === "welcome"), `${who} is let in`);
      return { ws, poses: () => got.filter((m) => m.t === "pose"), me: () => got.find((m) => m.t === "welcome").session };
    };
    const [a, b] = [await device("a"), await device("b")];
    const from = Date.now();
    a.ws.send(JSON.stringify({ t: "pose" }));
    b.ws.send(JSON.stringify({ t: "pose" }));
    a.ws.send(JSON.stringify({ t: "pose" }));
    await until(() => a.poses().length && b.poses().length, "both are told");
    await new Promise((r) => setTimeout(r, 120));
    expect(a.poses()).toEqual(b.poses());
    expect(a.poses()).toHaveLength(1);
    expect(a.poses()[0].at - from).toBeGreaterThan(3000);
    expect(["a", "b"]).toContain(a.poses()[0].by);
    a.ws.close();
    b.ws.close();
  });
});

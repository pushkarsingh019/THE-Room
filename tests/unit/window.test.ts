// A window on the wall: its shape, its light, and what the room itself has to know about it.
import { afterEach, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isBlack, lightOf, shapeFor, STRIP } from "../../src/client/picture";
import { startRoom, type Room } from "../../src/server/room";
import { applyOp, createRoom, type Doc, type Op } from "../../src/shared/doc";

describe("the shape of a window", () => {
  test("follows what is shown, and takes up about the same room", () => {
    for (const ar of [4 / 3, 1.6, 16 / 9]) {
      const { w, h } = shapeFor(ar, 640 * 360);
      expect(Math.abs(w / (h - STRIP) / ar - 1)).toBeLessThan(0.01);
      expect(Math.abs((w * (h - STRIP)) / (640 * 360) - 1)).toBeLessThan(0.02);
    }
  });
  test("a tall phone or a very wide strip still fits on the wall", () => {
    for (const ar of [0.2, 0.46, 1, 3.5, 8]) {
      const { w, h } = shapeFor(ar, 640 * 360);
      expect(w).toBeGreaterThanOrEqual(260);
      expect(w).toBeLessThanOrEqual(860);
      expect(h).toBeLessThanOrEqual(600 + STRIP);
      expect(h).toBeGreaterThanOrEqual(220);
    }
  });
});

describe("the light of a film", () => {
  const flat = (r: number, g: number, b: number) => new Uint8ClampedArray(Array.from({ length: 64 }, () => [r, g, b, 255]).flat());
  test("black gives none, white the most, and a dark scene still gives some", () => {
    expect(lightOf(flat(0, 0, 0))).toEqual([0, 0, 0]);
    for (const v of lightOf(flat(255, 255, 255))) expect(v).toBeCloseTo(1.3, 2);
    const [dim] = lightOf(flat(60, 60, 60));
    expect(dim).toBeGreaterThan(0.15);
    expect(dim).toBeLessThan(0.5);
  });
  test("keeps its colour, and never burns", () => {
    const [r, g, b] = lightOf(flat(230, 110, 40));
    expect(r).toBeGreaterThan(g * 3);
    expect(g).toBeGreaterThan(b);
    for (const v of lightOf(flat(0, 0, 255))) expect(v).toBeLessThanOrEqual(1.6);
  });
  test("a protected film is black all over; a dark one is not", () => {
    expect(isBlack(flat(2, 2, 2))).toBe(true);
    const night = flat(0, 0, 0);
    night[40] = 30;
    expect(isBlack(night)).toBe(false);
  });
});

describe("whose window it is", () => {
  const hang = (doc: Doc, state: any, who: "a" | "b") => {
    const o = Object.values(doc.objects).find((x) => x.props.activity === "window");
    const op: Op = o
      ? { op: "patch", id: o.id, set: { boxed: null }, state }
      : { op: "put", obj: { id: "win", type: "activity", v: 1, x: 480, y: 112, w: 640, h: 398, rot: 0, z: 0, by: who, at: 0, boxed: null, props: { activity: "window", state } } };
    return applyOp(doc, op, who, 1).doc;
  };
  test("news that the first one has stopped, however late it comes, does not take down the second", () => {
    let doc = hang(createRoom("Home", { a: "Ana", b: "Ben" }, 0), { id: "first", film: false }, "a");
    doc = hang(doc, { id: "second", film: false }, "b");
    const late = applyOp(doc, { op: "patch", id: "win", set: { boxed: 1 }, state: { film: false }, expected: { id: "first" } }, "a", 2);
    expect(late.ok).toBe(false);
    expect(doc.objects.win!.boxed).toBeNull();
    const own = applyOp(doc, { op: "patch", id: "win", set: { boxed: 1 }, state: { film: false }, expected: { id: "second" } }, "b", 3);
    expect(own.ok).toBe(true);
    expect(own.doc.objects.win!.boxed).not.toBeNull();
  });
});

describe("the room", () => {
  const dirs: string[] = [];
  let room: Room | null = null;
  const temp = () => (dirs.push(mkdtempSync(join(tmpdir(), "room-window-"))), dirs.at(-1)!);
  afterEach(async () => {
    await room?.stop().catch(() => {});
    room = null;
    for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
  });

  test("passes on who is showing a window and which device is in hand, as a name and a yes or no and never as a time", async () => {
    const dist = temp();
    mkdirSync(join(dist, "client/fonts"), { recursive: true });
    writeFileSync(join(dist, "client/index.html"), "<!doctype html>");
    room = await startRoom({ data: temp(), dist, port: 0, actPort: 0, quiet: true });
    room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
    const base = `http://127.0.0.1:${room.port}`;
    const heard: any[] = [];
    const join_ = (who: "a" | "b", hear?: any[]) =>
      new Promise<WebSocket>((done) => {
        const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie: `room=${room!.members![who].key}`, origin: base } } as any);
        ws.onmessage = (e) => {
          const m = JSON.parse(String(e.data));
          hear?.push(m);
          if (m.t === "welcome") done(ws);
        };
      });
    const ben = await join_("b", heard);
    const ana = await join_("a");
    const next = async (n: number) => {
      for (let i = 0; i < 100 && heard.filter((m) => m.t === "peer").length < n; i++) await Bun.sleep(10);
      return heard.filter((m) => m.t === "peer")[n - 1].p;
    };
    expect(await next(1)).toMatchObject({ show: null, hand: false });
    const tell = (p: any) => ana.send(JSON.stringify({ t: "presence", p }));
    tell({ show: "w_1", hand: true });
    expect(await next(2)).toMatchObject({ show: "w_1", hand: true });
    tell({ show: { not: "a name" }, hand: 1797000000000 });
    expect(await next(3)).toMatchObject({ show: null, hand: true });
    tell({ show: "x".repeat(400) });
    expect((await next(4)).show.length).toBe(48);
    ana.close();
    ben.close();
  });
});

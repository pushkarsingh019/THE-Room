// Pictures: the kinds a browser cannot open, and how long one is kept that is not on the wall.
import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom, type Room, type RoomConfig } from "../../src/server/room";
import { TOOL, toJpeg, unusualPicture } from "../../src/server/pictures";

const HEIC = new Uint8Array(readFileSync(join(import.meta.dir, "../pictures/where.heic"))); // 1200 x 900, taken "at the Eiffel Tower"
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
const HOUR = 3600 * 1000;
const DAY = 24 * HOUR;
/** (every Mac does; elsewhere it takes the packages that are named in the Dockerfile) */
const opensThem = !!TOOL;

const dirs: string[] = [];
const rooms: Room[] = [];
afterEach(async () => {
  for (const r of rooms.splice(0)) await r.stop().catch(() => {});
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});
async function aRoom(cfg: Partial<RoomConfig> = {}, data = mkdtempSync(join(tmpdir(), "room-pictures-"))) {
  dirs.push(data);
  const room = await startRoom({ data, dist: join(data, "dist"), port: 0, actPort: 0, quiet: true, build: "test", ...cfg });
  rooms.push(room);
  if (!room.members) room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  const base = `http://127.0.0.1:${room.port}`;
  const send = (path: string, body: Uint8Array, headers: Record<string, string> = { cookie: `room=${room.members!.a.key}`, origin: base }) =>
    fetch(base + path, { method: "POST", headers, body: body as any });
  return { room, data, base, send };
}

describe("a picture this browser cannot open", () => {
  test("is known by what is in it, not by its name", () => {
    expect(unusualPicture(HEIC)).toBe("heic");
    expect(unusualPicture(new Uint8Array([0x4d, 0x4d, 0, 0x2a, ...new Array(20).fill(0)]))).toBe("tiff");
    expect(unusualPicture(PNG)).toBeNull();
    expect(unusualPicture(new TextEncoder().encode("this is no picture at all"))).toBeNull();
    // a list of kinds that claims to be longer than the file
    const odd = new Uint8Array(24);
    odd.set([0xff, 0xff, 0xff, 0xff, ...new TextEncoder().encode("ftypavif")]);
    expect(unusualPicture(odd)).toBeNull();
  });

  test.if(opensThem)("comes back as one it can, the same size, and nothing is kept of it", async () => {
    const { send, room, data } = await aRoom();
    // (a temporary folder of its own: another run of these tests on this Mac leaves things in the shared one)
    const shared = process.env.TMPDIR;
    process.env.TMPDIR = mkdtempSync(join(data, "tmp-"));
    const res = await send("/api/readable", HEIC);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("image/jpeg");
    const jpeg = new Uint8Array(await res.arrayBuffer());
    expect([...jpeg.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff]);
    expect(sizeOf(jpeg)).toEqual([1200, 900]); // not blown up either
    expect(readdirSync(room.store.assetsDir)).toEqual([]);
    expect(tmpdir()).toStartWith(data);
    expect(readdirSync(tmpdir())).toEqual([]);
    process.env.TMPDIR = shared;
  });

  test("rubbish that only looks like one is refused in plain words", async () => {
    const { send } = await aRoom();
    const fake = new Uint8Array(4000);
    fake.set(HEIC.subarray(0, 40));
    const res = await send("/api/readable", fake);
    expect(res.status).toBe(415);
    expect(((await res.json()) as any).error).toMatch(/can't open that kind of picture/);
    expect((await send("/api/readable", new TextEncoder().encode("<script>alert(1)</script>"))).status).toBe(415);
  });

  test("where there is no such tool, it says so", async () => {
    const { send } = await aRoom({ pictureTool: "/nowhere/sips" });
    const res = await send("/api/readable", HEIC);
    expect(res.status).toBe(415);
    expect(((await res.json()) as any).error).toBe("This browser can't open that kind of picture. Add it from Safari or from your phone.");
  });

  test("a stranger, or another site, cannot have pictures made", async () => {
    const { send, room } = await aRoom();
    expect((await send("/api/readable", HEIC, {})).status).toBe(401);
    expect((await send("/api/readable", HEIC, { cookie: `room=${room.members!.a.key}`, origin: "https://evil.example" })).status).toBe(401);
  });

  test.if(opensThem)("a tool that hangs or fails does not hold up the next one", async () => {
    expect(await toJpeg(HEIC, "heic", "/usr/bin/false")).toBeNull();
    expect(await toJpeg(HEIC, "heic")).not.toBeNull();
  });

  test.if(opensThem)("is made smaller when it is large, and an ordinary one too, whatever computer this is", async () => {
    expect(sizeOf((await toJpeg(HEIC, "heic", undefined, 400))!)).toEqual([400, 300]);
    const jpeg = new Uint8Array(readFileSync(join(import.meta.dir, "../e2e/people/ana.jpg"))); // 1280 x 720
    expect(sizeOf((await toJpeg(jpeg, "jpg", undefined, 640))!)).toEqual([640, 360]);
  });
});

describe("a picture that is not on the wall", () => {
  const at = () => Object.values(rooms.at(-1)!.doc!.objects).filter((o) => o.type === "photo");
  const upload = async (send: any) => ((await (await send("/api/assets", PNG)).json()) as any).asset as string;
  const hang = async (r: Awaited<ReturnType<typeof aRoom>>, asset: string) => {
    const ws = new WebSocket(`${r.base.replace("http", "ws")}/ws`, { headers: { cookie: `room=${r.room.members!.a.key}`, origin: r.base } } as any);
    await new Promise((ok) => (ws.onopen = ok));
    const said = new Promise<any>((ok) => (ws.onmessage = (e) => JSON.parse(String(e.data)).t === "ack" && ok(JSON.parse(String(e.data)))));
    ws.send(JSON.stringify({ t: "ops", cid: "photo:1", ops: [{ op: "put", obj: { id: "p1", type: "photo", x: 1, y: 1, w: 90, h: 90, rot: 0, props: { asset, ar: 1 } } }] }));
    await said;
    ws.close();
  };

  test("waits for the phone that sent it, for days if need be", async () => {
    let now = Date.now();
    const r = await aRoom({ now: () => now });
    const asset = await upload(r.send); // it went up, but the line was gone before it could be hung
    now += 3 * DAY;
    r.room.store.drainPendingDeletes(r.room.doc, now); // what the room does every quarter of an hour
    r.room.store.reconcileAssetsOnDisk(r.room.doc, now);
    await hang(r, asset);
    expect(at().length).toBe(1);
  });

  test("but not for ever", async () => {
    const r = await aRoom();
    const asset = await upload(r.send);
    r.room.store.drainPendingDeletes(r.room.doc, Date.now() + 31 * DAY);
    expect(existsSync(join(r.room.store.assetsDir, asset))).toBe(false);
  });

  test("is still there after an older copy of the room was put back, and then the newest one again", async () => {
    let now = Date.now() - DAY;
    const first = await aRoom({ now: () => now });
    const old = first.room.store.backup(now);
    now += DAY;
    const asset = await upload(first.send);
    await hang(first, asset);
    const newest = first.room.store.backup(now);
    /** The same pictures, with that copy of the room put in place. */
    const withCopy = async (copy: string, from: string) => {
      const data = mkdtempSync(join(tmpdir(), "room-pictures-"));
      cpSync(join(from, "assets"), join(data, "assets"), { recursive: true });
      const added = new Date(now - 5 * HOUR); // the picture was added five hours ago
      if (existsSync(join(data, "assets", asset))) utimesSync(join(data, "assets", asset), added, added);
      copyFileSync(copy, join(data, "room.db"));
      return aRoom({ now: () => now }, data);
    };
    const before = await withCopy(old, first.data);
    expect(at().length).toBe(0);
    const again = await withCopy(newest, before.data);
    expect(at().length).toBe(1);
    expect((await fetch(`${again.base}/assets/${asset}`, { headers: { cookie: `room=${again.room.members!.b.key}` } })).status).toBe(200);
  });
});

/** Width and height, as the JPEG itself says. */
function sizeOf(b: Uint8Array): [number, number] {
  let at = 2;
  while (at < b.length) {
    const kind = b[at + 1]!;
    if (kind >= 0xc0 && kind <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(kind)) return [(b[at + 7]! << 8) | b[at + 8]!, (b[at + 5]! << 8) | b[at + 6]!];
    at += 2 + ((b[at + 2]! << 8) | b[at + 3]!);
  }
  return [0, 0];
}

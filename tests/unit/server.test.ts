import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startRoom, type Room } from "../../src/server/room";
import { readKVReadOnly } from "../../src/server/store";
import { FRAME_MAY, type ToClient } from "../../src/shared/protocol";

const dirs: string[] = [];
const rooms: Room[] = [];

function tempDir() {
  const d = mkdtempSync(join(tmpdir(), "room-test-"));
  dirs.push(d);
  return d;
}

/** A tiny built room, so the server has something to serve. */
function fakeDist() {
  const dist = tempDir();
  mkdirSync(join(dist, "client/fonts"), { recursive: true });
  mkdirSync(join(dist, "kit"), { recursive: true });
  mkdirSync(join(dist, "activities/chess"), { recursive: true });
  writeFileSync(join(dist, "client/index.html"), "<!doctype html><title>room</title>");
  writeFileSync(join(dist, "client/setup.html"), "<!doctype html><title>setup</title>");
  writeFileSync(join(dist, "client/app.js"), "console.log(1)");
  writeFileSync(join(dist, "kit/kit.js"), "export {}");
  writeFileSync(join(dist, "activities/chess/index.html"), "<!doctype html>chess");
  writeFileSync(join(dist, "activities/chess/manifest.json"), JSON.stringify({ name: "Chess", icon: "♟", w: 420, h: 470 }));
  return dist;
}

async function open(data = tempDir(), dist = fakeDist(), extra = {}) {
  const room = await startRoom({ data, dist, port: 0, actPort: 0, quiet: true, ...extra });
  rooms.push(room);
  return { room, data, dist, base: `http://127.0.0.1:${room.port}`, act: `http://127.0.0.1:${room.actPort}` };
}

async function openSetUp(data?: string, dist?: string, extra = {}) {
  const ctx = await open(data, dist, extra);
  if (!ctx.room.members) ctx.room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  const m = ctx.room.members!;
  return { ...ctx, cookie: { a: `room=${m.a.key}`, b: `room=${m.b.key}` } };
}

/** A connected device that remembers everything it was told. */
function device(base: string, cookie: string, origin = base) {
  const got: ToClient[] = [];
  const waiters: { want: (m: ToClient) => boolean; done: (m: ToClient) => void }[] = [];
  const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie, origin } } as any);
  ws.onmessage = (e) => {
    const m = JSON.parse(String(e.data)) as ToClient;
    got.push(m);
    for (const w of [...waiters]) if (w.want(m)) (waiters.splice(waiters.indexOf(w), 1), w.done(m));
  };
  const next = <T extends ToClient["t"]>(t: T, also: (m: any) => boolean = () => true) =>
    new Promise<Extract<ToClient, { t: T }>>((done, fail) => {
      const want = (m: ToClient) => m.t === t && also(m);
      const have = got.find(want);
      if (have) return done(have as any);
      const timer = setTimeout(() => fail(new Error(`never heard "${t}"`)), 2000);
      waiters.push({ want, done: (m) => (clearTimeout(timer), done(m as any)) });
    });
  const send = (m: any) => ws.send(JSON.stringify(m));
  const closed = new Promise<void>((r) => (ws.onclose = () => r()));
  return { ws, got, next, send, closed };
}

const noteOp = (id: string) => ({
  op: "put",
  obj: { id, type: "note", v: 1, x: 100, y: 100, w: 200, h: 180, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { text: "hello", paper: 1 } },
});

afterEach(async () => {
  for (const r of rooms.splice(0)) await r.stop().catch(() => {});
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("only two people get in", () => {
  test("a stranger sees a closed door everywhere, including with malformed cookies", async () => {
    const { base, act } = await openSetUp();
    for (const path of ["/", "/app.js", "/assets/x.jpg", "/api/link", "/api/snapshots", "/setup", "/enter?k=wrong"]) {
      const res = await fetch(base + path, { redirect: "manual" });
      expect(res.status).toBe(401);
      expect(await res.text()).not.toContain("Ana");
    }
    const malformed = await fetch(base + "/", { headers: { cookie: "room=%E0%A4%A" } });
    expect(malformed.status).toBe(401);
    expect((await fetch(act + "/chess/index.html")).status).toBe(401);
  });

  test("a private link signs a device in and remembers it", async () => {
    const { base, room } = await openSetUp();
    const res = await fetch(room.links(base)!.b, { redirect: "manual" });
    expect(res.status).toBe(302);
    const cookie = res.headers.get("set-cookie")!;
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("Max-Age=34560000");
    const home = await fetch(base + "/", { headers: { cookie: cookie.split(";")[0]! } });
    expect(home.status).toBe(200);
    expect(home.headers.get("content-security-policy")).toContain(`frame-src http://127.0.0.1:${room.actPort}`);
  });

  test("the first visit sets the room up exactly once", async () => {
    const { base, room } = await open();
    const k = room.setupToken!;
    const door = async (path: string) => (await (await fetch(base + path)).text()).match(/<p[^>]*>(.*)<\/p>/)![1];
    // (whoever is there first is told how to get in, and only then is it a private place)
    expect(await door("/")).toBe("This is a private place. If it is yours, open the setup link that the room printed when it started.");
    expect((await fetch(`${base}/setup?k=nope`)).status).toBe(401);
    expect((await fetch(`${base}/setup?k=${k}`)).status).toBe(200);
    const post = (body: any) => fetch(`${base}/api/setup`, { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify(body) });
    expect((await post({ k, a: { name: "Ana" }, b: { name: "" } })).status).toBe(400);
    const ok = await post({ k, room: "Nest", a: { name: "Ana" }, b: { name: "Ben" } });
    expect(ok.status).toBe(200);
    const { links } = (await ok.json()) as any;
    expect(links.a).toContain("/enter?k=");
    expect(links.a).not.toBe(links.b);
    expect(room.doc!.name).toBe("Nest");
    // (nothing to play in a room that was not told of a Music app, so no record player is put out)
    expect(Object.values(room.doc!.objects).map((o) => o.props.kind)).not.toContain("record-player");
    // the setup door is now closed for good, and says why
    expect(await door(`/setup?k=${k}`)).toBe("This room has been set up already. Each of you comes in with your own key.");
    expect(await door("/")).toBe("This is a private place.");
    expect((await fetch(`${base}/setup?k=${k}`)).status).toBe(401);
    expect((await post({ k, a: { name: "X" }, b: { name: "Y" } })).status).toBe(401);
  });

  test("another site cannot open the room's live connection, even with the cookie", async () => {
    const { base, cookie, room } = await openSetUp();
    const fromActivityFrame = device(base, cookie.a, `http://127.0.0.1:${room.actPort}`);
    await fromActivityFrame.closed;
    expect(fromActivityFrame.got.length).toBe(0);
    const elsewhere = device(base, cookie.a, "https://evil.example");
    await elsewhere.closed;
    expect(elsewhere.got.length).toBe(0);
  });
});

describe("two devices share one room", () => {
  test("each is told who they are and what is in the room", async () => {
    const { base, cookie } = await openSetUp();
    const a = device(base, cookie.a);
    const hello = await a.next("welcome");
    expect(hello.me).toBe("a");
    expect(hello.people.b.name).toBe("Ben");
    expect(Object.keys(hello.doc.objects)).toContain("welcome");
    expect(hello.activities.map((x) => x.id)).toEqual(["chess"]);
    expect(hello.peers).toEqual([]);
  });

  test("what one adds, the other sees, and it is saved", async () => {
    const { base, cookie, room } = await openSetUp();
    const a = device(base, cookie.a);
    const b = device(base, cookie.b);
    await a.next("welcome");
    await b.next("welcome");
    a.send({ t: "ops", ops: [noteOp("n1")] });
    const seen = await b.next("ops", (m) => m.by !== "room");
    expect(seen.by).toBe("a");
    expect((seen.ops[0] as any).obj.props.text).toBe("hello");
    expect(room.doc!.objects.n1!.by).toBe("a");
  });

  test("the other person cannot erase it, and is put right when they try", async () => {
    const { base, cookie, room } = await openSetUp();
    const a = device(base, cookie.a);
    const b = device(base, cookie.b);
    await a.next("welcome");
    await b.next("welcome");
    a.send({ t: "ops", ops: [noteOp("n1")] });
    await b.next("ops", (m) => m.by !== "room");
    b.send({ t: "ops", ops: [{ op: "erase", id: "n1" }] });
    const fix = await b.next("fix");
    expect(fix.obj?.id).toBe("n1");
    expect(room.doc!.objects.n1).toBeDefined();
  });

  test("presence comes and goes with the device", async () => {
    const { base, cookie } = await openSetUp();
    const a = device(base, cookie.a);
    const mine = await a.next("welcome");
    const b = device(base, cookie.b);
    const hello = await b.next("welcome");
    expect(hello.peers.map((p) => p.user)).toEqual(["a"]);
    const arrived = await a.next("peer");
    expect(arrived.p.user).toBe("b");
    b.send({ t: "presence", p: { cursor: { x: 10, y: 20 }, cam: true } });
    const moved = await a.next("peer", (m) => m.p.cam === true);
    expect(moved.p.cursor).toEqual({ x: 10, y: 20 });
    b.ws.close();
    const gone = await a.next("gone");
    expect(gone.session).toBe(hello.session);
    expect(gone.session).not.toBe(mine.session);
  });

  test("typed words reach both, and are not written down anywhere", async () => {
    const { base, cookie, room, data } = await openSetUp();
    const a = device(base, cookie.a);
    const b = device(base, cookie.b);
    await a.next("welcome");
    await b.next("welcome");
    b.send({ t: "bubble", text: "  can't talk, typing  " });
    expect((await a.next("bubble")).b).toMatchObject({ user: "b", text: "can't talk, typing" });
    expect((await b.next("bubble")).b.text).toBe("can't talk, typing");
    await room.stop();
    rooms.length = 0;
    const db = Bun.file(join(data, "room.db"));
    expect(Buffer.from(await db.arrayBuffer()).includes("can't talk")).toBe(false);
  });

  test("replayed client batches are deduplicated and do not overwrite newer work, and durable acks persist immediately", async () => {
    const { base, cookie, room, data, dist } = await openSetUp();
    const a = device(base, cookie.a);
    const b = device(base, cookie.b);
    await a.next("welcome");
    await b.next("welcome");

    a.send({ t: "ops", cid: "devA:1", ops: [noteOp("n1")] });
    const ack1 = await a.next("ack", (m) => m.cid === "devA:1");
    expect(ack1.duplicate).toBeUndefined();
    expect(ack1.rev).toBeGreaterThan(0);

    // Durable immediately on ack (even without waiting 400ms or calling graceful stop)
    expect(room.store.loadDoc()!.objects.n1).toBeDefined();

    // B edits the note to a newer value
    b.send({ t: "ops", cid: "devB:1", ops: [{ op: "patch", id: "n1", props: { text: "newer from Ben" } }] });
    await b.next("ack", (m) => m.cid === "devB:1");

    // A replays an earlier patch cid that had already been applied before B's edit
    a.send({ t: "ops", cid: "devA:2", ops: [{ op: "patch", id: "n1", props: { text: "stale from Ana" } }] });
    await a.next("ack", (m) => m.cid === "devA:2");
    b.send({ t: "ops", cid: "devB:2", ops: [{ op: "patch", id: "n1", props: { text: "final from Ben" } }] });
    await b.next("ack", (m) => m.cid === "devB:2");

    // Replaying devA:2 after reconnect must NOT overwrite "final from Ben"
    a.send({ t: "ops", cid: "devA:2", ops: [{ op: "patch", id: "n1", props: { text: "stale from Ana" } }] });
    const dup = await a.next("ack", (m) => m.cid === "devA:2" && m.duplicate === true);
    expect(dup.duplicate).toBe(true);
    expect(room.doc!.objects.n1!.props.text).toBe("final from Ben");

    // Simultaneous singleton activity creation merges into one canonical board, remaps dependent ops, and persists remaps on duplicate replay
    const chessPut = (id: string) => ({
      op: "put",
      obj: { id, type: "activity", v: 1, x: 100, y: 100, w: 420, h: 470, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { activity: "chess", state: {} } },
    });
    a.send({ t: "ops", cid: "writerA1:1", writer: "writerA1", seq: 1, ops: [chessPut("c-a")] });
    await a.next("ack", (m) => m.cid === "writerA1:1");
    const mergeBatch = [chessPut("c-b"), { op: "patch", id: "c-b", state: { moves: ["e4"], rev: 1 } }];
    b.send({ t: "ops", cid: "writerB1:1", writer: "writerB1", seq: 1, ops: mergeBatch });
    const ackB = await b.next("ack", (m) => m.cid === "writerB1:1");
    const boards = Object.values(room.doc!.objects).filter((o) => o.type === "activity" && o.props.activity === "chess");
    expect(boards.length).toBe(1);
    expect(ackB.remaps).toEqual({ "c-b": "c-a" });
    expect(room.doc!.objects["c-a"]!.props.state.moves).toEqual(["e4"]);

    // Lost-ack duplicate replay of the singleton merge STILL returns the persisted remaps
    b.send({ t: "ops", cid: "writerB1:1", writer: "writerB1", seq: 1, ops: mergeBatch });
    const dupMerge = await b.next("ack", (m) => m.cid === "writerB1:1" && m.duplicate === true);
    expect(dupMerge.remaps).toEqual({ "c-b": "c-a" });

    // Durable per-writer watermark rejects stale replay (with valid >=6-char writer ID) and detects CID hash conflicts BEFORE watermark fallback
    a.send({ t: "ops", cid: "writerA1:2", writer: "writerA1", seq: 2, ops: [{ op: "patch", id: "n1", props: { text: "v2" } }] });
    await a.next("ack", (m) => m.cid === "writerA1:2");
    a.send({ t: "ops", cid: "writerA1:1", writer: "writerA1", seq: 1, ops: [chessPut("c-a")] });
    const oldDup = await a.next("ack", (m) => m.cid === "writerA1:1" && m.duplicate === true);
    expect(oldDup.duplicate).toBe(true);
    // Conflicting payload under retained CID is caught as conflict (even when seq < last_seq)
    expect(room.store.checkDedup("a", { cid: "writerA1:1", writer: "writerA1", seq: 1, hash: "different-hash" }).status).toBe("conflict");

    // Nonexistent photo assets are rejected by server validation
    a.send({
      t: "ops",
      cid: "writerA1:3",
      writer: "writerA1",
      seq: 3,
      ops: [{ op: "put", obj: { ...noteOp("fake-photo").obj, type: "photo", props: { asset: "aaaaaaaaaaaaaaaaaaaaaaaa.png", ar: 1 } } }],
    });
    const fakeAck = await a.next("ack", (m) => m.cid === "writerA1:3");
    expect(room.doc!.objects["fake-photo"]).toBeUndefined();
    expect(fakeAck.fixes?.some((f) => f.id === "fake-photo" && f.obj === null)).toBe(true);
    expect(fakeAck.changed).toBe(false);

    // No-op batch does not advance rev and marks changed: false
    const revBeforeNoop = fakeAck.rev;
    a.send({
      t: "ops",
      cid: "writerA1:4",
      writer: "writerA1",
      seq: 4,
      ops: [{ op: "patch", id: "n1", props: { text: "v2" } }],
    });
    const noopAck = await a.next("ack", (m) => m.cid === "writerA1:4");
    expect(noopAck.rev).toBe(revBeforeNoop);
    expect(noopAck.changed).toBe(false);

    // Compact per-writer watermarks are retained permanently (never pruned on age) so old replays stay duplicates
    expect(room.store.checkDedup("a", { writer: "writerA1", seq: 4, hash: "other" }).status).toBe("conflict");
    expect(room.store.checkDedup("a", { writer: "writerA1", seq: 3, hash: "any" }).status).toBe("duplicate");

    // Startup/periodic asset reconciliation cleans stale .tmp.* fragments (>5m) and untracked unreferenced files (>30 days), keeping fresh files
    const tmpOld = join(room.store.assetsDir, "deadbeef1234567890abcdef.png.tmp.999.1");
    const orphanOld = join(room.store.assetsDir, "111111111111111111111111.png");
    const freshOrphan = join(room.store.assetsDir, "222222222222222222222222.png");
    writeFileSync(tmpOld, new Uint8Array([1, 2, 3]));
    writeFileSync(orphanOld, new Uint8Array([4, 5, 6]));
    writeFileSync(freshOrphan, new Uint8Array([7, 8, 9]));
    const monthLater = Date.now() + 31 * 24 * 3600 * 1000;
    // Set mtime of freshOrphan to "now" (monthLater - 1000) so only tmpOld and orphanOld are expired relative to monthLater
    const { utimesSync } = await import("node:fs");
    utimesSync(freshOrphan, monthLater / 1000, monthLater / 1000);
    expect(room.store.reconcileAssetsOnDisk(room.doc, monthLater)).toBe(2);
    expect(existsSync(tmpOld)).toBe(false);
    expect(existsSync(orphanOld)).toBe(false);
    expect(existsSync(freshOrphan)).toBe(true);

    // /api/link includes verified member and roomId
    const linkRes = await fetch(base + "/api/link", { headers: { cookie: cookie.a } });
    const linkJson = (await linkRes.json()) as any;
    expect(linkJson.me).toBe("a");
    expect(typeof linkJson.roomId).toBe("string");

    // Read-only KV accessor does not create a nonexistent directory
    const missingDir = join(tempDir(), "never-created");
    expect(readKVReadOnly(missingDir, ["members"])).toEqual({ members: null });
    expect(existsSync(missingDir)).toBe(false);
    void data;
    void dist;
  });

  test("call set-up messages are passed straight to the other device", async () => {
    const { base, cookie } = await openSetUp();
    const a = device(base, cookie.a);
    const b = device(base, cookie.b);
    const wa = await a.next("welcome");
    const wb = await b.next("welcome");
    a.send({ t: "rtc", to: wb.session, data: { sdp: "offer" } });
    const got = await b.next("rtc");
    expect(got).toMatchObject({ from: wa.session, user: "a", data: { sdp: "offer" } });
  });
});

describe("the room exists whether or not anyone is in it", () => {
  test("the saved room is still one plain JSON text that an older version can read", async () => {
    const { base, cookie, room } = await openSetUp();
    const a = device(base, cookie.a);
    await a.next("welcome");
    a.send({ t: "ops", cid: "devA:1", ops: [{ op: "put", obj: { ...noteOp("d1").obj, type: "activity", props: { activity: "draw", state: { "e:one": { t: "你好" } } } } }] });
    await a.next("ack", (m) => m.cid === "devA:1");
    a.send({ t: "ops", cid: "devA:2", ops: [{ op: "patch", id: "d1", state: { "e:one": null, "e:two": { x: 2 } } }] });
    await a.next("ack", (m) => m.cid === "devA:2");
    const now = JSON.stringify(room.doc);
    expect(JSON.stringify(JSON.parse(room.store.get("doc")!))).toBe(now);
    const day = room.store.db.query<{ doc: string }, []>("SELECT doc FROM snapshots").get()!;
    expect(JSON.stringify(JSON.parse(day.doc))).toBe(now);
    expect(room.doc!.schema).toBe(3);
    expect(room.doc!.objects.d1!.v).toBe(1);
  });

  test("it comes back identical after the server restarts", async () => {
    const first = await openSetUp();
    const a = device(first.base, first.cookie.a);
    await a.next("welcome");
    a.send({
      t: "ops",
      ops: [noteOp("n1"), { op: "put", obj: { ...noteOp("c1").obj, type: "activity", props: { activity: "chess", state: { moves: ["e4", "e5"] } } } }],
    });
    a.send({ t: "ping", c: 1 });
    await a.next("pong");
    const before = JSON.stringify(first.room.doc);
    const key = first.room.members!.a.key;
    await first.room.stop();
    rooms.length = 0;

    const again = await open(first.data, first.dist);
    expect(JSON.stringify(again.room.doc)).toBe(before);
    expect(again.room.doc!.objects.c1!.props.state.moves).toEqual(["e4", "e5"]);
    expect(again.room.members!.a.key).toBe(key); // devices stay signed in
    expect(again.room.setupToken).toBeNull();
  });

  test("a snapshot is kept for the day, and erasing reaches into it", async () => {
    const { base, cookie, room } = await openSetUp();
    const a = device(base, cookie.a);
    await a.next("welcome");
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0, 0, 0, 0, 0]);
    const up = await fetch(base + "/api/assets", { method: "POST", headers: { cookie: cookie.a, origin: base }, body: png });
    const { asset } = (await up.json()) as any;
    expect(asset).toMatch(/^[a-f0-9]{24}\.png$/);
    expect((await fetch(`${base}/assets/${asset}`, { headers: { cookie: cookie.b } })).status).toBe(200);

    a.send({ t: "ops", ops: [{ op: "put", obj: { ...noteOp("p1").obj, type: "photo", props: { asset, ar: 1 } } }] });
    a.send({ t: "ping", c: 1 });
    await a.next("pong");
    await Bun.sleep(600); // let the save happen
    const snaps = room.store.snapshots();
    expect(snaps.length).toBe(1);
    expect(snaps[0]!.kind).toBe("day");
    expect(room.store.snapshot(snaps[0]!.id)!.objects.p1).toBeDefined();
    expect(readdirSync(room.store.assetsDir)).toEqual([asset]);

    a.send({ t: "ops", ops: [{ op: "erase", id: "p1" }] });
    a.send({ t: "ping", c: 2 });
    await a.next("pong", (m) => m.c === 2);
    expect(room.store.snapshot(snaps[0]!.id)!.objects.p1).toBeUndefined();
    expect(readdirSync(room.store.assetsDir)).toEqual([]);
  });

  test("a whole-room backup is written", async () => {
    const { room } = await openSetUp();
    const file = room.store.backup(Date.now());
    expect(existsSync(file)).toBe(true);
  });
});

describe("uploads", () => {
  test("only real pictures are stored", async () => {
    const { base, cookie } = await openSetUp();
    const res = await fetch(base + "/api/assets", { method: "POST", headers: { cookie: cookie.a, origin: base }, body: "<script>alert(1)</script>" });
    expect(res.status).toBe(415);
  });

  test("files outside the room cannot be read through it", async () => {
    const { base, cookie } = await openSetUp();
    for (const p of ["/assets/..%2Froom.db", "/assets/../room.db", "/..%2F..%2Fpackage.json"]) {
      const res = await fetch(base + p, { headers: { cookie: cookie.a } });
      expect([401, 404]).toContain(res.status);
    }
  });
});

describe("the activity frame", () => {
  test("serves activities from their own address, locked down", async () => {
    const { act, base, cookie } = await openSetUp();
    const res = await fetch(act + "/chess/", { headers: { cookie: cookie.a } });
    expect(res.status).toBe(200);
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toMatch(/connect-src 'self' *;/); // its own files and nothing else: the room is at another address
    expect(csp).toContain(`frame-ancestors ${base}`);
    expect((await fetch(act + "/kit/kit.js", { headers: { cookie: cookie.a } })).status).toBe(200);
  });

  test("a new activity dropped into the data folder appears without a restart", async () => {
    const { base, cookie, data, act } = await openSetUp();
    mkdirSync(join(data, "activities/cards"), { recursive: true });
    writeFileSync(join(data, "activities/cards/index.html"), "<!doctype html>cards");
    writeFileSync(
      join(data, "activities/cards/manifest.json"),
      JSON.stringify({ name: "Cards", icon: "🂡", net: { frame: ["https://example.com", "javascript:alert(1)"] } }),
    );
    const a = device(base, cookie.a);
    const hello = await a.next("welcome");
    expect(hello.activities.map((x) => x.id)).toEqual(["chess", "cards"]);
    const res = await fetch(act + "/cards/", { headers: { cookie: cookie.a } });
    expect(await res.text()).toContain("cards");
    const csp = res.headers.get("content-security-policy")!;
    expect(csp).toContain("frame-src https://example.com;");
    expect(csp).not.toContain("javascript");
  });

  test("an activity may ask for sound and the whole screen, and never for the camera, the microphone or where you are", async () => {
    const { base, cookie, data, act } = await openSetUp();
    const add = (id: string, manifest: object) => {
      mkdirSync(join(data, "activities", id), { recursive: true });
      writeFileSync(join(data, "activities", id, "index.html"), "<!doctype html>");
      writeFileSync(join(data, "activities", id, "manifest.json"), JSON.stringify(manifest));
    };
    add("radio", { allow: ["autoplay", "camera", "microphone", "geolocation", "display-capture", "fullscreen; camera *", 7, "fullscreen"], net: { connect: ["https://example.com", "http://plain.example"] } });
    add("odd", { allow: "camera" });
    add("quiet", {});
    const hello = await device(base, cookie.a).next("welcome");
    const allow = Object.fromEntries(hello.activities.map((x) => [x.id, x.allow]));
    expect(allow.radio).toEqual(["autoplay", "fullscreen"]);
    expect(allow.odd).toEqual([]);
    expect(allow.quiet).toEqual([]);
    const csp = (await fetch(act + "/radio/", { headers: { cookie: cookie.a } })).headers.get("content-security-policy")!;
    expect(csp).toMatch(/connect-src 'self' https:\/\/example\.com;/);
  });

  test("the map asks the servers that were named for it, and only those; also when the pictures are spread over several", async () => {
    const dist = fakeDist();
    mkdirSync(join(dist, "activities/map"), { recursive: true });
    writeFileSync(join(dist, "activities/map/index.html"), "<!doctype html>map");
    writeFileSync(join(dist, "activities/map/manifest.json"), JSON.stringify({ name: "Map", net: { img: ["https://tile.example"], connect: ["https://find.example"] } }));
    const asks = async (map: object) => {
      const { act, cookie } = await openSetUp(undefined, dist, { map });
      const csp = (await fetch(act + "/map/", { headers: { cookie: cookie.a } })).headers.get("content-security-policy")!;
      return ["img", "connect"].map((k) => csp.match(new RegExp(`${k}-src ([^;]*)`))![1]!.split(" ").filter((s) => s.startsWith("https:")));
    };
    expect(await asks({})).toEqual([["https://tile.example"], ["https://find.example"]]);
    expect(await asks({ tiles: "https://{s}.maps.example/{z}/{x}/{y}.png?key=1", finder: "off" })).toEqual([["https://*.maps.example"], []]);
    expect(await asks({ finder: "https://places.example:8080/search" })).toEqual([["https://tile.example"], ["https://places.example:8080"]]);
  });

  test("an address for the map that is none is named, and the room does not open with it", () => {
    const env = { ...process.env, ROOM_DIST: fakeDist(), ROOM_DATA: "/nowhere", ROOM_MAP_FINDER: "off", ROOM_MAP_TILES: "maps.example/{z}/{x}/{y}.png" };
    const { exitCode, stderr } = Bun.spawnSync(["bun", join(import.meta.dir, "../../src/server/main.ts")], { env });
    expect([exitCode, stderr.toString()]).toEqual([1, "MAP_TILES has to be a whole address, with https:// in front, and this is not one: maps.example/{z}/{x}/{y}.png\n"]);
  });

  test("the film frame may do exactly what it could before", async () => {
    const manifest = await Bun.file(join(import.meta.dir, "../../src/activities/video/manifest.json")).json();
    expect(FRAME_MAY.filter((x) => manifest.allow.includes(x)).join("; ")).toBe("autoplay; fullscreen; encrypted-media; picture-in-picture");
  });

  test("serves compressible assets gzipped and caches build-matched versioned assets immutably", async () => {
    const { base, act, cookie, dist } = await openSetUp(undefined, undefined, { build: "abc123" });
    const bigJs = "export const x = " + JSON.stringify("hello-room-".repeat(300)) + ";";
    writeFileSync(join(dist, "client/app.js"), bigJs);
    const res = await fetch(base + "/app.js?v=abc123", { headers: { cookie: cookie.a, "accept-encoding": "gzip" } });
    expect(res.status).toBe(200);
    expect(res.headers.get("content-encoding")).toBe("gzip");
    expect(res.headers.get("vary")).toBe("Accept-Encoding");
    expect(res.headers.get("cache-control")).toContain("immutable");
    expect(await res.text()).toBe(bigJs);

    // Mismatched version query is NOT marked immutable
    const staleRes = await fetch(base + "/app.js?v=wrong", { headers: { cookie: cookie.a } });
    expect(staleRes.headers.get("cache-control")).toBe("no-cache");

    const kitRes = await fetch(act + "/kit/kit.js?v=abc123", { headers: { cookie: cookie.a } });
    expect(kitRes.status).toBe(200);
    expect(kitRes.headers.get("cache-control")).toContain("immutable");

    const chessRes = await fetch(act + "/chess/index.html?v=abc123", { headers: { cookie: cookie.a } });
    expect(chessRes.status).toBe(200);
    expect(chessRes.headers.get("cache-control")).toContain("immutable");
  });

  test("server enforces relayOnly in welcome when TURN is configured without STUN", async () => {
    const { base, cookie } = await openSetUp(undefined, undefined, { turnSecret: "s3cret", turnUrls: ["turn:127.0.0.1:3478"] });
    const a = device(base, cookie.a);
    const hello = await a.next("welcome");
    expect(hello.relayOnly).toBe(true);
    expect(hello.roomId).toBeTruthy();
  });
});

describe("what the room notices by itself", () => {
  test("a device that was already in the room gets fresh passes for the call relay when someone else arrives", async () => {
    const { base, cookie } = await openSetUp(undefined, undefined, { turnSecret: "s3cret", turnUrls: ["turn:127.0.0.1:3478"] });
    const a = device(base, cookie.a);
    const first = await a.next("welcome");
    const pass = first.ice.find((i) => i.username)!;
    expect(Number(pass.username!.split(":")[0])).toBeGreaterThan(Date.now() / 1000 + 23 * 3600);
    const b = device(base, cookie.b);
    await b.next("welcome");
    const again = await a.next("ice");
    const fresh = again.ice.find((i) => i.username)!;
    expect(fresh.username!.split(":")[1]).toBe(first.session); // still this device's own pass
    expect(Number(fresh.username!.split(":")[0])).toBeGreaterThanOrEqual(Number(pass.username!.split(":")[0]));
    expect(fresh.credential).toBeTruthy();
    // the one who just arrived has theirs in the welcome, and is not sent a second set
    await new Promise((r) => setTimeout(r, 80));
    expect(b.got.filter((m) => m.t === "ice")).toEqual([]);
  });

  test("a day both were here is remembered once, and only the room can say so", async () => {
    let clock = new Date(2026, 1, 14, 21, 0).getTime();
    const { base, cookie, room } = await openSetUp(undefined, undefined, { now: () => clock });
    const a = device(base, cookie.a);
    expect((await a.next("welcome")).doc.together).toEqual([]);
    // one person alone is not "together", and a browser cannot claim a day
    a.send({ t: "ops", ops: [{ op: "together", day: "2020-01-01" }] });
    const b = device(base, cookie.b);
    const hello = await b.next("welcome");
    const lit = await a.next("ops", (m) => m.by === "room");
    expect(lit.ops).toEqual([{ op: "together", day: "2026-02-14" }]);
    expect([...hello.doc.together, ...(await b.next("ops", (m) => m.by === "room")).ops.map((o: any) => o.day)]).toEqual(["2026-02-14"]);
    // a second device the same evening, and staying past midnight, add nothing
    clock = new Date(2026, 1, 15, 1, 30).getTime();
    const phone = device(base, cookie.a);
    expect((await phone.next("welcome")).doc.together).toEqual(["2026-02-14"]);
    expect(room.doc!.together).toEqual(["2026-02-14"]);
  });

  test("each person's time zone is kept, so the other can see their hour", async () => {
    const { base, cookie, room } = await openSetUp();
    const a = device(base, cookie.a);
    const b = device(base, cookie.b);
    await a.next("welcome");
    await b.next("welcome");
    a.send({ t: "zone", tz: "Australia/Perth" });
    const told = await b.next("people");
    expect(told.people.a.tz).toBe("Australia/Perth");
    expect(told.people.b.tz).toBeUndefined();
    a.send({ t: "zone", tz: "Not/A_Zone" });
    a.send({ t: "zone", tz: "<script>" });
    a.send({ t: "ping", c: 1 });
    await a.next("pong");
    expect(room.members!.a.tz).toBe("Australia/Perth");
    expect(JSON.stringify(told)).not.toContain("key");
  });
});

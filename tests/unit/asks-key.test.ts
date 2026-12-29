// The key the helper goes by: put in by one of the two, in the room, taken out by either, and never given back to anybody.
import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Trouble, type Helper } from "../../src/server/asks-helper";
import { startRoom, type Room } from "../../src/server/room";
import type { ToClient } from "../../src/shared/protocol";

const KEY = "sk-ant-pretend-789";
const OTHER = "sk-ant-pretend-210";

const dirs: string[] = [];
const rooms: Room[] = [];
const tempDir = () => {
  const d = mkdtempSync(join(tmpdir(), "asks-test-"));
  dirs.push(d);
  return d;
};
afterEach(async () => {
  for (const r of rooms.splice(0)) await r.stop().catch(() => {});
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

/** Claude, who takes the keys in `good`, and answers to each who asks by which key that was. */
function claude(good: string[] = [KEY]) {
  const tried: string[] = [];
  let no: Trouble | null = null;
  let until: Promise<unknown> = Promise.resolve();
  const refused = (key: string) => no ?? (good.includes(key) ? null : new Trouble("no such key", "401", undefined, "invalid x-api-key"));
  const helper = (key: string): Helper => ({
    ready: async () => !refused(key),
    async tryKey(stop) {
      tried.push(key);
      await Promise.race([until, new Promise((_, no) => stop.addEventListener("abort", () => no(stop.reason)))]);
      const e = refused(key);
      if (e) throw e;
    },
    async ask() {
      await until;
      const e = refused(key);
      if (e) throw e;
      return { answer: { changes: [], later: "", say: `by the key that ends in ${key.slice(-3)}`, look: false }, model: "pretend", read: 1, wrote: 1 };
    },
  });
  return { helper, tried, good, will: (t: Trouble | null) => (no = t), wait: (p: Promise<unknown>) => (until = p) };
}

async function open(at: ReturnType<typeof claude>, data = tempDir(), also: { askPatience?: number } = {}) {
  const dist = tempDir();
  mkdirSync(join(dist, "client"), { recursive: true });
  const lines: string[] = [];
  const room = await startRoom({ data, dist, port: 0, actPort: 0, log: (...a: any[]) => void lines.push(a.join(" ")), helper: at.helper, ...also });
  rooms.push(room);
  if (!room.members) room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  const base = `http://127.0.0.1:${room.port}`;
  /** The way the page does it. `who` null is somebody without a link. */
  const send = async (who: "a" | "b" | null, method: "PUT" | "DELETE" | "GET" | "POST", key?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(`${base}/api/helper`, {
      method,
      headers: { origin: base, ...(who ? { cookie: `room=${room.members![who].key}` } : {}), ...headers },
      body: key === undefined ? undefined : JSON.stringify({ key }),
    });
    const text = await res.text();
    return { status: res.status, text, error: text.startsWith("{") ? JSON.parse(text).error : undefined };
  };
  return { room, data, base, lines, send, file: join(data, "helper-key.json") };
}

function device(room: Room, who: "a" | "b") {
  const got: ToClient[] = [];
  const base = `http://127.0.0.1:${room.port}`;
  const ws = new WebSocket(`${base.replace("http", "ws")}/ws`, { headers: { cookie: `room=${room.members![who].key}`, origin: base } } as any);
  ws.onmessage = (e) => void got.push(JSON.parse(String(e.data)));
  const next = async (t: ToClient["t"], also: (m: any) => boolean = () => true): Promise<any> => {
    for (const end = Date.now() + 3000; Date.now() < end; await Bun.sleep(3)) {
      const i = got.findIndex((m) => m.t === t && also(m));
      if (i >= 0) return got.splice(i, 1)[0];
    }
    throw new Error(`never heard "${t}"`);
  };
  let n = 0;
  const ask = (text: string) => {
    const id = `k_${who}key${String(++n).padStart(6, "0")}`;
    ws.send(JSON.stringify({ t: "ask", id, text, x: 800, y: 300 }));
    return id;
  };
  const ended = async (id: string) => (await next("ask", (m) => m.ask.id === id && m.ask.state !== "waiting")).ask.say as string;
  return { got, next, ask, ended };
}

/** Everything in the room's folder but the key's own file, as it lies there. */
function everythingIn(data: string): string {
  const all = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? all(join(d, e.name)) : [join(d, e.name)]));
  return all(data).filter((f) => !f.endsWith("helper-key.json")).map((f) => readFileSync(f, "latin1")).join("\n");
}

describe("a key for the helper", () => {
  test("a room begins with none. One of them puts one in, both hear whose it is, it serves both, and either takes it out", async () => {
    const at = claude();
    const { room, send, file } = await open(at);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    for (const d of [ana, ben]) expect(await d.next("welcome")).toMatchObject({ helper: false, helperOf: null });
    expect(await ana.ended(ana.ask("a lamp"))).toMatch(/nobody is there to help/);

    expect((await send("a", "PUT", `  ${KEY}\n`)).status).toBe(200);
    for (const d of [ana, ben]) expect(await d.next("helper")).toEqual({ t: "helper", ready: true, of: "a" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    for (const d of [ana, ben]) expect(await d.ended(d.ask("a lamp"))).toBe("by the key that ends in 789");
    expect(await device(room, "b").next("welcome")).toMatchObject({ helper: true, helperOf: "a" });

    expect((await send("b", "DELETE")).status).toBe(200);
    for (const d of [ana, ben]) expect(await d.next("helper")).toEqual({ t: "helper", ready: false, of: null });
    expect(existsSync(file)).toBe(false);
    expect(await ana.ended(ana.ask("a lamp"))).toMatch(/nobody is there to help/);
    expect((await send("a", "DELETE")).status).toBe(200); // (gone already)
  });

  test("one that Claude does not take is not kept, and whoever put it in reads why", async () => {
    const at = claude();
    const { room, send, file, lines } = await open(at);
    const ana = device(room, "a");
    await ana.next("welcome");
    for (const not of ["", "hello", "two words of it", undefined, 7, `sk-ant-${"é".repeat(20)}`, "k".repeat(401)]) expect((await send("a", "PUT", not)).error).toMatch(/does not look like a key/);
    expect(at.tried).toEqual([]);
    expect(await send("a", "PUT", OTHER)).toMatchObject({ status: 422, error: expect.stringMatching(/does not know this key/) });
    at.will(new Trouble("turned away", "402", undefined, "Your credit balance is too low."));
    expect((await send("a", "PUT", KEY)).error).toBe("claude knows this key, but says: Your credit balance is too low.");
    at.will(new Trouble("busy", "529"));
    expect((await send("a", "PUT", KEY)).error).toMatch(/too busy/);
    at.will(new Trouble("broken", "no connection"));
    expect((await send("a", "PUT", KEY)).error).toMatch(/cannot reach claude/);
    expect(existsSync(file)).toBe(false);
    expect(ana.got.some((m) => m.t === "helper")).toBe(false);
    expect(lines.filter((l) => l.includes("not taken")).map((l) => l.replace(/^.*?helper: /, ""))).toEqual([
      "a key was not taken: no such key: 401",
      "a key was not taken: turned away: 402",
      "a key was not taken: busy: 529",
      "a key was not taken: broken: no connection",
    ]);
  });

  test("another one takes its place, but not while that is no good", async () => {
    const at = claude([KEY, OTHER]);
    const { room, send, file } = await open(at);
    const ben = device(room, "b");
    await ben.next("welcome");
    await send("a", "PUT", KEY);
    expect((await send("b", "PUT", "sk-ant-nobody-knows-it")).status).toBe(422);
    expect(await ben.ended(ben.ask("one"))).toBe("by the key that ends in 789");
    expect((await send("b", "PUT", OTHER)).status).toBe(200);
    expect(await ben.next("helper", (m) => m.of === "b")).toMatchObject({ ready: true });
    expect(await ben.ended(ben.ask("two"))).toBe("by the key that ends in 210");
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual({ key: OTHER, by: "b" });
    expect(readdirSync(join(file, "..")).filter((f) => f.startsWith("helper-key"))).toEqual(["helper-key.json"]);
  });

  test("what is being done by the old one is done, and the next thing goes by the new one", async () => {
    const at = claude([KEY, OTHER]);
    const { room, send } = await open(at);
    const ana = device(room, "a");
    await ana.next("welcome");
    await send("a", "PUT", KEY);
    let go = () => {};
    at.wait(new Promise<void>((done) => (go = done)));
    const asked = [ana.ask("one"), ana.ask("two")];
    await ana.next("ask", (m) => m.ask.id === asked[1]);
    await Bun.sleep(20);
    at.wait(Promise.resolve());
    expect((await send("b", "PUT", OTHER)).status).toBe(200);
    go();
    expect(await ana.ended(asked[0]!)).toBe("by the key that ends in 789");
    expect(await ana.ended(asked[1]!)).toBe("by the key that ends in 210");
  });

  test("Claude never says whether it knows a key: whoever put it in is not left waiting, and it is not kept", async () => {
    const at = claude();
    const { send, file } = await open(at, undefined, { askPatience: 40 });
    at.wait(new Promise(() => {}));
    expect((await send("a", "PUT", KEY)).error).toMatch(/cannot reach claude/);
    expect(existsSync(file)).toBe(false);
  });

  test("the room is closed while Claude is still being asked about a key: it is not kept", async () => {
    const at = claude();
    const { room, send, file } = await open(at);
    let go = () => {};
    at.wait(new Promise<void>((done) => (go = done)));
    const sent = send("a", "PUT", KEY).catch(() => null);
    for (const end = Date.now() + 2000; !at.tried.length && Date.now() < end; ) await Bun.sleep(3);
    expect(at.tried).toEqual([KEY]);
    await room.stop();
    go();
    await sent;
    await Bun.sleep(20);
    expect(existsSync(file)).toBe(false);
  });

  test("it is there again when the room is opened the next time, and Claude is not asked about it until somebody decorates", async () => {
    const at = claude();
    const first = await open(at);
    await first.send("b", "PUT", KEY);
    await first.room.stop();
    const { room, lines } = await open(at, first.data);
    const ana = device(room, "a");
    const welcome = await ana.next("welcome");
    expect([welcome.helper, welcome.helperOf]).toEqual([undefined, "b"]); // (nobody has looked yet)
    expect(at.tried).toEqual([KEY]);
    expect(await ana.ended(ana.ask("a lamp"))).toBe("by the key that ends in 789");
    expect(lines.join("\n")).toMatch(/looked for when one of them decorates/);
  });

  test("what is no key in its file is as if there was none", async () => {
    for (const not of ["", "{", "null", "7", JSON.stringify({ key: KEY }), JSON.stringify({ key: "no", by: "a" }), JSON.stringify({ key: KEY, by: "c" })]) {
      const data = tempDir();
      writeFileSync(join(data, "helper-key.json"), not);
      const { room } = await open(claude(), data);
      expect(await device(room, "a").next("welcome")).toMatchObject({ helper: false, helperOf: null });
    }
  });

  test("Claude stops taking it: both hear so, and that it is still there", async () => {
    const at = claude();
    const { room, send, file } = await open(at);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    for (const d of [ana, ben]) await d.next("welcome");
    await send("a", "PUT", KEY);
    for (const d of [ana, ben]) await d.next("helper");
    at.good.length = 0;
    expect(await ben.ended(ben.ask("a lamp"))).toMatch(/does not take the key any more/);
    for (const d of [ana, ben]) expect(await d.next("helper")).toEqual({ t: "helper", ready: false, of: "a" });
    expect(existsSync(file)).toBe(true);
  });

  test("a slip asks about the money only while the key is still taken", async () => {
    // (the first is an account with nothing on it. With the second the key may not be used here at all, and the tray says so)
    for (const [status, taken, say] of [["402", true, /anything left behind the key to pay with/], ["403", false, /does not take the key any more/]] as const) {
      const at = claude();
      const kept = at.helper;
      let no = false;
      const { room, send } = await open({ ...at, helper: (k) => ({ ...kept(k), ready: async () => !no || taken, ask: async () => Promise.reject((no = true, new Trouble("turned away", status))) }) });
      const ana = device(room, "a");
      await ana.next("welcome");
      await send("a", "PUT", KEY);
      await ana.next("helper");
      expect(await ana.ended(ana.ask("a lamp"))).toMatch(say);
    }
  });

  test("taken out while something is being done and something else waits: neither is, and both say so", async () => {
    const at = claude();
    const { room, send } = await open(at);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    for (const d of [ana, ben]) await d.next("welcome");
    await send("a", "PUT", KEY);
    at.wait(new Promise(() => {}));
    const asked = [ana.ask("one"), ana.ask("two")];
    await ana.next("ask", (m) => m.ask.id === asked[1]);
    await Bun.sleep(20);
    await send("b", "DELETE");
    for (const id of asked) expect(await ana.ended(id)).toMatch(/nobody is there to help/);
  });

  // (root may write into every folder, so there is nothing to see where the tests are run as root)
  test.skipIf(process.getuid?.() === 0)("the room cannot write it down, or cannot throw it away: it says so, and everything is as it was", async () => {
    const at = claude([KEY, OTHER]);
    const { room, send, data, file } = await open(at);
    const ana = device(room, "a");
    await ana.next("welcome");
    chmodSync(data, 0o500);
    try {
      expect(await send("a", "PUT", KEY)).toMatchObject({ status: 422, error: expect.stringMatching(/could not keep it/) });
      expect(await ana.ended(ana.ask("a lamp"))).toMatch(/nobody is there to help/);
      chmodSync(data, 0o700);
      await send("a", "PUT", KEY);
      chmodSync(data, 0o500);
      expect(await send("a", "PUT", OTHER)).toMatchObject({ status: 422, error: expect.stringMatching(/could not keep it/) });
      expect(await send("a", "DELETE")).toMatchObject({ status: 422, error: expect.stringMatching(/could not throw the key away/) });
      expect(await ana.ended(ana.ask("a lamp"))).toBe("by the key that ends in 789");
      expect(JSON.parse(readFileSync(file, "utf8")).key).toBe(KEY);
    } finally {
      chmodSync(data, 0o700);
    }
  });

  test("only the two of them, from the room's own page, and nothing gives it back", async () => {
    const at = claude();
    const { room, base, send, file } = await open(at);
    expect((await send(null, "PUT", KEY)).status).toBe(401);
    expect((await send("a", "PUT", KEY, { origin: "https://elsewhere.example" })).status).toBe(401);
    // (a page of Ana's, in a browser that Ben's link was opened in since)
    expect((await send("b", "PUT", KEY, { "x-room-member": "a" })).status).toBe(409);
    expect((await send("a", "PUT", "k".repeat(20_000))).status).toBe(413);
    expect(at.tried).toEqual([]);
    expect((await send("a", "PUT", KEY, { "x-room-member": "a" })).text).toBe('{"ok":true}');
    expect((await send(null, "DELETE")).status).toBe(401);
    expect((await send("a", "DELETE", undefined, { origin: "https://elsewhere.example" })).status).toBe(401);
    expect(existsSync(file)).toBe(true);
    const cookie = `room=${room.members!.a.key}`;
    for (const path of ["/api/helper", "/helper-key.json", "/assets/helper-key.json", "/assets/../helper-key.json", "/assets/%2e%2e/helper-key.json", "/data/helper-key.json"]) {
      const res = await fetch(base + path, { headers: { cookie } });
      expect([path, res.status]).toEqual([path, 404]);
      expect(await res.text()).not.toContain(KEY);
    }
  });

  test("it is in nothing that is kept or said elsewhere: not the log, the room's own book and its daily copies, nor what the pages hear", async () => {
    const at = claude();
    const { room, data, send, lines } = await open(at);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    for (const d of [ana, ben]) await d.next("welcome");
    await send("a", "PUT", OTHER);
    await send("a", "PUT", KEY);
    await ana.ended(ana.ask("a lamp"));
    room.store.backup(Date.now());
    expect(existsSync(join(data, "backups"))).toBe(true);
    const again = device(room, "a");
    await again.next("music");
    const said = [everythingIn(data), lines.join("\n"), JSON.stringify([ana.got, ben.got, again.got, room.doc])].join("\n");
    expect(said).toContain("a lamp");
    for (const k of [KEY, OTHER]) expect(said).not.toContain(k);
  });
});

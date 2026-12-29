import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { connect } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Trouble, type Helper, type Question, type Reply } from "../../src/server/asks-helper";
import { keepKey } from "../../src/server/asks-key";
import { printAsks } from "../../src/server/asks-list";
import { forgetIn } from "../../src/server/forget";
import { startRoom, type Room } from "../../src/server/room";
import type { Ask } from "../../src/shared/asks";
import type { ToClient } from "../../src/shared/protocol";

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

const says = (over: Partial<{ changes: any[]; later: string; say: string; look: boolean }> = {}) => ({ changes: [], later: "", say: "", look: false, ...over });
const lampOff = { do: "piece", id: "lamp-1", lit: false };
const moreLamp = { do: "add", kind: "lamp", on: "table", u: -0.3, v: 0.7, size: 1 };

/** Their own words, of all that the helper is told. */
const wish = (q: Question) => q.words.split("Their words, between the lines:")[1]!;

/** A helper that answers what the test tells it to, when the test tells it to. */
function pretend(answer: (q: Question, n: number) => unknown | Promise<unknown> = () => says()) {
  const asked: Question[] = [];
  let here = true;
  let looks = 0;
  const helper: Helper = {
    ready: async () => (looks++, here),
    tryKey: async () => {},
    async ask(q): Promise<Reply> {
      asked.push(q);
      return { answer: await answer(q, asked.length), model: "pretend", read: 1, wrote: 1, cost: 0.01 };
    },
  };
  return { helper, asked, leave: () => (here = false), come: () => (here = true), looks: () => looks };
}

/** A room with this helper, whose key one of them has put in some time ago. With null nobody has. */
async function open(helper: Helper | null, extra: any = {}, data = tempDir()) {
  const dist = tempDir();
  mkdirSync(join(dist, "client"), { recursive: true });
  keepKey(data, helper && { key: "a-key-they-put-in", by: "a" });
  const room = await startRoom({ data, dist, port: 0, actPort: 0, quiet: true, helper: () => helper!, ...extra });
  rooms.push(room);
  if (!room.members) room.setUp({ a: { name: "Ana" }, b: { name: "Ben" } });
  return { room, data, base: `http://127.0.0.1:${room.port}` };
}

function device(room: Room, who: "a" | "b") {
  const got: ToClient[] = [];
  const base = `http://127.0.0.1:${room.port}`;
  const ws = new WebSocket(base.replace("http", "ws") + "/ws", { headers: { cookie: `room=${room.members![who].key}`, origin: base } } as any);
  ws.onmessage = (e) => void got.push(JSON.parse(String(e.data)));
  const next = async <T extends ToClient["t"]>(t: T, also: (m: any) => boolean = () => true): Promise<Extract<ToClient, { t: T }>> => {
    for (const end = Date.now() + 3000; Date.now() < end; await Bun.sleep(3)) {
      const m = got.find((m) => m.t === t && also(m));
      if (m) return m as any;
    }
    throw new Error(`never heard "${t}"`);
  };
  const send = (m: any) => ws.send(JSON.stringify(m));
  let n = 0;
  const ask = (text: string, over: any = {}) => {
    const id = `k_${who}${String(++n).padStart(6, "0")}${Math.random().toString(36).slice(2, 8)}`;
    send({ t: "ask", id, text, x: 800, y: 300, ...over });
    return id;
  };
  const ended = async (id: string): Promise<Ask> => (await next("ask", (m) => m.ask.id === id && m.ask.state !== "waiting")).ask;
  return { ws, got, next, send, ask, ended };
}
const lamps = (room: Room) => Object.values(room.doc!.objects).filter((o) => o.type === "piece" && o.props.kind === "lamp");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8Dwn4EIAAAyBAP/5tR6WQAAAABJRU5ErkJggg==", "base64");
const photo = { id: "p1", type: "photo", v: 1, x: 0, y: 0, w: 200, h: 150, rot: 0, z: 0, by: "a", at: 1, boxed: null, props: { asset: "abcdefabcdef.png", ar: 1.3 } };
describe("the record player", () => {
  const player = "record-player-1";
  /** A room with a pretend helper and a pretend Music, and a record on that both of them hear. */
  async function playing(answer: Parameters<typeof pretend>[0]) {
    const data = tempDir();
    const ctl = join(data, "ctl");
    const { room, base } = await open(pretend(answer).helper, { music: [process.execPath, join(import.meta.dir, "fake-music.ts"), "--ctl", ctl, "--secs", "60"] }, data);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    for (const d of [ana, ben]) await d.next("welcome");
    const crate = async (): Promise<any> => (await fetch(`${base}/api/music/crate?q=${encodeURIComponent("Album Two")}`, { headers: { cookie: `room=${room.members!.b.key}` } })).json();
    let c = await crate();
    for (; c.state === "looking"; c = await crate()) await Bun.sleep(20);
    const put = () => ben.send({ t: "music", ask: { do: "put", sleeve: c.sleeves[0].id } });
    /** what has been said about the player since the last time this was asked */
    const heard = async (needle: string | null) => {
      for (const d of [ana, ben]) {
        const m = await d.next("music", (m) => (m.m.on?.needle ?? null) === needle);
        d.got.splice(0, d.got.indexOf(m) + 1);
      }
    };
    const mac = () =>
      new Promise<{ state: string; listening: boolean }>((ok, no) => {
        const s = connect(ctl, () => s.write("{}"));
        s.on("data", (d) => (s.end(), ok(JSON.parse(String(d)))));
        s.on("error", no);
      });
    const quiet = async () => {
      for (const end = Date.now() + 3000; Date.now() < end; await Bun.sleep(10)) {
        const m = await mac();
        if (m.state === "paused" && !m.listening) return true;
      }
      return false;
    };
    put();
    await heard("down");
    expect(await mac()).toMatchObject({ state: "playing", listening: true });
    return { room, ana, ben, put, heard, mac, quiet };
  }
  const stands = (room: Room) => Object.values(room.doc!.objects).filter((o) => o.type === "piece" && o.props.kind === "record-player" && !o.boxed).length;

  test("put away in words, brought out, and either taken back: the record on it plays on", async () => {
    let n = 0;
    const r = await playing(() => says({ changes: [[lampOff, { do: "away", id: player }, { do: "out", id: player }][n++]] }));
    const still = async (out: number) => {
      expect(stands(r.room)).toBe(out);
      await Bun.sleep(150);
      expect(await r.mac()).toMatchObject({ state: "playing", listening: true });
      expect(r.ana.got.some((m) => m.t === "music" && m.m.on?.needle !== "down")).toBe(false);
    };
    const undo = async (id: string) => {
      r.ben.send({ t: "ask-undo", id });
      await r.ana.next("ask", (m) => m.ask.id === id && m.ask.state === "undone");
    };
    await r.ana.ended(r.ana.ask("lamp off"));
    r.ana.got.length = 0;
    await still(1);
    const away = r.ana.ask("put the record player away");
    expect(await r.ana.ended(away)).toMatchObject({ state: "done", back: true });
    await still(0);
    const out = r.ana.ask("and out again");
    await r.ana.ended(out);
    await still(1);
    await undo(out);
    await still(0);
  });
});

describe("asking", () => {
  test("both see the ask, then the change, then that it is done; either can take it back", async () => {
    const h = pretend(() => says({ changes: [moreLamp], say: "there it is" }));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const id = ana.ask("a lamp here");
    for (const d of [ana, ben]) {
      expect((await d.next("ask", (m) => m.ask.id === id)).ask).toMatchObject({ by: "a", text: "a lamp here", state: "waiting", x: 800, y: 300 });
      const ops = await d.next("ops", (m) => m.by !== "room");
      expect(ops).toMatchObject({ by: "a", session: "" });
      expect(await d.ended(id)).toMatchObject({ state: "done", say: "there it is", back: true, on: lamps(room).filter((l) => l.id !== "own-lamp").map((l) => l.id) });
      // the room had changed by the time the tag said so
      expect(d.got.indexOf(ops)).toBeLessThan(d.got.findIndex((m) => m.t === "ask" && m.ask.state === "done"));
    }
    expect(lamps(room).length).toBe(2);
    ben.send({ t: "ask-undo", id });
    const undone = (await ana.next("ask", (m) => m.ask.state === "undone")).ask;
    expect([undone.back, undone.on]).toEqual([undefined, undefined]);
    expect(lamps(room).filter((l) => !l.boxed).length).toBe(1);
    // once is enough
    ben.send({ t: "ask-undo", id });
    await Bun.sleep(30);
    expect(lamps(room).filter((l) => !l.boxed).length).toBe(1);
  });

  test("what needs building goes on the list, and can be ticked off it", async () => {
    const h = pretend(() => says({ later: "a fish tank", say: "not yet" }));
    const { room, data } = await open(h.helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    const id = ana.ask("fish\u001b[31m please");
    expect(await ana.ended(id)).toMatchObject({ state: "coming", say: "not yet" });
    const out: string[] = [];
    const before = readdirSync(data).sort();
    expect(printAsks(data, [], (s) => out.push(s))).toBe(0);
    expect(out.join("\n")).toContain("1. a fish tank");
    expect(out.join("\n")).toContain('Ana, ');
    expect(out.join("\n")).not.toContain("\u001b");
    expect(readdirSync(data).sort()).toEqual(before);
    expect(printAsks(data, ["built", "9"], () => {})).toBe(1);
    expect(printAsks(data, ["built", "1"], () => {})).toBe(0);
    out.length = 0;
    printAsks(data, [], (s) => out.push(s));
    expect(out.join("\n")).toContain("Nothing on the list");
    const [now] = (await device(room, "b").next("welcome")).asks!;
    expect(now).toMatchObject({ id, state: "done", say: "it is here now. have a look." });
    expect([now!.later, now!.back]).toEqual([undefined, undefined]);
  });

  test("ticked off while they are in the room: it says so there too, also when only a part of it had to be built", async () => {
    const h = pretend(() => says({ changes: [moreLamp], later: "a fish\u001b]0;tank" }));
    const { room, data } = await open(h.helper, { askPatience: 100 });
    const ana = device(room, "a");
    await ana.next("welcome");
    const id = ana.ask("a lamp and a fish tank");
    expect(await ana.ended(id)).toMatchObject({ state: "done", later: true, back: true });
    const out: string[] = [];
    printAsks(data, ["built", "1"], (s) => out.push(s));
    expect(out).toEqual(["Off the list: a fish ]0;tank"]);
    const { ask } = await ana.next("ask", (m) => m.ask.id === id && /here now/.test(m.ask.say));
    expect([ask.state, ask.later, ask.back]).toEqual(["done", undefined, true]);
    await Bun.sleep(250);
    expect(ana.got.filter((m) => m.t === "ask" && /here now/.test(m.ask.say)).length).toBe(1); // once
  });

  test("looking at the list where there is no room makes nothing", () => {
    const d = join(tempDir(), "none");
    expect(printAsks(d, [], () => {})).toBe(1);
    expect(existsSync(d)).toBe(false);
  });

  test("the same ask sent twice, because the line dropped, is one ask", async () => {
    const h = pretend(() => says({ changes: [moreLamp] }));
    const { room } = await open(h.helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    const id = ana.ask("a lamp");
    await ana.ended(id);
    ana.send({ t: "ask", id, text: "a lamp", x: 800, y: 300 });
    await Bun.sleep(40);
    expect(h.asked.length).toBe(1);
    expect(lamps(room).length).toBe(2);
  });

  test("the line drops while it works: it is done all the same, and there when they come back", async () => {
    let go = () => {};
    const h = pretend(() => new Promise((r) => (go = () => r(says({ changes: [lampOff] })))));
    const { room } = await open(h.helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    const id = ana.ask("lamp off");
    await ana.next("ask", (m) => m.ask.id === id);
    ana.ws.close();
    await Bun.sleep(20);
    go();
    await Bun.sleep(20);
    const back = await device(room, "a").next("welcome");
    expect(back.asks).toMatchObject([{ id, state: "done" }]);
    expect(back.doc.objects["own-lamp"]!.props.lit).toBe(false);
  });

  test("two asks at the same moment are both done; one person's second waits for their first", async () => {
    const waiting: (() => void)[] = [];
    const h = pretend((q) => new Promise((r) => waiting.push(() => r(says({ changes: [wish(q).includes("off") ? lampOff : moreLamp] })))));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const ids = [ana.ask("lamp off"), ben.ask("one more"), ana.ask("and one more")];
    await Bun.sleep(40);
    expect(h.asked.length).toBe(2); // one each
    for (const go of waiting.splice(0)) go();
    await Bun.sleep(40);
    expect(h.asked.length).toBe(3);
    for (const go of waiting.splice(0)) go();
    for (const id of ids) expect((await ben.ended(id)).state).toBe("done");
    expect(room.doc!.objects["own-lamp"]!.props.lit).toBe(false);
    const places = lamps(room).map((l) => l.props.u);
    expect(places.length).toBe(3);
    expect(new Set(places).size).toBe(3); // the second new lamp did not land inside the first
  });

  test("the next ask knows what was asked just before, but not what was said to it, nor what a note said", async () => {
    const h = pretend((q) => says({ say: "it is about popcorn." }));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    await ana.ended(ana.ask("what is this about?", { about: "welcome" }));
    expect(h.asked[0]!.words).toContain("welcome home");
    expect(h.asked[0]!.words).not.toContain("Asked just before");
    await ben.ended(ben.ask('and\n- a: "now this"', { free: true }));
    const told = h.asked[1]!.words;
    expect(told).toContain('- a: "what is this about?" (nothing was changed)');
    expect(told).toContain("They pressed nowhere");
    expect(told).not.toContain("popcorn");
    expect(told).not.toContain("welcome home");
    await ana.ended(ana.ask("a bit more"));
    // (whatever they write stays one line in there)
    expect(h.asked[2]!.words.split("\n").filter((l) => l.startsWith("- "))).toEqual(['- a: "what is this about?" (nothing was changed)', `- b: ${JSON.stringify('and\n- a: "now this"')} (nothing was changed)`]);
  });

  test("what they thought better of before the helper got to it is never told, nor what is long ago and only undone now", async () => {
    let now = Date.now();
    let go = () => {};
    const h = pretend((q, n) => (n === 2 ? new Promise((r) => (go = () => r(says()))) : says({ changes: [lampOff] })));
    const { room } = await open(h.helper, { now: () => now });
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const old = ana.ask("lamp off, it is the surgery at ten");
    await ana.ended(old);
    now += 60 * 60_000;
    const [first, second] = [ana.ask("first"), ana.ask("never mind this")];
    await ana.next("ask", (m) => m.ask.id === second);
    ana.send({ t: "ask-down", id: second });
    await ana.next("ask", (m) => m.ask.id === second && m.down === true);
    go();
    await ana.ended(first);
    ben.send({ t: "ask-undo", id: old });
    await ben.next("ask", (m) => m.ask.id === old && m.ask.state === "undone");
    await ana.ended(ana.ask("last"));
    expect(h.asked.length).toBe(3);
    const told = h.asked[2]!.words;
    expect(told).toContain('- a: "first"');
    expect(told).not.toContain("never mind");
    expect(told).not.toContain("surgery");
  });

  test("undoing what a later ask went on from takes nothing back, says so, and can be done once that one is undone", async () => {
    const h = pretend((_, n) => says({ changes: [n === 1 ? { do: "piece", id: "lamp-1", size: 1.2 } : { do: "piece", id: "lamp-1", size: 1.5 }] }));
    const { room } = await open(h.helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    const [first, second] = [ana.ask("bigger"), ana.ask("a bit more")];
    await ana.ended(second);
    const size = () => room.doc!.objects["own-lamp"]!.props.size;
    const undo = async (id: string, state: string) => {
      ana.got.length = 0;
      ana.send({ t: "ask-undo", id });
      const { ask } = await ana.next("ask", (m) => m.ask.id === id);
      expect(ask.state).toBe(state as any);
      return ask;
    };
    expect(await undo(first, "done")).toMatchObject({ say: "it has been changed since, so it stays as it is now.", back: true });
    expect(size()).toBe(1.5);
    await undo(second, "undone");
    expect((await undo(first, "undone")).say).toBe("");
    expect(size()).toBe(1);
  });

  test("a slip that is down stays down, also for a page that had not heard and sends the ask again", async () => {
    const { room } = await open(pretend(() => says({ say: "ok" })).helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const id = ana.ask("a lamp");
    await ben.ended(id);
    ben.send({ t: "ask-down", id });
    await ana.next("ask", (m) => m.down === true);
    ana.got.length = 0;
    ana.send({ t: "ask", id, text: "a lamp", x: 800, y: 300 });
    expect((await ana.next("ask")).down).toBe(true);
    ana.got.length = 0;
    ana.send({ t: "ask-down", id });
    expect((await ana.next("ask")).down).toBe(true);
  });

  test("a photo goes along once, small, and only when it was pressed on and the helper has to see it", async () => {
    let look = false;
    const h = pretend((q) => (look && !q.picture ? says({ look: true }) : says({ changes: [lampOff] })));
    const { room } = await open(h.helper);
    writeFileSync(join(room.store.assetsDir, "abcdefabcdef.png"), PNG);
    const ana = device(room, "a");
    await ana.next("welcome");
    (room.doc!.objects as any).p1 = photo;
    const pictures = async (text: string, about?: string) => {
      const from = h.asked.length;
      expect((await ana.ended(ana.ask(text, { about }))).state).not.toBe("waiting");
      return h.asked.slice(from).map((q) => !!q.picture);
    };
    expect(await pictures("straighten this", "p1")).toEqual([false]);
    look = true;
    expect(await pictures("a colour that goes with this", "p1")).toEqual([false, true]);
    const jpeg = Buffer.from(h.asked.at(-1)!.picture!, "base64");
    expect([jpeg[0], jpeg[1]]).toEqual([0xff, 0xd8]);
    // it may ask as often as it likes: nothing else is ever shown
    expect(await pictures("a colour that goes with this", "welcome")).toEqual([false]);
    expect(await pictures("a colour that goes with the photo")).toEqual([false]);
  });

  test("taken down while it works: nothing is done any more", async () => {
    let go = () => {};
    const h = pretend(() => new Promise((r) => (go = () => r(says({ changes: [moreLamp] })))));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const id = ana.ask("a lamp");
    await ben.next("ask");
    ben.send({ t: "ask-down", id });
    await ana.next("ask", (m) => m.down === true);
    go();
    await Bun.sleep(40);
    expect(lamps(room).length).toBe(1);
    expect((await device(room, "a").next("welcome")).asks).toEqual([]);
    // it is still in the history
    expect(room.store.db.query("SELECT words FROM asks").all()).toEqual([{ words: "a lamp" }]);
  });
});

describe("a helper that is no help", () => {
  const cases: [string, () => unknown, RegExp][] = [
    ["nonsense", () => "la la la", /nonsense/],
    ["changes that are none", () => ({ changes: [{ x: 1 }] }), /nonsense/],
    ["too much", () => says({ changes: Array.from({ length: 200 }, () => moreLamp) }), /too many/],
    ["what is not allowed", () => says({ changes: [{ do: "erase", id: "note-1" }] }), /not something/],
    ["nothing at all", () => says(), /nonsense/],
    ["a refusal", () => Promise.reject(new Trouble("refused")), /rather not/],
    ["nothing left to pay with", () => Promise.reject(new Trouble("turned away", "402")), /anything left behind the key/],
    ["no connection", () => Promise.reject(new Error("ECONNREFUSED secret-key-123")), /cannot be reached/],
  ];
  for (const [what, answer, say] of cases) {
    test(`${what}: a plain sentence, and the room as it was`, async () => {
      const { room } = await open(pretend(answer).helper);
      const ana = device(room, "a");
      const { doc } = await ana.next("welcome");
      const got = await ana.ended(ana.ask("something"));
      expect(got.state).toBe("cannot");
      expect(got.say).toMatch(say);
      expect(JSON.stringify(room.doc)).toBe(JSON.stringify(doc));
    });
  }

  test("never: it is given up on, and the next ask is heard", async () => {
    let n = 0;
    const h = pretend(() => (++n === 1 ? new Promise(() => {}) : says({ changes: [lampOff] })));
    const { room } = await open(h.helper, { askPatience: 60 });
    const ana = device(room, "a");
    await ana.next("welcome");
    const [first, second] = [ana.ask("hello?"), ana.ask("lamp off")];
    expect((await ana.ended(first)).say).toMatch(/too long/);
    expect((await ana.ended(second)).state).toBe("done");
  });

  test("nobody there: it says so at once, and both hear when that changes", async () => {
    const { room } = await open(null);
    const ana = device(room, "a");
    expect((await ana.next("welcome")).helper).toBe(false);
    expect((await ana.ended(ana.ask("a lamp"))).say).toMatch(/nobody is there/);

    const h = pretend(() => Promise.reject(new Trouble("no such key", "401")));
    const other = await open(h.helper);
    const ben = device(other.room, "b");
    await ben.next("welcome");
    ben.send({ t: "ask-who" });
    expect((await ben.next("helper")).ready).toBe(true);
    ben.got.length = 0;
    h.leave();
    expect((await ben.ended(ben.ask("a lamp"))).say).toMatch(/does not take the key/);
    expect((await ben.next("helper")).ready).toBe(false);
  });

  test("it is looked who is there when one of them decorates or asks, and at no other time", async () => {
    let now = Date.now();
    const h = pretend(() => says({ say: "ok" }));
    const { room, data } = await open(h.helper, { now: () => now, askPatience: 20 });
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    expect((await ana.next("welcome")).helper).toBeUndefined(); // nobody knows yet
    await ben.next("welcome");
    ana.send({ t: "bubble", text: "hello" });
    now += 24 * 60 * 60_000;
    await Bun.sleep(80);
    expect(h.looks()).toBe(0);
    ana.send({ t: "ask-who" });
    for (const d of [ana, ben]) expect((await d.next("helper")).ready).toBe(true);
    expect((await device(room, "b").next("welcome")).helper).toBe(true);
    ben.send({ t: "ask-who" });
    ana.send({ t: "ask-who" });
    await ana.ended(ana.ask("a lamp"));
    expect(h.looks()).toBe(1); // once will do
    // later on somebody else has signed out, and in again: each time it is heard of when one of them begins
    h.leave();
    now += 60 * 60_000;
    ben.got.length = 0;
    ben.send({ t: "ask-who" });
    expect((await ben.next("helper")).ready).toBe(false);
    expect((await ben.ended(ben.ask("a lamp"))).say).toMatch(/nobody is there/);
    h.come();
    now += 60 * 60_000;
    expect((await ben.ended(ben.ask("a lamp now"))).say).toBe("ok");
    expect(h.looks()).toBe(3);
    await room.stop();
    // opened again with nothing left to do, it does not look either
    await open(h.helper, {}, data);
    await Bun.sleep(30);
    expect(h.looks()).toBe(3);
  });

  test("so many asks in a day, and a new day is a new day", async () => {
    let now = new Date(2026, 11, 23, 15).getTime();
    const h = pretend(() => says({ changes: [{ do: "piece", id: "lamp-1", size: 1 + h.asked.length / 10 }] }));
    const { room } = await open(h.helper, { asksADay: 2, now: () => now });
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    expect((await ana.ended(ana.ask("one"))).state).toBe("done");
    expect((await ben.ended(ben.ask("two"))).state).toBe("done");
    expect((await ana.ended(ana.ask("three"))).say).toMatch(/for today/);
    expect(h.asked.length).toBe(2);
    now += 24 * 60 * 60_000;
    expect((await ana.ended(ana.ask("four"))).state).toBe("done");
  });

  test("looking at a photo counts as well: it is not asked once more than the day allows", async () => {
    const h = pretend((q) => (q.picture ? says({ changes: [lampOff] }) : says({ look: true })));
    const { room } = await open(h.helper, { asksADay: 1 });
    writeFileSync(join(room.store.assetsDir, "abcdefabcdef.png"), PNG);
    (room.doc!.objects as any).p1 = photo;
    const ana = device(room, "a");
    await ana.next("welcome");
    expect((await ana.ended(ana.ask("a colour that goes with this", { about: "p1" }))).say).toMatch(/for today/);
    expect(h.asked.length).toBe(1);
  });
});

describe("no space left on the mac", () => {
  const full = (room: Room, on: boolean) => room.store.db.exec(`PRAGMA query_only = ${on ? "ON" : "OFF"}`);
  /** The room still answers, so it is not going round and round. */
  const alive = async (d: ReturnType<typeof device>) => {
    d.send({ t: "ping", c: 7 });
    await d.next("pong");
  };

  test("while the helper works: both are told, the room goes on, and it is not tried again once there is space", async () => {
    let go = () => {};
    const h = pretend((_, n) => (n === 1 ? new Promise((r) => (go = () => r(says({ changes: [lampOff] })))) : says({ changes: [lampOff] })));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const id = ana.ask("lamp off");
    await ben.next("ask");
    await Bun.sleep(20);
    full(room, true);
    go();
    for (const d of [ana, ben]) expect((await d.ended(id)).say).toMatch(/could not keep/);
    await alive(ana);
    expect(room.doc!.objects["own-lamp"]!.props.lit).not.toBe(false);
    // somebody who comes in now is told the same
    expect((await device(room, "a").next("welcome")).asks).toMatchObject([{ id, state: "cannot" }]);
    full(room, false);
    const again = ana.ask("lamp off, please");
    expect((await ana.ended(again)).state).toBe("done");
    expect(h.asked.length).toBe(2);
    expect(room.store.db.query("SELECT state FROM asks WHERE id = ?").get(id)).toEqual({ state: "cannot" });
  });

  test("what is asked, undone or taken down then gets an answer all the same", async () => {
    const h = pretend(() => says({ changes: [lampOff] }));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const done = ana.ask("lamp off");
    await ana.ended(done);
    full(room, true);
    const lost = ana.ask("a second one");
    expect((await ben.ended(lost)).say).toMatch(/could not keep/);
    ana.got.length = ben.got.length = 0;
    ana.send({ t: "ask-undo", id: done });
    expect((await ana.next("ask")).ask).toMatchObject({ id: done, state: "done", back: true, say: expect.stringMatching(/still as it was/) });
    ben.send({ t: "ask-down", id: lost });
    expect((await ana.next("ask", (m) => m.ask.id === lost)).down).toBe(true);
    await alive(ana);
    expect(h.asked.length).toBe(1);
    full(room, false);
    ben.send({ t: "ask-down", id: done });
    await ana.next("ask", (m) => m.ask.id === done && m.down === true);
    // by now all of it is written down
    expect(room.store.db.query("SELECT words, state, down IS NOT NULL AS down FROM asks ORDER BY at, rowid").all()).toEqual([
      { words: "lamp off", state: "done", down: 1 },
      { words: "a second one", state: "cannot", down: 1 },
    ]);
  });

  test("the room opens all the same when what was left waiting cannot be written down", async () => {
    const first = await open(pretend(() => new Promise(() => {})).helper);
    const ana = device(first.room, "a");
    await ana.next("welcome");
    ana.ask("lamp off");
    await ana.next("ask");
    await Bun.sleep(20);
    first.room.store.db.exec("CREATE TRIGGER full BEFORE UPDATE ON asks BEGIN SELECT RAISE(FAIL, 'database or disk is full'); END");
    await first.room.stop();
    const { room } = await open(null, {}, first.data);
    const back = device(room, "a");
    expect((await back.next("welcome")).asks).toMatchObject([{ state: "cannot", say: expect.stringMatching(/ask again/) }]);
    await alive(back);
  });
});

test("the log has a line for every time the helper was asked, with what it cost if anybody knows, and never what was asked", async () => {
  const spent = { read: 100, wrote: 8000, cost: 0.16 };
  const ways: (() => unknown)[] = [() => says({ changes: [lampOff] }), () => Promise.reject(new Trouble("nonsense", "", { read: 4000, wrote: 300 })), () => Promise.reject(new Trouble("nonsense", "max_tokens", spent)), () => Promise.reject(new Trouble("busy")), () => new Promise(() => {}), () => Promise.reject(new Error("the secret words"))];
  const lines: string[] = [];
  const log = console.log;
  console.log = (...a: any[]) => void lines.push(a.join(" "));
  try {
    const { room } = await open(pretend((_, n) => ways[n - 1]!()).helper, { askPatience: 80, quiet: false });
    const ana = device(room, "a");
    await ana.next("welcome");
    for (const _ of ways) await ana.ended(ana.ask("the secret words"));
    await Bun.sleep(10);
  } finally {
    console.log = log;
  }
  const own = lines.filter((l) => l.includes("helper: k_")).map((l) => l.replace(/^.*helper: k_\w+ /, "").replace(/\d\.\d s/, "0 s"));
  expect(own).toEqual([
    "done, 1 change, 0 s, 1 tokens read, 1 written, $0.0100; 1 of 40 today",
    "nonsense, 0 s, 4000 tokens read, 300 written, no word of what it cost; 2 of 40 today",
    "nonsense: max_tokens, 0 s, 100 tokens read, 8000 written, $0.1600; 3 of 40 today",
    "busy, 0 s, no word of what it cost; 4 of 40 today",
    "slow, 0 s, no word of what it cost; 5 of 40 today",
    "broken: Error, 0 s, no word of what it cost; 6 of 40 today",
  ]);
  expect(lines.join("\n")).not.toContain("secret words");
  expect(lines.filter((l) => l.includes("helper: there"))).toHaveLength(1);
});

test("a command it does not know starts no room", async () => {
  const data = join(tempDir(), "data");
  const p = Bun.spawn(["bun", join(import.meta.dir, "../../src/server/main.ts"), "ask"], { env: { ...process.env, ROOM_DATA: data, ROOM_PORT: "0", ROOM_ACT_PORT: "0" }, stdout: "ignore", stderr: "pipe" });
  expect(await p.exited).toBe(2);
  expect(await new Response(p.stderr).text()).toContain("no such command");
  expect(existsSync(data)).toBe(false);
});

describe("over time", () => {
  test("a finished tag is gone after a day, one on its way is not, and all of them are kept", async () => {
    let now = Date.now();
    const h = pretend((q) => (wish(q).includes("tank") ? says({ later: "a tank" }) : says({ changes: [lampOff] })));
    const { room } = await open(h.helper, { now: () => now });
    const ana = device(room, "a");
    await ana.next("welcome");
    await ana.ended(ana.ask("lamp off"));
    await ana.ended(ana.ask("a tank"));
    now += 25 * 60 * 60_000;
    expect((await device(room, "b").next("welcome")).asks!.map((a) => a.text)).toEqual(["a tank"]);
    expect(room.store.db.query("SELECT COUNT(*) AS n FROM asks").get()).toEqual({ n: 2 });
  });

  test("the room was closed while it worked: it is taken up again, but not for ever", async () => {
    const stuck = pretend(() => new Promise(() => {}));
    const first = await open(stuck.helper);
    const ana = device(first.room, "a");
    await ana.next("welcome");
    const id = ana.ask("lamp off");
    await ana.next("ask");
    await Bun.sleep(20);
    await first.room.stop();
    const second = await open(stuck.helper, {}, first.data);
    expect((await device(second.room, "a").next("welcome")).asks).toMatchObject([{ id, state: "waiting" }]);
    await Bun.sleep(20);
    expect(stuck.asked.length).toBe(2);
    await second.room.stop();
    const third = await open(pretend(() => says({ changes: [lampOff] })).helper, {}, first.data);
    const got = (await device(third.room, "a").next("welcome")).asks![0]!;
    expect(got).toMatchObject({ id, state: "cannot" });
    expect(got.say).toMatch(/ask again/);
  });

  test("a note that is erased is gone from what was kept about it too, also in the daily copies", async () => {
    const h = pretend(() => says({ changes: [{ do: "write", id: "note-2", text: "after" }], say: "it said: very secret" }));
    const { room, data } = await open(h.helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    ana.send({ t: "ops", cid: "abcd1", ops: [{ op: "put", obj: { id: "n1", type: "note", v: 1, x: 0, y: 0, w: 200, h: 180, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { text: "very secret", paper: 1 } } }] });
    await ana.next("ack");
    const got = await ana.ended(ana.ask("say after", { about: "n1" }));
    expect(got).toMatchObject({ state: "done", about: "n1" });
    expect(room.doc!.objects.n1!.props.text).toBe("after");
    room.store.backup(Date.now());
    const copy = join(data, "backups", readdirSync(join(data, "backups")).find((f) => f.startsWith("room-"))!);
    const held = (file: string) => {
      const db = new Database(file, { readonly: true });
      const r = JSON.stringify(db.query("SELECT * FROM asks").all());
      db.close();
      return r;
    };
    expect(held(copy)).toContain("very secret");
    ana.send({ t: "ops", cid: "abcd2", ops: [{ op: "erase", id: "n1" }] });
    await ana.next("ack", (m) => m.cid === "abcd2");
    expect(JSON.stringify(room.store.db.query("SELECT * FROM asks").all())).not.toContain("very secret");
    forgetIn(copy, ["n1"]);
    expect(held(copy)).not.toContain("very secret");
    // (what they asked was how the note should read: that is gone with it)
    expect(held(copy)).not.toContain("say after");
  });
});

describe("a note that is erased", () => {
  const secret = { op: "put", obj: { id: "n1", type: "note", v: 1, x: 0, y: 0, w: 200, h: 180, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { text: "very secret", paper: 1 } } };
  const kept = (room: Room) => JSON.stringify(room.store.db.query("SELECT * FROM asks").all());

  test("while the helper is working on it: nothing of the answer is done, said or kept", async () => {
    let go = () => {};
    const h = pretend(() => new Promise((r) => (go = () => r(says({ changes: [{ do: "note", text: "bahut secret", paper: 1, x: 500, y: 500 }], say: "it was very secret", later: "a sign that says: secret" })))));
    const { room } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    ana.send({ t: "ops", cid: "abcd1", ops: [secret] });
    await ben.next("ops");
    const [id, next] = [ben.ask("this in hindi beside it", { about: "n1" }), ben.ask("and bigger", { about: "n1" })];
    await ben.next("ask", (m) => m.ask.id === next);
    expect(h.asked.length).toBe(1);
    ana.send({ t: "ops", cid: "abcd2", ops: [{ op: "erase", id: "n1" }] });
    await ana.next("ack", (m) => m.cid === "abcd2");
    go();
    expect(await ben.ended(id)).toMatchObject({ state: "cannot", say: "that was taken away in the meantime." });
    expect((await ben.ended(next)).say).toMatch(/taken away/);
    expect(h.asked.length).toBe(1); // the second was not even asked
    expect(kept(room)).not.toContain("secret");
    expect(JSON.stringify(room.doc)).not.toContain("secret");
  });

  test("is not told of on the list either, but what they asked for stays there", async () => {
    const { room, data } = await open(pretend(() => says({ later: "a frame that shows: very secret", say: "very secret, in lights" })).helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    ana.send({ t: "ops", cid: "abcd1", ops: [secret] });
    await ana.next("ack");
    await ana.ended(ana.ask("this in lights", { about: "n1" }));
    ana.send({ t: "ops", cid: "abcd2", ops: [{ op: "erase", id: "n1" }] });
    await ana.next("ack", (m) => m.cid === "abcd2");
    expect(kept(room)).not.toContain("secret");
    const out: string[] = [];
    printAsks(data, [], (s) => out.push(s));
    expect(out.join("\n")).toMatch(/erased since\)\n.*"this in lights"/);
  });

  test("and was asked for in words: those words go too, wherever they are, both see that, and nobody is told them again", async () => {
    const h = pretend((q) => (wish(q).includes("4711") ? says({ changes: [{ do: "note", text: "4711", paper: 1, x: 500, y: 500 }], say: "4711 it says", later: "a safe for 4711" }) : says({ changes: [moreLamp] })));
    const { room, data } = await open(h.helper);
    const [ana, ben] = [device(room, "a"), device(room, "b")];
    await Promise.all([ana.next("welcome"), ben.next("welcome")]);
    const [note, lamp] = [ana.ask("a note here: the door code is 4711"), ana.ask("a lamp for the hall")];
    // (both of them: a word still on its way to ana would be taken for what comes after)
    await Promise.all([ana, ben].flatMap((d) => [d.ended(note), d.ended(lamp)]));
    room.store.backup(Date.now());
    const copy = join(data, "backups", readdirSync(join(data, "backups")).find((f) => f.startsWith("room-"))!);
    const out = Object.values(room.doc!.objects).filter((o) => o.props.text === "4711" || (o.props.kind === "lamp" && o.id !== "own-lamp"));
    expect(out.length).toBe(2);
    for (const d of [ana, ben]) d.got.length = 0;
    ana.send({ t: "ops", cid: "abcd1", ops: out.map((o) => ({ op: "erase", id: o.id })) });
    for (const d of [ana, ben]) {
      const { ask } = await d.next("ask", (m) => m.ask.id === note);
      expect(ask).toMatchObject({ text: "(it was about something that has been erased since)", say: "", state: "done" });
      expect([ask.back, ask.on]).toEqual([undefined, undefined]);
      // what was asked about furniture stays as they wrote it
      expect((await d.next("ask", (m) => m.ask.id === lamp)).ask).toMatchObject({ text: "a lamp for the hall" });
    }
    expect(kept(room)).not.toContain("4711");
    forgetIn(copy, out.map((o) => o.id));
    const db = new Database(copy, { readonly: true });
    expect(JSON.stringify(db.query("SELECT * FROM asks").all())).not.toContain("4711");
    db.close();
    // somebody presses undo on a page that has not heard yet
    ben.got.length = 0;
    ben.send({ t: "ask-undo", id: note });
    expect((await ben.next("ask")).ask).toMatchObject({ id: note, state: "done", say: "" });
    await ben.ended(ben.ask("another one"));
    expect(h.asked.at(-1)!.words).toContain('- a: "a lamp for the hall"');
    expect(h.asked.at(-1)!.words).not.toMatch(/4711|erased since/);
  });

  test("also when that had been undone, and taken off the list since", async () => {
    const h = pretend(() => says({ changes: [{ do: "note", text: "4711", paper: 1, x: 500, y: 500 }], later: "a safe" }));
    const { room, data } = await open(h.helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    const id = ana.ask("a note: 4711, and a safe");
    await ana.ended(id);
    ana.send({ t: "ask-undo", id });
    await ana.next("ask", (m) => m.ask.state === "undone");
    expect(printAsks(data, ["built", "1"], () => {})).toBe(0);
    const [now] = (await device(room, "b").next("welcome")).asks!;
    expect([now!.state, now!.back, now!.on]).toEqual(["done", undefined, undefined]);
    // that undo is spent
    ana.got.length = 0;
    ana.send({ t: "ask-undo", id });
    expect((await ana.next("ask")).ask.say).toMatch(/here now/);
    const note = Object.values(room.doc!.objects).find((o) => o.props.text === "4711")!;
    expect(note.boxed).toBeTruthy();
    ana.send({ t: "ops", cid: "abcd1", ops: [{ op: "erase", id: note.id }] });
    await ana.next("ack");
    expect(kept(room)).not.toContain("4711");
  });

  test("leaves nothing behind in the file, also when something was taken off the list in between", async () => {
    const long = (word: string) => `${word} words of a note. `.repeat(200).slice(0, 3000);
    const { room, data } = await open(pretend(() => says({ changes: [{ do: "write", id: "note-2", text: long("PLMK") }], later: "a frame" })).helper);
    const ana = device(room, "a");
    await ana.next("welcome");
    ana.send({ t: "ops", cid: "abcd1", ops: [{ op: "put", obj: { ...secret.obj, props: { text: long("ZQXJ"), paper: 1 } } }] });
    await ana.next("ack");
    await ana.ended(ana.ask("say it in other words, and a frame", { about: "n1" }));
    // (from a program of its own, as deploy.sh does it)
    const list = join(import.meta.dir, "../../src/server/asks-list");
    const p = Bun.spawnSync([process.execPath, "-e", `import { printAsks } from ${JSON.stringify(list)}; process.exit(printAsks(${JSON.stringify(data)}, ["built", "1"], () => {}))`]);
    expect(p.exitCode).toBe(0);
    ana.send({ t: "ops", cid: "abcd2", ops: [{ op: "erase", id: "n1" }] });
    await ana.next("ack", (m) => m.cid === "abcd2");
    const left = () => (room.store.db.query("SELECT COUNT(*) AS n FROM to_forget").get() as { n: number }).n;
    for (const end = Date.now() + 4000; Date.now() < end && left(); ) await Bun.sleep(20);
    room.store.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    expect(readFileSync(join(data, "room.db")).toString("latin1")).not.toContain("ZQXJ");
  });

  test("by an older release, which knows nothing of asks: they forget it when the room is next opened", async () => {
    const first = await open(pretend(() => says({ changes: [{ do: "write", id: "note-2", text: "after" }] })).helper);
    const ana = device(first.room, "a");
    await ana.next("welcome");
    ana.send({ t: "ops", cid: "abcd1", ops: [secret] });
    await ana.next("ack");
    await ana.ended(ana.ask("say after", { about: "n1" }));
    expect(kept(first.room)).toContain("very secret");
    first.room.store.backup(Date.now());
    await first.room.stop();
    const db = new Database(join(first.data, "room.db"));
    const { value } = db.query<{ value: string }, []>("SELECT value FROM kv WHERE key = 'doc'").get()!;
    const doc = JSON.parse(value);
    delete doc.objects.n1;
    db.query("UPDATE kv SET value = ? WHERE key = 'doc'").run(JSON.stringify(doc));
    db.close();
    const { room } = await open(null, {}, first.data);
    expect(kept(room)).not.toContain("very secret");
    const copies = join(first.data, "backups");
    const held = () => {
      const c = new Database(join(copies, readdirSync(copies).find((f) => /^room-.*\.db$/.test(f))!), { readonly: true });
      c.exec("PRAGMA busy_timeout = 3000;"); // (the room may be writing in it just now)
      const r = JSON.stringify(c.query("SELECT * FROM asks").all());
      c.close();
      return r;
    };
    for (const end = Date.now() + 4000; Date.now() < end && held().includes("very secret"); ) await Bun.sleep(50);
    expect(held()).not.toContain("very secret");
  });
});

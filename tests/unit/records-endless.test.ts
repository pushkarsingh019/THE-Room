// When a record is over the music goes on: with what Autoplay has picked in Music, or else with something from the library.
import { describe, expect, test } from "bun:test";
import type { Library } from "../../src/server/music-crate";
import { makers, nextSong, oneSong } from "../../src/server/music-next";
import { BEHIND, cleanAsk } from "../../src/shared/music";
import { it, letGoOf, now, STOPS, theRoom, until } from "./music-room";

const endless = (o: Parameters<typeof theRoom>[0] = {}) => theRoom({ endless: true, secs: 2.5, ...o, times: { short: 0, ...o.times } });
const plays = (log: string[]) => log.filter((l) => l.startsWith("play")).map((l) => l.split(" ")[1]);
type Dev = Awaited<ReturnType<Awaited<ReturnType<typeof theRoom>>["device"]>>;
const song = (d: Dev, name: string | RegExp, ms?: number) => until(`it plays ${name}`, () => d.now.on?.needle === "down" && d.now.on.song.name.match(name) && !(d.now.on.gap && d.now.on.gap[1] === null) && d.now.on, ms);

describe("Autoplay has picked something", () => {
  for (const how of ["blends into it", "begins it after the end", "says its name with the old id at first"])
    it(`after a single song, and ${how}: the room goes along`, async () => {
      const r = await endless();
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      const ear = await r.ear("b");
      a.ask({ do: "put", sleeve: await r.one("Album Two") });
      const { on } = await b.needle("down");
      expect(on!.next).toBe(true);
      await r.mac({ picks: ["p1", "p2"], ...(how === "begins it after the end" ? {} : { early: 0.6, into: 1.5 }), halves: how.startsWith("says") });
      const one = await song(b, "Picked p1");
      expect(one).toMatchObject({ came: true, by: "a", n: 0, next: true, back: true, sleeve: { title: "Picked p1", by: "Some Band", songs: 1 } });
      expect(one.sleeve.id[0]).toBe("x");
      expect(await (await r.http(`/api/music/cover/${one.sleeve.id}`, "b")).text()).toContain("jpeg of now p1");
      expect(one.gap).toBeNull(); // (one passes into the other)
      const two = await song(b, "Picked p2");
      await r.mac({ early: 0 });
      expect(two).toMatchObject({ came: true, next: true });
      const mac = await r.mac();
      expect(plays(mac.log)).toEqual(["b1"]);
      expect(mac).toMatchObject({ state: "playing", listening: true, aloud: 0 });
      // nothing of the sound is missing on the way
      for (let i = 1; i < ear.parcels.length; i++) expect(ear.parcels[i]!.seq).toBe(ear.parcels[i - 1]!.seq + 5);
      expect(b.said.some((m) => m.blends || m.trouble || m.on?.needle === "over" || m.on?.needle === "up")).toBe(false);
      // and when it has nothing more, the room picks something itself
      await until("something of the library", () => b.now.on?.came && /^(First|Second|Third|Stray)$/.test(b.now.on.song.name));
      expect(b.now.on!.sleeve.id[0]).toBe("s");
    });

  it("in the middle of a record it is not wanted; after its last song it is", async () => {
    const r = await endless();
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album One"), song: 1 });
    await a.needle("down");
    await r.mac({ picks: ["p1", "p2"], early: 0.6, into: 1.5 });
    expect((await song(a, "Third")).came).toBeUndefined();
    expect(await song(a, "Picked p2")).toMatchObject({ came: true });
    expect(plays((await r.mac()).log)).toEqual(["a2", "a3"]);
    expect(JSON.stringify(a.said)).not.toContain("Picked p1");
  });

  it("skip, pause and back work on what came by itself", async () => {
    const r = await endless({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await song(b, "Alone");
    await r.mac({ picks: ["p1", "p2"], halves: true });
    const press = (d: Dev, what: "skip" | "back") => d.ask({ do: what, sleeve: d.now.on!.sleeve.id, n: d.now.on!.n });
    press(b, "skip");
    press(a, "skip"); // (both at once: once is enough)
    expect((await song(b, "Picked p1")).came).toBe(true);
    press(a, "skip");
    const two = await song(b, "Picked p2");
    b.ask({ do: "lift" });
    expect((await b.needle("up")).on!.again).toBe(true);
    expect((await letGoOf(r)).state).toBe("paused");
    a.ask({ do: "lower" });
    expect((await song(b, "Picked p2")).sleeve.id).toBe(two.sleeve.id);
    expect((await r.mac()).log.filter((l) => l.startsWith("resume"))).toHaveLength(1);
    // back: when it has only just begun, to the one before, as far as what they had put on
    press(b, "back");
    expect(await song(b, "Picked p1")).toMatchObject({ came: true, sleeve: { title: "Picked p1" } });
    press(b, "back");
    const first = await song(b, "Alone");
    expect([first.came, first.sleeve.title]).toEqual([undefined, "Album Two"]);
    // and further into a song to its beginning
    await r.mac({ picks: ["p3"] });
    press(b, "skip");
    const { began } = await song(b, "Picked p3");
    await Bun.sleep(5200);
    press(b, "back");
    await until("from its beginning", () => b.now.on!.song.name === "Picked p3" && b.now.on!.began > began + 4000);
    expect((await r.mac()).log.at(-1)).toBe("rewind");
  });
});

describe("Autoplay is off, or brings nothing", () => {
  it("the room picks from the library, song after song, and none of them again soon", async () => {
    const r = await endless({ secs: 1.2 });
    const a = await r.device("a");
    for (const n of [1, 2, 3]) await r.mac({ add: [`d${n}`, `More ${n}`, "Ben Band", "Later"] }).catch(() => {});
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await until("six songs", async () => plays((await r.mac()).log).length >= 6);
    const all = plays((await r.mac()).log);
    expect(all[0]).toBe("b1");
    expect(new Set(all.slice(0, 5)).size).toBe(5);
    expect(a.said.some((m) => m.on?.needle === "over")).toBe(false);
    expect(a.now.on).toMatchObject({ came: true });
  });

  it("skip at the end of a record brings one as well, also when Music only stands still, and with the needle up", async () => {
    for (const how of [{ ends: true }, { stays: true }]) {
      const r = await endless({ secs: 60 });
      const a = await r.device("a");
      await r.mac(how).catch(() => {});
      a.ask({ do: "put", sleeve: await r.one("Album Two") });
      await song(a, "Alone");
      await r.mac(how);
      a.ask({ do: "skip" });
      const on = await until("something else", () => a.now.on?.came && a.now.on.needle === "down" && a.now.on);
      expect(on.sleeve.id[0]).toBe("s");
      a.ask({ do: "back" });
      expect((await song(a, "Alone")).came).toBeUndefined();
      a.ask({ do: "lift" });
      await a.needle("up");
      a.ask({ do: "skip" });
      const up = await until("another one, and it is quiet", () => a.now.on?.came && a.now.on);
      expect(up).toMatchObject({ needle: "up", at: 0 });
      a.ask({ do: "lower" });
      expect((await a.needle("down")).on!.song).toEqual(up.song);
    }
  });

  it("a song that will not play is passed over", async () => {
    const r = await endless();
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await a.needle("down");
    await r.mac({ refuses: ["a1", "a2", "c1"] });
    expect(await song(a, "Third")).toMatchObject({ came: true });
    expect(a.said.every((m) => !m.trouble)).toBe(true);
    a.ask({ do: "lift" });
    await a.needle("up");
  });
});

describe("it ends", () => {
  it("with the record, for both, when one of them has switched it so; and goes on again the next evening", async () => {
    const r = await endless();
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album Two");
    await r.mac({ picks: ["p1"], early: 0.6, into: 1.5 });
    b.ask({ do: "endless", on: false });
    await until("both know", () => a.now.ends && b.now.ends);
    a.ask({ do: "put", sleeve: id });
    expect((await a.needle("down")).on!.next).toBe(false);
    await a.needle("over");
    expect(await letGoOf(r)).toMatchObject({ state: "paused", aloud: 0 });
    expect(JSON.stringify(b.said)).not.toContain("Picked");
    a.leave();
    b.leave();
    await Bun.sleep(400);
    expect((await r.device("a")).now.ends).toBeUndefined();
  });

  it("with what came by itself, when it is switched then; and 'play it again' is what they had put on", async () => {
    const r = await endless();
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await a.needle("down");
    await r.mac({ picks: ["p1", "p2"], early: 0.6, into: 1.5 });
    await song(a, "Picked p1");
    a.ask({ do: "endless", on: false });
    const { on } = await a.needle("over");
    expect(on).toMatchObject({ song: { name: "Picked p1" }, again: true });
    expect((await letGoOf(r)).state).toBe("paused");
    await r.mac({ picks: [], early: 0 });
    a.ask({ do: "lower" });
    expect((await song(a, "Alone")).came).toBeUndefined();
  });

  for (const how in STOPS)
    for (const kind of ["Music's", "the room's"])
      it(`when ${how}, on ${kind} pick`, async () => {
        const r = await endless({ secs: kind === "Music's" ? 3 : 1.5 });
        const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
        a.ask({ do: "put", sleeve: await r.one("Album Two") });
        await b.needle("down");
        if (kind === "Music's") await r.mac({ picks: ["p1", "p2", "p3"] });
        await until("it came by itself", () => b.now.on?.came && b.now.on.needle === "down");
        STOPS[how]!(a, b);
        expect(await letGoOf(r)).toMatchObject({ state: "paused" });
        const n = plays((await r.mac()).log).length;
        await Bun.sleep(2000);
        expect(await r.mac()).toMatchObject({ state: "paused", listening: false });
        expect(plays((await r.mac()).log)).toHaveLength(n);
      });

  it("when nobody has touched anything for hours; but not while the two of them talk", async () => {
    for (const talk of [false, true]) {
      const r = await endless({ secs: 1.5, times: { alone: 700 } });
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      a.send({ t: "presence", p: { mic: talk } });
      a.ask({ do: "put", sleeve: await r.one("Album Two") });
      await b.needle("down");
      if (talk) {
        await until("three songs", async () => plays((await r.mac()).log).length >= 3);
        a.send({ t: "presence", p: { mic: false } });
      }
      await b.needle("over");
      if (!talk) expect(plays((await r.mac()).log)).toEqual(["b1"]);
    }
  });
});

describe("what its owner chooses is theirs", () => {
  const theirs = { play: "stray", picked: true }; // (found in Apple Music: it is on no playlist, like what Autoplay picks)

  it("on what came by itself, and near the end of the last song too: it plays on there, and nothing of it is told or heard", async () => {
    const chooses = async (when: string) => {
      const r = await endless({ secs: when === "on a pick" ? 4 : 12 });
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      const ear = await r.ear("b");
      a.ask({ do: "put", sleeve: await r.one("Album Two") });
      const { on } = await b.needle("down");
      if (when === "on a pick") {
        await r.mac({ picks: ["p1"] });
        await song(b, "Picked p1");
        await Bun.sleep(500);
      } else await Bun.sleep(on!.began + 12_000 - Number.parseInt(when) * 1000 - now());
      const at = now();
      await r.mac(theirs);
      if (when === "on a pick") {
        await b.needle("up");
        expect(await letGoOf(r)).toMatchObject({ state: "playing", song: "stray" });
      }
      // (so near the end it cannot be told from what a crossfade brings: then it is not let in, and the room goes on)
      else await until("something of the library", () => b.now.on?.came && b.now.on.needle === "down" && b.now.on.sleeve.id[0] === "s");
      expect(JSON.stringify([...a.said, ...b.said])).not.toContain("Private");
      const [from, to] = [at + 60, when === "on a pick" ? Infinity : b.now.on!.began - 300];
      const { gap } = b.now.on!;
      for (const p of ear.parcels) if (p.at > from && p.at < to) expect(gap && p.at >= gap[0] - 100).toBeTruthy();
    };
    await Promise.all(["on a pick", "2 s before the end", "5 s before the end"].map(chooses));
  });

  it("on a playlist or in the library, at the very end: the needle goes up, and it is left alone", async () => {
    const r = await endless({ secs: 5 });
    const b = await r.device("b");
    b.ask({ do: "put", sleeve: await r.one("Album Two") });
    const { on } = await b.needle("down");
    await Bun.sleep(on!.began + 3500 - now());
    await r.mac({ play: "c1" });
    await b.needle("up");
    expect(await letGoOf(r)).toMatchObject({ state: "playing", song: "c1" });
    b.ask({ do: "skip" });
    await Bun.sleep(200);
    expect(await r.mac()).toMatchObject({ state: "playing", song: "c1" });
  });

  it("and when what they let the room hear is over, what Music goes on to is not told; something from the library follows", async () => {
    const r = await endless({ secs: 4 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    await b.needle("down");
    await r.mac({ goesOn: true });
    const next = await until("something of the library", () => b.now.on?.came && b.now.on.needle === "down" && b.now.on);
    expect(next.sleeve.id[0]).toBe("s");
    expect(JSON.stringify(b.said)).not.toContain("Private");
  });

  it("a pick that is gone when they have used Music meanwhile: pressing play goes on with something else", async () => {
    const r = await endless({ secs: 3 });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await a.needle("down");
    await r.mac({ picks: ["p1"] });
    await song(a, "Picked p1");
    a.ask({ do: "lift" });
    await letGoOf(r);
    await r.mac({ play: "stray" });
    await r.mac({ pause: true });
    a.ask({ do: "lower" });
    expect(await until("something else", () => a.now.on?.needle === "down" && a.now.on)).toMatchObject({ came: true, sleeve: { id: expect.stringMatching(/^s/) } });
  });
});

describe("which song goes with it", () => {
  type Row = [id: string, name: string, by: string, album?: string, secs?: number, added?: number];
  const lib = (rows: Row[]): Library => ({
    id: rows.map((r) => r[0]), name: rows.map((r) => r[1]), artist: rows.map((r) => r[2]), albumArtist: rows.map((r) => r[2]), album: rows.map((r) => r[3] ?? ""),
    secs: rows.map((r) => r[4] ?? 200), disc: rows.map(() => 1), no: rows.map((_, i) => i), added: rows.map((r) => (r[5] ?? 0) * 86_400), many: rows.map(() => false), lists: [],
  });
  const at = (l: Library, i: number) => ({ id: l.id[i]!, name: l.name[i]!, by: l.artist[i]! });
  const still = () => 0.5;

  test("the next on its album, then somebody who plays on it, then what came into the library with it", () => {
    const l = lib([["1", "One", "Ana", "X"], ["2", "Two", "Ana", "X"], ["3", "Three", "Ana & Ben", "Y"], ["4", "Four", "Ben", "Z"], ["5", "Far", "Cem", "", 200, 900], ["6", "Near", "Dee", "", 200, 901]]);
    expect(nextSong(l, at(l, 0), [], new Set(), 60, still)!.id).toBe("2");
    expect(nextSong(l, at(l, 3), [], new Set(), 60, still)!.id).toBe("3");
    expect(nextSong(l, at(l, 4), [], new Set(), 60, still)!.id).toBe("6");
  });
  test("no noises, nothing that would not play, no other version of what has just been on; what was on longest ago when nothing else is left", () => {
    const l = lib([["1", "One", "Ana"], ["2", "Ping", "Ana", "", 2], ["3", "One (Live)", "Ana"], ["4", "Broken", "Ana"], ["5", "Else", "Zed"]]);
    expect(nextSong(l, at(l, 0), [], new Set(["4"]), 60, still)!.id).toBe("5");
    expect(nextSong(l, at(l, 0), [at(l, 4), at(l, 0)], new Set(["4"]), 60, still)!.id).toBe("5");
    expect(nextSong(lib([["1", "One", "Ana"]]), { id: "1", name: "One", by: "Ana" }, [])!.id).toBe("1");
    expect(nextSong(lib([]), { id: "", name: "One", by: "Ana" }, [])).toBeNull();
  });
  test("a song that is not in the library, and one voice not for ever", () => {
    const l = lib([...Array.from({ length: 30 }, (_, i): Row => [`a${i}`, `A${i}`, "Ana"]), ...Array.from({ length: 30 }, (_, i): Row => [`b${i}`, `B${i}`, `Other ${i}`])]);
    const heard = [{ id: "", name: "Elsewhere", by: "Ana, Ben" }];
    for (let i = 0; i < 20; i++) heard.push(nextSong(l, heard.at(-1)!, heard)!);
    expect(heard[1]!.by).toBe("Ana");
    expect(new Set(heard.map(oneSong)).size).toBe(21);
    expect(heard.some((s) => s.by.startsWith("Other"))).toBe(true);
  });
  test("names, and what may be asked", () => {
    expect(makers("Ana, Ben & Cem feat. Dée")).toEqual(["ana", "ben", "cem", "dee"]);
    expect(makers("Alexandra Withers")).toEqual(["alexandra withers"]);
    expect(oneSong({ name: "Copper - Remastered", by: "Ana & Ben" })).toBe(oneSong({ name: "Copper (Live)", by: "Ana" }));
    expect(cleanAsk({ do: "endless", on: false, x: 1 })).toEqual({ do: "endless", on: false });
    expect(BEHIND).toBe(2000);
  });
});

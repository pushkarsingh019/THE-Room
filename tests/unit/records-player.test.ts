// The record player as the room runs it: with a stand-in for the Mac helper, over the real lines.
import { describe, expect } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BEHIND, heardAt } from "../../src/shared/music";
import { it, letGoOf, now, theRoom, until } from "./music-room";

describe("a record", () => {
  it("goes on for both, plays song after song, and is over when it is over", async () => {
    const r = await theRoom();
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    b.ask({ do: "put", sleeve: await r.one("Album One") });
    const m = await a.needle("down");
    expect(m.on).toMatchObject({ by: "b", n: 0, song: { name: "First", by: "Ana Band" }, sleeve: { title: "Album One", songs: 3 } });
    expect(m.on!.whole).toBeCloseTo(3.6, 1);
    expect(Math.abs(m.on!.began - now())).toBeLessThan(600);
    expect(m.on!.from!).toBeLessThanOrEqual(m.on!.began);
    expect(b.now).toEqual(a.now);
    await until("the second song", () => a.now.on?.n === 1);
    // between two songs nothing else is to be heard
    expect(a.now.on!.gap![0]).toBeGreaterThan(m.on!.began + 1100);
    expect(a.now.on!.gap![1]).toBeGreaterThan(a.now.on!.gap![0] - 200);
    expect(a.now.on!.gap![1]).toBeLessThan(a.now.on!.began - 30); // (its first note is not missed)
    expect(a.now.on!.before).toBeCloseTo(1.2, 1);
    await until("the third", () => a.now.on?.n === 2);
    await a.needle("over");
    const mac = await r.mac();
    expect(mac).toMatchObject({ state: "stopped", listening: false });
    expect(mac.log.filter((l) => l.startsWith("play"))).toEqual(["play a1", "play a2", "play a3"]);
    await Bun.sleep(400);
    expect((await r.mac()).state).toBe("stopped"); // nothing plays on by itself
  });

  it("the needle is lifted at once, and goes down again where it was", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await b.needle("down");
    await Bun.sleep(BEHIND + 500);
    const t = performance.now();
    b.ask({ do: "lift" });
    const up = await a.needle("up");
    expect(performance.now() - t).toBeLessThan(500);
    expect(up.on!.from).toBeNull();
    // where it stood in the room, which is two seconds behind Music
    expect(up.on!.at).toBeGreaterThan(0.2);
    expect(up.on!.at).toBeLessThan(1);
    const { log } = await until("Music is quiet", async () => ((await r.mac()).listening ? null : r.mac()));
    expect(log.slice(-2)).toEqual(["pause", "listen false"]); // first quiet, and only then out of the room's hands
    a.ask({ do: "lower" });
    const down = await b.needle("down");
    expect(heardAt(down.on!, down.on!.began + BEHIND + up.on!.at * 1000)).toBeCloseTo(up.on!.at, 1);
    expect((await r.mac()).log).toContain(`play b1 ${Math.round(up.on!.at * 10) / 10}`);
  });

  it("a song can be skipped, one can be chosen, and after the last one it is over", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album One");
    a.ask({ do: "put", sleeve: id, song: 1 });
    expect((await a.needle("down")).on).toMatchObject({ n: 1, song: { name: "Second" } });
    a.ask({ do: "skip" });
    await until("the third song", () => a.now.on?.n === 2 && a.now.on.needle === "down");
    a.ask({ do: "skip" });
    await a.needle("over");
    a.ask({ do: "lower" });
    expect((await a.needle("down")).on).toMatchObject({ n: 0, before: 0 });
  });

  it("a playlist plays in its own order, without what is not there any more", async () => {
    const r = await theRoom();
    const a = await r.device("a");
    const { sleeves } = await r.sleeves("shelf=playlists");
    expect(sleeves).toEqual([{ id: "pL1", title: "both of them", by: "", songs: 2 }]);
    const inside = (await (await r.http("/api/music/sleeve/pL1")).json()) as any;
    expect(inside.songs.map((s: any) => s.name)).toEqual(["Alone", "First"]);
    expect(JSON.stringify(inside)).not.toContain("b1");
    a.ask({ do: "put", sleeve: "pL1" });
    await until("the second song", () => a.now.on?.n === 1);
    expect(a.now.on!.song.name).toBe("First");
  });

  it("what Music goes on to by itself is not let in", async () => {
    const r = await theRoom();
    const a = await r.device("a");
    const id = await r.one("Album Two");
    await r.mac({ goesOn: true });
    a.ask({ do: "put", sleeve: id });
    const m = await a.needle("down");
    await a.needle("over");
    const last = a.said.find((x) => x.on?.gap)!.on!;
    expect(last.gap![0]).toBeLessThan(m.on!.began + 1300);
    expect(last.gap![1]).toBeNull();
    expect(await r.mac()).toMatchObject({ state: "paused", listening: false });
  });
});

describe("it stops", () => {
  it("for a film, and waits until that is over", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    const film = (playing: boolean) => ({ op: "put", obj: { id: "film", type: "activity", v: 1, x: 100, y: 100, w: 480, h: 300, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { activity: "video", state: { playing } } } });
    a.ops([film(true)]);
    await a.needle("up");
    a.ask({ do: "lower" });
    await until("it says why", () => a.now.no === "film");
    expect(a.now.trouble).toBeNull();
    a.ops([{ op: "patch", id: "film", set: { boxed: Date.now() } }]);
    await Bun.sleep(100);
    a.ask({ do: "lower" });
    await a.needle("down");
  });

  it("when nobody is in the room", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await a.needle("down");
    a.leave();
    expect(await until("Music is quiet", async () => ((await r.mac()).listening ? null : r.mac()))).toMatchObject({ state: "paused" });
    const again = await r.device("b");
    expect(again.now.on).toBeNull();
  });

  it("at the end of the song when nobody has touched anything for hours", async () => {
    const r = await theRoom({ times: { alone: 300 } });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album One") });
    await a.needle("over");
    expect((await r.mac()).log.filter((l) => l.startsWith("play"))).toEqual(["play a1"]);
  });

  it("when somebody at the Mac takes Music back", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    await r.mac({ play: "a3" });
    await a.needle("up");
    await Bun.sleep(100);
    // it is let go of, and goes on playing for them
    expect(await r.mac()).toMatchObject({ state: "playing", song: "a3", listening: false });
  });
});

describe("the player", () => {
  const away = (is: boolean) => [{ op: "patch", id: "own-record-player", set: { boxed: is ? Date.now() : null } }];

  it("can be put away and got out while a record plays: nothing of it is missing, and nothing begins anew", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const ear = await r.ear("b");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    const { on } = await b.needle("down");
    await until("it is heard", () => ear.parcels.length > 3);
    for (const [who, is] of [[a, true], [b, false], [b, true], [a, false]] as const) {
      who.ops(away(is));
      await Bun.sleep(400);
    }
    expect(b.now.on).toEqual(on!);
    const all = ear.parcels.flatMap((p) => p.packets.map((_, i) => p.seq + i));
    expect(all).toEqual(all.map((_, i) => all[0]! + i));
    expect((await r.mac()).log.filter((l) => /^(play|pause|listen)/.test(l))).toEqual(["listen true", expect.stringMatching(/^play/)]);
  });

  it("need not be out for a record to be put on, lifted, lowered, or heard by whoever comes in", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    a.ops(away(true));
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await a.needle("down");
    a.ask({ do: "lift" });
    await a.needle("up");
    a.ask({ do: "lower" });
    await a.needle("down");
    const [b, ear] = [await r.device("b"), await r.ear("b")];
    expect(b.now.on).toMatchObject({ needle: "down", song: { name: "Alone" } });
    await until("it is heard", () => ear.parcels.length > 3);
    b.ask({ do: "lift" });
    await a.needle("up");
  });
});

/** Why it has stopped is written in the room's log, and what was on is not. */
describe("the needle goes up", () => {
  const ups = (log: string[]) => log.filter((l) => l.includes("the needle is up")).map((l) => l.replace(/^.*?s: /, ""));

  it("for a reason, and that is in the log, without a name", async () => {
    const log: string[] = [];
    const r = await theRoom({ secs: 60, log });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album One");
    const again = async () => (a.ask({ do: "put", sleeve: id }), await a.needle("down"));
    await again();
    b.ask({ do: "lift" });
    await a.needle("up");
    await again();
    await r.mac({ pause: true });
    await a.needle("up");
    await again();
    await r.mac({ play: "c1" });
    await a.needle("up");
    await again();
    a.ops([{ op: "put", obj: { id: "film", type: "activity", v: 1, x: 100, y: 100, w: 480, h: 300, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { activity: "video", state: { playing: true } } } }]);
    await a.needle("up");
    a.ops([{ op: "patch", id: "film", set: { boxed: Date.now() } }]);
    await again();
    a.leave();
    b.leave();
    await until("all five", () => ups(log).length === 5);
    expect(ups(log)).toEqual(["somebody in the room lifted it", "Music was paused, and not by the room", "something else is playing in Music", "a film is on", "nobody is in the room"]);
    expect(log.filter((l) => l.startsWith("music:")).join("\n")).not.toMatch(/First|Ana|Ben|Stray|Album/);
  });

  it("but not because Music was too busy to say what it plays, or said once that it does not", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const ear = await r.ear("a");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    const { on } = await a.needle("down");
    await until("it is heard", () => ear.parcels.length > 3);
    await r.mac({ nameless: true });
    await Bun.sleep(900);
    const n = ear.parcels.length;
    await Bun.sleep(300);
    expect(ear.parcels.length).toBeGreaterThan(n); // and it is heard all the while
    await r.mac({ nameless: false });
    for (const state of ["paused", "stopped"]) {
      await r.mac({ blip: state });
      await Bun.sleep(400);
    }
    expect(a.now.on).toEqual(on!);
    expect(await r.mac()).toMatchObject({ state: "playing", listening: true });
    // something that has no name at all is still something else, and theirs
    await r.mac({ play: "a1", nameless: true });
    await a.needle("up");
    expect(await letGoOf(r)).toMatchObject({ state: "playing", song: "a1" });
  });

  it("but not for good when Music goes on by itself before the end, to what it has picked: that is never left playing there", async () => {
    const log: string[] = [];
    const r = await theRoom({ secs: 4, log });
    const [a, ear] = [await r.device("a"), await r.ear("a")];
    const three = await r.one("Album One");
    await r.mac({ early: 1.2 });
    a.ask({ do: "put", sleeve: three });
    await a.needle("down");
    for (const [n, name] of ["Second", "Third"].entries()) {
      const { on } = await until(name, () => a.now.on!.n === n + 1 && a.now);
      expect(on).toMatchObject({ needle: "down", song: { name } });
    }
    await a.needle("over");
    expect(ear.said.length + ear.hear.length).toBeGreaterThan(0);
    const left = await letGoOf(r);
    expect(left.state).toBe("paused");
    expect(left.aloud).toBeLessThan(60);
    expect(log.filter((l) => l.startsWith("music:")).map((l) => l.replace(/\d+\.\d/, "N"))).toEqual(Array(3).fill("music: Music went on by itself, N s before the end of a song of 4.0 s"));
  });

  it("and the room knows that songs are cut short, until one has lasted to its end; the same song beginning anew counts as well", async () => {
    const r = await theRoom({ secs: 4 });
    const a = await r.device("a");
    const id = await r.one("Album One");
    await r.mac({ early: 1.2, repeats: true });
    a.ask({ do: "put", sleeve: id });
    expect((await a.needle("down")).blends).toBeUndefined();
    const second = await until("the second", () => a.now.on!.n === 1 && a.now);
    expect(second).toMatchObject({ blends: true, on: { needle: "down", song: { name: "Second" } } });
    await r.mac({ early: 0 });
    expect(await until("the third", () => a.now.on!.n === 2 && a.now)).toMatchObject({ on: { needle: "down" } });
    expect(a.now.blends).toBeUndefined();
    // somebody at the Mac may still move a song along, and back to its beginning
    await r.mac({ play: "a3", at: 1.9 });
    await r.mac({ play: "a3", at: 0.1 });
    await Bun.sleep(300);
    expect(a.now.on).toMatchObject({ needle: "down", n: 2 });
  });

  it("but what its owner chooses 20 s before the end is theirs, on a playlist or not, and what AutoMix begins there is not", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album One");
    /** the first song, 20 s before its end */
    const late = async () => {
      if (a.now.on) a.ask({ do: "lift" }), await a.needle("up");
      await r.mac({ early: 0, stop: true });
      a.ask({ do: "put", sleeve: id });
      const { on } = await a.needle("down");
      await r.mac({ play: "a1", at: 40 });
      await until("it is there", () => a.now.on!.began < on!.began - 30_000);
    };
    await late();
    // back to its beginning, or "previous": it goes on from there
    const was = a.now.on!.began;
    await r.mac({ play: "a1" });
    await until("moved along", () => a.now.on!.began > was + 30_000);
    await Bun.sleep(300);
    expect(a.now.on).toMatchObject({ needle: "down", n: 0 });
    expect(a.now.blends).toBeUndefined();
    // something they have searched for in Apple Music
    await late();
    await r.mac({ play: "stray", picked: true });
    await a.needle("up");
    expect(await letGoOf(r)).toMatchObject({ state: "playing", song: "stray" });
    // and what has been seen of AutoMix: another song, 5 s into it, or the same one, 7 s into it
    for (const it of [{ into: 4.8 }, { into: 7.1, repeats: true }]) {
      await late();
      await r.mac({ early: 19.5, ...it });
      await until("the next song", () => a.now.on!.n === 1 && a.now.on!.needle === "down");
      expect(a.now.blends).toBe(true);
      expect((await r.mac()).song).toBe("a2");
    }
  });

  it("and nobody is told that songs are cut short when Autoplay goes on after the end of one", async () => {
    const log: string[] = [];
    const r = await theRoom({ secs: 2, log });
    const a = await r.device("a");
    const id = await r.one("Album One");
    await r.mac({ early: 0.05 });
    a.ask({ do: "put", sleeve: id });
    await until("the third", () => a.now.on?.n === 2);
    await a.needle("over");
    expect(a.said.some((m) => m.blends)).toBe(false);
    expect(log.filter((l) => l.startsWith("music:"))).toEqual([]);
    expect((await letGoOf(r)).state).toBe("paused");
  });

  for (const how of ["the needle is lifted", "the helper dies"])
    it(`and when ${how} at that very moment, what Music has picked is stopped all the same`, async () => {
      const r = await theRoom({ secs: 4 });
      const a = await r.device("a");
      const id = await r.one("Album Two");
      await r.mac({ early: 1.2 });
      a.ask({ do: "put", sleeve: id });
      const { on } = await a.needle("down");
      await Bun.sleep(on!.began + 2800 - now());
      if (how === "the needle is lifted") a.ask({ do: "lift" });
      else await r.mac({ die: true }).catch(() => {});
      // (a helper that has died is started again, stops Music, and lets the record go on where it was: for the room, and not on that Mac)
      const quiet = async () => {
        const m = await r.mac();
        return m.state !== "playing" || (how === "the helper dies" && m.listening && m.song === "b1");
      };
      await until("it is quiet there", quiet);
      await Bun.sleep(300);
      expect(await quiet()).toBe(true);
      expect((await r.mac()).aloud).toBeLessThan(how === "the helper dies" ? 1500 : 60);
    });

  it("and for good when it is its owner who has chosen something, from a playlist, as late as that", async () => {
    const r = await theRoom({ secs: 4 });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album One") });
    const { on } = await a.needle("down");
    await Bun.sleep(on!.began + 2900 - now());
    await r.mac({ play: "c1" });
    await a.needle("up");
    expect(await letGoOf(r)).toMatchObject({ state: "playing", song: "c1" });
  });

  it("and not at the end of a song that is over sooner than Music said: the next one follows", async () => {
    const log: string[] = [];
    const r = await theRoom({ secs: 30, log });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: await r.one("Album One") });
    const { on } = await a.needle("down");
    await r.mac({ play: "a1", at: 18 }); // (to get there sooner)
    await until("it is there", () => a.now.on!.began < on!.began - 10_000);
    await r.mac({ stop: true });
    const next = await until("the next one", () => a.now.on!.n === 1 && a.now.on);
    expect(next).toMatchObject({ needle: "down", song: { name: "Second" } });
    expect(log.some((l) => /a song of 30\.0 s was over after 18\.\d s/.test(l))).toBe(true);
    // one that stops as soon as it has begun has not been played at all, and the rest of the record is not run through
    await r.mac({ stop: true });
    expect((await a.needle("up")).trouble).toBe("wont");
    expect(a.now.on!.n).toBe(1);
  });

});

/** Whatever people do at the same moment, only one whole thing at a time is said to Music. */
describe("at the same moment", () => {
  const noise = (log: string[]) => log.filter((l) => /^(play|pause|listen)/.test(l));

  it("another record is put on just as the last one ends", async () => {
    const r = await theRoom();
    const a = await r.device("a");
    const [one, two] = [await r.one("Album One"), await r.one("Album Two")];
    a.ask({ do: "put", sleeve: two });
    await a.needle("down");
    await r.mac({ slow: { pause: 250 } });
    await until("it ends", () => a.now.on?.gap);
    a.ask({ do: "put", sleeve: one });
    await until("the other one", () => a.now.on?.needle === "down" && a.now.on.song.name === "First");
    const { log, ...mac } = await r.mac();
    expect(mac).toMatchObject({ state: "playing", song: "a1", listening: true });
    expect(noise(log)).toEqual(["listen true", "play b1", "pause", "listen false", "listen true", "play a1"]);
  });

  it("a film begins, or everybody leaves, while the arm is coming down: Music is let go of all the same", async () => {
    const film = { op: "put", obj: { id: "film", type: "activity", v: 1, x: 100, y: 100, w: 480, h: 300, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { activity: "video", state: { playing: true } } } };
    for (const what of ["film", "leave"]) {
      const r = await theRoom({ secs: 60 });
      const a = await r.device("a");
      const id = await r.one("Album Two");
      await r.mac({ slow: { listen: 300, count: 200 } });
      a.ask({ do: "put", sleeve: id });
      if (what !== "leave") await a.needle("coming");
      if (what === "film") a.ops([film]);
      else a.leave();
      await Bun.sleep(1200);
      const mac = await until("it is let go of", () => r.mac().then((m) => !m.listening && m));
      expect(mac.state).not.toBe("playing");
      const b = await r.device("b");
      expect(b.now.on?.needle ?? null).toBe(what === "film" ? "up" : null);
    }
  });

  it("the needle is lifted while a song is still on its way from the internet", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const [one, two] = [await r.one("Album One"), await r.one("Album Two")];
    await r.mac({ slow: { play: 900 } });
    a.ask({ do: "put", sleeve: two });
    await b.needle("coming");
    await Bun.sleep(100);
    const t = performance.now();
    a.ask({ do: "put", sleeve: one }); // (this has not begun, and is not wanted any more either)
    b.ask({ do: "lift" });
    await a.needle("up");
    expect(performance.now() - t).toBeLessThan(500);
    const { log } = await until("it is quiet", async () => ((await r.mac()).log.at(-1) === "listen false" ? r.mac() : null));
    expect(noise(log)).toEqual(["listen true", "play b1", "pause", "listen false"]);
    await Bun.sleep(300);
    expect(a.now.on).toMatchObject({ needle: "up", song: { name: "Alone" } });
  });

  it("both press for the next song, or one presses when it has just begun", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    a.ask({ do: "put", sleeve: await r.one("Album One") });
    const { on } = await a.needle("down");
    const skip = { do: "skip", sleeve: on!.sleeve.id, n: 0 };
    a.ask(skip);
    b.ask(skip);
    await until("the second song", () => a.now.on?.n === 1 && a.now.on.needle === "down");
    b.ask(skip); // (what they heard was the first one still)
    await Bun.sleep(300);
    expect(a.now.on).toMatchObject({ n: 1, needle: "down" });
    expect((await r.mac()).log.filter((l) => l.startsWith("play"))).toEqual(["play a1", "play a2"]);
  });

  it("the same record is put on again: what it was playing before is not taken for its beginning", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    await Bun.sleep(1200);
    await r.mac({ slow: { play: 200 } });
    const t = now();
    a.ask({ do: "put", sleeve: id });
    await a.needle("coming");
    const { on } = await a.needle("down");
    expect(on!.began).toBeGreaterThan(t + 100);
    expect(on!.from).toBeGreaterThan(t);
  });
});

describe("the sound", () => {
  it("comes stamped, whole, and small to a line that cannot take it", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    const [near, slow] = await Promise.all([r.ear("a"), r.ear("b", { slow: true })]);
    near.ws.send(JSON.stringify({ c: 42 }));
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    await Bun.sleep(2600);
    await until("a good deal of it is here", () => near.parcels.length > 16);
    expect(near.said[0]).toMatchObject({ c: 42 });
    expect(Math.abs(near.said[0].s - now())).toBeLessThan(6000);
    const p = near.parcels;
    for (let i = 1; i < p.length; i++) {
      expect(p[i]!.seq).toBe(p[i - 1]!.seq + 5);
      expect(p[i]!.at - p[i - 1]!.at).toBeCloseTo(100, 3);
    }
    // it gets here long before it is to be heard (also on a Mac with a lot to do)
    expect(Math.max(...p.map((x) => x.came - x.at))).toBeLessThan(BEHIND - 600);
    expect(p[0]!.packets.every((k) => k.length === 60)).toBe(true); // (later on, a Mac with a lot to do may be slow to say that it came)
    // the one that never says it got anything is given the small version, and then nothing more for a while
    expect(slow.parcels.some((x) => x.packets[0]!.length === 20)).toBe(true);
    expect(slow.parcels.length).toBeLessThan(p.length);
    // somebody who comes later gets what has not been heard yet
    const late = await r.ear("b");
    await until("nearly all of the last two seconds", () => late.parcels.length > 12, 300);
    // and then goes on without a gap, also when the first word back from them takes its time
    const far = await r.ear("b", { slow: true });
    await Bun.sleep(600);
    expect(far.parcels.length).toBeGreaterThan(16);
    for (let i = 1; i < far.parcels.length; i++) expect(far.parcels[i]!.seq).toBe(far.parcels[i - 1]!.seq + 5);
  });

  it("brings with it what of it is to be heard: first of all, and whenever that changes", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const early = await r.ear("b");
    await until("it is said first", () => early.hear.length);
    expect(early.hear[0]).toMatchObject({ from: null, gap: null, came: 0 });
    a.ask({ do: "put", sleeve: await r.one("Album One") });
    const { v, on } = await b.needle("down");
    await until("that it is down", () => early.hear.at(-1)!.v === v);
    expect(early.hear.at(-1)).toMatchObject({ from: on!.from, gap: null });
    const late = await r.ear("b");
    await until("and to whoever comes later", () => late.hear.length);
    expect(late.hear[0]).toMatchObject({ v, from: on!.from, came: 0 });
    a.ask({ do: "lift" });
    const up = await b.needle("up");
    for (const ear of [early, late]) await until("that it is up", () => ear.hear.at(-1)!.v === up.v && ear.hear.at(-1)!.from === null);
    for (let i = 1; i < early.hear.length; i++) expect(early.hear[i]!.v).toBeGreaterThan(early.hear[i - 1]!.v);
  });

  it("covers are fetched once, and a record without one has none", async () => {
    const r = await theRoom();
    await r.device("a");
    const [one, two] = [await r.one("Album One"), await r.one("Album Two")];
    for (let i = 0; i < 3; i++) expect(await (await r.http(`/api/music/cover/${one}`)).text()).toBe("jpeg of a1 at 240");
    expect(await (await r.http(`/api/music/cover/${one}?big`)).text()).toBe("jpeg of a1 at 600");
    expect((await r.http(`/api/music/cover/${two}`)).status).toBe(204);
    expect((await r.mac()).log.filter((l) => l === "cover").length).toBe(3);
  });
});

describe("the crate", () => {
  it("has the playlists of today, and reads the songs again only when they are others", async () => {
    const r = await theRoom({ times: { stale: 50 } });
    await r.sleeves("shelf=playlists");
    const inside = async (id: string) => ((await (await r.http(`/api/music/sleeve/${id}`)).json()) as any).songs.map((s: any) => s.name);
    expect(await inside("pL1")).toEqual(["Alone", "First"]);
    await r.mac({ lists: [{ id: "L1", name: "both of them", songs: 2, ids: ["a3", "a2"] }, { id: "L2", name: "new", songs: 1, ids: ["c1"] }] });
    await Bun.sleep(60);
    await until("the new one", async () => (await r.sleeves("shelf=playlists")).sleeves.some((s: any) => s.title === "new"));
    expect(await inside("pL1")).toEqual(["Third", "Second"]);
    expect((await r.mac()).log.filter((l) => l === "library")).toHaveLength(1);
    await r.mac({ add: ["d1", "Brand New", "Dee", ""] });
    await Bun.sleep(60);
    await until("the new song", async () => (await r.sleeves("q=brand")).of === 1);
    expect((await r.mac()).log.filter((l) => l === "library")).toHaveLength(2);
  });

  it("says when there may be more to see in a moment", async () => {
    const r = await theRoom({ times: { stale: 50, glance: 100 } });
    await r.sleeves("shelf=lately");
    await r.mac({ slow: { count: 1500 }, play: "stray" }); // (far slower than the glance, however busy this computer is)
    await Bun.sleep(60);
    const c = (await (await r.http("/api/music/crate?shelf=lately")).json()) as any;
    expect(c).toMatchObject({ state: "ready", more: true });
    await until("there it is", async () => (await r.sleeves("shelf=lately")).sleeves[0].id[0] === "n");
  });
});

describe("when it goes wrong", () => {
  it("a room without a Music app says so", async () => {
    const r = await theRoom({ noMusic: true });
    const a = await r.device("a");
    expect(await r.sleeves("shelf=lately")).toEqual({ state: "nowhere", sleeves: [], of: 0 });
    a.ask({ do: "put", sleeve: "pL1" });
    await until("it says why", () => a.now.no === "nowhere");
  });

  it("leave that was not given, a song that will not play, and silence", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    await r.mac({ says: "refused" });
    a.ask({ do: "put", sleeve: id });
    await until("refused", () => a.now.trouble === "refused");
    await r.mac({ says: "ask" });
    a.ask({ do: "put", sleeve: id });
    await until("not asked yet", () => a.now.trouble === "ask");
    await r.mac({ says: null });
    a.ask({ do: "put", sleeve: "agone" });
    await until("it is not there", () => a.now.no === "wont");
    a.ask({ do: "put", sleeve: id });
    expect((await a.needle("down")).trouble).toBeNull();
    await r.mac({ silence: true });
    await until("silent", () => a.now.trouble === "silent");
    expect(a.now.on!.needle).toBe("down");
    // and that is over when something comes through
    await r.mac({ silence: false });
    await until("not any more", () => a.now.trouble === null);
  });

  it("the Mac itself is silent all the while: before, between two songs, and after", async () => {
    const r = await theRoom({ secs: 2.6 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album One");
    // (its owner was listening to something: that stops when a record is put on)
    await r.mac({ play: "c1", goesOn: true });
    await Bun.sleep(100);
    expect((await r.mac()).aloud).toBeGreaterThan(50);
    a.ask({ do: "put", sleeve: id });
    await b.needle("coming");
    await until("it begins", async () => (await r.mac()).log.some((l) => l.startsWith("play")));
    await r.mac({ aloud: 0 });
    await b.needle("down");
    await until("the next song", () => b.now.on!.n === 1);
    b.ask({ do: "skip" });
    await until("the last one", () => b.now.on!.n === 2 && b.now.on!.needle === "down");
    b.ask({ do: "back" });
    await until("the one before", () => b.now.on!.n === 1 && b.now.on!.needle === "down");
    b.ask({ do: "lift" });
    await letGoOf(r);
    b.ask({ do: "lower" });
    await b.needle("down");
    await b.needle("over", 12_000);
    expect(await letGoOf(r)).toMatchObject({ aloud: 0 });
    await Bun.sleep(300);
    expect((await r.mac()).aloud).toBe(0);
  });

  it("nor is what its owner has let the room hear left playing there when the helper dies: it goes on here", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "stray", at: 10 });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    await r.mac({ die: true }).catch(() => {});
    const more = (await until("it goes on", () => b.now.on!.began !== on!.began && b.now.on!.needle === "down" && b.now)).on!;
    expect(more.sleeve.id).toBe(on!.sleeve.id);
    expect((await r.mac()).log.filter((l) => !/^(count|cover)/.test(l)).map((l) => l.split(" ")[0])).toEqual(["pause", "listen", "resume"]);
    // the second time within a minute it is left, and Music is quiet
    await r.mac({ die: true }).catch(() => {});
    await until("it is left", () => b.now.trouble === "away" && b.now.on!.needle === "up");
    await until("Music is quiet", () => r.mac().then((m) => m.state === "paused", () => false));
    b.ask({ do: "lower" });
    await b.needle("down");
  });

  it("back is to the beginning of the song they hear, and from there to the one before it", async () => {
    const r = await theRoom({ secs: 6 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album One");
    const at = (n: number, needle: string) => until(`song ${n} is ${needle}`, () => b.now.on?.n === n && b.now.on.needle === needle && b.now.on);
    a.ask({ do: "put", sleeve: id, song: 1 });
    const first = await at(1, "down");
    expect([first.before, first.back]).toEqual([6, true]);
    b.ask({ do: "back", sleeve: id, n: 1 });
    const zero = await at(0, "down");
    expect(zero.before).toBe(0);
    b.ask({ do: "back", sleeve: id, n: 0 }); // (there is none before the first)
    const again = await until("once more", () => b.now.on!.n === 0 && b.now.on!.needle === "down" && b.now.on!.began > zero.began + 40 && b.now.on);
    // Music goes on to the next one, and for two seconds they still hear this one: it is this one that begins again
    const next = await at(1, "down");
    expect(next.began).toBeGreaterThan(again.began);
    b.ask({ do: "back", sleeve: id, n: 0 });
    a.ask({ do: "back", sleeve: id, n: 1 }); // (both at once: once is enough)
    await at(0, "down");
    expect((await r.mac()).log.filter((l) => l.startsWith("play")).at(-1)).toBe("play a1");
    // with the needle up only the place changes
    await Bun.sleep(5300);
    b.ask({ do: "lift" });
    expect((await b.needle("up")).on!.at).toBeGreaterThan(3);
    b.ask({ do: "back" });
    expect((await until("at its beginning", () => b.now.on!.at === 0 && b.now.on))).toMatchObject({ n: 0, needle: "up" });
    b.ask({ do: "skip" });
    b.ask({ do: "skip" });
    await at(2, "up");
    b.ask({ do: "back" });
    expect((await at(1, "up")).before).toBe(6);
    b.ask({ do: "skip" });
    b.ask({ do: "skip" });
    // and when it is over, the last song once more
    expect((await b.needle("over")).on).toMatchObject({ n: 2, back: true, next: false });
    b.ask({ do: "back" });
    expect(await at(2, "down")).toMatchObject({ before: 12 });
  });

  it("and of what its owner has let the room hear, only to the beginning of that song", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "stray", at: 30 });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    expect(on!.back).toBe(true);
    b.ask({ do: "back", sleeve: on!.sleeve.id, n: 0 });
    const more = await until("it begins again", () => b.now.on!.began > on!.began + 20_000 && b.now.on);
    expect(more).toMatchObject({ needle: "down", sleeve: { id: on!.sleeve.id } });
    expect((await r.mac()).pos).toBeLessThan(3);
    b.ask({ do: "back", sleeve: "x-another", n: 0 });
    b.ask({ do: "lift" });
    await letGoOf(r);
    expect((await r.mac()).log.filter((l) => l === "rewind")).toHaveLength(1);
  });

  it("a helper that dies is started again, and the record goes on; the second time it is left", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    await r.mac({ die: true }).catch(() => {});
    await a.needle("up");
    await a.needle("down");
    expect((await r.mac()).log.slice(0, 1)).toEqual(["pause"]); // Music is not left playing out of the Mac's own speakers
    await r.mac({ die: true }).catch(() => {});
    await until("it is left", () => a.now.trouble === "away" && a.now.on?.needle === "up");
    a.ask({ do: "lower" });
    await a.needle("down");
  });

  it("the next song does not come: once it is lifted, the needle goes down on that one, and not at the end of the last", async () => {
    const r = await theRoom({ secs: 1.5, times: { begin: 2600 } });
    const b = await r.device("b");
    b.ask({ do: "put", sleeve: await r.one("Album One") });
    await b.needle("down");
    await r.mac({ comes: 60_000 });
    const m = await b.needle("up", 7000); // (it is not waited for without end)
    expect(m).toMatchObject({ trouble: "wont", on: { n: 0 } });
    await r.mac({ comes: 60 });
    b.ask({ do: "lower" });
    expect(await b.needle("down")).toMatchObject({ trouble: null, on: { n: 1, song: { name: "Second" }, before: 1.5 } });
  });

  it("the next song is refused: the last bar of this one is heard, and then it is said", async () => {
    const r = await theRoom({ secs: 1.5 });
    const b = await r.device("b");
    b.ask({ do: "put", sleeve: await r.one("Album One") });
    const { on } = await b.needle("down");
    await r.mac({ refuses: ["a2"] });
    const m = await b.needle("up", 6000);
    expect(m.trouble).toBe("wont");
    expect(now()).toBeGreaterThan(on!.began + 1500 + BEHIND - 50);
    expect((await r.mac()).listening).toBe(false);
  });

  it("a song that does not begin where the needle was put down is heard from where it is", async () => {
    const r = await theRoom({ secs: 60 });
    const b = await r.device("b");
    b.ask({ do: "put", sleeve: await r.one("Album One") });
    await b.needle("down");
    await Bun.sleep(4000);
    b.ask({ do: "lift" });
    expect((await b.needle("up")).on!.at).toBeGreaterThan(1.5);
    await until("Music is quiet", async () => (await r.mac()).state === "paused");
    await r.mac({ deaf: true });
    b.ask({ do: "lower" });
    const m = await b.needle("down");
    expect(m.on!.from!).toBeLessThan(now());
  });

  it("a cover that Music has no time for is there as soon as it has", async () => {
    const r = await theRoom({ secs: 60, times: { answer: 1500 } }); // (less, and a slow computer cannot even start the helper in it)
    const [one, two] = [await r.one("Album One"), await r.one("Album Two")];
    expect((await r.http(`/api/music/cover/${two}`)).status).toBe(204);
    await r.mac({ slow: { cover: 2500 } });
    const busy = await r.http(`/api/music/cover/${one}`);
    expect([busy.status, busy.headers.get("cache-control")]).toEqual([204, "no-store"]); // (no browser is to remember that)
    await r.mac({ slow: {} });
    await until("there it is", async () => (await r.http(`/api/music/cover/${one}`)).status === 200);
  });

  it("a helper that cannot be started again: it is tried until Music is quiet, but not once it plays something of theirs", async () => {
    for (const then of ["ours", "theirs"]) {
      const r = await theRoom({ secs: 60, times: { again: 150, answer: 1500 } });
      const b = await r.device("b");
      b.ask({ do: "put", sleeve: await r.one("Album Two") });
      await b.needle("down");
      await r.mac({ die: "for a while" }).catch(() => {});
      await until("it is said", () => b.now.trouble === "away");
      expect(b.now.on!.needle).toBe("up");
      const left = join(r.shut.replace(/shut$/, "music"));
      if (then === "theirs") writeFileSync(left, JSON.stringify({ state: "playing", song: "stray", pos: 0, wall: Date.now() }));
      rmSync(r.shut);
      const mac = await until("another one", () => r.mac().then((m) => m, () => null));
      if (then === "ours") {
        await until("Music is quiet", async () => (await r.mac()).state === "paused");
        b.ask({ do: "lower" });
        await b.needle("down");
      } else {
        await Bun.sleep(600);
        expect((await r.mac()).state).toBe("playing");
        expect(mac.song).toBe("stray");
      }
    }
  });

  it("nor what they have chosen when the song was long over; what Music has gone on to by itself is stopped", async () => {
    for (const then of ["theirs", "its own"]) {
      const r = await theRoom({ secs: 3, times: { again: 150, answer: 1500 } });
      const b = await r.device("b");
      b.ask({ do: "put", sleeve: await r.one("Album Two") });
      const { on } = await b.needle("down");
      await r.mac({ die: "for a while" }).catch(() => {});
      await until("it is said", () => b.now.trouble === "away");
      await Bun.sleep(on!.began + 3000 + (then === "theirs" ? 2500 : 0) - now());
      writeFileSync(r.shut.replace(/shut$/, "music"), JSON.stringify({ state: "playing", song: "stray", picked: true, pos: then === "theirs" ? 0 : 2, wall: Date.now() }));
      rmSync(r.shut);
      await until("another one", () => r.mac().then((m) => m, () => null));
      if (then === "its own") await until("Music is quiet", async () => (await r.mac()).state === "paused");
      else {
        await Bun.sleep(600);
        expect((await r.mac()).state).toBe("playing");
      }
    }
  });

  it("and so it is when the room had just gone on from what they let it hear", async () => {
    for (const then of ["", "it is tried again", "they choose something"]) {
      const r = await theRoom({ secs: 60, times: { again: 150, answer: 1500, brings: 700 } });
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      await r.sleeves("shelf=lately");
      await r.mac({ play: "a1", mute: ["pause"] });
      a.ask({ do: "put", sleeve: await r.now() });
      const { on } = await b.needle("down");
      b.ask({ do: "skip", sleeve: on!.sleeve.id, n: 0 });
      writeFileSync(r.shut, "");
      b.ask({ do: "lift" });
      const lifted = Date.now();
      await until("the helper is made an end of", () => r.mac({}, 0).then(() => false, () => true));
      const plays = (song: string, since: number) => writeFileSync(r.shut.replace(/shut$/, "music"), JSON.stringify({ state: "playing", song, pos: (Date.now() - since) / 1000, wall: Date.now() }));
      plays("stray", lifted);
      if (then === "it is tried again") {
        const no = b.said.length;
        b.ask({ do: "lower" });
        await until("it cannot be", () => b.said.slice(no).some((m) => m.no === "away" || m.trouble === "away"));
      }
      if (then === "they choose something") {
        await Bun.sleep(lifted + 1500 - Date.now());
        plays("b1", Date.now());
      }
      rmSync(r.shut);
      const mac = await until("another one", () => r.mac().then((m) => m, () => null));
      if (then !== "they choose something") await until("Music is quiet", () => r.mac().then((m) => m.state === "paused", () => false));
      else {
        await Bun.sleep(600);
        expect([mac.song, (await r.mac()).state]).toEqual(["b1", "playing"]);
      }
    }
  });

  it("a helper that stops answering is made an end of", async () => {
    const r = await theRoom({ secs: 60, times: { answer: 1500 } });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    const { pid } = await r.mac({ hangs: true });
    a.ask({ do: "lift" });
    await a.needle("up");
    // Music is not left playing: another one is started, for that alone
    const other = await until("another one", () => r.mac().then((m) => (m.pid !== pid && m.log.length ? m : null), () => null));
    expect(other.log).toEqual(["pause"]);
    a.ask({ do: "lower" });
    await a.needle("down");
  });

  it("the room stops, and Music with it; an idle helper is sent away", async () => {
    const r = await theRoom({ times: { idle: 200 } });
    const a = await r.device("a");
    const id = await r.one("Album Two");
    await until("it has been sent away", () => r.mac().then(() => false, () => true));
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    await Bun.sleep(500);
    expect((await r.mac()).listening).toBe(true); // not while it plays
    await r.room.stop();
    await until("it has left", () => r.mac().then(() => false, () => true));
  });
});

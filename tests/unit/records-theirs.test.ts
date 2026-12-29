// What belongs to whoever sits at the Mac that the room plays from: what they choose there is theirs, in every moment.
import { describe, expect } from "bun:test";
import { BEHIND } from "../../src/shared/music";
import { it, letGoOf, now, STOPS, theRoom, until } from "./music-room";

describe("what is not the room's", () => {
  it("what the owner listens to is shown to nobody else, and not taken from them", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album Two");
    await r.mac({ play: "stray" });
    expect((await r.sleeves("shelf=lately", "a")).sleeves[0]).toMatchObject({ title: "Private Song", by: "Somebody", songs: 1 });
    const its = await r.now();
    expect(JSON.stringify(await r.sleeves("shelf=lately", "b"))).not.toContain("Private");
    for (const x of [its, "n"]) expect([204, 404]).toContain((await r.http(`/api/music/sleeve/${x}`, "b")).status);
    expect((await r.http(`/api/music/cover/${its}`, "b")).status).toBe(204);
    expect((await r.http(`/api/music/cover/${its}`, "a")).status).toBe(200);
    b.ask({ do: "put", sleeve: id });
    await until("it says why", () => b.now.no === "busy");
    expect(a.said.every((m) => m.trouble === null && !m.no)).toBe(true); // that is nobody else's business
    b.ask({ do: "put", sleeve: its });
    await until("nor that", () => b.now.no === "wont");
    expect(await r.mac()).toMatchObject({ state: "playing", song: "stray", listening: false });
    // the owner can let the other one hear it
    a.ask({ do: "put", sleeve: its });
    expect((await b.needle("down")).on).toMatchObject({ sleeve: { title: "Private Song" }, song: { name: "Private Song" }, again: false, next: true });
    expect((await r.mac()).log.some((l) => l.startsWith("play") || l === "pause")).toBe(false);
  });

  it("what the owner has let the room hear has a sleeve of its own, and what they play next is theirs again", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    const cover = async (id: string, who: "a" | "b") => {
      const c = await r.http(`/api/music/cover/${id}`, who);
      return c.status === 200 ? c.text() : c.status;
    };
    await r.mac({ play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    const id = on!.sleeve.id;
    expect(id[0]).toBe("x");
    for (const who of ["a", "b"] as const) expect(await cover(id, who)).toBe("jpeg of now a1 at 240");
    expect((await (await r.http(`/api/music/sleeve/${id}`, "b")).json()) as any).toEqual({ sleeve: { id, title: "First", by: "Ana Band", songs: 1 }, songs: [{ name: "First", by: "Ana Band", secs: 60 }] });
    // it goes on with the same album, as another record
    await r.mac({ play: "a2" });
    const second = await until("the second song", () => b.now.on?.song.name === "Second" && b.now.on);
    expect(second.sleeve.id).not.toBe(id);
    expect(await cover(second.sleeve.id, "b")).toBe("jpeg of now a2 at 240");
    // and with nothing else, although Music says that everything is on one and the same playlist: the library
    for (const theirs of ["stray", "b1"]) {
      await r.mac({ play: theirs });
      await until("it is off", () => b.now.on === null);
      const { state, song, listening, log } = await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()));
      expect({ state, song, listening }).toEqual({ state: "playing", song: theirs, listening: false });
      expect(log).not.toContain("pause");
      const its = await r.now();
      for (const x of [its, id, second.sleeve.id]) {
        expect(await cover(x, "b")).toBe(204);
        expect((await r.http(`/api/music/sleeve/${x}`, "b")).status).toBe(404);
      }
      expect(await cover(its, "a")).toBe(`jpeg of now ${theirs} at 240`);
      expect(JSON.stringify(b.said)).not.toContain(theirs === "b1" ? "Alone" : "Private");
      if (theirs === "b1") break;
      // (once more, with a song that is not in the library at all: every one of those has the same number)
      await r.mac({ play: "a2" });
      a.ask({ do: "put", sleeve: await r.now() });
      await b.needle("down");
    }
  });

  it("the room hears the song its owner was asked about, and no other that has begun since", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately"); // (the helper is there from the first question on)
    await r.mac({ play: "a1" });
    const shown = await r.now();
    await r.mac({ play: "stray" });
    a.ask({ do: "put", sleeve: shown });
    await until("it says why", () => a.now.no === "past");
    expect(b.said.every((m) => m.on === null)).toBe(true);
    expect((await r.http(`/api/music/cover/${shown}`, "a")).status).toBe(204); // (nor is that one shown under its name)
    expect(((await (await r.http("/api/music/sleeve/n", "a")).json()) as any).sleeve).toMatchObject({ id: await r.now(), title: "Private Song" });
    // and if it goes on in the very moment between, that is not let in either
    await r.mac({ play: "a1", slow: { listen: 300 } });
    a.ask({ do: "put", sleeve: await r.now() });
    await b.needle("coming");
    await r.mac({ play: "stray" });
    await b.needle(null);
    expect(await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()))).toMatchObject({ state: "playing", song: "stray" });
    expect(JSON.stringify(b.said)).not.toContain("Private");
  });

  it("not a moment of what its owner plays next is sent to anybody, however busy Music is", async () => {
    // (a song that they let the room hear, and a record that is the room's)
    for (const shared of [true, false]) {
      const r = await theRoom({ secs: 60, times: { stale: 50 } });
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      await r.sleeves("shelf=lately"); // (the helper is there from the first question on)
      if (shared) await r.mac({ play: "a1" });
      a.ask({ do: "put", sleeve: shared ? await r.now() : await r.one("Album One") });
      await b.needle("down");
      const ear = await r.ear("b");
      await until("he hears it", () => ear.parcels.length > 8);
      // Music is asked for something that takes it long, and meanwhile they choose something else
      await r.mac({ slow: { count: 3600 } });
      await r.http("/api/music/crate?shelf=albums");
      await Bun.sleep(200);
      const at = now();
      await r.mac({ play: "stray" });
      await until("the room has seen it", () => b.now.on?.needle !== "down");
      await Bun.sleep(300);
      expect(now() - at).toBeGreaterThan(3000);
      for (const p of ear.parcels) expect(p.at + p.packets.length * 20).toBeLessThan(at + 100);
      // of what they did let him hear nothing is missing, and none of it comes too late
      for (let i = 1; i < ear.parcels.length; i++) expect(ear.parcels[i]!.seq).toBe(ear.parcels[i - 1]!.seq + 5);
      expect(Math.max(...ear.parcels.slice(20).map((p) => p.came - p.at))).toBeLessThan(BEHIND - 600);
    }
  });

  it("pressing for the next song leaves nothing playing at the Mac that nobody there has asked for", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "a1", slow: { next: 4600 } }); // (it has to come over the internet first)
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    const skip = { do: "skip", sleeve: on!.sleeve.id, n: 0 };
    a.ask(skip);
    await Bun.sleep(4200);
    b.ask(skip);
    await b.needle(null); // (Music has gone on to something that has nothing to do with it)
    const mac = await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()));
    expect(mac.state).toBe("paused");
    expect(mac.log.filter((l) => l === "next")).toHaveLength(1);
  });

  it("nor does stopping just after it, or when the album has just gone on by itself", async () => {
    const stops = async (how: string, { does = "skip", next = 0, seen = 0 } = {}) => {
      const r = await theRoom({ secs: 60, times: { empty: 1, ...(seen && { brings: 300 }) } });
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      await r.sleeves("shelf=lately");
      await r.mac({ play: "a1", slow: { next } });
      a.ask({ do: "put", sleeve: await r.now() });
      const { on } = await b.needle("down");
      if (does === "skip") b.ask({ do: "skip", sleeve: on!.sleeve.id, n: 0 });
      else await r.mac({ play: "a2" });
      await until("it is on its way", async () => does !== "skip" || next || (await r.mac()).log.includes("next"));
      if (next) await Bun.sleep(300);
      if (seen) await r.mac({ slow: { seen } }); // (what it was when the needle was lifted counts, and not when Music answers)
      STOPS[how]!(a, b);
      const mac = await letGoOf(r);
      expect([how, does, next, mac.state]).toEqual([how, does, next, "paused"]);
      expect(mac.log.slice(-2)).toEqual(["pause", "listen false"]);
    };
    for (const how in STOPS) await stops(how);
    await stops("the needle is lifted", { next: 1500 });
    await stops("the needle is lifted", { does: "goes on" });
    await stops("the needle is lifted", { seen: 900 });
  });

  it("a press that brings nothing is no reason to take from them what they choose after it", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "a1", stays: true });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    b.ask({ do: "skip", sleeve: on!.sleeve.id, n: 0 });
    await Bun.sleep(4500);
    expect(b.now.on).toMatchObject({ needle: "down", song: { name: "First" } });
    await r.mac({ play: "stray" });
    await b.needle(null);
    const mac = await letGoOf(r);
    expect(mac).toMatchObject({ state: "playing", song: "stray" });
    expect(mac.log).not.toContain("pause");
  });

  it("nor does a helper that dies just after it", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    b.ask({ do: "skip", sleeve: on!.sleeve.id, n: 0 });
    await until("Music goes on", async () => (await r.mac()).log.includes("next"));
    await r.mac({ die: true }).catch(() => {});
    await b.needle(null);
    expect(await until("it is stopped", () => r.mac().then((m) => m.state === "paused" && m, () => null))).toMatchObject({ song: "stray", listening: false });
  });

  it("nor does lifting the needle in the silence after its last bar, while Music is on its way to something else", async () => {
    const r = await theRoom({ secs: 4, times: { stale: 50 } });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ goesOn: true, play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    await Bun.sleep(on!.began + 3000 - now());
    await r.mac({ slow: { count: 1600 } }); // (it says nothing for a while)
    await r.http("/api/music/crate?shelf=albums");
    await Bun.sleep(on!.began + 4200 - now());
    expect(b.now.on!.needle).toBe("down");
    b.ask({ do: "lift" });
    await b.needle("up");
    expect(await letGoOf(r)).toMatchObject({ state: "paused", song: "stray" });
  });

  it("whatever they choose while the arm is coming down, or between two songs, is theirs at once", async () => {
    for (const when of ["coming", "between"]) {
      const r = await theRoom({ secs: when === "coming" ? 60 : 1.5, times: { begin: 9000 } });
      const b = await r.device("b");
      const id = await r.one("Album One");
      if (when === "coming") await r.mac({ comes: 5000 });
      b.ask({ do: "put", sleeve: id });
      if (when === "between") {
        await b.needle("down");
        await r.mac({ comes: 5000 });
        await until("the second song is on its way", async () => (await r.mac()).log.includes("play a2"));
      } else await until("it is on its way", async () => (await r.mac()).log.includes("play a1"));
      await r.mac({ comes: 60 });
      await r.mac({ play: "stray" });
      const m = await b.needle("up", 2500);
      expect(m.trouble).toBeNull();
      expect(await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()))).toMatchObject({ state: "playing", song: "stray" });
    }
  });

  it("a song that does not say how long it is has not ended when they choose something else, or pause it", async () => {
    for (const does of [{ play: "stray" }, { pause: true }]) {
      const r = await theRoom({ secs: 60, radio: true });
      const b = await r.device("b");
      b.ask({ do: "put", sleeve: await r.one("Album One") });
      await b.needle("down");
      await Bun.sleep(300);
      await r.mac(does);
      const m = await b.needle("up");
      expect(m.on!.song.name).toBe("First");
      const mac = await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()));
      expect(mac).toMatchObject(does.play ? { state: "playing", song: "stray" } : { state: "paused", song: "a1" });
      expect(mac.log.filter((l) => l.startsWith("play"))).toEqual(["play a1"]);
    }
  });

  it("Music can be taken back in the last seconds of a song too", async () => {
    for (const does of [{ play: "stray" }, { pause: true }]) {
      const r = await theRoom({ secs: 5 });
      const b = await r.device("b");
      b.ask({ do: "put", sleeve: await r.one("Album One") });
      const { on } = await b.needle("down");
      await Bun.sleep(on!.began + 2900 - now());
      await r.mac(does);
      const m = await b.needle("up");
      expect([m.on!.n, m.trouble]).toEqual([0, null]);
      const mac = await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()));
      expect(mac).toMatchObject(does.play ? { state: "playing", song: "stray" } : { state: "paused", song: "a1" });
      expect(mac.log.filter((l) => l.startsWith("play"))).toEqual(["play a1"]);
    }
  });

  it("so is what they choose in the last seconds of one that they let the room hear", async () => {
    const r = await theRoom({ secs: 5 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    await Bun.sleep(on!.began + 2900 - now());
    await r.mac({ play: "stray" });
    const mac = await until("it is let go of", async () => ((await r.mac()).listening ? null : r.mac()));
    expect(mac).toMatchObject({ state: "playing", song: "stray" });
    // (what was still on its way to the room is heard, as when a record is over)
    const gap = b.now.on!.gap!;
    expect(gap[0] - on!.began).toBeGreaterThan(2500);
    expect(gap[0] - on!.began).toBeLessThan(4000);
    await b.needle("over");
    expect((await r.mac()).log).not.toContain("pause");
    expect(JSON.stringify(b.said)).not.toContain("Private");
  });

  it("what they let the room hear is heard to its end, also when Music mixes up two songs in what it says", async () => {
    const r = await theRoom({ secs: 4 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ goesOn: true, mixes: true });
    await r.mac({ play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    const { on } = await b.needle("down");
    const m = await until("it is over", () => b.now.on?.gap && b.now);
    expect(m.on!.gap![0] - on!.began).toBeGreaterThan(3700);
    expect(m.on!.gap![0] - on!.began).toBeLessThan(4100);
  });

  it("the record is stopped just when they have chosen something else: that plays on", async () => {
    const stops = async (how: string, shared: boolean) => {
      const r = await theRoom({ secs: 60, times: { empty: 1 } });
      const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
      await r.sleeves("shelf=lately");
      if (shared) await r.mac({ play: "a1" });
      a.ask({ do: "put", sleeve: shared ? await r.now() : await r.one("Album One") });
      await b.needle("down");
      await r.mac({ play: "stray" });
      STOPS[how]!(a, b);
      const mac = await letGoOf(r);
      expect([how, shared, mac.state, mac.song]).toEqual([how, shared, "playing", "stray"]);
      expect(mac.log).not.toContain("pause");
    };
    for (const how in STOPS) await Promise.all([stops(how, true), stops(how, false)]);
  });

  it("when Music does not say whether it is playing, it is left alone", async () => {
    const r = await theRoom({ secs: 60 });
    const b = await r.device("b");
    const id = await r.one("Album Two");
    await r.mac({ play: "stray", mute: ["seen"] });
    b.ask({ do: "put", sleeve: id });
    await until("it says so", () => b.now.no === "away");
    expect(await r.mac()).toMatchObject({ state: "playing", song: "stray", listening: false });
  });

  it("a playlist that somebody made goes on, song after song", async () => {
    const r = await theRoom({ secs: 60 });
    const a = await r.device("a");
    await r.sleeves("shelf=lately");
    await r.mac({ play: "b1", from: "L1" });
    a.ask({ do: "put", sleeve: await r.now() });
    await a.needle("down");
    await r.mac({ play: "a1" });
    await until("the next one", () => a.now.on?.song.name === "First");
    expect((await r.mac()).listening).toBe(true);
  });

  it("the needle can be lifted from it, and lowered again: it goes on there, and with it whatever comes next", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    for (const song of ["stray", "a1"]) {
      await r.mac({ play: song, at: 20 });
      a.ask({ do: "put", sleeve: await r.now() });
      const { on } = await until("it is on", () => b.now.on?.needle === "down" && b.now.on.song.name === (song === "stray" ? "Private Song" : "First") && b.now);
      await r.mac({ aloud: 0 });
      b.ask({ do: "lift" });
      expect((await b.needle("up")).on).toMatchObject({ again: true, next: false, back: false });
      expect((await letGoOf(r)).state).toBe("paused");
      const plays = (await r.mac()).log.filter((l) => l.startsWith("play")).length;
      b.ask({ do: "lower" });
      const more = (await b.needle("down")).on!;
      expect(more).toMatchObject({ sleeve: { id: on!.sleeve.id }, next: true, back: true });
      expect(more.began).toBeGreaterThan(on!.began); // (it goes on from what was heard last, and not from where Music stood)
      expect(await r.mac()).toMatchObject({ state: "playing", song, listening: true, aloud: 0 });
      expect((await r.mac()).log.filter((l) => l.startsWith("play"))).toHaveLength(plays);
      b.ask({ do: "lift" });
      await letGoOf(r);
    }
  });

  it("when Music stands at something else by then, that is left alone, and the song comes from the library if it is in it", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    await r.sleeves("shelf=lately");
    await r.mac({ play: "stray" });
    a.ask({ do: "put", sleeve: await r.now() });
    await b.needle("down");
    b.ask({ do: "lift" });
    await until("Music is quiet", async () => (await r.mac()).state === "paused");
    await letGoOf(r);
    await r.mac({ play: "c1", at: 5 });
    await r.mac({ pause: true });
    b.ask({ do: "lower" });
    await until("it cannot be", () => b.now.no === "past");
    expect(b.now.on).toMatchObject({ needle: "up", again: false });
    b.ask({ do: "lower" });
    await until("nor the next time", () => b.said.filter((m) => m.no === "wont").length === 1);
    expect(await r.mac()).toMatchObject({ state: "paused", song: "c1" });
    await r.mac({ play: "a1" });
    a.ask({ do: "put", sleeve: await r.now() });
    await until("another", () => b.now.on?.song.name === "First" && b.now.on.needle === "down");
    b.ask({ do: "lift" }); // (at once: it stands at its very beginning)
    expect((await b.needle("up")).on!.again).toBe(true);
    await letGoOf(r);
    await r.mac({ play: "c1", at: 5 });
    await r.mac({ pause: true });
    b.ask({ do: "lower" });
    await b.needle("down");
    expect((await r.mac()).log.filter((l) => l.startsWith("play"))).toHaveLength(1);
    expect((await r.mac()).state).toBe("playing");
  });

  it("the other one does not take Music back from its owner, not even with the same song", async () => {
    const r = await theRoom({ secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    const id = await r.one("Album Two");
    a.ask({ do: "put", sleeve: id });
    await a.needle("down");
    a.ask({ do: "skip" });
    await b.needle("over");
    for (const theirs of ["a3", "b1"]) {
      await r.mac({ play: theirs });
      b.ask({ do: "lower" }); // (play it again)
      const m = await until("it says why", () => b.now.no === "busy" && b.now);
      expect(m.on!.needle).toBe("over");
      expect(await r.mac()).toMatchObject({ state: "playing", song: theirs, listening: false });
      b.said.push({ ...b.now, no: undefined });
    }
    await r.mac({ pause: true });
    b.ask({ do: "lower" });
    await b.needle("down");
  });

  it("whose Mac it is, and what Music plays for them, is said when the helper has gone home too", async () => {
    const r = await theRoom({ of: "b", times: { idle: 900 } });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    expect([a.now.of, b.now.of]).toEqual(["b", "b"]);
    expect(Math.abs(a.now.ahead - (now() - Date.now()))).toBeLessThan(20);
    await r.sleeves("shelf=lately", "b");
    await until("it has been sent away", () => r.mac().then(() => false, () => true));
    const all = await r.sleeves("shelf=lately", "b");
    expect(all.sleeves.length).toBeGreaterThan(1);
    expect((await r.mac()).pid).toBeGreaterThan(1); // it has been fetched, to look
  });

  it("nobody listens without a key, or from another page", async () => {
    const r = await theRoom();
    expect((await r.ear("a", { cookie: "room=nope" })).opened).toBe(false);
    expect((await r.ear("a", { origin: "https://elsewhere.example" })).opened).toBe(false);
    for (const p of ["crate", "sleeve/pL1", "cover/pL1"]) expect((await fetch(`${r.base}/api/music/${p}`)).status).toBe(401);
    expect((await r.ear("b")).opened).toBe(true);
  });
});

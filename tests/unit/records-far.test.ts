// A song that is not in the library: found in a made-up Apple, and put on by the stand-in for the Mac helper.
import { afterAll, describe, expect } from "bun:test";
import { it, theRoom, until } from "./music-room";

const asked: string[] = [];
let status = 200;
const names = ["Far One", "Far Two", "Far Three"];
const album = (n: number): object => ({ wrapperType: "collection", collectionId: n, collectionName: "Far Away", artistName: "Cem Band", trackCount: 3, collectionViewUrl: `https://music.apple.com/fr/album/x/${n}`, artworkUrl100: `http://127.0.0.1:${apple.port}/art/100x100bb.jpg` });
const song = (n: number, i: number) => ({ wrapperType: "track", kind: "song", trackId: n * 10 + i, trackName: names[i], artistName: "Cem Band", collectionId: n, discNumber: 1, trackNumber: i + 1, trackTimeMillis: 1200, isStreamable: true });
const theirs = { wrapperType: "track", kind: "song", trackId: 5, trackName: "First", artistName: "Ana Band", collectionId: 6, trackTimeMillis: 1200, isStreamable: true };
const apple = Bun.serve({
  port: 0,
  hostname: "127.0.0.1",
  fetch(req) {
    const url = new URL(req.url);
    if (url.pathname.startsWith("/art/")) return new Response("a cover", { headers: { "content-type": "image/jpeg" } });
    asked.push(url.pathname.slice(1) + url.search);
    const id = Number(url.searchParams.get("id"));
    const n = id > 100 ? Math.floor(id / 10) : id;
    return Response.json({ results: url.pathname === "/search" ? [album(71), album(72), song(71, 1), theirs] : [...(id === n ? [album(n)] : []), ...names.map((_, i) => song(n, i))] }, { status });
  },
});
afterAll(() => void apple.stop(true));
const far = (o: Parameters<typeof theRoom>[0] = {}) => theRoom({ ...o, apple: { at: `http://127.0.0.1:${apple.port}/`, times: { pause: 5 } } });
const look = async (r: Awaited<ReturnType<typeof theRoom>>, q: string, who: "a" | "b" = "a") => (await (await r.http(`/api/music/far?q=${encodeURIComponent(q)}`, who)).json()) as any;

describe("a song from Apple Music", () => {
  it("is found in the shop of the account, by either of them, and what is in the library is not shown twice", async () => {
    const r = await far();
    const c = await look(r, "far", "b");
    expect(c).toEqual({ state: "ready", of: 2, sleeves: [{ id: "c71", title: "Far Away", by: "Cem Band", songs: 3, far: true }, { id: "t711", title: "Far Two", by: "Cem Band", songs: 1, far: true }] });
    expect(asked.at(-1)).toContain("country=in");
    const inside = (await (await r.http("/api/music/sleeve/c71", "b")).json()) as any;
    expect(inside.songs).toEqual(names.map((name) => ({ name, by: "Cem Band", secs: 1.2 })));
    expect(inside.page).toBe("https://music.apple.com/fr/album/x/71");
    expect(await (await r.http("/api/music/cover/c71")).text()).toBe("a cover");
    expect((await fetch(`${r.base}/api/music/far?q=far`)).status).toBeGreaterThanOrEqual(400); // (nobody without a key)
  });

  it("plays like any other, also when Music calls it something else, and an album goes on song after song", async () => {
    const r = await far();
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    b.ask({ do: "put", sleeve: "c71" });
    const m = await a.needle("down");
    expect(m.on).toMatchObject({ by: "b", n: 0, song: { name: "Far One", by: "Cem Band", secs: 1.2 }, sleeve: { title: "Far Away", songs: 3, far: true } });
    expect(JSON.stringify(m)).not.toContain('"as"');
    await until("the second song", () => a.now.on?.n === 1 && a.now.on.needle === "down" && a.now.on.gap?.[1]);
    expect(a.now.on!.song.name).toBe("Far Two");
    await until("the third", () => a.now.on?.n === 2);
    await a.needle("over");
    expect((await r.mac()).log.filter((l) => /^(far|play)/.test(l))).toEqual(["far 71/1", "far 71/2", "far 71/3"]);
    expect(a.said.some((s) => s.trouble || s.no)).toBe(false);
  });

  it("one song by itself is one song, and the needle goes down again where it was", async () => {
    const r = await far({ secs: 60 });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: "t711" });
    expect((await a.needle("down")).on).toMatchObject({ n: 0, song: { name: "Far Two" }, next: false });
    await Bun.sleep(2600);
    a.ask({ do: "lift" });
    const up = await a.needle("up");
    expect(up.on!.again).toBe(true);
    await until("Music is quiet", async () => (await r.mac()).state === "paused");
    a.ask({ do: "lower" });
    await a.needle("down");
    expect((await r.mac()).log.filter((l) => l.startsWith("far")).at(-1)).toBe(`far 71/2 ${Math.round(up.on!.at * 10) / 10}`);
  });

  const plays = (d: any, name: string, ms?: number) => until(`it plays ${name}`, () => d.now.on?.needle === "down" && d.now.on.song.name === name && !(d.now.on.gap && d.now.on.gap[1] === null) && d.now.on, ms);
  const log = async (r: any) => (await r.mac()).log.filter((l: string) => /^(far|play|prev)/.test(l));

  it("is followed by something from the library when Music has nothing more, and one can go back to it", async () => {
    const r = await far({ endless: true, times: { short: 0 } });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    a.ask({ do: "put", sleeve: "c71", song: 2 });
    expect(await plays(b, "Far Three")).toMatchObject({ next: true, sleeve: { far: true } });
    const on: any = await until("something of the library", () => b.now.on?.came && b.now.on.needle === "down" && b.now.on);
    expect([on.sleeve.id[0], on.sleeve.far, on.n]).toEqual(["s", undefined, 0]);
    b.ask({ do: "back", sleeve: on.sleeve.id, n: 0 });
    expect(await plays(b, "Far Three")).toMatchObject({ n: 2, sleeve: { id: "c71", far: true } });
    const did = await log(r);
    expect([did[0], did.at(-1)]).toEqual(["far 71/3", "far 71/3"]);
    expect(b.said.some((m) => m.trouble || m.no || m.on?.needle === "over")).toBe(false);
  });

  it("is followed by what Autoplay has picked, and skip, pause and back work", async () => {
    const r = await far({ endless: true, secs: 60 });
    const [a, b] = await Promise.all([r.device("a"), r.device("b")]);
    a.ask({ do: "put", sleeve: "t711" });
    await plays(b, "Far Two");
    await r.mac({ picks: ["p1"] });
    const press = (d: any, what: "skip" | "back") => d.ask({ do: what, sleeve: d.now.on!.sleeve.id, n: d.now.on!.n });
    press(b, "skip");
    expect(await plays(b, "Picked p1")).toMatchObject({ came: true });
    a.ask({ do: "lift" });
    expect((await a.needle("up")).on!.again).toBe(true);
    await until("Music is quiet", async () => (await r.mac()).state === "paused");
    a.ask({ do: "lower" });
    await plays(a, "Picked p1");
    press(a, "back");
    expect(await plays(a, "Far Two")).toMatchObject({ sleeve: { id: "t711", far: true } });
    expect((await r.mac()).log.filter((l: string) => l.startsWith("play"))).toEqual([]);
    expect(b.said.some((m) => m.trouble || m.no)).toBe(false);
  });

  it("goes along its album by itself after one song of it", async () => {
    const r = await far({ endless: true, times: { short: 0 } });
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: "t711" });
    await plays(a, "Far Two");
    expect(await plays(a, "Far Three")).toMatchObject({ came: true });
    expect(await log(r)).toEqual(["far 71/2"]);
  });

  it("that is not wanted any more is let go of at once, and Music is quiet", async () => {
    const r = await far({ secs: 60 });
    const a = await r.device("a");
    await look(r, "far");
    await r.mac({ slow: { far: 700 } });
    a.ask({ do: "put", sleeve: "c71" });
    await a.needle("coming");
    await Bun.sleep(150);
    a.ask({ do: "lift" });
    await a.needle("up");
    await until("let go", async () => ((m) => !m.listening && m.state !== "playing")(await r.mac()));
    expect(a.now.trouble).toBeNull();
    // and two quickly one after the other: the last one counts
    a.ask({ do: "put", sleeve: "c71" });
    a.ask({ do: "put", sleeve: "t711" });
    await until("the second one plays", () => a.now.on?.needle === "down" && a.now.on.sleeve.id === "t711");
    expect(await r.mac()).toMatchObject({ song: "far2", state: "playing", listening: true });
  });

  it("that cannot be put on says so; after two of them nothing is offered that cannot be played, and the library plays on", async () => {
    const log: string[] = [];
    const r = await far({ secs: 60, log });
    const a = await r.device("a");
    await look(r, "far");
    await r.mac({ lost: true });
    a.ask({ do: "put", sleeve: "c71" });
    await until("it says so", () => a.now.trouble === "far" && a.now.on?.needle === "up");
    expect((await look(r, "far")).state).toBe("ready"); // (that may have been this one record)
    a.ask({ do: "put", sleeve: "c72" });
    await until("the other one", () => a.now.trouble === "far" && a.now.on?.sleeve.id === "c72" && a.now.on.needle === "up");
    expect(await look(r, "far")).toEqual({ state: "far", sleeves: [], of: 0 });
    expect(log.join("\n")).not.toContain("Far");
    a.ask({ do: "put", sleeve: await r.one("Album Two") });
    await a.needle("down");
    expect(a.now.trouble).toBeNull();
  });

  it("without the internet the crate is as it was, and it says that Apple cannot be asked", async () => {
    const r = await theRoom();
    expect(await look(r, "far")).toEqual({ state: "away", sleeves: [], of: 0 });
    expect((await r.sleeves("q=album")).sleeves).toHaveLength(2);
    const a = await r.device("a");
    a.ask({ do: "put", sleeve: "c71" });
    await until("it says why", () => a.now.no === "far");
  });

  it("a room without records does not ask Apple either", async () => {
    const r = await theRoom({ noMusic: true, apple: { at: `http://127.0.0.1:${apple.port}/quiet/` } }); // (an address of its own: the others ask all the while)
    expect((await look(r, "far")).state).toBe("nowhere");
    expect((await r.http("/api/music/sleeve/c71")).status).toBe(404);
    expect(asked.filter((q) => q.startsWith("quiet/"))).toEqual([]);
  });
});

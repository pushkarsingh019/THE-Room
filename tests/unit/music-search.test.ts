// Looking through Apple's list of songs, with an Apple that is made up here: nothing goes over the network.
import { describe, expect, test } from "bun:test";
import { alike, Catalogue, isFar, NotNow } from "../../src/server/music-search";

const ART = "https://is1-ssl.mzstatic.com/image/thumb/Music/v4/aa/cover.jpg/100x100bb.jpg";
const album = (id: number, name: string, by: string, n: number, more = {}) => ({ wrapperType: "collection", collectionType: "Album", collectionId: id, collectionName: name, artistName: by, trackCount: n, artworkUrl100: ART, collectionViewUrl: `https://music.apple.com/fr/album/x/${id}?uo=4`, ...more });
const song = (id: number, name: string, by: string, on: number, no = 1, more = {}) => ({ wrapperType: "track", kind: "song", trackId: id, trackName: name, artistName: by, collectionId: on, trackNumber: no, discNumber: 1, trackTimeMillis: 200_500, isStreamable: true, artworkUrl100: ART, trackViewUrl: `https://music.apple.com/fr/album/x/${on}?i=${id}&uo=4`, ...more });

function apple(answer: (url: URL) => any, times = {}) {
  const asked: URL[] = [];
  const said: string[] = [];
  let t = 0;
  const c = new Catalogue({
    country: () => "fr",
    now: () => t,
    log: (...a) => void said.push(a.join(" ")),
    times: { pause: 20, ...times },
    fetch: async (u) => {
      const url = new URL(u);
      asked.push(url);
      const a = await answer(url);
      return a instanceof Response ? a : Response.json({ results: a });
    },
  });
  return { c, asked, said, pass: (ms: number) => void (t += ms) };
}

describe("looking for something", () => {
  test("albums come first and then songs, each of them once, and nothing that cannot be played", async () => {
    const { c, asked } = apple(() => [
      album(1, "Paper Boats", "The Tin Lanterns", 6), album(2, "Paper Boats", "The Tin Lanterns", 6), album(3, "Salt - Single", "The Tin Lanterns", 1),
      song(11, "Paper Boats", "The Tin Lanterns", 1), song(12, "Paper boats", "The Tin Lanterns", 9), song(13, "Only For Sale", "Nobody", 4, 1, { isStreamable: false }),
      { wrapperType: "track", kind: "music-video", trackId: 14 }, null, { wrapperType: "collection" },
    ]);
    expect(await c.find("  Paper   BOATS ", "a")).toEqual([
      { id: "c1", title: "Paper Boats", by: "The Tin Lanterns", songs: 6, far: true },
      { id: "t11", title: "Paper Boats", by: "The Tin Lanterns", songs: 1, far: true },
    ]);
    expect(asked).toHaveLength(1);
    expect(asked[0]!.origin + asked[0]!.pathname).toBe("https://itunes.apple.com/search");
    // the words, the country, and what kind of thing: nothing else is told to Apple
    expect(Object.fromEntries(asked[0]!.searchParams)).toEqual({ term: "paper boats", media: "music", entity: "album,song", limit: "50", country: "fr" });
  });

  test("while somebody types Apple is asked once, for what they stopped at; the other person's words are their own", async () => {
    const { c, asked } = apple(() => [album(1, "Kettle", "Marlow", 2)]);
    const typed = ["ke", "ket", "kett", "kettle"].map((q) => c.find(q, "a"));
    const theirs = c.find("salt", "b");
    expect(await Promise.all(typed)).toEqual([null, null, null, [expect.objectContaining({ id: "c1" })]]);
    expect(await theirs).toHaveLength(1);
    expect(asked.map((u) => u.searchParams.get("term")).sort()).toEqual(["kettle", "salt"]);
    await c.find("Kettle", "b"); // said already
    expect(asked).toHaveLength(2);
    expect(await c.find("k", "a")).toEqual([]);
    expect(asked).toHaveLength(2);
  });

  test("it never asks too often, and leaves Apple alone when that says so", async () => {
    const { c, asked, pass, said } = apple((u) => (u.searchParams.get("term") === "too much" ? new Response("", { status: 403 }) : []), { most: 3 });
    for (const q of ["one", "two", "three"]) await c.find(q, "a");
    expect(c.find("four", "a")).rejects.toBeInstanceOf(NotNow);
    await Bun.sleep(40);
    expect(asked).toHaveLength(3);
    pass(60_001);
    expect(c.find("too much", "a")).rejects.toBeInstanceOf(NotNow);
    await Bun.sleep(40);
    expect(c.find("five", "a")).rejects.toBeInstanceOf(NotNow);
    await Bun.sleep(40);
    expect(asked).toHaveLength(4);
    expect(said.join()).toContain("403");
    expect(said.join()).not.toContain("too much"); // what they look for is not written down
    pass(60_001);
    expect(await c.find("five", "a")).toEqual([]);
  });

  test("without the internet it says so, and it is tried again a little later", async () => {
    let there = false;
    const { c, pass } = apple(() => (there ? [album(1, "Kettle", "Marlow", 2)] : Promise.reject(new Error("no internet"))));
    expect(c.find("kettle", "a")).rejects.toBeInstanceOf(NotNow);
    await Bun.sleep(40);
    there = true;
    pass(5001);
    expect(await c.find("kettle", "a")).toHaveLength(1);
  });
});

describe("one that has been pulled out", () => {
  const all = [
    album(7, "Night Kitchen", "Marlow & Fern", 4),
    song(73, "Crumbs", "Marlow & Fern", 7, 1, { discNumber: 2 }), song(71, "Kettle", "Marlow & Fern", 7, 1), song(72, "Two Chairs", "Marlow & Fern", 7, 2, { isStreamable: false }), song(74, "The Good Knife", "Fern", 7, 3),
  ];
  const { c, asked } = apple((u) => (u.searchParams.get("id") === "7" ? all : u.searchParams.get("id") === "74" ? [all[4]] : []));
  test("has its songs in their order, and each knows which of them it is", async () => {
    const r = (await c.pull("c7"))!;
    expect(r.sleeve).toEqual({ id: "c7", title: "Night Kitchen", by: "Marlow & Fern", songs: 3, far: true });
    expect(r.songs.map((s) => [s.name, s.by, s.secs, s.id, s.far!.no])).toEqual([["Kettle", "Marlow & Fern", 200.5, "", 1], ["The Good Knife", "Fern", 200.5, "", 2], ["Crumbs", "Marlow & Fern", 200.5, "", 3]]);
    expect(r.page).toBe("https://music.apple.com/fr/album/x/7");
  });
  test("a song by itself knows its place on its album, which is asked for once", async () => {
    const r = (await c.pull("t74"))!;
    expect(r.songs).toEqual([{ id: "", name: "The Good Knife", by: "Fern", secs: 200.5, far: { album: 7, no: 2, on: ["Kettle", "The Good Knife", "Crumbs"].map((name) => ({ name, secs: 200.5 })) } }]);
    expect(r.page).toBe("https://music.apple.com/fr/album/x/7?i=74");
    expect(asked.map((u) => u.searchParams.get("id"))).toEqual(["7", "74"]);
  });
  test("what is not there, or is no number of Apple's, is nothing", async () => {
    expect(await c.pull("c9")).toBeNull();
    const before = asked.length;
    for (const id of ["a1", "c", "c1x", "t-1", "c1&entity=album", `c${"9".repeat(16)}`]) expect([isFar(id), await c.pull(id)]).toEqual([false, null]);
    expect(asked).toHaveLength(before);
  });
});

describe("covers", () => {
  const jpeg = () => new Response(new Uint8Array([1, 2, 3]), { headers: { "content-type": "image/jpeg" } });
  test("come from Apple's pictures in the size that is needed, and once", async () => {
    const { c, asked } = apple((u) => (u.hostname === "itunes.apple.com" ? [album(1, "Kettle", "Marlow", 2)] : jpeg()));
    await c.find("kettle", "a");
    expect(await c.cover("c1", 240)).toEqual(new Uint8Array([1, 2, 3]));
    await c.cover("c1", 240);
    expect(asked.slice(1).map((u) => u.href)).toEqual([ART.replace("100x100bb", "240x240bb")]);
  });
  test("from nowhere else, and nothing that is not a picture", async () => {
    for (const art of ["http://is1-ssl.mzstatic.com/a/100x100bb.jpg", "https://evil.example/100x100bb.jpg", "https://mzstatic.com.evil.example/100x100bb.jpg", 7]) {
      const { c, asked } = apple((u) => (u.hostname === "itunes.apple.com" ? [album(1, "Kettle", "Marlow", 2, { artworkUrl100: art })] : jpeg()));
      await c.find("kettle", "a");
      expect(await c.cover("c1", 240)).toBeNull();
      expect(asked.every((u) => u.hostname === "itunes.apple.com")).toBe(true);
    }
    const { c } = apple((u) => (u.hostname === "itunes.apple.com" ? [album(1, "Kettle", "Marlow", 2)] : new Response("<html>")));
    await c.find("kettle", "a");
    expect(await c.cover("c1", 240)).toBeNull();
  });
});

test("the same record under another number is known by its name", () => {
  const s = { id: "c1", title: "Café Songs", by: "Ana", songs: 5 };
  expect(alike(s)).toBe(alike({ ...s, id: "a9", title: "cafe songs", songs: 7 }));
  expect(alike(s)).not.toBe(alike({ ...s, songs: 1 }));
});

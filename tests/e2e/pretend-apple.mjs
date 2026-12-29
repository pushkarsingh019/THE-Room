// Apple's list of songs, made up: what the room asks when somebody looks for a song that is not in the library. The real
// one is never asked by a test. The songs are the ones that music/pretend has on its pages of Apple Music.
import { createServer } from "node:http";

const DOT = Buffer.from("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==", "base64");
const SHELF = [
  [9001, "Far Harbour", "Isla Trent", ["Lighthouse", "Ferry Lights", "Breakwater", "Salt Air", "Last Boat"]],
  [9002, "One Match - Single", "Theo Vance", ["One Match"]],
  // (these two are in the library already)
  [9003, "Paper Boats", "The Tin Lanterns", ["Paper Boats", "Harbour Song", "Salt", "Letters in a Drawer", "Tide Table", "Not Yet Asleep"]],
];

/** `at` is where it is to be asked, and `asked` what it was asked. `down`: it does not answer. */
export async function pretendApple({ secs } = {}) {
  const asked = [];
  const it = { asked, down: false, at: "", stop: () => new Promise((r) => (server.close(r), server.closeAllConnections())) };
  const server = createServer((req, res) => {
    const url = new URL(req.url, it.at);
    if (it.down) return void res.destroy();
    if (url.pathname.startsWith("/art/")) return void res.writeHead(200, { "content-type": "image/jpeg" }).end(DOT);
    asked.push(url.pathname + url.search);
    const albums = SHELF.map(([id, name, by, songs]) => ({
      about: { wrapperType: "collection", collectionId: id, collectionName: name, artistName: by, trackCount: songs.length, artworkUrl100: `${it.at}art/${id}/100x100bb.jpg`, collectionViewUrl: `https://music.apple.com/fr/album/x/${id}` },
      songs: songs.map((song, i) => ({ wrapperType: "track", kind: "song", trackId: id * 100 + i, trackName: song, artistName: by, collectionId: id, collectionName: name, discNumber: 1, trackNumber: i + 1, trackTimeMillis: Math.round((secs ?? 150 + i * 7) * 1000), isStreamable: true, artworkUrl100: `${it.at}art/${id}/100x100bb.jpg`, trackViewUrl: `https://music.apple.com/fr/album/x/${id}?i=${id * 100 + i}` })),
    }));
    let results = [];
    if (url.pathname === "/search") {
      const want = url.searchParams.get("term").toLowerCase().split(" ");
      const has = (...text) => want.every((w) => text.join(" ").toLowerCase().includes(w));
      results = [...albums.filter((a) => has(a.about.collectionName, a.about.artistName)).map((a) => a.about), ...albums.flatMap((a) => a.songs.filter((s) => has(s.trackName, s.artistName)))];
    } else {
      const id = Number(url.searchParams.get("id"));
      const album = albums.find((a) => a.about.collectionId === id);
      results = album ? [album.about, ...album.songs] : albums.flatMap((a) => a.songs.filter((s) => s.trackId === id));
    }
    res.writeHead(200, { "content-type": "text/javascript; charset=utf-8" }).end(JSON.stringify({ resultCount: results.length, results }));
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  server.unref();
  it.at = `http://127.0.0.1:${server.address().port}/`;
  return it;
}

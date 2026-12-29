// Not a test: pictures of the wall, for looking at by eye. Give it a folder and what to take:
//   node tests/e2e/wall-look.mjs <folder> '[{"name":"evening","hour":18.4,"days":57,"on":"lived-in"}]'
// Each picture may say:
//   hour, hour2     the hour on a's side and on b's (b's is a's when it is left out)
//   days            how many lamps are on the string
//   on              what is on the wall: "nothing", "lived-in", or a list of things ({type, x, y, w, h, rot, props})
//   at              [x, y, zoom] in room units, to look at one part of it closely; left out, the whole room is seen
//   size, density   the screen, [1280, 800] at 2 unless told otherwise; phone: true makes it a touch screen
//   both            the other person is in as well (so their candle burns)
//   voice           0 to 1, as if both were speaking
//   clip            [x, y, w, h] in CSS pixels, to keep only a part
//   wait            milliseconds to wait before taking it
// ROOM_DIST may name a build other than dist/ (made with ROOM_OUT=... bun scripts/build.ts).
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { enter, launch, root, setUp, startServer, wait } from "./helpers.mjs";

const out = resolve(process.argv[2]);
const wanted = JSON.parse(process.argv[3]?.startsWith("[") ? process.argv[3] : readFileSync(process.argv[3], "utf8"));
mkdirSync(out, { recursive: true });

/** Real photographs to hang up, if there are any on this Mac; they are only for looking and are not part of the room. */
const album = join(homedir(), ".cache/room-art/wall/album");
const photos = existsSync(album) ? readdirSync(album).filter((f) => f.endsWith(".jpg")).sort() : [];

const note = (x, y, rot, paper, text, w = 220, h = 190) => ({ type: "note", x, y, w, h, rot, props: { text, paper } });
const sticker = (x, y, rot, kind, s = 96) => ({ type: "sticker", x, y, w: s, h: s, rot, props: { kind } });
const photo = (i, x, y, rot, w) => (p) => p[i] && { type: "photo", x, y, w, h: Math.round((w - 22) / p[i].ar + 22), rot, props: { asset: p[i].asset, ar: p[i].ar } };
const LIVED_IN = [
  photo(0, 712, 292, 2, 268),
  photo(1, 512, 318, -5, 196),
  photo(2, 960, 356, 4, 168),
  note(505, 122, -4, 1, "welcome home,\nAna & Ben"),
  note(880, 116, 3, 2, "tomorrow: your turn to pick the film"),
  note(238, 545, 4, 3, "oat milk\nlemons\nthat bread you like", 170, 150),
  note(1190, 552, -3, 4, "call mum\non sunday ♡", 170, 140),
  sticker(752, 218, -10, "art:heart"),
  sticker(1074, 262, 8, "art:plant", 84),
  sticker(470, 250, -6, "emoji:🍵", 72),
  sticker(700, 545, 5, "art:moon", 84),
];

const browser = await launch();
let server = await startServer();
const links = await setUp(server);
// hang the photographs up once, the ordinary way, to have them in the room's own store
const hung = [];
if (photos.length) {
  const p = await enter(browser, links.a);
  for (const f of photos) {
    const data = readFileSync(join(album, f)).toString("base64");
    const before = hung.length;
    await p.page.evaluate((data) => {
      const blob = new Blob([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], { type: "image/jpeg" });
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "photo.jpg", { type: "image/jpeg" }));
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    }, data);
    for (let i = 0; i < 60 && hung.length === before; i++) {
      await wait(100);
      const all = await p.page.evaluate(() => Object.values(window.__room().doc.objects).filter((o) => o.type === "photo").map((o) => o.props));
      if (all.length > before) hung.push(all.find((o) => !hung.some((h) => h.asset === o.asset)));
    }
  }
  await p.context.close();
}

const SET = `import { Database } from "bun:sqlite";
const db = new Database(process.argv[1]);
const { days, on } = JSON.parse(process.argv[2]);
const d = JSON.parse(db.query("select value from kv where key='doc'").get().value);
for (const [id, o] of Object.entries(d.objects)) if (o.type !== "tile") delete d.objects[id];
on.forEach((o, i) => (d.objects["look" + i] = { id: "look" + i, v: 1, rot: 0, z: 10 + i, by: "a", at: 1, boxed: null, ...o }));
d.together = days;
db.query("update kv set value=? where key='doc'").run(JSON.stringify(d));`;

const errors = [];
try {
  let was = "";
  for (const w of wanted) {
    const things = (w.on === "lived-in" ? LIVED_IN : Array.isArray(w.on) ? w.on : []).map((o) => (typeof o === "function" ? o(hung) : o)).filter(Boolean);
    const days = Array.from({ length: w.days ?? 0 }, (_, i) => new Date(Date.UTC(2026, 7, 1 + Math.floor(i * 1.6))).toISOString().slice(0, 10));
    const now = JSON.stringify({ days, on: things });
    if (now !== was) {
      was = now;
      await server.stop();
      spawnSync("bun", ["-e", SET, join(server.data, "room.db"), now], { cwd: root, stdio: "inherit" });
      server = await startServer({ data: server.data, port: server.port });
    }
    const [width, height] = w.size ?? (w.phone ? [390, 780] : [1280, 800]);
    const query = (h, h2) => `?hour=${h}&hour2=${h2}`;
    const [h, h2] = [w.hour ?? 10, w.hour2 ?? w.hour ?? 10];
    const a = await enter(browser, links.a, { viewport: { width, height }, touch: !!w.phone, density: w.density ?? (w.phone ? 1 : 2), query: query(h, h2) });
    const b = w.both ? await enter(browser, links.b, { query: query(h2, h) }) : null;
    await a.page.waitForFunction(() => window.__room().lit);
    if (w.at) await a.page.evaluate(([cx, cy, zoom]) => window.__look({ cx, cy, zoom }), w.at);
    if (w.voice !== undefined) await a.page.evaluate((v) => ["a", "b"].forEach((u) => document.documentElement.style.setProperty(`--voice-${u}`, v)), w.voice);
    await wait(w.wait ?? 2600);
    await a.page.screenshot({ path: join(out, `${w.name}.png`), ...(w.clip ? { clip: { x: w.clip[0], y: w.clip[1], width: w.clip[2], height: w.clip[3] } } : {}) });
    if (a.errors.length) errors.push([w.name, a.errors]);
    await a.context.close();
    await b?.context.close();
  }
  if (errors.length) console.log("errors:", JSON.stringify(errors, null, 1));
  console.log("pictures saved in", out);
} finally {
  await browser.close();
  await server.stop({ wipe: true });
}

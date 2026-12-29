// Not a test: puts clips of real people through the cut-out, for looking at by eye, and measures it the same way every time.
//   node tests/e2e/cutout.mjs <folder of clips> <where to> [tag] [names, with commas]
// Each clip is a folder with a clip.mp4 in it; the clips are not in the repository. Build first (bun scripts/build.ts).
// (FRAMES=60 for shorter clips, SHOW=12,13,14 to keep the pictures of these moments.)
// Saved for each: the outline of every picture (480 wide, one byte a pixel, .a8) and some pictures of the person on a wall.
// If the folder of a clip has a ref/ in it with better outlines (0001.png and so on), it also says how much is lost.
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { extname, join } from "node:path";
import { launch, root } from "./helpers.mjs";

const [clips, out, tag = "now", names] = process.argv.slice(2);
if (!clips || !out) throw new Error("say where the clips are, and where to put what comes out");
const FPS = 25;
const MOST = Number(process.env.FRAMES ?? 100);
const tmp = mkdtempSync(join(tmpdir(), "room-cutout-"));
const dist = join(root, "dist/client");
execFileSync("bun", ["build", join(root, "tests/e2e/cutout-page.ts"), "--outfile", join(tmp, "page.js"), "--target", "browser"], { stdio: "pipe" });

const TYPES = { ".js": "text/javascript", ".json": "application/json", ".jpg": "image/jpeg", ".wasm": "application/wasm" };
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, "http://x").pathname);
  if (path.includes("..")) return res.writeHead(400).end();
  if (req.method === "POST") {
    const parts = [];
    req.on("data", (d) => parts.push(d));
    req.on("end", () => {
      writeFileSync(join(out, path.replace("/out/", "")), Buffer.concat(parts));
      res.end();
    });
    return;
  }
  if (path === "/") return res.writeHead(200, { "content-type": "text/html" }).end(`<!doctype html><script type="module" src="/page.js"></script>`);
  const file = [join(tmp, path), join(dist, path)].find((f) => existsSync(f));
  if (!file) return res.writeHead(404).end();
  res.writeHead(200, { "content-type": TYPES[extname(file)] ?? "application/octet-stream" }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await launch("chrome");
const rows = [];
try {
  const page = await (await browser.newContext()).newPage();
  page.on("console", (m) => /error|warn/.test(m.type()) && console.log("page:", m.text()));
  page.on("pageerror", (e) => console.log("page:", String(e)));
  await page.goto(`http://127.0.0.1:${server.address().port}/`);
  await page.waitForFunction(() => !!window.run);
  for (const clip of names ? names.split(",") : readdirSync(clips).filter((d) => existsSync(join(clips, d, "clip.mp4"))).sort()) {
    const frames = join(tmp, "frames", clip);
    mkdirSync(frames, { recursive: true });
    mkdirSync(join(out, clip), { recursive: true });
    for (const f of readdirSync(join(out, clip))) if (f.startsWith(`${tag}-`)) rmSync(join(out, clip, f));
    execFileSync("ffmpeg", ["-v", "error", "-i", join(clips, clip, "clip.mp4"), "-vf", `fps=${FPS},scale='if(gt(iw,ih),960,-2)':'if(gt(iw,ih),-2,960)'`, "-frames:v", String(MOST), "-q:v", "2", join(frames, "%04d.jpg")]);
    const n = readdirSync(frames).length;
    const show = process.env.SHOW?.split(",").map(Number) ?? [0, 1, 2, 3, 4, 5].map((i) => Math.round(((n - 1) * (i + 0.5)) / 6));
    const r = await page.evaluate(([clip, n, fps, tag, show, below]) => window.run(clip, n, fps, tag, show, below), [clip, n, FPS, tag, show, Number(process.env.BELOW ?? 0)]);
    rows.push({ clip, ...measure(clip, n, frames), nobody: r.nobody, ms: r.ms.slice(5).sort((p, q) => p - q)[Math.floor((r.ms.length - 5) / 2)] });
    console.log(tag, JSON.stringify(rows.at(-1)));
  }
} finally {
  await browser.close();
  server.close();
  rmSync(tmp, { recursive: true, force: true });
}
writeFileSync(join(out, `${tag}.json`), JSON.stringify(rows, null, 1));

/**
 * wobble: where the picture stands still, how far the outline moves from one picture to the next, in pixels (480 wide),
 * on average along the outline. With better outlines to compare with, in percent of the person: lost, and what is there
 * although it is not them; and holes, the part of their middle that can be seen through.
 */
function measure(clip, n, frames) {
  const read = (i) => new Uint8Array(readFileSync(join(out, clip, `${tag}-${String(i).padStart(4, "0")}.a8`)));
  const size = [480, read(0).length / 480];
  const grey = (file) => new Uint8Array(execFileSync("ffmpeg", ["-v", "error", "-i", file, "-vf", `scale=${size[0]}:${size[1]}:flags=area,format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1e8 }));
  const all = new Uint8Array(execFileSync("ffmpeg", ["-v", "error", "-i", join(frames, "%04d.jpg"), "-vf", `scale=${size[0]}:${size[1]}:flags=area,gblur=1.5,format=gray`, "-f", "rawvideo", "-"], { maxBuffer: 1e9 }));
  const N = size[0] * size[1];
  let [wobble, times] = [0, 0];
  let [lost, extra, holes, refs] = [0, 0, 0, 0];
  let was = null;
  for (let i = 0; i < n; i++) {
    const a = read(i);
    if (was) {
      let [moved, line] = [0, 0];
      for (let y = 1; y < size[1] - 1; y++)
        for (let x = 1; x < size[0] - 1; x++) {
          const p = y * size[0] + x;
          if (a[p] > 127 !== a[p + 1] > 127 || a[p] > 127 !== a[p + size[0]] > 127) line++;
          if (Math.abs(all[i * N + p] - all[(i - 1) * N + p]) < 3) moved += Math.abs(a[p] - was[p]);
        }
      if (line > 100) {
        wobble += moved / 255 / line;
        times++;
      }
    }
    was = a;
    const ref = join(clips, clip, "ref", `${String(i + 1).padStart(4, "0")}.png`);
    if (existsSync(ref)) {
      const r = grey(ref);
      let [l, e, h, sum, mid] = [0, 0, 0, 0, 0];
      for (let y = 4; y < size[1] - 4; y++)
        for (let x = 4; x < size[0] - 4; x++) {
          const p = y * size[0] + x;
          sum += r[p];
          if (r[p] > a[p]) l += r[p] - a[p];
          else e += a[p] - r[p];
          if (r[p] > 245 && r[p - 4] > 245 && r[p + 4] > 245 && r[p - 4 * size[0]] > 245 && r[p + 4 * size[0]] > 245) {
            mid++;
            if (a[p] < 150) h++;
          }
        }
      lost += l / sum;
      extra += e / sum;
      holes += h / Math.max(1, mid);
      refs++;
    }
  }
  const pc = (v) => (refs ? +((100 * v) / refs).toFixed(2) : null);
  return { wobble: +(wobble / Math.max(1, times)).toFixed(3), lost: pc(lost), extra: pc(extra), holes: pc(holes) };
}

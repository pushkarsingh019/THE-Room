// What is outside the windows: painted for every minute of a day, to see that nothing ever jumps, and then in the room.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, launch, root, setUp, startServer, wait } from "./helpers.mjs";

let browser;
before(async () => (browser = await launch()));
after(() => browser?.close());

describe("the view by itself", { concurrency: true }, () => {
  let web, dir;
  const open = async () => {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${web.address().port}/`);
    await page.waitForFunction(() => window.view);
    return page;
  };
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "room-outside-"));
    writeFileSync(
      join(dir, "in.ts"),
      `import { Outside } from ${JSON.stringify(join(root, "src/client/lifelike/sky-picture.ts"))};
const [W, H] = [192, 144];
const o = new Outside((n) => "/outside/" + n + ".webp", W, H, false);
const c = document.createElement("canvas"); c.width = W; c.height = H;
const g = c.getContext("2d", { willReadFrequently: true })!;
// 32 by 24 places, each the mean of what is in it
(window as any).view = async (side: "a" | "b", hour: number, t: number) => {
  if (!(await o.paint(c, side, hour, t))) return null;
  const px = g.getImageData(0, 0, W, H).data;
  const out = new Array(32 * 24 * 3).fill(0);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) out[((((y / 6) | 0) * 32 + ((x / 6) | 0)) * 3) + k] += px[(y * W + x) * 4 + k]! / 36;
  return out;
};
(window as any).walk = async (side: "a" | "b", t: number, from: number, to: number) => {
  let was: number[] | null = null;
  const jumps: [number, number, number][] = [];
  for (let m = from; m <= to; m++) {
    const now = await (window as any).view(side, (m / 60) % 24, t);
    if (!now) return "nothing at " + m / 60;
    if (was) {
      let most = 0, all = 0;
      now.forEach((v: number, i: number) => { const d = Math.abs(v - was![i]!); most = Math.max(most, d); all += d; });
      jumps.push([m / 60, most, all / now.length]);
    }
    was = now;
  }
  return jumps;
};`,
    );
    const built = spawnSync("bun", ["build", join(dir, "in.ts"), "--outfile", join(dir, "out.js")], { cwd: root, encoding: "utf8" });
    assert.equal(built.status, 0, built.stderr);
    web = http
      .createServer((q, r) => {
        try {
          const body = q.url === "/" ? "<script type=module src=/out.js></script>" : readFileSync(q.url === "/out.js" ? join(dir, "out.js") : join(root, "src/client/lifelike", q.url));
          r.setHeader("content-type", q.url === "/" ? "text/html" : q.url.endsWith("js") ? "text/javascript" : "image/webp");
          r.end(body);
        } catch {
          r.statusCode = 404;
          r.end();
        }
      })
      .listen(0, "127.0.0.1");
  });
  after(() => {
    web?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // one night with a full moon, one with a thin one
  for (const [side, day] of [["a", "2026-12-23"], ["b", "2026-12-13"]])
    test(`${side}: each minute of the day passes into the next without a step`, async () => {
      // (half of the day on each of two pages, to be done sooner)
      const parts = await Promise.all([0, 720].map(async (from) => (await open()).evaluate(([s, t, m]) => window.walk(s, t, m, m + 720), [side, Date.parse(day + "T12:00Z"), from])));
      const jumps = parts.flat();
      assert.ok(parts.every(Array.isArray), String(parts));
      assert.equal(jumps.length, 1440);
      const worst = (i) => jumps.toSorted((p, q) => q[i] - p[i]).slice(0, 5).map((j) => j.map((v) => +v.toFixed(2)));
      if (process.env.SAY) console.log(side, "one place", worst(1), "everywhere", worst(2));
      assert.ok(worst(2)[0][2] < 2.4, "the whole picture jumps: " + JSON.stringify(worst(2)));
      assert.ok(worst(1)[0][1] < 25, "a part of it jumps: " + JSON.stringify(worst(1)));
    });

  test("it is light by day, dark at night, and never the same picture for the two of you", async () => {
    const page = await open();
    const t = Date.parse("2026-12-23T12:00Z");
    const light = async (side, h) => (await page.evaluate(([s, h, t]) => window.view(s, h, t), [side, h, t])).reduce((n, v) => n + v, 0) / (32 * 24 * 3);
    for (const side of ["a", "b"]) {
      const [noon, dusk, night] = [await light(side, 13), await light(side, 19.6), await light(side, 0)];
      assert.ok(noon > 110, `${side} noon ${noon}`);
      assert.ok(noon > dusk + 20 && dusk > night + 10, `${side}: ${noon} ${dusk} ${night}`);
      assert.ok(night > 4, "even at night there is something to see");
    }
    const [a, b] = await page.evaluate((t) => Promise.all([window.view("a", 13, t), 0]).then(async ([a]) => [a, await window.view("b", 13, t)]), t);
    assert.ok(a.reduce((n, v, i) => n + Math.abs(v - b[i]), 0) / a.length > 6);
  });
});

describe("in the room", { concurrency: true }, () => {
  let server, links;
  before(async () => {
    server = await startServer();
    links = await setUp(server);
  });
  after(() => server?.stop({ wipe: true }));

  /** What each person's own window shows, very small. */
  const panes = (page) =>
    page.evaluate(() =>
      Object.fromEntries(
        ["a", "b"].map((u) => {
          const from = document.querySelector(`.thing-tile[data-id="tile-${u}"] .tile-sky, #tile-${u} .tile-sky`) ?? document.querySelectorAll(".tile-sky")[u === "a" ? 0 : 1];
          const c = Object.assign(document.createElement("canvas"), { width: 16, height: 12 });
          const g = c.getContext("2d");
          g.drawImage(from, 0, 0, 16, 12);
          const d = g.getImageData(0, 0, 16, 12).data;
          return [u, d.reduce((n, v, i) => (i % 4 < 3 ? n + v : n), 0) / (16 * 12 * 3)];
        }),
      ),
    );
  const pictures = (page) => page.waitForFunction(() => performance.getEntriesByType("resource").filter((r) => /\/outside\/[ab]-/.test(r.name)).length >= 6);
  /** Counts how often a window is painted. */
  const counting = (context) =>
    context.addInitScript(() => {
      window.__painted = 0;
      const draw = CanvasRenderingContext2D.prototype.drawImage;
      CanvasRenderingContext2D.prototype.drawImage = function (...a) {
        if (this.canvas.className === "tile-sky") window.__painted++;
        return draw.apply(this, a);
      };
    });

  test("each of you looks out on your own hour, with the pictures fetched from the room itself", async () => {
    const { page, context, errors } = await enter(browser, links.a, { query: "?hour=13&hour2=0" });
    const from = new Set();
    page.on("request", (r) => from.add(new URL(r.url()).origin));
    await pictures(page);
    await wait(1200);
    const seen = await panes(page);
    assert.ok(seen.a > 100 && seen.b < 60, JSON.stringify(seen));
    assert.ok([...from].every((o) => o === server.base || o === "null" || o.startsWith("blob:")), [...from].join());
    assert.deepEqual(errors, []);
    await context.close();
  });

  test("the sky goes on by itself; for who wants less motion it hardly does", async () => {
    const one = await enter(browser, links.a, { query: "?hour=13&hour2=0", prepare: counting });
    const two = await enter(browser, links.b, {
      query: "?hour=13&hour2=0",
      prepare: async (c) => {
        await counting(c);
        await c.addInitScript(() => {
          const ask = window.matchMedia.bind(window);
          window.matchMedia = (q) => (q.includes("prefers-reduced-motion") ? Object.assign(new EventTarget(), { matches: true, media: q, addListener() {}, removeListener() {} }) : ask(q));
        });
      },
    });
    await Promise.all([pictures(one.page), pictures(two.page)]);
    await wait(2500);
    const read = () => Promise.all([one, two].map((p) => p.page.evaluate(() => window.__painted)));
    const before = await read();
    await wait(5000);
    const now = await read();
    assert.ok(now[0] - before[0] >= 2, "it goes on");
    assert.ok(now[0] - before[0] <= 10, "but not more often than it must");
    assert.ok(now[1] - before[1] <= 1, `less motion: painted ${now[1] - before[1]} times`);
    await one.context.close();
    await two.context.close();
  });

  test("without the graphics chip there is still a sky of the right hour", async () => {
    const { page, context } = await enter(browser, links.a, {
      query: "?hour=13&hour2=0",
      prepare: (c) =>
        c.addInitScript(() => {
          const get = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (kind, ...a) {
            return kind.startsWith("webgl") ? null : get.call(this, kind, ...a);
          };
        }),
    });
    await wait(1500);
    const seen = await panes(page);
    assert.ok(seen.a > 100 && seen.b < 60 && seen.b > 1, JSON.stringify(seen));
    await context.close();
  });
});

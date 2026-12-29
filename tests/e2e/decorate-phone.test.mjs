// Decorating with a finger, and where the room cannot be painted. And that a room in which nothing changes is left alone.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { at, decorate, drag, piece, props, ready, undo } from "./furniture.mjs";
import { enter, launch, setUp, startServer, state, until, wait } from "./helpers.mjs";

let server, links, browser, a, b;

before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  // (by night: when the sun shines in, the leaves outside move in its light)
  [a, b] = await Promise.all([enter(browser, links.a, { query: "?hour=22&hour2=22" }), enter(browser, links.b)]);
  for (const d of [a, b]) d.page.setDefaultTimeout(5000);
  await Promise.all([ready(a), ready(b)]);
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

const done = (d) => d.page.evaluate(() => ({ ...window.__furniture().done }));
// (the clouds go by outside: once in a while the windows show another sky, and that is painted, but nothing else is)
const since = (is, was) => ({ paints: Math.max(0, is.paints - was.paints - (is.skies - was.skies)), patches: is.patches - was.patches, mixes: is.mixes - was.mixes, shadows: is.shadows - was.shadows });

test("while nothing changes nothing is painted, and what changes is worked out once", async () => {
  await a.page.mouse.move(640, 300);
  await until(async () => {
    const one = await done(a);
    await wait(700);
    return since(await done(a), one).paints === 0;
  }, "it comes to rest", 15000);
  // (counted from a moment at which every sky that came has been painted)
  const still = await until(async () => {
    const one = await done(a);
    await wait(250);
    return JSON.stringify(await done(a)) === JSON.stringify(one) && one;
  }, "a quiet moment");
  await wait(2500);
  assert.deepEqual(since(await done(a), still), { paints: 0, patches: 0, mixes: 0, shadows: 0 }, "nothing was painted");
  // the eye moves: painted again, but the light is what it was
  await a.page.mouse.move(700, 330, { steps: 4 });
  await until(async () => since(await done(a), still).paints > 0, "painted");
  const moved = await done(a);
  assert.deepEqual([moved.mixes, moved.shadows], [still.mixes, still.shadows], "light and shadows are not worked out again for that");
});

test("while a record turns only the record is painted, and when it stops nothing is", async () => {
  const playing = (on) => a.page.evaluate((on) => window.__deck(on ? (t) => ({ turning: true, angle: t / 1000, arm: 0.3, cover: null, coverId: "", says: "" }) : null), on);
  // (a busy computer may not have painted at all in that time: a record that turns has to have been seen turning)
  const quiet = (turning = false) =>
    until(async () => {
      const one = await done(a);
      await wait(400);
      const so = since(await done(a), one);
      return so.paints === 0 && (!turning || so.patches > 2);
    }, "the arm has come to rest", 10000);
  // (whoever asks the graphics chip for something back stops the page until the chip has done all it was given, and what
  // plays then has gaps in it)
  await a.page.evaluate(() => {
    window.__asked = [];
    for (const what of ["readPixels", "getBufferSubData", "finish", "getError"]) {
      const real = WebGL2RenderingContext.prototype[what];
      WebGL2RenderingContext.prototype[what] = function (...x) {
        window.__asked.push(what);
        return real.apply(this, x);
      };
    }
  });
  try {
    await playing(true);
    await quiet(true);
    const was = await done(a);
    const t = Date.now();
    await wait(1200);
    // (how often depends on what else this computer is doing)
    const { patches, ...rest } = await until(async () => {
      const so = since(await done(a), was);
      return so.patches > 10 && so;
    }, "it turns", 6000);
    assert.ok(patches < 45 * ((Date.now() - t) / 1000), `and no more often than it has to (${patches} times)`);
    assert.deepEqual(rest, { paints: 0, mixes: 0, shadows: 0 }, "and the rest of the room is left as it is");
  } finally {
    await playing(false);
  }
  // a needle in its groove creeps inward all the time: the room is not painted anew for that more than once in a while
  try {
    await a.page.evaluate(() => {
      const from = performance.now();
      window.__deck((t) => ({ turning: true, angle: t / 1000, arm: 0.3 + (t - from) / 210_000, cover: null, coverId: "", says: "" }));
    });
    await quiet(true);
    const was = await done(a);
    await wait(2000);
    const { patches, paints } = since(await done(a), was);
    assert.ok(patches > 15 && paints <= 4, `${patches} times the record, ${paints} times the room`);
    // the light changes too, for the things on the wall as well: a lamp goes on
    await a.page.mouse.click(...(await at(a, "own-lamp")));
    await until(async () => (await done(a)).mixes > was.mixes, "the lamp's light");
    await wait(300);
    await a.page.mouse.click(...(await at(a, "own-lamp")));
    assert.deepEqual(await a.page.evaluate(() => window.__asked), [], "nothing was asked back from the chip");
  } finally {
    await playing(false);
  }
  await quiet();
  const still = await done(a);
  await wait(1200);
  assert.deepEqual(since(await done(a), still), { paints: 0, patches: 0, mixes: 0, shadows: 0 });
});

describe("on a phone", () => {
  let p, cdp;
  before(async () => {
    p = await enter(browser, links.b, { viewport: { width: 390, height: 844 }, touch: true, density: 2 });
    cdp = await p.context.newCDPSession(p.page);
    await ready(p);
  });
  after(() => p?.context.close());
  const touch = (type, points) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points.map(([x, y], id) => ({ x, y, id })) });

  /** The room is pushed along until the middle of a piece is well on the screen. */
  const inView = async (id) => {
    for (let i = 0; i < 12; i++) {
      const [x, y] = await at(p, id);
      if (x > 50 && x < 345) return [x, y];
      const by = x < 195 ? 60 : -60;
      await touch("touchStart", [[195, 130]]);
      for (let k = 1; k <= 4; k++) await touch("touchMove", [[195 + (by * k) / 2, 130]]);
      await touch("touchEnd", []);
      await ready(p);
    }
    assert.fail(`${id} does not come into view: ${await at(p, id)}`);
  };
  const swipe = async ([x, y], dx, dy) => {
    await touch("touchStart", [[x, y]]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [[x + (dx * i) / 8, y + (dy * i) / 8]]);
    await touch("touchEnd", []);
  };
  test("without decorating, a finger pulls the record player along, and a tap on it opens the records", async () => {
    const id = "own-record-player";
    const was = await props(p, id);
    const spot = await inView(id);
    const { view } = await state(p.page);
    await swipe(spot, -60, 14);
    await until(async () => (await props(a, id)).u < was.u - 0.05, "it goes along, for both");
    assert.equal((await state(p.page)).view.cx, view.cx, "and the room does not");
    assert.equal((await state(p.page)).panel ?? null, null);
    await touch("touchStart", [await at(p, id)]);
    await touch("touchEnd", []);
    await until(async () => (await state(p.page)).panel === "records", "the records");
    await p.page.keyboard.press("Escape");
    await until(async () => ((await state(p.page)).panel ?? null) === null, "closed again");
  });
  test("a finger that goes over anything else looks round the room, and leaves it where it stands", async () => {
    const id = "own-mug-b";
    const spot = await inView(id);
    const { doc, view } = await state(p.page);
    await swipe(spot, 70, 0);
    await until(async () => Math.abs((await state(p.page)).view.cx - view.cx) > 40, "the room goes along");
    assert.deepEqual((await state(p.page)).doc.objects[id], doc.objects[id]);
  });
  test("two fingers bring the room closer, also when the first is on the record player", async () => {
    const id = "own-record-player";
    const [x, y] = await inView(id);
    const { doc, view } = await state(p.page);
    await touch("touchStart", [[x, y]]);
    await touch("touchStart", [[x, y], [195, 130]]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [[x, y + i * 5], [195, 130 - i * 6]]);
    await touch("touchEnd", []);
    assert.ok((await state(p.page)).view.zoom > view.zoom * 1.05, "closer");
    assert.deepEqual((await state(p.page)).doc.objects[id], doc.objects[id], "and it was not carried off");
    await p.page.reload();
    await ready(p);
    await decorate(p);
  });
  test("the tray fits, and everything in it is big enough for a finger", async () => {
    // (it slides up from below, and on a busy computer that can still be going on)
    let t = await p.page.locator(".tray").boundingBox();
    await until(async () => {
      const was = t;
      await wait(150);
      t = await p.page.locator(".tray").boundingBox();
      return t.y === was.y && t.height === was.height;
    }, "the tray has come to rest");
    assert.ok(t.x >= 0 && t.x + t.width <= 390.5 && t.y + t.height <= 844.5, JSON.stringify(t));
    assert.ok(t.y > 844 * 0.5, "and leaves the room in view");
    for (const r of await p.page.$$eval(".tray button", (all) => all.map((e) => [e.innerText.trim(), e.getBoundingClientRect().height, e.getBoundingClientRect().width]))) assert.ok(r[1] >= 38 && r[2] >= 38, `${r}`);
    assert.ok(await p.page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  });
  test("on the narrowest phone all four tabs, undo and done can be read and pressed", async () => {
    await p.page.setViewportSize({ width: 360, height: 740 });
    try {
      // (whatever lies over the middle or either end of a button would take the press, and hide the word)
      const covered = await until(async () => {
        const all = await p.page.$$eval(".tray-head button", (all) => all.map((e) => {
          const r = e.getBoundingClientRect();
          const free = [0.12, 0.5, 0.88].every((k) => e.contains(document.elementFromPoint(r.left + r.width * k, r.top + r.height / 2)));
          return { name: e.getAttribute("aria-label") ?? e.innerText.trim(), free: free && r.left >= 0 && r.right <= innerWidth };
        }));
        return all.length === 6 && all;
      }, "four tabs, undo and done");
      assert.deepEqual(covered.filter((b) => !b.free), [], "nothing lies over them");
    } finally {
      await p.page.setViewportSize({ width: 390, height: 844 });
    }
  });
  test("pressed in the tray it is put where it can be seen, and a finger carries it", async () => {
    await p.page.locator('.kind[aria-label*="a cup of chai"]').tap();
    const id = await until(async () => {
      const s = await state(p.page);
      return s.selected && s.doc.objects[s.selected]?.props.kind === "mug" && s.selected;
    }, "a new mug in hand");
    await until(() => p.page.evaluate((id) => window.__furniture().boxOf(id), id), "painted");
    await ready(p);
    const [x, y] = await at(p, id);
    assert.ok(x > 10 && x < 380, `it is on the screen (${x})`);
    const was = await props(p, id);
    await touch("touchStart", [[x, y]]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [[x + i * 9, y + i * 2]]);
    await touch("touchEnd", []);
    await until(async () => (await props(a, id)).u > was.u + 0.05, "it went along, for both");
    // two fingers make it bigger, wherever the second one lands
    await ready(p);
    const { zoom } = (await state(p.page)).view;
    const [cx, cy] = await at(p, id);
    await touch("touchStart", [[cx, cy]]);
    await touch("touchStart", [[cx, cy], [cx + 50, cy - 30]]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [[cx - i * 4, cy], [cx + 50 + i * 6, cy - 30 - i * 3]]);
    await touch("touchEnd", []);
    await until(async () => (await props(a, id)).size > was.size + 0.1, "bigger, for both");
    assert.equal((await state(p.page)).view.zoom, zoom, "and the room as big as it was");
    await p.page.getByRole("button", { name: "take it away" }).tap();
    await until(async () => (await piece(a, id)).boxed, "and away");
  });
  test("two fingers on the room bring it closer, also when the second lands on a piece", async () => {
    await ready(p);
    const { zoom } = (await state(p.page)).view;
    const there = (await state(p.page)).doc.objects;
    const [x, y] = await until(async () => {
      for (const id of ["own-mug-a", "own-plant", "own-mug-b", "own-record-player", "own-record-sleeve", "own-lamp"]) {
        const [x, y] = await at(p, id);
        if (x > 60 && x < 330) return [x, y];
      }
    }, "a piece on the screen");
    await touch("touchStart", [[195, 130]]);
    await touch("touchStart", [[195, 130], [x, y]]);
    for (let i = 1; i <= 8; i++) await touch("touchMove", [[195, 130 - i * 6], [x, y + i * 6]]);
    await touch("touchEnd", []);
    assert.ok((await state(p.page)).view.zoom > zoom * 1.05, "closer");
    assert.deepEqual((await state(p.page)).doc.objects, there, "and nothing was carried off");
  });
  test("on a phone on its side the panel stands beside its piece, and does not cover it", async () => {
    await p.page.setViewportSize({ width: 740, height: 360 });
    try {
      await ready(p);
      await p.page.evaluate(() => window.__pick("own-record-player"));
      const clear = await until(async () => {
        const b = await p.page.evaluate(() => {
          const s = window.__room();
          const b = window.__furniture().boxOf("own-record-player");
          const f = document.querySelector(".in-hand-frame").getBoundingClientRect();
          return b && s.selected && [f.x + f.width / 2, f.y + f.height / 2];
        });
        const bar = await p.page.locator(".in-hand-bar").boundingBox();
        return b && bar && (b[0] < bar.x || b[0] > bar.x + bar.width || b[1] < bar.y || b[1] > bar.y + bar.height) && bar.x >= 0 && bar.x + bar.width <= 740 && bar.y >= 0;
      }, "the panel is beside it");
      assert.ok(clear);
    } finally {
      await p.page.evaluate(() => window.__pick(null));
      await p.page.setViewportSize({ width: 390, height: 844 });
    }
  });
});

test("by day a record that turns does not set the leaves outside going on a phone", async () => {
  const d = await enter(browser, links.b, { viewport: { width: 390, height: 844 }, touch: true, density: 2, query: "?hour=13&hour2=13" });
  try {
    await ready(d);
    await d.page.evaluate(() => window.__deck((t) => ({ turning: true, angle: t / 1000, arm: 0.3, cover: null, coverId: "", says: "" })));
    await until(async () => {
      const one = await done(d);
      await wait(500);
      return since(await done(d), one).paints === 0;
    }, "the arm has come to rest", 15000);
    const was = await done(d);
    await wait(1500);
    const { paints, mixes } = since(await done(d), was);
    assert.deepEqual([paints, mixes], [0, 0], "the room is left as it is");
  } finally {
    await d.context.close();
  }
});

test("when the graphics chip lets go of the room, it is plain for a moment and then painted again, without starting over", async () => {
  await a.page.evaluate(() => {
    window.stillHere = true;
    document.querySelector(".room-picture").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext();
  });
  await until(async () => (await a.page.locator(".flat-piece img").count()) >= 5, "the furniture is there as pictures");
  await until(() => a.page.evaluate(() => !!window.__furniture()?.boxOf("own-lamp") && window.__furniture().done.paints > 0), "painted again", 15000);
  assert.equal(await a.page.locator(".flat-piece").count(), 0);
  assert.equal(await a.page.evaluate(() => window.stillHere), true, "the page was not loaded again: a call would have gone on");
});

describe("where the room cannot be painted", () => {
  test("the furniture is there as pictures, and decorating works all the same", async () => {
    const d = await enter(browser, links.a, {
      prepare: (c) =>
        c.addInitScript(() => {
          for (const C of [HTMLCanvasElement, OffscreenCanvas]) {
            const real = C.prototype.getContext;
            C.prototype.getContext = function (kind, ...more) {
              return kind.startsWith("webgl") ? null : real.call(this, kind, ...more);
            };
          }
        }),
    });
    await until(async () => (await d.page.locator(".flat-piece img").count()) >= 5, "pictures of the furniture");
    if (process.env.SHOT) await d.page.screenshot({ path: process.env.SHOT });
    await d.page.click(".drawer-btn");
    await d.page.click('.pull:has-text("decorate")');
    await d.page.waitForSelector(".tray .kind");
    await wait(700);
    const was = await props(d, "own-plant");
    await drag(d, "own-plant", 160, 20);
    await until(async () => (await props(b, "own-plant")).u > was.u + 0.1, "carried, and the other person sees it");
    await undo(d);
    await until(async () => (await props(b, "own-plant")).u === was.u, "undone");
    await d.context.close();
  });
});

test("neither browser logged an error", () => {
  assert.deepEqual([...a.errors, ...b.errors].filter((e) => !/WebSocket|ERR_/.test(e)), []);
});

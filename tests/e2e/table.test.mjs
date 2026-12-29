// Sitting at the table: cut out on the device that is looking, and back to the window when asked (and only then: stay.test.mjs).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, launch, personCamera, setUp, startServer, state, wait } from "./helpers.mjs";

let server, links, chromeA, chromeB, a, b;
const asked = [];
const until = async (fn, what, ms = 20000) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    last = await fn().catch((e) => String(e));
    if (last === true) return;
    await wait(100);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};
const until2 = async (fn, what) => {
  let last;
  await until(async () => !!(last = await fn()), what);
  return last;
};
const seated = (d, user) => state(d.page).then((s) => s.seated[user]);
const inWindow = (d, user) => d.page.$eval(`video[data-user="${user}"]`, (v) => getComputedStyle(v).opacity === "1" && v.videoWidth > 0);
/** How much of a person's cut-out can be seen in a few places, 0 to 255. */
const cutOut = (d, user) =>
  d.page.$eval(`[data-seat="${user}"] canvas`, async (c) => {
    const k = document.createElement("canvas");
    k.width = c.width;
    k.height = c.height;
    const g = k.getContext("2d");
    for (let i = 0; i < 40; i++) {
      await new Promise((r) => requestAnimationFrame(r));
      g.drawImage(c, 0, 0);
      if (g.getImageData(c.width / 2, c.height * 0.4, 1, 1).data[3]) break;
    }
    const at = (x, y) => g.getImageData(Math.floor(c.width * x), Math.floor(c.height * y), 1, 1).data[3];
    return { face: at(0.5, 0.4), chest: at(0.5, 0.9), left: at(0.08, 0.2), right: at(0.92, 0.2), above: at(0.5, 0.01) };
  });

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chromeA = await launch("chrome", { camera: personCamera("ana") });
  chromeB = await launch("chrome", { camera: personCamera("ben") });
  // (this Mac may be busy with other things: what a slow device does is looked at in seat.test.ts and stay.test.mjs)
  a = await enter(chromeA, links.a, { query: "?patient", viewport: { width: 1440, height: 800 }, prepare: (c) => c.on("request", (r) => asked.push(r.url())) });
  b = await enter(chromeB, links.b, { query: "?patient", viewport: { width: 1440, height: 800 } });
  // (whoever reads why this failed wants to know whether it was the Mac that had no time)
  for (const [who, d] of [["Ana", a], ["Ben", b]]) d.page.on("console", (m) => /too slow|begun again|cut out/.test(m.text()) && console.log(`error: ${who}'s page says: ${m.text()}`));
});
after(async () => {
  await chromeA?.close();
  await chromeB?.close();
  await server?.stop({ wipe: true });
});

describe("at the table", () => {
  test("with the camera on, each of you sits down on both screens, cut out of the room behind you", async () => {
    await a.page.click('.tile.mine button[aria-label="turn camera on"]');
    await b.page.click('.tile.mine button[aria-label="turn camera on"]');
    for (const d of [a, b]) for (const user of ["a", "b"]) await until(() => seated(d, user), `${user} sits down`);
    const ben = await cutOut(a, "b");
    assert.ok(ben.face > 200 && ben.chest > 200, `Ben is all there: ${JSON.stringify(ben)}`);
    assert.ok(ben.left < 40 && ben.right < 40 && ben.above < 40, `and the room behind him is not: ${JSON.stringify(ben)}`);
    // his window shows his sky again, and his picture is not in two places
    assert.equal(await inWindow(a, "b"), false);
  });

  test("your buttons stay in reach while your own head is in front of your window", async () => {
    assert.equal(await a.page.locator(".tile.mine .tile-controls").count(), 0);
    for (const name of ["camera off", "microphone on", "back to my window"]) assert.equal(await a.page.locator(`.bar-call button[aria-label="${name}"]`).isVisible(), true, name);
  });

  test("what someone at the table types lies in front of them, not over their face", async () => {
    await b.page.fill(".speak input", "can't talk, in the library. tell me about your day?");
    await b.page.keyboard.press("Enter");
    await a.page.waitForSelector('.bubbles[data-from="b"] .bubble');
    const words = await a.page.locator('.bubbles[data-from="b"] .bubble').boundingBox();
    const seats = await a.page.locator(".seats").boundingBox();
    assert.ok(words.y >= seats.y + seats.height, "the words are below the table's edge");
    assert.ok(words.y + words.height <= 800, "and on the screen");
  });

  test("whoever sits there is hidden below the table's edge", async () => {
    const box = await a.page.locator(".seats").boundingBox();
    const s = await state(a.page);
    const edge = (800 - s.view.cy) * s.view.zoom + (s.vh - 76) / 2;
    assert.ok(Math.abs(box.y + box.height - edge) < 6, `cut off at the table (${(box.y + box.height).toFixed(1)}, the edge is at ${edge.toFixed(1)})`);
  });

  test("what stands on the table is in front of whoever sits behind it, to look at and to press", async () => {
    // the record player is where Ben sits: seen over him on her screen, and pressed by him through his own grip
    const where = (d) =>
      d.page.evaluate(() => {
        const s = window.__room();
        const b = window.__furniture().boxOf("own-record-player");
        const key = document.querySelector('.piece-key[data-piece="own-record-player"]').getBoundingClientRect();
        const o = s.doc.objects["own-record-player"];
        const at = (x, y) => [key.x + (x - o.x) * s.view.zoom, key.y + (y - o.y) * s.view.zoom];
        for (let y = b.y + 4; y < 796; y += 6) for (let x = b.x + 10; x < b.x + b.w; x += 12) if (window.__furniture().pieceAt(x, y) === "own-record-player" && document.elementFromPoint(...at(x, y))?.closest('[data-seat="b"]')) return at(x, y);
        return null;
      });
    const spot = await until2(() => where(b), "a place on the record player that is in front of him");
    const shot = async (d, [x, y]) => (await d.page.screenshot({ clip: { x: x - 2, y: y - 2, width: 4, height: 4 } })).toString("base64");
    const front = (d, on) => d.page.evaluate((on) => void (document.querySelector(".front").style.opacity = on ? "" : "0"), on);
    const with_ = await shot(b, spot);
    await front(b, false);
    const without = await shot(b, spot);
    await front(b, true);
    assert.notEqual(with_, without, "the record player is painted over him");
    const place = (await state(b.page)).place;
    await b.page.mouse.click(...spot);
    await until(async () => (await state(b.page)).panel === "records", "a press on it opens the records");
    await b.page.keyboard.press("Escape");
    assert.equal((await state(b.page)).place, place, "and he has not moved");
  });

  // ---- along the sofa
  /** Where somebody is on a screen, in room units (the middle of them, as it is painted right now). */
  const at = (d, user) => d.page.$eval(`[data-seat="${user}"]`, (el) => Number(getComputedStyle(el).getPropertyValue("--at")));
  const settled = async (d, user, x, what) => until(async () => Math.abs((await at(d, user)) - x) < 1.5 || (await at(d, user)), what, 6000);
  let usual;
  const press = (d, name) => d.page.click(`.bar-call button[aria-label="${name}"]`, { timeout: 5000 });

  test("each going half way, they sit shoulder to shoulder, and both screens show it", async () => {
    const [was, his] = (usual = [await at(a, "a"), await at(a, "b")]);
    await press(a, "move closer");
    await until(async () => (await at(a, "a")) > was + 60, "Ana scoots over");
    const hers = (await state(a.page)).place;
    await settled(b, "a", hers, "and Ben sees her do it");
    assert.equal(await at(a, "b"), his, "Ben has not been moved");
    await press(b, "move closer");
    const mine = await until(async () => (await state(b.page)).place !== null, "Ben moves").then(() => state(b.page)).then((s) => s.place);
    for (const d of [a, b]) await settled(d, "b", mine, "Ben is beside her on both screens");
    assert.ok(mine - hers > 200 && mine - hers < 380, `shoulders touch, heads do not (${hers}, ${mine})`);
    assert.equal((hers + mine) / 2, 800, "in the middle");
  });

  test("words typed by two who sit close do not lie on each other", async () => {
    const long = "you would not believe what happened on the way here, it took three buses and a boat, and then the bridge was up";
    for (const d of [a, b]) {
      await d.page.fill(".speak input", long);
      await d.page.keyboard.press("Enter");
    }
    const box = async (who) => (await a.page.waitForSelector(`.bubbles[data-from="${who}"] .bubble:last-child`)).boundingBox();
    const [hers, his] = [await box("a"), await box("b")];
    assert.ok(hers.x + hers.width <= his.x, `hers end at ${hers.x + hers.width}, his begin at ${his.x}`);
  });

  test("pulling yourself along with the mouse: only yourself, and never into the other", async () => {
    const his = (await state(b.page)).place;
    const s = await state(a.page);
    const from = await at(a, "a");
    const x = (v) => (v - s.view.cx) * s.view.zoom + s.vw / 2;
    const y = (780 - s.view.cy) * s.view.zoom + (s.vh - 76) / 2;
    await a.page.mouse.move(x(from), y);
    await a.page.mouse.down();
    await a.page.mouse.move(x(from) - 40, y, { steps: 4 });
    await a.page.mouse.move(x(420), y, { steps: 4 });
    await settled(b, "a", 420, "Ben sees her go while she is still holding on");
    await a.page.mouse.move(x(1300), y, { steps: 6 });
    await a.page.mouse.up();
    const place = (await state(a.page)).place;
    assert.ok(place < his - 200, `she stops beside him (${place}, he is at ${his})`);
    assert.equal((await state(b.page)).place, his, "and he stays where he is");
    // taking hold of him does nothing: he can only move himself
    await a.page.mouse.move(x(his), y);
    await a.page.mouse.down();
    await a.page.mouse.move(x(his) + 150, y, { steps: 4 });
    await a.page.mouse.up();
    assert.equal((await state(b.page)).place, his);
    await a.page.evaluate(() => window.__pick(null));
  });

  test("the arrow keys move you too, but not while you are typing", async () => {
    const place = async () => (await state(a.page)).place;
    await a.page.evaluate(() => document.activeElement?.blur());
    const was = await place();
    await a.page.keyboard.press("ArrowLeft");
    await a.page.keyboard.press("ArrowLeft");
    assert.equal(await place(), was - 48);
    await a.page.focus(".speak input");
    await a.page.keyboard.press("ArrowLeft");
    assert.equal(await place(), was - 48);
    await a.page.evaluate(() => document.activeElement?.blur());
  });

  test("with something hung in the middle, two who sit close watch it together, below it; the others go to the sides", async () => {
    await a.page.keyboard.press("ArrowRight");
    await a.page.keyboard.press("ArrowRight");
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("chess")');
    const chess = (doc) => Object.values(doc.objects).find((o) => o.props.activity === "chess" && !o.boxed);
    await until(async () => !!chess((await state(b.page)).doc), "the board is up");
    // it hangs too low to sit under: they stay together, beside it
    const o = chess((await state(a.page)).doc);
    await until(async () => (await at(a, "b")) + 40 < o.x, "beside the board, together", 6000);
    assert.ok((await at(a, "b")) - (await at(a, "a")) < 420);
    // hung a little higher, there is room for two heads under it
    await a.page.evaluate((id) => (window.__arrange(id, 580, 20), window.__pick(null)), o.id);
    const board = { x: 580, w: o.w, foot: 20 + o.h };
    await wait(1600);
    const [hers, his] = [await at(b, "a"), await at(b, "b")];
    assert.ok(Math.abs((hers + his) / 2 - 800) < 3 && his - hers < 420, `together in the middle (${hers}, ${his})`);
    const crown = await b.page.$eval('[data-seat="b"] .seat-grip', (el) => parseFloat(el.style.top));
    const down = await b.page.$eval('[data-seat="b"]', (el) => Number(el.style.getPropertyValue("--down")));
    assert.ok(crown + down >= board.foot, `his head is below it (${crown} + ${down})`);
    // back to their own sides, which for as long as it hangs there are the two ends
    await press(a, "back to my side");
    await press(b, "back to my side");
    await until(async () => (await at(a, "a")) < board.x && (await at(a, "b")) > board.x + board.w, "either side of it", 6000);
    // Ben now sits in front of his cushion: with the mouse it is not taken through him
    const cushion = async () => (await state(a.page)).doc.objects["own-cushion-b"].props;
    const [x, y] = await until2(
      () =>
        a.page.evaluate(() => {
          const r = document.querySelector('[data-seat="b"]').getBoundingClientRect();
          const s = window.__room();
          const some = document.querySelector(".piece-key");
          const [key, o] = [some.getBoundingClientRect(), s.doc.objects[some.dataset.piece]];
          const on = (x, y) => window.__furniture().pieceAt(o.x + (x - key.x) / s.view.zoom, o.y + (y - key.y) / s.view.zoom) === "own-cushion-b" && !document.elementFromPoint(x, y)?.closest("[data-ui], [data-thing]");
          for (let y = r.bottom - 12; y > r.bottom - 120; y -= 4) for (let x = r.left + 100; x > r.left - 100; x -= 4) if (on(x, y)) return [x, y];
          return false;
        }),
      "a place where he is in front of it",
    );
    const was = await cushion();
    const pull = async () => {
      await a.page.mouse.move(x, y);
      await wait(150);
      const says = await a.page.evaluate(() => document.querySelector(".stage").dataset.over ?? "");
      await a.page.mouse.down();
      await a.page.mouse.move(x - 40, y, { steps: 5 });
      await a.page.mouse.up();
      await a.page.mouse.move(700, 60);
      return says;
    };
    assert.equal(await pull(), "", "the pointer does not offer it");
    await wait(300);
    assert.deepEqual(await cushion(), was, "it stays behind him");
    await a.page.evaluate(() => window.__pick(Object.values(window.__room().doc.objects).find((o) => o.props.activity === "chess").id));
    await a.page.keyboard.press("Backspace");
    await until(async () => Math.abs((await at(a, "a")) - usual[0]) < 2 && Math.abs((await at(a, "b")) - usual[1]) < 2, "and when it is gone, their usual places", 6000);
    // and there, now that he has gone, the cushion can be taken
    assert.equal(await pull(), "grab");
    await until(async () => (await cushion()).u < was.u, "it is pulled along");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => (await cushion()).u === was.u, "and back");
  });

  test("two who sit close stay together when a board is put away again", async () => {
    await press(a, "move closer");
    await press(b, "move closer");
    for (const d of [a, b]) await until(async () => (await at(d, "b")) - (await at(d, "a")) < 310, "shoulder to shoulder", 6000);
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("chess")');
    const chess = async () => Object.values((await state(b.page)).doc.objects).find((o) => o.props.activity === "chess" && !o.boxed);
    await until(async () => !!(await chess()), "the board is up");
    // (it comes back where it hung before, high up; now it is hung lower, and Ben hears of that and of Ana's new place in any order)
    await a.page.evaluate((id) => (window.__arrange(id, 580, 112), window.__pick(null)), (await chess()).id);
    for (const d of [a, b]) await until(async () => (await at(d, "b")) + 40 < 580 && (await at(d, "b")) - (await at(d, "a")) < 310, "beside it, together", 6000);
    await a.page.evaluate((id) => window.__pick(id), (await chess()).id);
    await a.page.keyboard.press("Backspace");
    await wait(1800);
    for (const d of [a, b]) assert.deepEqual([await at(d, "a"), await at(d, "b")].map(Math.round), [652, 948], "both back in the middle");
    await press(a, "back to my side");
    await press(b, "back to my side");
    await until(async () => Math.abs((await at(a, "a")) - usual[0]) < 2 && Math.abs((await at(a, "b")) - usual[1]) < 2, "and to their usual places", 6000);
  });

  test("where you sat is remembered on this device for the evening", async () => {
    await press(a, "move closer");
    const was = (await state(a.page)).place;
    assert.ok(was);
    await a.page.reload();
    await a.page.waitForFunction(() => window.__room?.().phase === "in");
    assert.equal((await state(a.page)).place, was);
    // as if it had been yesterday
    await a.page.evaluate(() => localStorage.setItem("room-place", JSON.stringify({ ...JSON.parse(localStorage.getItem("room-place")), evening: "2020-1-1" })));
    await a.page.reload();
    await a.page.waitForFunction(() => window.__room?.().phase === "in");
    assert.equal((await state(a.page)).place, null);
    await a.page.click('.tile.mine button[aria-label="turn camera on"]');
    // (after a reload everything that finds her is got ready anew, which a busy Mac takes its time for)
    for (const d of [a, b]) await until(() => seated(d, "a"), "Ana sits down again", 60000);
  });

  test("back to the window: his picture is in his window on her screen, and hers stays at the table", async () => {
    await b.page.click('.bar-call button[aria-label="back to my window"]');
    await until(async () => !(await seated(a, "b")) && (await inWindow(a, "b")), "Ben is in his window on Ana's screen");
    assert.equal(await seated(a, "a"), true);
    await b.page.reload();
    await b.page.waitForFunction(() => window.__room?.().phase === "in");
    assert.equal((await state(b.page)).seat, false, "his device remembers that he likes the window");
  });

  test("no picture and no word about it goes anywhere but the room", () => {
    const away = asked.filter((u) => /^(https?|wss?):/.test(u) && new URL(u).hostname !== new URL(server.base).hostname);
    assert.deepEqual(away, []);
    assert.ok(asked.some((u) => u.includes("/cut-model/")), "what finds the outline came from the room itself");
  });

  test("no errors along the way", () => {
    assert.deepEqual([...a.errors, ...b.errors].filter((e) => !/WebSocket|ERR_/.test(e)), []);
  });
});

describe("the graphics chip is taken away for a while", () => {
  test("nobody can be seen on the sofa until it is back, and nobody has gone to their window for it", async () => {
    let away = false; // (then a browser says that there is no such thing as WebGL)
    const prepare = async (c) => {
      const none = `const had = globalThis.HTMLCanvasElement ?? OffscreenCanvas, get = had.prototype.getContext, all = [];
        const chip = new BroadcastChannel("chip");
        chip.onmessage = (e) => { AWAY = e.data; if (AWAY) for (const g of all.splice(0)) g.getExtension("WEBGL_lose_context")?.loseContext(); };
        had.prototype.getContext = function (kind, ...more) {
          const mine = /webgl/.test(kind) && !(this.className ?? "").includes("room");
          if (mine && AWAY) return null;
          const g = get.call(this, kind, ...more);
          if (mine && g) all.push(g);
          return g;
        };`;
      await c.addInitScript(`{ let AWAY = false; ${none} }`);
      await c.route(/\/cut\.js/, async (r) => r.fulfill({ contentType: "text/javascript", body: `{ let AWAY = ${away}; ${none} }\n${await (await r.fetch()).text()}` }));
    };
    const c = await enter(chromeA, links.a, { query: "?patient", prepare });
    const d = await enter(chromeB, links.b, { query: "?patient" });
    try {
      for (const e of [c, d]) await e.page.click('.tile.mine button[aria-label="turn camera on"]');
      for (const u of ["a", "b"]) await until(() => seated(c, u), `${u} sits down`, 60000);
      const chip = (gone) => c.page.evaluate((v) => new BroadcastChannel("chip").postMessage(v), (away = gone));
      await chip(true);
      for (const u of ["a", "b"]) await until(async () => !(await seated(c, u)), `${u} cannot be seen`);
      await wait(3000);
      for (const u of ["a", "b"]) assert.equal(await inWindow(c, u), false, `${u}'s room is not shown`);
      assert.deepEqual((await state(c.page)).seated, { a: false, b: false });
      assert.deepEqual((await state(d.page)).seated, { a: true, b: true }, "the other device goes on as it was");
      await chip(false);
      for (const u of ["a", "b"]) await until(() => seated(c, u), `${u} can be seen again`, 60000);
      const { face } = await cutOut(c, "b");
      assert.ok(face > 200, "and can be seen there");
    } finally {
      await c.context.close();
      await d.context.close();
    }
  });
});

describe("the page itself cannot reach the outside", () => {
  for (const kind of ["chrome", "webkit"]) {
    test(`in ${kind === "chrome" ? "Chrome" : "Safari's engine"}`, async () => {
      const browser = await launch(kind);
      try {
        const d = await enter(browser, links.b);
        const got = await d.page.evaluate(async () => {
          const blocked = [];
          document.addEventListener("securitypolicyviolation", (e) => blocked.push(e.effectiveDirective));
          const http = await fetch("https://example.com/", { mode: "no-cors" }).then(
            () => "went out",
            () => "refused",
          );
          await new Promise((r) => setTimeout(r, 100));
          return { http, blocked };
        });
        assert.equal(got.http, "refused");
        assert.ok(got.blocked.includes("connect-src"), "refused by the room's own rule");
      } finally {
        await browser.close();
      }
    });
  }
});

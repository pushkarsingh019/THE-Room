// Making things together: two people at one drawing board, in two real browsers, with real pens (well, mice).
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { isDeepStrictEqual } from "node:util";
import { enter, landed, launch, noting, objects, setUp, shots, startServer, state, toMiddle, until, wait } from "./helpers.mjs";

let server, links, browser, a, b;
mkdirSync(shots, { recursive: true });

/** Every address either browser asks for, from the first moment. */
const asked = new Set();

/** One person at the board: where it is on their screen, and a hand to draw with. */
async function atBoard(who) {
  const { page } = who;
  const frame = await until(() => page.frames().find((f) => f.url().includes("/draw/")), "the board's frame");
  await landed(page);
  await frame.locator("canvas.interactive").waitFor();
  const place = async () => {
    const f = await page.locator('iframe[title="Draw"]').boundingBox();
    const inner = await frame.evaluate(() => ({ w: innerWidth, r: document.querySelector("#board").getBoundingClientRect().toJSON() }));
    const k = f.width / inner.w;
    return ([x, y]) => [f.x + (inner.r.x + (x / 640) * inner.r.width) * k, f.y + (inner.r.y + (y / 420) * inner.r.height) * k];
  };
  const draw = async (points, { lift = true, slowly = 0 } = {}) => {
    const at = await place();
    await page.mouse.move(...at(points[0]));
    await page.mouse.down();
    for (const p of points.slice(1)) {
      await page.mouse.move(...at(p));
      if (slowly) await wait(slowly);
    }
    if (lift) await page.mouse.up();
  };
  const press = (label) => frame.locator(`#tray button[aria-label="${label}"]`).click();
  return { page, frame, draw, press, place };
}
const line = (x, y, long = 80, n = 16) => Array.from({ length: n }, (_, i) => [x + (long * i) / (n - 1), y + Math.sin(i / 2) * 8]);

/** The drawing as this person's room has it: what is really kept. */
const kept = async (page) => (await objects(page)).find((o) => o.props.activity === "draw").props.state;
const shapes = async (page) => Object.values(await kept(page));
const sameForBoth = async (n, what, ms) =>
  until(async () => {
    const [x, y] = [await kept(a.page), await kept(b.page)];
    return Object.keys(x).length === n && isDeepStrictEqual(x, y);
  }, what, ms);
/** Whether there is ink near a place on this person's board. It looks at the picture itself, not at what the editor says it has. */
const inkAt = (who, [x, y], reach = 9) =>
  who.frame.evaluate(
    ([x, y, reach]) => {
      const c = document.querySelector("canvas.static");
      const k = c.width / 640;
      const d = c.getContext("2d").getImageData((x - reach) * k, (y - reach) * k, reach * 2 * k, reach * 2 * k).data;
      for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 60 && d[i] + d[i + 1] + d[i + 2] < 560) return true;
      return false;
    },
    [x, y, reach],
  );

/** Put a pen line straight into the room for each of these, as the board itself would. `n`: how many points it has. */
const many = (who, lines) =>
  who.frame.evaluate((lines) => {
    for (let i = 0; i < lines.length; i += 30) {
      const patch = {};
      for (const { id, x, y, n } of lines.slice(i, i + 30)) {
        const points = Array.from({ length: n }, (_, k) => [Math.round(k + 1) / 10, Math.round(Math.sin(k / 9) * 100) / 10]);
        patch[`e:${id}`] = { id, type: "freedraw", x, y, width: 23, height: 20, angle: 0, strokeColor: "#4b7f52", backgroundColor: "transparent", fillStyle: "solid", strokeWidth: 1, strokeStyle: "solid", roughness: 1, opacity: 100, groupIds: [], frameId: null, index: `b0${id}V`, roundness: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, link: null, locked: false, points, pressures: [], simulatePressure: true, lastCommittedPoint: null };
      }
      window.parent.postMessage({ t: "patch", patch }, "*");
    }
  }, lines);

/** How much ink each small square of this person's board has. */
const squares = (who) =>
  who.frame.evaluate(() => {
    const c = document.querySelector("canvas.static");
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    const out = {};
    for (let y = 0; y < c.height; y++)
      for (let x = 0; x < c.width; x++) {
        const i = (y * c.width + x) * 4;
        const ink = 765 - d[i] - d[i + 1] - d[i + 2];
        const k = (y >> 4) * 1000 + (x >> 4);
        if (ink > 30) out[k] = (out[k] ?? 0) + ink;
      }
    return out;
  });
/** Whether the two are looking at the same picture (a line's own maker has it to more decimals than the room keeps). */
const samePicture = async () => {
  const [x, y] = [await squares(ana), await squares(ben)];
  return [...new Set([...Object.keys(x), ...Object.keys(y)])].every((k) => Math.abs((x[k] ?? 0) - (y[k] ?? 0)) < 2500 + 0.12 * Math.max(x[k] ?? 0, y[k] ?? 0));
};

let ana, ben;
before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  a = await enter(browser, links.a, { prepare: noting(asked) });
  b = await enter(browser, links.b, { prepare: noting(asked) });
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("the drawing board", () => {
  test("comes out of the drawer for both, with a pen in hand and only a small tray of tools", async () => {
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("draw")');
    ana = await atBoard(a);
    ben = await atBoard(b);
    for (const who of [ana, ben]) {
      const buttons = await who.frame.locator("button:visible, a:visible, input:visible").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label") ?? e.textContent));
      assert.deepEqual(buttons, ["move things", "pen", "shapes", "words", "eraser", "black", "red", "yellow", "green", "blue", "pink", "undo"]);
      assert.equal(await who.frame.locator('button[aria-label="pen"]').getAttribute("aria-pressed"), "true");
    }
  });

  test("the very first line is whole, and is seen growing on the other board before the pen is lifted", async () => {
    await ana.draw(line(60, 60, 200, 30), { lift: false, slowly: 15 });
    await until(() => inkAt(ben, [100, 60], 14), "the start of the line on Ben's board while Ana is still drawing");
    await a.page.mouse.up();
    await sameForBoth(1, "one line, the same for both");
    await until(async () => (await shapes(b.page))[0].width > 197, "all of it, from end to end");
    await until(() => inkAt(ben, [255, 60], 14), "the end of the line");
  });

  test("both draw at the same moment, several lines each, and nothing is lost", async () => {
    const before = (await shapes(a.page)).length;
    const rows = [110, 140, 170, 200];
    const busy = async (who, x) => {
      for (const y of rows) await who.draw(line(x, y, 180, 24), { slowly: 8 });
    };
    await Promise.all([busy(ana, 60), busy(ben, 380)]);
    await sameForBoth(before + rows.length * 2, "every line, the same for both");
    // (a busy browser may skip a point or two along the way, never an end)
    await until(async () => (await shapes(a.page)).every((e) => e.width > 177), "every line from end to end");
    await sameForBoth(before + rows.length * 2, "still the same for both");
    for (const who of [ana, ben]) {
      for (const y of rows) for (const x of [60, 238, 380, 558]) await until(() => inkAt(who, [x, y], 14), `ink at ${x},${y}`);
    }
    await ana.page.screenshot({ path: join(shots, "draw-both.png") });
  });

  test("the other person's pen can be seen moving over the board", async () => {
    const at = await ana.place();
    await a.page.mouse.move(...at([300, 300]));
    await a.page.mouse.move(...at([320, 300]));
    const spot = at([320, 300]);
    await until(async () => {
      const dot = await b.page.locator(".cursor-dot").boundingBox();
      return dot && Math.hypot(dot.x + dot.width / 2 - spot[0], dot.y + dot.height / 2 - spot[1]) < 8;
    }, "Ana's pen on Ben's screen, at the same place");
    assert.equal(Object.keys(await kept(b.page)).some((k) => !k.startsWith("e:")), false, "where a pen is is not kept");

    // her name is beside it, and must not get in the way of his own pen
    const n = (await shapes(b.page)).length;
    const name = await b.page.locator(".cursor-name").boundingBox();
    await b.page.mouse.move(name.x + name.width / 2, name.y + name.height / 2);
    await b.page.mouse.down();
    await b.page.mouse.move(name.x + name.width / 2 + 60, name.y + 40, { steps: 8 });
    await b.page.mouse.up();
    await sameForBoth(n + 1, "a line that begins on her name");
    assert.equal((await state(b.page)).following, null);
    await ben.press("undo");
    await sameForBoth(n, "undone");
  });

  test("undo takes back only what you did yourself", async () => {
    const start = Object.keys(await kept(a.page)).length;
    await ben.draw(line(60, 250));
    await sameForBoth(start + 1, "Ben's line");
    await ana.draw(line(200, 250));
    await sameForBoth(start + 2, "Ana's line after it");
    await ben.press("undo");
    await sameForBoth(start + 1, "one line fewer");
    await until(async () => !(await inkAt(ana, [100, 250], 14)) && (await inkAt(ana, [240, 250], 14)), "Ben's line gone, Ana's still there");
    // Ben undoes everything he has ever done here, and then some: Ana's lines are not his to take
    const anas = (await shapes(a.page)).filter((e) => e.x < 300).length;
    for (let i = 0; i < 12; i++) await ben.press("undo");
    await sameForBoth(anas, "only Ana's lines are left");
    for (let i = 0; i < 12; i++) await b.page.keyboard.press("ControlOrMeta+Shift+z"); // and he can put his back
    await until(async () => (await inkAt(ana, [558, 110], 14)) && (await inkAt(ana, [558, 200], 14)), "Ben's lines back on Ana's board");
    await sameForBoth(anas + 5, "all five of them, and nothing still on its way");
  });

  test("rubbing out reaches the other, leaves nothing behind in the room, and can be undone", async () => {
    const all = Object.keys(await kept(a.page));
    const [target] = Object.entries(await kept(a.page)).find(([, e]) => Math.abs(e.y - 110) < 12 && e.x > 300);
    await ana.press("eraser"); // Ana rubs out one of Ben's
    await ana.draw([[450, 92], [450, 100], [450, 108], [450, 116]], { slowly: 20 });
    await sameForBoth(all.length - 1, "one fewer");
    for (const who of [a, b]) assert.equal(target in (await kept(who.page)), false, "its key is gone, not set to nothing");
    await until(async () => !(await inkAt(ben, [450, 110], 14)), "gone from Ben's board");
    await ana.press("undo");
    await sameForBoth(all.length, "and back again");
    await until(() => inkAt(ben, [450, 110], 14), "back on Ben's board");
    await ana.press("pen");
  });

  test("shapes, words and colours", async () => {
    const start = Object.keys(await kept(a.page)).length;
    await ben.press("blue");
    await ben.press("shapes");
    await ben.press("circle");
    await ben.draw([[80, 290], [120, 310], [170, 360]]);
    await ben.press("shapes");
    await ben.press("arrow");
    await ben.draw([[190, 330], [230, 320], [280, 310]]);
    await ben.press("words");
    const at = await ben.place();
    await b.page.mouse.click(...at([320, 330]));
    await b.page.keyboard.type("for you, 你好");
    await b.page.keyboard.press("Escape");
    await sameForBoth(start + 3, "three more things");
    await until(async () => (await shapes(a.page)).some((e) => e.type === "text" && e.text === "for you, 你好"), "all of his words on Ana's side");
    const made = (await shapes(a.page)).filter((e) => e.type !== "freedraw");
    assert.deepEqual(made.map((e) => [e.type, e.strokeColor]), [["ellipse", "#2f6796"], ["arrow", "#2f6796"], ["text", "#2f6796"]]);
    assert.equal(made[2].text, "for you, 你好");
    // Ana picks Ben's words up, and gives them another colour
    await ana.press("move things");
    const from = await ana.place();
    await a.page.mouse.click(...from([345, 332]));
    await ana.press("pink");
    await ana.draw([[345, 332], [350, 340], [420, 370]]);
    await until(async () => (await shapes(b.page)).some((e) => e.type === "text" && e.strokeColor === "#c2577f" && e.x > made[2].x + 60), "moved and pink on Ben's side");
    await sameForBoth(start + 3, "still the same things");
    await wait(300);
    await ana.page.screenshot({ path: join(shots, "draw-shapes.png") });
  });

  test("a shape let go of outside the board comes back to its edge", async () => {
    const start = Object.keys(await kept(a.page)).length;
    await ana.press("red");
    await ana.press("shapes");
    await ana.press("box");
    await ana.draw([[540, 300], [560, 320], [600, 350]]);
    await sameForBoth(start + 1, "a box");
    const box = async () => (await shapes(b.page)).find((e) => e.type === "rectangle");
    await ana.draw([[575, 325], [640, 325], [900, 325]]); // off to the right
    await until(async () => (await box()).x > 545, "it moved");
    await wait(400);
    const e = await box();
    assert.ok(e.x + e.width / 2 <= 641, `its middle is on the board: ${e.x + e.width / 2}`);
    await ana.press("undo");
    await until(async () => Math.abs((await box()).x - 540) < 4, "undo puts it where it was");
    await ana.press("undo");
    await sameForBoth(start, "and the box is undone too");
  });

  test("coming in again finds the drawing as it was, and changes nothing by looking", async () => {
    const before = JSON.stringify(await kept(a.page));
    const sent = [];
    b.page.on("websocket", (s) => s.on("framesent", (f) => /"t":"ops"/.test(String(f.payload)) && sent.push(f.payload)));
    await b.page.reload();
    await b.page.waitForFunction(() => window.__room?.().phase === "in");
    ben = await atBoard(b);
    await until(samePicture, "the same picture as Ana is looking at, letters and all");
    await wait(900);
    assert.equal(JSON.stringify(await kept(b.page)), before);
    assert.deepEqual(sent, [], "nothing was sent just by opening it");
  });

  test("a change to the whole of a large drawing at once arrives whole", async () => {
    // about 500 KB: twice what one message may hold
    await many(ana, Array.from({ length: 180 }, (_, i) => ({ id: `big${String(i).padStart(3, "0")}`, x: 20 + (i % 30) * 20, y: 20 + Math.floor(i / 30) * 60, n: 230 })));
    await until(async () => Object.keys(await kept(b.page)).filter((k) => k.startsWith("e:big")).length === 180, "a large drawing on both sides", 15000);
    const n = Object.keys(await kept(a.page)).length;
    await sameForBoth(n, "the same large drawing");
    const size = JSON.stringify(await kept(a.page)).length;
    assert.ok(size > 450_000, `large enough to matter: ${size}`);
    const before = await kept(b.page);
    await ana.press("move things");
    await a.page.keyboard.press("ControlOrMeta+a");
    await a.page.keyboard.press("ArrowDown");
    await until(async () => {
      const now = await kept(b.page);
      return Object.keys(before).every((k) => now[k] && now[k].y > before[k].y);
    }, "every single thing moved down on Ben's side", 15000);
    await sameForBoth(n, "nothing lost", 15000);
    assert.equal((await state(a.page)).toast, null);
    await a.page.keyboard.press("Escape");
  });
});

describe("a full board", () => {
  test("Ben draws while out of signal, and Ana fills the board meanwhile: he is told his line did not fit, and both have the same", async () => {
    const size = async () => new TextEncoder().encode(JSON.stringify(await kept(a.page))).byteLength;
    const LIMIT = 1024 * 1024;
    const before = Object.keys(await kept(a.page));
    // nearly full: space for his line, or for hers, but not for both
    for (let i = 0; (await size()) < LIMIT - 5500; i++) {
      const left = LIMIT - 4500 - (await size());
      const n = Math.min(400, Math.max(1, Math.floor((left - 700) / 12)));
      await many(ana, Array.from({ length: Math.min(30, Math.max(1, Math.floor(left / 6000))) }, (_, k) => ({ id: `fill${i}x${k}`, x: 20 + k * 20, y: 30, n })));
      await wait(150);
    }
    const n = Object.keys(await kept(a.page)).length;
    await sameForBoth(n, "a nearly full board", 15000);
    await b.context.setOffline(true);
    await ben.press("pen");
    await ben.draw(line(60, 390, 500, 180));
    await wait(300);
    assert.equal((await shapes(b.page)).length, n + 1, "on his own board it is there");
    await ana.press("pen");
    await ana.draw(line(60, 370, 500, 180));
    await until(async () => (await shapes(a.page)).length === n + 1, "hers fits");
    await b.context.setOffline(false);
    assert.match(await ben.frame.locator("#full").innerText({ timeout: 15000 }), /no more space on this board/);
    await sameForBoth(n + 1, "her line and not his, for both", 15000);
    await until(samePicture, "the same picture");
    assert.ok((await size()) <= LIMIT);
    // rubbing something out makes space again
    const rubbed = Object.keys(await kept(a.page)).filter((k) => !before.includes(k));
    await ana.frame.evaluate((all) => window.parent.postMessage({ t: "patch", patch: Object.fromEntries(all.map((k) => [k, null])) }, "*"), rubbed);
    await sameForBoth(before.length, "space again", 15000);
    await ben.draw(line(60, 390, 500, 180));
    await sameForBoth(before.length + 1, "and his line fits");
  });
});

describe("only a drawing board", () => {
  test("nothing on it leads anywhere else: no menus, no pictures, no other pages", async () => {
    const before = Object.keys(await kept(a.page)).length;
    await ana.press("move things");
    const at = await ana.place();
    await a.page.mouse.click(...at([600, 405])); // a bare corner
    for (const key of ["?", "9", "f", "k", "h", "w", "ControlOrMeta+k", "ControlOrMeta+o", "ControlOrMeta+Shift+e", "ControlOrMeta+/", "Space", "Shift+1", "PageDown"]) await a.page.keyboard.press(key);
    await a.page.mouse.wheel(0, 300);
    await a.page.mouse.click(...at([600, 405]), { button: "right" });
    await ana.frame.evaluate(() => {
      const give = (fill) => {
        const dt = new DataTransfer();
        fill(dt);
        document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
        document.querySelector("canvas.interactive").dispatchEvent(new DragEvent("drop", { dataTransfer: dt, bubbles: true, cancelable: true }));
      };
      document.querySelector(".excalidraw").focus();
      give((dt) => dt.items.add(new File([new Uint8Array([137, 80, 78, 71])], "me.png", { type: "image/png" })));
      give((dt) => dt.setData("text/plain", '<svg xmlns="http://www.w3.org/2000/svg"><rect width="9" height="9"/></svg>'));
    });
    await wait(500);
    const visible = await ana.frame.locator("button:visible, a:visible, input:visible, [role=dialog]:visible, iframe").count();
    assert.equal(visible, 12, "only the tray");
    assert.equal(Object.keys(await kept(a.page)).length, before);
    // the board has not slid away underneath
    await until(() => inkAt(ana, [558, 201], 14), "everything is where it was");
    // a link pasted onto the board is words, not somebody's web page
    await ana.frame.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
      document.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    await until(async () => (await shapes(b.page)).some((e) => e.type === "text" && /youtube/.test(e.text)), "the link as words");
    assert.equal(await ana.frame.locator("iframe").count(), 0);
  });

  test("everything it needs comes from the room itself", async () => {
    const ours = [server.base, (await state(a.page)).actOrigin].map((u) => new URL(u).host).sort();
    const hosts = [...new Set([...asked].map((u) => new URL(u)).filter((u) => /^(https?|wss?):$/.test(u.protocol)).map((u) => u.host))].sort();
    assert.deepEqual(hosts, ours);
    const board = [...asked].filter((u) => u.includes("/draw/")).map((u) => new URL(u).pathname);
    assert.ok(board.some((p) => /\/draw\/fonts\/Excalifont\/.*woff2$/.test(p)), "its lettering came from its own folder");
  });

  test("no errors along the way", () => {
    // the browser will not run the editor's "unload" clean-up in a frame, and says so
    const real = (list) => list.filter((e) => !/unload is not allowed|ERR_INTERNET_DISCONNECTED|WebSocket connection/.test(e)); // (and Ben's line was down for a while)
    assert.deepEqual(real(a.errors), []);
    assert.deepEqual(real(b.errors), []);
  });
});

describe("on a phone", () => {
  test("the whole board can be seen, a finger draws on it, and it is the same drawing", async () => {
    const phone = await enter(browser, links.b, { viewport: { width: 390, height: 780 }, touch: true });
    const cdp = await phone.context.newCDPSession(phone.page);
    const fingers = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    const hers = await atBoard(phone);
    // closer, with two fingers on the wall above it (and below where the room says "tap to hear Ana")
    const spread = async (from, to) => {
      await fingers("touchStart", [[195 - from, 140], [195 + from, 140]]);
      for (let i = 1; i <= 8; i++) await fingers("touchMove", [[195 - from - ((to - from) * i) / 8, 140], [195 + from + ((to - from) * i) / 8, 140]]);
      await fingers("touchEnd", []);
    };
    // (the phone opens looking at her window and the board together: bring the board to the middle first)
    const now = await toMiddle(phone.page, cdp, 'iframe[title="Draw"]');
    await spread(60, (60 * 386) / now.width);
    await wait(300);
    const f = await phone.page.locator('iframe[title="Draw"]').boundingBox();
    assert.ok(f.x >= -1 && f.x + f.width <= 391, `the board fits across the phone: ${Math.round(f.x)} to ${Math.round(f.x + f.width)}`);
    const pen = await hers.frame.locator('button[aria-label="pen"]').evaluate((e) => e.getBoundingClientRect().width);
    const scale = f.width / (await hers.frame.evaluate(() => innerWidth));
    assert.ok(pen * scale >= 24, `a tool is big enough for a finger: ${Math.round(pen * scale)}px`);

    const n = Object.keys(await kept(a.page)).length;
    const at = await hers.place();
    // two fingers on the board itself, as if to zoom: they leave no mark
    // (the second lands within 0.3 s of the first, however busy this computer is, or it is a line and then a finger)
    await Promise.all([fingers("touchStart", [at([200, 200])]), fingers("touchStart", [at([200, 200]), at([260, 240])])]);
    for (let i = 1; i <= 5; i++) await fingers("touchMove", [at([200 - i * 8, 200 - i * 6]), at([260 + i * 8, 240 + i * 6])]);
    await fingers("touchEnd", []);
    await wait(500);
    assert.equal(Object.keys(await kept(a.page)).length, n, "no stray mark");
    const red = await phone.page.locator('iframe[title="Draw"]').contentFrame().locator('button[aria-label="red"]').boundingBox();
    await phone.page.touchscreen.tap(red.x + red.width / 2, red.y + red.height / 2);
    const path = line(200, 390, 260, 30);
    await fingers("touchStart", [at(path[0])]);
    for (const p of path.slice(1)) await fingers("touchMove", [at(p)]);
    await fingers("touchEnd", []);
    const mine = await until(async () => {
      const all = await shapes(a.page);
      return all.length === n + 1 && all.find((e) => e.type === "freedraw" && e.strokeColor === "#c43d2b" && e.width > 230);
    }, "the finger's whole line on the laptop");
    assert.ok(mine.points.length > 15, `${mine.points.length} points`);
    assert.equal(mine.simulatePressure, true, "as thick as a line drawn with a mouse");
    await phone.page.screenshot({ path: join(shots, "draw-phone.png") });
    await phone.context.close();
  });
});

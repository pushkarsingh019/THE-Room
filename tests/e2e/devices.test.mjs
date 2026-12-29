// The room on a phone (touch), and in Safari's engine.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, launch, objects, setUp, shots, startServer, state, wait } from "./helpers.mjs";

let server, links, chrome, safari;
mkdirSync(shots, { recursive: true });

const until = async (fn, what, ms = 6000) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await wait(60);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${last})`);
};

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chrome = await launch();
  safari = await launch("webkit");
});
after(async () => {
  await chrome?.close();
  await safari?.close();
  await server?.stop({ wipe: true });
});

describe("on a phone", () => {
  let phone, cdp, laptop;
  const fingers = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map((p, i) => ({ x: p.x, y: p.y, id: i })) });
  const swipe = async (from, to) => {
    await fingers("touchStart", [from]);
    for (let i = 1; i <= 6; i++) await fingers("touchMove", [{ x: from.x + ((to.x - from.x) * i) / 6, y: from.y + ((to.y - from.y) * i) / 6 }]);
    await fingers("touchEnd", []);
  };
  const centre = async (id) => {
    const b = await phone.page.locator(`[data-thing="${id}"]`).boundingBox();
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  };

  test("the room opens closer in, and the bar fits the screen", async () => {
    laptop = await enter(chrome, links.a);
    phone = await enter(chrome, links.b, { viewport: { width: 390, height: 780 }, touch: true });
    cdp = await phone.context.newCDPSession(phone.page);
    const s = await state(phone.page);
    assert.ok(s.view.zoom > s.fit * 1.5, "closer than the whole-room view");
    // what you see first is the other person's window, whole, and the name above it
    for (const what of ['[data-thing="tile-a"]', '[data-thing="tile-a"] .tile-plate']) {
      const face = await phone.page.locator(what).boundingBox();
      assert.ok(face.x >= 0 && face.x + face.width <= 390 && face.y >= 0 && face.y + face.height <= 700, `${what} is all on the screen: ${JSON.stringify(face)}`);
    }
    const bar = await phone.page.locator(".bar").boundingBox();
    assert.ok(bar.x >= 0 && bar.x + bar.width <= 390, "bar inside the screen");
    assert.equal(await phone.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, "no sideways scrolling of the page");
  });

  test("a swipe on the wall pans the room without moving anything", async () => {
    const before = await state(phone.page);
    const things = JSON.stringify(await objects(phone.page));
    await swipe({ x: 300, y: 620 }, { x: 120, y: 620 });
    const after = await state(phone.page);
    assert.ok(after.view.cx > before.view.cx + 100, `looked to the right: ${before.view.cx} → ${after.view.cx}`);
    assert.equal(JSON.stringify(await objects(phone.page)), things);
  });

  test("a sticker from the drawer: a swipe over it still pans, a tap picks it, then a drag moves it", async () => {
    await phone.page.tap(".drawer-btn");
    await phone.page.tap('.pull:has-text("sticker")');
    await phone.page.tap('.sticker-grid button[aria-label="heart"]');
    const sticker = await until(async () => (await objects(laptop.page)).find((o) => o.type === "sticker"), "sticker on the laptop");
    // tap the wall to let go of it
    await phone.page.touchscreen.tap(20, 700);
    assert.equal((await state(phone.page)).selected, null);

    const at = await centre(sticker.id);
    const view0 = (await state(phone.page)).view;
    await swipe(at, { x: at.x + 80, y: at.y });
    const moved0 = (await objects(phone.page)).find((o) => o.id === sticker.id);
    assert.equal(moved0.x, sticker.x, "a swipe over an unpicked thing does not move it");
    assert.notEqual((await state(phone.page)).view.cx, view0.cx, "it pans instead");

    const at2 = await centre(sticker.id);
    await phone.page.touchscreen.tap(at2.x, at2.y);
    assert.equal((await state(phone.page)).selected, sticker.id);
    await swipe(at2, { x: at2.x + 60, y: at2.y + 40 });
    const moved = await until(async () => {
      const o = (await objects(laptop.page)).find((x) => x.id === sticker.id);
      return o.x > sticker.x + 20 ? o : null;
    }, "the sticker moved on the laptop too");
    assert.ok(moved.y > sticker.y + 10);
  });

  test("two fingers zoom, and one button shows the whole room again", async () => {
    await phone.page.touchscreen.tap(20, 700);
    const z0 = (await state(phone.page)).view.zoom;
    await fingers("touchStart", [{ x: 170, y: 400 }, { x: 220, y: 400 }]);
    for (let i = 1; i <= 6; i++) await fingers("touchMove", [{ x: 170 - i * 12, y: 400 }, { x: 220 + i * 12, y: 400 }]);
    await fingers("touchEnd", []);
    const z1 = (await state(phone.page)).view.zoom;
    assert.ok(z1 > z0 * 1.5, `zoomed in: ${z0} → ${z1}`);
    await phone.page.tap('button[aria-label="see the whole room"]');
    const s = await state(phone.page);
    assert.ok(Math.abs(s.view.zoom - s.fit) < 1e-6);
    await phone.page.screenshot({ path: join(shots, "phone-whole-room.png") });
  });

  test("typing to the other person works from the phone", async () => {
    await phone.page.tap(".speak input");
    await phone.page.keyboard.type("on my phone, can't talk");
    await phone.page.keyboard.press("Enter");
    await until(async () => (await laptop.page.locator('.bubbles[data-from="b"] .bubble').count()) === 1, "bubble on the laptop");
  });

  test("the laptop can follow where the phone is looking", async () => {
    await swipe({ x: 300, y: 620 }, { x: 100, y: 620 });
    const phoneSession = (await state(phone.page)).session;
    await laptop.page.locator('[data-thing="tile-b"] button.tile-name').dispatchEvent("click"); // (the sticker may be lying over it)
    assert.equal((await state(laptop.page)).following, phoneSession);
    await fingers("touchStart", [{ x: 170, y: 400 }, { x: 220, y: 400 }]);
    for (let i = 1; i <= 6; i++) await fingers("touchMove", [{ x: 170 - i * 14, y: 400 }, { x: 220 + i * 14, y: 400 }]);
    await fingers("touchEnd", []);
    const pv = (await state(phone.page)).view;
    await until(async () => {
      const lv = (await state(laptop.page)).view;
      return Math.abs(lv.cx - pv.cx) < 2 && Math.abs(lv.cy - pv.cy) < 2 && lv.zoom > (await state(laptop.page)).fit * 1.2;
    }, "the laptop is looking at the same spot, closer in");
    // moving the laptop's own view lets go
    await laptop.page.mouse.move(640, 600);
    await laptop.page.mouse.wheel(0, 40);
    assert.equal((await state(laptop.page)).following, null);
    assert.deepEqual(phone.errors, []);
    assert.deepEqual(laptop.errors, []);
  });
});

describe("in Safari's engine", () => {
  test("the room loads, things can be added, and chess works across browsers", async () => {
    const mac = await enter(safari, links.a);
    const other = await enter(chrome, links.b);
    await wait(2800); // (for the picture: let the room finish coming up)
    await mac.page.screenshot({ path: join(shots, "safari-room.png") });
    await mac.page.click(".drawer-btn");
    await mac.page.click('.pull:has-text("note")');
    await mac.page.locator(".note textarea").pressSequentially("from safari");
    await until(async () => (await objects(other.page)).find((o) => o.props.text === "from safari"), "Safari's note in Chrome");
    await mac.page.keyboard.press("Escape");

    await mac.page.click(".drawer-btn");
    await mac.page.click('.pull:has-text("chess")');
    const board = (page) => page.frameLocator('iframe[title="Chess"]');
    await board(mac.page).locator('[data-sq="d2"]').click({ timeout: 10000 });
    await board(mac.page).locator('[data-sq="d4"]').click();
    await until(async () => (await board(other.page).locator('[data-sq="d4"] .piece.w').count()) === 1, "Safari's move in Chrome");
    await board(other.page).locator('[data-sq="d7"]').click();
    await board(other.page).locator('[data-sq="d5"]').click();
    await until(async () => (await board(mac.page).locator('[data-sq="d5"] .piece.b').count()) === 1, "Chrome's reply in Safari");
    await wait(1500); // (for the picture: let the board finish landing)
    await mac.page.screenshot({ path: join(shots, "safari-chess.png") });
    assert.deepEqual(mac.errors, []);
    await mac.context.close();
    await other.context.close();
  });
});

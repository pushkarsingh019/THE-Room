// What hangs on the wall is made of pictures; these are the things about it that a picture does not show.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, landed, launch, objects, setUp, startServer, until } from "./helpers.mjs";

describe("on the wall", () => {
  let server, links, browser, a, b;
  before(async () => {
    server = await startServer();
    links = await setUp(server);
    browser = await launch();
    a = await enter(browser, links.a);
    b = await enter(browser, links.b);
    await until(async () => (await a.page.evaluate(() => window.__room().lit)) && (await a.page.locator(".lamp").count()) === 1, "the room, and the first lamp", 15000);
  });
  after(async () => {
    await browser?.close();
    await server?.stop({ wipe: true });
  });

  test("a lamp says which day it is for when the mouse rests on it, and what hangs over it is still there to take", async () => {
    // (it swings a little when it is hung)
    const under = () =>
      a.page.evaluate(() => {
        const r = document.querySelector(".lamp i").getBoundingClientRect();
        return document.elementFromPoint(r.x + r.width / 2, r.y + r.height * 0.6)?.closest(".lamp")?.title ?? null;
      });
    const year = String(new Date().getFullYear());
    await until(async () => (await under())?.includes(year), "the day the lamp was hung for");
    const window_ = await a.page.evaluate(() => {
      const r = document.querySelector('[data-thing="tile-a"]').getBoundingClientRect();
      return document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 3)?.closest(".thing")?.dataset.thing;
    });
    assert.equal(window_, "tile-a");
  });

  test("an emoji is cut out of vinyl on each device, and the light falls on it in its own shape", async () => {
    // (the note that is there from the first day would be behind it)
    await a.page.evaluate(() => window.__pick("welcome"));
    await a.page.keyboard.press("Backspace");
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("sticker")');
    await until(async () => (await a.page.locator(".emoji-row img").count()) === 12, "the twelve small ones come up one after another");
    await a.page.click('.emoji-row button[aria-label="🍵"]');
    for (const { page } of [a, b]) {
      const img = page.locator('.sticker.vinyl[alt="🍵"]');
      await img.waitFor();
      assert.ok(await until(() => img.evaluate((i) => i.complete && i.naturalWidth), "its picture"), "it has a picture");
    }
    const o = await until(async () => (await objects(a.page)).find((x) => x.type === "sticker"), "the sticker");
    await landed(a.page);
    const light = () =>
      a.page.evaluate(({ x, y, w, h }) => {
        const c = document.querySelector("canvas.things-light");
        const m = new DOMMatrix(c.style.transform).inverse();
        const at = (px, py) => {
          const p = m.transformPoint(new DOMPoint(px, py));
          return c.getContext("2d").getImageData(p.x, p.y, 1, 1).data[3];
        };
        return { middle: at(x + w / 2, y + h / 2), corner: at(x + 2, y + 2), lost: c.getContext("2d").isContextLost?.(), t: c.style.transform, n: window.__room().fresh };
      }, o);
    let l; await until(async () => (l = await light()).middle > 250, "the light on it", 20000).catch((e) => { throw new Error(e.message + JSON.stringify([l, o])); });
    assert.equal((await light()).corner, 0, "and none on the wall beside it");
    await a.page.keyboard.press("Escape");
  });

  test("a note that is too small for its words ends with a whole line", async () => {
    await a.page.evaluate(() => {
      const dt = new DataTransfer();
      dt.setData("text/plain", Array.from({ length: 40 }, (_, i) => `line ${i}`).join("\n"));
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const text = b.page.locator(".note-text", { hasText: "line 3" });
    await text.waitFor();
    const { lines, over } = await text.evaluate((e) => ({ lines: e.clientHeight / parseFloat(getComputedStyle(e).lineHeight), over: e.scrollHeight > e.clientHeight }));
    assert.ok(over, "there is more than fits");
    assert.ok(lines > 1 && Math.abs(lines - Math.round(lines)) < 0.05, `${lines} lines`);
  });

  test("a pawn is promoted from the keyboard, and the keyboard is on the board again afterwards", async () => {
    await a.page.click(".drawer-btn");
    const pull = a.page.locator('.pull:has-text("chess")');
    if (await pull.count()) await pull.click();
    const [white, black] = [a, b].map((p) => p.page.frameLocator('iframe[title="Chess"]'));
    const press = async (board, sq) => {
      const cell = board.locator(`[data-sq="${sq}"]`);
      await cell.focus();
      await cell.press("Enter");
    };
    const play = async (board, from, to) => {
      const piece = await until(async () => /, (.*)/.exec(await board.locator(`[data-sq="${from}"].own`).getAttribute("aria-label", { timeout: 1000 }))?.[1], `whose move it is, at ${from}`, 10000);
      await press(board, from);
      await press(board, to);
      for (const b of [white, black]) await until(async () => (await b.locator(`[data-sq="${to}"]`).getAttribute("aria-label")) === `${to}, ${piece}`, `${piece} on ${to}`);
    };
    for (const [w, bl] of [["h2 h4", "g7 g5"], ["h4 g5", "h7 h6"], ["g5 h6", "g8 f6"], ["h6 h7", "f6 g8"]]) {
      await play(white, ...w.split(" "));
      await play(black, ...bl.split(" "));
    }
    const focused = () => white.locator(":focus").evaluate((e) => e.dataset.sq ?? e.dataset.promo);
    await press(white, "h7");
    // with the arrows: up and to the left
    await white.locator('[data-sq="h7"]').press("ArrowUp");
    await white.locator('[data-sq="h8"]').press("ArrowLeft");
    assert.equal(await focused(), "g8");
    await white.locator('[data-sq="g8"]').press("Enter");
    assert.equal(await focused(), "q", "it is asked what the pawn becomes");
    await white.locator('[data-promo="q"]').press("Escape");
    assert.equal(await white.locator("#promo").isHidden(), true);
    assert.equal(await focused(), "g8", "thought better of it");
    await press(white, "h7");
    await press(white, "g8");
    await white.locator('[data-promo="n"]').press("Enter");
    await until(async () => (await black.locator('[data-sq="g8"]').getAttribute("aria-label")) === "g8, white knight", "the pawn has become a knight");
    assert.equal(await focused(), "g8");
  });

  test("nothing went wrong in either browser", () => assert.deepEqual([...a.errors, ...b.errors], []));
});

test("pictures of the wall that did not come are fetched when the line is back", async () => {
  const server = await startServer();
  const links = await setUp(server);
  const browser = await launch();
  try {
    let gone = true;
    const came = new Set();
    const { page } = await enter(browser, links.a, {
      prepare: async (context) => {
        await context.route("**/wall/**", (r) => (gone ? r.abort() : r.continue()));
        context.on("response", (r) => r.ok() && came.add(new URL(r.url()).pathname));
      },
    });
    await until(() => page.evaluate(() => window.__room().lit), "the room itself", 15000);
    assert.ok(![...came].some((p) => p.startsWith("/wall/")), "none of them yet");
    gone = false;
    for (const name of ["window/frame", "window/glass-day"]) await until(() => came.has(`/wall/${name}.webp`), `${name} after all`, 12000);
    await until(async () => (await page.locator('link[rel="stylesheet"][href*="app.css"]').count()) === 1, "one stylesheet again");
    // and what is on the screen is dressed as it was
    assert.match(await page.locator(".tile-frame").first().evaluate((e) => getComputedStyle(e).borderImageSource), /frame\.webp/);
  } finally {
    await browser.close();
    await server.stop({ wipe: true });
  }
});

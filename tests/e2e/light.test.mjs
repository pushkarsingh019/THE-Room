// What the room does by itself: its light, the lamp for each day together, and what glows when you come back.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { launch, objects, setUp, startServer, state, wait } from "./helpers.mjs";

let server, links, browser;

const until = async (fn, what, ms = 6000) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = String(e);
    }
    await wait(80);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};

/** One person's device, somewhere in the world. */
async function device(link, timezoneId) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, timezoneId });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  const open = async () => {
    await page.goto(link);
    await page.waitForFunction(() => window.__room?.().phase === "in");
    await page.waitForSelector(".thing-tile");
  };
  await open();
  return { page, context, errors, open, leave: () => page.goto("about:blank") };
}
const paste = (page, text) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
const clockIn = (tz) => {
  const p = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(new Date());
  const h = Number(p.find((x) => x.type === "hour").value);
  const m = Number(p.find((x) => x.type === "minute").value);
  return h * 60 + m;
};
const minutes = (text) => {
  const [, h, m, ap] = text.match(/(\d+):(\d+) (am|pm)/);
  return ((Number(h) % 12) + (ap === "pm" ? 12 : 0)) * 60 + Number(m);
};

before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("the light", () => {
  let ana, ben;

  test("alone on the first day, the room shows no hour and has no lamps yet", async () => {
    ana = await device(links.a, "Australia/Perth");
    await wait(300);
    assert.equal(await ana.page.locator(".hour").count(), 0, "nothing is known about the other person's hour yet");
    assert.equal(await ana.page.locator(".lamp").count(), 0);
    await until(async () => (await state(ana.page)).lit, "the room has been painted and the lights are up");
    const wall = await ana.page.evaluate(async () => {
      // the painted room itself: something is there, and it is not one flat colour
      const c = document.querySelector("canvas.room-picture");
      const k = document.createElement("canvas");
      k.width = k.height = 32;
      const g = k.getContext("2d");
      let levels = 0;
      // (a painted frame can only be read back in the moment it is painted, so look until one is caught)
      for (let i = 0; i < 90 && levels <= 40; i++) {
        window.dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: 300 + i, clientY: 300 }));
        await new Promise((r) => requestAnimationFrame(r));
        g.drawImage(c, 0, 0, 32, 32);
        levels = new Set([...g.getImageData(0, 0, 32, 32).data].filter((_, i) => i % 4 === 0)).size;
      }
      return levels;
    });
    assert.ok(wall > 40, `the painted room has light and shade in it (${wall} levels)`);
  });

  test("the first time both are in, one lamp is lit on both screens", async () => {
    ben = await device(links.b, "America/Toronto");
    await until(async () => (await ana.page.locator(".lamp").count()) === 1 && (await ben.page.locator(".lamp").count()) === 1, "one lamp on each screen");
    assert.deepEqual((await state(ana.page)).doc.together.length, 1);
  });

  test("each side of the room is in that person's hour, and says what time it is there", async () => {
    await until(async () => (await ana.page.locator(".hour").count()) === 2, "both hours on Ana's wall");
    const hers = await ana.page.textContent(".hour-a");
    const his = await ana.page.textContent(".hour-b");
    assert.match(hers, /here$/);
    assert.match(his, /where Ben is$/);
    assert.ok(Math.abs(minutes(hers) - clockIn("Australia/Perth")) <= 1, `Ana's clock: ${hers}`);
    assert.ok(Math.abs(minutes(his) - clockIn("America/Toronto")) <= 1, `Ben's clock: ${his}`);
    // Ben sees the same wall, worded from his side
    assert.match(await ben.page.textContent(".hour-b"), /here$/);
    assert.match(await ben.page.textContent(".hour-a"), /where Ana is$/);
    // and out of each window is that person's own sky: the two are not the same picture
    const sky = (side) => ana.page.$eval(`[data-thing="tile-${side}"] .tile-sky`, (c) => [...c.getContext("2d").getImageData(256, 40, 1, 1).data].slice(0, 3));
    const [a, b] = [await sky("a"), await sky("b")];
    assert.ok(Math.hypot(...a.map((v, i) => v - b[i])) > 12, `two different skies: ${a} and ${b}`);
  });

  test("his hour is still shown after he has gone, but nothing says when he was here", async () => {
    await ben.leave();
    await until(async () => (await ana.page.locator(".tile.away").count()) === 1, "Ben has left");
    await ana.open();
    assert.match(await ana.page.textContent(".hour-b"), /where Ben is$/);
    assert.equal(await ana.page.locator(".lamp").count(), 1, "the lamp stays lit");
    const page = await ana.page.evaluate(() => document.body.innerText.toLowerCase());
    for (const word of ["last seen", "was here", "ago", "online", "offline"]) assert.ok(!page.includes(word), `the room says "${word}"`);
    // and his people record carries only his name, colour and zone
    assert.deepEqual(Object.keys((await state(ana.page)).people.b).sort(), ["color", "id", "name", "tz"]);
  });

  test("coming in again the same day lights nothing more", async () => {
    await ben.open();
    await wait(500);
    assert.equal(await ana.page.locator(".lamp").count(), 1);
    assert.equal((await state(ben.page)).doc.together.length, 1);
  });

  test("something left while you were out glows until you look at it", async () => {
    await ana.leave(); // Ana goes out
    await wait(300);
    await paste(ben.page, "goodnight, sleep well");
    const left = await until(async () => (await objects(ben.page)).find((o) => o.type === "note" && o.props.text.startsWith("goodnight")), "Ben's note");
    await ben.page.mouse.click(40, 40);
    assert.equal(await ben.page.locator(".thing.fresh").count(), 0, "it does not glow for the person who left it");
    await ana.open(); // and comes back
    await until(async () => (await ana.page.locator(`[data-thing="${left.id}"].fresh`).count()) === 1, "the note glows for Ana");
    assert.equal(await ana.page.locator(".thing.fresh").count(), 1, "only the new thing glows");
    assert.equal(await ana.page.textContent(".fresh-tag"), "from Ben");
    const box = await ana.page.locator(`[data-thing="${left.id}"]`).boundingBox();
    await ana.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await until(async () => (await ana.page.locator(".thing.fresh").count()) === 0, "it stops glowing once she has looked");
    // what is added while she is watching never glows
    await paste(ben.page, "still up?");
    await until(async () => (await objects(ana.page)).some((o) => o.props.text === "still up?"), "the second note");
    await wait(300);
    assert.equal(await ana.page.locator(".thing.fresh").count(), 0);
  });

  test("a film takes the middle of the wall, and the chess board steps aside without covering a face", async () => {
    await ana.page.mouse.click(40, 40);
    await ana.page.click(".drawer-btn");
    await ana.page.click('.pull:has-text("chess")');
    const chess = await until(async () => (await objects(ben.page)).find((o) => o.props.activity === "chess"), "chess for both");
    await ana.page.mouse.click(40, 40);
    await paste(ana.page, "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    const film = await until(async () => (await objects(ben.page)).find((o) => o.props.activity === "video"), "the film for both");
    assert.ok(Math.abs(film.x + film.w / 2 - 800) < 1, "the film is in the middle");
    const overlap = (p, q) => Math.max(0, Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x)) * Math.max(0, Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y));
    const moved = await until(async () => {
      const c = (await objects(ben.page)).find((o) => o.id === chess.id);
      return c.x !== chess.x || c.y !== chess.y ? c : null;
    }, "the board moves aside on Ben's screen too");
    assert.equal(overlap(moved, film), 0, "nothing of the board is under the film");
    assert.ok(moved.w < chess.w && moved.w >= chess.w / 2, "it got smaller to fit, but not tiny");
    assert.ok(Math.abs(moved.w / moved.h - chess.w / chess.h) < 0.01, "and kept its shape");
    assert.ok(moved.y + moved.h <= 800 + 72, "it rests on the table, not off the bottom of the room");
    for (const tile of (await objects(ben.page)).filter((o) => o.type === "tile")) {
      assert.equal(overlap(moved, tile), 0, "no face is covered");
      assert.equal(overlap(film, tile), 0, "the film covers no face");
      assert.equal(overlap(moved, { ...tile, y: tile.y - 74, h: tile.h + 114 }), 0, "nor the frame, nor the name and the hour above it");
      assert.deepEqual([tile.w, tile.h], [340, 255], "faces keep their size");
    }
    // the smaller board still shows the whole game
    const board = ben.page.frameLocator(`[data-thing="${chess.id}"] iframe`).locator(".sq");
    assert.equal(await board.count(), 64);
    // one undo puts the board back where it was, at the size it was
    await ana.page.keyboard.press("ControlOrMeta+z");
    const same = (c) => c.x === chess.x && c.y === chess.y && c.w === chess.w && c.h === chess.h;
    await until(async () => same((await objects(ben.page)).find((o) => o.id === chess.id)), "undo puts the board back");

    // the second film of an evening: the same screen comes back out of the box, and the board steps aside again
    const filmEl = ana.page.locator(`[data-thing="${film.id}"]`);
    await ana.page.evaluate((id) => window.__pick(id), film.id);
    await ana.page.keyboard.press("Backspace");
    await until(async () => (await objects(ben.page)).find((o) => o.id === film.id).boxed, "the film is put away");
    assert.ok(same((await objects(ben.page)).find((o) => o.id === chess.id)), "putting the film away moves nothing");
    await ana.page.mouse.click(40, 40);
    await paste(ana.page, "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    const again = await until(async () => {
      const all = await objects(ben.page);
      const c = all.find((o) => o.id === chess.id);
      return !all.find((o) => o.id === film.id).boxed && !same(c) ? c : null;
    }, "the film comes back and the board steps aside again");
    assert.equal(overlap(again, film), 0, "the board is clear of the film the second time too");
    assert.equal(await filmEl.count(), 1);
  });

  test("two people in the same zone see no clocks, only the light", async () => {
    await ben.context.close();
    ben = await device(links.b, "Australia/Perth");
    // a page that is only open says nothing: it may be a computer left on at home
    await wait(400);
    assert.equal((await state(ana.page)).people.b.tz, "America/Toronto");
    await ben.page.mouse.click(40, 40); // but now he is using it
    await until(async () => (await state(ana.page)).people.b.tz === "Australia/Perth", "Ana's screen learns Ben is in her zone now");
    for (const p of [ana, ben]) await until(async () => (await p.page.locator(".hour").count()) === 0, "no clocks");
  });

  test("nothing went wrong along the way", async () => {
    const real = (e) => !/youtube|ytimg|doubleclick|googlevideo|play\.google|ERR_BLOCKED|net::ERR|Permissions policy|permissions policy/i.test(e);
    assert.deepEqual(ana.errors.filter(real), []);
    assert.deepEqual(ben.errors.filter(real), []);
  });
});

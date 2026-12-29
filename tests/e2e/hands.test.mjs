// Small things that get in the way: words hidden behind a board, a keyboard that has gone missing, a letter cut short.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, launch, objects, setUp, startServer, state, wait } from "./helpers.mjs";

let server, links, browser, a, b;
const until = async (fn, what, ms = 8000) => {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    last = await fn().catch((e) => String(e));
    if (last === true || (last && typeof last === "object")) return last;
    await wait(60);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${JSON.stringify(last)})`);
};
const paste = (page, text) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
const emptyWall = (d) => d.page.mouse.move(640, 30);

before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  a = await enter(browser, links.a);
  b = await enter(browser, links.b);
  await a.page.click(".drawer-btn");
  await a.page.click('.pull:has-text("chess")');
  await until(async () => (await objects(b.page)).some((o) => o.props.activity === "chess"), "chess for both");
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("typed words", () => {
  test("lie on top of whatever hangs under the face", async () => {
    const chess = (await objects(a.page)).find((o) => o.props.activity === "chess");
    await a.page.evaluate((id) => window.__arrange(id, 1100, 470), chess.id); // right under Ben's window
    await b.page.fill(".speak input", "pause a sec, someone is at the door");
    await b.page.keyboard.press("Enter");
    await a.page.waitForSelector('.bubbles[data-from="b"] .bubble');
    await wait(400);
    const seen = await a.page.evaluate(() => {
      const r = document.querySelector('.bubbles[data-from="b"] .bubble span').getBoundingClientRect();
      const spots = [0.05, 0.3, 0.5, 0.7, 0.95].map((k) => document.elementFromPoint(r.left + r.width * k, r.top + r.height / 2));
      return spots.filter((e) => e?.closest(".bubble")).length;
    });
    assert.equal(seen, 5, "every part of the words can be seen");
  });
});

describe("the keyboard", () => {
  test("comes back to the room after a move on the board", async () => {
    await emptyWall(a);
    await a.page.frameLocator('iframe[title="Chess"]').locator('[data-sq="e2"]').click();
    assert.equal(await a.page.evaluate(() => document.activeElement.tagName), "IFRAME");
    await emptyWall(a);
    await a.page.keyboard.type("ok mom");
    assert.equal(await a.page.inputValue(".speak input"), "ok mom");
    await a.page.fill(".speak input", "");
    await a.page.evaluate(() => document.activeElement.blur());
  });

  test("the space bar presses the button it is on, and does not start a sentence", async () => {
    await a.page.focus(".drawer-btn");
    await a.page.keyboard.press("Space");
    await a.page.waitForSelector(".panel-drawer");
    assert.equal(await a.page.inputValue(".speak input"), "");
    // and opening the drawer from the keyboard puts you in it
    assert.equal(await a.page.evaluate(() => !!document.activeElement.closest(".panel")), true);
    await a.page.keyboard.press("Escape");
    await until(async () => (await a.page.locator(".panel").count()) === 0, "the drawer is shut");
    assert.equal(await a.page.evaluate(() => document.activeElement.className.includes("drawer-btn")), true, "and closing it puts you back");
    await a.page.evaluate(() => document.activeElement.blur());
  });
});

describe("two fingers on a trackpad over a board", () => {
  // Chrome, Edge and Firefox tell of a pinch as a wheel with Control held. Safari on a Mac has events of its own for it,
  // which nothing but a real trackpad can make: here they are made by hand, with the same names and numbers.
  const asChrome = async (d, name) => {
    const box = await d.page.locator(`iframe[title="${name}"]`).boundingBox();
    await d.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await d.page.keyboard.down("Control");
    for (let i = 0; i < 5; i++) await d.page.mouse.wheel(0, -20);
    await d.page.keyboard.up("Control");
  };
  const asSafari = async (d, name) => {
    const frame = d.page.frames().find((f) => f.url().includes(`/${name.toLowerCase()}/`));
    const kept = await frame.evaluate(() => {
      const on = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      const tell = (type, scale) => !on.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), { scale, clientX: innerWidth / 2, clientY: innerHeight / 2 }));
      return [tell("gesturestart", 1), ...[1.2, 1.6, 2.2].map((scale) => tell("gesturechange", scale))];
    });
    assert.ok(kept.every(Boolean), "Safari is told not to blow up the page itself");
  };
  for (const [kind, pinch] of [["chrome", asChrome], ["webkit", asSafari]])
    test(`bring the room closer, not the whole page; over a map, the map (${kind})`, async () => {
      const other = kind === "chrome" ? null : await launch(kind);
      const d = other ? await enter(other, links.a) : a;
      await d.context.route(/openstreetmap\.org/, (r) => r.abort());
      const zoom = async () => (await state(d.page)).view.zoom;
      for (const name of ["Chess", "Draw", "Map"]) {
        if (!(await objects(d.page)).some((o) => o.props.activity === name.toLowerCase() && !o.boxed)) {
          await d.page.click(".drawer-btn");
          await d.page.click(`.pull:has-text("${name.toLowerCase()}")`);
        }
        const frame = await until(async () => !!d.page.frames().find((f) => f.url().includes(`/${name.toLowerCase()}/`)), name);
        assert.ok(frame);
        await d.page.evaluate(() => window.__pick(null));
        await wait(1500);
        await emptyWall(d);
        // the one this is about, in front of the others
        await d.page.evaluate((n) => {
          const o = Object.values(window.__room().doc.objects).find((o) => o.props.activity === n && !o.boxed);
          for (const x of Object.values(window.__room().doc.objects)) if (x.type === "activity") window.__arrange(x.id, x.id === o.id ? 480 : 5000, 90);
        }, name.toLowerCase());
        await wait(500);
        const before = await zoom();
        const map = async () => (await objects(d.page)).find((o) => o.props.activity === "map" && !o.boxed)?.props.state.view;
        const view = await map();
        await pinch(d, name);
        if (name === "Map") {
          await until(async () => { const now = await map(); return !!now && JSON.stringify(now) !== JSON.stringify(view); }, "the map comes closer");
          assert.equal(await zoom(), before, "and the room stays where it is");
        } else await until(async () => (await zoom()) > before * 1.5, `closer, over ${name}`);
        assert.equal(await d.page.evaluate(() => window.visualViewport.scale), 1);
        if (name !== "Map") await d.page.click('button[aria-label="see the whole room"]');
        await wait(300);
      }
      // the wall as it was: the drawing board and the map in the box, the chess board in the middle
      for (const name of ["draw", "map"]) {
        await d.page.evaluate((n) => {
          document.activeElement?.blur();
          window.__pick(Object.values(window.__room().doc.objects).find((o) => o.props.activity === n && !o.boxed).id);
        }, name);
        await d.page.keyboard.press("Backspace");
      }
      await d.page.evaluate(() => window.__arrange(Object.values(window.__room().doc.objects).find((o) => o.props.activity === "chess").id, 480, 90));
      await until(async () => (await objects(b.page)).filter((o) => o.type === "activity" && !o.boxed).length === 1, "put away, for both");
      await other?.close();
    });
});

describe("a voice, with the camera off", () => {
  test("moves the flame in that person's window, for both, and only while they speak", async () => {
    // (Chrome's pretend microphone gives a short beep every second)
    const flame = (d, who) => d.page.evaluate((w) => Number(document.documentElement.style.getPropertyValue(`--voice-${w}`) || 0), who);
    assert.equal(await flame(a, "b"), 0);
    await b.page.click('.tile.mine button[aria-label="turn microphone on"]');
    for (const d of [a, b]) {
      let [high, low] = [0, 1];
      for (let i = 0; i < 60; i++) {
        const v = await flame(d, "b");
        high = Math.max(high, v);
        if (high > 0.2) low = Math.min(low, v);
        await wait(60);
      }
      assert.ok(high > 0.2 && low < high * 0.7, `it rises and settles again (${high}, ${low})`);
      assert.equal(await flame(d, "a"), 0, "Ana, who says nothing, has a still flame");
    }
    await b.page.click('.tile.mine button[aria-label="turn microphone off"]');
    await until(async () => (await flame(a, "b")) === 0, "still again");
  });
});

describe("a long letter", () => {
  test("can be opened and read to its end by either of them", async () => {
    const letter = Array.from({ length: 60 }, (_, i) => `line ${i + 1} of a long letter to you`).join("\n") + "\nyours, always";
    await a.page.mouse.click(640, 30);
    await paste(a.page, letter);
    const note = await until(async () => (await objects(b.page)).find((o) => o.type === "note" && o.props.text.includes("yours, always")), "the letter for Ben");
    await b.page.evaluate((id) => window.__pick(id), note.id);
    await b.page.click('.toolbar button[aria-label="look closer"]');
    const big = b.page.locator(".lightbox .note.big");
    await big.waitFor();
    assert.match(await big.textContent(), /yours, always$/);
    const fits = await big.evaluate((e) => ({ scrolls: e.scrollHeight > e.clientHeight, inside: e.getBoundingClientRect().bottom <= innerHeight }));
    assert.deepEqual(fits, { scrolls: true, inside: true }, "it scrolls, inside the screen");
    await b.page.keyboard.press("Escape");
    await until(async () => (await state(b.page)).focus === null, "and closes again");
  });
});

test("neither browser logged an error", () => {
  // (the browser will not run the drawing editor's "unload" clean-up in a frame, and says so)
  assert.deepEqual([...a.errors, ...b.errors].filter((e) => !/WebSocket|Failed to load resource|unload is not allowed/.test(e)), []);
});

// Where slips hang and what they never do, and which keys belong to the words: two people, and a pretend helper.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { dyingLine, enter, launch, objects, setUp, startServer, state, until, wait } from "./helpers.mjs";
import { pretendHelper, putKeyIn } from "./pretend.mjs";
import { askAt, boxes, clean, covered, letGo, onScreen, press, says, slip, still } from "./asking.mjs";

let server, links, browser, helper, a, b;
const LONG = "could we have something soft and green here, because the evenings are long and i keep looking at that empty bit of wall when you talk";
const SAID = "a plant does not fit there, so it is a green note for now, until there is something better.";

before(async () => {
  helper = await pretendHelper();
  server = await startServer({ env: { ...helper.env, ROOM_ASK_PATIENCE: "3" } });
  links = await setUp(server);
  await putKeyIn(server, links.a);
  browser = await launch();
  [a, b] = await Promise.all([enter(browser, links.a, { query: "?decorate" }), enter(browser, links.b, { query: "?decorate" })]);
  await until(async () => (await state(a.page)).helper && (await state(b.page)).helper, "both know there is a helper");
});
beforeEach(() => clean(a));
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
  await helper?.stop();
});

const thing = async (d, id) => (await objects(d.page)).find((o) => o.id === id);
/** By hand, exactly: a thing is put somewhere. */
const put = (d, id, x, y) => d.page.evaluate(([id, x, y]) => window.__arrange(id, x, y), [id, x, y]);
/** With the mouse: that far to the right. Gives back where it is then. (Only this is a step that can be taken back.) */
const carry = async (d, id, by) => {
  const o = await thing(d, id);
  const [x, y] = await onScreen(d.page, o.x + o.w / 2, o.y + o.h * 0.7);
  await still();
  await d.page.mouse.move(x, y);
  await d.page.mouse.down();
  await d.page.mouse.move(x + by, y, { steps: 6 });
  await d.page.mouse.up();
  await letGo(d);
  const to = (await thing(d, id)).x;
  assert.ok(Math.abs(to - o.x) > 20, "it was carried");
  await isAt(to, id, "for both of them");
  return to;
};
const isAt = (x, id, what) => until(async () => Math.abs((await thing(a, id)).x - x) < 0.6 && Math.abs((await thing(b, id)).x - x) < 0.6, what);
/** A note of their own, hung there by hand. */
const hangNote = async (d, words, x, y) => {
  await letGo(d);
  await d.page.evaluate((words) => {
    const t = new DataTransfer();
    t.setData("text/plain", words);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: t }));
  }, words);
  const { id } = await until(async () => (await objects(d.page)).find((o) => o.props.text === words), "the note hangs");
  await put(d, id, x, y);
  await letGo(d);
  await until(async () => Math.abs((await thing(a, id))?.x - x) < 1 && Math.abs((await thing(b, id))?.x - x) < 1, "for both");
  return id;
};

describe("your own camera and microphone", () => {
  const SWITCHES = ".tile.mine .tile-controls";
  /** Both switches can be seen and pressed, and no paper lies over any part of them. */
  const free = async (d, when) => {
    await still();
    const [controls] = await boxes(d, SWITCHES);
    for (const p of await boxes(d, ".ask-paper")) assert.equal(covered(p, controls), 0, `${when}: a slip lies over the switches`);
    const hidden = await d.page.evaluate((s) => [...document.querySelectorAll(`${s} button`)].filter((e) => {
      const r = e.getBoundingClientRect();
      return !e.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
    }).map((e) => e.ariaLabel), SWITCHES);
    assert.deepEqual(hidden, [], `${when}: something is in front of a switch`);
  };
  /** The spots around one's own window from which a slip would hang right over its switches. */
  const around = async (d, who) => {
    const w = await thing(d, `tile-${who}`);
    return [[0.75, -0.1], [0.8, 0.35], [0.7, 0.66], [0.3, 0.8]].map(([x, y]) => [w.x + w.w * x, w.y + w.h * y]);
  };
  const off = async (d, when) => {
    const s = await state(d.page);
    assert.deepEqual([s.cam, s.camPending, s.mic, s.micPending], [false, false, false, false], when);
  };

  test("no slip hangs over the switches, wherever it is pinned, and neither does the one being written", async () => {
    helper.will({ say: SAID });
    for (const [x, y] of await around(a, "a")) {
      await still();
      await press(a, x, y);
      await free(a, "pressed");
      await a.page.keyboard.type(LONG);
      await free(a, "written");
      await a.page.keyboard.press("Enter");
      await says(a, LONG, SAID.slice(0, 20));
      await free(a, "answered");
      await off(a, "nothing was switched on by it");
      await clean(a);
    }
  });

  test("nor when there is a third switch, nor when the window is moved under a slip by the other one", async () => {
    helper.will({ say: SAID });
    const w = await thing(a, "tile-a");
    await a.page.click('.tile.mine .tile-controls [aria-label="turn camera on"]');
    try {
      await a.page.waitForSelector(".tile.mine .tile-controls button:nth-child(3)");
      assert.equal(await a.page.locator(".tile.mine .tile-controls button").count(), 3);
      for (const [x, y] of (await around(a, "a")).slice(1)) {
        await still();
        await askAt(a, x, y, LONG);
        await says(a, LONG, SAID.slice(0, 20));
        await free(a, "with three");
        // (one fewer, and one more, while it hangs there)
        await a.page.click('.tile.mine .tile-controls [aria-label="turn camera off"]');
        await until(async () => (await a.page.locator(".tile.mine .tile-controls button").count()) === 2, "two switches");
        await free(a, "with two again");
        await a.page.click('.tile.mine .tile-controls [aria-label="turn camera on"]');
        await a.page.waitForSelector(".tile.mine .tile-controls button:nth-child(3)");
        await free(a, "with a third that came later");
        await clean(a);
      }
    } finally {
      await a.page.click('.tile.mine .tile-controls [aria-label="turn camera off"]').catch(() => {});
    }
    await askAt(a, 760, 560, LONG);
    await says(a, LONG, SAID.slice(0, 20));
    await still();
    const [paper] = await boxes(a, "[data-ask] .ask-paper");
    const [controls] = await boxes(a, SWITCHES);
    const { zoom } = (await state(a.page)).view;
    await put(b, "tile-a", w.x + (paper.left + paper.width / 2 - controls.left - controls.width / 2) / zoom, w.y + (paper.top + paper.height / 2 - controls.top - controls.height / 2) / zoom);
    await until(async () => Math.abs((await thing(a, "tile-a")).x - w.x) > 20, "the window is moved");
    await free(a, "the window came to the slip");
    await put(b, "tile-a", w.x, w.y);
    await until(async () => Math.abs((await thing(a, "tile-a")).x - w.x) < 1, "and back");
  });

  test("nor when the room is moved along or brought nearer under the one being written, on a phone, with less motion, or loaded anew", async () => {
    /** How many points of the switches the paper of the draft lies over, where a press would go through it. */
    const under = (d) => d.page.evaluate(() => {
      const p = document.querySelector(".ask.draft .ask-paper").getBoundingClientRect();
      let n = 0;
      for (const b of document.querySelectorAll(".tile.mine .tile-controls button")) {
        const r = b.getBoundingClientRect();
        for (let i = 1; i < 10; i++) for (let j = 1; j < 10; j++) {
          const [x, y] = [r.x + (r.width * i) / 10, r.y + (r.height * j) / 10];
          if (x > p.left && x < p.right && y > p.top && y < p.bottom) n += 1;
        }
      }
      return n;
    });
    const w = await thing(a, "tile-a");
    const phone = await enter(browser, links.a, { query: "?decorate", viewport: { width: 390, height: 780 }, touch: true });
    try {
      // she presses the wall beside her window, writes, and slides the room along to look at her window
      const cdp = await phone.context.newCDPSession(phone.page);
      const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === null ? [] : [{ x, y: 90, id: 0 }] });
      const swipe = async (by) => {
        await touch("touchStart", 195);
        for (let i = 1; i <= 8; i++) await touch("touchMove", 195 + (by * i) / 8);
        await touch("touchEnd", null);
        await still();
      };
      const pin = [w.x + w.w + 85, w.y + w.h * 0.9];
      for (let i = 0; i < 9; i++) {
        const by = Math.max(-150, Math.min(150, 40 - (await onScreen(phone.page, ...pin))[0]));
        if (Math.abs(by) < 12) break;
        await swipe(by);
      }
      await phone.page.touchscreen.tap(...(await onScreen(phone.page, ...pin)));
      await phone.page.locator(".ask-bar input").fill("a shelf here with a few books on it");
      const seen = [];
      for (let i = 0; i < 9; i++) {
        await swipe(40);
        seen.push(await under(phone));
      }
      assert.deepEqual(seen, seen.map(() => 0), "slid along on a phone");
    } finally {
      await phone.context.close();
    }

    const near = async (d, by) => {
      const [x, y] = await onScreen(d.page, w.x + w.w * 0.8, w.y + w.h * 0.9);
      await d.page.mouse.move(x, y);
      await d.page.keyboard.down("Control");
      await d.page.mouse.wheel(0, by);
      await d.page.keyboard.up("Control");
      await still();
    };
    const c = await enter(browser, links.a, { query: "?decorate" });
    try {
      await c.page.emulateMedia({ reducedMotion: "reduce" });
      const seen = [];
      for (const [x, y] of [[0.75, 0.62], [0.5, 0.75], [0.9, 0.7]]) {
        await press(c, w.x + w.w * x, w.y + w.h * y);
        await c.page.keyboard.type("something green and soft here");
        for (const by of [-60, -60, 60, 60, 60]) {
          await near(c, by);
          seen.push(await under(c));
        }
        await c.page.keyboard.press("Escape");
        await c.page.keyboard.press("Escape");
        await still();
      }
      assert.deepEqual(seen, seen.map(() => 0), "nearer and further with less motion");
      // the page loads itself again with words begun, and her window lands a moment later than the slip
      await c.page.emulateMedia({ reducedMotion: null });
      await near(c, -60);
      await near(c, -60);
      await press(c, w.x + w.w * 0.55, w.y + w.h * 0.86);
      await c.page.keyboard.type("something green and soft here");
      await still();
      /** how far the paper hangs from the switches, to a pixel */
      const gap = async () => {
        const [[p], [k]] = [await boxes(c, ".ask.draft .ask-paper"), await boxes(c, SWITCHES)];
        return Math.round(Math.max(p.top - k.bottom, k.top - p.bottom));
      };
      const was = await gap();
      assert.ok(was > 0, `clear of them before: ${was}`);
      await c.page.reload();
      await c.page.waitForSelector(".ask.draft", { state: "attached" });
      await until(async () => (await state(c.page)).phase === "in", "in again");
      await wait(2000);
      assert.equal(await under(c), 0, "loaded anew");
      assert.ok(Math.abs((await gap()) - was) <= 2, `as far from them as before: ${was}, now ${await gap()}`);
    } finally {
      await c.context.close();
    }
  });

  test("and if one ever did, a press on its paper would reach neither the camera nor the microphone", async () => {
    helper.will({ say: SAID });
    const phone = await enter(browser, links.a, { query: "?decorate", viewport: { width: 390, height: 780 }, touch: true });
    try {
      await askAt(a, 760, 560, "something soft");
      for (const d of [a, phone]) {
        await says(d, "something soft", SAID.slice(0, 20));
        await still();
        for (const name of ["turn camera on", "turn microphone on"]) {
          // the paper is held right over the switch, with a blank part of it
          const [x, y] = await d.page.evaluate((name) => {
            const r = document.querySelector(`.tile.mine .tile-controls [aria-label="${name}"]`).getBoundingClientRect();
            const p = document.querySelector("[data-ask] .ask-paper");
            Object.assign(p.style, { transition: "none", transform: "none", bottom: "auto", height: "300px", width: "200px" });
            const [at, to] = [[r.x + r.width / 2, r.y + r.height / 2], p.getBoundingClientRect()];
            const { left, top } = getComputedStyle(p);
            Object.assign(p.style, { left: `${parseFloat(left) + at[0] - to.left - 100}px`, top: `${parseFloat(top) + at[1] - to.top - 250}px` });
            return at;
          }, name);
          if (x < 0 || x > d.page.viewportSize().width) continue; // (on a phone one's own window is not always there to be seen)
          const under = await d.page.evaluate(([x, y]) => document.elementsFromPoint(x, y).map((e) => e.className || e.tagName), [x, y]);
          assert.equal(under[0], "ask-paper", `the paper is in front: ${under}`);
          const was = await state(d.page);
          if (d === phone) await d.page.touchscreen.tap(x, y);
          else await d.page.mouse.click(x, y);
          await wait(120);
          await off(d, `${name}, through the paper`);
          const is = await state(d.page);
          assert.deepEqual([is.selected, is.spot?.x], [was.selected, was.spot?.x], "nor anything else under it");
        }
      }
      // (and it was the right place: without the paper it is the switch that is pressed)
      await clean(a);
      await a.page.click('.tile.mine .tile-controls [aria-label="turn microphone on"]');
      await until(async () => (await state(a.page)).mic, "the microphone is on");
      await a.page.click('.tile.mine .tile-controls [aria-label="turn microphone off"]');
    } finally {
      await phone.context.close();
    }
  });
});

describe("what was asked for", () => {
  /** How much of a thing its own slip lies over, on this screen. */
  const hidden = async (d, words, id) => {
    const o = await thing(d, id);
    const [left, top] = await onScreen(d.page, o.x, o.y);
    const { zoom } = (await state(d.page)).view;
    const [w, h] = [o.w * zoom, o.h * zoom];
    const paper = await slip(d, words).locator(".ask-paper").evaluate((e) => e.getBoundingClientRect().toJSON());
    return covered(paper, { left, top, right: left + w, bottom: top + h, width: w, height: h });
  };

  test("can be seen: its own slip hangs beside it, for both, and folds up when its words are pressed", async () => {
    for (const [words, change] of [
      ["a lamp here, a small one", { do: "add", kind: "lamp", on: "table", u: 0.1, v: 0.6, size: 0.8, lit: true }],
      ["and a mug for the tea", { do: "add", kind: "mug", on: "table", u: -0.1, v: 0.6 }],
      ["a note that says hello", { do: "note", text: "hello", paper: 2, x: 760, y: 470 }],
    ]) {
      const was = new Set((await objects(a.page)).map((o) => o.id));
      // (where it will stand is not known before, so it is asked for once to see, and then again right there)
      helper.will({ changes: [change], say: "it is there now, a little to the left of the middle." });
      await letGo(a);
      await still();
      await askAt(a, 1000, 600, "to see where it goes");
      const first = await until(async () => (await objects(a.page)).find((o) => !was.has(o.id)), "it is there");
      await says(a, "to see where it goes", "done");
      await slip(a, "to see where it goes").getByText("undo").click();
      await until(async () => !(await thing(a, first.id)) || (await thing(a, first.id)).boxed, "and gone");
      await clean(a);
      await still();
      await askAt(a, first.x + first.w / 2, first.y + first.h * 0.3, words);
      for (const d of [a, b]) await says(d, words, "done");
      const [id] = (await state(a.page)).asks.at(-1).on;
      assert.ok(id && !was.has(id), "the slip knows what it brought");
      await still();
      for (const d of [a, b]) assert.equal(await hidden(d, words, id), 0, `${words}: nothing of it is under the slip`);
      // (nor on a screen as low as one is with the tray open, where there is often no room over it)
      await a.page.setViewportSize({ width: 1280, height: 600 });
      await still();
      const low = await hidden(a, words, id);
      await a.page.setViewportSize({ width: 1280, height: 800 });
      assert.equal(low, 0, `${words}: nor on a low screen`);
      await still();
      const own = slip(a, words);
      await own.locator(".ask-words").click();
      assert.equal(await own.evaluate((e) => e.classList.contains("small")), true, "its words fold it");
      assert.equal(await slip(b, words).evaluate((e) => e.classList.contains("small")), false, "only on this screen");
      await own.locator(".ask-words").click();
      assert.equal(await own.evaluate((e) => e.classList.contains("small")), false, "and open it again");
      await own.getByText("undo").click();
      await says(b, words, "as it was");
      assert.equal((await state(b.page)).asks.at(-1).on, undefined);
      await clean(a);
    }
  });

  test("a slip makes room for the buttons of what is taken in hand, and is folded once it is done with", async () => {
    helper.will({ say: SAID });
    const id = await hangNote(a, "take me in hand", 640, 420);
    const o = await thing(a, id);
    await a.page.evaluate((id) => window.__pick(id), id);
    await a.page.waitForSelector(".selection .toolbar");
    const [bar] = await boxes(a, ".selection .toolbar");
    const { zoom } = (await state(a.page)).view;
    const [ox, oy] = await onScreen(a.page, 0, 0);
    await letGo(a);
    await still();
    // (pinned so that it hangs down over where the buttons will be)
    await askAt(a, (bar.left + bar.width / 2 - ox) / zoom, (bar.top - 40 - oy) / zoom, "a slip in the way");
    await says(a, "a slip in the way", SAID.slice(0, 20));
    await letGo(a);
    await a.page.evaluate((id) => window.__pick(id), o.id);
    await still();
    const [again] = await boxes(a, ".selection .toolbar");
    for (const p of await boxes(a, "[data-ask] .ask-paper")) assert.equal(covered(p, again), 0, "the buttons are free");
    await letGo(a);

    // the mouse stays on a button it has pressed; two newer ones come, and it is folded like any other
    helper.will({ changes: [{ do: "note", text: "one more", paper: 1, x: 1200, y: 200 }], say: "ok." });
    await still();
    await askAt(a, 420, 620, "the first of three");
    await says(a, "the first of three", "done");
    await slip(a, "the first of three").getByText("undo").click();
    await says(a, "the first of three", "as it was");
    helper.will({ say: "ok." });
    await still();
    for (const [x, words] of [[1000, "the second"], [1200, "the third"]]) await askAt(b, x, 640, words).then(() => says(a, words, "ok."));
    await until(async () => slip(a, "the first of three").evaluate((e) => e.classList.contains("small")), "it is folded");
  });

  test("a slip with something still to come says so when it is folded, and turning the wheel over one still moves the room", async () => {
    helper.will({ later: "a fish tank", say: "that one has to be built first." });
    await askAt(a, 760, 560, "a fish tank");
    await says(a, "a fish tank", "on its way");
    await slip(a, "a fish tank").locator(".ask-words").click();
    assert.match(await slip(a, "a fish tank").innerText(), /on its way/);
    const was = (await state(a.page)).view.zoom;
    const [paper] = await boxes(a, "[data-ask] .ask-paper");
    await a.page.mouse.move(paper.left + paper.width / 2, paper.top + paper.height / 2);
    await a.page.keyboard.down("Control");
    await a.page.mouse.wheel(0, -120);
    await a.page.keyboard.up("Control");
    await until(async () => (await state(a.page)).view.zoom > was * 1.02, "the room came nearer");
    await a.page.keyboard.down("Control");
    await a.page.mouse.wheel(0, 600);
    await a.page.keyboard.up("Control");
    await until(async () => Math.abs((await state(a.page)).view.zoom - was) < 0.02, "and went back");
  });

  test("somebody's name does not lie over what they have just asked, and is there again when they move on", async () => {
    helper.will({ say: SAID });
    const name = a.page.locator(".cursor-name");
    await b.page.mouse.move(300, 120);
    await until(async () => (await name.count()) === 1, "Ben's name is by the pointer");
    await askAt(b, 760, 560, "a rug under the table");
    await says(a, "a rug under the table", SAID.slice(0, 20));
    await until(async () => (await name.count()) === 0, "the name makes way");
    await b.page.mouse.move(300, 120, { steps: 4 });
    await until(async () => (await name.count()) === 1, "and is back");
  });

  test("what is erased for good is gone from the words too, on both screens", async () => {
    helper.will({ changes: [{ do: "note", text: "the door code is 4711", paper: 1, x: 700, y: 480 }], say: "a note with the door code, by the window." });
    await askAt(a, 1000, 600, "a note that says the door code is 4711");
    for (const d of [a, b]) await says(d, "door code is 4711", "done");
    const [id] = (await state(a.page)).asks.at(-1).on;
    await letGo(a);
    await a.page.evaluate((id) => window.__pick(id), id);
    await a.page.click('.toolbar button[aria-label="put away in the box"]');
    // (she does that on her other device, which is not decorating: both of these are still looking at the slip)
    const other = await enter(browser, links.a);
    try {
      await other.page.click(".drawer-btn");
      await other.page.click('.pull:has-text("the box")');
      const row = other.page.locator(".box-list li").filter({ hasText: "4711" });
      await row.locator('button[aria-label="erase"]').click();
      await wait(600); // (the question has to have been there for a moment, or the second press does not count)
      await row.locator('button:has-text("erase for good?")').click();
    } finally {
      await other.context.close();
    }
    for (const d of [a, b]) {
      await until(async () => !(await d.page.evaluate(() => JSON.stringify(window.__room().asks))).includes("4711"), "the words are gone");
      await until(async () => (await d.page.locator("[data-ask]").getByText("undo").count()) === 0, "and with them the undo");
      assert.equal(await d.page.locator("body").innerText().then((t) => t.includes("door code")), false, "nothing of it is left to read");
    }
    helper.will({ say: "ok." });
    await askAt(b, 420, 600, "something else");
    await says(b, "something else", "ok.");
    assert.ok(!helper.asked.at(-1).words.includes("4711"), "and the helper is not told of it again");
  });
});

describe("keys, when there are words", () => {
  test("Backspace, Delete and Enter belong to them, not to whatever was pressed since", async () => {
    helper.will({ say: "ok." });
    const id = await hangNote(a, "leave me alone", 640, 420);
    const o = await thing(a, id);
    await still();
    await press(a, 1000, 600);
    await a.page.keyboard.type("a rug heree");
    for (const [key, words] of [["Backspace", "a rug here"], ["Delete", "a rug here"]]) {
      await press(a, o.x + o.w / 2, o.y + o.h * 0.7);
      await a.page.evaluate(() => document.activeElement?.blur());
      assert.equal((await state(a.page)).selected, id, "the note is in hand");
      await a.page.keyboard.press(key);
      assert.equal(await a.page.locator(".ask-bar input").inputValue(), words, key);
      assert.equal((await thing(a, id)).boxed, null, `${key} does not put the note away`);
      await still();
    }
    await press(a, o.x + o.w / 2, o.y + o.h * 0.7);
    await a.page.evaluate(() => document.activeElement?.blur());
    await a.page.keyboard.press("Enter");
    await says(b, "a rug here", "ok.");
    assert.equal((await state(a.page)).editing, null, "the note is not opened");
    assert.equal((await thing(a, id)).props.text, "leave me alone");
    // with no words the keys do what they always did
    await letGo(a);
    await still();
    await a.page.evaluate((id) => window.__pick(id), id);
    await a.page.keyboard.press("Enter");
    assert.equal((await state(a.page)).editing, id);
    // and no empty slip lies over a note that is being written in
    assert.equal(await a.page.locator(".ask.draft").count(), 0);
    await a.page.keyboard.press("Escape");
    await letGo(a);
    await a.page.evaluate((id) => window.__pick(id), id);
    await a.page.keyboard.press("Backspace");
    await until(async () => (await thing(b, id)).boxed, "put away");
  });

  test("pointed at, a thing is only taken away when no words were begun, also with the field in use", async () => {
    const id = await hangNote(a, "point at me", 640, 420);
    const o = await thing(a, id);
    await letGo(a);
    const field = a.page.locator(".ask-bar input");
    const there = await onScreen(a.page, o.x + o.w / 2, o.y + o.h * 0.7);
    await field.fill("a rug");
    await a.page.mouse.move(there[0] - 20, there[1]);
    await a.page.mouse.move(...there, { steps: 3 });
    await a.page.keyboard.press("Backspace");
    assert.equal(await field.inputValue(), "a ru", "it takes back a letter");
    assert.equal((await thing(a, id)).boxed, null, "and the note stays");
    await field.fill("");
    await a.page.mouse.move(there[0] - 10, there[1], { steps: 3 });
    await a.page.keyboard.press("Backspace");
    await until(async () => (await thing(b, id)).boxed, "put away");
  });

  test("a microphone that was just switched off with the mouse is not switched on again by Enter or by a space", async () => {
    helper.will({ say: "ok." });
    const mic = (now) => a.page.locator(`.tile.mine .tile-controls [aria-label="turn microphone ${now}"]`);
    const is = (on) => until(async () => (await state(a.page)).mic === on && !(await state(a.page)).micPending, `the microphone is ${on ? "on" : "off"}`);
    try {
      await press(a, 1000, 600);
      await a.page.keyboard.type("a lamp");
      await mic("on").click();
      await is(true);
      await mic("off").click();
      await is(false);
      await a.page.keyboard.press("Space");
      await a.page.keyboard.type("here");
      assert.equal(await a.page.locator(".ask-bar input").inputValue(), "a lamp here");
      await mic("on").click();
      await is(true);
      await mic("off").click();
      await is(false);
      await a.page.keyboard.press("Enter");
      await says(b, "a lamp here", "ok.");
      await wait(300);
      await is(false);
      // (whoever goes to it with the keyboard still presses it with the keyboard)
      await still();
      await press(a, 1000, 600);
      await a.page.keyboard.type("and one more");
      await a.page.evaluate(() => document.activeElement.blur());
      await mic("on").focus();
      await a.page.keyboard.press("Enter");
      await is(true);
      assert.equal(await a.page.locator(".ask-bar input").inputValue(), "and one more");
    } finally {
      if ((await state(a.page)).mic) await mic("off").click();
      await a.page.locator(".ask-bar input").fill("");
    }
  });

  test("Escape takes the words first and the spot after them, and what they are about shows no frame meanwhile", async () => {
    const id = await hangNote(a, "about this one", 640, 420);
    const o = await thing(a, id);
    await still();
    await press(a, o.x + o.w / 2, o.y + o.h * 0.7);
    await a.page.locator(".selection-edge").waitFor();
    await a.page.keyboard.type("bigger");
    await a.page.locator(".selection-edge").waitFor({ state: "hidden" });
    await a.page.evaluate(() => document.activeElement?.blur());
    await a.page.keyboard.press("Escape");
    let s = await state(a.page);
    assert.deepEqual([s.asking, s.spot?.about, s.selected, s.decorating], ["", id, id, true]);
    await a.page.locator(".selection-edge").waitFor();
    await a.page.keyboard.press("Escape");
    s = await state(a.page);
    assert.deepEqual([s.spot, s.selected], [null, null]);
  });
});

describe("one undo takes back the last thing you did", () => {
  const z = async (d) => {
    await d.page.evaluate(() => document.activeElement?.blur());
    await d.page.keyboard.press("Meta+z");
  };
  const NOTE = (text) => ({ changes: [{ do: "note", text, paper: 3, x: 1150, y: 230 }], say: "a note." });
  const hung = async (d, text) => (await objects(d.page)).some((o) => o.props.text === text && !o.boxed);

  test("by hand, then in words, then by hand: back in that order, also when the other one has done something meanwhile", async () => {
    const id = await hangNote(a, "moved by hand", 620, 400);
    const one = await carry(a, id, 60);
    helper.will(NOTE("asked in words"));
    await askAt(a, 1000, 600, "a note over there");
    await says(a, "a note over there", "done");
    await carry(a, id, 60);
    await put(b, "tile-b", (await thing(b, "tile-b")).x + 6, (await thing(b, "tile-b")).y);
    await wait(200);
    await z(a);
    await isAt(one, id, "the last step by hand");
    assert.ok(await hung(a, "asked in words"));
    await z(a);
    for (const d of [a, b]) await says(d, "a note over there", "as it was");
    await until(async () => !(await hung(b, "asked in words")), "then what was asked in words");
    assert.ok(Math.abs((await thing(a, id)).x - one) < 0.6, "and nothing older with it");
    await z(a);
    await isAt(620, id, "then the step by hand before it");
  });

  test("what the helper moved for you does not take away the step you did on the same thing before", async () => {
    const id = await hangNote(a, "moved by both", 620, 400);
    const one = await carry(a, id, 60);
    const o = await thing(a, id);
    await still();
    helper.will((q) => ({ changes: [{ do: "thing", id: /They pressed on (\S+)\./.exec(q.words)?.[1], x: 900, y: 300 }] }));
    await askAt(a, o.x + o.w / 2, o.y + o.h * 0.7, "a bit to the right");
    await says(a, "a bit to the right", "done");
    assert.ok((await thing(a, id)).x - one > 20, "the helper hung it further on");
    await z(a);
    await isAt(one, id, "back from where the helper hung it");
    await z(a);
    await isAt(620, id, "and back from where it was moved by hand");
  });

  test("one that was taken back on its slip is passed over, and with no line it stays the next one", async () => {
    let line;
    let cut = false;
    const c = await enter(browser, links.b, {
      query: "?decorate",
      prepare: async (x) => {
        line = await dyingLine(x);
        await x.routeWebSocket((url) => cut && url.pathname === "/ws", (ws) => ws.close());
      },
    });
    const is = (phase) => until(async () => (await state(c.page)).phase === phase, `it is ${phase}`, 15000);
    try {
      const id = await hangNote(c, "moved before", 620, 400);
      await carry(c, id, 60);
      helper.will(NOTE("taken back on the slip"));
      await askAt(c, 1000, 600, "one more note");
      await says(c, "one more note", "done");
      await slip(a, "one more note").getByText("undo").click();
      await says(c, "one more note", "as it was");
      await z(c);
      await isAt(620, id, "the step before it is taken back at once");

      helper.will(NOTE("asked before the line went"));
      await still();
      await askAt(c, 420, 600, "and another note");
      await says(c, "and another note", "done");
      cut = true;
      await line.die();
      await is("away");
      await z(c);
      await c.page.getByText("no line to the room just now").waitFor();
      assert.ok(await hung(a, "asked before the line went"));
      cut = false;
      await is("in");
      await z(c);
      await until(async () => !(await hung(a, "asked before the line went")), "taken back once the line is there");
    } finally {
      await c.context.close();
    }
  });
});

test("nothing went wrong on either page", () => {
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
});

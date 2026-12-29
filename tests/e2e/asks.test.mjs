// Asking for something in words while decorating, with two people in the room and a pretend helper.
import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { dyingLine, enter, launch, objects, setUp, startServer, state, until, wait } from "./helpers.mjs";
import { ready } from "./furniture.mjs";
import { pretendHelper, putKeyIn } from "./pretend.mjs";
import { askAt, clean, letGo, onScreen, pieces, press, says, slip } from "./asking.mjs";

let server, links, browser, helper, a, b;
const LAMP = { changes: [{ do: "add", kind: "lamp", on: "table", u: -0.3, v: 0.5, size: 0.8, lit: true }], say: "a small lamp, left of the middle." };

before(async () => {
  helper = await pretendHelper();
  server = await startServer({ env: { ...helper.env, ROOM_ASK_PATIENCE: "3" } });
  links = await setUp(server);
  await putKeyIn(server, links.a);
  browser = await launch();
  [a, b] = await Promise.all([enter(browser, links.a, { query: "?decorate" }), enter(browser, links.b, { query: "?decorate" })]);
  await until(async () => (await state(a.page)).helper && (await state(b.page)).helper, "both know there is a helper");
  await Promise.all([ready(a), ready(b)]);
});
beforeEach(() => clean(a));
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
  await helper?.stop();
});

describe("asking", () => {
  test("press a bare spot and type: both see the words, then the room changes for both, and either can undo it", async () => {
    let go;
    const held = new Promise((r) => (go = r));
    helper.will(async () => (await held, LAMP));
    const lamps = (await pieces(a, "lamp")).length;
    await press(a, 420, 560);
    assert.notEqual(await a.page.evaluate(() => document.activeElement.tagName), "INPUT", "pressing alone does not open a keyboard or take the keys");
    await a.page.keyboard.type("a small lamp here");
    assert.equal(await a.page.locator(".ask.draft .ask-words").innerText(), "a small lamp here", "the words are on the paper at the spot while they are typed");
    await a.page.keyboard.press("Enter");
    for (const d of [a, b]) await says(d, "a small lamp here", "one moment");
    const mine = (await state(b.page)).asks[0];
    assert.deepEqual([mine.by, mine.about, Math.abs(mine.x - 420) < 3, Math.abs(mine.y - 560) < 3], ["a", null, true, true]);
    assert.equal(await a.page.locator(".ask.draft").count(), 0, "no empty slip is left behind");
    go();
    for (const d of [a, b]) {
      await says(d, "a small lamp here", "done");
      await says(d, "a small lamp here", "a small lamp, left of the middle.");
      await until(async () => (await pieces(d, "lamp")).length === lamps + 1, "a lamp more");
    }
    const lamp = (await pieces(a, "lamp")).find((o) => !o.id.startsWith("own-"));
    assert.equal(lamp.by, "a", "it is in the name of whoever asked");

    await slip(b, "a small lamp here").getByText("undo").click();
    for (const d of [a, b]) {
      await until(async () => (await pieces(d, "lamp")).length === lamps, "the lamp is gone again");
      await says(d, "a small lamp here", "as it was");
      assert.equal(await slip(d, "a small lamp here").getByText("undo").count(), 0);
    }
  });

  test("what it is about is the thing that was pressed, and a note goes along only then", async () => {
    helper.will({ say: "ok." });
    const note = (await objects(a.page)).find((o) => o.type === "note" && !o.boxed);
    await askAt(a, 420, 560, "something else entirely");
    await says(a, "something else entirely", "ok.");
    assert.ok(!helper.asked.at(-1).words.includes("welcome home"), "a note is blank");
    await press(a, note.x + note.w / 2, note.y + note.h * 0.75);
    await a.page.getByText("this time also what this note says").waitFor();
    await a.page.keyboard.type("make this smaller");
    await a.page.keyboard.press("Enter");
    await says(b, "make this smaller", "ok.");
    assert.equal((await state(b.page)).asks.at(-1).about, note.id);
    assert.ok(helper.asked.at(-1).words.includes("welcome home"));
    await wait(450); // (slower than a double press, which opens a note)
    await press(a, note.x + note.w / 2, note.y + note.h * 0.6);
    await wait(450);
    await press(a, note.x + note.w / 2, note.y + note.h * 0.75);
    assert.equal((await state(a.page)).editing, null, "pressing it again does not open it: the words are for the helper");
    await a.page.keyboard.type("a bit more");
    await a.page.keyboard.press("Enter");
    await says(b, "a bit more", "ok.");
    assert.equal((await state(b.page)).asks.at(-1).about, note.id, "what is typed next is still about it");
    assert.match(helper.asked.at(-1).words, /- a: "make this smaller" \(nothing was changed\)/);
  });

  test("a piece of furniture is known by where it is seen, and a game does not swallow the press", async () => {
    helper.will({ say: "ok." });
    const plant = (await pieces(a, "plant"))[0];
    await askAt(a, Math.max(20, plant.x + plant.w * 0.6), plant.y + plant.h / 2, "bigger");
    await says(a, "bigger", "ok.");
    assert.equal((await state(a.page)).asks.at(-1).about, plant.id);

    helper.will({ changes: [{ do: "open", activity: "chess", x: 760, y: 330 }] });
    await askAt(a, 1000, 560, "chess up there");
    const chess = await until(async () => (await objects(a.page)).find((o) => o.props.activity === "chess"), "chess is up");
    helper.will({ say: "ok." });
    await a.page.waitForSelector('iframe[title="Chess"]');
    await wait(500);
    await askAt(a, chess.x + chess.w * 0.9, chess.y + chess.h * 0.9, "smaller please");
    await says(a, "smaller please", "ok.");
    assert.equal((await state(a.page)).asks.at(-1).about, chess.id);
  });

  test("something that has to be built is on its way, and what cannot be done says so", async () => {
    helper.will({ later: "a fish tank with fish that swim", say: "that one has to be built first." });
    await askAt(b, 1000, 560, "a fish tank");
    for (const d of [a, b]) await says(d, "a fish tank", "on its way");
    helper.will({ say: "the sun does as it likes. a lit lamp, perhaps?" });
    await askAt(b, 700, 200, "more sun");
    for (const d of [a, b]) await says(d, "more sun", "a lit lamp, perhaps?");
    assert.equal(await slip(a, "more sun").getByText("undo").count(), 0);
  });

  test("nothing pressed: it is about the room", async () => {
    helper.will({ say: "ok." });
    await letGo(b);
    await b.page.keyboard.type("cosier");
    await b.page.keyboard.press("Enter");
    await says(a, "cosier", "ok.");
    assert.equal((await state(a.page)).asks.at(-1).free, true);
    assert.match(helper.asked.at(-1).words, /They pressed nowhere/);
  });
});

/** Somebody whose line can be cut: while it is, the page finds no way back into the room, however often it tries. */
async function cuttable(link) {
  let line;
  let cut = false;
  const prepare = async (x) => {
    line = await dyingLine(x);
    await x.routeWebSocket((url) => cut && url.pathname === "/ws", (ws) => ws.close());
  };
  const d = await enter(browser, link, { query: "?decorate", prepare });
  const is = (phase) => until(async () => (await state(d.page)).phase === phase, `it is ${phase}`, 15000);
  return {
    ...d,
    mute: () => line.mute(),
    async cut() {
      cut = true;
      await line.die();
      await is("away");
    },
    async mend() {
      cut = false;
      await is("in");
    },
  };
}
const focused = (d) => d.page.evaluate(() => { const e = document.activeElement; return e.closest(".ask-bar") && e.tagName === "INPUT" ? "the field" : e.getAttribute("aria-label") || e.textContent.trim() || e.tagName; });

describe("with only a keyboard", () => {
  test("the arrows carry the spot, and slips can be opened, undone and taken down", async () => {
    helper.will(LAMP);
    await letGo(a);
    await a.page.locator(".ask-bar input").focus();
    await a.page.keyboard.press("ArrowDown");
    const from = (await state(a.page)).spot;
    await a.page.keyboard.press("Shift+ArrowLeft");
    await a.page.keyboard.press("ArrowLeft");
    const to = (await state(a.page)).spot;
    assert.deepEqual([to.x - from.x, to.y - from.y], [-120, 0]);
    await a.page.keyboard.type("lamp by keyboard");
    await a.page.keyboard.press("Enter");
    await says(a, "lamp by keyboard", "done");
    const n = (await pieces(a, "lamp")).length;
    const undo = slip(a, "lamp by keyboard").getByText("undo");
    await undo.focus();
    await a.page.keyboard.press("Enter");
    await until(async () => (await pieces(a, "lamp")).length === n - 1, "undone");
    // (the undo is gone now, and the keyboard is where one can go on from)
    assert.equal(await focused(a), "take this down");
    await a.page.keyboard.press("Enter");
    for (const d of [a, b]) await until(async () => (await slip(d, "lamp by keyboard").count()) === 0, "the slip is down for both");
    assert.equal(await focused(a), "the field");
  });

  test("Enter on the button asks, also with a note pressed, and leads back to the field", async () => {
    helper.will({ say: "ok." });
    const note = (await objects(a.page)).find((o) => o.type === "note" && !o.boxed && o.props.text.includes("welcome home"));
    await press(a, note.x + note.w / 2, note.y + note.h * 0.75);
    await a.page.keyboard.type("a bit smaller");
    await a.page.keyboard.press("Tab");
    assert.equal(await focused(a), "ask for it");
    await a.page.keyboard.press("Enter");
    await says(a, "a bit smaller", "ok.");
    assert.equal((await state(a.page)).editing, null, "the note is not opened for writing");
    assert.equal(await focused(a), "the field");
  });
});

describe("a helper that is no help", () => {
  test("nonsense, far too much, a fault and never: each says so plainly, and nothing in the room has changed", async () => {
    const all = async () => JSON.stringify((await objects(b.page)).map((o) => [o.id, o.v]).sort());
    const was = await all();
    for (const [words, will, what] of [
      ["say nonsense", "I would love to help! First,", "nonsense"],
      ["say too much", { changes: Array.from({ length: 200 }, (_, i) => ({ do: "note", text: `n${i}`, paper: 1, x: 100 + i, y: 300 })) }, "too many changes"],
      ["fall over", { status: 500 }, "cannot be reached"],
      ["never answer", undefined, "too long"],
    ]) {
      helper.will(typeof will === "undefined" ? () => undefined : will);
      await askAt(a, 700, 560, words);
      for (const d of [a, b]) await says(d, words, what);
      await clean(a);
    }
    assert.equal(await all(), was);
  });

  test("two asks at the same moment: each is done, for the right one of them, side by side", async () => {
    let open = 0;
    let most = 0;
    let go;
    const held = new Promise((r) => (go = r));
    helper.will(async (q) => {
      most = Math.max(most, ++open);
      await held;
      open -= 1;
      return { changes: [{ do: "note", text: /green/.test(q.wish) ? "green" : "blue", paper: 3, x: /From a/.test(q.words) ? 600 : 1000, y: 540 }] };
    });
    await Promise.all([askAt(a, 420, 600, "a green one"), askAt(b, 1000, 600, "a blue one")]);
    await askAt(a, 420, 480, "and another green one");
    await says(b, "and another green one", "after the other one");
    await until(() => open === 2, "both of them are being helped");
    go();
    // (three are done, and only the latest two are open)
    for (const d of [a, b]) await until(async () => (await state(d.page)).asks.every((q) => q.state === "done"), "all three are done");
    const notes = (await objects(a.page)).filter((o) => o.type === "note" && ["green", "blue"].includes(o.props.text));
    assert.deepEqual(notes.map((o) => o.by + o.props.text).sort(), ["agreen", "agreen", "bblue"]);
    assert.equal(most, 2, "one at a time for each of them, and the two of them do not wait for each other");
    assert.deepEqual(await objects(b.page).then((l) => l.length), (await objects(a.page)).length);
  });
});

describe("when the line drops", () => {
  test("while the helper works, it is done all the same and is there on coming back; what was asked meanwhile is sent then", async () => {
    const c = await cuttable(links.b);
    try {
      let go;
      const held = new Promise((r) => (go = r));
      helper.will(async (q) => (/first/.test(q.wish) ? (await held, { changes: [{ do: "note", text: "from the first", paper: 1, x: 620, y: 520 }] }) : { say: "ok." }));
      await askAt(c, 420, 560, "the first");
      await says(a, "the first", "one moment");
      await c.cut();
      go();
      await says(a, "the first", "done");
      await askAt(c, 1000, 560, "while away");
      await says(c, "while away", "it goes when the line is back");
      assert.equal(await slip(a, "while away").count(), 0);
      await c.mend();
      for (const d of [a, c]) await says(d, "while away", "ok.");
      await until(async () => (await objects(c.page)).some((o) => o.props.text === "from the first"), "what was done meanwhile is there");
      const s = (await state(a.page)).asks.filter((x) => x.text === "while away");
      assert.equal(s.length, 1, "it was sent once");
    } finally {
      await c.context.close();
    }
  });
});

describe("what is asked goes where it was meant to", () => {
  test("after everything done by hand before it: a note hung while the line was down is there when the helper looks", async () => {
    const c = await cuttable(links.b);
    try {
      helper.will({ say: "ok." });
      await c.cut();
      await c.page.evaluate(() => {
        const t = new DataTransfer();
        t.setData("text/plain", "bread and candles");
        window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: t }));
      });
      const note = await until(async () => (await objects(c.page)).find((o) => o.props.text === "bread and candles"), "the note hangs");
      await c.page.evaluate(() => document.activeElement?.blur());
      await press(c, note.x + note.w / 2, note.y + note.h * 0.8);
      await c.page.keyboard.type("this one smaller");
      await c.page.keyboard.press("Enter");
      await c.mend();
      for (const d of [a, c]) await says(d, "this one smaller", "ok.");
      assert.equal((await state(a.page)).asks.at(-1).about, note.id);
      assert.match(helper.asked.at(-1).words, /bread and candles/);
    } finally {
      await c.context.close();
    }
  });

  test("what was thought better of on a line that was dead already is not done later", async () => {
    const c = await cuttable(links.b);
    try {
      helper.will(LAMP);
      const n = helper.asked.length;
      c.mute();
      await askAt(c, 420, 560, "a lamp after all");
      await says(c, "a lamp after all", "one moment");
      await slip(c, "a lamp after all").locator(".ask-down").click();
      assert.equal(await slip(c, "a lamp after all").count(), 0, "it is gone at once");
      await c.cut();
      await c.mend();
      await askAt(c, 700, 560, "another thing");
      await says(a, "another thing", "done");
      assert.equal(helper.asked.length, n + 1);
      assert.equal((await state(c.page)).asks.some((q) => q.text === "a lamp after all"), false);
    } finally {
      await c.context.close();
    }
  });

  test("the helper goes away in the middle of a sentence: the words stay in the field, and nobody hears them", async () => {
    const own = await pretendHelper();
    const alone = await startServer({ env: own.env });
    let c, d;
    try {
      const l = await setUp(alone);
      await putKeyIn(alone, l.a);
      [c, d] = await Promise.all([enter(browser, l.a, { query: "?decorate" }), enter(browser, l.b, { query: "?decorate" })]);
      await until(async () => (await state(c.page)).helper && (await state(d.page)).helper, "there is a helper");
      own.will({ status: 401 });
      await press(c, 420, 560);
      await c.page.keyboard.type("a small lamp he");
      await askAt(d, 1000, 560, "hello?");
      await c.page.getByText("claude does not take your key any more. your words stay here").waitFor();
      await c.page.keyboard.type("re, and one more");
      await c.page.keyboard.press("Enter");
      assert.equal(await c.page.locator(".ask-bar input").inputValue(), "a small lamp here, and one more");
      assert.equal(await c.page.locator(".speak input").inputValue(), "");
      assert.equal((await state(d.page)).bubbles.length, 0);
      // and once the field is empty and gone, what is typed goes nowhere rather than there
      await c.page.keyboard.press("Escape");
      await c.page.getByText("claude does not take your key any more. by hand").waitFor();
      await c.page.keyboard.type("hm");
      assert.equal(await c.page.locator(".speak input").inputValue(), "");
    } finally {
      await c?.context.close();
      await d?.context.close();
      await alone.stop({ wipe: true });
      await own.stop();
    }
  });

  test("a page that loads itself again goes on where they were", async () => {
    const c = await enter(browser, links.b);
    try {
      await c.page.evaluate(() => window.__room.decorate?.(true));
      if (!(await state(c.page)).decorating) await c.page.goto(`${server.base}/?decorate`);
      await until(async () => (await state(c.page)).decorating && (await state(c.page)).helper, "decorating");
      await press(c, 420, 560);
      await c.page.keyboard.type("two mugs, close toge");
      await c.page.evaluate(() => history.replaceState(null, "", "/")); // (as when it was started from its button)
      await c.page.reload();
      await until(async () => (await state(c.page)).asking === "two mugs, close toge", "the words are there");
      const s = await state(c.page);
      assert.deepEqual([s.decorating, Math.abs(s.spot.x - 420) < 3, Math.abs(s.spot.y - 560) < 3], [true, true, true]);
    } finally {
      await c.context.close();
    }
  });
});

describe("the slips", () => {
  test("a long ask can be read and undone wherever it hangs, on a computer and on a phone", async () => {
    const long = (n) => "could you maybe put something soft and green in this corner, because the evenings are long and i keep looking at that empty bit of wall when you talk ".repeat(3).slice(0, n).trim();
    const phone = await enter(browser, links.b, { query: "?decorate", viewport: { width: 390, height: 780 }, touch: true });
    try {
      for (const [d, x] of [[a, 420], [phone, null]]) {
        for (const [y, n] of [[420, 400], [600, 400], [600, 150], [60, 390], [900, 390]]) {
          helper.will({ changes: [{ do: "note", text: "soft", paper: 1, x: 1200, y: 600 }], say: "a note for now, since there is nothing soft and green for the wall yet." });
          const at = x ?? (await state(d.page)).view.cx;
          const words = long(n);
          if (d === phone) {
            await d.page.touchscreen.tap(...(await onScreen(d.page, at, y)));
            await d.page.locator(".ask-bar input").fill(words);
            await d.page.locator(".ask-bar .send").tap();
          } else {
            await press(d, at, y);
            await d.page.locator(".ask-bar input").fill(words);
            await d.page.keyboard.press("Enter");
          }
          const undo = d.page.locator("[data-ask]").getByText("undo");
          await undo.waitFor();
          await wait(350); // (it swings to its place)
          const seen = await undo.evaluate((e) => {
            const [r, p] = [e.getBoundingClientRect(), e.closest(".ask-paper").getBoundingClientRect()];
            return { free: document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2) === e, top: p.top, left: p.left, right: innerWidth - p.right };
          });
          assert.ok(seen.free && seen.top > -20 && seen.left > -8 && seen.right > -8, `y ${y}, ${n} letters${d === phone ? ", on a phone" : ""}: ${JSON.stringify(seen)}`);
          await undo.click();
          await d.page.locator("[data-ask]").getByText("as it was").waitFor();
          await clean(a);
        }
      }
      // a browser scrolls to the end of what is typed, or to a button that gets the keyboard: never the room itself
      const pushed = await phone.page.evaluate(() => Object.assign(document.querySelector(".stage"), { scrollLeft: 80 }).scrollLeft);
      assert.equal(pushed, 0, "the room is not pushed aside");
    } finally {
      await phone.context.close();
    }
  });

  test("the one you are writing does not hold on to the pointer: what is under it can still be moved", async () => {
    helper.will({ changes: [{ do: "note", text: "somewhere to put this", paper: 2, x: 1230, y: 600 }] });
    await askAt(a, 420, 560, "a note over there");
    const note = await until(async () => (await objects(a.page)).find((o) => o.props.text === "somewhere to put this"), "the note is up");
    await clean(a);
    const [x, y] = [note.x + note.w / 2, note.y + note.h * 0.4];
    await press(a, x, y);
    await a.page.keyboard.type("could this go a bit more to the left, or up");
    const [sx, sy] = await onScreen(a.page, x, y);
    await wait(450); // (slower than a double press, which opens a note)
    await a.page.mouse.move(sx, sy + 24);
    await a.page.mouse.down();
    await a.page.mouse.move(sx - 60, sy + 24, { steps: 5 });
    await a.page.mouse.up();
    const now = (await objects(a.page)).find((o) => o.id === note.id);
    await a.page.locator(".ask-bar input").focus();
    await a.page.keyboard.press("Escape");
    assert.ok(now.x < note.x - 30, `the note has moved, from ${note.x} to ${now.x}`);
  });

  test("words that run from right to left begin on the right", async () => {
    helper.will({ say: "تمام." });
    await askAt(a, 700, 560, "ضع مصباحا صغيرا هنا من فضلك");
    await says(b, "ضع مصباحا", "تمام");
    assert.deepEqual(await b.page.evaluate(() => { const e = document.querySelector("[data-ask] .ask-words"); return [getComputedStyle(e).direction, getComputedStyle(e).textAlign]; }), ["rtl", "start"]);
  });

  test("do not cover each other, stay on the screen, and are only there while decorating", async () => {
    helper.will({ say: "ok." });
    for (const [x, words] of [[780, "one"], [800, "two"], [815, "three"]]) {
      await wait(450); // (slower than a double press, which opens the note that hangs there)
      await askAt(a, x, 590 + x / 100, words);
      await says(b, words, "ok.");
      await a.page.mouse.move(640, 20);
    }
    await wait(400);
    const papers = await b.page.evaluate(() => [...document.querySelectorAll("[data-ask] .ask-paper")].map((e) => e.getBoundingClientRect().toJSON()));
    assert.equal(papers.length, 3);
    for (const [i, p] of papers.entries()) for (const q of papers.slice(i + 1)) assert.ok(p.right <= q.left + 1 || q.right <= p.left + 1 || p.bottom <= q.top + 2 || q.bottom <= p.top + 2, "two slips lie over each other");
    const plain = await enter(browser, links.b);
    try {
      await until(async () => (await state(plain.page)).asks.length === 3, "it knows of them");
      assert.equal(await plain.page.locator(".ask, .ask-bar").count(), 0, "but does not show them");
      await plain.page.keyboard.type("hello");
      assert.equal(await plain.page.locator(".speak input").inputValue(), "hello", "and typing is talking, as ever");
    } finally {
      await plain.context.close();
    }
  });

  test("on a phone: press, tap the field, type; the slip is on the screen", async () => {
    const phone = await enter(browser, links.b, { query: "?decorate", viewport: { width: 390, height: 780 }, touch: true });
    try {
      helper.will({ say: "ok, a little to the left it is, where the light is better." });
      const [x, y] = await onScreen(phone.page, (await state(phone.page)).view.cx + 180, 540);
      await phone.page.touchscreen.tap(x, y);
      await phone.page.locator(".ask-bar.at input").tap();
      await phone.page.keyboard.type("from my phone");
      await phone.page.locator(".ask-bar .send").tap();
      await says(phone, "from my phone", "ok, a little to the left");
      const box = await slip(phone, "from my phone").locator(".ask-paper").boundingBox();
      assert.ok(box.x >= -4 && box.x + box.width <= 394, `on the screen: ${JSON.stringify(box)}`);
      const x2 = await slip(phone, "from my phone").locator(".ask-down").boundingBox();
      assert.ok(x2.width >= 34 && x2.height >= 34, "big enough for a finger");
      // while the next one is written there is room for the words: the slip from before folds up, and so do the buttons
      const window = (await objects(phone.page)).find((o) => o.id === "tile-a");
      await phone.page.touchscreen.tap(...(await onScreen(phone.page, window.x + window.w / 2, window.y + window.h / 3)));
      const buttons = phone.page.locator(".selection .handle.resize");
      await buttons.waitFor();
      await phone.page.locator(".ask-bar input").fill("a bit bigger");
      await buttons.waitFor({ state: "hidden" });
      assert.equal(await slip(phone, "from my phone").evaluate((e) => e.classList.contains("small")), true, "folded up");
      await phone.page.locator(".ask-bar input").fill("");
      await buttons.waitFor();
      await slip(phone, "from my phone").locator(".ask-down").waitFor();
      await slip(phone, "from my phone").locator(".ask-down").tap();
      await until(async () => (await state(a.page)).asks.every((q) => q.text !== "from my phone"), "taken down");
    } finally {
      await phone.context.close();
    }
  });
});

test("with no helper there is no field to ask in, and nothing went wrong on any page", async () => {
  const alone = await startServer();
  try {
    const l = await setUp(alone);
    const d = await enter(browser, l.a, { query: "?decorate" });
    await d.page.getByText("by hand you can change everything here").waitFor();
    assert.equal(await d.page.locator(".ask-bar").count(), 0);
    assert.deepEqual(d.errors, []);
    await d.context.close();
  } finally {
    await alone.stop({ wipe: true });
  }
  assert.deepEqual(a.errors, []);
  assert.deepEqual(b.errors, []);
  assert.ok(!server.log().includes("small lamp here"), "the log never says what was asked");
});

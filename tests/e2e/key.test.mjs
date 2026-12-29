// The place for the key in the tray: a room begins without a helper, one of the two puts a key in, and either takes it out.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, holdEnter, launch, objects, setUp, startServer, state, until, wait } from "./helpers.mjs";
import { KEY, pretendHelper, putKeyIn } from "./pretend.mjs";
import { askAt, letGo, says } from "./asking.mjs";

let helper, chrome, safari;
before(async () => {
  helper = await pretendHelper();
  [chrome, safari] = await Promise.all([launch(), launch("webkit")]);
});
after(async () => {
  await Promise.all([chrome?.close(), safari?.close()]);
  await helper?.stop();
});

/** A room of its own, and both of them decorating in it. */
async function decorating(browser, how, run) {
  const server = await startServer({ env: helper.env });
  const devices = [];
  try {
    const links = await setUp(server, how.names);
    for (const who of ["a", "b"]) devices.push(await enter(browser, links[who], { ...how, query: "?decorate" }));
    await run({ server, links, a: devices[0], b: devices[1], file: join(server.data, "helper-key.json") });
    // (a key that is not taken is answered with a 422, which Chrome counts among the errors of the page)
    for (const d of devices) assert.deepEqual(d.errors.filter((e) => !e.includes("422")), []);
  } finally {
    for (const d of devices) await d.context.close();
    await server.stop({ wipe: true });
  }
}
const byHand = (d) => d.page.getByText("by hand you can change everything here").waitFor();
const put = (d) => d.page.locator(".ask-put");
const field = (d) => d.page.locator(".ask-key input");
const has = (d) => d.page.evaluate(() => document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.innerText.trim());
/** Whether this is anywhere in the page, or in what it keeps with the browser. */
const holds = (d, what) =>
  d.page.evaluate((w) => {
    const fields = [...document.querySelectorAll("input, textarea")].map((e) => e.value);
    return [document.documentElement.outerHTML, ...fields, JSON.stringify([{ ...localStorage }, { ...sessionStorage }]), JSON.stringify(window.__room())].some((s) => s.includes(w));
  }, what);

const paste = (d, text) =>
  d.page.evaluate((t) => {
    const data = new DataTransfer();
    data.setData("text/plain", t);
    (document.activeElement ?? document.body).dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
/** The note that every room begins with. */
const note = async (d) => (await objects(d.page)).find((o) => o.type === "note");
const inHand = async (d) => {
  await d.page.getByText("welcome home").first().click();
  await until(async () => (await state(d.page)).selected === (await note(d)).id, "the note is in hand");
};

/** One of them takes the key out, and has read the question before saying yes to it. */
const takeOut = async (d, press = (at) => at.click()) => {
  await press(d.page.getByText("take it out", { exact: true }));
  const sure = d.page.getByText("take it out for both of you?");
  await sure.waitFor();
  assert.equal((await state(d.page)).helper, true, "once is not enough");
  await wait(600);
  await press(sure);
};

const ways = [
  ["on a computer", () => chrome, { viewport: { width: 1280, height: 800 } }],
  ["on a phone", () => chrome, { viewport: { width: 390, height: 844 }, touch: true }],
  ["in Safari's engine", () => safari, { viewport: { width: 1100, height: 760 } }],
];
describe("a key for claude", () => {
  for (const [where, browser, how] of ways) {
    test(`${where}: put in by one, there for both, taken out by the other`, () =>
      decorating(browser(), how, async ({ a, b, file }) => {
        const press = (at) => (how.touch ? at.tap() : at.click());
        for (const d of [a, b]) await byHand(d);
        assert.equal(await a.page.locator(".ask-bar").count(), 0);

        await press(put(a));
        await until(async () => (await has(a)) === "the key for claude", "the field has the keyboard");
        assert.equal(await field(a).getAttribute("type"), "password");
        await field(a).fill("sk-ant-almost-right");
        await a.page.keyboard.press("Enter");
        await a.page.getByText("claude does not know this key").waitFor();
        assert.equal(existsSync(file), false);
        await field(a).fill(KEY);
        await press(a.page.locator(".ask-key .send"));
        for (const d of [a, b]) await d.page.locator(".ask-bar").waitFor();
        assert.equal(existsSync(file), true);
        for (const d of [a, b]) assert.equal(await holds(d, KEY), false, "the key is nowhere on the page any more");

        helper.will({ say: "a fine wish." });
        await askAt(b, 420, 300, "something nice");
        for (const d of [a, b]) await says(d, "something nice", "a fine wish.");

        await press(b.page.getByText("whose key is it?"));
        await b.page.getByText("the key for claude is Ana's, who pays").waitFor();
        await press(a.page.getByText("whose key is it?"));
        await a.page.getByText("the key for claude is yours. you pay").waitFor();
        await takeOut(b, press);
        for (const d of [a, b]) await byHand(d);
        assert.equal(existsSync(file), false);
      }));
  }

  test("everything of it is on the smallest phone's screen, and big enough for a finger", () =>
    // (with the longest name there can be, all of it one word)
    decorating(chrome, { viewport: { width: 320, height: 568 }, touch: true, names: { a: "Ana", b: "MW".repeat(20) } }, async ({ a, server, links }) => {
      const fits = async (what) => {
        const { over, small } = await a.page.evaluate(() => {
          const tray = document.querySelector(".tray");
          const all = [...tray.querySelectorAll(".tray-ask *")].map((e) => [e, e.getBoundingClientRect()]).filter(([, r]) => r.width);
          const outside = ([, r]) => r.left < 0 || r.right > innerWidth || r.top < 0 || r.bottom > innerHeight;
          // (as large as it is to a finger: what lies around the letters belongs to it)
          const tall = (e) => {
            const r = e.getBoundingClientRect();
            const x = r.left + r.width / 2;
            const hit = (y) => e.contains(document.elementFromPoint(x, y));
            let n = 0;
            for (let y = r.top - 20; y < r.bottom + 20; y++) n += hit(y) ? 1 : 0;
            return n;
          };
          return {
            over: [...all.filter(outside).map(([e]) => e.className), ...(tray.scrollWidth > tray.clientWidth ? ["the tray is too wide"] : [])],
            small: [...tray.querySelectorAll(".tray-ask button")].filter((e) => tall(e) < 32).map((e) => `${e.innerText || e.getAttribute("aria-label")}: ${tall(e)}`),
          };
        });
        assert.deepEqual([what, over, small], [what, [], []]);
      };
      await byHand(a);
      await fits("no key");
      await put(a).tap();
      await fits("putting one in");
      await a.page.getByText("never mind").tap();
      await byHand(a);
      await putKeyIn(server, links.b);
      await a.page.locator(".ask-bar").waitFor();
      await fits("the first time");
      await a.page.getByText("whose key is it?").tap();
      await fits("whose key");
      await a.page.getByText("take it out", { exact: true }).tap();
      await fits("sure?");
    }));

  test("from the keyboard: escape leaves it as it was, and what was typed is gone", () =>
    decorating(chrome, {}, async ({ a }) => {
      await byHand(a);
      await put(a).focus();
      await a.page.keyboard.press("Enter");
      await until(async () => (await has(a)) === "the key for claude", "into the field");
      await a.page.keyboard.type(KEY);
      await a.page.keyboard.press("Escape");
      await byHand(a);
      await until(async () => (await has(a)) === "put in a key", "back to the button");
      assert.equal((await state(a.page)).decorating, true);
      assert.equal(await holds(a, KEY), false);
      await a.page.keyboard.press("Enter");
      assert.equal(await field(a).inputValue(), "");
      await a.page.keyboard.type(KEY);
      await a.page.keyboard.press("Tab");
      assert.equal(await has(a), "put it in");
      await a.page.keyboard.press("Enter");
      await until(async () => (await has(a)) === "say what you would like in the room", "on to the field for asking");
    }));

  test("pasted, it goes into the field and nowhere else: not on the wall, and not behind the wrong one", () =>
    decorating(chrome, {}, async ({ a }) => {
      await byHand(a);
      const things = (await objects(a.page)).length;
      await paste(a, ` ${KEY}\n`);
      await a.page.getByText("it does not go on the wall").waitFor();
      assert.equal(await holds(a, KEY), false);
      await put(a).click();
      // (whoever comes back from making one has the keyboard at the link, or nowhere)
      await a.page.evaluate(() => document.activeElement.blur());
      await a.page.keyboard.type("hm");
      await paste(a, "words for a note");
      await until(async () => (await objects(a.page)).length === things + 1, "words go up as they always did");
      await paste(a, KEY.slice(0, 20));
      assert.deepEqual([await field(a).inputValue(), await has(a)], [KEY.slice(0, 20), "the key for claude"]);
      await a.page.keyboard.press("Enter");
      await a.page.getByText("is all of it there?").waitFor();
      await paste(a, ` ${KEY}\n`);
      assert.equal(await field(a).inputValue(), KEY);
      assert.equal((await objects(a.page)).length, things + 1);
      await a.page.keyboard.press("Enter");
      await a.page.locator(".ask-bar").waitFor();
    }));

  for (const [where, browser] of [["", () => chrome], [", in Safari's engine", () => safari]])
    test(`with a note in hand every key is for the form, however it was sent, and nothing in the room changes${where}`, () =>
      decorating(browser(), { viewport: { width: 1280, height: 800 } }, async ({ a, b, server, links }) => {
        await byHand(a);
        await inHand(a);
        await put(a).click();
        await field(a).fill("sk-ant-almost-right");
        await a.page.locator(".ask-key .send").click();
        await a.page.getByText("claude does not know this key").waitFor();
        assert.equal(await has(a), "the key for claude");
        await a.page.keyboard.press("Backspace");
        assert.equal(await field(a).inputValue(), "sk-ant-almost-righ");
        const there = async () => assert.deepEqual([!!(await note(a)).boxed, (await state(a.page)).editing, (await state(a.page)).decorating], [false, null, true]);
        await there();
        // (Escape at one of its buttons is for the form as well)
        await a.page.getByText("never mind").focus();
        await a.page.keyboard.press("Escape");
        await byHand(a);
        await there();

        // and when the field for asking goes with its last letter, one press too many takes nothing away
        await putKeyIn(server, links.a);
        for (const d of [a, b]) await d.page.locator(".ask-bar").waitFor();
        assert.equal((await state(a.page)).selected, (await note(a)).id, "it is in hand still");
        await a.page.keyboard.type("hmm");
        await b.page.getByText("whose key is it?").click();
        await takeOut(b);
        await a.page.getByText("there is no key for claude any more").waitFor();
        for (let i = 0; i < 6; i++) await a.page.keyboard.press("Backspace");
        await byHand(a);
        await a.page.keyboard.press("Backspace");
        await until(async () => (await has(a)) === "put in a key", "the keyboard is at the button");
        await there();
      }));

  test("somebody who is writing is not disturbed: not by claude's answer, and not by the other's key", () =>
    decorating(chrome, {}, async ({ a, b, server, links }) => {
      await byHand(a);
      await put(a).click();
      await field(a).fill(KEY);
      helper.dawdle(1500);
      try {
        await a.page.keyboard.press("Enter");
        await a.page.getByText("welcome home").first().dblclick();
        await until(async () => (await state(a.page)).editing, "the note is open");
        await a.page.keyboard.type(" and then", { delay: 20 });
        await a.page.locator(".ask-bar").waitFor();
        await a.page.keyboard.type(" some", { delay: 20 });
        assert.equal(await a.page.locator(".ask-bar input").inputValue(), "");
      } finally {
        helper.dawdle(0);
      }
      await a.page.keyboard.press("Escape");
      await until(async () => (await note(b)).props.text.includes(" and then some"), "all of it is in the note");

      await letGo(a);
      await a.page.getByText("whose key is it?").click();
      await takeOut(a);
      await byHand(b);
      await put(b).click();
      await b.page.keyboard.type("sk-ant-half");
      await putKeyIn(server, links.a);
      await until(async () => (await state(b.page)).helper, "there is a key by now");
      await b.page.keyboard.type("-of-it");
      assert.equal(await field(b).inputValue(), "sk-ant-half-of-it");
      await b.page.keyboard.press("Escape");
      await until(async () => (await has(b)) === "say what you would like in the room", "on to the field for asking");
      assert.equal(await b.page.locator(".ask-bar input").inputValue(), "");
    }));

  test("the room takes it, and its answer is lost on the way: the field for asking is there all the same, and has the keyboard", () =>
    decorating(chrome, {}, async ({ a, b }) => {
      await byHand(a);
      await inHand(a);
      await put(a).click();
      await a.page.route("**/api/helper", async (r) => (await r.fetch(), await r.abort()));
      await field(a).fill(KEY);
      await a.page.keyboard.press("Enter");
      for (const d of [a, b]) await d.page.locator(".ask-bar").waitFor();
      await until(async () => (await a.page.evaluate(() => !!document.activeElement.closest(".ask-bar"))), "the keyboard is in it");
      await a.page.getByText("cannot be reached").waitFor({ state: "detached" });
      assert.equal(await holds(a, KEY), false);
      assert.match(a.errors.splice(0).join(), /^[^,]*ERR_FAILED[^,]*$/);
    }));

  test("take it out is asked twice, at the same place, and a double click or a key held down is once", () =>
    decorating(chrome, { viewport: { width: 1280, height: 800 } }, async ({ a, server, links }) => {
      await putKeyIn(server, links.a);
      // from the keyboard, and what it says is read out
      await a.page.getByText("whose key is it?").focus();
      await a.page.keyboard.press("Enter");
      await until(async () => (await has(a)) === "where do my words go?", "on to the button that is left");
      assert.match(await a.page.evaluate(() => document.getElementById(document.activeElement.getAttribute("aria-describedby")).textContent), /the key for claude is yours/);
      const out = a.page.getByText("take it out", { exact: true });
      const sure = a.page.getByText("take it out for both of you?");
      await out.focus();
      await holdEnter(a.page);
      await sure.waitFor();
      await wait(200);
      assert.equal((await state(a.page)).helper, true);
      // with the mouse, and with two quick taps
      let at;
      for (const press of [() => a.page.mouse.dblclick(...at), async () => (await a.page.mouse.click(...at), await a.page.mouse.click(...at))]) {
        await a.page.getByText("where do my words go?").click();
        await a.page.getByText("whose key is it?").click();
        const { x, y, width, height } = await out.boundingBox();
        at = [x + width / 2, y + height / 2];
        await press();
        await sure.waitFor();
        await wait(600);
        assert.equal((await state(a.page)).helper, true);
      }
      await a.page.mouse.click(...at);
      await byHand(a);
    }));

  test("claude stops taking it: they read whose it was, and either puts in another", () =>
    decorating(chrome, {}, async ({ a, b, server, links }) => {
      await putKeyIn(server, links.a);
      await a.page.locator(".ask-bar").waitFor();
      helper.refuse({ status: 401, message: "invalid x-api-key" });
      try {
        await askAt(a, 420, 300, "a lamp");
        await a.page.getByText("claude does not take your key any more").waitFor();
        await b.page.getByText("claude does not take Ana's key any more").waitFor();
        await b.page.getByText("put in another").click();
        helper.refuse({ status: 402, message: "Your credit balance is too low." });
        await field(b).fill(KEY);
        await b.page.keyboard.press("Enter");
        await b.page.getByText("claude knows this key, but says: Your credit balance is too low.").waitFor();
      } finally {
        helper.refuse(null);
      }
      await b.page.keyboard.press("Enter");
      for (const d of [a, b]) await d.page.locator(".ask-bar").waitFor();
      await a.page.getByText("whose key is it?").click();
      await a.page.getByText("the key for claude is Ben's, who pays").waitFor();
      // and one of them is in the middle of a sentence when the other takes it out
      await a.page.locator(".ask-bar input").fill("a small lamp");
      await b.page.getByText("whose key is it?").click();
      await takeOut(b);
      await a.page.getByText("there is no key for claude any more. your words stay here").waitFor();
      assert.equal(await a.page.locator(".ask-bar input").inputValue(), "a small lamp");
      await a.page.locator(".ask-bar input").press("Escape");
      for (const d of [a, b]) await byHand(d);
    }));
});

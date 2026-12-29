// Both people writing in the same note, in real browsers.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, launch, objects, plainWall, setUp, startServer, state, wait } from "./helpers.mjs";
import { by, line } from "./line.mjs";

let server, links, chrome, safari, wire, a, b;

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
    await wait(50);
  }
  assert.fail(`waited ${ms}ms for: ${what} (last: ${last})`);
};
const paste = (page, text) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
const words = async (who, id) => (await objects(who.page)).find((o) => o.id === id)?.props.text;
/** A new note with these words in it, open for writing on both screens, the cursor at the end. */
const bothOpen = async (text) => {
  await paste(a.page, text);
  const { id } = await until(async () => (await objects(b.page)).find((o) => o.props.text === text), "the note is there for both");
  for (const p of [a, b]) {
    await p.page.evaluate((id) => window.__pick(id), id);
    await p.page.keyboard.press("Enter");
    await p.page.waitForSelector("textarea");
  }
  return id;
};
const same = (id, text) => until(async () => (await words(a, id)) === text && (await words(b, id)) === text, `both see ${JSON.stringify(text)}`);
const closeBoth = () => Promise.all([a, b].map((p) => p.page.keyboard.press("Escape")));

before(async () => {
  server = await startServer();
  links = await setUp(server);
  wire = await line(server.port, 25);
  chrome = await launch();
  safari = await launch("webkit");
  a = await enter(chrome, by(links.a, wire));
  b = await enter(safari, by(links.b, wire), { prepare: plainWall }); // Ben uses Safari's engine
  await wait(1200);
});
after(async () => {
  await chrome?.close();
  await safari?.close();
  wire?.close();
  await server?.stop({ wipe: true });
});

describe("writing in one note", () => {
  test("a shared list, both typing at once: nobody's words are lost", async () => {
    const id = await bothOpen("shopping:");
    await Promise.all([a.page.keyboard.type(" apples bananas cherries", { delay: 70 }), b.page.keyboard.type(" MILK EGGS BREAD", { delay: 90 })]);
    // Whose come first depends on who began, but each person's stay together. (If both press space at the very same
    // moment there can be a space too many.)
    const either = ["shopping: apples bananas cherries MILK EGGS BREAD", "shopping: MILK EGGS BREAD apples bananas cherries"];
    const tidy = (t) => t?.replace(/ +/g, " ").trim();
    await until(async () => either.includes(tidy(await words(a, id))) && (await words(a, id)) === (await words(b, id)), "everybody's words, on both screens");
    for (const p of [a, b]) assert.equal(await p.page.inputValue("textarea"), await words(a, id));
    await closeBoth();
  });

  test("the cursor stays put in the middle of the note while the other writes above it", async () => {
    const id = await bothOpen("monday\ntuesday\nwednesday");
    await a.page.evaluate(() => document.querySelector("textarea").setSelectionRange(14, 14)); // after "tuesday"
    await b.page.evaluate(() => document.querySelector("textarea").setSelectionRange(0, 0));
    await b.page.keyboard.type("our week\n", { delay: 20 });
    await until(async () => (await a.page.inputValue("textarea")).startsWith("our week\nmonday"), "Ben's line on Ana's screen");
    await a.page.keyboard.type(" dinner?");
    await same(id, "our week\nmonday\ntuesday dinner?\nwednesday");
    assert.equal(await b.page.evaluate(() => document.querySelector("textarea").selectionStart), "our week\n".length, "and Ben's stays where he was writing");
    await closeBoth();
  });

  test("undo takes back only your own words, and redo brings them back", async () => {
    const id = await bothOpen("films:");
    await b.page.keyboard.type(" Alien");
    await same(id, "films: Alien");
    await a.page.evaluate(() => document.querySelector("textarea").setSelectionRange(0, 0));
    await a.page.keyboard.type("our ");
    await same(id, "our films: Alien");
    await b.page.keyboard.press("Meta+z");
    await same(id, "our films:");
    await b.page.keyboard.press("Meta+Shift+z");
    await same(id, "our films: Alien");
    await a.page.keyboard.press("Meta+z");
    await same(id, "films: Alien");
    await closeBoth();
  });

  test("a word that takes several keys is left alone in the box, and what the other wrote meanwhile is there when it is done", async () => {
    const id = await bothOpen("cut the leeks small");
    const cdp = await a.context.newCDPSession(a.page);
    const caret = (who, at) => who.page.evaluate((at) => document.querySelector("textarea").setSelectionRange(at, at), at);
    await caret(a, "cut the leeks".length);
    await caret(b, "cut".length); // in the words before hers, so that everything moves along
    for (const [i, part] of ["n", "ni", "ni h", "ni ha", "ni hao"].entries()) {
      await cdp.send("Input.imeSetComposition", { text: part, selectionStart: part.length, selectionEnd: part.length });
      await b.page.keyboard.type("x");
      await until(async () => (await words(a, id)).startsWith(`cut${"x".repeat(i + 1)} `), "Ben's letter has come to Ana");
      assert.equal(await a.page.inputValue("textarea"), `cut the leeks${part} small`);
    }
    await cdp.send("Input.insertText", { text: "你好" });
    await a.page.keyboard.type("!"); // her cursor is still behind her word
    await same(id, "cutxxxxx the leeks你好! small");
    for (const p of [a, b]) assert.equal(await p.page.inputValue("textarea"), "cutxxxxx the leeks你好! small");
    await cdp.detach();
    await closeBoth();
  });

  test("words written with no connection join what the other wrote meanwhile", async () => {
    // (Ana is on a line of her own for this)
    const own = await line(server.port);
    await a.context.close();
    a = await enter(chrome, by(links.a, own));
    const id = await bothOpen("plans for june:");
    own.cut();
    await until(async () => (await state(a.page)).phase === "away", "Ana's line is down");
    await a.page.keyboard.type(" book the train");
    await b.page.keyboard.type(" a cabin by the lake");
    await wait(300);
    own.resume();
    await same(id, "plans for june: book the train a cabin by the lake");
    own.close();
    assert.deepEqual(b.errors, []);
  });
});

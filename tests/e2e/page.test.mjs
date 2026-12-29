// A page: two people writing on one sheet of paper, in two real browsers, at the same moment and with the line down.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, launch, noting, objects, plainWall, setUp, shots, startServer, state, until, wait } from "./helpers.mjs";

let server, links, browser, a, b;
mkdirSync(shots, { recursive: true });

/** Every address either browser asks for, from the first moment. */
const asked = new Set();

const pages = async (page) => (await objects(page)).filter((o) => o.props.activity === "page" && !o.boxed).sort((x, y) => x.at - y.at);
const mac = process.platform === "darwin";

/** One person's hands on one page: `nth` is which page, oldest first. */
async function atPage(who, nth = 0) {
  const { page } = who;
  const thing = await until(async () => (await pages(page))[nth], "the page in the room");
  const holder = page.locator(`[data-thing="${thing.id}"] iframe`);
  const frame = await until(async () => (await holder.elementHandle())?.contentFrame(), "the page's frame");
  await frame.locator(".ProseMirror").waitFor();
  const keys = page.keyboard;
  const text = () => frame.evaluate(() => window.__page());
  return {
    page,
    frame,
    keys,
    holder,
    text,
    lines: async () => (await text()).split("\n"),
    /** the page as it looks: every line with what kind of line it is and what is bold */
    drawn: () =>
      frame.evaluate(() =>
        [...document.querySelector(".ProseMirror").children]
          .map((line) => {
            const kind = line.className.trim() || line.localName;
            return `<${kind}>${(line.querySelector("button + p") ?? line).innerHTML.replace(/<br[^>]*>/g, "")}</${kind}>`;
          })
          .join("\n"),
      ),
    tool: (label) => frame.locator(`#tools button[aria-label="${label}"]`).click(),
    /** put the caret after some words (or before them) */
    async caret(words, side = "after") {
      const spot = await frame.evaluate(
        ([words, side]) => {
          const walk = document.createTreeWalker(document.querySelector(".ProseMirror"), NodeFilter.SHOW_TEXT);
          for (let n; (n = walk.nextNode()); ) {
            const i = n.data.indexOf(words);
            if (i < 0) continue;
            n.parentElement.scrollIntoView({ block: "center" });
            const r = document.createRange();
            r.setStart(n, side === "after" ? i + words.length - 1 : i);
            r.setEnd(n, side === "after" ? i + words.length : i + 1);
            const box = r.getBoundingClientRect();
            return { x: side === "after" ? box.right - 1 : box.left + 1, y: box.top + box.height / 2, w: innerWidth };
          }
        },
        [words, side],
      );
      assert.ok(spot, `"${words}" is on the page`);
      const f = await holder.boundingBox();
      const k = f.width / spot.w;
      await page.mouse.click(f.x + spot.x * k, f.y + spot.y * k);
    },
    /** what the room keeps of it */
    kept: async () => (await pages(page))[nth].props.state,
  };
}
const same = async (x, y, what, ms) =>
  until(async () => {
    const [p, q] = [await x.drawn(), await y.drawn()];
    return p === q && p;
  }, what, ms);

/** The pieces the room keeps of a page, in an order that says nothing. */
const pieces = async (who) => JSON.stringify(Object.entries(await who.kept()).sort());
/**
 * Everything that follows from what was written has been done: neither device has anything left to fold, and both have been
 * told of the last fold. (A device folds two seconds after its own last letter, so the other's may come after one's own.)
 */
const still = (x, y) =>
  until(async () => {
    for (const who of [x, y]) if (!(await who.frame.evaluate(() => window.__still()))) return false;
    const all = await pieces(x);
    return all === (await pieces(y)) && all;
  }, "nothing more is being folded", 15000);

/** A word of several keys, half made: what an input method shows before it is 你好. `then` comes after every key. */
async function putTogether(cdp, then) {
  for (const part of ["n", "ni", "ni h", "ni ha", "ni hao"]) {
    await cdp.send("Input.imeSetComposition", { text: part, selectionStart: part.length, selectionEnd: part.length });
    await then(part);
  }
}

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

describe("a page", () => {
  test("comes out of the drawer for both: an empty sheet, with no tools until somebody writes", async () => {
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("page")');
    ana = await atPage(a);
    ben = await atPage(b);
    assert.deepEqual(await ana.lines(), [""]);
    for (const who of [ana, ben]) assert.equal(await who.frame.locator("button:visible").count(), 0);
    await ana.frame.locator(".ProseMirror").click();
    await until(async () => (await ana.frame.locator("#tools button:visible").count()) === 6, "a small row of tools");
    assert.deepEqual(await ana.frame.locator("#tools button").evaluateAll((all) => all.map((e) => e.getAttribute("aria-label"))), ["heading", "list", "things to tick off", "bold", "italic", "undo"]);
    assert.equal(await ben.frame.locator("button:visible").count(), 0, "not for the one who is only looking");
    assert.deepEqual(await ana.kept(), {}, "looking and clicking leave nothing in the room");
  });

  test("its first line is its name, for both", async () => {
    await ana.keys.type("Two weeks in June");
    for (const who of [a, b]) await until(async () => (await who.page.locator(".activity-page .activity-title").textContent()) === "Two weeks in June", "the name on the strip");
    await until(async () => (await ben.text()) === "Two weeks in June", "the same words for Ben");
  });

  test("lines, a heading, a list and things to tick off, by hand and with the tools", async () => {
    await ana.keys.press("Enter");
    await ana.keys.type("The house is ours from the 6th.");
    await ana.keys.press("Enter");
    await ana.keys.type("Before we go");
    await ana.tool("heading");
    await ana.keys.press("Enter");
    await ana.keys.type("[] book the ferry");
    await ana.keys.press("Enter");
    await ana.keys.type("ask about the plants");
    await ana.keys.press("Enter");
    await ana.keys.press("Enter");
    await ana.keys.type("the ");
    await ana.tool("bold");
    await ana.keys.type("blue");
    await ana.tool("bold");
    await ana.keys.type(" blanket");
    await ana.tool("list");
    await same(ana, ben, "the same for both");
    assert.deepEqual(await ben.lines(), ["Two weeks in June", "The house is ours from the 6th.", "Before we go", "[ ] book the ferry", "[ ] ask about the plants", "- the blue blanket"]);
    assert.match(await ben.drawn(), /<h2>Before we go<\/h2>/);
    assert.match(await ben.drawn(), /the <b>blue<\/b> blanket/);
  });

  test("ticking something off does not mean starting to write, and the other sees it", async () => {
    await ben.frame.getByRole("checkbox", { name: "book the ferry" }).click();
    await until(async () => (await ana.lines()).includes("[x] book the ferry"), "ticked on Ana's page");
    assert.equal(await ben.frame.locator("#tools button:visible").count(), 0, "no tools, and on a phone no keyboard");
    await ana.frame.getByRole("checkbox", { name: "book the ferry" }).click();
    await until(async () => (await ben.lines()).includes("[ ] book the ferry"), "and not after all");
  });

  test("both type in the same line at the same moment, and every word is whole", async () => {
    await ana.caret("The house");
    await ben.caret("the 6th");
    await Promise.all([ana.keys.type(" by the sea with the green door", { delay: 25 }), ben.keys.type(" of June until the evening of the 20th", { delay: 21 })]);
    await same(ana, ben, "the same line for both");
    assert.equal((await ana.lines())[1], "The house by the sea with the green door is ours from the 6th of June until the evening of the 20th.");
  });

  test("and at the very same spot: one after the other, not letter by letter", async () => {
    for (const who of [ana, ben]) {
      await who.caret("the blue blanket".slice(-7)); // the end of the last line
      await who.page.keyboard.press(mac ? "Meta+ArrowRight" : "End");
    }
    await Promise.all([ana.keys.type(" and-the-old-map", { delay: 30 }), ben.keys.type(" or-the-red-one", { delay: 30 })]);
    await same(ana, ben, "the same line for both");
    const line = (await ana.lines()).at(-1);
    assert.ok([" and-the-old-map or-the-red-one", " or-the-red-one and-the-old-map"].some((end) => line === "- the blue blanket" + end), line);
  });

  test("undo takes back only what you did yourself", async () => {
    const before = await ben.drawn();
    await wait(700); // (a pause, so that what comes now is undone by itself)
    await ana.caret("ask about");
    await ana.keys.type(" watering");
    await until(async () => /watering/.test(await ben.text()), "Ana's word");
    await ben.caret("watering");
    await ben.keys.type(" all");
    await until(async () => /watering all the plants/.test(await ana.text()), "Ben's word right after it");
    await ana.tool("undo");
    await until(async () => (await ben.lines()).includes("[ ] ask about all the plants"), "Ana's word gone, Ben's still there");
    await ben.keys.press("ControlOrMeta+z");
    await until(async () => (await same(ana, ben, "the same")) === before, "as it was");
    // Ben undoes everything he ever wrote here, and more: Ana's words are not his to take
    for (let i = 0; i < 25; i++) await ben.keys.press("ControlOrMeta+z");
    await until(async () => /The house by the sea with the green door is ours from the 6th\.$/m.test(await ana.text()), "only Ben's words gone");
    for (let i = 0; i < 25; i++) await ben.keys.press("ControlOrMeta+Shift+z"); // and he can put them all back
    await until(async () => (await ben.lines()).includes("[ ] ask about all the plants"), "the last of them too");
    await ben.keys.press("ControlOrMeta+z");
    await until(async () => (await same(ana, ben, "the same")) === before, "as it was");
  });
});

describe("the other person's caret", () => {
  test("is there with their name while they write, where they write, and gone when they stop", async () => {
    const mark = ana.frame.locator("#theirs");
    await until(async () => (await mark.evaluate((e) => getComputedStyle(e).opacity)) === "0", "nobody writing");
    await ben.caret("ask about");
    await wait(300);
    assert.equal(await mark.evaluate((e) => e.classList.contains("here")), false, "clicking about is not writing");
    await ben.keys.type(" all", { delay: 30 });
    await until(async () => (await mark.evaluate((e) => getComputedStyle(e).opacity)) === "1", "Ben's caret on Ana's page");
    assert.equal(await mark.textContent(), "Ben");
    const off = await until(
      () =>
        ana.frame.evaluate(() => {
          const walk = document.createTreeWalker(document.querySelector(".ProseMirror"), NodeFilter.SHOW_TEXT);
          for (let n; (n = walk.nextNode()); ) {
            const i = n.data.indexOf("about all");
            if (i < 0) continue;
            const r = document.createRange();
            r.setStart(n, i + 8);
            r.setEnd(n, i + 9);
            const [t, m] = [r.getBoundingClientRect(), document.querySelector("#theirs").getBoundingClientRect()];
            return { x: Math.abs(m.left + 1 - t.right), y: Math.abs(m.top - t.top) };
          }
        }),
      "where it is",
    );
    assert.ok(off.x < 1.5 && off.y < 2, `right after his last letter: ${JSON.stringify(off)}`);
    assert.equal(await mark.evaluate((e) => getComputedStyle(e).animationName), "none", "it does not blink");
    await ana.page.screenshot({ path: join(shots, "page-both.png") });
    assert.equal(await ben.frame.locator("#theirs.here").count(), 0, "he does not see his own");
    await until(async () => (await mark.evaluate((e) => getComputedStyle(e).opacity)) === "0", "gone when he stops", 5000);
    // and the room has kept nothing about it: only the writing, as it always is
    for (const [k, v] of Object.entries(await ana.kept())) assert.ok(/^u:[ab][0-9a-z]{16}$/.test(k) && typeof v === "string", k);
    await ben.keys.press("ControlOrMeta+z");
    await until(async () => /ask about the plants/.test(await ana.text()), "as it was");
  });
});

describe("nothing written is lost", () => {
  test("Ben's line goes down; both go on writing, in the same line too; and it is all there when he is back", async () => {
    await b.context.setOffline(true);
    await b.page.evaluate(() => window.dispatchEvent(new Event("offline")));
    await ben.caret("book the ferry");
    await ben.keys.type(", the late one if there is room for the car", { delay: 4 });
    await ben.keys.press("Enter");
    await ben.keys.type("write to the owner");
    // meanwhile Ana makes that very line a heading, joins it to the one above, and writes in it herself
    await ana.caret("book the ferry", "before");
    await ana.keys.press(mac ? "Meta+ArrowLeft" : "Home");
    await ana.keys.press("Backspace"); // a plain line first…
    await ana.keys.press("Backspace"); // …then one with the line above
    await ana.keys.type(": ");
    await until(async () => (await ana.lines()).some((l) => /Before we go: book the ferry/.test(l)), "joined on Ana's side");
    await wait(1200);
    const alone = await ben.text();
    assert.match(alone, /\[ \] book the ferry, the late one/, "he goes on with the page as he had it");
    await b.context.setOffline(false);
    await same(ana, ben, "the same page again", 15000);
    const text = await ana.text();
    assert.match(text, /Before we go: book the ferry, the late one if there is room for the car\n\[ \] write to the owner/);
  });

  test("it is all there after both have closed it and come in again, and looking changes nothing", async () => {
    const kept = await still(ana, ben);
    const before = await ana.drawn();
    const sent = [];
    for (const who of [a, b]) who.page.on("websocket", (s) => s.on("framesent", (f) => /"t":"ops"/.test(String(f.payload)) && sent.push(f.payload)));
    for (const who of [a, b]) {
      await who.page.reload();
      await who.page.waitForFunction(() => window.__room?.().phase === "in");
    }
    [ana, ben] = [await atPage(a), await atPage(b)];
    assert.equal(await same(ana, ben, "the same for both"), before);
    await wait(2600); // (longer than a page waits before it folds, so that one that did so for being looked at would be caught)
    for (const who of [ana, ben]) assert.equal(await pieces(who), kept);
    assert.deepEqual(sent, []);
    assert.equal(await ana.frame.locator("#theirs.here").count(), 0, "nothing says who was here before");
  });

  test("a word typed the moment before closing is kept", async () => {
    let line = "write to the owner";
    for (const [i, word] of [" today", " or", " tomorrow", " at", " noon"].entries()) {
      await ana.caret(line);
      await ana.keys.type(word);
      line += word;
      if (i % 2) await wait(20); // (quicker than any hand; the others do not wait at all)
      await a.page.reload();
      await a.page.waitForFunction(() => window.__room?.().phase === "in");
      ana = await atPage(a);
      await until(async () => (await ana.text()).includes(line), `every letter of "${line}"`, 15000);
      await until(async () => (await ben.text()).includes(line), "for Ben too");
    }
    assert.deepEqual(await until(async () => (await ana.frame.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("page:")))).length === 0 && [], "nothing of it stays behind on the device"), []);
  });

  test("a long evening is folded up while both go on writing, and no letter goes missing", async () => {
    const words = (who, n) => Array.from({ length: n }, (_, i) => `${who}${i}`);
    for (const who of [ana, ben]) {
      await who.caret("write to the owner");
      await who.page.keyboard.press(mac ? "Meta+ArrowRight" : "End");
      await who.page.keyboard.press("Enter");
    }
    let most = 0;
    let fewest = Infinity;
    let busy = true;
    const watch = (async () => {
      while (busy) {
        const n = Object.keys(await ana.kept()).length;
        most = Math.max(most, n);
        if (most > 40) fewest = Math.min(fewest, n);
        await wait(60);
      }
    })();
    const write = async (who, list) => {
      for (const [i, w] of list.entries()) {
        await who.keys.type(`${w} `, { delay: 45 });
        if (i % 12 === 11) await wait(2300); // stops to think, and the device folds
      }
    };
    await Promise.all([write(ana, words("ana", 30)), write(ben, words("ben", 42))]);
    busy = false;
    await watch;
    await same(ana, ben, "the same for both");
    const text = await ben.text();
    for (const w of [...words("ana", 30), ...words("ben", 42)]) assert.equal(text.split(new RegExp(`\\b${w}\\b`)).length, 2, w);
    assert.ok(most > 40 && fewest < 20, `it was folded along the way: ${most} pieces, then ${fewest}`);
    await until(async () => Object.keys(await ana.kept()).length <= 41, "and stays small");
  });

  test("a word being put together by an input method is not disturbed by the other typing in the same line", async () => {
    const cdp = await a.context.newCDPSession(a.page);
    // (he presses before she begins: her letters move the words along, and he would press where they had been a moment before)
    await ben.caret("in June");
    await ana.caret("Two weeks");
    const theirs = ben.keys.type(" or in July", { delay: 40 });
    await putTogether(cdp, () => wait(90));
    await theirs;
    await cdp.send("Input.insertText", { text: "你好" });
    await same(ana, ben, "the same for both");
    assert.equal((await ana.lines())[0], "Two weeks你好 in June or in July");
    await cdp.detach();
  });
});

describe("a sheet of paper and nothing more", () => {
  test("writing pasted from a web page keeps its lines, lists and bold, and leaves the rest behind", async () => {
    const before = asked.size;
    await ana.caret("write to the owner");
    await ana.page.keyboard.press(mac ? "Meta+ArrowRight" : "End");
    await ana.keys.press("Enter");
    const paste = (types) =>
      ana.frame.evaluate((types) => {
        const dt = new DataTransfer();
        for (const [type, text] of Object.entries(types)) dt.setData(type, text);
        document.querySelector(".ProseMirror").dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
      }, types);
    await paste({
      "text/plain": "x",
      "text/html": `<style>p{color:red}</style><h1 style="font-size:90px">Soup</h1><p>for <strong>two</strong>,<br>slowly <img src="https://example.com/spy.gif"></p>
        <ul><li><p>leeks</p></li><li>a <a href="https://example.com">potato</a></li></ul><script>window.bad = 1</script>`,
    });
    await until(async () => /\nSoup\nfor two,\nslowly\s?\n- leeks\n- a potato/.test(await ben.text()), "the recipe, as plain writing");
    assert.match(await ben.drawn(), /<h2>Soup<\/h2>\n<p>for <b>two<\/b>/);
    assert.equal(await ana.frame.locator(".ProseMirror img, .ProseMirror a, .ProseMirror [style]").count(), 0);
    assert.ok([...asked].slice(before).every((u) => !/example\.com/.test(u)), "nothing was fetched from anywhere");
    // too much for one page says so, and changes nothing
    const was = await ana.text();
    await paste({ "text/plain": "word ".repeat(30_000) });
    await until(async () => (await ana.frame.locator("#word").textContent()) === "That is too much for one page.", "a plain word about it");
    assert.equal(await ana.text(), was);
  });

  test("the tools go away when the writing stops", async () => {
    await ana.caret("Soup");
    await until(async () => (await ana.frame.locator("#tools button:visible").count()) === 6, "tools");
    await ana.page.mouse.click(30, 300); // somewhere else in the room
    await until(async () => (await ana.frame.locator("#tools button:visible").count()) === 0, "no tools");
  });

  test("a room can have several pages, each with its own name and its own words", async () => {
    await b.page.click(".drawer-btn");
    await b.page.click('.pull:has-text("page")');
    await until(async () => (await pages(a.page)).length === 2, "two pages");
    const [anas, bens] = [await atPage(a, 1), await atPage(b, 1)];
    await bens.frame.locator(".ProseMirror").click();
    await bens.keys.type("Dear Ana");
    await until(async () => (await anas.text()) === "Dear Ana", "the second page");
    await until(async () => (await a.page.locator(".activity-page .activity-title").allTextContents()).sort().join() === "Dear Ana,Two weeks你好 in June or in July", "a name each");
    assert.ok(!(await ana.text()).includes("Dear Ana"));
  });

  test("a page with no space left says so once, keeps what was written on the screen, and keeps it for good when there is space", async () => {
    const [anas, bens] = [await atPage(a, 1), await atPage(b, 1)];
    // fill the room's space for this page to a few letters from the brim
    const fill = (patch) => anas.frame.evaluate((patch) => window.parent.postMessage({ t: "patch", patch }, "*"), patch);
    for (let i = 0; i < 4; i++) await fill({ [`e:filler${i}`]: "x".repeat(240_000) });
    const left = 1024 * 1024 - 40 - Buffer.byteLength(JSON.stringify({ ...(await anas.kept()), ...Object.fromEntries([0, 1, 2, 3].map((i) => [`e:filler${i}`, "x".repeat(240_000)])) }));
    await fill({ "e:last": "x".repeat(left) });
    await until(async () => "e:last" in (await bens.kept()), "a full page");
    await anas.caret("Dear Ana");
    await anas.keys.press(mac ? "Meta+ArrowRight" : "End");
    await anas.keys.type(", one more thing", { delay: 20 });
    await until(async () => /no more space/.test(await anas.frame.locator("#word:visible").textContent()), "told in plain words");
    assert.equal(await anas.text(), "Dear Ana, one more thing");
    await wait(1500);
    assert.equal(await bens.text(), "Dear Ana");
    await fill(Object.fromEntries([0, 1, 2, 3, "last"].map((i) => [i === "last" ? "e:last" : `e:filler${i}`, null])));
    await until(async () => (await bens.text()) === "Dear Ana, one more thing", "all of it, once there is space", 12000);
    for (let i = 0; i < 16; i++) await anas.keys.press("Backspace");
    await until(async () => (await bens.text()) === "Dear Ana", "and on it goes");
  });

  test("everything it needs comes from the room itself, and there were no errors", async () => {
    const ours = [server.base, (await state(a.page)).actOrigin].map((u) => new URL(u).host).sort();
    const hosts = [...new Set([...asked].map((u) => new URL(u)).filter((u) => /^(https?|wss?):$/.test(u.protocol)).map((u) => u.host))].sort();
    assert.deepEqual(hosts, ours);
    const real = (list) => list.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket connection/.test(e)); // (Ben's line was down for a while)
    assert.deepEqual(real(a.errors), []);
    assert.deepEqual(real(b.errors), []);
  });
});

describe("elsewhere", () => {
  test("on a phone the whole sheet fits, and a finger can write and tick things off", async () => {
    const phone = await enter(browser, links.b, { viewport: { width: 390, height: 780 }, touch: true });
    const cdp = await phone.context.newCDPSession(phone.page);
    const fingers = (type, pts) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: pts.map(([x, y], i) => ({ x, y, id: i })) });
    const hers = await atPage(phone);
    // closer, with two fingers on the strip above it, until it is as wide as the phone
    let f = await hers.holder.boundingBox();
    for (let tries = 0; f.width < 330 && tries < 8; tries++) {
      const k = Math.min(1.5, 370 / f.width);
      const y = f.y - 8;
      const at = (d) => [[195 - 50 * d, y], [195 + 50 * d, y]];
      await fingers("touchStart", at(1));
      for (let i = 1; i <= 8; i++) await fingers("touchMove", at(1 + ((k - 1) * i) / 8));
      await fingers("touchEnd", []);
      await wait(400);
      f = await hers.holder.boundingBox();
    }
    const scale = f.width / (await hers.frame.evaluate(() => innerWidth));
    assert.ok(f.width >= 330 && f.width <= 391, `it can be seen from edge to edge: ${Math.round(f.width)}`);
    const box = await hers.frame.getByRole("checkbox").first().evaluate((e) => e.getBoundingClientRect().width);
    assert.ok(box * scale >= 24, `a box is big enough for a finger: ${Math.round(box * scale)}px`);
    const ticked = (await ana.text()).split("[x]").length;
    await hers.frame.getByRole("checkbox").first().tap();
    await until(async () => (await ana.text()).split("[x]").length === ticked + 1, "ticked with a finger");
    assert.equal(await hers.frame.evaluate(() => document.activeElement?.closest(".ProseMirror") ?? null), null, "no keyboard came up for that");
    await hers.frame.locator(".ProseMirror > :nth-child(2)").tap();
    await phone.page.keyboard.type("hello ");
    await until(async () => /hello /.test((await ana.lines())[1]), "written with a thumb");
    await phone.page.screenshot({ path: join(shots, "page-phone.png") });
    await phone.context.close();
  });

  test("in Safari's engine: writing, a list, undo, and the other's words arriving in the same line", async () => {
    const safari = await launch("webkit");
    try {
      const c = await enter(safari, links.b, { prepare: plainWall });
      const hers = await atPage(c, 1);
      await until(async () => (await hers.text()) === "Dear Ana", "the page as it was left");
      const anas = await atPage(a, 1);
      await hers.caret("Dear Ana");
      await hers.keys.press(mac ? "Meta+ArrowRight" : "End");
      await anas.caret("Dear");
      await Promise.all([hers.keys.type(", hello from here", { delay: 30 }), anas.keys.type("est", { delay: 60 })]);
      await until(async () => (await anas.text()) === "Dearest Ana, hello from here", "both in one line");
      await hers.keys.press("Enter");
      await hers.keys.type("- one");
      await hers.keys.press("Enter");
      await hers.keys.type("two");
      await wait(700);
      await hers.keys.type(" three");
      await hers.keys.press("Meta+z");
      await until(async () => (await anas.lines()).join("|") === "Dearest Ana, hello from here|- one|- two", "a list, and only the last words undone");
      await same(anas, hers, "the same for both");
      assert.deepEqual(c.errors, []);
      await c.page.screenshot({ path: join(shots, "page-safari.png") });
    } finally {
      await safari.close();
    }
  });
});

describe("a word that takes several keys, while the other is in the same line", () => {
  let cdp, hers, his;
  /** Ben does something, and her page has been told of it. */
  const reached = async (does) => {
    const was = new Set(Object.keys(await his.kept()));
    await does();
    const piece = await until(async () => Object.keys(await his.kept()).find((k) => k.startsWith("u:b") && !was.has(k)), "it is in the room");
    await until(() => hers.frame.evaluate((k) => window.__came.has(k), piece), "it has come to her");
  };
  const begin = async () => {
    await hers.frame.locator(".ProseMirror").click();
    await hers.keys.press("ControlOrMeta+a");
    for (let i = 0; i < 2; i++) await hers.keys.press("Backspace"); // (the second for what kind of line it was)
    await hers.keys.type("Soup");
    await hers.keys.press("Enter");
    await hers.keys.type("cut the leeks very small");
    await hers.keys.press("Enter");
    await hers.keys.type("and stir");
    await same(hers, his, "the same page to begin with");
  };

  before(async () => {
    const nth = (await pages(a.page)).length; // a page of its own
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("page")');
    [hers, his] = [await atPage(a, nth), await atPage(b, nth)];
    cdp = await a.context.newCDPSession(a.page);
    await hers.frame.evaluate(() => {
      window.__came = new Set();
      window.addEventListener("message", (e) => Object.keys(e.data?.patch ?? {}).forEach((k) => window.__came.add(k)));
    });
  });

  // Each of these used to leave every half of it on the page, for both: "leeksnni hni hao你好". The browser drops a word it is
  // putting together when the line is written anew under it, and only words at the very end of the line did not do that.
  const x = () => his.keys.type("x");
  for (const [what, at, does, want] of [
    ["writes in a word after it", ["very sm"], x, "cut the leeks你好! very smxxxxxall"],
    ["writes in a word before it", ["cut th"], x, "cut thxxxxxe leeks你好! very small"],
    ["writes at the end of it", ["small"], x, "cut the leeks你好! very smallxxxxx"],
    ["makes it a heading, and plain again, and a heading", ["cut the"], () => his.tool("heading"), "cut the leeks你好! very small"],
    ["breaks it in two before her word", ["cut the"], () => his.keys.press("Enter"), "cut the\n\n\n\n\n leeks你好! very small"],
  ]) {
    test(`the other ${what}, after every key`, async () => {
      await begin();
      await his.caret(...at);
      await hers.caret("leeks");
      await putTogether(cdp, () => reached(does));
      await cdp.send("Input.insertText", { text: "你好" });
      await hers.keys.type("!"); // her caret is still behind her word
      await until(async () => (await hers.text()) === (await his.text()) && (await hers.frame.evaluate(() => window.__still())), "all of it, for both");
      assert.equal(await hers.text(), `Soup\n${want}\nand stir`);
      await same(hers, his, "and it looks the same");
    });
  }

  test("what is written in her line comes when the word is done, though she types nothing more; other lines do not wait", async () => {
    await begin();
    await hers.caret("leeks");
    await cdp.send("Input.imeSetComposition", { text: "ni", selectionStart: 2, selectionEnd: 2 });
    await his.caret("and stir");
    await reached(() => his.keys.type(" well"));
    await until(async () => (await hers.lines())[2] === "and stir well", "his words in another line, at once");
    await until(async () => (await his.lines())[1] === "cut the leeksni very small", "her half of a word is no secret");
    await his.caret("cut", "before");
    await reached(() => his.keys.type("now "));
    assert.equal((await hers.lines())[1], "cut the leeksni very small");
    await cdp.send("Input.insertText", { text: "你" });
    await until(async () => (await hers.text()) === "Soup\nnow cut the leeks你 very small\nand stir well", "his words in her line");
    await same(hers, his, "the same for both");
  });

  test("a word she gives up halfway, by pressing somewhere else or a tool, does not keep his words away", async () => {
    for (const [gives, want] of [
      [() => hers.caret("small"), "now cut the leeksni very small"],
      [() => hers.tool("heading"), "now cut the leeksni very small"],
      [() => hers.tool("undo"), /^now cut the leeks/],
      [() => a.page.mouse.click(30, 300), "now cut the leeksni very small"],
    ]) {
      await begin();
      await his.caret("cut", "before");
      await hers.caret("leeks");
      for (const part of ["n", "ni"]) await cdp.send("Input.imeSetComposition", { text: part, selectionStart: part.length, selectionEnd: part.length });
      await gives();
      await reached(() => his.keys.type("now "));
      const line = await until(async () => /^now /.test((await hers.lines())[1]) && (await hers.lines())[1], "his words, though the browser never said that hers was over");
      typeof want === "string" ? assert.equal(line, want) : assert.match(line, want);
      await same(hers, his, "the same for both");
    }
    assert.deepEqual(a.errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket connection/.test(e)), []);
  });
});

// The room, used by two people in two real browsers.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, holdEnter, launch, objects, setUp, startServer, state, wait } from "./helpers.mjs";

let server, links, browser, a, b;

const until = async (fn, what, ms = 5000) => {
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
const find = async (page, pred) => (await objects(page)).find(pred);
const box = async (page, id) => page.locator(`[data-thing="${id}"]`).boundingBox();
const paste = (page, text) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);

before(async () => {
  server = await startServer();
  browser = await launch();
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("getting in", () => {
  test("a stranger sees a closed door and learns nothing", async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    const res = await page.goto(server.base + "/");
    assert.equal(res.status(), 401);
    const text = await page.textContent("body");
    assert.match(text, /private place/);
    await ctx.close();
  });

  test("the first visit makes the room and hands out two private links", async () => {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(server.setupLink());
    await page.fill("#a", "Ana");
    await page.fill("#b", "Ben");
    await page.click("button.wide");
    await page.waitForSelector("#done:not([hidden])");
    links = { a: await page.textContent("#a-link"), b: await page.textContent("#b-link") };
    assert.match(links.a, /\/enter\?k=/);
    assert.notEqual(links.a, links.b);
    // the person who set it up is already signed in
    await page.click("#enter");
    await page.waitForFunction(() => window.__room?.().phase === "in");
    assert.equal((await state(page)).me, "a");
    assert.equal(await page.title(), "Ana & Ben");
    // and the setup link is now dead
    const again = await page.goto(server.setupLink());
    assert.equal(again.status(), 401);
    await ctx.close();
  });

  test("day one: two faces, one welcome note and the room's own furniture, nothing else", async () => {
    a = await enter(browser, links.a);
    const things = await objects(a.page);
    assert.deepEqual(things.filter((o) => o.type !== "piece").map((o) => o.type).sort(), ["note", "tile", "tile"]);
    assert.match(await a.page.textContent(".thing-note"), /welcome home/);
    // entering is silent: no camera, no microphone, and nothing to type into while alone
    const s = await state(a.page);
    assert.equal(s.cam, false);
    assert.equal(s.mic, false);
    assert.equal(await a.page.locator(".speak input").count(), 0);
    assert.equal(await a.page.locator(".tile.away").count(), 1);
  });

  test("when the other arrives, each sees the other is here", async () => {
    b = await enter(browser, links.b);
    await until(async () => (await a.page.locator(".tile.here").count()) === 2, "both faces marked here");
    assert.equal(await a.page.getAttribute(".speak input", "placeholder"), "type to Ben…");
    assert.equal(await b.page.getAttribute(".speak input", "placeholder"), "type to Ana…");
  });
});

describe("arranging", () => {
  let noteId;

  test("a note written by one appears for the other as it is typed", async () => {
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("note")');
    await a.page.locator(".note textarea").pressSequentially("pasta tonight?");
    const note = await until(() => find(b.page, (o) => o.type === "note" && o.props.text === "pasta tonight?"), "note on the other screen");
    noteId = note.id;
    assert.equal(note.by, "a");
    await a.page.keyboard.press("Escape");
    assert.match(await b.page.textContent(`[data-thing="${noteId}"]`), /pasta tonight\?/);
  });

  test("dragging it moves it on both screens", async () => {
    const before = await box(a.page, noteId);
    const from = { x: before.x + before.width / 2, y: before.y + before.height / 2 };
    await a.page.mouse.move(from.x, from.y);
    await a.page.mouse.down();
    await a.page.mouse.move(from.x + 180, from.y + 90, { steps: 8 });
    await a.page.mouse.up();
    const mine = await box(a.page, noteId);
    assert.ok(Math.abs(mine.x - before.x - 180) < 3, `moved ${mine.x - before.x}px`);
    await until(async () => Math.abs((await box(b.page, noteId)).x - mine.x) < 2, "same place on the other screen");
    const [oa, ob] = [await find(a.page, (o) => o.id === noteId), await find(b.page, (o) => o.id === noteId)];
    assert.deepEqual([oa.x, oa.y], [ob.x, ob.y]);
  });

  test("nothing can be dragged out of the room", async () => {
    const start = await box(a.page, noteId);
    await a.page.mouse.move(start.x + 30, start.y + 30);
    await a.page.mouse.down();
    await a.page.mouse.move(5, 5, { steps: 6 });
    await a.page.mouse.move(-400, -400, { steps: 4 });
    await a.page.mouse.up();
    await wait(200);
    const o = await find(b.page, (x) => x.id === noteId);
    assert.ok(o.x + o.w / 2 >= 0 && o.y + o.h / 2 >= 0, `centre stayed inside: ${o.x},${o.y}`);
    await a.page.keyboard.press("Meta+z"); // and undo puts it back
    await until(async () => Math.abs((await box(a.page, noteId)).x - start.x) < 2, "undo restored the place");
  });

  test("resizing and turning work, and reach the other screen", async () => {
    const o0 = await find(a.page, (x) => x.id === noteId);
    await a.page.keyboard.press("Escape");
    // near a corner, but far enough in that a note at its steepest tilt is still under the pointer
    await a.page.click(`[data-thing="${noteId}"]`, { position: { x: 12, y: 12 } });
    const h = await a.page.locator(".handle.resize").boundingBox();
    await a.page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
    await a.page.mouse.down();
    await a.page.mouse.move(h.x + 90, h.y + 70, { steps: 6 });
    await a.page.mouse.up();
    const o1 = await until(async () => {
      const o = await find(b.page, (x) => x.id === noteId);
      return o.w > o0.w + 40 ? o : null;
    }, "bigger on the other screen");
    assert.ok(o1.h > o0.h + 30);
    const r = await a.page.locator(".handle.rotate").boundingBox();
    await a.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    await a.page.mouse.down();
    await a.page.mouse.move(r.x + 140, r.y + 60, { steps: 6 });
    await a.page.mouse.up();
    await until(async () => Math.abs((await find(b.page, (x) => x.id === noteId)).rot - o0.rot) > 10, "turned on the other screen");
    await a.page.keyboard.press("Escape");
  });

  test("pasting words makes a note; pasting a picture makes a photo both can see", async () => {
    await a.page.mouse.click(40, 40);
    await paste(a.page, "remember the umbrella");
    await until(() => find(b.page, (o) => o.type === "note" && o.props.text === "remember the umbrella"), "pasted note");

    await a.page.evaluate(async () => {
      const c = document.createElement("canvas");
      c.width = 320;
      c.height = 200;
      const g = c.getContext("2d");
      g.fillStyle = "#6f9fb8";
      g.fillRect(0, 0, 320, 200);
      g.fillStyle = "#fff";
      g.fillRect(40, 40, 80, 80);
      const blob = await new Promise((r) => c.toBlob(r, "image/png"));
      const dt = new DataTransfer();
      dt.items.add(new File([blob], "us.png", { type: "image/png" }));
      window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
    });
    const photo = await until(() => find(b.page, (o) => o.type === "photo"), "photo on the other screen");
    assert.ok(Math.abs(photo.props.ar - 1.6) < 0.01);
    await until(() => b.page.$eval(`[data-thing="${photo.id}"] img`, (img) => img.complete && img.naturalWidth === 320), "the other person can load the picture");
    // a stranger cannot fetch it
    const res = await fetch(`${server.base}/assets/${photo.props.asset}`);
    assert.equal(res.status, 401);
  });

  test("stickers come out of the drawer", async () => {
    await b.page.click(".drawer-btn");
    await b.page.click('.pull:has-text("sticker")');
    await b.page.click('.sticker-grid button[aria-label="moon"]');
    const s = await until(() => find(a.page, (o) => o.type === "sticker"), "sticker on the other screen");
    assert.equal(s.props.kind, "art:moon");
    assert.equal(s.by, "b");
    assert.equal(await a.page.locator(`[data-thing="${s.id}"] img`).count(), 1);
  });
});

describe("nothing is lost", () => {
  test("putting away moves a thing to the box, where either can take it out", async () => {
    const note = await find(a.page, (o) => o.type === "note" && o.props.text === "pasta tonight?");
    // Ben puts Ana's note away
    await b.page.evaluate((id) => window.__pick(id), note.id);
    await b.page.click('.toolbar button[aria-label="put away in the box"]');
    await until(async () => (await a.page.locator(`[data-thing="${note.id}"]`).count()) === 0, "gone from the room on both screens");
    assert.ok((await find(a.page, (o) => o.id === note.id)).boxed, "still exists, in the box");

    await b.page.click(".drawer-btn");
    await b.page.click('.pull:has-text("the box")');
    assert.equal(await b.page.locator(".box-list li").count(), 1);
    assert.match(await b.page.textContent(".box-list li"), /Ana's/);
    // it is not his, so he is not offered a way to erase it
    assert.equal(await b.page.locator('.box-list button[aria-label="erase"]').count(), 0);
    await b.page.click('.box-list button:has-text("take out")');
    await until(async () => (await a.page.locator(`[data-thing="${note.id}"]`).count()) === 1, "back in the room");
  });

  test("only the person who added a thing can erase it, and it takes two taps, with time to read in between", async () => {
    const note = await find(a.page, (o) => o.type === "note" && o.props.text === "remember the umbrella");
    await a.page.evaluate((id) => window.__pick(id), note.id); // (it may be lying under the photo)
    await a.page.keyboard.press("Backspace"); // the keyboard only ever puts away
    await until(async () => (await find(b.page, (o) => o.id === note.id))?.boxed, "put away, not erased");
    await a.page.click(".drawer-btn");
    const [bin, sure] = [a.page.locator('.box-list button[aria-label="erase"]'), a.page.getByText("erase for good?")];
    for (const [how, press] of [
      ["a double click", (...at) => a.page.mouse.dblclick(...at)],
      ["two quick taps", async (...at) => (await a.page.mouse.click(...at), await a.page.mouse.click(...at))],
      ["Enter held too long", async () => (await bin.focus(), await holdEnter(a.page))],
      ["one press", () => bin.click()],
    ]) {
      await a.page.click('.pull:has-text("the box")');
      await bin.hover(); // (which waits until the drawer has come to rest)
      const { x, y, width, height } = await bin.boundingBox();
      await press(x + width / 2, y + height / 2);
      await sure.waitFor();
      await wait(600);
      assert.ok(await find(b.page, (o) => o.id === note.id), `${how} only asks`);
      if (how !== "one press") await a.page.getByLabel("back to the drawer").click();
    }
    await sure.click();
    await until(async () => !(await find(b.page, (o) => o.id === note.id)), "erased for both");
    await a.page.keyboard.press("Escape");
  });

  test("faces cannot be put away", async () => {
    await a.page.click('[data-thing="tile-a"]', { position: { x: 30, y: 30 } });
    assert.equal(await a.page.locator(".toolbar").count(), 0);
    await a.page.keyboard.press("Backspace");
    await wait(150);
    assert.equal((await find(b.page, (o) => o.id === "tile-a")).boxed, null);
    await a.page.keyboard.press("Escape");
  });
});

describe("one talks, the other types", () => {
  test("typed words appear beside the typer's face on both screens, then fade", async () => {
    await b.page.fill(".speak input", "can't talk, I'm in the library");
    await b.page.keyboard.press("Enter");
    await until(async () => (await a.page.locator('.bubbles[data-from="b"] .bubble').count()) === 1, "bubble by Ben's face on Ana's screen");
    assert.match(await a.page.textContent('.bubbles[data-from="b"] .bubble'), /in the library/);
    await until(async () => (await b.page.locator('.bubbles[data-from="b"] .bubble').count()) === 1, "and by his own face on his screen");
    assert.equal(await a.page.locator('.bubbles[data-from="a"] .bubble').count(), 0);
    assert.equal(await b.page.inputValue(".speak input"), "");
    // it is not part of the room: nothing was added
    assert.ok(!(await find(a.page, (o) => o.props?.text?.includes("library"))));
  });

  test("starting to type anywhere goes to the typing bar", async () => {
    await a.page.mouse.click(40, 40);
    await a.page.keyboard.type("ok!");
    assert.equal(await a.page.inputValue(".speak input"), "ok!");
    await a.page.keyboard.press("Enter");
    await until(async () => (await b.page.locator('.bubbles[data-from="a"] .bubble').count()) === 1, "Ana's reply by her face");
  });

  test("a bubble can be kept: it becomes a note on the wall", async () => {
    await a.page.click('.bubbles[data-from="b"] .bubble button[aria-label="keep this as a note"]');
    const note = await until(() => find(b.page, (o) => o.type === "note" && o.props.text.includes("library")), "the kept note");
    assert.equal(note.by, "a");
    assert.equal(await a.page.locator('.bubbles[data-from="b"] .bubble').count(), 0);
  });
});

describe("chess", () => {
  const board = (page) => page.frameLocator('iframe[title="Chess"]');
  let chessId;

  test("comes out of the drawer for both", async () => {
    await a.page.keyboard.press("Escape");
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("chess")');
    const chess = await until(() => find(b.page, (o) => o.type === "activity" && o.props.activity === "chess"), "chess on the other screen");
    chessId = chess.id;
    await board(a.page).locator('[data-sq="e2"]').waitFor();
    await board(b.page).locator('[data-sq="e2"]').waitFor();
    assert.match(await board(a.page).locator("#status").textContent(), /whoever moves first plays white/);
  });

  test("a move by one shows on the other's board, and turns are kept", async () => {
    await board(a.page).locator('[data-sq="e2"]').click();
    await board(a.page).locator('[data-sq="e4"]').click();
    await until(async () => (await board(b.page).locator('[data-sq="e4"] .piece.w').count()) === 1, "white pawn on e4 for Ben");
    assert.match(await board(b.page).locator("#status").textContent(), /your move/);
    assert.match(await board(a.page).locator("#status").textContent(), /Ben's move/);
    // Ana cannot move again, nor move Ben's pieces
    await board(a.page).locator('[data-sq="d2"]').click();
    await board(a.page).locator('[data-sq="d4"]').click();
    await board(a.page).locator('[data-sq="e7"]').click();
    await board(a.page).locator('[data-sq="e5"]').click();
    await wait(200);
    assert.deepEqual((await find(b.page, (o) => o.id === chessId)).props.state.moves, ["e4"]);
    // Ben, who plays black, sees the board from his side and replies
    const first = await board(b.page).locator(".sq").first().getAttribute("data-sq");
    assert.equal(first, "h1");
    await board(b.page).locator('[data-sq="e7"]').click();
    await board(b.page).locator('[data-sq="e5"]').click();
    await until(async () => (await board(a.page).locator('[data-sq="e5"] .piece.b').count()) === 1, "black pawn on e5 for Ana");
  });

  test("the activity is shut in its frame: it cannot reach the room", async () => {
    const frame = a.page.frames().find((f) => f.url().includes("/chess/"));
    const result = await frame.evaluate(async (base) => {
      const out = {};
      try {
        out.parent = String(window.parent.document.title);
      } catch (e) {
        out.parent = "blocked";
      }
      try {
        const r = await fetch(base + "/api/link", { credentials: "include" });
        out.fetch = r.status;
      } catch (e) {
        out.fetch = "blocked";
      }
      try {
        const ws = new WebSocket(base.replace("http", "ws") + "/ws");
        out.ws = await new Promise((r) => {
          ws.onopen = () => r("open");
          ws.onerror = () => r("blocked");
          ws.onclose = () => r("blocked");
        });
      } catch (e) {
        out.ws = "blocked";
      }
      return out;
    }, server.base);
    assert.deepEqual(result, { parent: "blocked", fetch: "blocked", ws: "blocked" });
  });

  test("the game is still there after the room's server restarts", async () => {
    await wait(700); // let the save land
    const dataDir = server.data;
    const port = server.port;
    await server.stop();
    await until(async () => (await state(a.page)).phase === "away", "devices notice the room is gone");
    server = await startServer({ data: dataDir, port });
    await until(async () => (await state(a.page)).phase === "in" && (await state(b.page)).phase === "in", "devices find the room again", 15000);
    const chess = await find(a.page, (o) => o.id === chessId);
    assert.deepEqual(chess.props.state.moves, ["e4", "e5"]);
    assert.equal(chess.props.state.white, "a");
    await until(async () => (await board(a.page).locator('[data-sq="e5"] .piece.b').count()) === 1, "the board shows the saved game");
    assert.ok(await find(a.page, (o) => o.type === "photo"), "the photo is still there too");
  });

  test("a move can be left for the other to find later", async () => {
    await b.context.close();
    await until(async () => (await a.page.locator(".tile.away").count()) === 1, "Ben has left");
    await board(a.page).locator('[data-sq="g1"]').click();
    await board(a.page).locator('[data-sq="f3"]').click();
    await wait(300);
    b = await enter(browser, links.b);
    await until(async () => (await board(b.page).locator('[data-sq="f3"] .piece.w').count()) === 1, "Ben finds the move waiting");
    assert.match(await board(b.page).locator("#status").textContent(), /your move/);
  });
});

describe("seeing what the other sees", () => {
  test("looking closely at a photo can be followed", async () => {
    const photo = await find(a.page, (o) => o.type === "photo");
    // Ben follows Ana by tapping her name
    await b.page.click('[data-thing="tile-a"] button.tile-name');
    await until(async () => !!(await state(b.page)).following, "Ben is following");
    await a.page.evaluate((id) => window.__pick(id), photo.id); // (it may be lying under the chess board)
    await a.page.click('.toolbar button[aria-label="look closer"]');
    await a.page.waitForSelector(".lightbox img");
    await until(async () => (await b.page.locator(".lightbox img").count()) === 1, "Ben is shown the same photo");
    await a.page.click(".lightbox");
    await until(async () => (await b.page.locator(".lightbox").count()) === 0, "and it closes for him too");
    await b.page.click(".notice.tap");
    assert.equal((await state(b.page)).following, null);
  });

  test("the other person's pointer is visible", async () => {
    await a.page.mouse.move(300, 520); // a bare patch of wall
    await until(async () => (await b.page.locator(".cursor").count()) === 1, "Ana's pointer on Ben's screen");
    assert.equal(await b.page.textContent(".cursor-name"), "Ana");
  });
});

describe("no errors along the way", () => {
  test("neither browser logged an error", () => {
    // the restart test drops the line on purpose, and the frame test tries (and fails) to break out on purpose
    const real = (list) => list.filter((e) => !/WebSocket|ERR_CONNECTION_REFUSED|Failed to load resource|Content Security Policy/.test(e));
    assert.deepEqual(real(a.errors), []);
    assert.deepEqual(real(b.errors), []);
  });
});

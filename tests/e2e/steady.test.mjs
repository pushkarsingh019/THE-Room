// Bad lines and busy activities, in real browsers.
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, launch, objects, setUp, startServer, state, wait } from "./helpers.mjs";
import { by, line } from "./line.mjs";

let server, links, wire, browser, a, b;

const until = async (fn, what, ms = 8000) => {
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

before(async () => {
  server = await startServer();
  links = await setUp(server);
  // an activity written the plain way docs/activities.md shows, that tells the room about every little thing
  const dir = join(server.data, "activities/chatter");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "manifest.json"), JSON.stringify({ name: "Chatter", icon: "~", w: 300, h: 300 }));
  writeFileSync(
    join(dir, "index.html"),
    `<script type="module">
      import { joinRoom } from "/kit/kit.js";
      const room = await joinRoom();
      let n = 0;
      window.go = () => { const t = setInterval(() => { for (let i = 0; i < 4; i++) room.set({ x: ++n }); if (n >= 2000) clearInterval(t); }, 10); };
    </script>`,
  );
  wire = await line(server.port);
  browser = await launch();
  a = await enter(browser, links.a);
  b = await enter(browser, links.b);
  await wait(1000);
});
after(async () => {
  await browser?.close();
  wire?.close();
  await server?.stop({ wipe: true });
});

describe("keeping steady", () => {
  test("an activity that says something four hundred times a second does not cost anyone the room", async () => {
    await a.page.click(".drawer-btn");
    await a.page.click('.pull:has-text("chatter")');
    const it = await until(async () => (await objects(b.page)).find((o) => o.props.activity === "chatter"), "the activity for both");
    const frame = await until(() => a.page.frames().find((f) => f.url().includes("/chatter/")), "its frame");
    await frame.waitForFunction(() => window.go);
    const phases = new Set();
    let stood = 0;
    let last = { x: 0, at: Date.now() };
    await frame.evaluate(() => window.go());
    await until(
      async () => {
        phases.add((await state(a.page)).phase);
        const x = (await objects(b.page)).find((o) => o.id === it.id).props.state.x ?? 0;
        if (x !== last.x) last = { x, at: Date.now() };
        stood = Math.max(stood, Date.now() - last.at);
        return x === 2000;
      },
      "Ben has all of it",
      15000,
    );
    assert.deepEqual([...phases], ["in"]);
    assert.ok(stood < 2000, `Ben's copy never stood still for long (${stood} ms)`);
  });

  test("on a slow line nothing is said to be missing that is only late, and what does not come is", async () => {
    for (const name of ["draw", "chess"]) {
      await a.page.click(".drawer-btn");
      await a.page.click(`.pull:has-text("${name}")`);
      await until(async () => (await objects(b.page)).some((o) => o.props.activity === name), `${name} for both`);
    }
    // a device that has none of it yet: the room's own pictures have the line, and the two boards wait for their turn
    const come = {};
    const prepare = async (context) => {
      for (const what of ["room", "draw", "chess"]) {
        const its = new Promise((r) => (come[what] = r));
        await context.route((url) => url.pathname.startsWith(`/${what}/`), async (r) => (await its, r.continue().catch(() => {})));
      }
    };
    const late = await enter(browser, links.b, { prepare });
    const said = () => late.page.locator(".activity-missing").allTextContents();
    await wait(11_000);
    assert.equal((await state(late.page)).lit, false);
    assert.deepEqual(await said(), []);
    come.room();
    come.draw();
    await until(async () => (await state(late.page)).lit, "the room itself", 20000);
    await until(async () => (await said()).length, "that the chess board does not come", 14000);
    assert.match((await said()).join(), /^This comes from http:\S+, and nothing answers there\.$/);
    assert.deepEqual([await late.page.locator('iframe[title="Draw"]').isVisible(), await late.page.locator('iframe[title="Chess"]').isVisible()], [true, false]);
    come.chess(); // (and when it does after all)
    await until(async () => !(await said()).length && (await late.page.locator('iframe[title="Chess"]').isVisible()), "the chess board");
    await late.context.close();
  });

  test("words typed into a line that has gone dead come back to the typing bar", async () => {
    await a.context.close();
    a = await enter(browser, by(links.a, wire));
    await wait(1000);
    wire.hush();
    await a.page.click(".speak input");
    const words = "i love you, " + "very much, ".repeat(43) + "talk tomorrow";
    await a.page.keyboard.insertText(words);
    await a.page.keyboard.press("Enter");
    assert.equal(await a.page.inputValue(".speak input"), "");
    await a.page.keyboard.type("are you there"); // (together that is more than fits in one)
    await until(async () => (await state(a.page)).phase === "away", "the line is noticed to be dead", 20000);
    wire.cut();
    wire.resume();
    await until(async () => (await a.page.inputValue(".speak input")) === `${words} are you there`, "the words are back", 10000);
    await a.page.click(".speak input");
    await a.page.keyboard.type("?");
    await a.page.keyboard.press("Backspace"); // (once somebody has touched them, the browser minds how many there are)
    await a.page.keyboard.press("Enter");
    await until(async () => (await b.page.locator('.bubbles[data-from="a"] .bubble').count()) === 2, "and this time Ben sees them");
    assert.match((await b.page.locator('.bubbles[data-from="a"] .bubble').allTextContents()).join(" "), /talk tomorrow.*are you there/s);
  });
});

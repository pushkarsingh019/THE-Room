// Sofa or window is what somebody has chosen, on both screens, whatever happens to the picture, the line or the device.
// Counted is how often each of them changes between the two, as the page shows it (window.__went, in fakeperson.mjs).
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { jumps, standInPerson, went } from "./fakeperson.mjs";
import { dyingLine, enter, launch, setUp, startServer, state, until, wait } from "./helpers.mjs";

let server, links, chrome, a, b, line;
const me = (d, p) => d.page.evaluate((p) => void Object.assign(window.__me, p), p);
const finder = (d, p) => d.page.evaluate((p) => void Object.assign(window.__finder, p), p);
const lean = async (d, to) => {
  const from = await d.page.evaluate(() => window.__me.x);
  for (let i = 1; i <= 12; i++) {
    await me(d, { x: from + ((to - from) * i) / 12 });
    await wait(40);
  }
};
const there = async (d, user) => (await state(d.page)).seated[user];
// (the page knows it a moment before the screen shows it, and it is the screen that is counted)
const sits = async (d, user, ms = 15000) => until(async () => (await there(d, user)) && (await went(d, user)).at(-1) === "sofa", `${user} is on the sofa`, ms);
const all = async (ms) => {
  for (const d of [a, b]) for (const user of ["a", "b"]) await sits(d, user, ms);
};
/** Does it, waits until all is well again, and says what each screen has shown of each of them meanwhile. */
const seen = async (what) => {
  const from = await Promise.all([a, b].map((d) => d.page.evaluate(() => performance.now())));
  await what();
  await all();
  await wait(700); // (what goes on her own screen, and what is seen of it on his, are not at the same moment)
  await all();
  const shown = {};
  for (const [i, d] of [a, b].entries()) for (const user of ["a", "b"]) shown[`${user} on ${"ab"[i]}'s`] = await went(d, user, from[i]);
  for (const [who, places] of Object.entries(shown)) assert.equal(jumps(places, "sofa"), 0, `${who} screen: ${places.join(" ")}`);
  return shown;
};

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chrome = await launch();
  a = await enter(chrome, links.a, { prepare: (c) => standInPerson(c, "ana") });
  b = await enter(chrome, links.b, {
    prepare: async (c) => {
      await standInPerson(c, "ben");
      line = await dyingLine(c);
    },
  });
  for (const d of [a, b]) await d.page.click('.tile.mine button[aria-label="turn camera on"]');
});
after(async () => {
  await chrome?.close();
  await server?.stop({ wipe: true });
});

describe("on the sofa until you say otherwise", () => {
  test("whoever turns their camera on sits down, and their room is not shown before that", async () => {
    await all(60000);
    for (const d of [a, b]) for (const user of ["a", "b"]) assert.deepEqual(await went(d, user), ["sofa"]);
  });
  test("late outlines are not noticed", async () => {
    const shown = await seen(async () => {
      for (let i = 0; i < 2; i++) {
        await finder(b, { slow: 1500 });
        await wait(3500);
        await finder(b, { slow: 0 });
        await wait(600);
      }
    });
    assert.deepEqual(Object.values(shown), [[], [], [], []]);
  });
  test("a slow device goes on with less detail", async () => {
    const shown = await seen(async () => {
      await finder(b, { slow: 170 });
      await wait(12000);
      await finder(b, { slow: 0 });
    });
    assert.deepEqual(Object.values(shown), [[], [], [], []]);
    assert.equal((await state(b.page)).unable, null);
  });
  test("leaning out of the picture, up to half a face, they stay", async () => {
    const shown = await seen(async () => {
      await lean(a, 0.42);
      await wait(2500);
      for (const d of [a, b]) assert.equal(await there(d, "a"), true);
      await lean(a, 0);
    });
    assert.deepEqual(Object.values(shown), [[], [], [], []]);
  });
  test("somebody who gets up leaves an empty place, on both screens, and comes back to it; their window stays shut", async () => {
    const place = () => b.page.$eval('[data-seat="a"]', (el) => el.style.getPropertyValue("--at"));
    const was = await place();
    const shown = await seen(async () => {
      await lean(a, 1);
      for (const d of [a, b]) await until(async () => !(await there(d, "a")), "her place is empty");
      await a.page.waitForSelector(".tile.mine .tile-unseen");
      assert.equal(await b.page.locator(".tile-unseen").count(), 0, "that is said to her alone");
      assert.equal(await b.page.locator('.tile:has(video[data-user="a"]) .candle').count() > 0, true, "a light in her window");
      assert.equal(await a.page.locator('.bar-call button[aria-label="back to my window"]').count(), 1, "she is on the sofa");
      await lean(a, 0);
    });
    assert.deepEqual(shown["a on b's"], ["", "sofa"]);
    assert.deepEqual(shown["b on b's"], []);
    assert.equal(await place(), was);
  });
  test("a line that stalls: the last picture stands a while, then her place is empty until there are new ones", async () => {
    const shown = await seen(async () => {
      await me(a, { paused: true });
      await wait(2500);
      assert.equal(await there(b, "a"), true);
      await until(async () => !(await there(b, "a")), "her place is empty");
      await me(a, { paused: false });
    });
    assert.deepEqual(shown["a on b's"], ["", "sofa"]);
  });
  test("a phone held the other way, and back", async () => {
    await seen(async () => {
      await me(a, { tall: true });
      await wait(2500);
      await me(a, { tall: false });
      await wait(1500);
    });
  });
  test("what finds them breaks for a moment on one device: nothing of it is seen on the other", async () => {
    const shown = await seen(async () => {
      await finder(b, { fails: true });
      await until(async () => !(await there(b, "a")), "nobody can be seen", 9000);
      await finder(b, { fails: false });
    });
    assert.deepEqual([shown["a on a's"], shown["b on a's"]], [[], []]);
  });
  test("a page that was out of sight for a while", async () => {
    const hidden = (v) => b.page.evaluate((v) => (Object.defineProperty(document, "hidden", { value: v, configurable: true }), document.dispatchEvent(new Event("visibilitychange"))), v);
    const shown = await seen(async () => {
      await hidden(true);
      await wait(6000);
      await hidden(false);
      await wait(500);
    });
    assert.deepEqual(Object.values(shown), [[], [], [], []]);
  });
  test("his line to the room breaks: when it is back, so are they, and nobody's room was shown", async () => {
    await seen(async () => {
      await line.die();
      await until(async () => Object.keys((await state(b.page)).peers).length === 0, "he is cut off");
      await until(async () => Object.keys((await state(b.page)).peers).length > 0, "and back", 15000);
    });
  });
  test("the button is what moves you: to the window at once on both screens, and back again", async () => {
    const from = await b.page.evaluate(() => performance.now());
    await a.page.click('.bar-call button[aria-label="back to my window"]');
    for (const d of [a, b]) await until(async () => (await went(d, "a")).at(-1) === "window", "she is in her window");
    await a.page.click('.tile.mine button[aria-label="sit at the table"]');
    await all();
    assert.equal(jumps(await went(b, "a", from), "sofa"), 2);
    assert.equal(jumps(await went(b, "b", from), "sofa"), 0);
  });
  test("no errors along the way", () => assert.deepEqual([...a.errors, ...b.errors].filter((e) => !/WebSocket|ERR_/.test(e)), []));
});

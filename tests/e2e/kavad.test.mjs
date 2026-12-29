// The kavad: one of them presses the button, both are counted down to the same moment, and a painted box of it opens for
// both. Later it hangs on the wall, shut, with what each has put in its drawer.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { enter, launch, objects, personCamera, setUp, startServer, wait } from "./helpers.mjs";

let server, links, chromeA, chromeB, a, b;
const until = async (fn, what, ms = 10_000) => {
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
const kavads = async (page) => (await objects(page)).filter((o) => o.props.kavad);
const stage = (d) => d.page.locator(".kavad-stage");
const look = (d) => stage(d).getAttribute("data-look");
const camera = (d) => d.page.click('.tile.mine button[aria-label="turn camera on"]');
/** How many different colours there are in the middle of the box: next to none, if nothing was painted. */
const colours = (d) =>
  d.page.evaluate(() => {
    const from = document.querySelector(".kavad-canvas");
    const c = Object.assign(document.createElement("canvas"), { width: 60, height: 60 });
    const g = c.getContext("2d");
    g.drawImage(from, from.width * 0.3, from.height * 0.25, from.width * 0.4, from.height * 0.5, 0, 0, 60, 60);
    const px = g.getImageData(0, 0, 60, 60).data;
    const seen = new Set();
    for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 200) seen.add(`${px[i] >> 4},${px[i + 1] >> 4},${px[i + 2] >> 4}`);
    return seen.size;
  });

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chromeA = await launch("chrome", { camera: personCamera("ana") });
  chromeB = await launch("chrome", { camera: personCamera("ben") });
  a = await enter(chromeA, links.a);
  b = await enter(chromeB, links.b);
});
after(async () => {
  await chromeA?.close();
  await chromeB?.close();
  await server?.stop({ wipe: true });
});

describe("a kavad of the two of them", () => {
  test("there is a button for it once somebody can be seen", async () => {
    assert.equal(await a.page.locator(".kavad-btn").count(), 0);
    await camera(a);
    await camera(b);
    for (const d of [a, b]) {
      await d.page.waitForFunction(() => window.__room().seated.a && window.__room().seated.b, null, { timeout: 40_000 });
      await d.page.waitForSelector(".kavad-btn");
    }
  });

  test("one presses, both are counted down, and it opens for both", async () => {
    await b.page.click(".kavad-btn");
    for (const d of [a, b]) await d.page.waitForSelector(".kavad-count .kavad-lamp.lit", { timeout: 5000 });
    assert.match(await a.page.textContent(".kavad-count p"), /^Ben is making/);
    assert.match(await b.page.textContent(".kavad-count p"), /your cameras/);
    for (const d of [a, b]) await d.page.waitForSelector(".kavad-stage", { timeout: 8000 });
    for (const d of [a, b]) await until(async () => (await look(d)) === "near", "its last doors are open", 60_000);
    for (const d of [a, b]) assert.ok((await colours(d)) > 60, "there is something to see in it");
  });

  let id;
  test("there is one of it on the wall, and it is a photo to whoever knows no better", async () => {
    const [k, more] = await kavads(a.page);
    assert.equal(more, undefined);
    assert.deepEqual(await kavads(b.page), [k]);
    id = k.id;
    assert.equal(k.type, "photo");
    const front = await a.page.evaluate(async (src) => {
      const i = new Image();
      i.src = src;
      await i.decode();
      return i.naturalWidth / i.naturalHeight;
    }, `/assets/${k.props.asset}`);
    assert.ok(Math.abs(front - k.w / k.h) < 0.02);
  });

  test("each has a slip of paper in its drawer that the other can read", async () => {
    await b.page.click('.kavad-tools [aria-label="the little drawer"]');
    await b.page.fill(".kavad-slip textarea", "you laughed at the tea");
    await b.page.click('.kavad-tools [aria-label="the little drawer"]');
    await until(async () => (await kavads(a.page))[0].props.slips?.b, "his slip is in it");
    await a.page.click('.kavad-tools [aria-label="the little drawer"]');
    await a.page.waitForSelector('.kavad-slip p:has-text("you laughed at the tea")');
    await a.page.keyboard.press("Escape"); // (the drawer first)
    await until(async () => !(await a.page.locator(".kavad-slips").count()), "the drawer is shut");
    assert.equal(await stage(a).count(), 1);
  });

  test("Escape shuts it and it goes to its place on the wall", async () => {
    for (const d of [a, b]) await d.page.keyboard.press("Escape");
    for (const d of [a, b]) await until(async () => !(await stage(d).count()), "it is off the stage");
    await a.page.waitForSelector(`[data-thing="${id}"] .kavad-box.box`);
  });

  test("another day it opens again from the wall, with everything that was in it", async () => {
    await a.context.close();
    a = await enter(chromeA, links.a);
    await a.page.waitForSelector(`[data-thing="${id}"] .kavad-box.box`);
    await a.page.click(`[data-thing="${id}"]`);
    await until(async () => (await look(a)) === "near", "it opens", 20_000);
    assert.ok((await colours(a)) > 60);
    await a.page.click('.kavad-tools [aria-label="shut it"]');
    await until(async () => !(await stage(a).count()), "it is shut");
    assert.equal((await kavads(a.page)).length, 1);
  });

  test("Delete does nothing to one that is open; on the wall it goes in the drawer, and comes back with all that is in it", async () => {
    const one = async () => (await kavads(a.page))[0];
    const was = await one();
    await a.page.click(`[data-thing="${id}"]`);
    await until(async () => (await look(a)) === "near", "it opens", 20_000);
    await a.page.mouse.move(700, 450);
    for (const key of ["Delete", "Backspace"]) await a.page.keyboard.press(key);
    await wait(300);
    assert.equal((await one()).boxed, null);
    assert.equal(await stage(a).count(), 1);
    await a.page.click('.kavad-tools [aria-label="shut it"]');
    await until(async () => !(await stage(a).count()), "it is shut");

    const at = await a.page.locator(`[data-thing="${id}"]`).boundingBox();
    await a.page.mouse.move(at.x + at.width / 2 + 9, at.y + at.height / 2 + 9, { steps: 4 });
    await a.page.keyboard.press("Delete");
    await until(async () => (await one()).boxed, "it is in the drawer");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => !(await one()).boxed, "it is on the wall again");
    assert.deepEqual((await one()).props, was.props);
    await a.page.waitForSelector(`[data-thing="${id}"] .kavad-box.box`);
  });

  test("nothing went wrong in either window", () => {
    assert.deepEqual([...a.errors, ...b.errors], []);
  });
});

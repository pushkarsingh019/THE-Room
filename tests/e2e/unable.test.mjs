// A device that cannot show the sofa: that is settled once, both of them are told, and it stays so until the button is pressed.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { jumps, standInPerson, went } from "./fakeperson.mjs";
import { enter, launch, setUp, startServer, state, until, wait } from "./helpers.mjs";

let server, links, chrome, a, b;
/** Every slip of words that has come up on this screen. */
const listen = (c) => c.addInitScript(() => ((window.__said = []), setInterval(() => {
  const t = window.__room?.().toast;
  if (t && window.__said.at(-1)?.id !== t.id) window.__said.push(t);
}, 50)));
const said = (d) => d.page.evaluate(() => window.__said.map((t) => t.text).filter((t) => /sofa/.test(t)));
const seated = async (d) => (await state(d.page)).seated;

before(async () => {
  server = await startServer();
  links = await setUp(server);
  chrome = await launch();
  const prepare = (who) => async (c) => (await standInPerson(c, who), await listen(c));
  a = await enter(chrome, links.a, { prepare: prepare("ana") });
  b = await enter(chrome, links.b, { prepare: prepare("ben") });
});
after(async () => {
  await chrome?.close();
  await server?.stop({ wipe: true });
});

describe("a device that cannot show the sofa", () => {
  test("after half a minute it says so, and shows both in their windows; the other one is told, and sees them on the sofa", async () => {
    await b.page.evaluate(() => void (window.__finder.fails = true));
    for (const d of [a, b]) await d.page.click('.tile.mine button[aria-label="turn camera on"]');
    await until(async () => (await state(b.page)).unable === "cannot", "his device gives up", 50000);
    for (const user of ["a", "b"]) await until(async () => (await went(b, user)).at(-1) === "window", `${user} is in the window`);
    await until(async () => (await said(a)).length === 1, "she is told");
    await until(async () => (await said(b)).length === 1, "he is told");
    assert.match((await said(b)).join(), /^This device cannot show the sofa/);
    assert.match((await said(a)).join(), /^Ben's device cannot show the sofa/);
    assert.deepEqual(await seated(a), { a: true, b: true });
  });
  test("and it stays so, though the device could again", async () => {
    await b.page.evaluate(() => void (window.__finder.fails = false));
    await wait(5000);
    for (const user of ["a", "b"]) assert.deepEqual(await went(b, user), ["window"]);
    assert.equal((await said(b)).length, 1);
  });
  test("until the button is pressed: then both are on the sofa there too", async () => {
    await b.page.click('.tile.mine button[aria-label="sit at the table"]');
    await until(async () => Object.values(await seated(b)).every(Boolean), "both sit", 30000);
    for (const user of ["a", "b"]) assert.equal(jumps(await went(b, user)), 1);
    for (const user of ["a", "b"]) assert.equal(jumps(await went(a, user)), 0);
    assert.equal(Object.values((await state(a.page)).peers)[0].plain, false);
  });
});

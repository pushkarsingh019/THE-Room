// The marigold blanket, with two people in the room: taken out, carried, let go of, seen by the other one all the while;
// taken back, put away, made another size, moved with the keyboard, and as it was after coming back tomorrow.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { decorate, letGo, ready, undo } from "./furniture.mjs";
import { enter, launch, objects, setUp, startServer, until, wait } from "./helpers.mjs";

let server, links, browser, a, b, id;
const SETTLES = 12000;

const cloth = async (d) => (await objects(d.page)).find((o) => o.props.kind === "throw");
/** Where its points are on this screen now, whatever the room says about it. */
const lies = (d) => d.page.evaluate(() => Array.from(window.__blanket().at ?? []));
const apart = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
/** It lies still, the room knows how, and both see it so. */
async function settled(old) {
  await until(async () => {
    const o = await cloth(a);
    return o?.props.shape && !o.props.hold && o.props.shape !== old;
  }, "it has come to rest", SETTLES);
  await until(async () => (await cloth(b))?.props.shape === (await cloth(a)).props.shape, "for both");
  await until(async () => apart(await lies(a), await lies(b)) < 0.002, "and lies there on both screens alike", 4000);
  return (await cloth(a)).props;
}
const pull = async (x0, y0, x1, y1) => {
  await a.page.mouse.move(x0, y0);
  await a.page.mouse.down();
  for (let i = 1; i <= 16; i++) {
    await a.page.mouse.move(x0 + ((x1 - x0) * i) / 16, y0 + ((y1 - y0) * i) / 16);
    await wait(16);
  }
  await wait(300);
};
/** A place on this screen where the cloth itself is, high up on it. */
const spot = () =>
  a.page.evaluate((id) => {
    const s = window.__room();
    const b = window.__furniture().boxOf(id);
    // (where the room lies on the screen, by a piece that has a button over it)
    const key = document.querySelector(".piece-key");
    const [r, o, zoom] = [key.getBoundingClientRect(), s.doc.objects[key.dataset.piece], s.view.zoom];
    for (let y = b.y + 6; y < b.y + b.h; y += 6)
      for (let x = b.x + b.w * 0.3; x < b.x + b.w; x += 6) {
        const at = [r.x + (x - o.x) * zoom, r.y + (y - o.y) * zoom];
        if (at[1] < innerHeight - 200 && [0, 8, -8].every((d) => window.__furniture().pieceAt(x + d, y + Math.abs(d)) === id)) return at;
      }
    return null;
  }, id);

before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  [a, b] = await Promise.all([enter(browser, links.a), enter(browser, links.b)]);
  for (const d of [a, b]) d.page.setDefaultTimeout(5000);
  await Promise.all([ready(a), ready(b)]);
  await decorate(a);
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("the marigold blanket", () => {
  let first;
  test("pressed in the tray it is thrown over the back of the sofa, and lies there the same for both", async () => {
    const it = a.page.locator('.tray .kind[aria-label*="marigold"]');
    await it.scrollIntoViewIfNeeded();
    await it.click();
    first = await settled();
    id = (await cloth(a)).id;
    assert.equal(first.on, "sofa");
    assert.ok(await spot(), "and it can be seen");
  });
  test("carried to the table by any point of it, the other one sees it go; let go of, it falls", async () => {
    const [x, y] = await spot();
    const was = await lies(b);
    await pull(x, y, 700, 560);
    await until(async () => (await cloth(b)).props.hold && apart(await lies(b), was) > 0.15, "it moves on the other screen while it is held");
    await a.page.mouse.up();
    const now = await settled(first.shape);
    assert.notEqual(now.shape, first.shape);
    assert.ok(await spot(), "and it can be seen where it lies now");
  });
  test("one step back is how it lay before, to the hair", async () => {
    await undo(a);
    await until(async () => (await cloth(b)).props.shape === first.shape, "for both");
    await until(async () => apart(await lies(a), await lies(b)) < 0.002, "and to be seen", 4000);
  });
  test("made bigger it falls into place again, and that is one step too", async () => {
    await letGo(a);
    const [x, y] = await spot();
    await a.page.mouse.click(x, y);
    await a.page.getByRole("button", { name: /bigger/i }).first().click();
    const now = await settled(first.shape);
    assert.ok(now.size > first.size);
    await undo(a);
    await until(async () => (await cloth(b)).props.size === first.size && (await cloth(b)).props.shape === first.shape, "back as it was");
  });
  test("in the box it is gone, and one step back it lies as it lay", async () => {
    const [x, y] = await spot();
    await a.page.mouse.click(x, y);
    await a.page.keyboard.press("Delete");
    await until(async () => (await cloth(b)).boxed, "away");
    await until(async () => (await lies(b)).length === 0, "and not to be seen");
    await undo(a);
    await until(async () => !(await cloth(b)).boxed && (await cloth(b)).props.shape === first.shape, "back");
    await until(async () => (await lies(b)).length > 0, "and to be seen");
  });
  test("something put away on the other side of the room does not stir it", async () => {
    await wait(600);
    const was = await lies(a);
    await a.page.evaluate(() => window.__pick("own-mug-b"));
    await a.page.keyboard.press("Delete");
    await until(async () => (await objects(b.page)).find((o) => o.id === "own-mug-b").boxed, "the mug is away");
    await wait(900);
    assert.ok(apart(was, await lies(a)) < 0.0005);
    await undo(a);
  });
  test("tomorrow it lies as it lay", async () => {
    const { shape } = (await cloth(a)).props;
    await b.page.close();
    b = await enter(browser, links.b);
    await ready(b);
    await until(async () => (await lies(b)).length > 0, "it is there", 8000);
    await wait(700);
    assert.equal((await cloth(b)).props.shape, shape);
    assert.ok(apart(await lies(a), await lies(b)) < 0.002);
  });
  test("nothing went wrong on either screen", () => assert.deepEqual([...a.errors, ...b.errors], []));
});

// For the tests of the furniture: finding a piece on the screen, carrying it, and waiting for the room to be painted.
import { objects, state, until, wait } from "./helpers.mjs";

export const piece = async (d, id) => (await objects(d.page)).find((o) => o.id === id);
export const props = async (d, id) => (await piece(d, id)).props;
export const out = async (d, kind) => (await objects(d.page)).filter((o) => o.type === "piece" && !o.boxed && o.props.kind === kind);
/** The middle of what is seen of a piece, on this screen. */
export const at = (d, id) =>
  d.page.evaluate((id) => {
    const s = window.__room();
    const b = window.__furniture()?.boxOf(id) ?? s.doc.objects[id];
    // (where the room lies on the screen, by a piece that has a button over it)
    const key = document.querySelector(".piece-key");
    const [r, o] = [key.getBoundingClientRect(), s.doc.objects[key.dataset.piece]];
    return [r.x + (b.x + b.w / 2 - o.x) * s.view.zoom, r.y + (b.y + b.h * 0.55 - o.y) * s.view.zoom];
  }, id);
export const drag = async (d, id, dx, dy, steps = 12) => {
  const [x, y] = await at(d, id);
  await d.page.mouse.move(x, y);
  await d.page.mouse.down();
  for (let i = 1; i <= steps; i++) await d.page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps);
  await d.page.mouse.up();
};
export const undo = (d) => d.page.click(".tray-undo");
/** Whatever is in hand is put down: its buttons may be over something else. */
export const letGo = async (d) => {
  if (!(await state(d.page)).selected) return;
  await d.page.keyboard.press("Escape");
  await until(async () => !(await state(d.page)).selected, "nothing in hand");
};
export const decorate = async (d) => {
  await d.page.click(".drawer-btn");
  await d.page.click('.pull:has-text("decorate")');
  await d.page.waitForSelector(".tray .kind");
  await ready(d);
};
/** The room is painted, with every piece's shape here, and has stopped moving. (The stand of a sleeve is only there with a
 *  record on, or while decorating.) */
export const ready = async (d) => {
  await until(() => d.page.evaluate(() => window.__room().lit && (!window.__furniture() || Object.values(window.__room().doc.objects).every((o) => o.type !== "piece" || o.boxed || (o.props.kind === "record-sleeve" && !window.__room().decorating) || window.__furniture().boxOf(o.id)))), "every piece is painted", 15000);
  let was;
  await until(async () => {
    const v = JSON.stringify(await d.page.evaluate(() => window.__room().view));
    const same = v === was;
    was = v;
    await wait(90);
    return same;
  }, "the room has stopped moving");
};

// For the tests of asking in words: pressing a spot of the room, typing, and reading the slips that hang there.
import { objects, state, until, wait } from "./helpers.mjs";

/** Where a spot of the room is on this screen. */
export const onScreen = (page, x, y) =>
  page.evaluate(async ([x, y]) => {
    const at = () => {
      const r = document.querySelector(".stage .room").getBoundingClientRect();
      const { zoom } = window.__room().view;
      return [r.left + x * zoom, r.top + y * zoom];
    };
    // (the room moves up a little for the tray, and is asked for once it stands still)
    for (let was = at(), n = 0; n < 60; n++) {
      await new Promise((r) => setTimeout(r, 40));
      const is = at();
      if (Math.hypot(is[0] - was[0], is[1] - was[1]) < 0.1) return is;
      was = is;
    }
    return at();
  }, [x, y]);
export const press = async (d, x, y) => d.page.mouse.click(...(await onScreen(d.page, x, y)));
/** Press there, type, and send it: the whole gesture. */
export const askAt = async (d, x, y, words) => {
  await press(d, x, y);
  await d.page.keyboard.type(words);
  await d.page.keyboard.press("Enter");
};
export const slip = (d, words) => d.page.locator("[data-ask]").filter({ hasText: words });
export const says = (d, words, what) => until(async () => (await slip(d, words).innerText({ timeout: 1000 })).includes(what), `“${words}” says “${what}”`);
export const pieces = async (d, kind) => (await objects(d.page)).filter((o) => o.type === "piece" && !o.boxed && o.props.kind === kind);
/** Nothing in hand, no spot chosen, and the keyboard nowhere. (Escape with nothing to let go of means "done decorating".) */
export const letGo = async (d) => {
  await d.page.evaluate(() => document.activeElement?.blur());
  if (await d.page.evaluate(() => !!(window.__room().spot || window.__room().selected))) await d.page.keyboard.press("Escape");
};
/** A clean wall: every slip taken down. */
export const clean = async (d) => {
  await until(
    async () =>
      (await d.page.evaluate(() => {
        for (const e of document.querySelectorAll(".ask.small .ask-words")) e.click();
        document.querySelector(".ask-down")?.click();
        return window.__room().asks.length;
      })) === 0,
    "every slip was taken down",
  );
  await letGo(d);
};
/** (Slower than a double press, which opens a note. A slip has swung to its place by then, too.) */
export const still = () => wait(480);
/** The boxes on the screen of all that this finds. */
export const boxes = (d, selector) => d.page.evaluate((s) => [...document.querySelectorAll(s)].filter((e) => getComputedStyle(e).visibility !== "hidden").map((e) => e.getBoundingClientRect().toJSON()), selector);
/** How much of `b` lies under `a`, from 0 to 1. */
export const covered = (a, b) => (Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) * Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top))) / (b.width * b.height);

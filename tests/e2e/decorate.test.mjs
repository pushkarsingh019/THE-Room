// Decorating by hand, with two people in the room: carrying things, their size and colour, the box, the room's own
// colours, with a mouse and with the keyboard. (On a phone, and where the room cannot be painted: decorate-phone.)
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { at, decorate, drag, letGo, out, piece, props, ready, undo } from "./furniture.mjs";
import { enter, launch, setUp, startServer, state, until, wait } from "./helpers.mjs";

let server, links, browser, a, b;

before(async () => {
  server = await startServer();
  links = await setUp(server);
  browser = await launch();
  [a, b] = await Promise.all([enter(browser, links.a), enter(browser, links.b)]);
  for (const d of [a, b]) d.page.setDefaultTimeout(5000);
  await Promise.all([ready(a), ready(b)]);
});
after(async () => {
  await browser?.close();
  await server?.stop({ wipe: true });
});

describe("before anybody decorates", () => {
  test("pressing the record player and pulling moves it, for both, as one step to undo", async () => {
    const was = await props(a, "own-record-player");
    const { view } = await state(a.page);
    await drag(a, "own-record-player", -130, 40);
    await until(async () => (await props(b, "own-record-player")).u < was.u - 0.12, "it goes along, and he sees it");
    const s = await state(a.page);
    assert.deepEqual([s.panel ?? null, s.selected ?? null, s.dragging, s.decorating], [null, null, false, false], "nothing else came of it");
    assert.deepEqual(s.view, view, "and the room has stayed where it was");
    // against the lamp it goes beside it, and not into it
    const lamp = await at(a, "own-lamp");
    const from = await at(a, "own-record-player");
    await drag(a, "own-record-player", lamp[0] - from[0], lamp[1] - from[1] + 40);
    const [p, l] = [await props(a, "own-record-player"), await props(a, "own-lamp")];
    assert.ok(Math.hypot(p.u - l.u, p.v - l.v) > 0.12, `beside the lamp: ${JSON.stringify([p, l])}`);
    for (let i = 0; i < 2; i++) await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => JSON.stringify(await props(b, "own-record-player")) === JSON.stringify(was), "two pulls, two steps back");
    // the arrows do it too
    await a.page.getByRole("button", { name: /^the record player, / }).focus({ timeout: 3000 });
    await a.page.keyboard.press("ArrowLeft");
    await until(async () => (await props(b, "own-record-player")).u < was.u, "from the keyboard");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => (await props(b, "own-record-player")).u === was.u, "and back");
  });
  test("the sleeve beside it is a piece by itself: it is pulled along alone, and a press on it opens the records too", async () => {
    const [player, sleeve] = [await props(a, "own-record-player"), await props(a, "own-record-sleeve")];
    const key = a.page.getByRole("button", { name: /^the record sleeve, / });
    assert.equal(await key.count(), 0, "with nothing on, its stand is not there");
    await a.page.evaluate(() => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      c.getContext("2d").fillRect(0, 0, 64, 64);
      window.__deck(() => ({ turning: false, angle: 0, arm: null, cover: c, coverId: "x", says: "" }));
    });
    await key.waitFor({ state: "attached" });
    await wait(700); // (it is put down)
    await drag(a, "own-record-sleeve", -120, 30);
    await until(async () => (await props(b, "own-record-sleeve")).u < sleeve.u - 0.1, "it goes along, and he sees it");
    assert.deepEqual(await props(b, "own-record-player"), player, "and the player stays where it is");
    await a.page.mouse.click(...(await at(a, "own-record-sleeve")));
    await until(async () => (await state(a.page)).panel === "records", "the records");
    await a.page.keyboard.press("Escape");
    await until(async () => (await state(a.page)).panel === null, "closed");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => (await props(b, "own-record-sleeve")).u === sleeve.u, "one step back");
    await a.page.evaluate(() => window.__deck(null));
    await until(async () => (await key.count()) === 0, "taken away with the record");
  });
  test("with a mouse any piece comes along, as a note does; a press on what does nothing changes nothing", async () => {
    const was = await props(a, "own-plant");
    await drag(a, "own-plant", 120, 30);
    await until(async () => (await props(b, "own-plant")).u > was.u + 0.08, "the plant is moved");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => (await props(b, "own-plant")).u === was.u, "and back");
    const before = (await state(a.page)).doc.objects;
    await a.page.mouse.click(...(await at(a, "own-plant")));
    await a.page.mouse.click(...(await at(a, "own-mug-a")));
    assert.deepEqual((await state(a.page)).doc.objects, before);
    assert.equal((await state(a.page)).selected ?? null, null);
  });
  test("a note that shows between the leaves of the plant is what a press there is meant for", async () => {
    // somewhere in the box round the plant where there is no plant
    const [x, y] = await a.page.evaluate(() => {
      const b = window.__furniture().boxOf("own-plant");
      for (let y = b.y + 12; y < b.y + b.h * 0.7; y += 6)
        for (let x = Math.max(24, b.x + 12); x < b.x + b.w - 12; x += 6) {
          const round = Array.from({ length: 16 }, (_, i) => window.__furniture().pieceAt(x + 10 * Math.cos((i * Math.PI) / 8), y + 10 * Math.sin((i * Math.PI) / 8)));
          if (![...round, window.__furniture().pieceAt(x, y)].some(Boolean)) return [x, y];
        }
    });
    const note = async () => (await state(a.page)).doc.objects.welcome;
    const was = await note();
    await a.page.evaluate(([x, y]) => window.__arrange("welcome", x, y, 0), [x - was.w / 2, y - was.h + 24]);
    await until(async () => (await piece(b, "welcome")).y !== was.y, "the note hangs behind the plant");
    await wait(700);
    const [px, py] = await a.page.evaluate(
      ([x, y]) => {
        const key = document.querySelector(".piece-key");
        const [r, o, s] = [key.getBoundingClientRect(), window.__room().doc.objects[key.dataset.piece], window.__room()];
        return [r.x + (x - o.x) * s.view.zoom, r.y + (y - o.y) * s.view.zoom];
      },
      [x, y],
    );
    const plant = await props(a, "own-plant");
    await a.page.mouse.click(px, py);
    await until(async () => (await state(a.page)).selected === "welcome", "the note is in hand");
    await a.page.keyboard.press("Escape");
    await a.page.keyboard.press("Escape");
    // on a leaf it is the plant
    const [lx, ly] = await at(a, "own-plant");
    await a.page.mouse.move(lx, ly);
    await a.page.mouse.down();
    await a.page.mouse.move(lx + 60, ly, { steps: 6 });
    await a.page.mouse.up();
    await until(async () => (await props(b, "own-plant")).u > plant.u, "the plant comes along");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => (await props(b, "own-plant")).u === plant.u, "and back");
    await a.page.evaluate((o) => window.__arrange("welcome", o.x, o.y, o.rot), was);
    await until(async () => (await piece(b, "welcome")).y === was.y, "the note is back too");
  });
  test("a lamp can be switched, and a plain press on the record player opens the records", async () => {
    const [x, y] = await at(a, "own-lamp");
    await a.page.mouse.click(x, y);
    await until(async () => (await props(b, "own-lamp")).lit === false, "the lamp goes out for both");
    await a.page.mouse.click(x, y);
    await until(async () => (await props(b, "own-lamp")).lit === true, "and on again");
    await a.page.mouse.click(...(await at(a, "own-record-player")));
    await until(async () => (await state(a.page)).panel === "records", "the records");
    await a.page.keyboard.press("Escape");
    await until(async () => (await state(a.page)).panel === null, "and closed again");
  });
  test("Delete takes furniture and notes away without decorating, pointed at or pressed, and one undo brings each back", async () => {
    for (const [id, pressed] of [["own-plant", false], ["own-plant", true], ["own-lamp", true], ["own-mug-a", false]]) {
      await ready(a);
      const was = await props(a, id);
      const [x, y] = await at(a, id);
      await a.page.mouse.move(x - 40, y - 20);
      await a.page.mouse.move(x, y, { steps: 4 });
      if (pressed) await a.page.mouse.click(x, y);
      await a.page.keyboard.press("Backspace");
      await until(async () => (await piece(b, id)).boxed, `${id} is gone for both${pressed ? ", pressed" : ""}`);
      await a.page.keyboard.press("ControlOrMeta+z");
      await until(async () => !(await piece(b, id)).boxed, "and back");
      if (id === "own-lamp") await a.page.keyboard.press("ControlOrMeta+z"); // (the press switched it)
      await until(async () => JSON.stringify(await props(b, id)) === JSON.stringify(was), "as it was");
    }
    // the same again straight after undo, with the mouse where it is
    await a.page.keyboard.press("Backspace");
    await until(async () => (await piece(b, "own-mug-a")).boxed, "gone again");
    await a.page.keyboard.press("ControlOrMeta+z");
    await until(async () => !(await piece(b, "own-mug-a")).boxed, "back again");
    // said into the room, a letter is only a letter
    const say = a.page.locator(".speak input");
    await say.fill("hello");
    await a.page.mouse.move(...(await at(a, "own-plant")), { steps: 4 });
    await a.page.keyboard.press("Backspace");
    assert.equal(await say.inputValue(), "hell");
    assert.ok(!(await piece(a, "own-plant")).boxed);
    await say.fill("");
    await a.page.evaluate(() => document.activeElement.blur());
  });
  test("both can be reached from the keyboard, and say what they are", async () => {
    const lamp = a.page.getByRole("button", { name: "a table lamp, on the right of the table, on" });
    await lamp.focus({ timeout: 3000 });
    await a.page.keyboard.press("Enter");
    await until(async () => (await props(b, "own-lamp")).lit === false, "switched from the keyboard");
    await a.page.keyboard.press("Space");
    await until(async () => (await props(b, "own-lamp")).lit === true, "and back");
    assert.equal(await a.page.getByRole("button", { name: /leafy plant, / }).count(), 0, "a plant is only something to press while decorating");
  });
});

describe("decorating", () => {
  test("the drawer opens the tray, with a real picture of every kind, and the room makes space for it", async () => {
    const before = (await state(a.page)).view;
    await decorate(a);
    const kinds = await a.page.$$eval(".kind", (all) => all.map((k) => [k.innerText.trim(), [...k.querySelectorAll("img")].every((i) => i.complete && i.naturalWidth > 100)]));
    assert.ok(kinds.length >= 5, `${kinds}`);
    await until(() => a.page.$$eval(".kind img", (all) => all.length > 0 && all.every((i) => i.complete && i.naturalWidth > 100)), "the pictures are there");
    assert.notDeepEqual((await state(a.page)).view, before);
    const tray = await a.page.locator(".tray").boundingBox();
    const [, y] = await at(a, "own-mug-a");
    assert.ok(y < tray.y - 10, "nothing on the table is behind the tray");
    assert.equal((await state(b.page)).decorating ?? false, false, "the other person goes on as they were");
  });

  test("a lamp carried across the table is seen on its way by the other person, and one undo brings it back", async () => {
    const was = await props(a, "own-lamp");
    const [x, y] = await at(a, "own-lamp");
    await a.page.mouse.move(x, y);
    await a.page.mouse.down();
    await a.page.mouse.move(x - 150, y + 10, { steps: 6 });
    await until(async () => (await props(b, "own-lamp")).u < was.u - 0.1, "it moves for the other person while it is in the hand");
    await a.page.mouse.move(x - 560, y + 40, { steps: 14 });
    await a.page.mouse.up();
    const now = await until(async () => {
      const [mine, theirs] = [await props(a, "own-lamp"), await props(b, "own-lamp")];
      return theirs.u < was.u - 0.6 && JSON.stringify(mine) === JSON.stringify(theirs) && theirs;
    }, "it stands on the left, in the same place for both");
    assert.equal(now.on, "table");
    const box = await piece(b, "own-lamp");
    assert.ok(box.x < 700, "and its box went along");
    await undo(a);
    await until(async () => (await props(b, "own-lamp")).u === was.u, "one undo, and it is where it was");
    assert.deepEqual(await props(b, "own-lamp"), was);
  });

  test("two things do not end up in each other", async () => {
    const mug = await props(a, "own-mug-a");
    const [x0] = await at(a, "own-mug-a");
    const [x1] = await at(a, "own-plant");
    await drag(a, "own-mug-a", x1 - x0, -60);
    await wait(150);
    const [p, m] = [await props(a, "own-plant"), await props(a, "own-mug-a")];
    assert.ok(Math.hypot(p.u - m.u, p.v - m.v) > 0.1, `the mug stands beside the plant: ${JSON.stringify([p, m])}`);
    await undo(a);
    await until(async () => (await props(a, "own-mug-a")).u === mug.u, "undone");
  });

  test("bigger, turned, another colour, and the light: each is one step", async () => {
    await letGo(a);
    const [x, y] = await at(a, "own-cushion-a");
    await a.page.mouse.click(x + 20, y - 20);
    await until(async () => (await state(a.page)).selected === "own-cushion-a", "the cushion is in hand");
    const was = await props(a, "own-cushion-a");
    await a.page.getByRole("button", { name: "bigger" }).click();
    await until(async () => (await props(b, "own-cushion-a")).size > was.size, "bigger for both");
    await a.page.getByRole("button", { name: "turn it round a little" }).click();
    await until(async () => (await props(b, "own-cushion-a")).turn === (was.turn + 2) % 24, "turned for both");
    await a.page.getByRole("button", { name: "colour", exact: true }).click();
    await a.page.locator(".in-hand-colours .dot").last().click();
    await until(async () => /^#/.test((await props(b, "own-cushion-a")).colour ?? ""), "its own colour for both");
    for (let i = 0; i < 3; i++) await undo(a);
    await until(async () => JSON.stringify(await props(b, "own-cushion-a")) === JSON.stringify(was), "three steps back");
    await a.page.keyboard.press("Escape");
    await until(async () => (await state(a.page)).selected === null, "put down");
    assert.equal(await a.page.locator(".tray").count(), 1, "one Escape lets go of the piece, not of the tray");
  });

  test("by its handles it is made bigger and turned with the mouse", async () => {
    await letGo(a);
    const [x, y] = await at(a, "own-plant");
    await a.page.mouse.click(x, y);
    const was = await props(a, "own-plant");
    // (a piece that was made bigger takes a moment to get there, and its handles go along)
    const grip = async (which) => {
      let was = null;
      let r;
      await until(async () => {
        r = await a.page.locator(`[data-handle="${which}"]`).boundingBox();
        const same = !!was && Math.hypot(r.x - was.x, r.y - was.y) < 0.5;
        was = r;
        await wait(80);
        return same;
      }, `the ${which} handle stands still`);
      return [r.x + r.width / 2, r.y + r.height / 2];
    };
    let [gx, gy] = await grip("size");
    await a.page.mouse.move(gx, gy);
    await a.page.mouse.down();
    await a.page.mouse.move(gx + 50, gy + 40, { steps: 6 });
    await a.page.mouse.up();
    await until(async () => (await props(b, "own-plant")).size > was.size + 0.1, "bigger");
    [gx, gy] = await grip("turn");
    await a.page.mouse.move(gx, gy);
    await a.page.mouse.down();
    await a.page.mouse.move(gx + 90, gy + 30, { steps: 8 });
    await a.page.mouse.up();
    await until(async () => (await props(b, "own-plant")).turn !== was.turn, "turned");
    await undo(a);
    await undo(a);
    await until(async () => JSON.stringify(await props(b, "own-plant")) === JSON.stringify(was), "and back in two steps");
    await a.page.keyboard.press("Escape");
  });

  test("carried to the tray it goes in the box; from the tray the same one comes out again, and only then a new one", async () => {
    const tray = await a.page.locator(".tray").boundingBox();
    const was = await props(a, "own-lamp");
    const [x, y] = await at(a, "own-lamp");
    await a.page.mouse.move(x, y);
    await a.page.mouse.down();
    await a.page.mouse.move(x - 60, tray.y + 40, { steps: 10 });
    assert.equal(await a.page.locator(".tray[data-over]").count(), 1, "the tray says what letting go would do");
    await a.page.mouse.up();
    await until(async () => (await piece(b, "own-lamp")).boxed, "in the box for both");
    assert.equal((await props(b, "own-lamp")).u, was.u, "and it remembers where it stood");
    // pulled out of the tray, to a place of one's choice
    const k = await a.page.locator('.kind[aria-label*="table lamp"]').boundingBox();
    await a.page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
    await a.page.mouse.down();
    await a.page.mouse.move(k.x + k.width / 2, k.y - 40, { steps: 5 });
    await a.page.mouse.move(640, 560, { steps: 8 });
    await a.page.mouse.up();
    await until(async () => (await out(b, "lamp")).length === 1 && !(await piece(b, "own-lamp")).boxed, "the same lamp stands there for both");
    assert.ok(Math.abs((await props(b, "own-lamp")).u) < 0.3, "where it was let go");
    // pressed, a second one finds its own place
    await a.page.click('.kind[aria-label*="table lamp"]');
    const two = await until(async () => {
      const all = await out(b, "lamp");
      return all.length === 2 && all;
    }, "a second lamp for both");
    assert.ok(Math.hypot(two[0].props.u - two[1].props.u, two[0].props.v - two[1].props.v) > 0.15, "beside the first, not in it");
    await undo(a);
    await until(async () => (await out(b, "lamp")).length === 1, "undone");
    await undo(a);
    await until(async () => (await piece(b, "own-lamp")).boxed, "back in the box");
    await undo(a);
    await until(async () => !(await piece(b, "own-lamp")).boxed, "and back where it stood");
    assert.deepEqual(await props(b, "own-lamp"), was);
    // pulled out of the tray only to be put back: as if it had never been touched
    await a.page.getByRole("button", { name: /^a table lamp, / }).focus();
    await a.page.keyboard.press("Delete");
    await until(async () => (await piece(b, "own-lamp")).boxed, "in the box again");
    await a.page.mouse.move(k.x + k.width / 2, k.y + k.height / 2);
    await a.page.mouse.down();
    await a.page.mouse.move(640, 560, { steps: 8 });
    await until(async () => !(await piece(b, "own-lamp")).boxed, "out");
    await a.page.mouse.move(k.x + 30, k.y + k.height / 2, { steps: 8 });
    await a.page.mouse.up();
    await until(async () => (await piece(b, "own-lamp")).boxed, "and back in");
    await undo(a);
    await until(async () => !(await piece(b, "own-lamp")).boxed, "one undo");
    assert.deepEqual(await props(b, "own-lamp"), was, "and it stands where it stood in the first place");
  });

  test("Delete takes away what the mouse points at, with nothing pressed first: furniture is gone, a note is in the drawer", async () => {
    await letGo(a);
    const lamp = await at(a, "own-lamp");
    await a.page.mouse.move(lamp[0] - 30, lamp[1], { steps: 3 });
    await a.page.mouse.move(...lamp, { steps: 3 });
    await a.page.keyboard.press("Delete");
    await until(async () => (await piece(b, "own-lamp")).boxed, "gone for both");
    const inRoom = async () => Object.values((await state(a.page)).doc.objects).filter((o) => !o.boxed).map((o) => o.id).sort();
    const left = await inRoom();
    await a.page.keyboard.press("Delete");
    await wait(200);
    assert.deepEqual(await inRoom(), left, "a second press takes nothing that was behind it");
    await undo(a);
    await until(async () => !(await piece(b, "own-lamp")).boxed, "one undo");
    await ready(a);
    // what the mouse points at, and not what is still in hand from before
    await a.page.mouse.click(...(await at(a, "own-lamp")));
    await until(async () => (await state(a.page)).selected === "own-lamp", "the lamp is in hand");
    const note = await a.page.evaluate(() => {
      const r = document.querySelector('[data-thing="welcome"]').getBoundingClientRect();
      for (let y = r.y + 8; y < r.bottom; y += 8)
        for (let x = r.x + 8; x < r.right; x += 8) {
          const el = document.elementFromPoint(x, y);
          const key = document.querySelector(".piece-key");
          const [k, o, s] = [key.getBoundingClientRect(), window.__room().doc.objects[key.dataset.piece], window.__room()];
          if (el?.closest('[data-thing="welcome"]') && !window.__furniture().pieceAt(o.x + (x - k.x) / s.view.zoom, o.y + (y - k.y) / s.view.zoom, 12)) return [x, y];
        }
    });
    assert.ok(note, "the note can be pointed at");
    await a.page.mouse.move(note[0], note[1], { steps: 4 });
    await a.page.keyboard.press("Backspace");
    await until(async () => (await piece(b, "welcome")).boxed, "the note is away");
    assert.ok(!(await piece(b, "own-lamp")).boxed, "and the lamp is not");
    // only the note waits in the box: furniture comes from the tray
    await a.page.mouse.move(...(await at(a, "own-lamp")), { steps: 4 });
    await a.page.mouse.move((await at(a, "own-lamp"))[0] + 2, (await at(a, "own-lamp"))[1]);
    await a.page.keyboard.press("Delete");
    await until(async () => (await piece(b, "own-lamp")).boxed, "the lamp too");
    await b.page.click(".drawer-btn");
    await b.page.click('.pull:has-text("the box")');
    assert.equal(await b.page.locator(".box-list li").count(), 1);
    await b.page.keyboard.press("Escape");
    for (let i = 0; i < 2; i++) await undo(a);
    await until(async () => !(await piece(b, "own-lamp")).boxed && !(await piece(b, "welcome")).boxed, "all back");
    await letGo(a);
  });

  test("a sticker that was taken away comes from the stickers again, and does not pile up unseen", async () => {
    const add = async () => {
      await b.page.click(".drawer-btn");
      await b.page.click('.pull:has-text("sticker")');
      await b.page.click('.sticker-grid button[aria-label="heart"]');
    };
    const hearts = async () => Object.values((await state(b.page)).doc.objects).filter((o) => o.type === "sticker");
    await add();
    await until(async () => (await hearts()).length === 1, "a heart");
    await b.page.keyboard.press("Delete");
    await until(async () => (await hearts())[0].boxed, "gone");
    await add();
    await until(async () => (await hearts()).length === 1 && !(await hearts())[0].boxed, "the same one again");
    await b.page.keyboard.press("Delete");
    await until(async () => (await hearts())[0].boxed, "gone again");
  });

  test("an ordinary mouse wheel shows what else is in the tray", async () => {
    const row = a.page.locator(".tray-row");
    const more = await row.evaluate((el) => el.scrollWidth - el.clientWidth);
    if (more < 20) return; // (all of it fits)
    assert.match(await row.getAttribute("data-more"), /right/, "it says that there is more");
    const r = await row.boundingBox();
    await a.page.mouse.move(r.x + r.width / 2, r.y + r.height / 2);
    for (let i = 0; i < 12; i++) await a.page.mouse.wheel(0, 240);
    await until(async () => (await row.getAttribute("data-more")) === "left", "at the other end");
    await row.evaluate((el) => (el.scrollLeft = 0));
  });

  test("there is only one record player: pressed in the tray while it is out, it is taken in hand", async () => {
    await a.page.click('.kind[aria-label*="record player"]');
    await until(async () => (await state(a.page)).selected === "own-record-player", "in hand");
    assert.equal((await out(b, "record-player")).length, 1);
    await a.page.keyboard.press("Escape");
  });

  test("the record player and its sleeve go into the box together, and come out again where both stood", async () => {
    const both = async () => Promise.all(["own-record-player", "own-record-sleeve"].map((id) => piece(b, id)));
    const was = (await both()).map((o) => o.props);
    await a.page.locator('.piece-key[data-piece="own-record-player"]').focus();
    await a.page.keyboard.press("Delete");
    await until(async () => (await both()).every((o) => o.boxed), "both away, for both");
    await a.page.click('.kind[aria-label*="record player"]');
    await until(async () => (await both()).every((o) => !o.boxed), "both out again");
    assert.deepEqual((await both()).map((o) => o.props), was);
    await undo(a);
    await until(async () => (await both()).every((o) => o.boxed), "undone: away again");
    await undo(a);
    await until(async () => (await both()).every((o) => !o.boxed), "and where they were");
    assert.deepEqual((await both()).map((o) => o.props), was);
    // the sleeve by itself
    await a.page.locator('.piece-key[data-piece="own-record-sleeve"]').focus();
    await a.page.keyboard.press("Delete");
    await until(async () => (await both()).map((o) => !!o.boxed).join() === "false,true", "only the sleeve");
    await undo(a);
    await until(async () => (await both()).every((o) => !o.boxed), "and back");
    await letGo(a);
  });

  test("the walls, the sofa and the table take another colour at once for both, and it is one step to undo", async () => {
    for (const [tab, key] of [["the wall", "paint"], ["the sofa", "cloth"], ["the table", "wood"]]) {
      await a.page.getByRole("tab", { name: tab }).click();
      const was = (await state(a.page)).doc.look[key];
      await a.page.locator(".finish").nth(2).click();
      const now = await until(async () => {
        const v = (await state(b.page)).doc.look[key];
        return v !== was && v;
      }, `${tab} for both`);
      assert.match(now, /^#[0-9a-f]{6}$/);
      assert.equal(await a.page.locator('.finish[aria-pressed="true"]').count(), 1);
      await undo(a);
      await until(async () => (await state(b.page)).doc.look[key] === was, "and back");
    }
    await a.page.getByRole("tab", { name: "furniture" }).click();
  });

  test("all of it from the keyboard", async () => {
    const mug = a.page.getByRole("button", { name: /^a cup of chai, on the right of/ });
    await mug.focus({ timeout: 3000 });
    const was = await props(a, "own-mug-b");
    await a.page.keyboard.press("ArrowLeft");
    await until(async () => (await props(b, "own-mug-b")).u < was.u, "to the left");
    await a.page.keyboard.press("Shift+ArrowDown");
    await until(async () => (await props(b, "own-mug-b")).v > was.v, "toward us");
    await a.page.keyboard.press("+");
    await until(async () => (await props(b, "own-mug-b")).size > was.size, "bigger");
    await a.page.keyboard.press("]");
    await until(async () => (await props(b, "own-mug-b")).turn === (was.turn + 1) % 24, "turned");
    await a.page.keyboard.press("Delete");
    await until(async () => (await piece(b, "own-mug-b")).boxed, "in the box");
    for (let i = 0; i < 5; i++) await undo(a);
    await until(async () => !(await piece(b, "own-mug-b")).boxed && JSON.stringify(await props(b, "own-mug-b")) === JSON.stringify(was), "five steps back");
    // its colour is among the buttons beside it: Enter leads to them, and Escape back
    await a.page.getByRole("button", { name: /^a cushion, on the left/ }).focus();
    await a.page.keyboard.press("Enter");
    const focused = () => a.page.evaluate(() => document.activeElement.getAttribute("aria-label"));
    await until(() => a.page.evaluate(() => !!document.activeElement.closest(".in-hand-bar")), "at the buttons");
    for (let i = 0; i < 6 && (await focused()) !== "colour"; i++) await a.page.keyboard.press("Tab");
    assert.equal(await focused(), "colour");
    await a.page.keyboard.press("Enter");
    await a.page.keyboard.press("Shift+Tab");
    for (let i = 0; i < 6 && !(await a.page.evaluate(() => document.activeElement.closest(".in-hand-colours"))); i++) await a.page.keyboard.press("Shift+Tab");
    await a.page.keyboard.press("Enter");
    await until(async () => /^#/.test((await props(b, "own-cushion-a")).colour ?? ""), "a colour of its own, for both");
    await a.page.keyboard.press("Escape");
    assert.match(await focused(), /^a cushion, on the left/);
    await undo(a);
    await until(async () => !(await props(b, "own-cushion-a")).colour, "undone");
  });

  test("done, and what is pulled goes along without its handles", async () => {
    await a.page.click('.tray button:has-text("done")');
    await until(async () => (await a.page.locator(".tray").count()) === 0, "the tray is gone");
    await ready(a);
    const was = await props(a, "own-plant");
    await drag(a, "own-plant", 100, 20);
    await until(async () => (await props(b, "own-plant")).u > was.u + 0.05, "it goes along");
    assert.equal((await state(a.page)).selected ?? null, null);
    assert.equal(await a.page.locator(".in-hand-bar").count(), 0);
  });
});

test("neither browser logged an error", () => {
  assert.deepEqual([...a.errors, ...b.errors].filter((e) => !/WebSocket|ERR_/.test(e)), []);
});

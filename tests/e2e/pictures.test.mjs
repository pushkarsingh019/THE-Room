// Pictures, by paste and by drop: several at once, the kinds phones make, and what is not kept of them.
import assert from "node:assert/strict";
import { cpSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import { enter, launch, objects, root, setUp, startServer, state, wait } from "./helpers.mjs";
import { by, line } from "./line.mjs";

let server, links, wire, chrome, safari, a, b;
const HEIC = readFileSync(join(root, "tests/pictures/where.heic")); // it says it was taken at the Eiffel Tower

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
/** Give the page files, as pasting into what has the cursor or dropping on the wall would. (The Mac's own clipboard is left alone.) */
const give = (page, how, files, text = "") =>
  page.evaluate(
    ({ how, files, text }) => {
      const dt = new DataTransfer();
      for (const f of files) dt.items.add(new File([Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))], f.name, { type: f.type }));
      if (text) dt.setData("text/plain", text);
      const e = how === "paste" ? new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }) : new DragEvent("drop", { dataTransfer: dt, clientX: 500, clientY: 300, bubbles: true, cancelable: true });
      document.activeElement.dispatchEvent(e);
      return e.defaultPrevented;
    },
    { how, files: files.map((f) => ({ ...f, b64: Buffer.from(f.bytes).toString("base64") })), text },
  );
/** A picture drawn in the page: `clear` leaves its corners see-through. */
const drawn = async (page, { w = 300, h = 200, clear = false, kind = "image/png" } = {}) => {
  const b64 = await page.evaluate(
    async ({ w, h, clear, kind }) => {
      const c = document.createElement("canvas");
      c.width = w;
      c.height = h;
      const g = c.getContext("2d");
      g.fillStyle = "#3a7";
      clear ? g.fillRect(w / 4, h / 4, w / 2, h / 2) : g.fillRect(0, 0, w, h);
      return c.toDataURL(kind).split(",")[1];
    },
    { w, h, clear, kind },
  );
  return { name: "drawn.png", type: kind, bytes: Buffer.from(b64, "base64") };
};
const photos = async (page) => (await objects(page)).filter((o) => o.type === "photo");
/** Do something that puts pictures up, and wait for them on the other person's wall. */
const putsUp = async (n, fn) => {
  const had = new Set((await photos(b.page)).map((o) => o.id));
  await fn();
  return until(async () => {
    const added = (await photos(b.page)).filter((o) => !had.has(o.id));
    return added.length === n && added;
  }, `${n} more on the wall`);
};
const stored = async (photo) => Buffer.from(await (await a.context.request.get(`${server.base}/assets/${photo.props.asset}`)).body());

before(async () => {
  server = await startServer();
  links = await setUp(server);
  wire = await line(server.port);
  chrome = await launch();
  safari = await launch("webkit");
  a = await enter(chrome, by(links.a, wire));
  b = await enter(safari, links.b);
  await wait(1000);
});
after(async () => {
  await chrome?.close();
  await safari?.close();
  wire?.close();
  await server?.stop({ wipe: true });
});

describe("putting pictures up", () => {
  test("three dropped together all go up, not quite on top of each other", async () => {
    const three = [await drawn(a.page), await drawn(a.page, { w: 200, h: 300 }), await drawn(a.page, { w: 250, h: 250 })];
    const up = await putsUp(3, () => give(a.page, "drop", three));
    const middles = up.map((o) => `${Math.round(o.x + o.w / 2)},${Math.round(o.y + o.h / 2)}`);
    assert.equal(new Set(middles).size, 3);
  });

  test("what is not a picture is refused in plain words", async () => {
    await give(a.page, "drop", [{ name: "tickets.pdf", type: "application/pdf", bytes: [1, 2, 3] }]);
    assert.equal((await state(a.page)).toast.text, "Only pictures can go on the wall.");
  });

  test("a picture pasted while the cursor is in the typing bar goes on the wall", async () => {
    await a.page.click(".speak input");
    await a.page.keyboard.type("look at this");
    const picture = await drawn(a.page);
    await putsUp(1, () => give(a.page, "paste", [picture]));
    assert.equal(await a.page.inputValue(".speak input"), "look at this");
    // but words that come with a picture of themselves stay words: the typing bar is left to take them
    const before = (await photos(a.page)).length;
    assert.equal(await give(a.page, "paste", [picture], "some words"), false);
    await wait(600);
    assert.equal((await photos(a.page)).length, before);
    await a.page.fill(".speak input", "");
    await a.page.mouse.click(40, 40);
  });

  test("a large cut-out keeps its see-through parts, in both browsers", async () => {
    for (const p of [a, b]) {
      const [photo] = await putsUp(1, async () => give(p.page, "drop", [await drawn(p.page, { w: 3200, h: 1600, clear: true })]));
      const corner = await p.page.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const g = new OffscreenCanvas(4, 4).getContext("2d");
        g.drawImage(img, 0, 0);
        return [...g.getImageData(1, 1, 1, 1).data];
      }, `/assets/${photo.props.asset}`);
      assert.deepEqual(corner, [0, 0, 0, 0]);
      assert.ok(Math.abs(photo.props.ar - 2) < 0.01);
    }
    // and one with nothing see-through in it is still made small
    const [solid] = await putsUp(1, async () => give(a.page, "drop", [await drawn(a.page, { w: 3200, h: 1600 })]));
    assert.match(solid.props.asset, /\.jpg$/);
  });

  test("an iPhone's photo goes up from Chrome, without where it was taken", { skip: process.platform !== "darwin" }, async () => {
    for (const type of ["image/heic", ""]) {
      const [photo] = await putsUp(1, () => give(a.page, "drop", [{ name: "IMG_0412.HEIC", type, bytes: HEIC }]));
      assert.ok(Math.abs(photo.props.ar - 4 / 3) < 0.01);
      await until(() => b.page.$eval(`[data-thing="${photo.id}"] img`, (img) => img.complete && img.naturalWidth === 1200), "Ben can see it");
      const file = await stored(photo);
      assert.ok(!file.includes("Exif") && !file.includes("GPS"), "nothing but the picture was kept");
    }
  });

  test("nor is it kept from an ordinary photo", { skip: process.platform !== "darwin" }, async () => {
    // (the same photo as a JPEG, as the Mac makes it: that still has the place in it)
    const res = await a.context.request.post(`${new URL(a.page.url()).origin}/api/readable`, { data: HEIC, headers: { origin: new URL(a.page.url()).origin } });
    const jpeg = await res.body();
    assert.ok(jpeg.includes("Exif"), "the photo says where it was taken");
    // whatever it is called: a photo saved under another name is still a photo
    for (const [name, type] of [["us.jpg", "image/jpeg"], ["us.png", "image/png"], ["us.gif", "image/gif"]]) {
      const [photo] = await putsUp(1, () => give(a.page, "drop", [{ name, type, bytes: jpeg }]));
      assert.ok(!(await stored(photo)).includes("Exif"), name);
    }
  });

  test("a picture added while the room is out of reach goes up when it is back", async () => {
    const picture = await drawn(a.page);
    const [photo] = await putsUp(1, async () => {
      wire.cut();
      await until(async () => (await state(a.page)).phase === "away", "the room is out of reach");
      await give(a.page, "drop", [picture]);
      await until(async () => /goes up when it is back/.test((await state(a.page)).toast?.text ?? ""), "it says so");
      await wait(300);
      wire.resume();
    });
    assert.ok(Math.abs(photo.x + photo.w / 2 - (await a.page.evaluate(() => (500 - window.innerWidth / 2) / window.__room().view.zoom + window.__room().view.cx))) < 1, "where it was dropped");
  });

  test("also when the room comes back as a newer release, for which the page loads itself afresh", async () => {
    const newer = join(server.data, "newer");
    cpSync(process.env.ROOM_DIST ?? join(root, "dist"), newer, { recursive: true });
    writeFileSync(join(newer, "build.txt"), "newer\n");
    const picture = await drawn(a.page);
    const before = (await photos(a.page)).length;
    await a.page.evaluate(() => (window.fromBefore = true));
    await server.stop();
    await until(async () => (await state(a.page)).phase === "away", "the room is gone", 15000);
    await give(a.page, "drop", [picture]);
    await until(async () => /goes up when it is back/.test((await state(a.page)).toast?.text ?? ""), "it says so");
    server = await startServer({ data: server.data, port: server.port, env: { ROOM_DIST: newer } });
    await until(async () => (await state(a.page)).build === "newer" && !(await a.page.evaluate(() => window.fromBefore)), "the page is the new one", 15000);
    await until(async () => (await photos(a.page)).length === before + 1, "and the picture is up");
  });
});

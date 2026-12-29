// Not a test: opens the room as both people and saves pictures of it, for looking at by eye.
//   node tests/e2e/look.mjs [folder]
// Each person's camera shows a stand-in made in Blender (nobody real), and the hour of day is set by hand for each
// picture so the light can be judged at every part of the day.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { enter, launch, personCamera, root, shots, startServer, wait } from "./helpers.mjs";

const out = process.argv[2] ?? shots;
mkdirSync(out, { recursive: true });
const tmp = mkdtempSync(join(tmpdir(), "room-look-"));

let server = await startServer();
const chromeA = await launch("chrome", { camera: personCamera("ana") });
const chromeB = await launch("chrome", { camera: personCamera("ben") });
const shot = (d, name) => d.page.screenshot({ path: join(out, `${name}.png`) });

// 0. the very first page: making the room
const first = await chromeA.newContext({ viewport: { width: 1280, height: 800 } });
const sp0 = await first.newPage();
await sp0.goto(server.setupLink());
await wait(900);
await sp0.fill("#a", "Ana");
await sp0.fill("#b", "Ben");
await sp0.click("#b-colors label:nth-child(2)");
await wait(500);
await sp0.screenshot({ path: join(out, "00-making-the-room.png") });
await sp0.click("button.wide");
await sp0.waitForSelector("#done:not([hidden])");
await wait(300);
await sp0.screenshot({ path: join(out, "00-two-keys.png") });
const links = { a: await sp0.textContent("#a-link"), b: await sp0.textContent("#b-link") };
await first.close();
const paste = (page, text) =>
  page.evaluate((t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
/** Paste a small painted picture, as if it were a photo from someone's phone. */
const pastePhoto = (page, kind) =>
  page.evaluate(async (kind) => {
    const c = document.createElement("canvas");
    c.width = 900;
    c.height = kind === "tall" ? 1100 : 640;
    const g = c.getContext("2d");
    const sky = g.createLinearGradient(0, 0, 0, c.height);
    for (const [i, col] of (kind === "tall" ? ["#2b3a67", "#b0619b", "#f7a072", "#ffd9a0"] : ["#8fc3e8", "#cfe6f2", "#fbe3b5"]).entries()) sky.addColorStop(i / 3, col);
    g.fillStyle = sky;
    g.fillRect(0, 0, c.width, c.height);
    g.fillStyle = kind === "tall" ? "#ffe9b0" : "#fff6d8";
    g.beginPath();
    g.arc(kind === "tall" ? 450 : 660, c.height * 0.62, 70, 0, 7);
    g.fill();
    g.fillStyle = kind === "tall" ? "#3a2a4a" : "#6fa37c";
    g.beginPath();
    g.moveTo(0, c.height);
    for (let x = 0; x <= 900; x += 30) g.lineTo(x, c.height * 0.72 + Math.sin(x / 110) * 46 + Math.sin(x / 37) * 12);
    g.lineTo(900, c.height);
    g.fill();
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    const dt = new DataTransfer();
    dt.items.add(new File([blob], "photo.jpg", { type: "image/jpeg" }));
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, kind);
const move = (page, id, x, y, rot) => page.evaluate(([id, x, y, rot]) => window.__arrange(id, x, y, rot), [id, x, y, rot]);
const ids = (page, type) => page.evaluate((type) => Object.values(window.__room().doc.objects).filter((o) => o.type === type && !o.boxed).map((o) => o.id), type);
const errors = [];
const done = async (who, d) => {
  if (d.errors.length) errors.push([who, d.errors]);
  await d.context.close();
};

try {
  // 1. the first time: an empty room in the morning, and the same room late at night
  let a = await enter(chromeA, links.a, { query: "?hour=9.5" });
  await wait(600);
  await shot(a, "01-walking-in-1");
  await wait(700);
  await shot(a, "01-walking-in-2");
  await wait(2200);
  await shot(a, "01-first-morning");
  await done("a", a);

  // 2. the two of them, far apart: her early evening, his morning
  a = await enter(chromeA, links.a, { query: "?hour=18.4&hour2=8.2" });
  await wait(2800);
  await shot(a, "02-alone-two-skies");
  let b = await enter(chromeB, links.b, { query: "?hour=8.2&hour2=18.4" });
  await wait(700);
  await shot(a, "03-the-other-arrives");
  await wait(3200);
  await shot(a, "03-first-lamp");
  await a.page.click('.tile.mine button[aria-label="turn microphone on"]');
  await a.page.click('.tile.mine button[aria-label="turn camera on"]');
  await b.page.click('.tile.mine button[aria-label="turn camera on"]');
  for (const d of [a, b]) await d.page.waitForFunction(() => window.__room().seated.a && window.__room().seated.b, null, { timeout: 20000 });
  await b.page.fill(".speak input", "can't talk, in the library. tell me about your day?");
  await b.page.keyboard.press("Enter");
  await b.page.mouse.move(760, 470);
  await wait(1800);
  await shot(a, "04-together");
  await shot(b, "04-together-from-the-other-side");

  // 3. the drawer
  await a.page.click(".drawer-btn");
  await wait(500);
  await shot(a, "05-drawer");
  await a.page.click('.pull:has-text("sticker")');
  await wait(400);
  await shot(a, "06-stickers");
  await a.page.click('.sticker-grid button[aria-label="plant"]');
  await a.page.mouse.click(60, 60);

  // 4. a wall that has been lived in for a while
  await paste(a.page, "tomorrow: your turn to pick the film");
  await a.page.mouse.click(60, 60);
  await paste(b.page, "saw this and thought of you");
  await b.page.mouse.click(60, 60);
  await pastePhoto(a.page, "wide");
  await wait(900);
  await pastePhoto(b.page, "tall");
  await wait(900);
  await a.page.click(".drawer-btn");
  await a.page.click('.pull:has-text("sticker")');
  await a.page.click('.sticker-grid button[aria-label="heart"]');
  await a.page.mouse.click(60, 60);
  await wait(300);
  const notes = (await ids(a.page, "note")).filter((id) => id !== "welcome");
  const photos = await ids(a.page, "photo");
  const stickers = await ids(a.page, "sticker");
  await move(a.page, "welcome", 505, 118, -4);
  await move(a.page, notes[0], 880, 96, 3);
  await move(a.page, notes[1], 520, 520, -2);
  await move(a.page, photos[0], 760, 330, 2);
  await move(a.page, photos[1], 560, 300, -5);
  await move(a.page, stickers[0], 1060, 520, 8);
  await move(a.page, stickers[1], 700, 250, -10);
  await a.page.mouse.click(60, 60);
  await a.page.mouse.move(900, 620);
  await wait(900);
  await shot(a, "07-lived-in");

  // picking a thing up
  const box = await a.page.locator(`[data-thing="${photos[0]}"]`).boundingBox();
  await a.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await a.page.mouse.down();
  await a.page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 + 30, { steps: 5 });
  await wait(300);
  await shot(a, "08-picked-up");
  await a.page.mouse.up();
  await a.page.keyboard.press("Meta+z");
  await a.page.mouse.click(60, 60);

  // 5. chess
  await a.page.click(".drawer-btn");
  await a.page.click('.pull:has-text("chess")');
  await wait(1500);
  await a.page.mouse.click(60, 60);
  await shot(a, "09-chess");

  // 6. a film: paste a link, press play, the lights go down for both
  await paste(a.page, "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
  await wait(4500);
  await a.page.mouse.click(60, 60);
  await shot(a, "10-film-arrives");
  const frame = a.page.frames().find((f) => f.url().includes("/video/"));
  await frame.evaluate(() => window.__player.playVideo());
  await wait(5000);
  await shot(a, "11-lights-down");
  await shot(b, "11-lights-down-other-side");
  await frame.evaluate(() => window.__player.pauseVideo());
  await wait(600);

  // 7. a phone
  const phone = await enter(chromeB, links.b, { viewport: { width: 390, height: 780 }, touch: true, density: 1, query: "?hour=8.2&hour2=18.4" });
  await wait(3000);
  await shot(phone, "12-phone");
  await phone.page.tap(".drawer-btn");
  await wait(500);
  await shot(phone, "13-phone-drawer");
  await done("phone", phone);
  await done("a", a);
  await done("b", b);

  // 8. months later: many evenings on the string, and something left while you were out
  await server.stop();
  const days = [];
  for (let i = 0; i < 57; i++) days.push(new Date(Date.UTC(2026, 7, 1 + Math.floor(i * 2.4))).toISOString().slice(0, 10));
  spawnSync("bun", ["-e", `import { Database } from "bun:sqlite"; const db = new Database(process.argv[1]); const d = JSON.parse(db.query("select value from kv where key='doc'").get().value); d.together = ${JSON.stringify(days)}; db.query("update kv set value=? where key='doc'").run(JSON.stringify(d));`, join(server.data, "room.db")], { cwd: root, stdio: "inherit" });
  server = await startServer({ data: server.data, port: server.port });
  a = await enter(chromeA, links.a, { query: "?hour=21.6&hour2=21.6" });
  await wait(600);
  await a.page.goto("about:blank"); // Ana looks in, and leaves
  await wait(300);
  b = await enter(chromeB, links.b, { query: "?hour=21.6&hour2=21.6" });
  await paste(b.page, "goodnight ♡ sleep well");
  await wait(500);
  const left = (await ids(b.page, "note")).at(-1);
  await move(b.page, left, 250, 540, 4);
  await wait(400);
  await done("b", b);
  await wait(400);
  await a.page.goto(server.base + "/?hour=21.6&hour2=21.6"); // and comes back later
  await a.page.waitForFunction(() => window.__room?.().phase === "in");
  await wait(3200);
  await shot(a, "14-night-something-left-for-you");
  await done("a", a);

  // 9. what you make together, each by another light
  for (const [name, hours] of [["page", "?hour=18.8&hour2=8.4"], ["draw", "?hour=22.4&hour2=5.8"], ["map", "?hour=13&hour2=16"]]) {
    a = await enter(chromeA, links.a, { query: hours });
    await a.page.click(".drawer-btn");
    await a.page.click(`.pull:has-text("${name}")`);
    await wait(2500);
    await shot(a, `15-${name}`);
    await a.page.evaluate((n) => window.__pick(Object.values(window.__room().doc.objects).find((o) => o.props.activity === n && !o.boxed).id), name);
    await a.page.keyboard.press("Backspace"); // into the box, so the next one has the wall
    await wait(400);
    await done("a", a);
  }

  // 10. the closed door
  const stranger = await chromeA.newContext({ viewport: { width: 1280, height: 800 } });
  const sp = await stranger.newPage();
  await sp.goto(server.base);
  await wait(300);
  await sp.screenshot({ path: join(out, "16-closed-door.png") });
  await stranger.close();

  if (errors.length) console.log("errors:", JSON.stringify(errors, null, 1));
  console.log("pictures saved in", out);
} finally {
  await chromeA.close();
  await chromeB.close();
  await server.stop({ wipe: true });
  rmSync(tmp, { recursive: true, force: true });
}

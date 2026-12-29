// Two still pictures of the empty room, one by day and one at night, for a browser that cannot paint it. The room paints
// them itself, so they are always of the room as it is now. Run it again after the empty room has been rendered again.
//   bun scripts/build.ts && node art/plain.mjs
import { writeFileSync } from "node:fs";
import { enter, launch, setUp, startServer, until, wait } from "../tests/e2e/helpers.mjs";

const WIDTH = 1680;
const QUALITY = 0.8;
const server = await startServer();
const links = await setUp(server);
const browser = await launch();
try {
  for (const [name, hour] of [["day", 13], ["night", 21.5]]) {
    const { page, context } = await enter(browser, links.a, { query: `?hour=${hour}&hour2=${hour}` });
    await until(() => page.evaluate(() => (window.__furniture()?.painter.done.skies ?? 0) >= 6), "what is outside has come", 30000);
    await wait(500);
    const got = await page.evaluate(
      ([WIDTH, QUALITY, night]) => {
        const { painter, frame } = window.__furniture();
        const [left, right, top, bottom] = [-600, 2200, -500, 1300]; // (VIEW in src/shared/camera.ts)
        const none = document.createElement("canvas");
        none.width = none.height = 4;
        painter.name(none); // (whose room it is is not in it)
        const dark = { ...frame.mood.sunA, light: [0, 0, 0] }; // nor the sun, which would stand still
        const look = Object.fromEntries(Object.keys(frame.look).map((k) => [k, [1, 1, 1]]));
        const zoom = WIDTH / (right - left);
        // (by night there is a lamp on somewhere, wherever it stands: warm, and from no side in particular)
        const lights = { ...frame.mood.lights };
        if (night) lights.fill = [0.3, 0.17, 0.085];
        const lit = { ...frame.mood, lights, sunA: dark, sunB: { ...frame.mood.sunB, light: [0, 0, 0] } };
        painter.paint({ ...frame, left, top, zoom, shift: [0, 0, 0], pieces: [], film: null, filmGlow: [0, 0, 0], faces: { a: null, b: null }, mood: lit, look, breeze: 0 }, WIDTH, Math.round((bottom - top) * zoom), 1, null);
        return painter.canvas.toDataURL("image/webp", QUALITY);
      },
      [WIDTH, QUALITY, name === "night"],
    );
    const bytes = Buffer.from(got.split(",")[1], "base64");
    writeFileSync(new URL(`../src/client/lifelike/room/plain-${name}.webp`, import.meta.url), bytes);
    console.log(`plain-${name}.webp`, Math.round(bytes.length / 1024), "KB");
    await context.close();
  }
} finally {
  await browser.close();
  await server.stop({ wipe: true });
}

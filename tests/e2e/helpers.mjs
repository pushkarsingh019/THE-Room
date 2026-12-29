// Shared set-up for the browser tests: a real room server on spare ports, and real browsers for the two people.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, webkit } from "playwright";

export const root = join(dirname(fileURLToPath(import.meta.url)), "../..");
export const shots = join(root, "tests/e2e/shots");

const passing = [];
process.on("exit", () => passing.forEach((d) => rmSync(d, { recursive: true, force: true })));
/** A folder that is gone again when these tests are over. */
export const tempDir = (name) => (passing.push(mkdtempSync(join(tmpdir(), name))), passing.at(-1));

let nextPort = 5102 + Math.floor(Math.random() * 400) * 2; // (above 5000, where the Mac itself answers, for AirPlay, and 5060 and 5061, which no browser will talk to)

/**
 * Start a room with nobody set up yet. `data` can be reused to restart the same room.
 *
 * To run the same tests against a built release behind its real address (see scripts/check-deployed.sh), set
 * ROOM_URL / ROOM_ACT_URL to the address, E2E_PORT to the local port it forwards to, and E2E_CWD to the release.
 */
export async function startServer({ data, port: wanted, env = {} } = {}) {
  const dir = data ?? mkdtempSync(join(tmpdir(), "room-e2e-"));
  const fixed = process.env.E2E_PORT ? Number(process.env.E2E_PORT) : 0;
  const port = wanted ?? (fixed || nextPort);
  if (!wanted && !fixed) nextPort += 2;
  const proc = spawn("bun", ["src/server/main.ts"], {
    cwd: process.env.E2E_CWD ?? root,
    // (no test asks Claude anything: a key that is put in here is looked at by nobody, and a suite that wants a helper brings
    // its own. And a new room only gets a record player when it has been told of a Music app: this one is not there, which is
    // how most rooms on a Mac begin)
    env: { ...process.env, ROOM_MUSIC: "/nowhere/Room Records.app", ROOM_HELPER_API: "http://127.0.0.1:9", ROOM_DATA: dir, ROOM_PORT: String(port), ROOM_ACT_PORT: String(port + 1), ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  proc.stdout.on("data", (d) => (log += d));
  proc.stderr.on("data", (d) => (log += d));
  // (by its number: at "localhost" a browser asks [::1] first, and another program that listens only there would answer it)
  const base = process.env.ROOM_URL ?? `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) {
    // another test run may have this port already, and would answer just as well: wait for our own room, or move along
    if (proc.exitCode !== null && !wanted && !fixed && /EADDRINUSE|in use/.test(log)) return startServer({ data: dir, env });
    try {
      // (it can answer a moment before what it has printed, with the setup link in it, gets here)
      if ((await fetch(`${base}/healthz`)).ok && log.includes("room listening")) break;
    } catch {}
    if (i > 100) {
      proc.kill("SIGTERM");
      throw new Error("the room did not start:\n" + log);
    }
    await new Promise((r) => setTimeout(r, 50));
  }
  return {
    base,
    port,
    data: dir,
    log: () => log,
    setupLink: () => log.match(/Open: (\S+)/)?.[1],
    async stop({ wipe = false } = {}) {
      // it may have been stopped already, by a test that takes the room away
      if (proc.exitCode === null && proc.signalCode === null) {
        proc.kill("SIGTERM");
        await new Promise((r) => proc.once("exit", r));
      }
      if (wipe) rmSync(dir, { recursive: true, force: true });
    },
  };
}

/** Enter, by somebody who lets go of it a little late: the keyboard goes on saying it. */
export async function holdEnter(page) {
  await page.keyboard.down("Enter");
  await wait(600);
  for (let i = 0; i < 4; i++) await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
}

/** Set a fresh room up for Ana and Ben through the real setup endpoint, and return their private links. */
export async function setUp(server, names = { a: "Ana", b: "Ben" }) {
  const k = new URL(server.setupLink()).searchParams.get("k");
  const res = await fetch(`${server.base}/api/setup`, {
    method: "POST",
    headers: { origin: server.base, "content-type": "application/json" },
    body: JSON.stringify({ k, a: { name: names.a }, b: { name: names.b } }),
  });
  if (!res.ok) throw new Error("setup failed");
  return (await res.json()).links;
}

const CHROME_ARGS = [
  "--use-fake-device-for-media-stream",
  "--use-fake-ui-for-media-stream",
  // Several checkouts are tested on this Mac at once, and its graphics chip then has to be started again now and then. Chrome
  // gives a page nothing for two minutes after that; these two switches, made for tests, let it have it back at once.
  "--disable-domain-blocking-for-3d-apis",
  "--disable-gpu-process-crash-limit",
];

/** `camera` is a .y4m or .mjpeg file to play as this browser's camera, in place of Chrome's test pattern. */
export async function launch(kind = "chrome", { camera } = {}) {
  if (kind === "webkit") return webkit.launch();
  return chromium.launch({ channel: "chrome", headless: true, args: [...CHROME_ARGS, ...(camera ? [`--use-file-for-fake-video-capture=${camera}`] : [])] });
}

/** A camera that shows one of the two stand-in people (made in Blender, nobody real; see art/figures.py). */
export function personCamera(who) {
  const file = join(tempDir("room-cam-"), `${who}.mjpeg`);
  const frame = readFileSync(join(root, `tests/e2e/people/${who}.jpg`));
  writeFileSync(file, Buffer.concat(Array.from({ length: 12 }, () => frame)));
  return file;
}

/**
 * One person's device: opens their private link and waits until they are in the room.
 * (With a phone's density of 2 or 3, Chrome's pretend phone draws a film or a board too small in pictures. Real phones
 * do not. For pictures, use `density: 1`.)
 */
export async function enter(browser, link, { viewport = { width: 1280, height: 800 }, touch = false, density = touch ? 2 : 1, query = process.env.E2E_QUERY ?? "", prepare } = {}) {
  const context = await browser.newContext({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: density });
  if (prepare) await prepare(context); // routes and scripts that must be in place before the room loads
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  await page.goto(link);
  if (query) await page.goto(new URL(link).origin + "/" + query);
  await page.waitForFunction(() => window.__room?.().phase === "in");
  await page.waitForSelector(".thing-tile");
  return { page, context, errors };
}

/**
 * For `prepare`: has chosen the window rather than the sofa, as each device remembers it. Chrome's pretend camera has nobody in
 * its picture, and whoever is on the sofa and cannot be found is not shown in their window instead.
 */
export const inWindow = (context) => context.addInitScript(() => localStorage.getItem("room-seat") ?? localStorage.setItem("room-seat", "no"));

/** Everything that was put up has landed, and is where it will stay. */
export const landed = (page) => page.waitForFunction(() => document.getAnimations().every((a) => a.animationName !== "land" || a.playState === "finished"));

/** On an upright phone: slide the room along with a finger until this thing is in the middle of the screen. */
export async function toMiddle(page, cdp, what) {
  const box = await page.locator(what).boundingBox();
  const off = page.viewportSize().width / 2 - (box.x + box.width / 2);
  const from = page.viewportSize().width / 2 - off / 2;
  const touch = (type, x) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: x === null ? [] : [{ x, y: 140, id: 0 }] });
  await touch("touchStart", from);
  for (let i = 1; i <= 8; i++) await touch("touchMove", from + (off * i) / 8);
  await touch("touchEnd", null);
  return page.locator(what).boundingBox();
}

/**
 * A line to the room that can die without the room noticing, as when a laptop changes from one Wi-Fi to another: the
 * page comes back on a new one, and the room goes on counting the old one in.
 */
export async function dyingLine(context) {
  let line;
  await context.routeWebSocket(/\/ws(\?|$)/, (ws) => {
    const mine = (line = { ws, dead: false });
    const server = ws.connectToServer();
    ws.onMessage((m) => mine.dead || server.send(m));
    server.onMessage((m) => mine.dead || ws.send(m));
    ws.onClose(() => mine.dead || server.close());
    server.onClose(() => mine.dead || ws.close());
  });
  return {
    /** From now on nothing gets through, and the page does not know. */
    mute() {
      line.dead = true;
    },
    async die() {
      line.dead = true;
      await line.ws.close();
    },
  };
}

export const state = (page) => page.evaluate(() => window.__room());
export const objects = (page) => page.evaluate(() => Object.values(window.__room().doc.objects));
export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** Wait until something is so. `what` says it in words, for when it never is. */
export async function until(fn, what, ms = 6000) {
  const start = Date.now();
  let last;
  while (Date.now() - start < ms) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = e;
    }
    await wait(40);
  }
  throw new Error(`waited ${ms}ms for: ${what} (last: ${last instanceof Error ? last : JSON.stringify(last)})`);
}

/** Note every address a browser asks for, from the first moment. For `prepare` above. */
export const noting = (asked) => (context) => {
  context.on("request", (r) => asked.add(r.url()));
  context.on("page", (p) => p.on("websocket", (s) => asked.add(s.url())));
};

/**
 * A room with a plain wall, as on a computer that can neither paint it nor cut people out. For `prepare` above, in tests
 * about something else: on a busy Mac Safari's engine now and then loses what either of them draws with, mostly in the first
 * seconds. The room then says so, and loads itself anew (src/client/lifelike/run.ts) in the middle of whatever is being tried.
 */
export const plainWall = (context) =>
  context.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...more) {
      return kind === "webgl2" ? null : real.call(this, kind, ...more);
    };
    delete window.OffscreenCanvas; // (people are cut out in a worker, with a canvas of its own: lifelike/cut)
  });

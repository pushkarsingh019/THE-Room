// How fast the room is, in numbers. Not a test: it says how things are, and compare.mjs says whether they got better.
//   node scripts/perf/measure.mjs [--at <checkout>] [--set climb|held] [--only open,update,look,work,drag,table,mend] [--out <folder>] [--dist <built>]
// The checkout has to be built. Both people are real browsers, and between them and the room is a line as long as the one
// between two countries (line.mjs). What each number means, and which way is better, is in metrics.mjs.
import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { loadavg, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { launch, wait } from "../../tests/e2e/helpers.mjs";
import { line } from "./line.mjs";
import { METRICS, PARTS, SETS } from "./metrics.mjs";
import { MUCH, quiet, watch } from "./quiet.mjs";

const arg = (n) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const at = resolve(arg("at") ?? join(import.meta.dirname, "../.."));
const setName = arg("set") ?? "climb";
const how = SETS[setName];
if (!how) throw new Error(`no such set: ${setName}`);
const only = arg("only")?.split(",");
for (const n of only ?? []) if (!PARTS.includes(n)) throw new Error(`no such part: ${n}`);
const wants = (n) => !only || only.includes(n);
const folder = arg("out");
if (folder) mkdirSync(folder, { recursive: true });
const values = {};
/** What did not work, and why. It is never a slow result: compare.mjs counts it by itself. */
const failed = [];
const say = (name, v) => {
  if (!METRICS[name]) throw new Error(`${name} is not in metrics.mjs`);
  if (typeof v !== "number" || !Number.isFinite(v)) throw new Error(`${name} is not a number: ${v}`);
  values[name] = Math.round(v * 100) / 100;
  console.log(`${name.padEnd(28)} ${values[name]}`);
};
/** Times the graphics chip dropped a page, by part. Then nothing is painted and nobody is cut out any more. */
const dropped = [];
/** What was measured in tries that do not count, so that nothing is thrown away unseen. */
const thrown = [];
/** Parts that did not work at first and then did, with how things stood. Not thrown away: compare.mjs counts them for each side. */
const stumbled = [];
/** How much of the graphics chip others had meanwhile, in %, by part. */
const others = {};
let now = "";
/**
 * One part of it, with browsers of its own. When it fails, the others still count. When the graphics chip dropped a page
 * (something else on this Mac may have had too much of it) nothing it measured is worth anything, and it is done again.
 */
async function part(name, job) {
  if (!wants(name)) return;
  for (let go = 0; ; go++) {
    const [already, lost, errors] = [{ ...values }, dropped.length, pageErrors.length];
    now = name;
    let why;
    let had = () => 0;
    try {
      main.mend();
      had = watch();
      if (server.dist !== dist || server.still) await restart(dist); // (the part before may have ended in the middle of something)
      await job(go);
    } catch (e) {
      why = String(e?.message ?? e).split("\n")[0];
    }
    const stood = why ? await standing() : "";
    for (const c of chromes.splice(0)) await c.close().catch(() => {});
    others[name] = Math.round(had());
    // Neither depends on what came out, only on what else was going on.
    const spoilt = dropped.length > lost ? "the graphics chip dropped the page" : others[name] > MUCH ? `others had ${others[name]} % of the graphics chip` : "";
    if (spoilt && go < 2) {
      const these = Object.fromEntries(Object.entries(values).filter(([n]) => !(n in already)));
      thrown.push({ part: name, why: spoilt, values: these, errors: pageErrors.slice(errors) });
      for (const n of Object.keys(these)) delete values[n];
      pageErrors.length = errors;
      console.log(`# ${name}: ${spoilt}, so once more`);
      await quiet(3);
      continue;
    }
    if (dropped.length > lost) {
      for (const n of Object.keys(values)) if (!(n in already)) delete values[n];
      why = spoilt;
    }
    if (why && !dropped.slice(lost).length && !stumbled.some((s) => s.part === name)) {
      stumbled.push({ part: name, why, stood });
      for (const n of Object.keys(values)) if (!(n in already)) delete values[n];
      console.log(`# ${name} did not work: ${why}. Once more\n# ${stood}`);
      continue;
    }
    if (why) failed.push({ part: name, why, dropped: dropped.length > lost }), console.log(`# FAILED ${name}: ${why}`);
    return;
  }
}
/** Two doors next to each other that nobody else on this Mac is using. */
async function doors() {
  const free = (port) => new Promise((r) => {
    const s = createServer().once("error", () => r(false)).listen(port, "127.0.0.1", () => s.close(() => r(true)));
  });
  for (;;) {
    const port = 20_000 + Math.floor(Math.random() * 14_000) * 2;
    if ((await free(port)) && (await free(port + 1))) return port;
  }
}
async function room(dist, data, port, near, act, still = false) {
  const proc = spawn("bun", [...(still ? ["--preload", join(import.meta.dirname, "still.mjs")] : []), "src/server/main.ts"], {
    cwd: at,
    // (a new room only gets its record player when it has been told of a Music app: this one is not there)
    env: { ...process.env, ROOM_MUSIC: "/nowhere/Room Records.app", ROOM_DATA: data, ROOM_DIST: dist, ROOM_PORT: String(port), ROOM_ACT_PORT: String(port + 1), ROOM_URL: near, ROOM_ACT_URL: act },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  for (const s of [proc.stdout, proc.stderr]) s.on("data", (d) => (log += d));
  for (let i = 0; ; i++) {
    try {
      if ((await fetch(`http://127.0.0.1:${port}/healthz`)).ok && log.includes("room listening")) break;
    } catch {}
    if (i > 400 || proc.exitCode !== null) {
      proc.kill("SIGKILL");
      throw new Error("the room did not start:\n" + log);
    }
    await wait(50);
  }
  return { dist, still, log: () => log, stop: () => (proc.exitCode === null ? new Promise((r) => (proc.once("exit", r), proc.kill("SIGTERM"))) : null) };
}

/**
 * Runs in the page before anything else. The room can be seen when it was really painted and the dark before it has
 * begun to go, whatever the app says about it. It also listens to the pictures people are cut out of, and to the call.
 */
const watcher = () => {
  const p = (window.__perf = { lit: 0, cuts: [], calls: [] });
  const seen = () => {
    const c = document.querySelector(".room-picture");
    const dark = document.querySelector(".coming-in");
    // (nor can it be seen through something that is see-through itself)
    let there = 1;
    for (let e = c; e; e = e.parentElement) {
      const s = getComputedStyle(e);
      there *= s.visibility === "hidden" || s.display === "none" ? 0 : Number(s.opacity);
    }
    return there > 0.9 && window.__room?.().lit && window.__furniture?.()?.painter.done.paints > 0 && c && !c.hidden && c.width >= innerWidth * 0.5 && (!dark || getComputedStyle(dark).opacity < 0.9);
  };
  const t = setInterval(() => seen() && ((p.lit = performance.now()), clearInterval(t)), 4);
  const post = Worker.prototype.postMessage;
  const sent = new Map();
  Worker.prototype.postMessage = function (m, ...rest) {
    if (m?.picture) {
      sent.set(m.id, performance.now());
      if (!this.__heard) {
        this.__heard = true;
        this.addEventListener("message", ({ data: d }) => {
          if (d.mask && sent.has(d.id)) p.cuts.push({ ms: performance.now() - sent.get(d.id), dots: d.w * d.h });
          sent.delete(d.id);
        });
      }
    }
    return post.call(this, m, ...rest);
  };
  // what is laid aside on the graphics chip, counted where it is asked for (4/3 for a picture with its smaller copies)
  const G = WebGL2RenderingContext.prototype;
  const size = { [G.R8]: 1, [G.RG8]: 2, [G.R16F]: 2, [G.RGB8]: 4, [G.RG16F]: 4, [G.R32F]: 4, [G.RGBA16F]: 8, [G.RG32F]: 8, [G.RGBA32F]: 16, [G.DEPTH_COMPONENT16]: 2, [G.RED]: 1, [G.RG]: 2 };
  // (looked at without holding on to it: what the page lets go of has to be able to go)
  const all = new Set();
  const about = new WeakMap();
  const held = {
    set(t, bytes, small = false) {
      if (!t) return;
      if (!about.has(t)) all.add(new WeakRef(t));
      about.set(t, { bytes, small });
    },
    small: (t) => about.has(t) && (about.get(t).small = true),
    delete: (t) => t && about.has(t) && (about.get(t).bytes = 0),
  };
  p.chip = () => {
    let sum = 0;
    for (const r of all) {
      const it = about.get(r.deref());
      if (it) sum += it.bytes * (it.small ? 4 / 3 : 1);
      else all.delete(r);
    }
    return sum;
  };
  const bound = (gl, to) => gl.getParameter(to === gl.TEXTURE_2D ? gl.TEXTURE_BINDING_2D : to === gl.TEXTURE_2D_ARRAY ? gl.TEXTURE_BINDING_2D_ARRAY : to === gl.TEXTURE_3D ? gl.TEXTURE_BINDING_3D : gl.TEXTURE_BINDING_CUBE_MAP);
  const wrap = (name, count) => {
    const real = G[name];
    G[name] = function (...a) {
      const out = real.apply(this, a);
      count(this, ...a);
      return out;
    };
  };
  wrap("texStorage2D", (gl, to, n, f, w, h) => held.set(bound(gl, to), w * h * (size[f] ?? 4), n > 1));
  wrap("texStorage3D", (gl, to, n, f, w, h, d) => held.set(bound(gl, to), w * h * d * (size[f] ?? 4), n > 1));
  wrap("texImage2D", (gl, to, level, f, ...a) => {
    if (level) return;
    const pic = a.length < 5 ? a.at(-1) : { width: a[0], height: a[1] };
    held.set(bound(gl, to), (pic?.videoWidth ?? pic?.naturalWidth ?? pic?.width ?? 0) * (pic?.videoHeight ?? pic?.naturalHeight ?? pic?.height ?? 0) * (size[f] ?? 4));
  });
  wrap("generateMipmap", (gl, to) => held.small(bound(gl, to)));
  wrap("renderbufferStorage", (gl, to, f, w, h) => held.set(gl.getParameter(gl.RENDERBUFFER_BINDING), w * h * (size[f] ?? 4)));
  wrap("renderbufferStorageMultisample", (gl, to, n, f, w, h) => held.set(gl.getParameter(gl.RENDERBUFFER_BINDING), w * h * (size[f] ?? 4) * Math.max(1, n)));
  for (const name of ["deleteTexture", "deleteRenderbuffer"]) wrap(name, (gl, t) => held.delete(t));
  const Call = window.RTCPeerConnection;
  window.RTCPeerConnection = class extends Call {
    constructor(...a) {
      super(...a);
      p.calls.push(this);
    }
  };
};
/** What has arrived of the other one's picture so far. */
const arrived = (d) =>
  d.page.evaluate(async () => {
    const it = { frames: 0, px: 0 };
    for (const c of window.__perf.calls) {
      if (c.connectionState !== "connected") continue;
      for (const s of (await c.getStats()).values()) if (s.type === "inbound-rtp" && s.kind === "video") (it.frames += s.framesDecoded ?? 0), (it.px = Math.max(it.px, (s.frameWidth ?? 0) * (s.frameHeight ?? 0)));
    }
    return it;
  });
/** The stand-in person, but not holding still: a camera that shows one picture for ever is easier than any real one. */
function movingCamera(who) {
  const file = join(cameras, `${who}.mjpeg`);
  if (!existsSync(file)) {
    const pic = join(import.meta.dirname, `../../tests/e2e/people/${who}.jpg`);
    const sway = "scale=iw*1.06:-2,crop=trunc(iw/1.06/2)*2:trunc(ih/1.06/2)*2:(iw-ow)/2*(1+sin(n/30*6.2832)):(ih-oh)/2*(1+cos(n/30*6.2832))";
    execFileSync("ffmpeg", ["-v", "error", "-loop", "1", "-r", "30", "-i", pic, "-vf", sway, "-frames:v", "30", "-q:v", "3", "-f", "mjpeg", file]);
  }
  return file;
}

const data = mkdtempSync(join(tmpdir(), "room-perf-"));
const stillData = mkdtempSync(join(tmpdir(), "room-perf-still-"));
const cameras = mkdtempSync(join(tmpdir(), "room-perf-cameras-"));
const port = await doors();
const [main, act] = [await line(port, how), await line(port + 1, how)];
const home = `http://localhost:${main.port}`;
const away = `http://localhost:${act.port}`;
const dist = resolve(arg("dist") ?? join(at, "dist"));
let server = await room(dist, data, port, home, away);
async function restart(dist, pause = 0, still = false) {
  await server.stop();
  await wait(pause);
  // (a room that stands still does so in a copy, so that nothing is ever kept with its hour)
  if (still) cpSync(data, stillData, { recursive: true });
  server = await room(dist, still ? stillData : data, port, home, away, still);
}
const chromes = [];
const pageErrors = [];
const hour = (h) => `${home}/?${how.patient ? "patient&" : ""}hour=${h}&hour2=${h}`;

/** How things stand on every page that is open, for whoever wants to know why something did not work. */
async function standing() {
  const all = [];
  for (const c of chromes) for (const x of c.contexts()) for (const p of x.pages()) {
    const it = p.evaluate(() => {
      const { phase, lit, seated } = window.__room?.() ?? {};
      const { cuts = [], calls = [] } = window.__perf ?? {};
      return { phase, lit, seated, cuts: cuts.length, calls: calls.map((c) => c.connectionState), films: [...document.querySelectorAll("video")].map((v) => [v.videoWidth, v.readyState]) };
    });
    all.push(await Promise.race([it.catch((e) => String(e).slice(0, 80)), wait(3000).then(() => "no answer")]));
  }
  return JSON.stringify([all, warned.slice(-6)]);
}
/** What the pages complained about. */
const warned = [];
/** One person's browser, with their key already in it. */
async function person(who, more = {}) {
  const chrome = await launch("chrome", { camera: movingCamera(who === "a" ? "ana" : "ben") });
  chromes.push(chrome);
  const context = await chrome.newContext({ viewport: how.screen, deviceScaleFactor: how.density, ...more });
  await context.addInitScript(watcher);
  const page = await context.newPage();
  page.on("pageerror", (e) => pageErrors.push(String(e)));
  let whole = true;
  page.on("console", (m) => {
    if (["warning", "error"].includes(m.type())) warned.push(`${now} ${who}: ${m.text().split("\n")[0].slice(0, 140)}`);
    if (whole && /CONTEXT_LOST|graphics chip has let go/.test(m.text())) {
      whole = false;
      dropped.push({ part: now, who });
      void chrome.close().catch(() => {}); // (whatever still waits for this page is over at once)
    }
  });
  await context.request.get(links[who], { maxRedirects: 0 }).catch(() => {});
  const cdp = await context.newCDPSession(page);
  // (time the thread really worked: on a busy Mac the time on the clock says more about the Mac)
  await cdp.send("Performance.enable", { timeDomain: "threadTicks" });
  if (how.slower > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: how.slower });
  const open = async (to = hour(how.day), still = 5) => {
    const d = main.down + act.down;
    await page.goto(to, { waitUntil: "commit" });
    await page.waitForFunction(() => window.__perf?.lit > 0, null, { timeout: 60_000, polling: 50 });
    const { lit } = await page.evaluate(() => window.__perf);
    // what comes after the room can be seen counts as well, however late it is asked for
    for (let calm = 0, last = main.down + act.down, i = 0; calm < still; i++) {
      if (i > 60) throw new Error("it never stops downloading");
      await wait(500);
      const n = main.down + act.down;
      calm = n - last < 1024 ? calm + 1 : 0;
      last = n;
    }
    const files = await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => new URL(r.name).origin === location.origin).map((r) => new URL(r.name).pathname).filter((p) => !p.startsWith("/api/")));
    return { lit, kb: (main.down + act.down - d) / 1024, files: [...new Set(files)].sort() };
  };
  return { page, context, cdp, open };
}

/** What a page did in a while: how long its main thread worked in each second, and what was painted. */
async function busyOnce(d, ms, during) {
  const read = async () => {
    const m = Object.fromEntries((await d.cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    return { m, ...(await d.page.evaluate(() => ({ done: { ...window.__furniture()?.painter.done }, cuts: window.__perf.cuts.length }))), t: performance.now() };
  };
  const a = await read();
  await Promise.all([wait(ms), during?.(ms)]);
  const b = await read();
  const s = (b.t - a.t) / 1000;
  return { ms: ((b.m.TaskDuration - a.m.TaskDuration) * 1000) / s, paints: (b.done.paints - a.done.paints) / s, patches: (b.done.patches - a.done.patches) / s, cuts: (b.cuts - a.cuts) / s };
}
/** The same three times, and the one in the middle of each: something short that comes in between does not count. */
async function busy(d, ms = 2500) {
  const all = [];
  for (let i = 0; i < 3; i++) all.push(await busyOnce(d, ms));
  return Object.fromEntries(Object.keys(all[0]).map((k) => [k, all.map((x) => x[k]).sort((p, q) => p - q)[1]]));
}
/** What the page holds on to, in MB: on the graphics chip, and of its own after it has thrown away what it does not need. */
async function holds(d) {
  await d.cdp.send("HeapProfiler.collectGarbage");
  const { usedSize, backingStorageSize = 0 } = await d.cdp.send("Runtime.getHeapUsage");
  return { own: (usedSize + backingStorageSize) / 2 ** 20, chip: await d.page.evaluate(() => window.__perf.chip() / 2 ** 20) };
}
const playing = (d, on) => d.page.evaluate((on) => window.__deck(on ? (t) => ({ turning: true, angle: (t / 1000) * 3.49, arm: 0.4, cover: null, coverId: "", says: "a song" }) : null), on);
const notes = (d) => d.page.evaluate(() => Object.values(window.__room().doc.objects).filter((o) => o.type === "note" && o.id !== "welcome").sort((p, q) => parseInt(p.props.text.slice(5)) - parseInt(q.props.text.slice(5))).map((o) => o.id));

let links;
/** What was in the room to begin with, in a few letters: it has to be the same in every run. */
let fixture = "";
/** Everything as it should be: kept here, and not asked of the pages that are measured. (null: where it is, nobody can say) */
let should = {};
/** What the room fetched when it was opened for the first time. */
let files = [];
try {
  console.log(`# ${at}, ${setName}, load ${loadavg()[0].toFixed(0)}`);
  const k = new URL(server.log().match(/Open: (\S+)/)[1]).searchParams.get("k");
  const res = await fetch(`${home}/api/setup`, { method: "POST", headers: { origin: home, "content-type": "application/json" }, body: JSON.stringify({ k, a: { name: "Ana" }, b: { name: "Ben" } }) });
  if (!res.ok) throw new Error(`set-up: ${res.status}`);
  links = (await res.json()).links;

  // a room somebody has lived in: notes all over the wall, always the same ones in the same places
  for (let go = 0; ; go++) {
    try {
      const d = await person("a");
      await d.open();
      for (let i = (await notes(d)).length; i < how.notes; i++) {
        await d.page.evaluate((i) => {
          const dt = new DataTransfer();
          dt.setData("text/plain", `note ${i}: bread, coffee, and call the plumber`);
          // (a note's colour and the way it hangs are chances, and they have to come out the same every time)
          const [random, values] = [Math.random, crypto.getRandomValues];
          let h = i * 7919 + 1;
          Math.random = () => ((h = (Math.imul(h ^ (h >>> 15), 2246822507) + 1779033703) | 0), ((h ^ (h >>> 13)) >>> 0) / 2 ** 32);
          crypto.getRandomValues = (to) => (to.forEach((_, i) => (to[i] = Math.floor(Math.random() * 256))), to);
          window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
          Math.random = random;
          crypto.getRandomValues = values;
        }, i);
        await d.page.waitForFunction((n) => Object.values(window.__room().doc.objects).filter((o) => o.type === "note" && o.id !== "welcome").length === n, i + 1, { timeout: 30_000 });
        await d.page.mouse.click(8, 8);
      }
      await d.page.evaluate((n) => {
        const all = Object.values(window.__room().doc.objects);
        for (let i = 0; i < n; i++) window.__arrange(all.find((o) => o.props.text?.startsWith(`note ${i}:`)).id, 470 + (i % 10) * 62, 130 + Math.floor(i / 10) * 95, ((i * 7) % 9) - 4);
      }, how.notes);
      // (somebody who has seen nothing of it has to find them all there)
      const other = await person("b");
      await other.open();
      const last = how.notes - 1;
      await other.page.waitForFunction(([n, x, y]) => {
        const all = Object.values(window.__room().doc.objects).filter((o) => /^note \d+:/.test(o.props.text ?? ""));
        return all.length === n && all.some((o) => o.x === x && o.y === y);
      }, [how.notes, 470 + (last % 10) * 62, 130 + Math.floor(last / 10) * 95], { timeout: 30_000 });
      should = await other.page.evaluate(() => window.__room().doc.objects);
      fixture = await other.page.evaluate(() => JSON.stringify(Object.values(window.__room().doc.objects).map((o) => [o.id, o.type, o.x, o.y, o.w, o.h, o.rot, o.props]).sort()));
      fixture = createHash("sha256").update(fixture).digest("hex").slice(0, 12);
      console.log(`# what is on the wall: ${fixture}`);
      break;
    } catch (e) {
      if (go === 2 || !dropped.length) throw e;
      await quiet(3);
    } finally {
      for (const c of chromes.splice(0)) await c.close().catch(() => {});
    }
  }

  await part("open", async () => {
    const a = await person("a");
    const first = await a.open(hour(how.day), 10);
    files = first.files;
    say("open.first.ms", first.lit);
    say("open.first.kb", first.kb);
    const again = [];
    for (let i = 0; i < 3; i++) again.push(await a.open());
    const mid = (f) => again.map(f).sort((p, q) => p - q)[1];
    say("open.again.ms", mid((x) => x.lit));
    say("open.again.kb", mid((x) => x.kb));
  });

  await part("update", async () => {
    const a = await person("a");
    // the same room after one line of the app was changed
    const copy = mkdtempSync(join(tmpdir(), "room-perf-next-"));
    try {
      for (const f of ["src", "scripts", "package.json", "tsconfig.json"]) if (existsSync(join(at, f))) cpSync(join(at, f), join(copy, f), { recursive: true });
      symlinkSync(join(at, "node_modules"), join(copy, "node_modules"));
      appendFileSync(join(copy, "src/client/main.tsx"), "\n(window as any).__next = 1;\n");
      execFileSync("bun", ["scripts/build.ts"], { cwd: copy, env: { ...process.env, ROOM_OUT: join(copy, "dist") } });
      await a.open(); // (all of the version before is there)
      await a.page.goto("about:blank");
      await restart(join(copy, "dist"));
      const next = await a.open(hour(how.day), 10);
      if (!(await a.page.evaluate(() => window.__next))) throw new Error("the old app was opened, not the changed one");
      say("update.ms", next.lit);
      say("update.kb", next.kb);
    } finally {
      await a.page.goto("about:blank").catch(() => {});
      await restart(dist);
      rmSync(copy, { recursive: true, force: true });
    }
  });

  await part("look", async () => {
    // the same moment in every run, holding still: what was made faster has to look the same
    // (the clouds go by the clock of the room, and are to stand where they stood the last time)
    await restart(dist, 0, true);
    const d = await person("a", { reducedMotion: "reduce" });
    await d.page.clock.setFixedTime(new Date("2030-06-21T12:00:00Z"));
    for (const [name, h] of [["day", how.day], ["night", how.night]]) {
      await d.open(hour(h));
      await wait(2500);
      const size = await d.page.evaluate(() => document.querySelector(".room-picture").width / innerWidth);
      say(`look.${name}.sharp`, size);
      if (folder) await d.page.screenshot({ path: join(folder, `${name}.png`) });
    }
  });

  await part("work", async () => {
    const a = await person("a");
    for (const [name, h] of [["day", how.day], ["night", how.night]]) {
      await a.open(hour(h));
      await a.page.mouse.move(700, 300);
      await wait(3000);
      const still = await busy(a);
      say(`work.${name}.ms`, still.ms);
      if (name === "night") {
        const m = await holds(a);
        say("memory.chip.mb", m.chip);
        say("memory.page.mb", m.own);
      }
      if (name === "day") {
        say("work.day.paints", still.paints);
        continue;
      }
      await playing(a, true);
      await wait(3500);
      const w = await busy(a);
      if (w.patches + w.paints < 5) throw new Error("the record does not turn");
      say("work.record.ms", w.ms);
      say("work.record.fps", w.patches + w.paints);
      await playing(a, false);
      await wait(2500);
      // looking about: the pointer goes round and round, and every frame has to be painted
      let saw;
      const l = await busyOnce(a, 6000, async (ms) => {
        saw = await a.page.evaluate(
          (ms) =>
            new Promise((done) => {
              const from = performance.now();
              const gaps = [];
              const c = document.querySelector(".room-picture");
              let [last, paints, sharp] = [0, -1, Infinity];
              const f = (t) => {
                // (only what was really painted: this here goes on when the room does not)
                const n = window.__furniture().painter.done.paints;
                if (n !== paints) {
                  if (last) gaps.push(t - last);
                  [last, paints] = [t, n];
                }
                sharp = Math.min(sharp, c.width / innerWidth);
                dispatchEvent(new PointerEvent("pointermove", { pointerType: "mouse", clientX: innerWidth * (0.5 + 0.4 * Math.sin(t / 400)), clientY: innerHeight * (0.5 + 0.3 * Math.cos(t / 500)) }));
                t - from < ms ? requestAnimationFrame(f) : done({ gaps: gaps.slice(2).sort((p, q) => p - q), sharp });
              };
              requestAnimationFrame(f);
            }),
          ms,
        );
      });
      if (saw.gaps.length < 20) throw new Error("the room did not move when it was looked about in");
      say("work.looking.each", l.ms / l.paints);
      say("work.looking.fps", l.paints);
      say("work.looking.gap95", saw.gaps[Math.floor(saw.gaps.length * 0.95)]);
      say("work.looking.sharp", saw.sharp);
    }
  });

  /** Both of them in the room. `lines` are those of Ana. */
  const both = async () => {
    const a = await person("a");
    await a.open();
    const lines = main.open();
    const b = await person("b");
    await b.open();
    return { a, b, ids: await notes(a), lines };
  };
  const put = (d, id, x, y) => d.page.evaluate(([id, x, y]) => window.__arrange(id, x, y), [id, x, y]);
  const gets = (d, id, x, y, timeout = 60_000) =>
    d.page.waitForFunction(([id, x, y]) => ((o) => o?.x === x && o.y === y)(window.__room().doc.objects[id]), [id, x, y], { timeout, polling: 10 });

  /** How many things are not as they should be on somebody's screen. */
  const wrong = async (d) => {
    const has = await d.page.evaluate(() => window.__room().doc.objects);
    return [...new Set([...Object.keys(should), ...Object.keys(has)])].filter((id) => {
      const [p, q] = [should[id], has[id]];
      if (!p || !q) return true;
      const as = (o) => JSON.stringify(["type", "w", "h", "rot", "boxed", ...(p.x === null ? [] : ["x", "y"])].map((k) => o[k]));
      return as(p) !== as(q) || JSON.stringify(p.props) !== JSON.stringify(q.props);
    }).length;
  };

  await part("drag", async () => {
    // Ana really pulls a note along with the mouse. It counts when the paper moves on Ben's screen, not when his page knows.
    const { a, b, ids } = await both();
    const pulled = should[ids.at(-1)];
    Object.assign(pulled, { x: null, y: null });
    const text = `note ${how.notes - 1}: bread`; // (the one that lies on top)
    const find = (text) => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (w.nextNode()) if (w.currentNode.data.includes(text)) return w.currentNode.parentElement;
      throw new Error("the note is not there");
    };
    const where = async (d) => d.page.evaluate(`(() => { const r = (${find})(${JSON.stringify(text)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    await a.page.evaluate(() => window.addEventListener("pointermove", (e) => e.buttons && (window.__pulled ??= performance.timeOrigin + e.timeStamp), true));
    const took = [];
    for (let i = 0; i < 25; i++) {
      const at = await where(a);
      const seen = b.page.evaluate(`new Promise((done, no) => {
        const el = (${find})(${JSON.stringify(text)});
        const x = el.getBoundingClientRect().x;
        const end = performance.now() + 5000;
        const f = () => Math.abs(el.getBoundingClientRect().x - x) > 3 ? done(performance.timeOrigin + performance.now()) : performance.now() > end ? no(new Error("the other one never saw it move")) : requestAnimationFrame(f);
        f();
      })`);
      seen.catch(() => {});
      await a.page.evaluate(() => void (window.__pulled = undefined));
      await a.page.mouse.move(at.x, at.y);
      await a.page.mouse.down();
      await wait(40 + ((i * 7) % 30));
      await a.page.mouse.move(at.x + (i % 2 ? -24 : 24), at.y);
      const t = await seen; // (still held: letting go would send it at once)
      took.push(t - (await a.page.evaluate(() => window.__pulled)));
      await a.page.mouse.up();
      await wait(150);
    }
    took.sort((p, q) => p - q);
    say("drag.half.ms", took[12]);
    say("drag.slow.ms", took[22]);
    // and now without a stop, for four seconds: how many steps of it does Ben see, and how long does it stand still between?
    const at = await where(a);
    const steps = b.page.evaluate(`new Promise((done) => {
      const el = (${find})(${JSON.stringify(text)});
      let [x, last] = [el.getBoundingClientRect().x, 0];
      const [gaps, end] = [[], performance.now() + 4000];
      const f = (t) => {
        const now = el.getBoundingClientRect().x;
        if (Math.abs(now - x) > 0.5) {
          if (last) gaps.push(t - last);
          [x, last] = [now, t];
        }
        t < end ? requestAnimationFrame(f) : done(gaps.sort((p, q) => p - q));
      };
      requestAnimationFrame(f);
    })`);
    await a.page.mouse.move(at.x, at.y);
    await a.page.mouse.down();
    // (in Ana's own page and by the clock, so that a slow hand here is not taken for a slow room)
    await a.page.evaluate(([x, y]) => new Promise((done) => {
      const from = performance.now();
      const el = document.elementFromPoint(x, y);
      const f = (t) => {
        el.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true, buttons: 1, clientX: x + 150 * Math.sin((t - from) / 500), clientY: y }));
        t - from < 4300 ? requestAnimationFrame(f) : done();
      };
      requestAnimationFrame(f);
    }), [at.x, at.y]);
    const gaps = await steps;
    const left = await a.page.evaluate((id) => (({ x, y }) => ({ x, y }))(window.__room().doc.objects[id]), ids.at(-1));
    await a.page.mouse.up();
    // (where she let go of it, it has to stay, for somebody who comes in later as well)
    Object.assign(pulled, left);
    await wait(2000);
    const late = await person("b");
    await late.open();
    if (await wrong(late)) throw new Error("the note did not stay where it was let go of");
    if (gaps.length < 4) throw new Error("the other one did not see it being pulled along");
    say("drag.steps", gaps.length / 4);
    say("drag.still.ms", gaps[Math.floor(gaps.length * 0.95)]);
  });

  await part("table", async () => {
    const { a, b } = await both();
    const t = Date.now();
    for (const d of [a, b]) await d.page.click('.tile.mine button[aria-label="turn camera on"]');
    const sat = (d) => d.page.waitForFunction(() => window.__room().seated.a && window.__room().seated.b, null, { timeout: 60_000 });
    await Promise.all([sat(a), sat(b)]);
    say("table.sit.ms", Date.now() - t);
    await wait(6000);
    // Both screens, and the worse of them counts. How long both really sit there: whoever is sent back to the window
    // costs nothing, and is not faster.
    const each = await Promise.all([a, b].map(async (d) => {
      const there = d.page.evaluate(() => new Promise((done) => {
        let [n, both] = [0, 0];
        const t = setInterval(() => {
          const s = window.__room().seated;
          both += s.a && s.b ? 1 : 0;
          if (++n === 80) (clearInterval(t), done((100 * both) / n));
        }, 100);
      }));
      await d.page.evaluate(() => void (window.__perf.cuts.length = 0));
      const from = await arrived(d);
      const w = await busyOnce(d, 8000);
      const to = await arrived(d);
      const cuts = await d.page.evaluate(() => window.__perf.cuts);
      if (!cuts.length) throw new Error("nobody was cut out");
      const ms = cuts.map((c) => c.ms).sort((p, q) => p - q);
      return { ms: w.ms, cuts: w.cuts, fine: Math.min(...cuts.map((c) => c.dots)), half: ms[Math.floor(ms.length / 2)], slow: ms[Math.floor(ms.length * 0.95)], there: await there, fps: (to.frames - from.frames) / 8, px: to.px };
    }));
    if (each.some((x) => x.fps < 1)) throw new Error("the picture of the other one does not arrive");
    const least = (f) => Math.min(...each.map(f));
    const most = (f) => Math.max(...each.map(f));
    const held = await Promise.all([a, b].map(holds));
    say("memory.table.mb", Math.max(...held.map((m) => m.chip + m.own)));
    say("table.there", least((x) => x.there));
    say("table.ms", most((x) => x.ms));
    say("table.cuts", least((x) => x.cuts));
    say("table.fine", least((x) => x.fine));
    say("table.cut.ms", most((x) => x.half));
    say("table.cut.slow.ms", most((x) => x.slow));
    say("table.video.fps", least((x) => x.fps));
    say("table.video.px", least((x) => x.px));
  });

  await part("mend", async (go) => {
    // The line drops while both go on moving things. How long after it is back does everything get through, and is it
    // all there? What it should be is kept here, and is not asked of the pages.
    const { a, b, ids, lines } = await both();
    if (go) for (const id of ids.slice(1, 6)) Object.assign(should[id], { x: null, y: null });
    const move = async (d, id, x, y) => {
      Object.assign(should[id], { x, y });
      await put(d, id, x, y);
    };
    const arrives = (d, id) => gets(d, id, should[id].x, should[id].y);
    let lost = 0;
    const check = async (...who) => {
      for (const d of who) lost += await wrong(d);
    };
    await check(a, b);
    const own = 40 * go;
    // one of them goes silent: nothing is closed, nothing gets through
    for (const l of lines) l.silent = true;
    let t = Date.now();
    await move(a, ids[5], 520 + own, 340);
    await arrives(b, ids[5]);
    say("mend.silent.ms", Date.now() - t);
    await wait(1200);

    const all = [];
    const knocks = main.refused;
    for (const secs of how.gaps) {
      await move(a, ids[1], 400 + own + secs, 300);
      main.cut();
      await wait(secs * 500);
      await move(a, ids[2], 600 + own + secs, 310);
      await move(b, ids[3], 700 + own + secs, 320);
      await wait(secs * 500);
      main.mend();
      t = Date.now();
      await Promise.all([arrives(b, ids[1]), arrives(b, ids[2]), arrives(a, ids[3])]);
      all.push(Date.now() - t);
      await wait(1200);
      await check(a, b);
    }
    // (how long it takes depends on when in its waiting the page is caught: several times, and not once)
    console.log(`# back after ${all.join(", ")}`);
    say("mend.back.ms", all.reduce((p, q) => p + q) / all.length);
    say("mend.knocks", main.refused - knocks);
    // the room itself starts again, as after an update; and then somebody comes in who has seen nothing of all this
    const starts = [];
    for (const [i, pause] of [750, 2250, 5250].entries()) {
      await restart(dist, pause);
      t = Date.now();
      await move(a, ids[4], 555 + own + i, 330);
      await arrives(b, ids[4]);
      starts.push(Date.now() - t);
      await wait(1500);
    }
    console.log(`# after a new start ${starts.join(", ")}`);
    say("mend.restart.ms", starts.reduce((p, q) => p + q) / starts.length);
    await wait(1200);
    await check(a, b);
    const late = await person("b");
    await late.open();
    await check(late);
    say("mend.lost", lost);
  });
  now = "";
  say("errors", pageErrors.length);
  for (const e of pageErrors) console.log("# page error:", e);
} finally {
  for (const c of chromes) await c.close().catch(() => {});
  await server.stop();
  await Promise.all([main.close(), act.close()]);
  for (const d of [data, stillData, cameras]) rmSync(d, { recursive: true, force: true });
}
if (folder) writeFileSync(join(folder, "result.json"), JSON.stringify({ at, set: setName, load: loadavg()[0], when: new Date().toISOString(), fixture, files, values, failed, dropped, thrown, stumbled, others, pageErrors }, null, 1));
process.exit(failed.length ? 1 : 0);

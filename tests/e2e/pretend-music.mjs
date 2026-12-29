// A room with a record player whose Music is not there: the Mac helper of music/, built with a made-up library inside
// it in place of the Music app. Nothing is opened, asked for, or heard on the Mac these tests run on.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { constants, cpSync, existsSync, globSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium, webkit } from "playwright";
import { pretendApple } from "./pretend-apple.mjs";
import { root, setUp, startServer, tempDir, until } from "./helpers.mjs";

/** Built once for each state of its source, which takes some ten seconds, and kept. */
export function pretendMusic() {
  const files = globSync("music/**/*.swift", { cwd: root }).sort().map((f) => join(root, f));
  const hash = createHash("sha256");
  for (const f of files) hash.update(readFileSync(f));
  const kept = join(homedir(), ".cache/room-tests");
  const to = join(kept, `pretend-music-${hash.digest("hex").slice(0, 12)}`);
  if (existsSync(to)) return to;
  mkdirSync(kept, { recursive: true });
  const making = `${to}.${process.pid}`;
  execFileSync("swiftc", ["-O", "-D", "PRETEND", "-target", "arm64-apple-macos26.0", ...files, "-o", making], { stdio: "inherit" });
  renameSync(making, to);
  return to;
}

/** The room as it was built, with one more file in it: the ear (below), which a page may only fetch from its own room. */
let built;
function withAnEar() {
  if (built) return built;
  built = tempDir("room-dist-");
  cpSync(join(root, "dist"), built, { recursive: true, mode: constants.COPYFILE_FICLONE });
  writeFileSync(join(built, "client/test-ear.js"), EAR);
  return built;
}

export async function roomWithMusic(env = {}, more = {}) {
  // (always one that is made up: whoever looks for something in a test must not ask the real one)
  const apple = await pretendApple({ secs: Number(env.PRETEND_SECS) || undefined });
  const server = await startServer({ ...more, env: { ROOM_DIST: withAnEar(), ROOM_MUSIC: pretendMusic(), ROOM_APPLE: apple.at, PRETEND_TICKS: "1", ...env } });
  return { server, apple, links: more.data ? null : await setUp(server) };
}

/**
 * Browsers that play into the void. `voice` is a .wav that this one's microphone hears. (Playwright mutes Chrome, and
 * then its echo cancelling has nothing to go by either; without a loudspeaker at all it works as it would at home.)
 */
export const deafChrome = ({ voice } = {}) =>
  chromium.launch({
    channel: "chrome",
    headless: true,
    ignoreDefaultArgs: ["--mute-audio"],
    args: [
      "--disable-audio-output",
      "--use-fake-device-for-media-stream",
      "--use-fake-ui-for-media-stream",
      "--autoplay-policy=no-user-gesture-required",
      ...(voice ? [`--use-file-for-fake-audio-capture=${voice}`] : []),
    ],
  });
export const deafWebkit = () => webkit.launch();

// Runs in place of the loudspeaker: it writes down everything that would have come out of it, and lets nothing through.
const EAR = `registerProcessor("ear", class extends AudioWorkletProcessor {
  constructor() { super(); this.have = []; this.first = 0; }
  process([input]) {
    if (!this.have.length) this.first = currentFrame;
    this.have.push(input[0] ? input[0].slice() : new Float32Array(128));
    if (this.have.length === 32) {
      const all = new Float32Array(32 * 128);
      this.have.forEach((b, i) => all.set(b, i * 128));
      this.port.postMessage({ first: this.first, all }, [all.buffer]);
      this.have = [];
    }
    return true;
  }
});`;

/** For `prepare` of `enter`: this page's Web Audio goes to the ear above, and never to a loudspeaker. */
export async function listening(context) {
  await context.addInitScript(() => {
    if (window.top !== window || !window.AudioNode) return;
    const heard = (window.__heard = { parts: [], times: [], rate: 0 });
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (to, ...rest) {
      if (!(to instanceof AudioDestinationNode)) return connect.call(this, to, ...rest);
      const ctx = this.context;
      const nothing = new GainNode(ctx, { gain: 0 });
      connect.call(nothing, to);
      void ctx.audioWorklet.addModule("/test-ear.js").then(() => {
        const ear = new AudioWorkletNode(ctx, "ear");
        connect.call(this, ear);
        connect.call(ear, nothing);
        heard.rate = ctx.sampleRate;
        ear.port.onmessage = ({ data }) => {
          heard.parts.push(data);
          if (heard.parts.length > 700) heard.parts.shift();
        };
        const clock = setInterval(() => {
          if (ctx.state === "closed") return clearInterval(clock);
          const t = ctx.getOutputTimestamp();
          // (Safari leaves out how long the loudspeaker takes, and says that somewhere else)
          const more = navigator.vendor.startsWith("Apple") ? ctx.outputLatency * 1000 : 0;
          if (t.contextTime) heard.times.push([t.contextTime * ctx.sampleRate, performance.timeOrigin + t.performanceTime + more]);
          if (heard.times.length > 400) heard.times.shift();
        }, 100);
      });
      return to;
    };
  });
}

/** The ticks (one a second, at every whole second of a song) that this page has played, as moments of the Mac's clock. */
export const ticks = (page) =>
  page.evaluate(() => {
    const { parts, times, rate } = window.__heard;
    if (!parts.length || times.length < 3) return [];
    const at = (frame) => {
      // the nearest things said about the time, the middle one of a few
      const near = [...times].sort((a, b) => Math.abs(a[0] - frame) - Math.abs(b[0] - frame)).slice(0, 7);
      return near.map(([f, t]) => t + ((frame - f) / rate) * 1000).sort((a, b) => a - b)[near.length >> 1];
    };
    const out = [];
    let peak = 0;
    let where = 0;
    for (const { first, all } of parts)
      for (let i = 0; i < all.length; i++) {
        const v = Math.abs(all[i]);
        const frame = first + i;
        if (v > peak) [peak, where] = [v, frame];
        // (a tick stands far above the tune; it is over once nothing louder has come for a while)
        if (peak > 0.24 && frame - where > rate * 0.02) {
          if (!out.length || where - out[out.length - 1] > rate * 0.5) out.push(where);
          peak = 0;
        } else if (peak <= 0.24 && frame - where > rate * 0.02) peak = 0;
      }
    return out.map(at);
  });

/** How often, and for how long in all (ms), there was nothing at all (or less than `faint`) while there should have been music. */
export const holes = (page, since, faint = 1e-5, until = Infinity) =>
  page.evaluate(([since, faint, until]) => {
    const { parts, times, rate } = window.__heard;
    const [f, t] = times[times.length - 1];
    const from = f - ((t - since) / 1000) * rate;
    const to = until === null ? Infinity : f - ((t - until) / 1000) * rate;
    let run = 0;
    let count = 0;
    let all = 0;
    for (const p of parts)
      for (let i = 0; i < p.all.length; i++) {
        if (p.first + i < from || p.first + i > to) continue;
        if (Math.abs(p.all[i]) < faint) run += 1;
        else {
          if (run > rate * 0.004) (count += 1), (all += (run / rate) * 1000);
          run = 0;
        }
      }
    return { count, all };
  }, [since, faint, until]);

/**
 * What came out of this page's loudspeaker between two moments: how loud it was (as an average), and how much of it was
 * the whistle of the thing that Music goes on to by itself (PRETEND_GOES_ON).
 */
export const loudness = (page, from, to = Date.now()) =>
  page.evaluate(
    ([from, to]) => {
      const { parts, times, rate } = window.__heard;
      if (!times.length) return { rms: 0, whistle: 0, ms: 0 };
      const [f, t] = times[times.length - 1];
      const [first, last] = [from, to].map((x) => f - ((t - x) / 1000) * rate);
      let [sum, n, re, im, best, m] = [0, 0, 0, 0, 0, 0];
      for (const p of parts)
        for (let i = 0; i < p.all.length; i++) {
          if (p.first + i < first || p.first + i > last) continue;
          sum += p.all[i] ** 2;
          n += 1;
          re += p.all[i] * Math.cos((2 * Math.PI * 3000 * n) / rate);
          im += p.all[i] * Math.sin((2 * Math.PI * 3000 * n) / rate);
          if (++m === 2048) [best, re, im, m] = [Math.max(best, (2 * Math.hypot(re, im)) / m), 0, 0, 0];
        }
      return { rms: Math.sqrt(sum / Math.max(1, n)), whistle: best, ms: (n / rate) * 1000 };
    },
    [from, to],
  );

/** How long after a moment there was first something to be heard, in ms; Infinity if there has not been yet. */
export const firstHeard = (page, since) =>
  page.evaluate((since) => {
    const { parts, times, rate } = window.__heard;
    if (!times.length) return Infinity;
    const [f, t] = times[times.length - 1];
    const from = f - ((t - since) / 1000) * rate;
    for (const p of parts) for (let i = 0; i < p.all.length; i++) if (p.first + i >= from && Math.abs(p.all[i]) > 0.004) return ((p.first + i - from) / rate) * 1000;
    return Infinity;
  }, since);

/** Hold a page up: in every frame it does nothing else for this long, as with a picture that is too much for the device. 0 lets it go. */
export const holdUp = (page, ms) =>
  page.evaluate((ms) => {
    const before = window.__holding;
    window.__holding = ms;
    const frame = () => {
      if (!window.__holding) return;
      for (const t = performance.now(); performance.now() - t < window.__holding; );
      setTimeout(() => requestAnimationFrame(frame));
    };
    if (ms && !before) requestAnimationFrame(frame);
  }, ms);

/**
 * The room has been painted, and the page has had time for everything for a second and a half. (While it fetches its
 * pictures on a Mac that is busy, it can stand still for three seconds at once, and no more than two are kept in hand.)
 */
export const settled = (page) =>
  page.evaluate(async () => {
    const end = performance.now() + 20_000;
    for (let [last, calm] = [performance.now(), performance.now()]; performance.now() < end && last - calm < 1500; ) {
      await new Promise((r) => setTimeout(r, 20));
      const t = performance.now();
      if (t - last > 200) calm = t;
      last = t;
    }
  });

/** The loudest single sample since a moment. */
export const peak = (page, since) =>
  page.evaluate((since) => {
    const { parts, times, rate } = window.__heard;
    const [f, t] = times[times.length - 1];
    const from = f - ((t - since) / 1000) * rate;
    let most = 0;
    for (const p of parts) for (let i = 0; i < p.all.length; i++) if (p.first + i >= from) most = Math.max(most, Math.abs(p.all[i]));
    return most;
  }, since);

/** How far apart two pages hear the same tick, in ms, for every tick since a moment that both have heard. */
export async function apart(one, two, since = 0) {
  const [a, b] = await Promise.all([ticks(one), ticks(two)]);
  const out = [];
  for (const t of a) {
    if (t < since) continue;
    const near = b.reduce((best, x) => (Math.abs(x - t) < Math.abs(best - t) ? x : best), Infinity);
    if (Math.abs(near - t) < 450) out.push(near - t);
  }
  return out;
}

/** A sound for a microphone to hear, as a file: `sample(n)` at 48 000 a second. Chrome plays it again and again. */
export function soundFile(secs, sample) {
  const n = Math.round(secs * 48_000);
  const b = Buffer.alloc(44 + n * 2);
  b.write("RIFF", 0);
  b.writeUInt32LE(36 + n * 2, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(48_000, 24);
  b.writeUInt32LE(96_000, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, sample(i))) * 32767), 44 + i * 2);
  const file = join(tempDir("room-voice-"), "voice.wav");
  writeFileSync(file, b);
  return file;
}
/** The same as `chirp` in music/pretend/Pretend.swift. */
export const chirp = () => {
  const one = Float64Array.from({ length: 12_000 }, (_, n) => {
    let v = 0;
    for (let k = 75; k < 750; k++) v += Math.sin((2 * Math.PI * ((k * n) % 12_000)) / 12_000 + (Math.PI * k * k) / 675);
    return v * 0.0055;
  });
  return (n) => one[n % 12_000];
};
/** Something like somebody talking for a while, and then listening for a while. */
export const talking = (on) => {
  const c = chirp();
  return (n) => (n < on * 48_000 ? c(n) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3.1 * n) / 48_000)) : 0);
};

/** A film that is on, or stops, for both: what the player of a film says, said here. No film is fetched for it. */
export async function film(page, on) {
  await page.evaluate(
    (on) =>
      new Promise((done) => {
        const id = Object.values(window.__room().doc.objects).find((o) => o.props.activity === "video")?.id;
        if (!id) throw new Error("there is no film in the room");
        const ws = new WebSocket(`${location.origin.replace("http", "ws")}/ws`);
        ws.onmessage = () => {
          ws.onmessage = null;
          ws.send(JSON.stringify({ t: "ops", ops: [{ op: "patch", id, state: { playing: on, at: Date.now() } }] }));
          setTimeout(() => (ws.close(), done()), 200);
        };
      }),
    on,
  );
}
export async function bringFilm(page) {
  await page.context().route(/youtube|ytimg|google/, (r) => r.abort());
  await page.evaluate(() => {
    const dt = new DataTransfer();
    dt.setData("text/plain", "https://www.youtube.com/watch?v=aqz-KE-bpKQ");
    window.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await page.waitForFunction(() => Object.values(window.__room().doc.objects).some((o) => o.props.activity === "video"));
}

export const music = (page) => page.evaluate(() => window.__music());
export const needle = async (page) => (await music(page)).on?.needle ?? null;
export const down = (page) => until(async () => (await needle(page)) === "down", "the needle is down", 12_000);
/** For what `apart` and `loudness` give back. */
export const worst = (list) => Math.max(...list.map(Math.abs));
export const about = (list) => list.map((x) => x.toFixed(1)).join(" ");
export const quiet = (l) => l.rms < 0.0005;
/** Put a record on, as pressing it in the crate does. */
export const putOn = (page, title, song = 0) =>
  page.evaluate(
    async ([title, song]) => {
      for (let i = 0; i < 40; i++) {
        const c = await (await fetch(`/api/music/crate?q=${encodeURIComponent(title)}`)).json();
        if (c.state === "ready") {
          const sleeve = c.sleeves.find((s) => s.title === title);
          return window.__askMusic({ do: "put", sleeve: sleeve.id, song });
        }
        if (c.state !== "looking") throw new Error("the crate says " + c.state);
        await new Promise((r) => setTimeout(r, 100));
      }
      throw new Error("the crate never opened");
    },
    [title, song],
  );

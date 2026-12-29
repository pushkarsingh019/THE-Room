// The music on this device. The sound comes over a line of its own (line.ts), which has a thread of its own and hands it to
// the needle (worklet.ts) with the moment written on it at which it is to be heard. The page only does here what nobody else
// may: it opens the loudspeaker, says how loud, and keeps telling the needle what time it is. All of that can come late.
import { BEHIND, toHear, type Hear, type MusicNow, type OnPlayer } from "../../shared/music";
import { get } from "../store";
import { canUnpack, PER_MS, startLine, type FromLine, type ToLine } from "./line";
import type { FromNeedle, ToNeedle } from "./worklet";

/** How often the needle is put right. */
const AIM_EVERY = 250;

/** how far the room's clock is ahead of this page's, as the line has found out, and how wrong that can be */
let clock: { ahead: number | null; within: number } = { ahead: null, within: Infinity };
/** how far the room's clock is ahead of its time of day, as it said with the last thing it told */
let ahead = 0;
/**
 * The room's time. A device that plays asks for it, again and again; for one that only draws an arm, what the page knows
 * about the time of day in the room is close enough.
 */
export const roomNow = (t = performance.now()) => t + (clock.ahead ?? Date.now() - performance.now() + get().clock + ahead);

export const canPlay = () => canUnpack() && typeof AudioWorkletNode !== "undefined";

// ---------------------------------------------------------------- when is a sample heard?

const apple = navigator.vendor.startsWith("Apple");
const fox = navigator.userAgent.includes("Firefox/");
/**
 * What Safari does not say about itself, in milliseconds. It tells when it hands a sample over, and how long the
 * loudspeaker takes, and there is a little more between the two: 5 to 10 on a Mac, and on an iPhone somebody measured
 * 55. That was one phone; this is chosen so that it is near enough if it was right, and also if it was not.
 */
const UNSAID = !apple ? 0 : navigator.maxTouchPoints > 1 ? 40 : 8;

/** A frame of the browser's sound, and the moment (performance.now()) at which it is heard. */
function heardAt(ctx: AudioContext): { frame: number; at: number } {
  const late = (ctx.outputLatency || 0) * 1000;
  const s = ctx.getOutputTimestamp?.();
  const now = performance.now();
  // (in the first moment browsers say something that is long out of date, and one version of Safari said nonsense)
  if (s?.contextTime && s.performanceTime && Math.abs(now - s.performanceTime) < 150 && Math.abs(ctx.currentTime - s.contextTime) < 1)
    return { frame: s.contextTime * ctx.sampleRate, at: s.performanceTime + (apple || fox ? late : 0) + UNSAID };
  return { frame: ctx.currentTime * ctx.sampleRate, at: now + late + UNSAID };
}

// ---------------------------------------------------------------- the player

type Out = AudioContext & { setSinkId?: (id: string) => Promise<void> };

let ctx: Out | null = null;
let needle: AudioWorkletNode | null = null;
let volume: GainNode | null = null;
/** another way to the speaker, for browsers that need it (see toSpeaker), and whether it was refused */
let aside: HTMLAudioElement | null = null;
let refused = false;
let making: Promise<void> | null = null;

let on: OnPlayer | null = null;
let hear: Hear = { v: -1, from: null, gap: null };
let here = false;
let sink = "";
let loud = 1;
let quieter = 1;

let blocked = false;
let onBlocked: (b: boolean) => void = () => {};
let last: FromNeedle | null = null;

const tell = (m: ToNeedle, move: Transferable[] = []) => needle?.port.postMessage(m, move);
/** Is there anything to hear on this device now, or in a moment? */
const wanted = () => here && !!on && (on.needle === "down" || on.needle === "coming") && canPlay();

/** What is on, on which device it is heard, and through which speaker. */
export function play(m: MusicNow) {
  on = m.on;
  ahead = m.ahead;
  hear = toHear(m);
  line?.({ hear });
  settle();
}
export function route(isHere: boolean, speaker: string) {
  here = isHere;
  line?.({ here });
  if (speaker !== sink) {
    sink = speaker;
    void toSpeaker();
  }
  settle();
}
export function whenBlocked(tellThem: (b: boolean) => void) {
  onBlocked = tellThem;
}
/** For this device alone: how loud, from 0 to 1. */
export function setLoud(v: number) {
  loud = v;
  mix(0.05);
}
/** Lower while somebody talks. */
export function setAside(k: number) {
  if (k === quieter) return;
  const down = k < quieter;
  quieter = k;
  mix(down ? 0.12 : 0.7);
}
function mix(slowly: number) {
  // (an ear hears a doubling where there is ten times as much: the square makes half way sound like half)
  if (ctx && volume) volume.gain.setTargetAtTime(loud * loud * quieter, ctx.currentTime, slowly);
}

function settle() {
  if (wanted()) {
    void make();
    (line ??= theLine())({ want: true });
    clearTimeout(rest);
    rest = undefined;
  } else rest ??= setTimeout(sleep, 4000); // (the last note is still on its way)
}
let rest: ReturnType<typeof setTimeout> | undefined;
function sleep() {
  rest = undefined;
  if (wanted()) return;
  line?.({ want: false });
  block(false);
  if (ctx?.state === "running") void ctx.suspend().catch(() => {});
}

// ---------------------------------------------------------------- the line, in its own thread

let line: ((m: ToLine, move?: Transferable[]) => void) | null = null;
let open = false;

function said(m: FromLine) {
  if ("ahead" in m) clock = m;
  else if ("open" in m) open = m.open;
  else if ("place" in m) findPlace();
}
/** It is started with the first record. If this browser cannot do it in a thread of its own, the page does it. */
function theLine() {
  let to: typeof line = null;
  let waiting: Parameters<NonNullable<typeof line>>[] = [];
  const go = (way: typeof line) => {
    if (to) return;
    to = way;
    for (const m of waiting) to!(...m);
    waiting = [];
  };
  const instead = () => (clearTimeout(late), go(startLine(said)));
  let late: ReturnType<typeof setTimeout> | undefined;
  try {
    const w = new Worker(`/line.js?v=${get().build ?? ""}`, { type: "module" });
    const no = () => to || (w.terminate(), instead());
    late = setTimeout(no, 5000);
    w.onerror = no;
    w.onmessage = ({ data }: MessageEvent<FromLine>) => {
      if (!("ready" in data)) return said(data);
      if (!data.ready) return void no();
      clearTimeout(late);
      go((m, move = []) => w.postMessage(m, move));
    };
  } catch {
    instead();
  }
  const say: NonNullable<typeof line> = (...m) => (to ? to(...m) : void waiting.push(m));
  say({ origin: performance.timeOrigin });
  say({ here });
  say({ hear });
  return say;
}

// ---------------------------------------------------------------- where the sound is made

let fails = 0;
let later: ReturnType<typeof setTimeout> | undefined;
function make(): Promise<void> {
  if (making) return (void wake(), making);
  clearTimeout(later);
  // (at whatever rate this device plays: another one would keep Firefox from taking the music out of the microphone)
  const c = (ctx = new AudioContext({ latencyHint: "playback" }) as Out);
  return (making = (async () => {
    c.onstatechange = () => (void wake(), findPlace());
    if (!(await wake()) && c.state !== "running") {
      await new Promise<void>((ok) => {
        const look = () => c.state === "running" && (c.removeEventListener("statechange", look), ok());
        c.addEventListener("statechange", look);
        look();
      });
    }
    await c.audioWorklet.addModule(`/needle.js?v=${get().build ?? ""}`);
    if (ctx !== c) return;
    needle = new AudioWorkletNode(c, "needle", { numberOfInputs: 0, outputChannelCount: [2] });
    needle.port.onmessage = ({ data }: MessageEvent<FromNeedle>) => (last = data);
    volume = new GainNode(c, { gain: loud * loud * quieter });
    needle.connect(volume);
    volume.connect(c.destination);
    await toSpeaker();
    if (ctx !== c) return;
    fails = 0;
    const { port1, port2 } = new MessageChannel();
    tell({ line: port1 }, [port1]);
    line?.({ needle: port2 }, [port2]);
    findPlace();
  })().catch((e) => {
    if (ctx !== c) return;
    console.warn("the record cannot be heard here", e);
    unmake();
    later = setTimeout(settle, Math.min(8000, 1000 * 2 ** fails++));
  }));
}
function unmake() {
  if (needle) line?.({ needle: null });
  void ctx?.close().catch(() => {});
  ctx = needle = volume = making = null;
  last = null;
}

/** Browsers keep quiet until they are touched, and a phone stops them when somebody rings. */
async function wake(): Promise<boolean> {
  const c = ctx;
  if (!c || c.state === "closed") return false;
  if (c.state !== "running" && wanted()) {
    // (it may never answer, when it waits to be touched)
    await Promise.race([c.resume().catch(() => {}), new Promise((ok) => setTimeout(ok, 400))]);
  }
  const ok = c.state === "running";
  block(!ok && wanted());
  return ok;
}
function block(b: boolean) {
  if (blocked === b) return;
  blocked = b;
  onBlocked(b);
}
export function unblock() {
  if (ctx && ctx.state !== "running") void wake();
  else if (refused) void toSpeaker();
}
for (const e of ["pointerup", "keydown", "touchend"]) addEventListener(e, unblock, { capture: true, passive: true });
addEventListener("focus", () => wanted() && settle());
for (const e of ["pageshow", "online"]) addEventListener(e, back);
document.addEventListener("visibilitychange", () => !document.hidden && back());

/**
 * The same speaker as the voices: a browser takes out of the microphone what it plays itself, but only on that one. Where
 * a page may not choose the speaker for this kind of sound (Safari), it goes by way of a kind for which it may.
 */
async function toSpeaker() {
  if (!ctx || !volume) return;
  if (ctx.setSinkId) return void (await ctx.setSinkId(sink).catch(() => {}));
  const [c, v, mine] = [ctx, volume, ++speaking];
  refused = false;
  v.disconnect();
  if (!sink || !("setSinkId" in HTMLMediaElement.prototype)) {
    aside?.pause();
    v.connect(c.destination);
    return;
  }
  const way = c.createMediaStreamDestination();
  v.connect(way);
  // (always the same one: once it has been allowed to play, it stays allowed)
  aside ??= new Audio();
  aside.srcObject = way.stream;
  await (aside as any).setSinkId(sink).catch(() => {});
  try {
    if (mine === speaking) await aside.play();
  } catch {
    if (mine !== speaking) return;
    // it wants to be touched first; until then the wrong speaker is better than none
    refused = true;
    v.disconnect();
    v.connect(c.destination);
  }
}
let speaking = 0;

// ---------------------------------------------------------------- steering

function aim(anew = false) {
  const c = ctx;
  if (!c || c.state !== "running" || !needle || clock.ahead === null) return;
  const h = heardAt(c);
  tell({ aim: { frame: h.frame, at: (roomNow(h.at) - BEHIND) * PER_MS, anew } });
}
/** Nothing is known yet about where the needle stands, or not any more: it is told a few times, quickly. */
function findPlace() {
  aim(true);
  for (let i = 1; i <= 5; i++) setTimeout(aim, i * 60);
}

let stuckAt = -1;
let stuck = 0;
setInterval(() => {
  const c = ctx;
  if (!wanted() || !c || c.state !== "running") return;
  aim();
  // it can say that it runs and stand still all the same (after a call on an iPhone, say)
  stuck = c.currentTime === stuckAt ? stuck + 1 : 0;
  stuckAt = c.currentTime;
  if (stuck === 6) void c.suspend().then(() => c.resume()).catch(() => {});
  if (stuck > 14) {
    stuck = 0;
    unmake();
    void make();
  }
}, AIM_EVERY);

/** This device was asleep, or is on another network. */
function back() {
  if (!wanted()) return;
  line?.({ back: true });
  settle();
}

/** For tests and for the curious. */
export const playerReport = () => ({
  state: ctx?.state ?? null,
  rate: ctx?.sampleRate ?? 0,
  line: open,
  blocked,
  here,
  sink,
  gain: loud * loud * quieter,
  within: clock.within,
  needle: last,
});

// The page's end of the cut-out worker: hand it a small picture of someone, get back their outline.
import { get, set } from "../../store";
import { Trial } from "../stay";
import { Again } from "./again";
import { Pace } from "./pace";
import type { Outline } from "./paint";
import { LEVELS, sizeFor } from "./size";

/** For trying things out on a computer that is busy with something else (?patient): then it is never too slow, nor given up. */
const patient = typeof location === "object" && new URLSearchParams(location.search).has("patient");

let worker: Worker | null = null;
const again = new Again();
/** No answer for this long (in milliseconds), and there will be none. The first one has to wait for the model to arrive. */
const SILENT = 20_000;
const FIRST = 120_000;
/** when the worker was last busy getting ready, for a new size of picture say */
let ready = 0;
let n = 0;
const waiting = new Map<number, (mask: Outline | null) => void>();
let watchdog: ReturnType<typeof setTimeout> | undefined;

function stop(why: string) {
  again.failed(performance.now());
  console.warn("finding people is begun again:", why);
  worker?.terminate();
  worker = null;
  ready = 0;
  clearTimeout(watchdog);
  for (const give of waiting.values()) give(null);
  waiting.clear();
}
/** Runs for as long as something is being waited for, and begins again with every answer. */
function watch() {
  clearTimeout(watchdog);
  // (a page nobody looks at is not given the time to get ready: that says nothing about this device)
  if (waiting.size) watchdog = setTimeout(() => (document.hidden ? watch() : stop("no answer")), ready ? SILENT : FIRST);
}

function start(): Worker | null {
  if (worker) return worker;
  if (get().unable || again.rests(performance.now()) > 0) return null;
  try {
    worker = new Worker(`/cut.js?v=${get().build ?? ""}`, { type: "module" });
  } catch {
    again.failed(performance.now());
    return null;
  }
  worker.onmessage = (e) => {
    const m = e.data;
    if (m.error) return stop(m.error);
    if (m.madeReady) ready = performance.now();
    if (m.mask) {
      again.works(performance.now());
      trial.fine();
    }
    waiting.get(m.id)?.(m.mask ? { data: m.mask, w: m.w, h: m.h } : null);
    waiting.delete(m.id);
    watch();
  };
  worker.onerror = (e) => stop(e.message);
  return worker;
}

/** They are not looked at any more: nothing of their pictures is kept, nor of one that is on its way just now. */
export function forget(who: string) {
  forgotten.set(who, (forgotten.get(who) ?? 0) + 1);
  sizes.delete(who);
  small.width = small.height = 1;
  worker?.postMessage({ forget: who });
}
const forgotten = new Map<string, number>();

/** Whether there is any use in asking this device to: an old browser has not got what it takes. */
export const canCut = () => typeof Worker === "function" && typeof OffscreenCanvas === "function";

// A phone begins with the smaller size: it has less to give, and people are smaller on it.
let level = typeof matchMedia === "function" && matchMedia("(pointer: coarse) and (max-width: 900px), (pointer: coarse) and (max-height: 500px)").matches ? 1 : 0;
/** Who has been looked at so far. Somebody new may be one too many for a device that has kept up until now. */
const known = new Set<string>();

/**
 * This device cannot show the sofa. It shows both of you in your windows, together: one here and one there looks like a
 * mistake. It stays so until somebody presses the button: nobody goes to and fro because a device has a better minute.
 */
function giveUp(why: "slow" | "cannot") {
  if (get().unable) return;
  console.info(why === "slow" ? "this device is too slow to cut people out" : "people cannot be cut out on this device");
  // (what is only late, on a slow line for example, may arrive: then a press on the button is enough)
  set({ unable: why });
}
const trial = new Trial();
/** Somebody is on the sofa, there are pictures of them, and none could be cut out yet, or not any more. */
export function trying() {
  if (extra) return; // (it is busy with something else as well for a moment: that says nothing)
  if (!canCut() || (trial.tries(performance.now()) && !patient)) giveUp("cannot");
}
/** The button was pressed: it is tried once more, from the beginning. */
export function tryAgain() {
  trial.fine();
  again.forgive();
  known.clear();
}

/** One picture took so long, from the camera to the table (in milliseconds); it was begun at `asked`. For both of them together. */
export function took(ms: number, asked: number) {
  if (easing || extra) return;
  const what = pace.took(ms, asked, performance.now(), ready, LEVELS - 1 - level);
  if (what === "easier") void easier();
  else if (what === "cannot" && !patient) giveUp("slow");
}
let easing = false;
/** Something else is being cut out as well for a moment (kavad/pose.ts): what is slow now says nothing about this device. */
let extra = 0;
export function unhurried(): () => void {
  extra++;
  let done = false;
  return () => {
    if (!done) setTimeout(() => extra--, 1500);
    done = true;
  };
}
/** From here on with less detail, as soon as everything is ready for that. */
async function easier() {
  easing = true;
  await Promise.all([...sizes.values()].map(([w, h]) => prepare(...sizeFor(w, h, level + 1))));
  level++;
  easing = false;
}
/** how large everybody's pictures are */
const sizes = new Map<string, [number, number]>();
const pace = new Pace();

const model = () => `/cut-model/model.json?v=${get().build ?? ""}`;
const small = document.createElement("canvas");
/** `who`: whose picture it is, so that what moved in it lately can be told. */
export async function cut(whole: HTMLCanvasElement, who: string): Promise<Outline | null> {
  const mine = start();
  if (!mine) return null;
  if (!known.has(who)) {
    known.add(who);
    pace.anew(performance.now());
  }
  sizes.set(who, [whole.width, whole.height]);
  const [w, h] = sizeFor(whole.width, whole.height, level);
  small.width = w;
  small.height = h;
  small.getContext("2d")!.drawImage(whole, 0, 0, w, h);
  const times = forgotten.get(who);
  const picture = await createImageBitmap(small);
  if (worker !== mine || forgotten.get(who) !== times) {
    picture.close(); // (it was given up meanwhile)
    return null;
  }
  return ask(mine, { who, w, h, picture }, [picture]);
}
function ask(of: Worker, what: { who: string; w: number; h: number; picture?: ImageBitmap }, along: Transferable[] = []): Promise<Outline | null> {
  const id = ++n;
  return new Promise((done) => {
    waiting.set(id, done);
    if (waiting.size === 1) watch();
    of.postMessage({ id, load: model(), ...what }, along);
  });
}
async function prepare(w: number, h: number) {
  const mine = start();
  if (mine) await ask(mine, { who: "", w, h });
}

/** Get everything ready before anyone needs it, so that sitting down does not take a wait. */
export function getReady() {
  if (!worker && canCut() && !get().unable) void prepare(...sizeFor(16, 9, level));
}

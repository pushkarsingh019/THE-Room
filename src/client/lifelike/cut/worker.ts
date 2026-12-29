// Finds the person in a camera picture. It runs apart from the page, so a busy moment here never makes the room
// stutter, and on this device only: the pictures go nowhere. The model (Longpipe's matting model by Sam Bhattacharyya,
// MIT; see model/LICENSE and art/cutout-model.py) is served by the room itself.
import { loadGraphModel, type GraphModel } from "@tensorflow/tfjs-converter";
import * as tf from "@tensorflow/tfjs-core";
import "@tensorflow/tfjs-backend-webgl";
import { Beside } from "./beside";
import { Stir } from "./stir";
import { tidy } from "./tidy";

let model: Promise<GraphModel> | null = null;
function start(load: string): Promise<GraphModel> {
  model ??= tf
    .setBackend("webgl")
    .then(() => tf.ready())
    .then(async () => {
      // (what is being waited for from a chip that has lost everything never comes)
      const canvas: OffscreenCanvas = (tf.backend() as any).gpgpu.gl.canvas;
      canvas.addEventListener("webglcontextlost", () => self.postMessage({ error: "the graphics chip has lost everything" }));
      return loadGraphModel(load);
    });
  return model;
}

/** Pictures are worked out one after another. */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => T | Promise<T>): Promise<T> {
  const mine = last.then(job);
  last = mine.catch(() => {});
  return mine;
}

/** The sizes of picture it is ready for, or is getting ready for. */
const ready = new Map<string, Promise<void>>();

/**
 * The first time through at some size, the graphics chip has some sixty small programs to make ready. One after another
 * that takes several seconds; asked for all at once, they are made side by side. Meanwhile it goes on with pictures of the
 * sizes it is ready for: nobody sits there without moving because the other person has turned their phone.
 */
function getReady(net: GraphModel, w: number, h: number): Promise<void> {
  const size = `${w}x${h}`;
  let mine = ready.get(size);
  if (!mine) ready.set(size, (mine = prepare(net, w, h)));
  return mine;
}
async function prepare(net: GraphModel, w: number, h: number) {
  const blank = () => tf.zeros([1, h, w, 3]);
  const backend = tf.backend() as any;
  try {
    await inTurn(() => {
      tf.env().set("ENGINE_COMPILE_ONLY", true);
      try {
        const x = blank();
        tf.dispose([x, net.execute(x) as tf.Tensor]);
      } finally {
        tf.env().set("ENGINE_COMPILE_ONLY", false);
      }
    });
    await backend.checkCompileCompletionAsync();
    await inTurn(() => backend.getUniformLocations());
  } catch {
    // an older browser: they are made one by one after all
  }
  await inTurn(async () => {
    const x = blank();
    const y = net.execute(x) as tf.Tensor;
    await y.data();
    tf.dispose([x, y]);
  });
}

/** What is remembered of the pictures of each of them, for as long as they keep coming: what moves, and what stands there. */
interface Seen {
  at: number;
  stir: Stir;
  beside: Beside;
}
const seen = new Map<string, Seen>();
const sheet = new OffscreenCanvas(1, 1).getContext("2d", { willReadFrequently: true });
function pixels(picture: ImageBitmap): Uint8ClampedArray | null {
  if (!sheet) return null;
  const [w, h] = [picture.width, picture.height];
  if (sheet.canvas.width !== w || sheet.canvas.height !== h) [sheet.canvas.width, sheet.canvas.height] = [w, h];
  sheet.drawImage(picture, 0, 0);
  return sheet.getImageData(0, 0, w, h).data;
}

/** Takes out of an outline what is not somebody: see tidy.ts, stir.ts and beside.ts. */
function onlyThem(mask: Uint8Array, px: Uint8ClampedArray | null, { who, w, h }: Ask) {
  if (!px) return tidy(mask, w, h);
  const at = performance.now();
  let s = seen.get(who);
  // (what stands beside them still stands there after a pause; what moved before it says nothing any more)
  if (!s || s.stir.w !== w || s.stir.h !== h || at - s.at > 1500) seen.set(who, (s = { at, stir: new Stir(w, h), beside: s?.beside.sized(w, h) ?? new Beside(w, h) }));
  const { stir, beside } = s;
  stir.see(px, (at - s.at) / 1000);
  s.at = at;
  beside.takeOut(mask, px, at);
  tidy(mask, w, h, (places) => {
    const what = stir.what(places);
    if (what === "thing") beside.remember(places, px, at);
    return what === "theirs";
  });
  stir.settle(mask);
}

/** How often each has been forgotten: a picture that was asked for before that is not looked at any more. */
const forgotten = new Map<string, number>();
function forget(who: string) {
  seen.delete(who);
  if (sheet) sheet.canvas.width = sheet.canvas.height = 1;
}

interface Ask {
  id: number;
  /** whose picture it is */
  who: string;
  load: string;
  w: number;
  h: number;
  /** none: only get ready */
  picture?: ImageBitmap;
}

async function answer(m: Ask) {
  const times = forgotten.get(m.who);
  const net = await start(m.load);
  const had = ready.has(`${m.w}x${m.h}`);
  await getReady(net, m.w, m.h);
  const madeReady = !had;
  const { picture } = m;
  if (!picture) return self.postMessage({ id: m.id, madeReady });
  await inTurn(async () => {
    if (forgotten.get(m.who) !== times) {
      picture.close();
      return self.postMessage({ id: m.id, madeReady });
    }
    const px = pixels(picture); // (before the graphics chip is given its work: afterwards it would be waited for)
    const out = tf.tidy(() => {
      const x = tf.div(tf.cast(tf.browser.fromPixels(picture as any), "float32"), 255);
      return net.execute(tf.expandDims(x, 0)) as tf.Tensor4D;
    });
    const sure = (await out.data()) as Float32Array;
    out.dispose();
    const mask = new Uint8Array(sure.length);
    for (let i = 0; i < mask.length; i++) mask[i] = sure[i]! * 255;
    if (forgotten.get(m.who) === times) onlyThem(mask, px, m);
    picture.close();
    self.postMessage({ id: m.id, mask, w: m.w, h: m.h, madeReady }, { transfer: [mask.buffer] });
  });
}

self.onmessage = (e: MessageEvent<Ask | { forget: string }>) => {
  const m = e.data;
  if ("forget" in m) {
    forgotten.set(m.forget, (forgotten.get(m.forget) ?? 0) + 1);
    void inTurn(() => forget(m.forget));
  } else answer(m).catch((err) => self.postMessage({ error: String(err) }));
};

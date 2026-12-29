// The marigold blanket: a cloth that lies however it fell. What the room keeps of it is where each point of its weave
// is. Pure, so that the browser and the server read it alike.
import { EYE_D, EYE_Y, EYE_Z, UNITS } from "./camera";

/** points across and along; the first two rows and the last two are its tassels */
export const NX = 65;
export const NY = 89;
export const POINTS = NX * NY;
export const TASSEL = 2;
/** life size, in metres: across, and along without its tassels; and one step of a tassel */
export const WIDE = 1.3;
export const LONG = 1.7;
export const CELL_X = WIDE / (NX - 1);
export const CELL_Y = LONG / (NY - 1 - TASSEL * 2);
export const CELL_T = 0.021;

/** How far along the blanket a row is, in metres from its middle. */
export const alongAt = (j: number) => {
  const k = Math.min(NY - 1 - TASSEL, Math.max(TASSEL, j));
  return (k - (NY - 1) / 2) * CELL_Y + (j - k) * CELL_T;
};

/** One step of a kept place, in metres. Each point is kept as so many steps from the one before it. */
const STEP = 0.0005;
const HEAD = 6;
export const SHAPE_BYTES = HEAD + POINTS * 3;
/** as many letters as it always takes */
export const SHAPE_LETTERS = Math.ceil(SHAPE_BYTES / 3) * 4;

/** The order they are kept in, from the weave outwards: each point, and the one it is counted from (itself: the first). */
const ORDER = new Uint16Array(POINTS * 2);
{
  let n = 0;
  const add = (i: number, from: number) => {
    ORDER[n++] = i;
    ORDER[n++] = from;
  };
  for (let j = TASSEL; j < NY - TASSEL; j++) for (let x = 0; x < NX; x++) add(j * NX + x, x ? j * NX + x - 1 : j === TASSEL ? j * NX : (j - 1) * NX);
  // (one tassel can lie far from the next, but never far from where it is knotted)
  for (let j = TASSEL - 1; j >= 0; j--) for (let x = 0; x < NX; x++) add(j * NX + x, (j + 1) * NX + x);
  for (let j = NY - TASSEL; j < NY; j++) for (let x = 0; x < NX; x++) add(j * NX + x, (j - 1) * NX + x);
}

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

/** Where the points are, as text. (The base is that of web addresses: nothing in it means anything to JSON.) */
export function writeShape(at: Float32Array): string {
  const bytes = new Uint8Array(SHAPE_BYTES);
  const q = (v: number) => Math.round(v / STEP);
  const start = ORDER[0]! * 3;
  const first = [q(at[start]!), q(at[start + 1]!), q(at[start + 2]!)].map((v) => Math.min(32767, Math.max(-32768, v)));
  first.forEach((v, c) => {
    bytes[c * 2] = v & 255;
    bytes[c * 2 + 1] = (v >> 8) & 255;
  });
  const is = new Int32Array(POINTS * 3);
  for (let n = 0; n < POINTS; n++) {
    const i = ORDER[n * 2]! * 3;
    const f = ORDER[n * 2 + 1]! * 3;
    for (let c = 0; c < 3; c++) {
      const from = n === 0 ? first[c]! : is[f + c]!;
      // (what does not fit in one step is made good by the next)
      const d = Math.min(127, Math.max(-127, q(at[i + c]!) - from));
      is[i + c] = from + d;
      bytes[HEAD + n * 3 + c] = d + 128;
    }
  }
  let s = "";
  for (let i = 0; i < SHAPE_LETTERS / 4; i++) {
    const v = ((bytes[i * 3] ?? 0) << 16) | ((bytes[i * 3 + 1] ?? 0) << 8) | (bytes[i * 3 + 2] ?? 0);
    s += B64[v >> 18]! + B64[(v >> 12) & 63]! + B64[(v >> 6) & 63]! + B64[v & 63]!;
  }
  return s;
}

export const isShape = (v: unknown): v is string => typeof v === "string" && v.length === SHAPE_LETTERS && /^[A-Za-z0-9_-]+$/.test(v);

/** Kept inside the room whatever is written there. */
export function readShape(s: string): Float32Array {
  const bytes = new Uint8Array((SHAPE_LETTERS / 4) * 3);
  for (let i = 0; i < SHAPE_LETTERS / 4; i++) {
    let v = 0;
    for (let k = 0; k < 4; k++) v = (v << 6) | digit(s.charCodeAt(i * 4 + k));
    bytes[i * 3] = v >> 16;
    bytes[i * 3 + 1] = v >> 8;
    bytes[i * 3 + 2] = v;
  }
  const at = new Float32Array(POINTS * 3);
  const is = new Int32Array(POINTS * 3);
  for (let n = 0; n < POINTS; n++) {
    const i = ORDER[n * 2]! * 3;
    const f = ORDER[n * 2 + 1]! * 3;
    for (let c = 0; c < 3; c++) {
      const from = n === 0 ? ((bytes[c * 2]! | (bytes[c * 2 + 1]! << 8)) << 16) >> 16 : is[f + c]!;
      const v = (is[i + c] = from + bytes[HEAD + n * 3 + c]! - 128);
      at[i + c] = Math.min(MOST[c]!, Math.max(LEAST[c]!, v * STEP));
    }
  }
  return at;
}
const digit = (c: number) => (c >= 97 ? c - 71 : c === 95 ? 63 : c >= 65 ? c - 65 : c === 45 ? 62 : c + 4);

/** The part of the room it can be in: x to the right, y away from us with the wall at 0, z up. */
export const LEAST = [-1.31, -1.45, 0.004] as const;
export const MOST = [1.31, -0.004, 2.5] as const;

/** Where it is, on the whole: the middle of all its points. */
export function middleOf(at: Float32Array): [number, number, number] {
  const m: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < at.length; i++) m[i % 3]! += at[i]!;
  return m.map((v) => v / (at.length / 3)) as [number, number, number];
}

/** The box its points are seen in, in room units. What has slipped down behind the table does not count. */
export function seenIn(at: Float32Array): { x: number; y: number; w: number; h: number } {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (all: boolean) => {
    for (let i = 0; i < at.length; i += 3) {
      const k = (EYE_D / (EYE_D + at[i + 1]!)) * UNITS;
      const [x, y] = [800 + at[i]! * k, EYE_Y + (EYE_Z - at[i + 2]!) * k];
      if (!all && at[i + 1]! > -0.5 && y > 800) continue;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  };
  add(false);
  if (x0 === Infinity) add(true);
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Somebody has hold of it: which point, and where that is held (metres). The last number goes up while they hold it still. */
export type Hold = [point: number, x: number, y: number, z: number, beat: number];
export function cleanHold(v: unknown): Hold | null {
  if (!Array.isArray(v) || v.length !== 5 || !v.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
  const [i, x, y, z, n] = v as Hold;
  if (!Number.isInteger(i) || i < 0 || i >= POINTS) return null;
  const mm = (p: number, c: number) => Math.round(Math.min(MOST[c]!, Math.max(LEAST[c]!, p)) * 1000) / 1000;
  return [i, mm(x, 0), mm(y, 1), mm(z, 2), Math.abs(Math.round(n)) % 1000];
}

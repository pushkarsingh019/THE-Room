// The shape of a piece of furniture, read from its file (art/pieces.py writes it). Pure: nothing here draws.
import type { Packed } from "../gl/file";
import type { V3 } from "./place";

/** A part that is drawn by itself: most of a piece is one still body, but a record turns and an arm moves. */
export interface Part {
  part: string;
  /** a point is as many corners as there are places on its picture for it */
  points: number;
  vertices: number;
  triangles: number;
  /** a sheet (a leaf, a lamp shade) knows how the light falls on its other side as well */
  both: boolean;
  low: [number, number, number];
  /** the point it turns about, in the piece */
  pivot: [number, number, number];
  /** an arm: the turns that bring its needle to the edge of the record and to its label, and the one that lifts it */
  edge?: number;
  end?: number;
  lift?: number;
  /** a label or a sleeve: eight numbers that say where on the cover a place on it is */
  cover?: number[];
}

export interface ShapeHead {
  kind: string;
  on: string;
  low: [number, number, number];
  high: [number, number, number];
  /** how far round it the picture of its shade reaches, and (on the sofa) how far behind it what it leans on is */
  reach: number;
  back: number;
  /** the twelve ways light was asked from, in the piece's own space, and how sharply one gives way to the next */
  lobes: [number, number, number][];
  sharp: number;
  masked: boolean;
  /** how many greys lie under each other in its relief: along, up, how rough, and, for some, where it takes a person's colour */
  rows?: number;
  shadePx: number;
  /** what its picture shows: the middle across and up, and half its width, in metres */
  picture: [number, number, number];
  /** where the light of a lamp comes from, and how much goes each way, from straight down to straight up */
  bulb?: [number, number, number];
  sends?: number[];
  under?: number[];
  draws: Part[];
  span: number;
  bits: [number, number, number, number];
  /** how many numbers the light at a corner is, and the few mixtures of them that are kept: what one step of each adds to them, and the middle they are counted from. What a lamp gives itself is kept beside them */
  channels: number;
  middle: number[];
  mixed: number[][];
  tops: number[];
  texture: [number, number];
  blobs: Record<string, [number, number]>;
}

export interface Mesh {
  part: Part;
  /** in the part's own metres, from its pivot */
  at: Float32Array;
  normal: Int16Array;
  uv: Uint16Array;
  /** metal, light through it, wears a colour, glass; and lacquer, sheen, shines by itself, how much it reflects */
  made: Uint8Array;
  /** sixteen numbers to a corner: the twelve lobes and the light from below, as square roots, and its own glow, as the root of the root */
  light: Uint8Array;
  other: Uint8Array | null;
  index: Uint16Array | Uint32Array;
}

/** Which of the numbers at a corner is what a lamp gives itself. */
const OWN = 13;

const unzig = (v: number) => (v >>> 1) ^ -(v & 1);

/** A direction from the two numbers it was folded into. */
export function unfold(x: number, y: number): [number, number, number] {
  let a = x * 2 - 1;
  let b = y * 2 - 1;
  const z = 1 - Math.abs(a) - Math.abs(b);
  if (z < 0) {
    const was = a;
    a = (1 - Math.abs(b)) * (was >= 0 ? 1 : -1);
    b = (1 - Math.abs(was)) * (b >= 0 ? 1 : -1);
  }
  const n = Math.hypot(a, b, z) || 1;
  return [a / n, b / n, z / n];
}

/** `bytes` is the mesh as it was before it was packed small. */
export function readMeshes(head: Pick<ShapeHead, "draws" | "span" | "bits" | "channels" | "middle" | "mixed">, bytes: Uint8Array): Mesh[] {
  let at = 0;
  // each row is kept as its differences, low bytes first and then high ones
  const row = (n: number, bits: number, put: (i: number, v: number) => void) => {
    const mask = (1 << bits) - 1;
    const high = bits > 8 ? at + n : -1;
    let v = 0;
    for (let i = 0; i < n; i++) {
      const z = bytes[at + i]! | (high >= 0 ? bytes[high + i]! << 8 : 0);
      v = (v + unzig(z)) & mask;
      put(i, v);
    }
    at += bits > 8 ? n * 2 : n;
  };
  // which of a row each is: 0 is one that has not come up yet, 1 the last new one, and so on
  const which = (n: number) => {
    const is = new Uint32Array(n);
    let next = 0;
    for (let i = 0; i < n; i++) if ((is[i] = next - (bytes[at + i]! | (bytes[at + n + i]! << 8))) === next) next++;
    at += n * 2;
    return is;
  };
  const [pb, nb, ub, mb] = head.bits;
  return head.draws.map((part) => {
    const n = part.points;
    const pos = new Float32Array(n * 3);
    for (let c = 0; c < 3; c++) row(n, pb, (i, v) => (pos[i * 3 + c] = part.low[c]! + (v / ((1 << pb) - 1)) * head.span));
    const fold = new Float32Array(n * 2);
    for (let c = 0; c < 2; c++) row(n, nb, (i, v) => (fold[i * 2 + c] = v / ((1 << nb) - 1)));
    // (finely: in a glaze one would see the steps)
    const normal = new Int16Array(n * 4);
    for (let i = 0; i < n; i++) normal.set(unfold(fold[i * 2]!, fold[i * 2 + 1]!).map((v) => Math.round(v * 32767)), i * 4);
    const made = new Uint8Array(n * 8);
    for (let c = 0; c < 8; c++) row(n, 8, (i, v) => (made[i * 8 + c] = v));
    const lights = () => {
      const sum = new Float32Array(n * 16);
      for (let i = 0; i < n; i++) sum.set(head.middle, i * 16);
      const half = 1 << (mb - 1);
      for (const way of head.mixed)
        row(n, mb, (i, v) => {
          const much = v < half ? v : v - half * 2;
          for (let c = 0; c < way.length; c++) sum[i * 16 + c]! += much * way[c]!;
        });
      const is = new Uint8Array(Uint8ClampedArray.from(sum).buffer);
      if (head.channels > OWN) row(n, 8, (i, v) => (is[i * 16 + OWN] = v));
      return is;
    };
    const light = lights();
    const other = part.both ? lights() : null;
    const corners = part.vertices;
    const uv = new Uint16Array(corners * 2);
    // (Blender counts up from the bottom of a picture, a browser down from the top)
    for (let c = 0; c < 2; c++) row(corners, ub, (i, v) => (uv[i * 2 + c] = Math.round((c ? 1 - v / ((1 << ub) - 1) : v / ((1 << ub) - 1)) * 65535)));
    // (where its picture is cut, a point is two corners)
    const of = which(corners);
    const each = <T extends Float32Array | Int16Array | Uint8Array>(from: T, wide: number): T => {
      const to = new (from.constructor as new (n: number) => T)(corners * wide);
      for (let i = 0; i < corners; i++) for (let c = 0; c < wide; c++) to[i * wide + c] = from[of[i]! * wide + c]!;
      return to;
    };
    const index = which(part.triangles * 3);
    return {
      part,
      at: each(pos, 3),
      normal: each(normal, 4),
      uv,
      made: each(made, 8),
      light: each(light, 16),
      other: other && each(other, 16),
      index: corners > 65535 ? index : Uint16Array.from(index),
    };
  });
}

/** What it takes up of what it stands on: from and to across, from and to away from us. Leaves and shades reach out over that. */
export function footOf(meshes: Pick<Mesh, "at" | "part">[]): [number, number, number, number] {
  const f: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { at, part } of meshes)
    for (let i = 0; i < at.length; i += 3) {
      if (at[i + 2]! + part.pivot[2] > 0.07) continue;
      const [x, y] = [at[i]! + part.pivot[0], at[i + 1]! + part.pivot[1]];
      f[0] = Math.min(f[0], x);
      f[1] = Math.min(f[1], y);
      f[2] = Math.max(f[2], x);
      f[3] = Math.max(f[3], y);
    }
  return Number.isFinite(f[0]) ? f : [-0.05, -0.05, 0.05, 0.05];
}

/** The points of a piece that stick out the furthest, in every direction there is: enough to know the box it is seen in. */
export function rimOf(meshes: Pick<Mesh, "at" | "part">[]): V3[] {
  const N = 96;
  const ways = Array.from({ length: N }, (_, i) => {
    const z = 1 - (2 * i + 1) / N;
    const [r, a] = [Math.sqrt(1 - z * z), i * 2.39996323];
    return [r * Math.cos(a), r * Math.sin(a), z] as const;
  });
  const most = new Float64Array(N).fill(-Infinity);
  const rim: V3[] = ways.map(() => [0, 0, 0]);
  for (const { at, part } of meshes)
    for (let i = 0; i < at.length; i += 3) {
      const p: V3 = [at[i]! + part.pivot[0], at[i + 1]! + part.pivot[1], at[i + 2]! + part.pivot[2]];
      for (let k = 0; k < N; k++) {
        const d = p[0] * ways[k]![0] + p[1] * ways[k]![1] + p[2] * ways[k]![2];
        if (d > most[k]!) (most[k] = d), (rim[k] = p);
      }
    }
  return [...new Set(rim)];
}

export const readHead = (p: Packed<ShapeHead>) => p.head;

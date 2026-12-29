// Where a piece stands, as the painter needs it, and which piece is under a finger. Pure: nothing here draws.
import { EYE_D, EYE_Y, EYE_Z, UNITS } from "../../../shared/camera";
import { HEIGHT, type PieceProps } from "../../../shared/pieces";
import type { Mesh, ShapeHead } from "./shape";

export type V3 = [number, number, number];
/** three rows of a turn and a size, and where its own middle goes: metres, x to the right, y away from us, z up */
export interface Stand {
  /** the piece's own x, y and z, as they lie in the room (not made bigger or smaller) */
  x: V3;
  y: V3;
  z: V3;
  size: number;
  at: V3;
}

/** One step of turning. */
export const STEP = Math.PI / 12;

/** Nothing soft is ever put down quite straight: each cushion leans its own way, always the same. */
function lean(id: string): number {
  let h = 7;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) | 0;
  return (((h >>> 0) % 1000) / 1000 - 0.5) * 0.12;
}

/** `lift` is how far it is held up over where it stands, in metres. */
export function standing(p: PieceProps, id = "", lift = 0): Stand {
  const a = p.turn * STEP + (p.on === "sofa" ? lean(id) : 0);
  const [c, s] = [Math.cos(a), Math.sin(a)];
  if (p.on === "table") return { x: [c, s, 0], y: [-s, c, 0], z: [0, 0, 1], size: p.size, at: [p.u, -p.v, HEIGHT.table + lift] };
  // against the sofa's back or on the wall it is turned like a picture, about the way it faces
  const at: V3 = p.on === "wall" ? [p.u, -lift, p.v] : [p.u, -p.v - lift, HEIGHT.sofa];
  return { x: [c, 0, s], y: [0, 1, 0], z: [-s, 0, c], size: p.size, at };
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const turned = (s: Stand, v: V3): V3 => [
  s.x[0] * v[0] + s.y[0] * v[1] + s.z[0] * v[2],
  s.x[1] * v[0] + s.y[1] * v[1] + s.z[1] * v[2],
  s.x[2] * v[0] + s.y[2] * v[1] + s.z[2] * v[2],
];
export const inRoom = (s: Stand, v: V3): V3 => {
  const t = turned(s, v);
  return [t[0] * s.size + s.at[0], t[1] * s.size + s.at[1], t[2] * s.size + s.at[2]];
};
/** From the room into the piece's own space. */
export const inPiece = (s: Stand, p: V3): V3 => {
  const d: V3 = [p[0] - s.at[0], p[1] - s.at[1], p[2] - s.at[2]];
  return [dot(d, s.x) / s.size, dot(d, s.y) / s.size, dot(d, s.z) / s.size];
};

/** Column by column, as the graphics chip wants it. */
export function matrix(s: Stand): Float32Array {
  const k = s.size;
  return new Float32Array([s.x[0] * k, s.x[1] * k, s.x[2] * k, 0, s.y[0] * k, s.y[1] * k, s.y[2] * k, 0, s.z[0] * k, s.z[1] * k, s.z[2] * k, 0, s.at[0], s.at[1], s.at[2], 1]);
}

/** Where the eye is in the room, given how far it has moved from its place. */
export const eyeAt = (moved: { x: number; y: number; z: number }): V3 => [moved.x, -EYE_D + moved.y, EYE_Z + moved.z];

/** The place on the wall behind a point of the picture (in room units). */
export const behind = (x: number, y: number): V3 => [(x - 800) / UNITS, 0, EYE_Z - (y - EYE_Y) / UNITS];

/** Where a point in the room is seen by an eye, in room units. */
export function seenBy(eye: V3, p: V3): { x: number; y: number } {
  const k = -eye[1] / (p[1] - eye[1]);
  return { x: 800 + (eye[0] + (p[0] - eye[0]) * k) * UNITS, y: EYE_Y + (EYE_Z - (eye[2] + (p[2] - eye[2]) * k)) * UNITS };
}

/** The box a piece is seen in by this eye, in room units: all eight corners of what it takes up. */
export function seenBox(eye: V3, s: Stand, low: V3, high: V3) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < 8; i++) {
    const p = seenBy(eye, inRoom(s, [i & 1 ? high[0] : low[0], i & 2 ? high[1] : low[1], i & 4 ? high[2] : low[2]]));
    x0 = Math.min(x0, p.x);
    x1 = Math.max(x1, p.x);
    y0 = Math.min(y0, p.y);
    y1 = Math.max(y1, p.y);
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** The same, closer: round the points of it that stick out. */
export function seenRound(eye: V3, s: Stand, rim: V3[]) {
  const at = rim.map((p) => seenBy(eye, inRoom(s, p)));
  const [xs, ys] = [at.map((p) => p.x), at.map((p) => p.y)];
  const [x, y] = [Math.min(...xs), Math.min(...ys)];
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y };
}

/** How far along a line of sight a piece is first met, or null. The line is in the piece's own space. */
export function meets(from: V3, way: V3, low: V3, high: V3, meshes: Pick<Mesh, "at" | "index" | "part">[]): number | null {
  // first the box round it all
  let [t0, t1] = [0, Infinity];
  for (let c = 0; c < 3; c++) {
    if (Math.abs(way[c]!) < 1e-9) {
      if (from[c]! < low[c]! || from[c]! > high[c]!) return null;
      continue;
    }
    const a = (low[c]! - from[c]!) / way[c]!;
    const b = (high[c]! - from[c]!) / way[c]!;
    t0 = Math.max(t0, Math.min(a, b));
    t1 = Math.min(t1, Math.max(a, b));
  }
  if (t0 > t1) return null;
  let best = Infinity;
  for (const { at, index, part } of meshes) {
    const [ox, oy, oz] = [from[0] - part.pivot[0], from[1] - part.pivot[1], from[2] - part.pivot[2]];
    const [dx, dy, dz] = way;
    for (let i = 0; i < index.length; i += 3) {
      const [a, b, c] = [index[i]! * 3, index[i + 1]! * 3, index[i + 2]! * 3];
      const [ax, ay, az] = [at[a]!, at[a + 1]!, at[a + 2]!];
      const [ux, uy, uz] = [at[b]! - ax, at[b + 1]! - ay, at[b + 2]! - az];
      const [vx, vy, vz] = [at[c]! - ax, at[c + 1]! - ay, at[c + 2]! - az];
      const [px, py, pz] = [dy * vz - dz * vy, dz * vx - dx * vz, dx * vy - dy * vx];
      const det = ux * px + uy * py + uz * pz;
      if (Math.abs(det) < 1e-14) continue;
      const [sx, sy, sz] = [ox - ax, oy - ay, oz - az];
      const p = (sx * px + sy * py + sz * pz) / det;
      if (p < 0 || p > 1) continue;
      const [qx, qy, qz] = [sy * uz - sz * uy, sz * ux - sx * uz, sx * uy - sy * ux];
      const q = (dx * qx + dy * qy + dz * qz) / det;
      if (q < 0 || p + q > 1) continue;
      const t = (vx * qx + vy * qy + vz * qz) / det;
      if (t > 1e-6 && t < best) best = t;
    }
  }
  return best < Infinity ? best : null;
}

export interface Standee {
  id: string;
  stand: Stand;
  head: Pick<ShapeHead, "low" | "high">;
  meshes: Pick<Mesh, "at" | "index" | "part">[];
  rim: V3[];
}

/**
 * The piece seen at a point of the picture (room units), the nearest first. A finger covers more than a point: `slack` is
 * how far beside it something may still be meant, in room units.
 */
export function pieceAt(eye: V3, x: number, y: number, all: Standee[], slack = 0): string | null {
  const w = behind(x, y);
  const way: V3 = [w[0] - eye[0], w[1] - eye[1], w[2] - eye[2]];
  let best: { id: string; t: number } | null = null;
  for (const o of all) {
    const from = inPiece(o.stand, eye);
    const to = inPiece(o.stand, w);
    const t = meets(from, [to[0] - from[0], to[1] - from[1], to[2] - from[2]], o.head.low, o.head.high, o.meshes);
    if (t !== null && (!best || t < best.t)) best = { id: o.id, t };
  }
  if (best || !slack) return best?.id ?? null;
  // nothing right under it: the piece whose box is the nearest to it, if that is near enough
  let near = slack;
  let id: string | null = null;
  for (const o of all) {
    const b = seenRound(eye, o.stand, o.rim);
    const d = Math.hypot(Math.max(b.x - x, 0, x - b.x - b.w), Math.max(b.y - y, 0, y - b.y - b.h));
    if (d < near || (d === 0 && near === 0)) [near, id] = [d, o.id];
  }
  void way;
  return id;
}

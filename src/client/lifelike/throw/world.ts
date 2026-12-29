// What a cloth can lie on: the sofa, the table, the walls, every piece of furniture and whoever sits there, as one
// question: how far is this place from the nearest of them, and which way is out? Pure, and used twice: where the cloth
// is worked out (worker.ts), and in the page, to know how near to things a hand can carry it.
import { TABLE_Z } from "../../../shared/camera";
import type { Stand } from "../pieces/place";

/** The back of the sofa from the side (art/kinds/soft.py measured it): how far out from the wall, and how high. */
const BACK: [number, number][] = [
  [0.095, 0.57], [0.095, 0.66], [0.094, 0.73], [0.092, 0.785], [0.101, 0.84], [0.118, 0.88], [0.143, 0.915], [0.17, 0.934], [0.192, 0.938],
  [0.214, 0.93], [0.234, 0.904], [0.246, 0.87], [0.251, 0.83], [0.253, 0.78], [0.256, 0.74], [0.266, 0.69], [0.277, 0.645], [0.285, 0.6], [0.295, 0.57],
];
/** and all of it: down to the floor behind, and along the seat in front */
export const SOFA: [number, number][] = [[0.095, 0], ...BACK, [0.31, 0.525], [0.36, 0.505], [0.8, 0.5], [0.86, 0.47], [0.88, 0.4], [0.88, 0]];

/**
 * It is three cushions, and each has a shape of its own. From the left end to the right, every 4 cm: how high the crest
 * is, and how far out the front of it at 0.8 m. (Read from the picture of how far away everything in the empty room is.)
 */
const CUSHIONS = {
  from: -1.12,
  step: 0.04,
  crest: [0.935, 0.936, 0.936, 0.936, 0.934, 0.934, 0.934, 0.932, 0.931, 0.93, 0.928, 0.926, 0.922, 0.919, 0.917, 0.914, 0.91, 0.903, 0.899, 0.936, 0.94, 0.94, 0.94, 0.939, 0.938, 0.938, 0.937, 0.937, 0.937, 0.937, 0.937, 0.937, 0.937, 0.935, 0.934, 0.932, 0.93, 0.927, 0.92, 0.921, 0.922, 0.925, 0.928, 0.928, 0.93, 0.932, 0.934, 0.934, 0.935, 0.938, 0.94, 0.943, 0.943, 0.945, 0.948, 0.948, 0.949],
  face: [0.213, 0.219, 0.227, 0.235, 0.243, 0.252, 0.256, 0.256, 0.25, 0.247, 0.239, 0.229, 0.225, 0.217, 0.207, 0.202, 0.198, 0.192, 0.182, 0.2, 0.202, 0.205, 0.211, 0.225, 0.227, 0.231, 0.233, 0.231, 0.225, 0.225, 0.227, 0.227, 0.227, 0.231, 0.233, 0.231, 0.225, 0.209, 0.188, 0.186, 0.184, 0.184, 0.188, 0.194, 0.204, 0.211, 0.219, 0.227, 0.239, 0.245, 0.248, 0.252, 0.252, 0.252, 0.247, 0.237, 0.221],
};
const along = (list: number[], x: number) => {
  const t = Math.min(list.length - 1.001, Math.max(0, (x - CUSHIONS.from) / CUSHIONS.step));
  const i = Math.floor(t);
  return list[i]! + (list[i + 1]! - list[i]!) * (t - i);
};
const step = (v: number, a: number, b: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** How much further out the sofa is here than BACK has it, and how much higher. */
export const swell = (x: number, out: number, z: number): [number, number] => [(along(CUSHIONS.face, x) - 0.252) * step(out, 0.1, 0.19) * step(z, 0.52, 0.72), (along(CUSHIONS.crest, x) - 0.938) * step(z, 0.6, 0.85)];

export const TABLE = { x: 1.1, far: 0.5, near: 1.46, under: 0.7, top: TABLE_Z };

/** A piece as something solid: how far it is to its surface from the places of a grid in its own space. */
export interface Solid {
  low: [number, number, number];
  cell: number;
  n: [number, number, number];
  far: Float32Array;
}
/** How high a piece reaches over each place of a grid, before that is made solid. */
export interface Heights {
  low: [number, number, number];
  cell: number;
  n: [number, number, number];
  top: Float32Array;
}

/** Look at a piece from above: how high it is, over each square of a grid (in its own space, life size). */
export function heights(meshes: { at: Float32Array; index: ArrayLike<number>; part: { part: string; pivot: number[] } }[], low: number[], high: number[]): Heights {
  const cell = Math.max(0.006, Math.max(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!) / 34);
  const pad = 3;
  const at: [number, number, number] = [low[0]! - pad * cell, low[1]! - pad * cell, low[2]! - pad * cell];
  const n = [0, 1, 2].map((c) => Math.ceil((high[c]! - low[c]!) / cell) + pad * 2) as [number, number, number];
  const top = new Float32Array(n[0] * n[1]).fill(-1);
  for (const { at: v, index, part } of meshes) {
    if (part.part === "flame") continue;
    const p = part.pivot;
    for (let t = 0; t < index.length; t += 3) {
      const [a, b, c] = [index[t]! * 3, index[t + 1]! * 3, index[t + 2]! * 3];
      const [ax, ay, az] = [(v[a]! + p[0]! - at[0]) / cell, (v[a + 1]! + p[1]! - at[1]) / cell, v[a + 2]! + p[2]!];
      const [bx, by, bz] = [(v[b]! + p[0]! - at[0]) / cell, (v[b + 1]! + p[1]! - at[1]) / cell, v[b + 2]! + p[2]!];
      const [cx, cy, cz] = [(v[c]! + p[0]! - at[0]) / cell, (v[c + 1]! + p[1]! - at[1]) / cell, v[c + 2]! + p[2]!];
      const put = (x: number, y: number, z: number) => {
        const i = Math.floor(y) * n[0] + Math.floor(x);
        if (i >= 0 && i < top.length && z > top[i]!) top[i] = z;
      };
      put(ax, ay, az);
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay);
      if (Math.abs(area) < 1e-6) continue;
      for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.max(ay, by, cy); y++)
        for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.max(ax, bx, cx); x++) {
          const [px, py] = [x + 0.5, y + 0.5];
          const u = ((px - ax) * (cy - ay) - (cx - ax) * (py - ay)) / area;
          const w = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area;
          if (u >= 0 && w >= 0 && u + w <= 1) put(px, py, az + u * (bz - az) + w * (cz - az));
        }
    }
  }
  return { low: at, cell, n, top };
}

/** Solid from its foot up to there. */
export function solid(h: Heights): Solid {
  const [nx, ny, nz] = h.n;
  const count = nx * ny * nz;
  const inside = new Uint8Array(count);
  for (let y = 0, i = 0; y < ny; y++)
    for (let x = 0; x < nx; x++, i++) {
      const high = (h.top[i]! - h.low[2]) / h.cell;
      if (h.top[i]! < 0) continue;
      for (let z = 0; z < Math.min(nz, high); z++) inside[z * nx * ny + i] = 1;
    }
  const out = apart(inside, 0, h.n);
  const deep = apart(inside, 1, h.n);
  const far = new Float32Array(count);
  for (let i = 0; i < count; i++) far[i] = (inside[i] ? 0.5 - deep[i]! : out[i]! - 0.5) * h.cell;
  // (the squares of the grid are not to be felt through the cloth)
  return { low: h.low, cell: h.cell, n: h.n, far: soft(soft(far, h.n), h.n) };
}

/** How far each place is from the nearest one that is not `is`, in steps of the grid (Felzenszwalb and Huttenlocher). */
function apart(inside: Uint8Array, is: number, [nx, ny, nz]: number[]): Float32Array {
  const big = 1e9;
  const d = new Float32Array(inside.length);
  for (let i = 0; i < d.length; i++) d[i] = inside[i] === is ? big : 0;
  const most = Math.max(nx!, ny!, nz!);
  const [f, v, z] = [new Float64Array(most), new Int32Array(most), new Float64Array(most + 1)];
  const line = (at: number, step: number, n: number) => {
    for (let q = 0; q < n; q++) f[q] = d[at + q * step]!;
    let k = 0;
    v[0] = 0;
    z[0] = -Infinity;
    z[1] = Infinity;
    for (let q = 1; q < n; q++) {
      let s: number;
      do {
        const p = v[k]!;
        s = (f[q]! + q * q - f[p]! - p * p) / (2 * q - 2 * p);
      } while (s <= z[k]! && --k > -1);
      k++;
      v[k] = q;
      z[k] = s;
      z[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (z[k + 1]! < q) k++;
      d[at + q * step] = (q - v[k]!) ** 2 + f[v[k]!]!;
    }
  };
  const [sy, sz] = [nx!, nx! * ny!];
  for (let c = 0; c < nz!; c++) for (let b = 0; b < ny!; b++) line(c * sz + b * sy, 1, nx!);
  for (let c = 0; c < nz!; c++) for (let a = 0; a < nx!; a++) line(c * sz + a, sy, ny!);
  for (let b = 0; b < ny!; b++) for (let a = 0; a < nx!; a++) line(b * sy + a, sz, nz!);
  for (let i = 0; i < d.length; i++) d[i] = Math.min(1e3, Math.sqrt(d[i]!));
  return d;
}
function soft(f: Float32Array, [nx, ny, nz]: number[]): Float32Array {
  const g = f.slice();
  const [sy, sz] = [nx!, nx! * ny!];
  for (let c = 1; c < nz! - 1; c++)
    for (let b = 1; b < ny! - 1; b++)
      for (let a = 1; a < nx! - 1; a++) {
        const i = c * sz + b * sy + a;
        g[i] = f[i]! * 0.4 + (f[i - 1]! + f[i + 1]! + f[i - sy]! + f[i + sy]! + f[i - sz]! + f[i + sz]!) * 0.1;
      }
  return g;
}

/** A piece where it stands now. */
export interface Thing {
  id: string;
  kind: string;
  stand: Stand;
  /** It stands on the table: a cloth that lies flat there goes under it, and can be pulled out from under it. */
  under: boolean;
}
/** Somebody on the sofa: where the middle of them is, how high the top of their head, and how much of them is there yet (0 to 1). */
export interface Body {
  x: number;
  top: number;
  /** how far below that their shoulders are */
  sh: number;
  here: number;
}
/** How far below the top of their head somebody's chin is: a cloth is kept under it. */
export const CHIN = 0.285;
/** How far out from the wall they sit. */
export const SITS = 0.3;

/** What was found at a place: how far out of everything it is, which way is out, and how it holds on to a cloth. */
export const found = { far: 0, x: 0, y: 0, z: 0, grip: 0, whose: -1 };

/** This is nearer than what was found so far. */
function put(d: number, x: number, y: number, z: number, grip: number, whose = -1) {
  if (d >= found.far) return;
  found.far = d;
  found.x = x;
  found.y = y;
  found.z = z;
  found.grip = grip;
  found.whose = whose;
}

export class World {
  private sofa: { n: [number, number]; far: Float32Array };
  readonly solids = new Map<string, Solid>();
  things: Thing[] = [];
  bodies: Body[] = [];
  /** For a hand that reaches over the table, as if that was not there. */
  noTable = false;
  /** Something is not where it was: what was known about places is not true any more. */
  moved = true;
  private near: { t: Thing; s: Solid; low: [number, number, number]; high: [number, number, number] }[] = [];

  constructor() {
    this.sofa = fromSide(SOFA);
  }
  setBodies(all: Body[]) {
    if (all.length !== this.bodies.length || all.some((b, k) => b.x !== this.bodies[k]!.x || b.top !== this.bodies[k]!.top || b.here !== this.bodies[k]!.here)) this.moved = true;
    this.bodies = all;
  }
  setThings(all: Thing[]) {
    this.moved = true;
    this.things = all;
    this.near = [];
    for (const t of all) {
      const s = this.solids.get(t.kind);
      if (!s) continue;
      const low: [number, number, number] = [Infinity, Infinity, Infinity];
      const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (let k = 0; k < 8; k++) {
        const p = [0, 1, 2].map((c) => s.low[c]! + ((k >> c) & 1) * s.n[c]! * s.cell);
        for (let c = 0; c < 3; c++) {
          const v = (t.stand.x[c]! * p[0]! + t.stand.y[c]! * p[1]! + t.stand.z[c]! * p[2]!) * t.stand.size + t.stand.at[c]!;
          low[c] = Math.min(low[c]!, v);
          high[c] = Math.max(high[c]!, v);
        }
      }
      this.near.push({ t, s, low, high });
    }
  }

  /** How high one has to hold something for it to go over what is on the sofa here: its back, or somebody's shoulders. */
  over(x: number): { out: number; up: number } {
    let [out, up] = [0.2, along(CUSHIONS.crest, x) + 0.1];
    for (const b of this.bodies) if (Math.abs(b.x - x) < 0.24) [out, up] = [SITS + 0.05, Math.min(b.top - CHIN - 0.03, b.top - b.sh + 0.13)];
    return { out, up };
  }

  /** All that is where a cloth lies which reaches from `low` to `high`, as something to compare: it only stirs when this changes. */
  touching(low: readonly number[], high: readonly number[]): string {
    const m = 0.04;
    const near = this.near.filter((o) => [0, 1, 2].every((c) => o.low[c]! < high[c]! + m && o.high[c]! > low[c]! - m)).map(({ t }) => [t.id, t.kind, t.stand]);
    const by = this.bodies.filter((b) => low[1]! < -SITS + 0.25 && high[1]! > -SITS - 0.25 && b.x - 0.32 < high[0]! && b.x + 0.32 > low[0]!);
    return JSON.stringify([near, by]);
  }

  /** What is nearest to this place, into `found`. True when it is nearer than `within`. */
  at(x: number, y: number, z: number, within: number): boolean {
    found.far = within;
    // ---- the room itself
    put(-0.004 - y, 0, -1, 0, 0.3);
    put(y + 1.45, 0, 1, 0, 0.1);
    put(1.31 - x, -1, 0, 0, 0.2);
    put(x + 1.31, 1, 0, 0, 0.2);
    put(z - 0.004, 0, 0, 1, 0.6);
    // ---- the table: a board
    const T = TABLE;
    if (!this.noTable && y < -T.far + within && z < T.top + within && z > T.under - within) {
      const mid = (T.top + T.under) / 2;
      const round = 0.008;
      const qx = Math.abs(x) - T.x + round;
      const qy = Math.abs(y + (T.far + T.near) / 2) - (T.near - T.far) / 2 + round;
      const qz = Math.abs(z - mid) - (T.top - T.under) / 2 + round;
      if (qx <= 0 && qy <= 0 && z > mid - 0.012) put(z - T.top, 0, 0, 1, 0.38); // (far the most usual)
      else {
        const [ox, oy, oz] = [Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)];
        const o = Math.hypot(ox, oy, oz);
        const [sx, sy, sz] = [x < 0 ? -1 : 1, y + (T.far + T.near) / 2 < 0 ? -1 : 1, z < mid ? -1 : 1];
        if (o > 1e-7) put(o - round, (ox / o) * sx, (oy / o) * sy, (oz / o) * sz, 0.38);
        else if (qz >= qx && qz >= qy) put(qz - round, 0, 0, sz, 0.38);
        else if (qx > qy) put(qx - round, sx, 0, 0, 0.38);
        else put(qy - round, 0, sy, 0, 0.38);
      }
    }
    // ---- the sofa: the same all along
    if (y > -0.95 && z < 1.0) {
      const { n, far: f } = this.sofa;
      const face = (along(CUSHIONS.face, x) - 0.252) * step(-y, 0.1, 0.19) * step(z, 0.52, 0.72);
      const crest = (along(CUSHIONS.crest, x) - 0.938) * step(z, 0.6, 0.85);
      const a = Math.min(n[0] - 1.001, Math.max(0, (-y - face) / SIDE));
      const b = Math.min(n[1] - 1.001, Math.max(0, (z - crest) / SIDE));
      const [i, j] = [Math.floor(a), Math.floor(b)];
      const [u, v] = [a - i, b - j];
      const k = j * n[0] + i;
      const [p, q, r, s] = [f[k]!, f[k + 1]!, f[k + n[0]]!, f[k + n[0] + 1]!];
      const d = (p * (1 - u) + q * u) * (1 - v) + (r * (1 - u) + s * u) * v;
      if (d < found.far) {
        const gy = -((q - p) * (1 - v) + (s - r) * v);
        const gz = (r - p) * (1 - u) + (s - q) * u;
        const g = Math.hypot(gy, gz) || 1;
        put(d, 0, gy / g, gz / g, 0.75);
      }
    }
    // ---- furniture
    for (const { t, s, low, high } of this.near) {
      if (x < low[0] || x > high[0] || y < low[1] || y > high[1] || z < low[2] || z > high[2]) continue;
      const { stand } = t;
      const [dx, dy, dz] = [x - stand.at[0], y - stand.at[1], z - stand.at[2]];
      const k = 1 / stand.size;
      const own = (w: readonly number[]) => (dx * w[0]! + dy * w[1]! + dz * w[2]!) * k;
      const [lx, ly, lz] = [own(stand.x), own(stand.y), own(stand.z)];
      if (t.under && lz * stand.size < 0.03) continue;
      const [a, b, c] = [(lx - s.low[0]) / s.cell - 0.5, (ly - s.low[1]) / s.cell - 0.5, (lz - s.low[2]) / s.cell - 0.5];
      const [nx, ny, nz] = s.n;
      if (a < 0 || b < 0 || c < 0 || a >= nx - 1 || b >= ny - 1 || c >= nz - 1) continue;
      const [i, j, l] = [Math.floor(a), Math.floor(b), Math.floor(c)];
      const [u, v, w] = [a - i, b - j, c - l];
      const e = (l * ny + j) * nx + i;
      const [sy, sz] = [nx, nx * ny];
      const f = s.far;
      const x00 = f[e]! + (f[e + 1]! - f[e]!) * u;
      const x10 = f[e + sy]! + (f[e + sy + 1]! - f[e + sy]!) * u;
      const x01 = f[e + sz]! + (f[e + sz + 1]! - f[e + sz]!) * u;
      const x11 = f[e + sz + sy]! + (f[e + sz + sy + 1]! - f[e + sz + sy]!) * u;
      const [z0, z1] = [x00 + (x10 - x00) * v, x01 + (x11 - x01) * v];
      const d = (z0 + (z1 - z0) * w) * stand.size;
      if (d >= found.far) continue;
      const gx = ((f[e + 1]! - f[e]!) * (1 - v) + (f[e + sy + 1]! - f[e + sy]!) * v) * (1 - w) + ((f[e + sz + 1]! - f[e + sz]!) * (1 - v) + (f[e + sz + sy + 1]! - f[e + sz + sy]!) * v) * w;
      const gy = (x10 - x00) * (1 - w) + (x11 - x01) * w;
      const gz = z1 - z0;
      const g = Math.hypot(gx, gy, gz);
      if (g < 1e-7) continue;
      const out = (r: number) => (stand.x[r]! * gx + stand.y[r]! * gy + stand.z[r]! * gz) / g;
      put(d, out(0), out(1), out(2), 0.5);
    }
    // ---- whoever sits there
    for (const b of this.bodies) {
      // (nothing stays in front of a face: it sinks to below the chin)
      if (b.here > 0.5 && Math.abs(x - b.x) < 0.14 && y < -SITS + 0.07 && y > -SITS - 0.35 && z < b.top + 0.05) put(Math.max(b.top - CHIN - z, -0.02), 0, 0, -1, 0);
    }
    for (let k = 0; k < this.bodies.length; k++) {
      const b = this.bodies[k]!;
      if (b.here < 0.02 || Math.abs(x - b.x) > 0.36 || y < -SITS - 0.3 || z > b.top - 0.2) continue;
      const d = body(b, x, y, z);
      if (d >= found.far) continue;
      const h = 0.003;
      const [gx, gy, gz] = [body(b, x + h, y, z) - d, body(b, x, y + h, z) - d, body(b, x, y, z + h) - d];
      const g = Math.hypot(gx, gy, gz) || 1;
      put(d, gx / g, gy / g, gz / g, 0.85, k);
    }
    return found.far < within;
  }
}

/**
 * How far it is to somebody: shoulders that slope, and what is under them. Their head is not in the way. So whatever is
 * laid over them slips down to their shoulders and lies round them there, and never over the face of somebody one is
 * talking with.
 */
function body(b: Body, x: number, y: number, z: number): number {
  const [px, py] = [x - b.x, y + SITS];
  const k = 0.5 + 0.5 * b.here;
  const thin = (1 - b.here) * 0.05;
  const ax = Math.abs(px);
  const at = b.top - b.sh;
  const slope = line(ax, py, z, 0.08, at - 0.02, 0.2 * k, at - 0.06) - 0.06;
  const arm = line(ax, py, z, 0.205 * k, at - 0.08, 0.23 * k, at - 0.36) - 0.055;
  // the chest: wide, and not so deep
  const [cx, cy, cz] = [Math.max(ax - 0.1 * k, 0), Math.max(Math.abs(py) - 0.015, 0), Math.max(Math.abs(z - at + 0.31) - 0.2, 0)];
  const chest = Math.hypot(cx, cy, cz) - 0.09;
  return blend(slope, blend(chest, arm, 0.04), 0.05) + thin;
}
const line = (x: number, y: number, z: number, x0: number, z0: number, x1: number, z1: number) => {
  const [dx, dz] = [x1 - x0, z1 - z0];
  const t = Math.min(1, Math.max(0, ((x - x0) * dx + (z - z0) * dz) / (dx * dx + dz * dz)));
  return Math.hypot(x - x0 - dx * t, y, z - z0 - dz * t);
};
const blend = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

/** One step of the picture of the sofa from the side, in metres. */
const SIDE = 0.005;
/** How far each place beside an outline is from it, below 0 inside. */
function fromSide(line: [number, number][]): { n: [number, number]; far: Float32Array } {
  const n: [number, number] = [200, 206];
  const far = new Float32Array(n[0] * n[1]);
  for (let j = 0, k = 0; j < n[1]; j++)
    for (let i = 0; i < n[0]; i++, k++) {
      const [x, y] = [i * SIDE, j * SIDE];
      let least = Infinity;
      let inside = false;
      for (let e = 0; e < line.length; e++) {
        const [ax, ay] = line[e]!;
        const [bx, by] = line[(e + 1) % line.length]!;
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        // (the floor is not one of its sides)
        if (ay || by) least = Math.min(least, Math.hypot(x - ax - dx * t, y - ay - dy * t));
        if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
      }
      far[k] = inside ? -least : least;
    }
  return { n, far };
}

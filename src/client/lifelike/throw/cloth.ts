// The cloth itself: a weave of points that do not let go of each other, that fall, lie on things and on each other, and
// come to rest. (Position-based, in many small steps: Macklin and others, "Small steps in physics simulation", 2019.)
// Pure numbers: it runs in a worker, and in the tests.
import { alongAt, CELL_T, CELL_X, CELL_Y, NX, NY, POINTS, TASSEL } from "../../../shared/throw";
import { inSight } from "./hand";
import { CHIN, found, SITS, World, type Body } from "./world";

/** So many small steps to one of `on()`, which is a sixtieth of a second. */
const STEPS = 8;
export const TICK = 1 / 60;
/** How thick it is: how far it keeps from what it lies on, and one layer of it from another. */
const LIES = 0.0045;
const LAYER = 0.0125;
/** Faster than this nothing here moves, in metres a second. */
const FASTEST = 5;

/** Two points that belong together, and how much they give (against how strongly they are pulled back; 0 is a thread). */
interface Ties {
  a: Uint16Array;
  b: Uint16Array;
  rest: Float32Array;
  give: number;
  /** they mind being pushed together, but not being pulled apart: that is how a fold keeps some roundness */
  only?: "push";
}

export class Cloth {
  readonly at = new Float32Array(POINTS * 3);
  private was = new Float32Array(POINTS * 3);
  private speed = new Float32Array(POINTS * 3);
  /** how easily each point is moved: a tassel weighs less, and what is held does not move at all */
  private light = new Float32Array(POINTS).fill(1);
  private ties: Ties[] = [];
  private pairs = new Uint16Array(400_000);
  private many = 0;
  private held: { points: Int32Array; off: Float32Array; at: [number, number, number]; to: [number, number, number]; since: number } | null = null;
  /** on its way over the back of the sofa: from where, to where, and how far it is (0 to 1) */
  private laying: { from: Float32Array; to: Float32Array; t: number; who: number; turned: boolean } | null = null;
  /** Somebody has it round their shoulders, and holds it there by its edge: who, and which of the two edges. */
  private worn: { x: number; turned: boolean } | null = null;
  /** it has been brought back into sight once since it was let go: that is not tried again and again */
  private brought = false;
  private bodiesWere: number[] = [];
  private bodyMoves = new Float32Array(8);
  /** how long nobody has touched it, in seconds */
  calm = 0;
  /** how long it has hardly moved */
  private rest = 0;
  still = true;
  size = 1;

  constructor(readonly world = new World()) {
    type Tie = [number, number, number];
    const tie = (all: Tie[], give: number, only?: "push") => {
      // (every other one first, and then those between: no tie has to wait for its neighbour, and none is always the last)
      const list = [0, 1].flatMap((turn) => all.filter(([a, b]) => (Math.floor((b - a === 1 || b - a === 2 ? a % NX : Math.floor(a / NX)) / (b - a === 2 || b - a === NX * 2 ? 2 : 1)) & 1) === turn));
      this.ties.push({ a: Uint16Array.from(list, (t) => t[0]), b: Uint16Array.from(list, (t) => t[1]), rest: Float32Array.from(list, (t) => t[2]), give, only });
    };
    const at = (i: number, j: number) => j * NX + i;
    const woven = (j: number) => j >= TASSEL && j < NY - TASSEL;
    const across: Tie[] = [];
    const along: Tie[] = [];
    const slant: Tie[] = [];
    const bend: Tie[] = [];
    const round: Tie[] = [];
    for (let j = 0; j < NY; j++)
      for (let i = 0; i < NX; i++) {
        if (woven(j)) {
          if (i < NX - 1) across.push([at(i, j), at(i + 1, j), CELL_X]);
          if (i < NX - 2) bend.push([at(i, j), at(i + 2, j), CELL_X * 2]);
          if (woven(j + 1)) {
            if (i < NX - 1) slant.push([at(i, j), at(i + 1, j + 1), Math.hypot(CELL_X, CELL_Y)], [at(i + 1, j), at(i, j + 1), Math.hypot(CELL_X, CELL_Y)]);
          }
          // (and over a longer way as well: it is thick, and lies in large soft folds rather than in small sharp ones)
          if (i < NX - 5) round.push([at(i, j), at(i + 5, j), CELL_X * 5 * 0.9]);
          if (woven(j + 5)) round.push([at(i, j), at(i, j + 5), CELL_Y * 5 * 0.9]);
          if (woven(j + 2)) bend.push([at(i, j), at(i, j + 2), CELL_Y * 2]);
        } else this.light[at(i, j)] = 2.5;
        if (j < NY - 1) along.push([at(i, j), at(i, j + 1), woven(j) && woven(j + 1) ? CELL_Y : CELL_T]);
        if (j === 0 || j === NY - 3) bend.push([at(i, j), at(i, j + 2), alongAt(j + 2) - alongAt(j)]);
      }
    // (woven cotton does not stretch, gives a good deal on the slant, and hardly minds being bent)
    tie(round, 1 / 190, "push");
    tie(bend, 1 / 1400, "push");
    tie(slant, 1 / 5200);
    tie(across, 0);
    tie(along, 0);
  }

  /** It lies like this now. */
  put(at: Float32Array) {
    this.laying = null;
    this.brought = false;
    this.letGo();
    this.at.set(at);
    // (how it is kept says nothing of who wears it, but anybody can see it)
    for (const turned of [false, true]) {
      if (this.worn || this.laying) break;
      let [x, z] = [0, 0];
      for (let j = 0; j < NY; j++) {
        const p = (turned ? POINTS - 1 - j * NX : j * NX) * 3;
        x += at[p]! / NY;
        z += at[p + 2]! / NY;
      }
      if (this.round({ x, top: z + CHIN + 0.03, sh: 0, here: 1 }, turned) > 0.03) continue;
      const who = this.world.bodies.find((b) => Math.abs(b.x - x) < 0.24);
      // (they are not here now, or cannot be seen on this screen: then it lies over the sofa until they are)
      if (who) this.wear(who, turned);
      else this.lay(x);
    }
    this.was.set(at);
    this.speed.fill(0);
    this.wake();
  }
  wake() {
    this.still = false;
    this.rest = 0;
    this.calm = 0;
  }

  /** Take hold of it at a point: that and what is round it goes along. `null` lets go. */
  hold(point: number | null, x = 0, y = 0, z = 0) {
    if (point === null) {
      if (!this.held) return;
      for (const i of this.held.points) this.light[i] = this.weight(i);
      const at = this.held.at;
      this.held = null;
      this.brought = false;
      this.wake();
      const who = this.world.bodies.findIndex((b) => b.here > 0.5 && Math.abs(b.x - at[0]) < 0.24 && at[1] > -0.62);
      if (who >= 0) this.give(who);
      else if (this.overSofa(at)) this.lay(at[0]);
      return;
    }
    this.laying = null;
    this.letGo();
    this.wake();
    if (this.held?.points[0] === point) {
      this.held.to = [x, y, z];
      return;
    }
    this.hold(null);
    const [pi, pj] = [point % NX, Math.floor(point / NX)];
    const points = [point];
    for (let j = Math.max(0, pj - 2); j <= Math.min(NY - 1, pj + 2); j++)
      for (let i = Math.max(0, pi - 2); i <= Math.min(NX - 1, pi + 2); i++) if (j * NX + i !== point && (i - pi) ** 2 + (j - pj) ** 2 < 5) points.push(j * NX + i);
    const p = this.at;
    const from: [number, number, number] = [p[point * 3]!, p[point * 3 + 1]!, p[point * 3 + 2]!];
    const off = new Float32Array(points.length * 3);
    points.forEach((i, k) => {
      for (let c = 0; c < 3; c++) off[k * 3 + c] = p[i * 3 + c]! - from[c]!;
      this.light[i] = 0;
    });
    this.held = { points: Int32Array.from(points), off, at: from, to: [x, y, z], since: 0 };
  }
  /**
   * It was let go over the sofa, with nearly all of it on one side of its back: left to itself it would slide down behind
   * it, or onto the seat, where the table hides it.
   */
  private overSofa([x, y, z]: [number, number, number]): boolean {
    if (y < -0.42 || z < 0.98 || this.world.bodies.some((b) => Math.abs(b.x - x) < 0.3)) return false;
    let behind = 0;
    for (let k = 0; k < this.at.length; k += 3) if (this.at[k + 1]! > -0.16 && this.at[k + 2]! < 0.93) behind++;
    return behind < POINTS * 0.2 || behind > POINTS * 0.5;
  }
  /** Put it round somebody's shoulders. They hold on to it by themselves, for as long as they sit there. */
  give(who: number) {
    this.bring(round(this.world.bodies[who]!, this.size));
    this.laying!.who = who;
  }
  /** Throw it over the back of the sofa, as one does: a third of it goes down behind, and it lies there by itself. */
  lay(x: number) {
    this.letGo();
    this.bring(dropped("sofa", Math.max(-0.92, Math.min(0.92, x)), 0.2, 0, this.size));
  }
  /** it is on its way over something, all by itself */
  get flies() {
    return !!this.laying;
  }
  /** How far the edge of it is from where this person would hold it, on the whole, in metres. */
  private round(b: Body, turned: boolean): number {
    const edge = collar(b);
    let sum = 0;
    for (let j = 0; j < NY; j++) {
      const p = (turned ? POINTS - 1 - j * NX : j * NX) * 3;
      sum += Math.hypot(this.at[p]! - edge[j * 3]!, this.at[p + 1]! - edge[j * 3 + 1]!, this.at[p + 2]! - edge[j * 3 + 2]!);
    }
    return sum / NY;
  }
  private wear(b: Body, turned: boolean) {
    this.worn = { x: b.x, turned };
    for (let j = 0; j < NY; j++) this.light[turned ? POINTS - 1 - j * NX : j * NX] = 0;
  }
  private letGo() {
    if (!this.worn) return;
    this.worn = null;
    for (let i = 0; i < POINTS; i++) this.light[i] = this.weight(i);
    for (const i of this.held?.points ?? []) this.light[i] = 0;
  }
  /** Whoever wears it takes the edge of it along; and when they get up it slips off them. */
  private along() {
    const w = this.worn;
    if (!w) return;
    const b = this.world.bodies.find((b) => Math.abs(b.x - w.x) < 0.2);
    if (!b) return this.letGo();
    w.x = b.x;
    const edge = collar(b);
    for (let j = 0; j < NY; j++) {
      const p = (w.turned ? POINTS - 1 - j * NX : j * NX) * 3;
      for (let c = 0; c < 3; c++) {
        const go = (edge[j * 3 + c]! - this.at[p + c]!) * 0.02;
        this.was[p + c] = this.at[p + c]!;
        this.at[p + c]! += Math.max(-0.003, Math.min(0.003, go));
      }
    }
  }
  private bring(to: Float32Array) {
    const { at } = this;
    // (whichever end of it is nearer goes behind)
    const turned = new Float32Array(to.length);
    for (let i = 0; i < POINTS; i++) turned.set(to.subarray(i * 3, i * 3 + 3), (POINTS - 1 - i) * 3);
    const way = (b: Float32Array) => b.reduce((sum, v, k) => sum + (v - at[k]!) ** 2, 0);
    const turn = way(turned) < way(to);
    this.laying = { from: at.slice(), to: turn ? turned : to, t: 0, who: -1, turned: turn };
    this.wake();
  }
  private throwOver(o: NonNullable<Cloth["laying"]>) {
    const { at, was, speed } = this;
    o.t = Math.min(1, o.t + TICK / 0.62);
    was.set(at);
    const who = this.world.bodies[o.who];
    for (let k = 0; k < at.length; k += 3) {
      const behind = !who && o.to[k + 1]! > -0.17;
      // (what goes over goes first, and high enough)
      const t = Math.min(1, Math.max(0, behind ? o.t / 0.85 : (o.t - 0.15) / 0.85));
      const e = t * t * (3 - 2 * t);
      const [a, b, c] = [(1 - e) ** 2, 2 * e * (1 - e), e * e];
      const midY = behind ? -0.24 : (o.from[k + 1]! + o.to[k + 1]!) / 2;
      const midZ = behind ? 1.32 : Math.max(o.from[k + 2]!, o.to[k + 2]!) + (who ? 0 : 0.12);
      at[k] = o.from[k]! * (a + b / 2) + o.to[k]! * (c + b / 2);
      at[k + 1] = o.from[k + 1]! * a + midY * b + o.to[k + 1]! * c;
      at[k + 2] = o.from[k + 2]! * a + midZ * b + o.to[k + 2]! * c;
      for (let r = 0; r < 3; r++) speed[k + r] = ((at[k + r]! - was[k + r]!) / TICK) * 0.2;
    }
    was.set(at);
    this.good.fill(0);
    if (o.t < 1) return;
    this.laying = null;
    if (who) this.wear(who, o.turned);
  }
  private weight(i: number) {
    const j = Math.floor(i / NX);
    return j < TASSEL || j >= NY - TASSEL ? 2.5 : 1;
  }

  /** Move all of it a little, as when it is pushed along with a key. */
  shove(dx: number, dy: number, dz: number) {
    for (let i = 0; i < this.at.length; i += 3) {
      this.at[i]! += dx;
      this.at[i + 1]! += dy;
      this.at[i + 2]! += dz;
    }
    this.was.set(this.at);
    this.wake();
  }

  /** A sixtieth of a second goes by. */
  on() {
    const h = TICK / STEPS;
    const { at, was, speed, light, held } = this;
    this.calm += TICK;
    if (held) this.calm = 0;
    if (this.laying) {
      this.calm = 0;
      return this.throwOver(this.laying);
    }
    this.follow();
    this.close();
    // (air, and the threads rubbing on each other: soft while it is moved, and more and more when it has been let go)
    const slow = Math.exp(-h * (held ? 2.2 : 1.6 + Math.max(0, this.calm - 0.9) ** 2 * 7));
    for (let s = 0; s < STEPS; s++) {
      if (held) this.carry(held, h);
      this.along();
      for (let i = 0, k = 0; i < POINTS; i++, k += 3) {
        if (light[i] === 0) continue;
        const vx = speed[k]! * slow;
        const vy = speed[k + 1]! * slow;
        const vz = (speed[k + 2]! - 9.8 * h) * slow;
        was[k] = at[k]!;
        was[k + 1] = at[k + 1]!;
        was[k + 2] = at[k + 2]!;
        at[k]! += vx * h;
        at[k + 1]! += vy * h;
        at[k + 2]! += vz * h;
      }
      // (what gives need not be asked in every step)
      for (const t of this.ties) if (t.give === 0) this.pull(t, h);
      else if (s % 2 === 0) this.pull(t, h * 2);
      if (s % 2) this.layers();
      this.lie(s);
      for (let i = 0, k = 0; i < POINTS; i++, k += 3) {
        if (light[i] === 0) continue;
        let vx = (at[k]! - was[k]!) / h;
        let vy = (at[k + 1]! - was[k + 1]!) / h;
        let vz = (at[k + 2]! - was[k + 2]!) / h;
        const v = vx * vx + vy * vy + vz * vz;
        if (v > FASTEST * FASTEST) {
          const m = FASTEST / Math.sqrt(v);
          vx *= m;
          vy *= m;
          vz *= m;
        }
        speed[k] = vx;
        speed[k + 1] = vy;
        speed[k + 2] = vz;
      }
    }
    let most = 0;
    let sum = 0;
    for (let k = 0; k < speed.length; k += 3) {
      const v = speed[k]! ** 2 + speed[k + 1]! ** 2 + speed[k + 2]! ** 2;
      sum += v;
      if (v > most) most = v;
    }
    this.rest = !held && Math.sqrt(sum / POINTS) < 0.016 && most < 0.08 ? this.rest + TICK : 0;
    if (this.rest > 0.2 || this.calm > 3.8) {
      // it is no use to anybody down behind the table
      if (!this.brought && !this.worn && inSight(at) < 0.1) {
        this.brought = true;
        let x = 0;
        for (let k = 0; k < at.length; k += 3) x += at[k]! / POINTS;
        return this.lay(x);
      }
      this.still = true;
      speed.fill(0);
    }
  }

  /** Whoever it lies on may move along the sofa, and takes it with them. */
  private follow() {
    const xs = this.world.bodies.map((b) => b.x);
    this.bodyMoves.fill(0);
    if (xs.length === this.bodiesWere.length) xs.forEach((x, k) => (this.bodyMoves[k] = Math.max(-0.05, Math.min(0.05, x - this.bodiesWere[k]!)) / STEPS));
    this.bodiesWere = xs;
  }

  private carry(o: NonNullable<Cloth["held"]>, h: number) {
    o.since += h;
    // (a hand is quick, but it has a weight on it)
    const [dx, dy, dz] = [o.to[0] - o.at[0], o.to[1] - o.at[1], o.to[2] - o.at[2]];
    const d = Math.hypot(dx, dy, dz);
    const go = Math.min(d * (1 - Math.exp(-h / 0.035)), 3.2 * h);
    if (d > 1e-6) {
      o.at[0] += (dx / d) * go;
      o.at[1] += (dy / d) * go;
      o.at[2] += (dz / d) * go;
    }
    // what is taken between the fingers is drawn together
    const k = 0.45 + 0.55 * Math.exp(-o.since / 0.16);
    o.points.forEach((i, n) => {
      const c = i * 3;
      this.was[c] = this.at[c]!;
      this.was[c + 1] = this.at[c + 1]!;
      this.was[c + 2] = this.at[c + 2]!;
      this.at[c] = o.at[0] + o.off[n * 3]! * k;
      this.at[c + 1] = o.at[1] + o.off[n * 3 + 1]! * k;
      this.at[c + 2] = o.at[2] + o.off[n * 3 + 2]! * k;
    });
  }

  private pull(t: Ties, h: number) {
    const { a, b, rest } = t;
    const { at, light, size } = this;
    const soft = t.give / (h * h);
    const push = t.only === "push";
    for (let n = 0; n < a.length; n++) {
      const i = a[n]!;
      const j = b[n]!;
      const wi = light[i]!;
      const wj = light[j]!;
      const w = wi + wj;
      const p = i * 3;
      const q = j * 3;
      const dx = at[p]! - at[q]!;
      const dy = at[p + 1]! - at[q + 1]!;
      const dz = at[p + 2]! - at[q + 2]!;
      const d2 = dx * dx + dy * dy + dz * dz;
      const r = rest[n]! * size;
      if (w === 0 || d2 < 1e-18 || (push && d2 > r * r)) continue;
      const m = (r / Math.sqrt(d2) - 1) / (w + soft);
      const mi = m * wi;
      const mj = m * wj;
      at[p] = at[p]! + dx * mi;
      at[p + 1] = at[p + 1]! + dy * mi;
      at[p + 2] = at[p + 2]! + dz * mi;
      at[q] = at[q]! - dx * mj;
      at[q + 1] = at[q + 1]! - dy * mj;
      at[q + 2] = at[q + 2]! - dz * mj;
    }
  }

  private heads = new Int32Array(1 << 15);
  private next = new Int32Array(POINTS);
  /** Which points of it are near each other without being neighbours: looked for once a sixtieth of a second. */
  private close() {
    const { at, heads, next, pairs } = this;
    const wide = LAYER + 0.007;
    const mask = heads.length - 1;
    const cell = (x: number, y: number, z: number) => (Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)) & mask;
    heads.fill(-1);
    let n = 0;
    for (let i = 0, k = 0; i < POINTS; i++, k += 3) {
      const [x, y, z] = [Math.floor(at[k]! / wide), Math.floor(at[k + 1]! / wide), Math.floor(at[k + 2]! / wide)];
      // against those that are in already: each pair is found once
      for (let c = 0; c < 27; c++) {
        const g = cell(x + (c % 3) - 1, y + (Math.floor(c / 3) % 3) - 1, z + Math.floor(c / 9) - 1);
        for (let j = heads[g]!; j >= 0; j = next[j]!) {
          const q = j * 3;
          const dx = at[k]! - at[q]!;
          const dy = at[k + 1]! - at[q + 1]!;
          const dz = at[k + 2]! - at[q + 2]!;
          if (dx * dx + dy * dy + dz * dz > wide * wide || n + 2 > pairs.length) continue;
          if (i - j < NX + 2 && Math.abs((i % NX) - (j % NX)) < 2) continue;
          pairs[n++] = i;
          pairs[n++] = j;
        }
      }
      const g = cell(x, y, z);
      next[i] = heads[g]!;
      heads[g] = i;
    }
    this.many = n;
  }

  /** One layer lies on the other. */
  private layers() {
    const { at, was, light, pairs, many } = this;
    for (let n = 0; n < many; n += 2) {
      const [i, j] = [pairs[n]!, pairs[n + 1]!];
      const [p, q] = [i * 3, j * 3];
      const [dx, dy, dz] = [at[p]! - at[q]!, at[p + 1]! - at[q + 1]!, at[p + 2]! - at[q + 2]!];
      const d2 = dx * dx + dy * dy + dz * dz;
      const w = light[i]! + light[j]!;
      if (d2 >= LAYER * LAYER || d2 < 1e-12 || w === 0) continue;
      const d = Math.sqrt(d2);
      const m = ((LAYER - d) / d / w) * 0.5;
      const [wi, wj] = [light[i]! / w, light[j]! / w];
      // and they rub: what slides past is taken along a little
      const f = 0.22;
      const [rx, ry, rz] = [at[p]! - was[p]! - at[q]! + was[q]!, at[p + 1]! - was[p + 1]! - at[q + 1]! + was[q + 1]!, at[p + 2]! - was[p + 2]! - at[q + 2]! + was[q + 2]!];
      const [mx, my, mz] = [dx * m * w, dy * m * w, dz * m * w];
      at[p]! += (mx - rx * f) * wi;
      at[p + 1]! += (my - ry * f) * wi;
      at[p + 2]! += (mz - rz * f) * wi;
      at[q]! -= (mx - rx * f) * wj;
      at[q + 1]! -= (my - ry * f) * wj;
      at[q + 2]! -= (mz - rz * f) * wj;
    }
  }

  /**
   * What each point is near to, as a small flat piece of it: which way is out, how far along that its surface is, how it
   * holds, and whose it is; and how far the point may still move before that has to be asked again.
   */
  private flat = new Float32Array(POINTS * 6);
  private good = new Float32Array(POINTS);
  /** It lies on what is there, and holds on to it. */
  private lie(step: number) {
    const { at, was, light, world, flat, good, bodyMoves } = this;
    // (things and people move once a sixtieth of a second: then all is asked again, if anything did)
    if (step === 0 && world.moved) {
      good.fill(0);
      world.moved = false;
    }
    for (let i = 0, k = 0; i < POINTS; i++, k += 3) {
      if (light[i] === 0) continue;
      let x = at[k]!;
      let y = at[k + 1]!;
      let z = at[k + 2]!;
      const mx = x - was[k]!;
      const my = y - was[k + 1]!;
      const mz = z - was[k + 2]!;
      const f = i * 6;
      if ((good[i] = good[i]! - Math.abs(mx) - Math.abs(my) - Math.abs(mz)) <= 0) {
        if (world.at(x, y, z, 0.03)) {
          flat[f] = found.x;
          flat[f + 1] = found.y;
          flat[f + 2] = found.z;
          flat[f + 3] = found.x * x + found.y * y + found.z * z - found.far + LIES;
          flat[f + 4] = found.grip;
          flat[f + 5] = found.whose;
          good[i] = Math.max(0.0035, (found.far - LIES) * 0.7);
        } else {
          flat[f] = flat[f + 1] = flat[f + 2] = flat[f + 4] = 0;
          flat[f + 3] = -1;
          good[i] = 0.02;
        }
      }
      const nx = flat[f]!;
      const ny = flat[f + 1]!;
      const nz = flat[f + 2]!;
      const deep = flat[f + 3]! - nx * x - ny * y - nz * z;
      if (deep <= 0) continue;
      // (what is suddenly deep inside something comes out of it over a few steps, and is not shot out)
      const out = Math.min(deep, 0.006);
      x += nx * out;
      y += ny * out;
      z += nz * out;
      let tx = x - was[k]!;
      let ty = y - was[k + 1]!;
      let tz = z - was[k + 2]!;
      const whose = flat[f + 5]!;
      if (whose >= 0) tx -= bodyMoves[whose]!;
      const n = tx * nx + ty * ny + tz * nz;
      tx -= nx * n;
      ty -= ny * n;
      tz -= nz * n;
      const t = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const hold = t < 1e-9 ? 0 : Math.min(1, (flat[f + 4]! * out + 1.5e-6) / t);
      at[k] = x - tx * hold;
      at[k + 1] = y - ty * hold;
      at[k + 2] = z - tz * hold;
    }
  }
}

/** Where somebody holds the edge of it: round the back of their neck and down on both sides to the front, open under the chin. */
function collar(b: Body): Float32Array {
  const at = new Float32Array(NY * 3);
  for (let j = 0; j < NY; j++) ring(b, alongAt(j) / alongAt(NY - 1), 0, at, j * 3);
  return at;
}
/** A place of it when it is worn: `s` from one end of the edge to the other (-1 to 1), `t` how far down from the edge, in metres. */
function ring(b: Body, s: number, t: number, at: Float32Array, k: number) {
  const neck = b.top - CHIN - 0.03;
  const edge = Math.min(b.top - b.sh + 0.01, neck - 0.05);
  const slope = Math.min(1, t / 0.17);
  const fall = Math.max(0, t - 0.17);
  const down = Math.min(fall, edge - 0.55);
  // (what is longer than they are high lies round them on the seat, where the table is before it)
  const lies = fall - down;
  const a = s * (Math.PI - 0.42 - 0.12 * slope);
  const fold = Math.cos(a * 13 + 0.7 * Math.sin(a * 3)) * (0.006 + 0.012 * slope);
  const wide = 0.1 + 0.155 * slope + 0.05 * Math.min(1, down / 0.2) + lies * 0.35 + fold;
  const deep = 0.075 + 0.05 * slope + 0.035 * Math.min(1, down / 0.2) + lies * 0.2 + fold;
  at[k] = b.x + Math.sin(a) * wide;
  at[k + 1] = Math.min(-0.2, -SITS - 0.035 + Math.cos(a) * deep);
  at[k + 2] = neck + (edge - neck) * slope * slope * (1.6 - 0.6 * slope) - down + 0.02 * Math.sin(a * 5) * Math.min(1, lies);
}
/** All of it round somebody's shoulders, before it falls into place. */
function round(b: Body, size: number): Float32Array {
  const at = new Float32Array(POINTS * 3);
  for (let j = 0, k = 0; j < NY; j++) for (let i = 0; i < NX; i++, k += 3) ring(b, alongAt(j) / alongAt(NY - 1), i * CELL_X * size, at, k);
  return at;
}

/**
 * How it is before it falls: thrown over the back of the sofa in loose folds, a little askew; let go above the table; or
 * hanging from a hand at its middle.
 */
export function dropped(on: "sofa" | "table" | "hand", u: number, v: number, z = 0, size = 1): Float32Array {
  const at = new Float32Array(POINTS * 3);
  for (let j = 0, k = 0; j < NY; j++)
    for (let i = 0; i < NX; i++, k += 3) {
      const [a, b] = [((i / (NX - 1)) * 2 - 1) * 0.65 * size, alongAt(j) * size];
      let p: [number, number, number];
      if (on === "sofa") {
        // gathered to well under half of its width, in folds that are deeper at one side than at the other
        const w = a / size / 0.65;
        const fold = 9.4 * w + 0.9 * Math.sin(w * 2.1 + 0.6) + b * 0.5;
        const deep = 0.052 + 0.02 * Math.sin(w * 3.1 + 1);
        // a third of it goes down behind, and the rest down the front and over the seat
        const s = b - 0.42 + 0.07 * w;
        const x = u + a * 0.4 * (1 + 0.16 * Math.max(0, -s)) + 0.05 * s;
        if (s > 0) p = [x, -0.17 + Math.min(s, 0.03) * 0.5 + deep * 0.35 * Math.cos(fold), 0.97 - s * 0.95 + deep * 0.3];
        else if (s > -0.42) p = [x, -0.17 + s * 0.35 - deep * 0.8 * (1 + Math.cos(fold)), 0.975 + s * 0.8 + deep * 0.6 * (1 + Math.cos(fold))];
        else p = [x, -0.317 + (s + 0.42) * 0.42 - deep * 0.5 * (1 + Math.cos(fold)), 0.65 + deep * (1 + Math.cos(fold)) + 0.02 * Math.sin(b * 9)];
      } else if (on === "table") {
        // carelessly: turned a little, drawn together, and with a wave in it
        const [c, s] = [Math.cos(1.25), Math.sin(1.25)];
        const [x, y] = [a * 0.62 + 0.03 * Math.sin(b * 11), b * 0.5];
        p = [u + x * c - y * s, -v + (x * s + y * c) * 0.55, 0.86 + 0.07 * Math.sin(a * 13 + b * 5) + 0.05 * Math.sin(b * 12 - a * 4)];
      } else {
        const r = Math.hypot(a, b);
        const t = Math.atan2(b, a);
        const wide = 0.02 + r * (0.16 + 0.07 * Math.sin(t * 6 + 0.7) + 0.04 * Math.sin(t * 11));
        p = [u + Math.cos(t) * wide, -v + Math.sin(t) * wide * 0.6, z - r * 0.96];
      }
      // (what hangs down onto the table lies there in a heap at first)
      if (p[1] < -0.49 && p[2] < 0.75) p[2] = 0.75 + (0.75 - p[2]) * 0.12;
      at[k] = Math.max(-1.28, Math.min(1.28, p[0]));
      at[k + 1] = Math.max(-1.4, Math.min(-0.012, p[1]));
      at[k + 2] = Math.max(0.02, p[2]);
    }
  return at;
}
export { SITS };

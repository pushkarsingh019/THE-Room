// Keeps the marigold blanket in step with the room. How it falls is worked out in a thread of its own (worker.ts), here
// and on the other screen alike; and once it lies still, whoever moved it says how it lies, so that both have it the same
// and it lies like that tomorrow.
import { EYE_D, EYE_Y, EYE_Z, UNITS } from "../../../shared/camera";
import type { Obj, Op } from "../../../shared/doc";
import { modelOf, PIECES, within, type PieceProps } from "../../../shared/pieces";
import { middleOf, NX, NY, POINTS, readShape, writeShape, type Hold } from "../../../shared/throw";
import { change, get } from "../../store";
import { eyeAt, meets, standing, type V3 } from "../pieces/place";
import { reach } from "./hand";
import type { Told, Says } from "./worker";
import { heights, SITS, solid, World, type Body, type Thing } from "./world";

const still = matchMedia("(prefers-reduced-motion: reduce)");
/** How long it takes to get to where the other one says it lies, in seconds. */
const GLIDE = 0.45;
/** Somebody who has not been heard of for this long has let go of it. */
const GONE = 9000;

/** The mesh of it, for finding out what is under a finger. */
const INDEX = (() => {
  const list: number[] = [];
  for (let j = 0; j + 1 < NY; j++) for (let i = 0; i + 1 < NX; i++) list.push(j * NX + i, j * NX + i + 1, (j + 1) * NX + i, j * NX + i + 1, (j + 1) * NX + i + 1, (j + 1) * NX + i);
  return Uint16Array.from(list);
})();
const MIDDLE = Math.floor(NY / 2) * NX + Math.floor(NX / 2);

const placed = (p: PieceProps) => JSON.stringify([p.on, p.u, p.v]);
type Throw = Obj & { props: PieceProps };
export const isThrow = (p: { kind?: unknown }) => !!PIECES[p.kind as string]?.falls;

interface Shapes {
  meshes: { at: Float32Array; index: ArrayLike<number>; part: { part: string; pivot: [number, number, number] } }[];
  head: { low: V3; high: V3 };
}

class Keep {
  id: string | null = null;
  at: Float32Array | null = null;
  open: Float32Array | null = null;
  size = 1;
  /** told when there is something new to paint */
  wake: () => void = () => {};
  private worker: Worker | null = null;
  private world = new World();
  private run = 0;
  /** the shape it has, or is getting, as the room has it; and where it was dropped, when it has none */
  private shape: string | undefined;
  private fell = "";
  private glide: { from: Float32Array; to: Float32Array; t: number } | null = null;
  private things = "";
  private bodies = "";
  private asleep = true;
  /** how many sit there */
  private sat = 0;
  /** I have hold of it: which point, where, and what is to be done to take that back */
  private mine: { point: number; to: V3; undo: Op[] | null; beat: number; at: number; createdId?: string; start?: { x: number; y: number; from: V3 }; far: number } | null = null;
  /** once it is still I say how it lies. With what undoes it, unless that has been said already */
  private says: { undo: Op[] | null; createdId?: string } | null = null;
  /** it was made another size and has not come to rest since: how it lies then has to be said by somebody */
  private unsaid = false;
  private theirs = "";
  private heard = 0;
  private later = 0;
  private calm: boolean | null = null;

  private tell(m: Told, give: Transferable[] = []) {
    this.worker ??= this.start();
    this.worker.postMessage(m, give);
  }
  private start() {
    const w = new Worker(`/cloth.js?v=${get().build ?? ""}`, { type: "module" });
    w.onmessage = ({ data }: MessageEvent<Says>) => this.said(data);
    w.onerror = (e) => console.warn("the blanket cannot fall", e.message);
    return w;
  }
  private said(d: Says) {
    if (d.run !== this.run) return;
    if (!this.glide) this.at = d.at;
    if (d.open) this.open = d.open;
    this.asleep = d.still;
    if (d.still) this.rested();
    this.wake();
  }

  /** It is asked for every time the room is painted: where everything is, and whether it is still on its way. */
  on(o: Throw | null, others: { id: string; props: PieceProps }[], people: Body[], shapeOf: (kind: string) => Shapes | null, dt: number): boolean {
    if (!o) {
      if (this.id) this.forget();
      return false;
    }
    if (this.calm !== still.matches) this.tell({ do: "calm", calm: (this.calm = still.matches) });
    const first = o.id !== this.id;
    if (first) this.forget();
    this.id = o.id;
    this.surroundings(others, people, shapeOf, first);
    const p = o.props;

    // ---- how it lies
    if (p.shape && p.shape !== this.shape) {
      this.shape = p.shape;
      this.unsaid = false;
      this.size = p.size;
      this.fell = "";
      if (!this.mine) this.lie(readShape(p.shape), p.size);
    } else if (!p.shape && !this.mine) {
      const at = placed(p);
      if (at !== this.fell || first) {
        this.fell = at;
        this.shape = undefined;
        this.glide = null;
        this.size = p.size;
        this.asleep = false;
        const h = p.hold;
        this.tell({ do: "drop", run: ++this.run, on: h ? "hand" : p.on === "sofa" ? "sofa" : "table", u: h ? h[1] : p.u, v: h ? -h[2] : p.v, z: h ? h[3] : 0, size: p.size });
      }
    }
    if (p.size !== this.size) {
      this.size = p.size;
      this.asleep = false;
      this.unsaid = true;
      this.tell({ do: "size", size: p.size });
    }

    // ---- in the other one's hand
    const t = performance.now();
    if (!this.mine) {
      const key = p.hold ? p.hold.join() : "";
      if (key !== this.theirs) {
        this.theirs = key;
        this.heard = t;
        if (p.hold) this.glide = null;
        this.asleep = false;
        this.tell({ do: "hold", at: p.hold ? [p.hold[0], p.hold[1], p.hold[2], p.hold[3]] : null });
      } else if (key && t - this.heard > GONE) {
        this.heard = Infinity;
        this.tell({ do: "hold", at: null });
      }
    } else if (t - this.mine.at > 3000) this.holdOn(); // (still here)

    if (this.glide) {
      const g = this.glide;
      g.t = Math.min(1, g.t + (this.calm ? 1 : dt / GLIDE));
      const k = g.t * g.t * (3 - 2 * g.t);
      const at = new Float32Array(g.to.length);
      for (let i = 0; i < at.length; i++) at[i] = g.from[i]! + (g.to[i]! - g.from[i]!) * k;
      this.at = at;
      if (g.t === 1) {
        this.glide = null;
        this.at = g.to;
      }
      return true;
    }
    return false;
  }

  /** It is to lie like this: it goes there from how it lay. */
  private lie(to: Float32Array, size: number) {
    this.size = size;
    if (this.at) this.glide = { from: this.at, to, t: 0 };
    else this.at = to;
    this.asleep = false;
    // (somebody may sit where it lies now, or something may stand there: then it gives way)
    this.tell({ do: "put", run: ++this.run, at: to.slice(), size, wake: this.world.bodies.length > 0 });
  }

  private surroundings(others: { id: string; props: PieceProps }[], people: Body[], shapeOf: (kind: string) => Shapes | null, first: boolean) {
    const there = others.filter((o) => {
      if (o.props.on === "wall" && o.props.v > 1.6) return false;
      if (this.world.solids.has(modelOf(o.props))) return true;
      const s = shapeOf(modelOf(o.props));
      if (!s) return false;
      const h = heights(s.meshes, s.head.low, s.head.high);
      this.world.solids.set(modelOf(o.props), solid(h));
      this.tell({ do: "solid", kind: modelOf(o.props), heights: h });
      return true;
    });
    const things = JSON.stringify(there.map((o) => [o.id, modelOf(o.props), o.props.on, o.props.u, o.props.v, o.props.size, o.props.turn]));
    const bodies = JSON.stringify(people);
    if (things === this.things && bodies === this.bodies && !first) return;
    const moved = things !== this.things;
    const another = people.length !== this.sat;
    this.things = things;
    this.bodies = bodies;
    this.sat = people.length;
    // (it lies on where it lies, whatever happens elsewhere in the room)
    const [low, high] = [[9, 9, 9], [-9, -9, -9]];
    if (this.at) for (let i = 0; i < this.at.length; i++) [low[i % 3], high[i % 3]] = [Math.min(low[i % 3]!, this.at[i]!), Math.max(high[i % 3]!, this.at[i]!)];
    const was = this.world.touching(low, high);
    this.world.setThings(there.map((o): Thing => ({ id: o.id, kind: modelOf(o.props), stand: standing(o.props, o.id), under: o.props.on === "table" })));
    this.world.setBodies(people);
    const wake = !first && !!this.at && this.world.touching(low, high) !== was;
    // (how it lies on a thing is kept; how it lies on somebody only for as long as they sit there)
    if (wake && moved && !people.length) this.unsaid = true;
    if (wake) this.asleep = false;
    this.tell({ do: "world", things: this.world.things, bodies: people, wake });
    // Somebody has sat down or got up: it goes from how it was left, so that what was round their shoulders is again
    // when they come back.
    if (another && !first && this.shape && this.at && !this.mine && !this.says && !this.theirs) this.lie(readShape(this.shape), this.size);
  }

  private forget() {
    this.id = this.at = this.open = this.glide = this.mine = this.says = null;
    this.shape = undefined;
    this.unsaid = false;
    this.fell = this.theirs = this.things = "";
    this.run++;
    clearTimeout(this.later);
  }

  // ---------------------------------------------------------------- how it lies now, for both
  private rested() {
    clearTimeout(this.later);
    if (this.mine || !this.at || !this.id) return;
    if (this.says) return this.publish();
    // Nobody here did this. Somebody asked for it in words, or whoever let go of it has gone: one of the two says it then.
    if ((!this.shape || this.unsaid) && !this.theirs) this.later = window.setTimeout(() => this.asleep && (!this.shape || this.unsaid) && !this.mine && this.publish(), get().me === "a" ? 1200 : 3000);
  }
  private publish() {
    const [id, at] = [this.id, this.at];
    const says = this.says;
    this.says = null;
    this.unsaid = false;
    const o = id ? get().doc?.objects[id] : null;
    if (!id || !at || !o || o.boxed) return;
    const shape = writeShape(at);
    this.shape = shape;
    const [x, y] = middleOf(at);
    const on = -y > 0.5 ? "table" : "sofa";
    // (where it was asked for in words stays as it was said, so that it can still be taken back)
    change([{ op: "patch", id, props: says ? { ...within({ on, u: x, v: -y }), shape } : { shape } }], says?.undo ? { undo: says.undo, ...(says.createdId ? { createdId: says.createdId } : {}) } : {});
  }
  /** What brings it back to how it is now. */
  private back(): Op[] | null {
    const o = this.id ? get().doc?.objects[this.id] : null;
    if (!o) return null;
    const p = o.props as PieceProps;
    return p.shape ? [{ op: "patch", id: o.id, props: { on: p.on, u: p.u, v: p.v, size: p.size, shape: p.shape } }] : null;
  }

  // ---------------------------------------------------------------- in my hand
  /** Take hold of it where it is seen at this point of the room; or, `anew`, by its middle. False when it is not there. */
  take(id: string, x: number, y: number, eye: V3, more: { undo: Op[]; made: boolean } | null = null): boolean {
    if (more || this.id !== id || !this.at) {
      // it has only just come out: it hangs from the hand
      const p = get().doc?.objects[id]?.props as PieceProps | undefined;
      if (!p) return false;
      if (this.id !== id) this.forget();
      const to = reach(this.world, x, y, eye);
      this.id = id;
      this.shape = p.shape;
      this.fell = placed(p);
      this.size = p.size;
      this.glide = null;
      this.tell({ do: "drop", run: ++this.run, on: "hand", u: to[0], v: -to[1], z: to[2], size: p.size });
      this.mine = { point: MIDDLE, to, undo: more?.undo ?? null, beat: 0, at: 0, far: 1, ...(more?.made ? { createdId: id } : {}) };
      this.holdOn();
      return true;
    }
    const wall: V3 = [(x - 800) / UNITS, 0, EYE_Z - (y - EYE_Y) / UNITS];
    const way: V3 = [wall[0] - eye[0], wall[1] - eye[1], wall[2] - eye[2]];
    const t = meets(eye, way, [-2, -2, -1], [2, 1, 3], [this.mesh]);
    // (a finger may have been a little beside it: the point that is seen nearest to it)
    let point = MIDDLE;
    let near = Infinity;
    for (let i = 0; i < POINTS; i++) {
      const [px, py, pz] = [this.at[i * 3]! - eye[0], this.at[i * 3 + 1]! - eye[1], this.at[i * 3 + 2]! - eye[2]];
      const k = t ?? (px * way[0] + py * way[1] + pz * way[2]) / (way[0] ** 2 + way[1] ** 2 + way[2] ** 2);
      const d = Math.hypot(px - way[0] * k, py - way[1] * k, pz - way[2] * k);
      if (d < near) [near, point] = [d, i];
    }
    const undo = this.says?.undo ?? this.back();
    this.says = null;
    this.glide = null;
    const from: V3 = [this.at[point * 3]!, this.at[point * 3 + 1]!, this.at[point * 3 + 2]!];
    this.mine = { point, to: from, undo, beat: 0, at: 0, far: 0, start: { x, y, from } };
    this.holdOn();
    return true;
  }
  carry(x: number, y: number, eye: V3) {
    if (!this.mine) return;
    const { start } = this.mine;
    // (once it has been carried off it stays in the hand, also back where it was)
    if (start) this.mine.far = Math.max(this.mine.far, Math.min(1, Math.max(0, (Math.hypot(x - start.x, y - start.y) - 25) / 110)));
    this.mine.to = reach(this.world, x, y, eye, this.mine.far, start?.from ?? null);
    this.holdOn();
  }
  private holdOn() {
    const m = this.mine;
    if (!m || !this.id) return;
    m.beat++;
    m.at = performance.now();
    this.asleep = false;
    this.tell({ do: "hold", at: [m.point, ...m.to] });
    const hold: Hold = [m.point, ...m.to, m.beat % 1000];
    change([{ op: "patch", id: this.id, props: { hold } }], { live: true });
  }
  /** Where a new one is held, for whoever makes it. */
  holdAt(x: number, y: number, eye: V3): Hold {
    return [MIDDLE, ...reach(this.world, x, y, eye), 0];
  }
  /** Let go of it: it falls, and lies. `away`: it was put in the box, and there is nothing more to say. */
  drop(away = false) {
    const m = this.mine;
    this.mine = null;
    if (!m) return;
    this.theirs = "";
    this.tell({ do: "hold", at: null });
    if (this.id) change([{ op: "patch", id: this.id, props: { hold: null } }]);
    if (!away) this.says = { undo: m.undo, ...(m.createdId ? { createdId: m.createdId } : {}) };
    this.asleep = false;
  }
  get held() {
    return !!this.mine;
  }

  /** Push it along a little, in metres; or make it another size (which the room has been told already). */
  shove(by: V3) {
    this.says ??= { undo: this.back() };
    this.asleep = false;
    this.tell({ do: "shove", by });
  }
  resized(undo: Op[] | null) {
    this.says ??= { undo };
  }

  get mesh() {
    return { at: this.at!, index: INDEX, part: { pivot: [0, 0, 0] } } as any;
  }
  get busy() {
    return !this.asleep;
  }
}
export const blanket = new Keep();

/** Everybody who sits at the table, as the cloth finds them: from their pictures (Seats.tsx). */
export function whoSits(): Body[] {
  return [...document.querySelectorAll<HTMLElement>(".seat.there")].flatMap((el) => {
    const [x, crown] = [Number(el.style.getPropertyValue("--at")), Number(el.dataset.crown ?? 800) + Number(el.style.getPropertyValue("--down"))];
    if (!Number.isFinite(x) || crown > 760) return [];
    const k = (EYE_D - SITS) / EYE_D / UNITS;
    // (rounded: they are never quite still, and it need not hear of that)
    const r = (v: number, step: number) => Math.round(v / step) * step;
    return [{ x: r((x - 800) * k, 0.02), top: r(EYE_Z - (crown - EYE_Y) * k, 0.03), sh: r(Math.min(0.55, Math.max(0.33, Number(el.dataset.shoulders ?? 265) * k)), 0.04), here: 1 }];
  });
}

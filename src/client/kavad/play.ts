// Opens and shuts it, and lets it be looked at from the side. Everything that moves here moves as something with weight
// does: it is pulled toward where it should be, and comes to rest. When nothing moves any more, nothing is painted.
import type { Facts } from "./facts";
import { painted, whole } from "./figure";
import type { Head, Part } from "./file";
import { KavadScene, type Figure, type Pose } from "./scene";

const calm = matchMedia("(prefers-reduced-motion: reduce)");
const small = matchMedia("(pointer: coarse)");
const D = Math.PI / 180;
/** How much of the world is seen from top to bottom, one metre off. */
const TALL = 0.56;

/** Something with weight on a spring: `pull` is how fast it goes there (per second), `ring` how much it swings past. */
class Sprung {
  v = 0;
  to: number;
  constructor(
    public at: number,
    readonly pull: number,
    readonly damp = 1,
  ) {
    this.to = at;
  }
  step(dt: number) {
    const w = this.pull;
    for (let left = dt; left > 0; left -= 1 / 240) {
      const h = Math.min(left, 1 / 240);
      this.v += (w * w * (this.to - this.at) - 2 * this.damp * w * this.v) * h;
      this.at += this.v * h;
    }
    if (this.still) this.jump(this.to);
  }
  get still() {
    return Math.abs(this.to - this.at) < 2e-4 && Math.abs(this.v) < 2e-3;
  }
  jump(to: number) {
    this.at = this.to = to;
    this.v = 0;
  }
}

/** From where it is looked at. */
export type Look = "shut" | "wide" | "near";

const picture = async (b: Blob | undefined) => {
  if (!b) return null;
  // (not createImageBitmap: a texture of one stands on its head in some browsers)
  const url = URL.createObjectURL(b);
  try {
    const i = new Image();
    i.src = url;
    await i.decode();
    return i;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
};

export const lettersReady = () => Promise.all([document.fonts.load(`800 50px "Bricolage Grotesque Variable"`), document.fonts.load(`700 50px "Caveat Variable"`)]).catch(() => null);

/** How long they move, in seconds: every picture once forward and once back. */
const longOf = (f: { n: number; fps: number }) => (2 * (f.n - 1)) / f.fps;

export class Show {
  readonly scene: KavadScene;
  private raf = 0;
  private last = 0;
  private doors = new Sprung(0, 3.1, 0.78);
  private folds = new Sprung(0, 3.4, 0.8);
  private jali = new Sprung(0, 3.6, 0.86);
  private drawer = new Sprung(0, 7, 0.85);
  private near = new Sprung(0, 2.1);
  private open_ = new Sprung(0, 2.1);
  private yaw = new Sprung(-14 * D, 2.4);
  private pitch = new Sprung(7 * D, 2.4);
  private zoom = new Sprung(1, 6);
  private fade = new Sprung(0, 5);
  /** by hand, and by where the mouse is */
  private hand = { yaw: 0, pitch: 0 };
  private lean = { x: 0, y: 0 };
  private plan: { at: number; do: () => void }[] = [];
  private clock = 0;
  /** how long one picture of it takes just now (seconds), and how sharp it is while it moves */
  private pace = 1 / 60;
  private ease = 1;
  /** seconds since they came to life, or null */
  private alive: number | null = null;
  private frames: { n: number; fps: number; still: number } | null = null;
  private slips = { a: false, b: false };
  private gone = false;
  look: Look = "shut";
  has = false;
  /** what is inside it has come and been put there */
  readonly filled: Promise<void>;
  private isFilled = () => {};
  onChange: () => void = () => {};
  /** the moment the innermost doors open */
  onOpened: () => void = () => {};

  constructor(
    readonly canvas: HTMLCanvasElement,
    public facts: Facts,
  ) {
    this.filled = new Promise((r) => (this.isFilled = r));
    this.scene = new KavadScene(canvas, facts, small.matches ? { k: 1, shadow: 1024, samples: 4 } : { k: 1.35, shadow: 2048, samples: 4 });
    this.scene.paintBoards({ a: null, b: null });
  }

  /** What is inside it has come. */
  async fill(head: Head, parts: Partial<Record<Part, Blob>>) {
    const [wall, front, sa, sb, ma, mb] = await Promise.all((["wall", "front", "still-a", "still-b", "stir-a", "stir-b"] as const).map((n) => picture(parts[n])));
    if (this.gone || !wall || !front) return;
    const figure = (who: "a" | "b", still: HTMLImageElement | null, sheet: HTMLImageElement | null): Figure | null => {
      const f = head[who];
      return f && still ? { still, stir: sheet && f.stir ? { sheet, ...f.stir } : null, aspect: f.aspect, head: f.head } : null;
    };
    const [a, b] = [figure("a", sa!, ma!), figure("b", sb!, mb!)];
    // (nearly always the two of them on their doors are all that is new: painting takes a while)
    const same = JSON.stringify({ ...this.facts, a: { ...this.facts.a, here: head.facts.a.here }, b: { ...this.facts.b, here: head.facts.b.here } }) === JSON.stringify(head.facts);
    this.facts = this.scene.facts = head.facts;
    this.scene.paintBoards({ a: a && painted(sa!), b: b && painted(sb!) }, same ? ["outA", "outB"] : undefined);
    this.scene.setInside({ wall, front: whole(front), edge: head.edge, a, b });
    this.frames = head.a?.stir ?? head.b?.stir ?? null;
    this.has = true;
    this.want();
    this.isFilled();
  }

  // ---------------------------------------------------------------- what it does
  appear() {
    this.fade.to = 1;
    if (calm.matches) this.fade.jump(1);
    this.want();
  }
  private later(after: number, what: () => void) {
    if (calm.matches) return what();
    this.plan.push({ at: this.clock + after, do: what });
  }
  /** One door after another, as a storyteller opens it (with time to look at each, the first time); and at last the two of them. */
  open(first = false) {
    const [stories, screens] = first ? [2.7, 4.5] : [1.5, 2.9];
    this.plan = [];
    this.look = "wide";
    this.hand = { yaw: 0, pitch: 0 };
    this.zoom.to = 1;
    const go = () => {
      this.doors.to = 1;
      this.yaw.to = 0;
      this.pitch.to = 4 * D;
      this.open_.to = 1;
    };
    go();
    this.later(stories, () => (this.folds.to = 1));
    this.later(screens, () => {
      this.jali.to = 1;
      this.onOpened();
    });
    this.later(screens + 0.5, () => {
      this.near.to = 1;
      this.look = "near";
      this.onChange();
    });
    this.later(screens + 0.4, () => this.live());
    if (calm.matches) for (const s of [this.doors, this.folds, this.jali, this.near, this.open_, this.yaw, this.pitch]) s.jump(s.to);
    this.onChange();
    this.want();
  }
  shut(quick = false) {
    this.plan = [];
    this.look = "shut";
    this.drawer.to = 0;
    this.near.to = 0;
    this.jali.to = 0;
    this.hand = { yaw: 0, pitch: 0 };
    this.zoom.to = 1;
    const k = quick ? 0.35 : 1;
    this.later(0.35 * k, () => (this.folds.to = 0));
    this.later(0.9 * k, () => {
      this.doors.to = 0;
      this.open_.to = 0;
      this.yaw.to = quick ? 0 : -14 * D;
      this.pitch.to = quick ? 0 : 7 * D;
    });
    if (calm.matches) for (const s of [this.doors, this.folds, this.jali, this.near, this.open_, this.yaw, this.pitch, this.drawer]) s.jump(s.to);
    this.onChange();
    this.want();
  }
  /** The two of them move again, for as long as they were filmed. */
  live() {
    if (calm.matches || !this.frames) return;
    this.alive = 0;
    this.want();
  }
  go(look: "wide" | "near") {
    if (this.look === "shut") return;
    this.look = look;
    this.near.to = look === "near" ? 1 : 0;
    this.doors.to = this.jali.to = 1;
    this.hand = { yaw: 0, pitch: 0 };
    this.zoom.to = 1;
    this.drawer.to = 0;
    this.onChange();
    this.want();
  }
  /** The leaves folded back over the doors show what happened that day; unfolded, the garden behind it. */
  turnLeaves() {
    this.plan = [];
    this.jali.to = 1;
    this.folds.to = this.folds.to > 0.5 ? 0 : 1;
    this.want();
  }
  pull(out: boolean) {
    this.drawer.to = out ? 1 : 0;
    this.want();
  }
  get pulled() {
    return this.drawer.to > 0.5;
  }
  holds(slips: { a: boolean; b: boolean }) {
    this.slips = slips;
    this.want();
  }

  /** How much of the height of a page of this shape the shut box takes up, as it hangs on the wall. */
  boxTall = (aspect: number) => 2.04 / (TALL * this.far(aspect).shut);

  // ---------------------------------------------------------------- hands
  turn(dx: number, dy: number) {
    this.hand.yaw = Math.max(-48 * D, Math.min(48 * D, this.hand.yaw - dx * 0.0052));
    this.hand.pitch = Math.max(-9 * D, Math.min(32 * D, this.hand.pitch + dy * 0.0042));
    this.want();
  }
  closer(k: number) {
    this.zoom.to = Math.max(0.72, Math.min(2.4, this.zoom.to * k));
    this.want();
  }
  /** Where the mouse is, from -1 to 1 each way: one looks round it a little, as round anything that is really there. */
  mouse(x: number, y: number) {
    this.lean = { x, y };
    this.want();
  }
  at(x: number, y: number) {
    const r = this.canvas.getBoundingClientRect();
    return this.scene.hit(this.pose(r.width / r.height), ((x - r.left) / r.width) * 2 - 1, 1 - ((y - r.top) / r.height) * 2, r.width / r.height);
  }

  // ---------------------------------------------------------------- painting
  private lx = new Sprung(0, 5);
  private ly = new Sprung(0, 5);
  /** From how far off all of it is seen, for a page of this shape. */
  private far(aspect: number) {
    const fit = (w: number, h: number, by = 0) => Math.max(h / TALL, w / (TALL * aspect)) + by;
    const shut = fit(1.72, 2.36, 0.05);
    // (on an upright phone the doors reach out of the picture on both sides, and one turns to look at them)
    const wide = aspect > 1.15 ? fit(3.66, 2.32, 0.25) : fit(Math.max(1.7, Math.min(3.66, 1.7 + (aspect - 0.45) * 2.6)), 2.36, 0.2);
    const near = fit(1.3, 1.24);
    return { shut, wide, near };
  }
  pose(aspect: number): Pose {
    const { shut, wide, near } = this.far(aspect);
    const [o, n] = [this.open_.at, this.near.at];
    const d = (shut + (wide - shut) * o) * (1 - n) + near * n;
    const y = (0.9 + (0.9 - 0.9) * o) * (1 - n) + 0.735 * n;
    const yaw = this.yaw.at + this.hand_.yaw.at + this.lx.at * 5 * D;
    const pitch = this.pitch.at * (1 - n * 0.75) + this.hand_.pitch.at + this.ly.at * 2.5 * D;
    const far = d / this.zoom.at;
    const to: [number, number, number] = [0, y - (this.drawer.at * 0.18) * n, -0.02 - 0.1 * n];
    const t = this.alive;
    const f = this.frames;
    let [frame, stir] = [0, 0];
    if (t !== null && f) {
      // It begins as the sharp one and ends as that: on to the end, back to the beginning, and up to the flash again.
      const at = t * f.fps;
      const [last, up] = [f.n - 1, f.n - 1 - f.still];
      frame = Math.round(at < up ? f.still + at : at < up + last ? last - (at - up) : Math.min(f.still, at - up - last));
      stir = Math.min(1, t / 0.12, Math.max(0, (longOf(f) - t) / 0.25));
    }
    return {
      doors: this.doors.at,
      folds: this.folds.at,
      jali: this.jali.at,
      drawer: Math.max(0, this.drawer.at),
      eye: [to[0] + Math.sin(yaw) * Math.cos(pitch) * far, to[1] + Math.sin(pitch) * far, to[2] + Math.cos(yaw) * Math.cos(pitch) * far],
      to,
      tall: TALL,
      frame,
      stir,
      flash: 0,
      fade: this.fade.at,
      slips: this.slips,
    };
  }
  private hand_ = { yaw: new Sprung(0, 9), pitch: new Sprung(0, 9) };
  want() {
    if (!this.raf && !this.gone) this.raf = requestAnimationFrame((t) => this.draw(t));
  }
  private draw(t: number) {
    this.raf = 0;
    const dt = this.last ? Math.min(0.05, (t - this.last) / 1000) : 1 / 60;
    this.last = t;
    this.clock += dt;
    for (const p of this.plan.filter((p) => p.at <= this.clock)) {
      this.plan.splice(this.plan.indexOf(p), 1);
      p.do();
    }
    this.hand_.yaw.to = this.hand.yaw;
    this.hand_.pitch.to = this.hand.pitch;
    this.lx.to = calm.matches ? 0 : this.lean.x;
    this.ly.to = calm.matches ? 0 : this.lean.y;
    const all = [this.doors, this.folds, this.jali, this.drawer, this.near, this.open_, this.yaw, this.pitch, this.zoom, this.fade, this.hand_.yaw, this.hand_.pitch, this.lx, this.ly];
    for (const s of all) s.step(dt);
    if (this.alive !== null && this.frames) {
      this.alive += dt;
      if (this.alive > longOf(this.frames)) this.alive = null;
    }
    const r = this.canvas.getBoundingClientRect();
    const moves = all.some((s) => !s.still) || this.plan.length > 0 || this.alive !== null;
    // Where it cannot keep up it is painted a little less sharp for as long as it moves, and once more, sharp, when it rests.
    this.pace += (dt - this.pace) * 0.15;
    if (this.pace > 1 / 38 && this.ease > 0.5) [this.ease, this.pace] = [this.ease * 0.82, 1 / 60];
    const sharp = Math.min(devicePixelRatio || 1, 2, 2600 / Math.max(1, r.width)) * (moves ? this.ease : 1);
    if (r.width) this.scene.paint(this.pose(r.width / r.height), Math.round(r.width * sharp), Math.round(r.height * sharp));
    if (moves) this.want();
    else this.last = 0;
  }
  /** Everything is as it will be. */
  get rests() {
    return !this.raf;
  }

  /** The box shut, straight from the front and with nothing round it, for hanging it on the wall. */
  box(width: number): HTMLCanvasElement {
    const [w, h] = [width, Math.round((width * 2.04) / 1.5)];
    this.scene.paint({ doors: 0, folds: 0, jali: 0, drawer: 0, eye: [0, 0.96, 11], to: [0, 0.94, 0], tall: 2.04 / 11, frame: 0, stir: 0, flash: 0, fade: 1, slips: { a: false, b: false } }, w, h, true);
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    c.getContext("2d")!.drawImage(this.canvas, 0, 0);
    this.want();
    return c;
  }

  /** A picture of it, open, for keeping somewhere else. */
  async portrait(w: number, h: number, view: "wide" | "near" | "shut", ground: string | null): Promise<HTMLCanvasElement> {
    const f = this.far(w / h);
    const d = f[view];
    const open = view === "shut" ? 0 : 1;
    const y = view === "near" ? 0.735 : 0.9;
    this.scene.paint({ doors: open, folds: open, jali: open, drawer: 0, eye: [0, y + d * 0.05, d], to: [0, y, view === "near" ? -0.12 : -0.02], tall: TALL, frame: 0, stir: 0, flash: 0, fade: 1, slips: this.slips }, w, h, ground === null);
    const c = Object.assign(document.createElement("canvas"), { width: w, height: h });
    const g = c.getContext("2d")!;
    if (ground) {
      const light = g.createRadialGradient(w / 2, h * 0.45, 0, w / 2, h * 0.45, Math.max(w, h) * 0.7);
      light.addColorStop(0, ground);
      light.addColorStop(1, "#120d0b");
      g.fillStyle = light;
      g.fillRect(0, 0, w, h);
    }
    g.drawImage(this.canvas, 0, 0);
    this.want();
    return c;
  }
  destroy() {
    this.gone = true;
    cancelAnimationFrame(this.raf);
    this.scene.destroy();
  }
}

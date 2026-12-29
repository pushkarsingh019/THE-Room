// The last few seconds of music, in order, and the needle that goes along them. This runs where the browser makes its
// sound (see worklet.ts), 128 samples at a time. Everything in it is counted in samples of the room's clock, 48 000 to
// a second: whoever stands at the same number hears the same thing. It is pure, so it can be tested without a browser.
import { RATE } from "../../shared/music";

/** How much is remembered: more than the two seconds that everything is heard behind. */
export const SIZE = 960 * 270;
/** It comes and goes over this many samples (5 ms), so that nothing ever clicks; a needle that is lifted takes longer. */
const FADE = 240;
const LIFT = 3840;
/** After the line has failed it waits until there is this much again, or it would only stutter. */
const ENOUGH = RATE * 0.4;

/** Further off than this it jumps, in silence; else it goes a little faster or slower, too little to be heard. */
const JUMP = RATE * 0.05;
const LOST = RATE * 1.5;
const FAR = RATE * 0.01;
const NEAR = RATE * 0.0015;
const THERE = RATE * 0.0002;
/** Before anything is heard, this many answers in a row have to say the same, or nearly; or else the middle of a dozen. */
const AGREE = 3;
const DOZEN = 12;
const HURRY = 0.004;
const STROLL = 0.0008;

// how much of each neighbour is in a place between two samples
const HALF = 8;
const PHASES = 256;
const TABLE = (() => {
  const t = new Float32Array((PHASES + 1) * HALF * 2);
  for (let k = 0; k <= PHASES; k++) {
    let sum = 0;
    for (let i = 0; i < HALF * 2; i++) {
      const x = i - HALF + 1 - k / PHASES;
      const w = Math.abs(x) >= HALF ? 0 : 0.42 + 0.5 * Math.cos((Math.PI * x) / HALF) + 0.08 * Math.cos((2 * Math.PI * x) / HALF);
      const v = (x === 0 ? 1 : Math.sin(Math.PI * x) / (Math.PI * x)) * w;
      t[k * HALF * 2 + i] = v;
      sum += v;
    }
    for (let i = 0; i < HALF * 2; i++) t[k * HALF * 2 + i]! /= sum;
  }
  return t;
})();

const middle = (list: number[]) => (list.length ? [...list].sort((a, b) => a - b)[list.length >> 1]! : 0);

/** Which part of it is to be heard: from a moment on, but for a stretch in the middle (see OnPlayer in shared/music.ts). */
export interface Gate {
  from: number;
  gap: [number, number] | null;
}
export const SHUT: Gate = { from: Infinity, gap: null };

export class Ring {
  private left = new Float32Array(SIZE);
  private right = new Float32Array(SIZE);
  /** what there is, as stretches from one number to another, in order */
  private parts: [number, number][] = [];
  /**
   * The room's numbers are so large by now that nothing smaller than a sixty-fourth of a sample can be added to them. In
   * here everything is counted from the first number that was heard of.
   */
  private base = NaN;
  /** where the needle is: the number of the sample that is heard next (NaN: nobody has said yet) */
  private pos = NaN;
  private level = 0;
  private speed = 0;
  private offs: number[] = [];
  /** the first answers after nothing was known, until they agree: browsers are often wrong in the first moment */
  private first: number[] | null = [];
  private jump = 0;
  private starved = false;
  private gate: Gate = SHUT;

  /** how often it ran dry, and how often it had to jump */
  dry = 0;
  jumps = 0;

  constructor(private rate: number) {}

  private here(n: number) {
    if (Number.isNaN(this.base)) this.base = Math.floor(n / SIZE) * SIZE;
    return n - this.base;
  }
  set(gate: Gate) {
    this.gate = gate;
  }
  /** Forget everything, and where the needle was as well: it is told that anew (see `aim`). */
  clear() {
    this.empty();
    this.base = NaN; // (a room that was started again may count from an earlier moment)
  }
  private empty() {
    this.parts = [];
    this.starved = false;
    this.pos = NaN;
    this.level = this.speed = this.jump = 0;
    this.offs = [];
    this.first = [];
  }

  /** Sound that belongs at this number. What is there already stays (it is the same sound, sent again). */
  write(number: number, l: Float32Array, r: Float32Array) {
    const at = this.here(number);
    let from = at;
    const to = at + l.length;
    let last = this.parts[this.parts.length - 1];
    if (last && from < last[1]) from = last[1];
    if (from >= to || to < this.pos) return; // too late
    // So far ahead that it would overwrite what is being played? Nothing ever comes that early: it is the needle that has
    // stood still for a while (a phone rang, or the sound was on another device).
    if (to > this.pos + SIZE - 4 * FADE) {
      this.empty();
      from = at;
      last = undefined;
    }
    for (let i = from; i < to; i++) {
      const k = i % SIZE;
      this.left[k] = l[i - at]!;
      this.right[k] = r[i - at]!;
    }
    if (last && last[1] === from) last[1] = to;
    else this.parts.push([from, to]);
    // what has been overwritten by it, a whole ring ago, is not there any more
    const oldest = to - SIZE;
    while (this.parts.length && this.parts[0]![1] <= oldest) this.parts.shift();
    if (this.parts[0] && this.parts[0][0] < oldest) this.parts[0][0] = oldest;
  }
  private has(from: number, to: number) {
    for (const p of this.parts) if (p[0] <= from && to <= p[1]) return true;
    return false;
  }
  /** how much there is from the needle on, without a break, in seconds */
  get ahead() {
    for (const p of this.parts) if (p[0] <= this.pos && this.pos < p[1]) return (p[1] - this.pos) / RATE;
    return 0;
  }

  /**
   * Where the needle should be now. It is told every quarter of a second, and each time it is a little wrong, or once in
   * a while very wrong. `anew` after everything has stood still: then where it was says nothing.
   */
  aim(number: number, anew = false) {
    const want = this.here(number);
    if (Number.isNaN(this.pos)) this.pos = Math.round(want);
    // (no answer is ever as wrong as LOST: it has stood still, and what it plays is long over)
    if (!this.first && (anew || Math.abs(want - this.pos) > LOST)) this.first = [];
    if (this.first) return this.settle(want - this.pos);
    if (this.jump) return;
    this.offs.push(want - this.pos);
    if (this.offs.length > 5) this.offs.shift();
    const off = this.off;
    if (this.level === 0) {
      // nobody hears it: it can simply be put right
      if (Math.abs(off) > THERE) {
        this.pos = Math.round(this.pos + off);
        this.offs = [];
      }
      this.speed = 0;
    } else if (Math.abs(off) > JUMP) {
      // (one bad answer is not enough for that)
      if (this.offs.length >= 3) this.jump = Math.round(off);
    } else if (Math.abs(off) > FAR) this.speed = Math.sign(off) * HURRY;
    else if (Math.abs(off) > NEAR) this.speed = Math.sign(off) * STROLL;
    else if (Math.abs(off) < THERE || Math.sign(off) !== Math.sign(this.speed)) this.speed = 0;
    else this.speed = Math.sign(this.speed) * STROLL;
  }
  private settle(off: number) {
    const all = this.first!;
    all.push(off);
    const last = all.slice(-AGREE);
    const same = last.length === AGREE && Math.max(...last) - Math.min(...last) < FAR;
    if (this.level > 0 || !(same || all.length >= DOZEN)) return;
    this.pos = Math.round(this.pos + middle(same ? last : all));
    this.first = null;
    this.offs = [];
    this.speed = this.jump = 0;
  }
  /** how far off it is, in samples: the middle one of the last few answers */
  get off() {
    return middle(this.offs);
  }
  get heard() {
    return { pos: this.pos + this.base, level: this.level, speed: this.speed, off: this.off / (RATE / 1000), ahead: this.ahead, dry: this.dry, jumps: this.jumps };
  }

  private open(from: number, to: number) {
    const { gate, base } = this;
    return from >= gate.from - base && !(gate.gap && to > gate.gap[0] - base && from < gate.gap[1] - base);
  }

  render(left: Float32Array, right: Float32Array) {
    const n = left.length;
    const step = (RATE / this.rate) * (1 + this.speed);
    if (Number.isNaN(this.pos)) return void (left.fill(0), right.fill(0));
    const from = this.pos - HALF;
    const to = this.pos + n * step + FADE + HALF;
    const open = this.open(this.pos, to);
    if (open && !this.has(from, to)) {
      if (!this.starved && this.level > 0) this.dry += 1;
      this.starved = true;
    } else if (this.starved && open && this.has(from, this.pos + ENOUGH)) this.starved = false;
    const want = open && !this.starved && !this.jump && !this.first ? 1 : 0;
    // (a needle that is lifted leaves what is there to fade; there is none to fade when it has run dry)
    const slope = want || this.gate.from !== Infinity || this.starved ? 1 / FADE : 1 / LIFT;
    for (let i = 0; i < n; i++) {
      this.level = want ? Math.min(1, this.level + slope) : Math.max(0, this.level - slope);
      if (this.level === 0) {
        if (this.jump) {
          this.pos += this.jump;
          this.jump = 0;
          this.jumps += 1;
          this.offs = [];
          this.speed = 0;
        }
        left[i] = right[i] = 0;
      } else {
        const whole = Math.floor(this.pos);
        const part = (this.pos - whole) * PHASES;
        if (part < 0.01) {
          const k = whole % SIZE;
          left[i] = this.left[k]! * this.level;
          right[i] = this.right[k]! * this.level;
        } else {
          const p = Math.floor(part);
          const f = part - p;
          let a = 0;
          let b = 0;
          for (let j = 0; j < HALF * 2; j++) {
            const x = TABLE[p * HALF * 2 + j]!;
            const w = x + (TABLE[(p + 1) * HALF * 2 + j]! - x) * f;
            const k = (whole - HALF + 1 + j) % SIZE;
            a += this.left[k]! * w;
            b += this.right[k]! * w;
          }
          left[i] = a * this.level;
          right[i] = b * this.level;
        }
      }
      this.pos += step;
    }
  }
}

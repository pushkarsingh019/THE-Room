// Whether something in a camera picture has moved lately. A hand that comes in from outside the picture, with nothing to
// be seen between it and the body, has; the back of a chair that was taken for a bit of somebody has not. (Among people
// at their webcams, the first moved by 27 or more of 255, and the second by 7 or less.)
const STIRS = 14;
/** How long that is remembered, in seconds; and longer of something apart that did move: a hand may be held up for a while. */
const FADES = 5;
const FADES_SLOWLY = 14;
/** Where they themselves were, or have come to, it is they who moved, and not the chair behind them: soon forgotten. */
const FADES_SOON = 1.2;
/**
 * Except where they have come to and still are: a hand that was raised, and is held up. Something was seen to move in there
 * with them, and it still shows what it showed then. Where they have leaned over a chair and left again, it shows the chair.
 * What it showed is followed slowly (in seconds), for the light that changes, and for somebody who leaves very slowly.
 */
const FOLLOWS = 1.5;
/**
 * An arm that is held still can come loose for a moment, at a cuff or a strap. What tells it from a chair is that it has
 * been a part of them all the while, and a chair comes and goes. So where they have been for most of the last seconds,
 * something apart is left out only after a while, and is a thing only after a longer one; anywhere else it is one at once.
 */
const LAST_SECONDS = 2;
const MOSTLY = 0.6;
const APART = 0.25;
const A_THING = 0.8;
/** One picture counts for no more than this, in seconds, however long it has been in coming. */
const AT_MOST = 0.1;
/** It is looked at in squares of this many pixels, so that a camera's noise is averaged away. */
const CELL = 7;
/** After this many pictures it can tell. Until then everything may have moved. */
const ENOUGH = 8;

export class Stir {
  private readonly across: number;
  private was: Float32Array;
  private now: Float32Array;
  private n = 0;
  private dt = 0;
  /** for each square: how much it differs from the picture before */
  private readonly by: Float32Array;
  /** how much it has moved lately, by itself, and because they went by */
  private readonly heat: Float32Array;
  private readonly passed: Float32Array;
  /** how much it moved when they came there, and what it has shown since (as sums over the square, like `now`) */
  private readonly came: Float32Array;
  private readonly shown: Float32Array;
  /** whether it was a part of something apart that has moved, and for how long of something that has not */
  private readonly hand: Uint8Array;
  private readonly alone: Float32Array;
  /** how much of the last seconds it was a part of their body, and how many seconds have been seen for that */
  private readonly theirs: Float32Array;
  private seconds = 0;
  /** whether it is a part of their body in this picture, and in which picture it last was a part of something apart */
  private readonly body: Uint8Array;
  private readonly apart: Int32Array;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.across = Math.ceil(w / CELL);
    const cells = this.across * Math.ceil(h / CELL);
    this.by = new Float32Array(cells);
    this.heat = new Float32Array(cells);
    this.passed = new Float32Array(cells);
    this.came = new Float32Array(cells);
    this.shown = new Float32Array(cells * 3);
    this.hand = new Uint8Array(cells);
    this.alone = new Float32Array(cells);
    this.theirs = new Float32Array(cells);
    this.body = new Uint8Array(cells);
    this.apart = new Int32Array(cells);
    this.was = new Float32Array(cells * 3);
    this.now = new Float32Array(cells * 3);
  }

  private cell(x: number, y: number) {
    return Math.floor(y / CELL) * this.across + Math.floor(x / CELL);
  }

  /** The next picture, four bytes a pixel, and how many seconds it comes after the last one. */
  see(px: Uint8ClampedArray, dt: number) {
    const { w, h, by, heat, passed, came, hand, alone } = this;
    this.dt = Math.min(AT_MOST, dt);
    [this.was, this.now] = [this.now, this.was];
    const { was, now } = this;
    now.fill(0);
    for (let y = 0, p = 0; y < h; y++)
      for (let x = 0; x < w; x++, p += 4) {
        const c = this.cell(x, y) * 3;
        now[c]! += px[p]!;
        now[c + 1]! += px[p + 1]!;
        now[c + 2]! += px[p + 2]!;
      }
    // (the last squares may be cut off by the picture's edge: they count for less, like the little there is in them)
    for (let c = 0; c < heat.length; c++) {
      by[c] = this.n ? apartBy(now, was, c) : 0;
      heat[c]! *= Math.exp(-dt / (hand[c] ? FADES_SLOWLY : FADES));
      passed[c]! *= Math.exp(-dt / FADES_SOON);
      came[c]! *= Math.exp(-dt / FADES_SLOWLY);
      hand[c] = 0;
      alone[c] = Math.max(0, alone[c]! - this.dt / 2);
    }
    this.n++;
  }

  /**
   * What a piece is that is apart from the body in this picture: a part of them, because it has moved, or because that
   * cannot be told yet; something "apart", which is better left out; or, when that has gone on for a while, a "thing".
   */
  what(places: Int32Array): "theirs" | "apart" | "thing" {
    const { by, heat, passed, hand, alone, body, apart, n, dt } = this;
    let [moved, itself, still, were] = [0, 0, 0, 0];
    for (const j of places) {
      const c = this.cell(j % this.w, Math.floor(j / this.w));
      apart[c] = n;
      const here = apartBy(this.now, this.shown, c) < STIRS ? this.came[c]! : 0;
      const now = Math.max(heat[c]!, here, body[c] ? 0 : by[c]!); // (`body` still says how it was in the picture before)
      itself += now;
      moved += Math.max(now, passed[c]!, by[c]!);
      were += this.theirs[c]!;
    }
    if (n < ENOUGH) return "theirs";
    const enough = STIRS * places.length;
    if (moved > enough) {
      if (itself > enough) for (const j of places) hand[this.cell(j % this.w, Math.floor(j / this.w))] = 1;
      return "theirs";
    }
    const counted = new Set<number>();
    for (const j of places) {
      const c = this.cell(j % this.w, Math.floor(j / this.w));
      if (!counted.has(c)) {
        counted.add(c);
        alone[c] = Math.min(2, alone[c]! + 1.5 * dt);
      }
      still += alone[c]!;
    }
    if (were < MOSTLY * places.length * (1 - Math.exp(-this.seconds / LAST_SECONDS))) return "thing";
    still /= places.length;
    return still < APART ? "theirs" : still < A_THING ? "apart" : "thing";
  }

  /** What was theirs in this picture after all. */
  settle(mask: Uint8Array) {
    const { body, apart, theirs, by, heat, passed, came, shown, now, n } = this;
    const before = body.slice();
    body.fill(0);
    for (let j = 0; j < mask.length; j += 3) if (mask[j]! > 64) body[this.cell(j % this.w, Math.floor(j / this.w))] = 1;
    this.seconds += this.dt;
    const share = 1 - Math.exp(-this.dt / LAST_SECONDS);
    const follow = 1 - Math.exp(-this.dt / FOLLOWS);
    for (let c = 0; c < theirs.length; c++) {
      if (apart[c] === n) body[c] = 0;
      theirs[c]! += (body[c]! - theirs[c]!) * share;
      const kind = body[c] || before[c] ? passed : heat;
      kind[c] = Math.max(kind[c]!, by[c]!);
      if (!body[c]) continue;
      const moved = !before[c] || by[c]! > STIRS;
      if (moved) came[c] = Math.max(before[c] ? came[c]! : 0, by[c]!);
      for (let k = c * 3; k < c * 3 + 3; k++) shown[k] = moved ? now[k]! : shown[k]! + (now[k]! - shown[k]!) * follow;
    }
  }
}

/** How far apart a square is in two pictures, of 255. */
function apartBy(p: Float32Array, q: Float32Array, c: number) {
  return Math.max(Math.abs(p[c * 3]! - q[c * 3]!), Math.abs(p[c * 3 + 1]! - q[c * 3 + 1]!), Math.abs(p[c * 3 + 2]! - q[c * 3 + 2]!)) / (CELL * CELL);
}

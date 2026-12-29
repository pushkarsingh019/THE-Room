// What stands beside somebody: the back of a chair, a curtain. Once it has been told apart from them it is remembered,
// by its colours, so that it does not come back as a part of them each time they lean against it. Only near such things,
// and only where the picture still shows what it showed when nobody was in front of it: a shirt as white as the wall
// behind it stays whole. Kept while the picture is being looked at, on this device, and nowhere else.

/** The same colour as before, a little noise and a little less light allowed: less of it in the dark, where all is alike. */
const same = (now: number, was: number) => Math.abs(now - was) < 4 + Math.min(12, was / 10);
/** how much of a small neighbourhood has to be the same, so that an arm does not get holes where it is like the chair */
const MOST = 0.72;
const R = 3;
/** how much of the picture has to be taken out for the thing to be standing there still */
const STILL_THERE = 0.002;
/** how long a thing that is not seen any more is remembered, in milliseconds */
const FOR = 30_000;
const CELL = 8;
/** and how far around it, in cells: what is between it and the shoulder belongs to it */
const AROUND = 3;
/**
 * Where something else was seen before, what is there now has only just come: a hand that is held up, most likely. It is
 * not something that stands there until it has been told apart from them again and again for so long (in milliseconds),
 * with no more than such a pause in between.
 */
const STAYS = 20_000;
const PAUSE = 5000;

export class Beside {
  private readonly wall: Uint8Array;
  private readonly known: Uint8Array;
  private readonly near: Float64Array;
  /** for each cell: whether something was taken out of it just now; and when something new was first told apart there, and last */
  private readonly here: Uint8Array;
  private readonly first: Float64Array;
  private readonly last: Float64Array;
  private readonly alike: Uint8Array;
  private readonly sums: Int32Array;
  private readonly across: number;
  private readonly down: number;
  private until = 0;

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.across = Math.ceil(w / CELL);
    this.down = Math.ceil(h / CELL);
    this.wall = new Uint8Array(w * h * 3);
    this.known = new Uint8Array(w * h);
    this.near = new Float64Array(this.across * this.down);
    this.here = new Uint8Array(this.across * this.down);
    this.first = new Float64Array(this.across * this.down);
    this.last = new Float64Array(this.across * this.down).fill(-Infinity);
    this.alike = new Uint8Array(w * h);
    this.sums = new Int32Array((w + 1) * (h + 1));
  }

  /** Takes what is known to stand there out of the outline, and learns what the picture shows where nobody is. */
  takeOut(mask: Uint8Array, px: Uint8ClampedArray, at: number) {
    const { w, h, known, alike, sums, near, here, across } = this;
    let taken = 0;
    here.fill(0);
    if (at < this.until) {
      for (let j = 0; j < alike.length; j++) alike[j] = known[j] && this.asBefore(j, px) ? 1 : 0;
      for (let y = 0; y < h; y++) {
        let row = 0;
        for (let x = 0; x < w; x++) {
          row += alike[y * w + x]!;
          sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1]! + row;
        }
      }
      for (let y = 0; y < h; y++)
        for (let x = 0; x < w; x++) {
          const j = y * w + x;
          const c = Math.floor(y / CELL) * across + Math.floor(x / CELL);
          if (!mask[j] || !(near[c]! > at)) continue;
          const [l, r, t, b] = [Math.max(0, x - R), Math.min(w, x + R + 1), Math.max(0, y - R), Math.min(h, y + R + 1)];
          const sum = sums[b * (w + 1) + r]! - sums[t * (w + 1) + r]! - sums[b * (w + 1) + l]! + sums[t * (w + 1) + l]!;
          if (sum < MOST * (r - l) * (b - t)) continue;
          mask[j] = 0;
          here[c] = 1;
          taken++;
          alike[j] = 2; // (it is known already. Learning it again and again, an arm taken for a thing would never come back)
        }
      // (only what is there still: something else that has been carried off is forgotten in its own time)
      if (taken > STILL_THERE * mask.length) {
        this.until = at + FOR;
        for (let c = 0; c < near.length; c++) if (here[c]) this.around(c, (n) => near[n]! > at && (near[n] = this.until));
      }
    } else alike.fill(0);
    for (let j = 0; j < mask.length; j++) if (mask[j]! < 8 && alike[j] !== 2) this.learn(j, px);
  }

  /** These places have turned out to be a thing, and not somebody. */
  remember(places: Int32Array, px: Uint8ClampedArray, at: number) {
    const { near, here, first, last, across } = this;
    here.fill(0);
    let any = false;
    for (const j of places) {
      const c = Math.floor(j / this.w / CELL) * across + Math.floor((j % this.w) / CELL);
      if (this.known[j] && !this.asBefore(j, px)) {
        if (at - last[c]! > PAUSE) first[c] = at;
        last[c] = at;
        if (at - first[c]! < STAYS) continue;
      }
      this.learn(j, px);
      here[c] = 1;
      any = true;
    }
    if (!any) return;
    this.until = at + FOR;
    for (let c = 0; c < here.length; c++) if (here[c]) this.around(c, (n) => (near[n] = this.until));
  }

  /** Every cell that is this one or near it. */
  private around(c: number, each: (cell: number) => void) {
    const [cx, cy] = [c % this.across, Math.floor(c / this.across)];
    for (let y = Math.max(0, cy - AROUND); y <= Math.min(this.down - 1, cy + AROUND); y++)
      for (let x = Math.max(0, cx - AROUND); x <= Math.min(this.across - 1, cx + AROUND); x++) each(y * this.across + x);
  }

  /** Whether the picture shows the same there as when nobody was in front of it. */
  private asBefore(j: number, px: Uint8ClampedArray) {
    const { wall } = this;
    return same(px[j * 4]!, wall[j * 3]!) && same(px[j * 4 + 1]!, wall[j * 3 + 1]!) && same(px[j * 4 + 2]!, wall[j * 3 + 2]!);
  }

  /** The same for a picture of another size, if it shows the same part of the room. */
  sized(w: number, h: number): Beside {
    if (w === this.w && h === this.h) return this;
    const b = new Beside(w, h);
    if (Math.abs(w / h / (this.w / this.h) - 1) > 0.1) return b;
    b.until = this.until;
    for (let j = 0; j < w * h; j++) {
      const from = Math.floor(((Math.floor(j / w) + 0.5) * this.h) / h) * this.w + Math.floor((((j % w) + 0.5) * this.w) / w);
      b.known[j] = this.known[from]!;
      for (let k = 0; k < 3; k++) b.wall[j * 3 + k] = this.wall[from * 3 + k]!;
      const c = Math.floor(j / w / CELL) * b.across + Math.floor((j % w) / CELL);
      b.near[c] = Math.max(b.near[c]!, this.near[Math.floor(Math.floor(from / this.w) / CELL) * this.across + Math.floor((from % this.w) / CELL)]!);
    }
    return b;
  }

  private learn(j: number, px: Uint8ClampedArray) {
    this.known[j] = 1;
    this.wall[j * 3] = px[j * 4]!;
    this.wall[j * 3 + 1] = px[j * 4 + 1]!;
    this.wall[j * 3 + 2] = px[j * 4 + 2]!;
  }
}

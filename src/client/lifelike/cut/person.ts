// What can be told about a person from their outline: how big they are in the picture, and where their head is.

export interface Shape {
  /** the top of the head, the middle of it, and its width, all as parts of the picture (0 to 1) */
  top: number;
  x: number;
  width: number;
}

/**
 * Read an outline (0–255) of `size` by `high`. Null when there is nobody to be seen. `was` is what it said a moment ago:
 * a head does not jump, so a hand that is waved above it, or held beside it, is not taken for one.
 */
export function shapeOf(mask: Uint8Array, size: number, high = size, was: Shape | null = null): Shape | null {
  const on = (x: number, y: number) => mask[y * size + x]! > 128;
  // How high the body reaches, going up from the bottom without a break, for each column; and then only as high as a
  // stretch about half a head wide reaches, so that a finger, an ear or a lifted arm does not count.
  const up = new Int32Array(size);
  const gap = Math.max(2, Math.round(high * 0.02));
  for (let x = 0; x < size; x++) {
    let y = high - 3;
    let miss = 0;
    let top = high;
    for (; y >= 0 && miss <= gap; y--) {
      if (on(x, y)) {
        top = y;
        miss = 0;
      } else miss++;
    }
    up[x] = top;
  }
  const half = Math.max(2, Math.round(size * (was ? was.width * 0.22 : 0.03)));
  const [from, to] = was ? [Math.round((was.x - was.width * 0.9) * size), Math.round((was.x + was.width * 0.9) * size)] : [0, size - 1];
  let crown = high;
  let [first, last] = [0, 0];
  for (let x = Math.max(half, from); x <= Math.min(size - 1 - half, to); x++) {
    let low = 0;
    for (let d = -half; d <= half; d++) low = Math.max(low, up[x + d]!);
    if (low < crown) {
      crown = low;
      first = last = x;
    } else if (low === crown) last = x;
  }
  if (crown > high * 0.9) return null;
  const mid = Math.round((first + last) / 2);
  // the very top, a little above where the head is half a head wide
  let top = crown;
  while (top > 0 && crown - top < high * 0.08 && (on(mid, top - 1) || on(Math.max(0, mid - half), top - 1) || on(Math.min(size - 1, mid + half), top - 1))) top--;
  /** the stretch of this row that the head is in */
  const row = (y: number, near: number) => {
    if (!on(near, y)) return null;
    let l = near;
    let r = near;
    while (l > 0 && on(l - 1, y)) l--;
    while (r < size - 1 && on(r + 1, y)) r++;
    return { n: r - l + 1, mid: (l + r) / 2 };
  };
  // The head is narrow, then the neck is narrower, then the shoulders are wide: take the widest row above the narrowest
  // one, looking no further down than a head can be. A hand held against it makes a row too wide: those are passed over.
  const most = was ? was.width * size * 1.3 : size;
  let widest = 0;
  let at = mid;
  let row0 = top;
  let head = 0;
  const seen: { n: number; mid: number }[] = [];
  for (let y = top; y < Math.min(high, top + high * 0.62); y++) {
    const r = row(y, mid) ?? { n: 0, mid };
    if (r.n > most) {
      if (widest > most * 0.6) break;
      continue;
    }
    seen.push(r);
    if (r.n > widest) {
      widest = r.n;
      at = r.mid;
      row0 = y;
    } else if (r.n < widest * 0.82 && y > row0 + 3) {
      head = widest;
      break;
    }
  }
  // no neck to be seen (long hair, a hood): go by the width a little way below the top
  if (!head) {
    const r = seen[Math.min(seen.length - 1, Math.round(high * 0.12))];
    if (!r) return null;
    at = r.mid;
    head = Math.min(r.n * 0.9, was ? was.width * size * 1.12 : size);
  }
  if (head < size * 0.04) return null;
  // Only someone whose shoulders are there too can sit at a table: a head on its own would float.
  let feet = 0;
  for (let y = high - 10; y < high - 2; y++) for (let x = 0; x < size; x++) if (on(x, y)) feet += 1 / 8;
  if (feet < head * 1.15) return null;
  return { top: top / high, x: (at + 0.5) / size, width: head / size };
}

/**
 * A head that the side of the picture cuts through is as wide as it was when all of it was there (`was`), and its middle
 * is where it would be then, even outside the picture. Null when what is left at the side is not their head any more, but
 * a shoulder. (Else whoever leans out would grow, because half a face is only half as wide.)
 */
export function wholeOf(s: Shape, was: Shape | null, aspect: number): Shape | null {
  if (!was) return s;
  const [left, right] = [s.x - s.width / 2, 1 - s.x - s.width / 2];
  if (Math.min(left, right) > 0.015) return s;
  if (s.top - was.top > 0.6 * was.width * aspect) return null;
  if (s.width >= was.width) return s;
  return { ...s, width: was.width, x: left < right ? s.x + s.width / 2 - was.width / 2 : s.x - s.width / 2 + was.width / 2 };
}

/** Moves from one value to another without following every small change: people sway, and the room should not. */
export class Steady {
  private v: number | null = null;
  constructor(
    private slack: number,
    private tau: number,
  ) {}
  step(to: number, dt: number): number {
    if (this.v === null) return (this.v = to);
    const off = to - this.v;
    if (Math.abs(off) > this.slack) this.v += (off - Math.sign(off) * this.slack) * (1 - Math.exp(-dt / this.tau));
    return this.v;
  }
  reset() {
    this.v = null;
  }
}

/**
 * How far below the top of the head the shoulders are, in head widths: where the outline is a head's width to the side of
 * the middle. Null when the picture does not show them. (For the blanket, which is laid over them.)
 */
export function shouldersOf(mask: Uint8Array, size: number, high: number, s: Shape): number | null {
  const wide = s.width * size;
  const found: number[] = [];
  for (const side of [-1, 1]) {
    const tops: number[] = [];
    for (let d = 0.9; d <= 1.2; d += 0.05) {
      const x = Math.round(s.x * size + side * d * wide);
      if (x < 0 || x >= size) continue;
      // (from the bottom up, so that a hand beside the head is not taken for one)
      let y = high - 3;
      while (y >= 0 && mask[y * size + x]! > 128) y--;
      if (y < high - 5) tops.push(y);
    }
    if (tops.length > 3) found.push(tops.sort((a, b) => a - b)[tops.length >> 1]!);
  }
  if (!found.length) return null;
  const far = (Math.max(...found) - s.top * high) / wide; // (the lower one: the other may be lifted)
  return far > 1.4 && far < 3 ? far : null;
}

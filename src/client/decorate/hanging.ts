// Where a slip of paper hangs from its pin so that it covers nothing that matters. These are only the sums; what there is
// on the screen is measured in apart.ts. Everything is in screen pixels, from the top left corner of the room.

export interface Box {
  l: number;
  r: number;
  t: number;
  b: number;
}

/** A slip that wants a place: its left side, how wide and high it is, and where its pin is, along and down. */
export interface Paper {
  l: number;
  w: number;
  h: number;
  x: number;
  from: number;
  /** its pin is low in the room: it would rather stand up from it than hang down */
  low: boolean;
}

/**
 * It stands up from its pin or hangs down from it, this far off. (Less than nothing: it is moved over its own pin, or hangs
 * beside it.) `aside` is how far it is moved to the right of where it would hang by itself, or to the left if that is less
 * than nothing.
 */
export interface Hung {
  up: boolean;
  step: number;
  aside: number;
}

/** How far it can hang each way and still be seen. */
export type Edge = Box;

/** What it keeps clear of. */
export interface Around {
  /** never lies over these, wherever else that puts it */
  never: Box[];
  /** nor over these, as long as there is any room at all */
  others: Box[];
  /** what was asked for on it: it leaves that to be seen, when it can */
  own: Box[];
}

/** As far as a slip is moved away for something else. */
const FURTHEST = 260;
/** A straight thread is the rule: it is only hung to one side of its pin when that brings it so much nearer. */
const RATHER = 60;
export const GAP = 5;

const over = (l: number, w: number, t: number, h: number, o: Box) => l < o.r + GAP && l + w > o.l - GAP && t < o.b + GAP && t + h > o.t - GAP;

/** How long its thread has to be, that way, to be clear of all of these. Null if there is no room. */
function thread(p: Paper, up: boolean, edge: Edge, taken: Box[]): number | null {
  let step = 0;
  for (let tries = 0; tries <= taken.length; tries++) {
    const t = up ? p.from - step - p.h : p.from + step;
    if (step > FURTHEST || t < edge.t || t + p.h > edge.b) return null;
    const hit = taken.find((o) => over(p.l, p.w, t, p.h, o));
    if (!hit) return step;
    step = up ? p.from - hit.t + GAP + 1 : hit.b + GAP + 1 - p.from;
  }
  return null;
}

/** The way it would rather hang, unless the other one is a good deal nearer. */
function either(p: Paper, edge: Edge, taken: Box[]): Hung | null {
  const [own, other] = [thread(p, p.low, edge, taken), thread(p, !p.low, edge, taken)];
  if (other !== null && (own === null || other + 60 < own)) return { up: !p.low, step: other, aside: 0 };
  return own === null ? null : { up: p.low, step: own, aside: 0 };
}

const between = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
/** From the pin to the nearest point of the paper when that hangs there: how far along, and how far down. */
const nearest = (p: Paper, l: number, t: number): [number, number] => [between(p.x, l, l + p.w) - p.x, between(p.from, t, t + p.h) - p.from];

/** A place beside its pin, clear of all of these, as near as there is one. A lamp stands higher than there is room over it. */
function beside(p: Paper, edge: Edge, taken: Box[]): (Hung & { far: number }) | null {
  const lefts = taken.flatMap((o) => [o.l - GAP - 1 - p.w, o.r + GAP + 1]).filter((l) => l >= edge.l && l + p.w <= edge.r);
  const tops = [p.from - p.h / 2, p.from - p.h, p.from, edge.t, edge.b - p.h, ...taken.flatMap((o) => [o.t - GAP - 1 - p.h, o.b + GAP + 1])].filter((t) => t >= edge.t && t + p.h <= edge.b);
  let best: (Hung & { far: number }) | null = null;
  for (const l of lefts)
    for (const t of tops) {
      const far = Math.hypot(...nearest(p, l, t));
      // (nor does it lie over its own pin)
      if (far < 1 || far > FURTHEST || (best && far >= best.far) || taken.some((o) => over(l, p.w, t, p.h, o))) continue;
      const up = t + p.h / 2 < p.from;
      best = { up, step: up ? p.from - p.h - t : t - p.from, aside: l - p.l, far };
    }
  return best;
}

/** The thread from its pin to where it hangs: how long, and how far it is turned from hanging straight down. */
export function threadTo(p: Paper, { up, step, aside }: Hung): { long: number; turn: number } {
  const [x, y] = nearest(p, p.l + aside, up ? p.from - step - p.h : p.from + step);
  return { long: Math.hypot(x, y), turn: Math.atan2(-x, y) };
}

export function hangClear(p: Paper, edge: Edge, { never, others, own }: Around): Hung {
  const all = [...never, ...others, ...own];
  const straight = either(p, edge, all);
  // (nor is its thread drawn across a switch, when it can hang beside it)
  const across = !!straight && never.some((o) => p.x > o.l && p.x < o.r && (straight.up ? o.t < p.from && o.b > p.from - straight.step : o.b > p.from && o.t < p.from + straight.step));
  const side = straight && straight.step <= RATHER && !across ? null : beside(p, edge, all);
  if (side && (!straight || across || side.far + RATHER < straight.step)) return { up: side.up, step: side.step, aside: side.aside };
  const found = straight ?? either(p, edge, [...never, ...others]);
  if (found) return found;
  // There is no such place: it is moved over its own pin, so that all of it can be seen with its buttons, and as little
  // further as it takes to leave free what it may never lie over.
  const up = p.from - edge.t > edge.b - p.from;
  const at = up ? Math.max(p.from - p.h, edge.t) : Math.min(p.from, edge.b - p.h);
  const free = [at, ...never.flatMap((o) => [o.t - GAP - p.h, o.b + GAP])].filter((t) => !never.some((o) => over(p.l, p.w, t, p.h, o)));
  const cost = (t: number) => Math.abs(t - at) + 10 * (Math.max(0, edge.t - t) + Math.max(0, t + p.h - edge.b));
  const t = free.sort((a, b) => cost(a) - cost(b))[0] ?? at;
  return { up, step: up ? p.from - p.h - t : t - p.from, aside: 0 };
}

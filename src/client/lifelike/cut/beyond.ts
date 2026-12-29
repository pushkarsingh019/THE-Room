// What a person looks like past the edges of their picture. A laptop's camera cuts shoulders off all the time, and
// whoever sits close loses the top of their head. Here is told, from the outline alone, how each part that runs out of
// the picture was running; the painter then carries it on from there (see SOURCE in shaders.ts).
//
// Lengths are in picture heights, both ways, so that a round thing stays round whatever shape the picture has.
import type { Shape } from "./person";

/** A shoulder that leaves the picture, and the arm it becomes. */
export interface Side {
  /** how far down the picture's edge the body begins (2: it does not touch this side) */
  from: number;
  /** how steeply the line of the shoulder falls where it leaves the picture */
  slope: number;
  /** how far out the arm goes before it hangs straight down, and how much the shoulder has rounded off by then */
  reach: number;
  round: number;
}
/** Something that leaves the picture and comes back: the top of a head, an elbow, a hand. It ends round. */
export interface End {
  /** the middle of what is cut off, along that edge, and half its width there */
  at: number;
  half: number;
  /** how much further it would have gone */
  rise: number;
}
export interface Top extends End {
  /** how far above the edge a forehead ends and hair begins (null: it is not a head) */
  hair: number | null;
}
/**
 * An arm of which only the hand and the shoulder are in the picture: from the hand it runs out and down to the elbow, and
 * there it is in front of the arm that hangs from the shoulder.
 */
export interface Bend {
  /** the middle of the wrist along the edge, and half its width */
  at: number;
  half: number;
  /** how far inside the picture it is to be looked at (a part of its width): nothing where the edge shows it well */
  inside: number;
  /** where along the edge the shoulder begins, whose sleeve it wears */
  from: number;
  /** how far down and how far out the elbow is, and half the width of the arm there */
  to: number;
  out: number;
  wide: number;
  /** how much of it there is, from the hand on: it is not there from one moment to the next (0 to 1) */
  grown: number;
}
/** The body along the foot of the picture, to the left and to the right of its middle. */
export interface Foot {
  /** from the middle to the outline there */
  half: number;
  /** how fast it widens on the way down, and by how much at the most */
  slope: number;
  more: number;
}
export interface Beyond {
  left: Side;
  right: Side;
  /** elbows and hands, out at the left and at the right */
  arms: [End[], End[]];
  tops: Top[];
  /** the arm between a hand and a shoulder that are both cut off at that side */
  bends: [Bend | null, Bend | null];
  /** everything that crosses that side above the shoulder, however faintly */
  traces: [End[], End[]];
  /** the middle of the body along the foot of the picture (a part of its width) */
  middle: number;
  feet: [Foot, Foot];
  /** the oval of a head that is partly out at a side: its middle, and half its width and height (null: it is all there) */
  head: { x: number; y: number; rx: number; ry: number } | null;
  /** how far they have leaned out of the picture at the left and at the right: 0 (a head that is all there) to 1 */
  leaves: [number, number];
}

/** From the middle of the neck to the outside of the arm, against the width of the head. */
const ARM = 1.42;
export const MOST_TOPS = 3;
export const MOST_ARMS = 2;
const NOT_THERE = 2;
/** An ear or a cheek that is cut off is carried on. From here (in head widths from its middle to the edge) to there, no more. */
const CUT = [0.42, 0.34] as const;
/** At the very edge a wrist that moves fast is only a blur: then it is looked at this far inside, as a part of the width. */
const WRIST = 0.03;
/** So little (of 255) is still a trace of somebody. Bare wall has less, also right beside a hand. */
const TRACE = 40;

/** Read an outline of mw by mh (0 to 255) of a picture this much wider than it is high. */
export function beyondOf(mask: Uint8Array, mw: number, mh: number, aspect: number, shape: Shape): Beyond {
  const on = (x: number, y: number) => mask[y * mw + x]! > 128;
  const head = shape.width * aspect;
  const out = (left: boolean) => (left ? shape.x : 1 - shape.x) * aspect < 0.52 * head;
  const chin = shape.top + 1.3 * head;

  /** the stretches of a line along an edge that are the person, small breaks forgiven */
  const stretches = (n: number, there: (i: number) => boolean): [number, number][] => {
    const all: [number, number][] = [];
    const gap = Math.max(1, Math.round(n * 0.015));
    for (let i = 0; i < n; i++) {
      if (!there(i)) continue;
      const from = i;
      while (i < n && there(i)) i++;
      const last = all.at(-1);
      if (last && from - last[1] <= gap) last[1] = i;
      else all.push([from, i]);
    }
    return all.filter(([p, q]) => q - p > gap);
  };

  // Along the foot: the stretch of body under the head, and how its two sides were running. An arm that hangs beside the
  // body belongs to it, though some of the wall may be seen in between.
  const ends = (y: number): [number, number] => {
    const all = stretches(mw, (x) => on(x, y));
    const away = ([l, r]: [number, number]) => Math.max(l / mw - shape.x, shape.x - r / mw);
    let i = 0;
    all.forEach((s, j) => away(s) < away(all[i]!) && (i = j));
    if (!all[i]) return [shape.x, shape.x];
    let [l, r] = all[i]!;
    for (let j = i - 1; j >= 0 && l - all[j]![1] < 0.05 * mw; j--) l = all[j]![0];
    for (let j = i + 1; j < all.length && all[j]![0] - r < 0.05 * mw; j++) r = all[j]![1];
    return [l / mw, r / mw];
  };
  const [low, higher] = [mh - 3, Math.round(mh * 0.9)];
  const [p, q] = [ends(low), ends(higher)];

  const arms: [End[], End[]] = [[], []];
  const side = (left: boolean): Side => {
    const toEdge = (left ? shape.x : 1 - shape.x) * aspect;
    const reach = Math.min(1.1 * head, Math.max(0.3 * head, ARM * head - toEdge));
    const round = Math.min(0.62 * head, 0.95 * reach);
    const edge = left ? 1 : mw - 2;
    const parts = stretches(mh, (y) => on(edge, y));
    const lowest = parts.at(-1) && parts.at(-1)![1] >= mh - 4 ? parts.pop()! : null;
    // (what reaches the bottom may also be a hand that has come up in the corner, with some wall between it and the body)
    const body = lowest && (left ? p[0] < 0.02 : p[1] > 0.98) ? lowest : null;
    const closed = (from: number, to: number, down = 0): End => ({ at: (from + to + down) / 2 / mh, half: (to - from + down) / 2 / mh, rise: Math.min(0.4 * head, (0.42 * (to - from)) / mh) });
    arms[left ? 0 : 1] = [...parts.map(([from, to]) => closed(from, to)), ...(lowest && !body ? [closed(lowest[0], lowest[1], lowest[1] - lowest[0])] : [])]
      // (a head that is partly out is told apart: it is closed as an oval)
      .filter((e) => !(out(left) && e.at < chin))
      .sort((p, q) => q.half - p.half)
      .slice(0, MOST_ARMS);
    // nobody can say how a shoulder runs that is not in the picture at all: then it runs as most do
    if (out(left)) return { from: Math.min(0.97, chin + 0.12 * head), slope: 0.42, reach, round };
    if (!body) return { from: NOT_THERE, slope: 0.5, reach, round };
    // the line of the shoulder over the last bit of the picture: where, going up from the bottom, the body ends
    const n = Math.max(6, Math.round(mw * 0.07));
    let [sd, sy, sdd, sdy, k] = [0, 0, 0, 0, 0];
    for (let i = 1; i < n; i++) {
      const x = left ? i : mw - 1 - i;
      let y = Math.min(mh - 2, body[0] + 2);
      if (!on(x, y)) continue;
      while (y >= 0 && on(x, y)) y--;
      const away = -(i / mw) * aspect; // how far out, seen from the edge
      const at = (y + 1) / mh;
      sd += away;
      sy += at;
      sdd += away * away;
      sdy += away * at;
      k++;
    }
    const slope = k > 4 ? (k * sdy - sd * sy) / Math.max(1e-9, k * sdd - sd * sd) : 0.5;
    return { from: body[0] / mh, slope: Math.min(3, Math.max(0.12, slope)), reach, round };
  };
  const [left, right] = [side(true), side(false)];

  /**
   * Whether what crosses the edge there hangs together with the rest of them in the picture, looked at coarsely (null:
   * there is nothing solid behind that trace). A forearm that is a blur for a moment counts too: it is there.
   */
  const joined = (e: End, isLeft: boolean): boolean | null => {
    const [cw, ch] = [mw >> 1, mh >> 1];
    const seen = new Uint8Array(cw * ch);
    const todo: number[] = [];
    let solid = false;
    const go = (x: number, y: number) => {
      const j = y * cw + x;
      if (x < 0 || y < 0 || x >= cw || y >= ch || seen[j]) return;
      const v = mask[y * 2 * mw + x * 2]!;
      if (v <= 64) return;
      if (v > 128) solid = true;
      seen[j] = 1;
      todo.push(j);
    };
    const reach = Math.ceil(WRIST * cw) + 1;
    for (let y = Math.floor((e.at - e.half) * ch); y <= (e.at + e.half) * ch; y++) for (let x = 0; x <= reach; x++) go(isLeft ? x : cw - 1 - x, y);
    const [l, r] = [Math.floor(Math.max(0, p[0]) * cw), Math.ceil(p[1] * cw)];
    for (let j = todo.pop(); j !== undefined; j = todo.pop()) {
      const [x, y] = [j % cw, Math.floor(j / cw)];
      if (y >= ch - 2 && x >= l && x <= r) return true;
      go(x - 1, y), go(x + 1, y), go(x, y - 1), go(x, y + 1);
    }
    return solid ? false : null;
  };
  /** The arm of a hand that is in the picture, and everything that might be one. */
  const bend = (isLeft: boolean): [Bend | null, End[]] => {
    const [s, cut] = [isLeft ? left : right, arms[isLeft ? 0 : 1]];
    // (an arm that is raised high can leave the picture just above its foot: then it is the largest thing cut off there)
    const upper = cut[0];
    const from = s.from < 1 ? s.from : upper && upper.half > 0.3 * head && upper.at + upper.half > 0.9 ? upper.at - upper.half : NOT_THERE;
    if (from >= 1) return [null, []];
    const edge = isLeft ? 1 : mw - 2;
    const above = (e: End) => e.at + e.half < from && !(out(isLeft) && e.at < chin);
    const traces = stretches(mh, (y) => mask[y * mw + edge]! > TRACE)
      .map(([p, q]): End => ({ at: (p + q) / 2 / mh, half: (q - p) / 2 / mh, rise: 0 }))
      .filter(above);
    const clear = cut.find((e) => e.half > 0.1 * head && above(e));
    const hand = clear ?? traces.find((e) => e.half > 0.07 * head);
    if (!hand || joined(hand, isLeft) !== false) return [null, traces];
    const half = Math.min(hand.half, 0.3 * head);
    const wide = Math.max(half, 0.23 * head);
    const far = Math.max(0.4 * head, s.reach - wide);
    return [{ at: hand.at, half, inside: clear ? 0 : WRIST, from, to: Math.max(hand.at + 0.5 * head, Math.min(1, from + 0.6 * head)), out: far, wide, grown: 1 }, traces];
  };
  const [bendLeft, bendRight] = [bend(true), bend(false)];

  const tops = stretches(mw, (x) => on(x, 1))
    .map(([p, q]): Top => {
      const wide = ((q - p) / mw) * aspect;
      const isHead = shape.x > p / mw - 0.02 && shape.x < q / mw + 0.02;
      // the top of a head is part of an oval; anything else that is cut off up there is a hand, and ends soon
      const rise = isHead ? 0.6 * head * (1 - Math.sqrt(1 - Math.min(1, wide / (head * 1.02)) ** 2)) : 0.42 * wide;
      return { at: (p + q) / 2 / mw, half: wide / 2, rise: Math.max(0.012, rise), hair: isHead ? Math.max(0, rise - 0.26 * head) : null };
    })
    .filter((t) => t.half > 0.01)
    .sort((p, q) => q.half - p.half)
    .slice(0, MOST_TOPS);

  const middle = Math.min(0.9, Math.max(0.1, (p[0] + p[1]) / 2));
  const foot = (i: 0 | 1): Foot => {
    const way = i ? 1 : -1;
    const half = Math.max(0.02, (p[i] - middle) * way * aspect);
    const slope = ((p[i] - q[i]) * way * aspect * mh) / (low - higher);
    return { half, slope: Math.min(2, Math.max(0.03, slope)), more: Math.max(0.02, ARM * head - half) };
  };
  const leaves = (x: number) => 1 - (1 - Math.min(1, Math.max(0, (CUT[0] - x / shape.width) / (CUT[0] - CUT[1])))) ** 3;
  const oval = out(true) || out(false) ? { x: shape.x, y: shape.top + 0.66 * head, rx: 0.5 * head, ry: 0.66 * head } : null;
  return { left, right, arms, bends: [bendLeft[0], bendRight[0]], traces: [bendLeft[1], bendRight[1]], tops, middle, feet: [foot(0), foot(1)], head: oval, leaves: [leaves(shape.x), leaves(1 - shape.x)] };
}

/** The same, a moment later: it follows what is seen, without shaking when the outline does. */
export function steadier(was: Beyond | null, now: Beyond, dt: number): Beyond {
  if (!was) return now;
  const k = 1 - Math.exp(-dt / 0.22);
  const mix = (p: number, q: number) => p + (q - p) * k;
  const side = (p: Side, q: Side): Side => ({ from: q.from, slope: mix(p.slope, q.slope), reach: mix(p.reach, q.reach), round: mix(p.round, q.round) });
  // Where something is cut off along an edge has to be exact, or it would come apart there; only how far it goes may lag.
  // Less of it cut off is less of it out there, at once: a head that leans back must not wear its old crown as a hat.
  // (The top of a head grows as the square of the width it is cut at.)
  const ends = <T extends End>(p: T[], q: T[], grows: (t: T) => number): T[] =>
    q.map((t) => {
      const same = p.find((o) => Math.abs(o.at - t.at) < 0.06);
      return same ? { ...t, rise: mix(same.rise * Math.min(2, t.half / same.half) ** grows(t), t.rise) } : t;
    });
  // An arm grows out of the hand in a moment, and draws back into it when the hand turns out to hang together with them.
  const sprout = 1 - Math.exp(-dt / 0.06);
  const bend = (i: 0 | 1): Bend | null => {
    const [p, q] = [was.bends[i], now.bends[i]];
    if (q) return p ? { ...q, to: mix(p.to, q.to), out: mix(p.out, q.out), wide: mix(p.wide, q.wide), grown: p.grown + (1 - p.grown) * sprout } : { ...q, grown: sprout };
    const hand = p && p.grown > 0.05 && now.traces[i].find((e) => Math.abs(e.at - p.at) < e.half + 0.06);
    return hand ? { ...p, grown: p.grown * (1 - sprout) } : null;
  };
  const foot = (p: Foot, q: Foot): Foot => ({ half: q.half, slope: mix(p.slope, q.slope), more: mix(p.more, q.more) });
  return {
    left: side(was.left, now.left),
    right: side(was.right, now.right),
    arms: [ends(was.arms[0], now.arms[0], () => 1), ends(was.arms[1], now.arms[1], () => 1)],
    bends: [bend(0), bend(1)],
    traces: now.traces,
    tops: ends(was.tops, now.tops, (t) => (t.hair === null ? 1 : 2)),
    middle: now.middle,
    feet: [foot(was.feet[0], now.feet[0]), foot(was.feet[1], now.feet[1])],
    head: now.head,
    leaves: [mix(was.leaves[0], now.leaves[0]), mix(was.leaves[1], now.leaves[1])],
  };
}

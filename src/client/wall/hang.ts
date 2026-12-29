// Where the string of lamps hangs: how a cable with lamps on it sags between its hooks, and where each lamp is on it.
// Nothing is drawn here (Garland.tsx, cable.ts), so that the painter of the room can ask as well.

/** Three brass hooks across the wall, the outer ones just inside its corners. */
export const HOOKS = [88, 800, 1512] as const;
const HOOK_Y = 13;
const ROW = 32; // from one row of hooks to the next
const REST = 7; // how far below the middle of a hook the cable lies in it
const PER_ROW = 44;
const MOST_ROWS = 3;
/** How far each stretch sags. Nobody hangs up six the same. */
const SLACK = [
  [38, 35],
  [42, 40],
  [45, 44],
] as const;

export interface Lamp {
  day: string;
  i: number;
  row: number;
  /** where the cable goes through it */
  x: number;
  y: number;
  size: number;
  /** how far out of true it hangs, in degrees */
  turn: number;
  /** which of the bulbs it is */
  kind: number;
  /** on a crowded string every other lamp hangs from a short lead */
  lead: number;
}

export interface Row {
  hooks: { x: number; y: number }[];
  /** the cable from the first hook to the last, one point to every unit across */
  y: Float32Array;
  from: number;
}

export interface Hung {
  lamps: Lamp[];
  rows: Row[];
  /** how thick the cable is: a finer one for a string of many small lamps */
  thick: number;
  /** how far down the lowest lamp reaches */
  foot: number;
}

/** The same small accident every time for the same lamp, from -1 to 1. */
const chance = (i: number, n: number) => {
  const v = Math.sin(i * 127.1 + n * 311.7 + 7.3) * 43758.5453;
  return (v - Math.floor(v)) * 2 - 1;
};

/** One stretch of cable between two hooks, with lamps at `loads`. Its own weight and theirs pull it down; its length does not change. */
function stretch(span: number, sag: number, loads: { at: number; weight: number }[], seed: number): Float32Array {
  const pull = new Float32Array(span + 1).fill(1);
  for (const l of loads) {
    // a thick cloth cable does not fold at a lamp: it bends over a few units
    for (let i = Math.max(0, Math.floor(l.at - 6)); i <= Math.min(span, l.at + 6); i++) pull[i]! += (l.weight / 4.5) * Math.exp(-(((i - l.at) / 2.55) ** 2));
  }
  // the pull added up twice is the shape it hangs in
  const y = new Float32Array(span + 1);
  let slope = 0;
  for (let i = 1; i <= span; i++) {
    slope -= pull[i - 1]!;
    y[i] = y[i - 1]! + slope;
  }
  const tilt = y[span]! / span;
  let bend = 0;
  for (let i = 0; i <= span; i++) {
    y[i]! -= tilt * i;
    if (i) bend += (y[i]! - y[i - 1]!) ** 2;
  }
  // tight enough that this shape is as long as the cable is
  const long = (8 / 3) * (sag / span) ** 2 * span;
  const tight = Math.sqrt(bend / (2 * long));
  for (let i = 0; i <= span; i++) {
    // it remembers being rolled up, and is never quite smooth
    const kept = 0.55 * Math.sin(i / 19 + seed) + 0.4 * Math.sin(i / 7.3 + seed * 2.1);
    y[i] = y[i]! / tight + kept * Math.min(1, i / 40, (span - i) / 40);
  }
  return y;
}

let last: { days: string[]; hung: Hung } | null = null;

/** Hang the string up: one lamp for each day, never more than three rows, closer and smaller as the years go by. */
export function hang(days: string[]): Hung {
  if (last?.days === days) return last.hung;
  const n = days.length;
  const rows = Math.min(MOST_ROWS, Math.ceil(n / PER_ROW));
  const per = Math.max(PER_ROW, Math.ceil(n / MOST_ROWS));
  const [first, , end] = HOOKS;
  // how closely they hang on a full row, and how big they can be then
  const size = Math.min(rows > 1 ? 0.8 : 1, Math.max(0.42, (((end - first) * 0.95) / (per - 1) / 32) ** 0.62));
  const hung: Hung = { lamps: [], rows: [], thick: 0.4 + 0.6 * size, foot: 0 };
  for (let row = 0; row < rows; row++) {
    const start = row * per;
    const count = Math.min(per, n - start);
    // a short string is gathered toward the middle; it spreads out as it fills
    const spread = Math.min(1, 0.12 + count / 26) * 0.95;
    const gap = ((end - first) * spread) / Math.max(1, count - 1);
    const crowded = gap < 17 * size;
    // the lamps of a full second row hang between those of the first, not under them
    const aside = row % 2 ? (gap / 2) * (count / per) ** 4 : 0;
    const lamps: Lamp[] = [];
    for (let k = 0; k < count; k++) {
      const i = start + k;
      // the very first lamp hangs from the middle hook
      const x = 800 + aside + (k - (count - 1) / 2) * gap + (count > 1 ? chance(i, 1) * Math.min(1.8, gap * 0.08) : 0);
      const lead = crowded && k % 2 ? 26 * size + chance(i, 4) * 1.5 : 0;
      lamps.push({ day: days[i]!, i, row, x, y: 0, size, turn: chance(i, 2) * 3.2, kind: (i * 3 + (i >> 2)) % 4, lead });
    }
    const top = HOOK_Y + row * ROW;
    const y = new Float32Array(end - first + 1);
    for (let s = 0; s < 2; s++) {
      const [a, b] = [HOOKS[s]!, HOOKS[s + 1]!];
      const loads = lamps.filter((l) => l.x >= a && l.x < b).map((l) => ({ at: l.x - a, weight: 13 * size * size }));
      y.set(stretch(b - a, SLACK[row]![s]!, loads, row * 2.3 + s * 1.1), a - first);
    }
    // over a hook it bends too, and lies a little lower than where the two lines would meet
    for (let pass = 0; pass < 3; pass++) for (let i = 1; i < y.length - 1; i++) y[i] = (y[i - 1]! + 2 * y[i]! + y[i + 1]!) / 4;
    for (let i = 0; i < y.length; i++) y[i]! += top + REST;
    for (const l of lamps) {
      l.y = y[Math.round(l.x) - first]!;
      hung.foot = Math.max(hung.foot, l.y + l.lead + 36 * size);
    }
    hung.rows.push({ hooks: HOOKS.map((x) => ({ x, y: top })), y, from: first });
    hung.lamps.push(...lamps);
  }
  last = { days, hung };
  return hung;
}

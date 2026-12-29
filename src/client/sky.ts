// The light in the room. It follows the hour of day where each person is, and it is drawn the way a poster
// would draw it: each part of the day is one flat colour, with the sun or the moon crossing it as a single
// big disc. Nothing here knows where anyone is, only what their clock says.

export interface Sky {
  /** the hour of day, 0–24, where this person is */
  hour: number;
  /** the flat colour of this person's side of the wall at this hour */
  ground: string;
  /** the flat colour of the floor under it */
  floor: string;
  /** what to write with on the wall, and on the floor: whichever of white and ink reads better there */
  ink: string;
  floorInk: string;
  /** the sun, or the moon, on its way across this person's side */
  orb: { color: string; /** -1 at its rising … 1 at its setting */ across: number; /** 0 on the horizon … 1 at its highest */ up: number; moon: boolean; /** how much of the moon is lit, 0–1 */ lit: number };
  /** "early evening" */
  part: string;
  /** "7:42 pm" */
  clock: string;
}

export const INK = "#14121c";
export const WHITE = "#ffffff";
const MOON = "#fff27a";

/** One part of the day: its wall, its floor, and its sun. Every colour is flat and none of them is beige. */
interface Part {
  until: number;
  name: string;
  ground: string;
  floor: string;
  sun: string;
}

const NIGHT = { ground: "#1b1a6b", floor: "#100f47", sun: MOON };
const DAY: Part[] = [
  { until: 4.5, name: "the middle of the night", ...NIGHT },
  { until: 6.5, name: "first light", ground: "#5b2bd6", floor: "#3c17a3", sun: "#ff6fa8" },
  { until: 11.5, name: "morning", ground: "#ffc400", floor: "#ff8a00", sun: "#ff4a1c" },
  { until: 13.5, name: "midday", ground: "#1e9bff", floor: "#0a5fd0", sun: "#ffe500" },
  { until: 17, name: "afternoon", ground: "#00a896", floor: "#00695c", sun: "#ffe500" },
  { until: 19.5, name: "early evening", ground: "#ff6b1a", floor: "#d93210", sun: "#ffe14d" },
  { until: 22.5, name: "evening", ground: "#b5179e", floor: "#7a0f8c", sun: "#ff9f1c" },
  { until: 24.01, name: "late at night", ...NIGHT },
];

const SUNRISE = 5.9;
const SUNSET = 19.2;
/** the moon is up from a little after sunset until a little before sunrise */
const MOONRISE = SUNSET + 0.9;
const MOONSET = SUNRISE - 0.6;

// ---------------------------------------------------------------- reading one colour against another

/** How bright a colour is to the eye, 0 (black) to 1 (white), as WCAG measures it. */
export function luminance(hex: string): number {
  const n = parseInt(hex.replace("#", ""), 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
}

/** The WCAG contrast ratio between two colours, 1 (the same) to 21 (black on white). */
export function contrast(a: string, b: string): number {
  const la = luminance(a);
  const lb = luminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const hexOf = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
const partsOf = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** This colour, taken only as far towards `ink` as it has to be to be read on `ground`. */
export function readable(colour: string, ground: string, ink: string, least: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(colour)) return ink;
  const [from, to] = [partsOf(colour), partsOf(ink)];
  for (let k = 0; k < 1; k += 0.06) {
    const c = hexOf(from.map((v, i) => v + (to[i]! - v) * k));
    if (contrast(c, ground) >= least) return c;
  }
  return ink;
}

const inkCache = new Map<string, string>();
const fmtCache = new Map<string, Intl.DateTimeFormat>();

function formatterFor(zone?: string): Intl.DateTimeFormat {
  const key = zone ?? "";
  let fmt = fmtCache.get(key);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat("en-GB", { timeZone: zone, hour: "numeric", minute: "numeric", hourCycle: "h23" });
    fmtCache.set(key, fmt);
  }
  return fmt;
}

/** White or ink: whichever reads better on this colour. Chosen by the ratio, never by eye. */
export function inkOn(ground: string): string {
  const cached = inkCache.get(ground);
  if (cached) return cached;
  if (!/^#[0-9a-fA-F]{6}$/.test(ground)) return INK;
  const out = contrast(WHITE, ground) >= contrast(INK, ground) ? WHITE : INK;
  if (inkCache.size > 256) inkCache.clear();
  inkCache.set(ground, out);
  return out;
}

// ---------------------------------------------------------------- the hour

/** How far the moon is through its month on this date: 0 new, a quarter half lit and growing, a half full, up to 1. */
export function moonAge(t: number): number {
  const synodic = 29.530588853;
  const newMoon = Date.UTC(2000, 0, 6, 18, 14);
  return ((((t - newMoon) / 86400000) % synodic) + synodic) % synodic / synodic;
}

/** How much of the moon is lit on this date, 0 (new) to 1 (full). */
export function moonLit(t: number): number {
  return (1 - Math.cos(2 * Math.PI * moonAge(t))) / 2;
}

/** The hour of day (0–24) in a time zone, and how a person would say it. */
export function hourIn(t: number, tz?: string): { hour: number; clock: string } {
  const read = (zone?: string) => {
    const parts = formatterFor(zone).formatToParts(new Date(t));
    let h = 0;
    let m = 0;
    for (const p of parts) {
      if (p.type === "hour") h = Number(p.value);
      else if (p.type === "minute") m = Number(p.value);
    }
    return { h, m };
  };
  let hm;
  try {
    hm = read(tz);
  } catch {
    hm = read(undefined);
  }
  const h12 = hm.h % 12 || 12;
  return { hour: hm.h + hm.m / 60, clock: `${h12}:${String(hm.m).padStart(2, "0")} ${hm.h < 12 ? "am" : "pm"}` };
}

function partAt(hour: number): Part {
  return DAY.find((p) => hour < p.until) ?? DAY[0]!;
}

export function partOfDay(hour: number): string {
  return partAt(hour).name;
}

/** The sky at one hour of day. `t` is only used for the phase of the moon. */
export function skyAt(hour: number, t = Date.now(), clock = ""): Sky {
  const h = ((hour % 24) + 24) % 24;
  const part = partAt(h);
  const moon = h < MOONSET || h > MOONRISE;
  // where the sun (or the moon) is on its way across: 0 as it rises, 1 as it sets
  const way = moon ? ((h - MOONRISE + 24) % 24) / (24 - MOONRISE + MOONSET) : Math.min(1, Math.max(0, (h - SUNRISE) / (SUNSET - SUNRISE)));
  return {
    hour: h,
    ground: part.ground,
    floor: part.floor,
    ink: inkOn(part.ground),
    floorInk: inkOn(part.floor),
    orb: { color: moon ? MOON : part.sun, across: way * 2 - 1, up: Math.sin(Math.PI * way), moon, lit: moonLit(t) },
    part: part.name,
    clock,
  };
}

/** The sky right now for someone in `tz`. */
export function skyFor(t: number, tz?: string, forcedHour?: number | null): Sky {
  if (forcedHour != null && Number.isFinite(forcedHour)) {
    const h = ((forcedHour % 24) + 24) % 24;
    const hh = Math.floor(h);
    const mm = Math.round((h - hh) * 60);
    return skyAt(h, t, `${hh % 12 || 12}:${String(mm).padStart(2, "0")} ${hh < 12 ? "am" : "pm"}`);
  }
  const { hour, clock } = hourIn(t, tz);
  return skyAt(hour, t, clock);
}

export function deviceZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone;
  } catch {
    return undefined;
  }
}

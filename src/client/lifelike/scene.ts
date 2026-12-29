// The lifelike room's light, worked out from the two clocks. Nothing here draws anything: it says which lights are
// on, in what colour and how strongly, and paint.ts mixes the rendered pictures of them (see art/empty.py).
//
// The idea is the same as it always was: each side of the room is lit by the sky of the person on that side.
import type { Sky } from "../sky";

export type RGB = [number, number, number];

export { EYE_D, EYE_Y, EYE_Z, HALF_W, SIDE_WINDOW, TABLE_Z, UNITS, VIEW } from "../../shared/camera";

/** the lights that were rendered. (A lamp is furniture: it stands anywhere, and its light is worked out where it is.) */
export const LIGHT_NAMES = ["sideA", "sideB", "faceA", "faceB", "film", "string", "fill"] as const;
export type LightName = (typeof LIGHT_NAMES)[number];

// ---- the sky at each hour --------------------------------------------------------------------------------------

interface Key {
  h: number;
  /** the sky overhead, half way down, and at the horizon (as seen, #rrggbb) */
  high: string;
  mid: string;
  low: string;
  /** the light it gives, and how much of it */
  light: RGB;
  power: number;
  sun: RGB;
  sunPower: number;
}

const NIGHT = { high: "#060a1c", mid: "#0c1530", low: "#18233f", light: [0.34, 0.47, 0.9] as RGB, power: 0.07, sun: [0.5, 0.62, 1] as RGB, sunPower: 0 };
const KEYS: Key[] = [
  { h: 0, ...NIGHT },
  { h: 4.4, ...NIGHT, low: "#26305a" },
  { h: 5.3, high: "#1a2858", mid: "#54568f", low: "#c58a90", light: [0.62, 0.6, 0.95], power: 0.2, sun: [1, 0.4, 0.2], sunPower: 0 },
  { h: 6.2, high: "#3f60a0", mid: "#b39cb4", low: "#ffb684", light: [1, 0.76, 0.66], power: 0.5, sun: [1, 0.45, 0.18], sunPower: 0.7 },
  { h: 7.4, high: "#5c93cd", mid: "#a8c8df", low: "#ffe2b8", light: [1.02, 0.95, 0.89], power: 0.85, sun: [1, 0.68, 0.38], sunPower: 1.25 },
  { h: 9.5, high: "#3d84ce", mid: "#7cb3e1", low: "#cfe6f2", light: [1.0, 0.98, 0.95], power: 1.02, sun: [1, 0.87, 0.67], sunPower: 1.7 },
  { h: 13, high: "#2d76c7", mid: "#6aaade", low: "#c3dff0", light: [0.98, 0.99, 0.98], power: 1.1, sun: [1, 0.94, 0.82], sunPower: 1.9 },
  { h: 16.4, high: "#3d80c3", mid: "#8ab7da", low: "#f0e4c6", light: [1.02, 0.97, 0.9], power: 0.98, sun: [1, 0.82, 0.56], sunPower: 1.7 },
  { h: 18, high: "#4a72b0", mid: "#d5aa94", low: "#ffc274", light: [1, 0.84, 0.68], power: 0.78, sun: [1, 0.58, 0.25], sunPower: 1.45 },
  { h: 19.1, high: "#34457f", mid: "#b46c82", low: "#ff8d50", light: [1, 0.63, 0.53], power: 0.42, sun: [1, 0.36, 0.13], sunPower: 0.55 },
  { h: 20, high: "#182250", mid: "#483f7a", low: "#ad6079", light: [0.66, 0.52, 0.86], power: 0.18, sun: [1, 0.3, 0.1], sunPower: 0 },
  { h: 21.2, high: "#0a112e", mid: "#19214c", low: "#37386a", light: [0.4, 0.48, 0.9], power: 0.09, sun: [0.5, 0.62, 1], sunPower: 0 },
  { h: 24, ...NIGHT },
];

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mix3 = (a: RGB, b: RGB, t: number): RGB => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
export const rgb = (hex: string): RGB => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const smooth = (lo: number, hi: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

export interface Air {
  high: RGB;
  mid: RGB;
  low: RGB;
  light: RGB;
  power: number;
  sun: RGB;
  sunPower: number;
}

/** The sky at an hour of day: it turns from one hour into the next without a step. */
export function airAt(hour: number): Air {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < KEYS.length - 2 && KEYS[i + 1]!.h <= h) i++;
  const a = KEYS[i]!;
  const b = KEYS[i + 1]!;
  const t = (h - a.h) / (b.h - a.h);
  return {
    high: mix3(rgb(a.high), rgb(b.high), t),
    mid: mix3(rgb(a.mid), rgb(b.mid), t),
    low: mix3(rgb(a.low), rgb(b.low), t),
    light: mix3(a.light, b.light, t),
    power: mix(a.power, b.power, t),
    sun: mix3(a.sun, b.sun, t),
    sunPower: mix(a.sunPower, b.sunPower, t),
  };
}

/** The way the sun's (or the moon's) light travels into the room through the window on one side, in metres. */
export function beam(sky: Sky, side: "a" | "b"): RGB {
  const { across, up } = sky.orb;
  // low and long across the wall when it rises and sets, short and steep onto the table at noon
  const turn = ((44 - 12 * across) * Math.PI) / 180;
  const fall = ((9 + 44 * up) * Math.PI) / 180;
  const flat = Math.cos(fall);
  return [flat * Math.sin(turn) * (side === "a" ? 1 : -1), flat * Math.cos(turn), -Math.sin(fall)];
}

// ---- the whole room -------------------------------------------------------------------------------------------

export interface Scene {
  a: Sky;
  b: Sky;
  /** how many lamps are on the string */
  lamps: number;
  /** 0 the lights are up … 1 they are down for a film */
  film: number;
  /** the colour the film is giving off right now */
  filmLight: RGB;
  /** how big each lit rectangle on the wall is, against its size on the first day (0: not there) */
  faceA: number;
  faceB: number;
  screen: number;
  /** how many lamps are on */
  lit: number;
}

export interface Mood {
  lights: Record<LightName, RGB>;
  /** the light of a lamp that is on */
  lamp: RGB;
  sunA: { dir: RGB; light: RGB };
  sunB: { dir: RGB; light: RGB };
  exposure: number;
  /** how bright something white on the wall looks, about, from 0 to 0.8 on a clear day */
  onPaper: number;
}

/** What each rendered light does to the wall and the table at strength 1 (worked out by art/pack.py). */
export type Averages = Record<LightName, { wall: number; table: number }>;
/** The same for a lamp, about, wherever it stands. */
const LAMP_ON_WALL = 0.11;

const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const scale = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const plus = (a: RGB, b: RGB): RGB => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];

/** How a camera shows this much light (as in gl/light.ts). */
const tone = (x: number) => Math.min(1, Math.max(0, (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14))) ** (1 / 2.2);

const WARM: RGB = [1, 0.6, 0.29];
const LAMPS: RGB = [1, 0.62, 0.3];

export function moodOf(s: Scene, avg: Averages): Mood {
  const up = 1 - s.film; // with a film on, the curtains are drawn and the lamps are low
  const side = (sky: Sky) => {
    const air = airAt(sky.hour);
    const moonlight = sky.orb.moon ? 0.16 * sky.orb.up * sky.orb.lit : 0;
    const sun: RGB = sky.orb.moon ? scale([0.55, 0.68, 1], moonlight) : scale(air.sun, air.sunPower * 2.3);
    return { air, sun };
  };
  const A = side(s.a);
  const B = side(s.b);
  const draw = 0.03 + 0.97 * up;
  // sunlight that comes in is thrown about the room once it lands, so it also lifts that side's soft light
  const softA = scale(plus(scale(A.air.light, A.air.power), scale(A.sun, 0.1)), draw);
  const softB = scale(plus(scale(B.air.light, B.air.power), scale(B.sun, 0.1)), draw);
  const day = (A.air.power + B.air.power) / 2;
  const dusk = 1 - smooth(0.2, 0.8, day);
  // (a lamp that is on by day is only seen to be on)
  const lamp = scale(WARM, (0.3 + 0.6 * dusk) * (0.06 + 0.94 * up));
  const string = scale(LAMPS, Math.min(0.62, s.lamps ? 0.4 + s.lamps * 0.007 : 0) * (0.3 + 0.7 * dusk) * (0.16 + 0.84 * up));
  const fill = plus(scale(plus(softA, softB), 0.1), scale(WARM, 0.035 * dusk * up));
  const lights: Record<LightName, RGB> = {
    sideA: softA,
    sideB: softB,
    faceA: scale(A.air.light, A.air.power * s.faceA * 0.5 * draw),
    faceB: scale(B.air.light, B.air.power * s.faceB * 0.5 * draw),
    film: scale(s.filmLight, s.film * s.screen),
    string,
    fill,
  };
  // the eye opens up in the dark, but not all the way: night should still look like night
  let onWall = 0;
  for (const n of LIGHT_NAMES) onWall += lum(lights[n]) * avg[n].wall;
  onWall += lum(lamp) * LAMP_ON_WALL * Math.min(3, s.lit);
  const seen = Math.max(0.004, onWall * 0.62);
  // and with a film on, it stays on the film: the room sinks into the dark round it
  const exposure = Math.min(7, (0.3 + 0.1 * smooth(0.1, 0.8, day)) * seen ** -0.74) * (1 - 0.72 * s.film);
  // (the same as PAPER in gl/room.ts, but for all of the wall at once)
  const each = [0, 1, 2].map((c) => LIGHT_NAMES.reduce((sum, n) => sum + lights[n][c]! * avg[n].wall, lamp[c]! * LAMP_ON_WALL * Math.min(3, s.lit)));
  const seenAs = each.map((v) => Math.min(1, tone(v * exposure) / 0.95)) as RGB;
  const even = (0.3 * seenAs[0] + 0.6 * seenAs[1] + 0.1 * seenAs[2]) ** 0.66;
  const onPaper = even * (1 - 0.2 * even); // (it is not lit evenly: what is bright already gets no brighter)
  return {
    lights,
    lamp,
    onPaper,
    sunA: { dir: beam(s.a, "a"), light: scale(A.sun, up * up) },
    sunB: { dir: beam(s.b, "b"), light: scale(B.sun, up * up) },
    exposure,
  };
}

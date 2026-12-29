// What is outside a window: a real lake and its hills (photographed at ten hours of a day, see art/outside.py), under
// that person's own sky. The land of one hour fades into that of the next and always lies in the light of its sky; the
// sun, the moon at tonight's phase, the stars that stand there on this date, the clouds and a few far windows are put in
// where they are now. It is nobody's view in particular: the room knows what time it is where you are, never where that is.
import { moonAge, skyAt } from "../sky";
import { airAt, type RGB } from "./scene";
import made from "./outside/outside.json";

type Side = "a" | "b";

/** where the horizon is in the picture, from the top */
export const HORIZON = made.horizon;
/** degrees across */
const WIDE = made.wide;

// ---- the hours -------------------------------------------------------------------------------------------------

/** One hour of a view: which photograph of the land, how bright it lies, and how much the sun or moon glitters on the lake. */
interface Hour {
  h: number;
  land: string;
  /** against its sky */
  k: number;
  glitter: number;
}
/** The sun is always in the picture, from the left at its rising to the right at its setting, so the land is lit from behind when it is low. */
export const HOURS: Record<Side, Hour[]> = {
  a: [
    { h: 0, land: "moon_noon", k: 0.62, glitter: 1 },
    { h: 4.7, land: "moon_noon", k: 0.62, glitter: 1 },
    { h: 5.5, land: "dawn", k: 0.8, glitter: 0.4 },
    { h: 6.1, land: "sunrise", k: 1, glitter: 1 },
    { h: 7.3, land: "sunrise", k: 1.15, glitter: 1 },
    { h: 9, land: "mid_morning", k: 1.15, glitter: 0.8 },
    { h: 11, land: "noon", k: 1.15, glitter: 0.35 },
    { h: 13, land: "noon", k: 1.15, glitter: 0.35 },
    { h: 14.8, land: "afternoon", k: 1.0, glitter: 0.4 },
    { h: 17.3, land: "mid_morning", k: 1.1, glitter: 0.9 },
    { h: 18.9, land: "dawn", k: 0.95, glitter: 1 },
    { h: 19.7, land: "dawn", k: 0.8, glitter: 0.3 },
    { h: 20.4, land: "dusk_1", k: 0.62, glitter: 0.6 },
    { h: 21.3, land: "moon_noon", k: 0.62, glitter: 1 },
    { h: 24, land: "moon_noon", k: 0.62, glitter: 1 },
  ],
  b: [
    { h: 0, land: "moon_noon", k: 0.42, glitter: 1 },
    { h: 4.7, land: "moon_noon", k: 0.42, glitter: 1 },
    { h: 5.5, land: "dusk_2", k: 0.8, glitter: 0.4 },
    { h: 6.3, land: "dusk_1", k: 1, glitter: 1 },
    { h: 8, land: "afternoon", k: 1.2, glitter: 0.3 },
    { h: 10.5, land: "noon", k: 1.25, glitter: 0.3 },
    { h: 13, land: "noon", k: 1.25, glitter: 0.3 },
    { h: 15.7, land: "late_afternoon", k: 1.25, glitter: 0 },
    { h: 17.2, land: "late_afternoon", k: 1.2, glitter: 0.2 },
    { h: 18.6, land: "sunset", k: 1.5, glitter: 0.1 },
    { h: 19.6, land: "dusk_2", k: 0.68, glitter: 0.3 },
    { h: 20.4, land: "dusk_1", k: 0.55, glitter: 0.6 },
    { h: 21.3, land: "moon_noon", k: 0.42, glitter: 1 },
    { h: 24, land: "moon_noon", k: 0.42, glitter: 1 },
  ],
};

/** The two keys an hour lies between, and how far it is from the one to the other. */
export function between<K extends { h: number }>(keys: K[], hour: number): [K, K, number] {
  const h = ((hour % 24) + 24) % 24;
  let i = 0;
  while (i < keys.length - 2 && keys[i + 1]!.h <= h) i++;
  const [a, b] = [keys[i]!, keys[i + 1]!];
  return [a, b, Math.min(1, Math.max(0, (h - a.h) / (b.h - a.h)))];
}

const SKIES = [...made.sky.keys.map((k, i) => ({ ...k, i })), { h: 24, most: made.sky.keys[0]!.most, i: 0 }];

// ---- windows a long way off ------------------------------------------------------------------------------------

/** Where they are in the picture (across, and down, 0–1), how bright, when the lamp is lit and when they go to bed. */
type Home = [x: number, y: number, bright: number, on: number, off: number];
const HOMES: Record<Side, Home[]> = {
  a: [
    [0.083, 0.7336, 0.5, 18.9, 23.4], [0.0905, 0.7341, 0.8, 19.4, 0.6], [0.094, 0.7338, 0.45, 19.1, 22.3], [0.231, 0.7298, 0.4, 19.6, 23.9],
    [0.446, 0.7322, 0.5, 19.2, 1.4], [0.4525, 0.7325, 0.9, 18.8, 5.6], [0.457, 0.7321, 0.55, 19.5, 23.1], [0.4635, 0.7326, 0.4, 20.1, 0.2],
    [0.548, 0.7836, 1, 19, 23.7], [0.5515, 0.7843, 0.6, 19.7, 22.6], [0.742, 0.7365, 0.5, 19.3, 6.1], [0.751, 0.7363, 0.4, 19.5, 23],
  ],
  b: [
    [0.118, 0.7918, 0.9, 19, 23.5], [0.124, 0.7925, 0.5, 19.4, 22.4], [0.1865, 0.7955, 0.45, 19.8, 1.1], [0.372, 0.7852, 0.5, 19.2, 23.2],
    [0.6105, 0.8012, 1, 18.9, 0.4], [0.6155, 0.8003, 0.5, 19.5, 23], [0.6235, 0.8016, 0.7, 19.1, 5.8], [0.742, 0.7834, 0.4, 19.7, 22.8],
    [0.889, 0.7785, 0.6, 19.3, 6], [0.8945, 0.7779, 0.45, 19, 23.8], [0.962, 0.7576, 0.4, 19.6, 0.9],
  ],
};
const lampOf = ([, , bright, on, off]: Home, h: number) => {
  const since = (h - on + 24) % 24;
  const left = (off - h + 24) % 24;
  return since + left < 24.001 && since < (off - on + 24) % 24 ? bright * Math.min(1, since * 30, left * 30) : 0;
};

// ---- the stars -------------------------------------------------------------------------------------------------

/** Right ascension and declination in radians, brightness, and how red: the real ones. */
const STARS = (() => {
  const raw = Uint8Array.from(atob(made.stars), (c) => c.charCodeAt(0));
  const v = new Uint16Array(raw.buffer);
  const out: [number, number, number, number][] = [];
  for (let i = 0; i < v.length; i += 4) out.push([(v[i]! / 65535) * 2 * Math.PI, (v[i + 1]! / 65535) * Math.PI - Math.PI / 2, (v[i + 2]! / 65535) * 9 - 2, v[i + 3]! / 65535]);
  return out;
})();
/** The window looks south from somewhere in the north, so that Orion and the summer stars both go by. */
const NORTH = (66 * Math.PI) / 180;

/** The stars in the picture at an hour on a date: across and down (0–1), magnitude, redness. */
export function starsAt(hour: number, t: number): [number, number, number, number][] {
  const days = (t - Date.UTC(2000, 8, 22, 17, 0)) / 86400000;
  const turn = ((hour + (24 * (days % 365.2422)) / 365.2422) / 24) * 2 * Math.PI;
  const out: [number, number, number, number][] = [];
  for (const [ra, dec, mag, red] of STARS) {
    const a = turn - ra;
    const up = Math.asin(Math.sin(NORTH) * Math.sin(dec) + Math.cos(NORTH) * Math.cos(dec) * Math.cos(a));
    if (up < 0) continue;
    const way = Math.atan2(Math.sin(a), Math.cos(a) * Math.sin(NORTH) - Math.tan(dec) * Math.cos(NORTH));
    const x = 0.5 + (way * 180) / Math.PI / WIDE;
    const y = HORIZON - ((up * 180) / Math.PI / WIDE) * (made.w / made.h);
    if (x > -0.01 && x < 1.01 && y > -0.01) out.push([x, y, mag, red]);
  }
  return out;
}

// ---- what is in the sky now ------------------------------------------------------------------------------------

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const lin = (v: number) => (v < 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const mul = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];

/** Where the sun or the moon is seen (0–1 across and down): sky.ts moves them, and their light falls into the room from there. */
export function orbAt(hour: number): { x: number; y: number; moon: boolean; up: number; across: number } {
  const { across, up, moon } = skyAt(hour, 0).orb;
  const [rise, set] = [5.9, 19.2]; // before it rises and after it sets, the sun goes on below the hills
  const under = moon ? 0 : Math.max(0, rise - hour, hour - set);
  return { x: 0.5 + across * 0.34, y: HORIZON - up * HORIZON * 0.74 - (moon ? 24 : -4) / 576 + (under * 11) / (WIDE * 0.75), moon, up, across };
}

/** How cloudy it is, 0–1: it comes and goes over hours, each window has its own, and both of you see the same two; it is nobody's real weather. */
export function cloudsAt(side: Side, t: number): number {
  const at = (n: number) => {
    const s = Math.sin(n * 127.1 + (side === "a" ? 11.7 : 47.3)) * 43758.5453;
    return s - Math.floor(s);
  };
  const h = t / 3_600_000 / 5.5;
  const i = Math.floor(h);
  return clamp(0.08 + 0.8 * mix(at(i), at(i + 1), smooth(0, 1, h - i)));
}
/** Degrees the clouds go in a second. */
const WIND = { a: 0.011, b: 0.008 };

// ---- the painter -----------------------------------------------------------------------------------------------

const VERT = `#version 300 es
in vec2 p; out vec2 uv;
void main(){ uv = vec2(p.x * .5 + .5, .5 - p.y * .5); gl_Position = vec4(p, 0., 1.); }`;

const f = (n: number) => n.toFixed(5);
const SHARED = `
const float WIDE = ${f(WIDE)};
const float TALL = ${f((WIDE * made.h) / made.w)};
const float HZ = ${f(HORIZON)};
const vec4 LAND = vec4(${f(made.land.top / made.h)}, ${f(made.land.h / made.h)}, 0., 0.);
uniform sampler2D uClouds, uShape;
uniform vec3 uCloud; // how far the clouds have gone, how many there are, how bright their light is
float upAt(float y){ return (HZ - y) * TALL; }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p){
  vec2 i = floor(p), g = fract(p); g = g * g * (3. - 2. * g);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), g.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), g.x), g.y);
}
// how much cloud there is somewhere, and how light it is
vec2 cloud(vec2 uv){
  float e = upAt(uv.y);
  float v;
  // the photograph is not as fine as a big window: its edges are frayed a little, the way a cloud's are
  vec2 q = vec2(uv.x * WIDE + uCloud.x, e);
  vec2 fray = vec2(noise(q * 5.), noise(q * 5. + 40.)) * .55 + vec2(noise(q * 12.), noise(q * 12. + 70.)) * .3 + vec2(noise(q * 27.), noise(q * 27. + 90.)) * .15 - .5;
  q += fray * .34 * smoothstep(1., 8., e);
  v = (1. - (q.y - ${f(made.clouds.low)}) / ${f(made.clouds.high - made.clouds.low)});
  v = clamp(v, .002, .998) * .5;
  float u = q.x / ${f(made.clouds.wide)};
  vec2 c = vec2(texture(uClouds, vec2(u, v)).r, texture(uClouds, vec2(u, v + .5)).r);
  // a cloud has no edge: it thins out over some way, more on one side than on another, and its crumbs are only haze
  float wide = 0.;
  for (int i = 0; i < 8; i++) {
    float turn = float(i) * .785 + .3;
    vec2 d = vec2(cos(turn), sin(turn)) * (i % 2 == 0 ? .22 : .5) * smoothstep(0., 9., e);
    wide += texture(uClouds, vec2(u + d.x / ${f(made.clouds.wide)}, clamp(v + d.y * .5 / ${f(made.clouds.high - made.clouds.low)}, .001, .499))).r;
  }
  wide /= 8.;
  c.x = mix(c.x, wide, mix(.45, .8, noise(q * 1.7 + 9.))) * smoothstep(.08, .5, wide);
  float few = mix(.62, .0, uCloud.y);
  c.x = smoothstep(few, few + .7, c.x + (fray.x + fray.y) * .5 * c.x * (1. - c.x) * 2.) * smoothstep(0., .22, uCloud.y) * smoothstep(1.2, 4.5, e);
  return c;
}
float landAt(vec2 uv){ return uv.y < LAND.x ? 0. : texture(uShape, vec2(uv.x, (uv.y - LAND.x) / LAND.y)).r; }
`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv; out vec4 outc;
${SHARED}
uniform sampler2D uSky, uLand0, uLand1, uMoon;
uniform vec4 uAir;     // the two hours of the sky, how far it is between them, how many hours there are
uniform vec2 uMost;    // what white is in each of them
uniform vec3 uNight;   // the night's own light, low down
uniform vec3 uK0, uK1; // what the land of each hour is multiplied by
uniform float uFade;
uniform vec3 uAll;     // the light of the whole sky
uniform vec4 uOrb;     // the sun or the moon: across, down, its size, and how much of it there is
uniform vec3 uOrbLight;
uniform vec3 uGlow;    // round it: how strong close by, wide, and on the lake
uniform vec4 uPhase;   // where the moon's own light comes from, and how it is tilted; w: 1 for the moon
uniform float uDay, uLate, uMoonlit; // how high the day is, how much the clouds are lit from one side, and how much of that is the moon
uniform vec3 uLit, uShade; // the clouds, where the light reaches and where it does not
const vec3 Y = vec3(.2126, .7152, .0722);
vec3 lin(vec3 c){ return mix(c / 12.92, pow((c + .055) / 1.055, vec3(2.4)), step(.04045, c)); }
vec3 srgb(vec3 c){ return mix(c * 12.92, 1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, step(.0031308, c)); }
// the clear sky of one hour, without the edges of its few pixels
vec3 tile(vec2 at, float i){
  const vec2 N = vec2(${f(made.sky.w)}, ${f(made.sky.h)});
  vec2 q = clamp(at, 0., 1.) * (N - 1.);
  vec2 b = floor(q), g = q - b;
  vec2 w0 = (1. - g) * (1. - g) * (1. - g) / 6., w1 = (4. - 6. * g * g + 3. * g * g * g) / 6.;
  vec2 w3 = g * g * g / 6., w2 = 1. - w0 - w1 - w3;
  vec2 s0 = w0 + w1, s1 = w2 + w3;
  vec2 t0 = clamp(b - 1. + w1 / s0, vec2(0.), N - 1.), t1 = clamp(b + 1. + w3 / s1, vec2(0.), N - 1.);
  vec2 k = 1. / vec2(N.x, N.y * uAir.w);
  vec2 o = vec2(.5, .5 + i * N.y);
  return (lin(texture(uSky, (t0 + o) * k).rgb) * s0.x + lin(texture(uSky, (vec2(t1.x, t0.y) + o) * k).rgb) * s1.x) * s0.y
       + (lin(texture(uSky, (vec2(t0.x, t1.y) + o) * k).rgb) * s0.x + lin(texture(uSky, (t1 + o) * k).rgb) * s1.x) * s1.y;
}
vec3 clear(vec2 at){
  vec2 q = vec2(at.x, at.y / HZ);
  vec3 c = mix(tile(q, uAir.x) * uMost.x, tile(q, uAir.y) * uMost.y, uAir.z);
  float low = clamp(q.y, 0., 1.);
  return c + uNight * mix(vec3(.2, .19, .24), vec3(1.), low * low * low);
}
void main(){
  float e = upAt(uv.y);
  vec3 c = clear(uv);
  vec2 far = (uv - uOrb.xy) * vec2(WIDE, TALL); // degrees from the sun or the moon
  float r = length(far);
  float land = landAt(uv);

  if (land < .999) {
    vec2 cl = cloud(uv);
    // the light round it, in the haze
    vec3 halo = uOrbLight * uOrb.w * (uGlow.x * exp(-r / .62) + uGlow.y * exp(-r / 3.2));
    if (uPhase.w > .5) {
      vec2 q = far / uOrb.z; q.y = -q.y;
      float s = sin(uPhase.z), k = cos(uPhase.z);
      q = vec2(q.x * k + q.y * s, q.y * k - q.x * s);
      float d = length(q);
      if (d < 1.5) {
        vec3 n = vec3(q, sqrt(max(0., 1. - d * d)));
        float day = dot(n, vec3(uPhase.x, 0., uPhase.y));
        float bright = smoothstep(-.02, .16, day) * (.75 + .25 * max(day, 0.));
        float face = .2 + .8 * pow(texture(uMoon, q * vec2(.5, -.5) + .5).r, 1.7);
        // (behind a cloud its edge and its seas go, and the cloud shines)
        face = mix(face, .8, cl.x * .6);
        float in_ = 1. - smoothstep(1. - mix(.05, .5, cl.x), 1. + mix(.02, .4, cl.x), d);
        c = mix(c, c * .85 + uOrbLight * face * (bright * 1.05 + .009), in_ * uOrb.w);
      }
    } else {
      float in_ = 1. - smoothstep(uOrb.z * .82, uOrb.z * 1.12, r);
      c += mix(uOrbLight, vec3(1., .86, .66), .6) * uOrb.w * in_ * 9. * pow(1. - cl.x, 3.);
    }
    c += halo;
    // the clouds: white where the sun is on them, grey underneath, bright at their thin edges when they stand before it
    float thin = 1. - cl.x;
    vec3 lit = uLit * (1. + (1.6 * thin + .35) * exp(-r / 7.) * uCloud.z);
    // when the sun is gone they are only darker than the sky behind them
    // (thick ones more than thin ones, and most of all underneath)
    float thick = smoothstep(.15, 1., cl.x);
    vec3 dim = mix(c * mix(1., .56, thick) * mix(1., mix(.8, 1.4, smoothstep(.2, 1., cl.y)), thick * thick) + uShade * .1, uShade, uDay);
    vec3 body = mix(dim, mix(dim, lit, uLate), smoothstep(.3, 1.02, cl.y));
    body += uOrbLight * uOrb.w * uGlow.x * uPhase.w * 4. * exp(-r / 1.6);
    // low down they are far away and take the colour of the haze there, but not its evenness
    float even = .5 * (dot(dim, Y) + dot(mix(dim, lit, uLate), Y));
    vec3 haze = clear(vec2(uv.x, HZ - .012)) * clamp(dot(body, Y) / max(even, 1e-4), .55, 1.6);
    body = mix(haze, body, smoothstep(.5, mix(6., 11., uDay), e) * .92 + .08);
    float hides = cl.x * mix(mix(.5 + .45 * cl.x, .94, uDay), 1. - pow(1. - cl.x * .97, 1.6), uMoonlit);
    c = mix(c, body, hides);
  }

  if (land > .001) {
    vec2 at = vec2(uv.x, (uv.y - LAND.x) / LAND.y);
    vec3 g = mix(lin(texture(uLand0, at).rgb) * uK0, lin(texture(uLand1, at).rgb) * uK1, uFade);
    float wet = texture(uShape, at).g;
    // far away, the haze is the sky over the hills; close by, the light is that of all of it
    vec3 over = mix(uAll, clear(vec2(uv.x, HZ - .03)), mix(.32, .9, uDay));
    float near = smoothstep(.2, 5.5, -e);
    vec3 l = g * mix(over, uAll, near * .8);
    // the lake has the sky in it, upside down and shaken
    vec3 back = clear(vec2(uv.x, HZ - (uv.y - HZ) * 1.7 - .015));
    l = mix(l, back * mix(.8, .5, near), wet * .5);
    // and the sun, or the moon, broken up on the waves
    float w = mix(.2, 1.1, near);
    float deep = -e;
    // one bright path under it, that breaks up into fewer and fewer sparks to its sides
    float wave = noise(vec2(uv.x * 330. / (.35 + near), deep * deep * 9. + deep * 70.)) * .6 + noise(vec2(uv.x * 700. / (.35 + near), deep * 120.)) * .4;
    float under = exp(-pow(far.x / (1.1 + w), 2.));
    float path = smoothstep(.98 - .62 * under, 1.28 - .4 * under, wave + .12 * under) * (.35 + .65 * under) * 1.5;
    l += uOrbLight * uOrb.w * uGlow.z * wet * path;
    // the glare of a low sun lies over the edge of the hills too
    if (uPhase.w < .5) l += uOrbLight * uOrb.w * (uGlow.x * .1 * exp(-r / .9) + uGlow.y * .35 * exp(-r / 3.2));
    c = mix(c, l, land);
  }
  // as film would: what is very bright keeps its colour for a while, and then goes to white
  float peak = max(c.r, max(c.g, c.b));
  if (peak > .62) {
    float top = 1. - .1444 / (peak - .24);
    // (partly each colour by itself, as in a photograph: orange turns yellow on the way)
    vec3 each = mix(c, 1. - .1444 / (max(c, .62) - .24), step(.62, c));
    c = mix(mix(c * top / peak, each, .5), vec3(top), 1. - 1. / (.22 * (peak - top) + 1.));
  }
  outc = vec4(srgb(c) + (hash(gl_FragCoord.xy) - .5) / 255., 1.);
}`;

const DOT_VERT = `#version 300 es
precision highp float;
in vec4 at;   // across, down, how big, how bright
in vec4 tint; // its colour; w: 0 a star, 1 a window, 2 a window on the lake
uniform float uHigh;
${SHARED}
out vec4 c; flat out float kind;
void main(){
  float k = at.w;
  if (tint.w < .5) k *= max(0., 1. - 1.6 * cloud(at.xy).x) * (1. - landAt(at.xy)) * smoothstep(.4, 6., upAt(at.y));
  if (tint.w > 1.5) k *= texture(uShape, vec2(at.x, (at.y - LAND.x) / LAND.y)).g;
  c = vec4(tint.rgb * k, 1.); kind = tint.w;
  gl_PointSize = at.z * uHigh * (k > .002 ? 1. : 0.);
  gl_Position = vec4(at.x * 2. - 1., 1. - at.y * 2., 0., 1.);
}`;
const DOT_FRAG = `#version 300 es
precision highp float;
in vec4 c; flat in float kind; out vec4 outc;
void main(){
  vec2 q = gl_PointCoord * 2. - 1.;
  float d = dot(q, q);
  float a = kind > 1.5 ? exp(-q.x * q.x * 60.) * exp(-d * 3.5) * (.7 + .3 * sin(q.y * 34.)) : kind > .5 ? exp(-d * 34.) + .12 * exp(-d * 6.) : exp(-d * 7.);
  outc = vec4(c.rgb * a, 0.);
}`;

type Name = "sky" | "moon" | `${Side}-${string}`;

export class Outside {
  private gl: WebGL2RenderingContext;
  private canvas = document.createElement("canvas");
  private main!: WebGLProgram;
  private dots!: WebGLProgram;
  private at = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private tex = new Map<string, WebGLTexture>();
  private wanted = new Map<string, Promise<boolean>>();
  private used = new Map<string, number>();
  private quad!: WebGLVertexArrayObject;
  private points!: WebGLVertexArrayObject;
  private buffer!: WebGLBuffer;
  private levels: RGB[] = [];
  lost = false;

  constructor(
    private url: (name: string) => string,
    readonly w: number,
    readonly h: number,
    private fine: boolean,
  ) {
    this.canvas.width = w;
    this.canvas.height = h;
    const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.canvas.addEventListener("webglcontextlost", () => (this.lost = true));
    this.main = this.program(VERT, FRAG);
    this.dots = this.program(DOT_VERT, DOT_FRAG);
    this.quad = gl.createVertexArray()!;
    gl.bindVertexArray(this.quad);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.points = gl.createVertexArray()!;
    this.buffer = gl.createBuffer()!;
    gl.bindVertexArray(this.points);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 32, i * 16);
    }
  }

  private program(vert: string, frag: string) {
    const gl = this.gl;
    const p = gl.createProgram()!;
    for (const [kind, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(kind)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    ["p", "tint"].forEach((n, i) => gl.bindAttribLocation(p, i, n));
    if (vert === DOT_VERT) gl.bindAttribLocation(p, 0, "at");
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const why = (gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join("\n");
      throw new Error("the view outside could not be set up: " + why + gl.getProgramInfoLog(p));
    }
    gl.useProgram(p);
    this.at.set(p, new Map());
    const units = { uSky: 0, uLand0: 1, uLand1: 2, uShape: 3, uClouds: 4, uMoon: 5 };
    for (const [n, i] of Object.entries(units)) gl.uniform1i(gl.getUniformLocation(p, n), i);
    return p;
  }

  private u(p: WebGLProgram, name: string) {
    const m = this.at.get(p)!;
    if (!m.has(name)) m.set(name, this.gl.getUniformLocation(p, name));
    return m.get(name)!;
  }

  /** Fetch one of the pictures, once. */
  private want(name: Name): Promise<boolean> {
    let had = this.wanted.get(name);
    if (!had) {
      had = this.fetch(name).catch(() => {
        // it is asked for again the next time the sky is painted
        setTimeout(() => this.wanted.delete(name), 20_000);
        return false;
      });
      this.wanted.set(name, had);
    }
    return had;
  }

  private async fetch(name: Name) {
    const res = await fetch(this.url(name));
    if (!res.ok) throw new Error(`missing ${name}`);
    const small = !this.fine && !["sky", "moon"].includes(name);
    const raw = { colorSpaceConversion: "none", premultiplyAlpha: "none" } as const;
    let pic = await createImageBitmap(await res.blob(), raw);
    if (small) {
      const half = await createImageBitmap(pic, { ...raw, resizeWidth: pic.width / 2, resizeHeight: pic.height / 2, resizeQuality: "high" });
      pic.close();
      pic = half;
    }
    if (this.lost) return false;
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0 + 6);
    gl.bindTexture(gl.TEXTURE_2D, t);
    const one = name === "moon" || name.endsWith("clouds");
    const two = name.endsWith("shape");
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, one ? gl.R8 : two ? gl.RG8 : gl.RGBA8, one ? gl.RED : two ? gl.RG : gl.RGBA, gl.UNSIGNED_BYTE, pic);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    const mips = !["sky", `clouds`, "shape"].includes(name.split("-").pop()!);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (mips) gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, name.endsWith("clouds") ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (name === "sky") this.measure(pic);
    pic.close();
    this.tex.set(name, t);
    return true;
  }

  /** What each hour's sky gives, without the bright rim of it over the hills: what the land is lit by. */
  private measure(pic: ImageBitmap) {
    const { w, h, keys } = made.sky;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h * keys.length;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(pic, 0, 0);
    const px = g.getImageData(0, 0, c.width, c.height).data;
    this.levels = keys.map((key, i) => {
      const mean = (from: number, to: number) => {
        const s: RGB = [0, 0, 0];
        for (let y = from; y < to; y++) for (let x = 0; x < w; x++) for (let k = 0; k < 3; k++) s[k]! += lin(px[((i * h + y) * w + x) * 4 + k]! / 255);
        return mul(s, key.most / ((to - from) * w));
      };
      return mean(0, Math.round(h * 0.82));
    });
  }

  /** Put one person's view, at an hour of their day, into a picture. False if what it takes has not all arrived yet. */
  async paint(to: HTMLCanvasElement, side: Side, hour: number, t: number): Promise<boolean> {
    const [a, b, fade] = between(HOURS[side], hour);
    const names: Name[] = ["sky", "moon", `${side}-shape`, `${side}-clouds`, `${side}-${a.land}`, `${side}-${b.land}`];
    if (!names.every((n) => this.tex.has(n)) && !(await Promise.all(names.map((n) => this.want(n)))).every(Boolean)) return false;
    if (this.lost) return false;
    this.draw(side, hour, t, a, b, fade);
    to.getContext("2d")!.drawImage(this.canvas, 0, 0, to.width, to.height);
    for (const n of names) this.used.set(n, performance.now());
    this.forget(side);
    return true;
  }

  /** The land of hours long past makes room. */
  private forget(side: Side) {
    const lands = [...this.used.entries()].filter(([n]) => n.startsWith(side) && !n.endsWith("shape") && !n.endsWith("clouds")).sort((p, q) => q[1] - p[1]);
    for (const [n] of lands.slice(3)) {
      this.gl.deleteTexture(this.tex.get(n) ?? null);
      this.tex.delete(n);
      this.wanted.delete(n);
      this.used.delete(n);
    }
  }

  private draw(side: Side, hour: number, t: number, a: Hour, b: Hour, fade: number) {
    const gl = this.gl;
    const [s0, s1, st] = between(SKIES, hour);
    const air = airAt(hour);
    const orb = orbAt(hour);
    const age = moonAge(t);
    const full = (1 - Math.cos(2 * Math.PI * age)) / 2;
    const all = [0, 1, 2].map((i) => mix(this.levels[s0.i]![i]!, this.levels[s1.i]![i]!, st)) as RGB;
    // how far down the night is: the stars come out, and the lake and the hills keep a little light of their own
    const under = orb.moon ? 90 : (orb.y - HORIZON) * WIDE * 0.75;
    const dark = hour > 12 ? smooth(19.7, 21.1, hour) : 1 - smooth(4.2, 5.3, hour);
    const moonUp = orb.moon ? smooth(0, 0.12, orb.up) : 0;
    const shine = moonUp * full;
    const night: RGB = mul([0.0094, 0.0165, 0.046], 0.8 + 0.7 * shine);
    const orbLight: RGB = orb.moon
      ? ([1, 0.6 + 0.36 * smooth(0, 0.35, orb.up), 0.3 + 0.55 * smooth(0, 0.45, orb.up)] as RGB)
      : ([1, 0.42 + 0.53 * smooth(0, 0.55, orb.up), 0.12 + 0.74 * smooth(0, 0.7, orb.up)] as RGB);
    const day = air.sunPower / 1.9;
    // the clouds take the light of the sun until a little after it has set, and then stand dark against what is left
    const late = orb.moon ? 0 : smooth(6.5, -0.5, under);
    const risen = orb.moon ? smooth(0, 0.3, orb.up) : 0;
    const sunlit = (i: number) => all[i]! * 0.75 + mix(air.sun[i]!, 1, 0.12) * (0.16 + 0.62 * Math.min(1, day * 1.4)) * late;
    const moonlit = (i: number) => [0.05, 0.062, 0.1][i]! * (0.25 + 1.1 * shine) + all[i]! * 0.8;
    const lit = [0, 1, 2].map((i) => mix(sunlit(i), moonlit(i), risen)) as RGB;
    const shade = [0, 1, 2].map((i) => all[i]! * mix(0.78, 0.7, risen) + night[i]! * 0.35 + lit[i]! * 0.12) as RGB;
    // the middle of a thick cloud is grey, not the blue of the sky behind it
    const grey = shade[0] * 0.2126 + shade[1] * 0.7152 + shade[2] * 0.0722;
    shade.forEach((v, i) => (shade[i] = mix(v, grey, 0.67 * Math.min(1, day * 1.5))));
    const clouds = cloudsAt(side, t);
    const gone = ((t / 1000) * WIND[side]) % made.clouds.wide;

    gl.viewport(0, 0, this.w, this.h);
    gl.disable(gl.BLEND);
    const bind = (i: number, n: string) => {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, this.tex.get(n)!);
    };
    [["sky"], [`${side}-${a.land}`], [`${side}-${b.land}`], [`${side}-shape`], [`${side}-clouds`], ["moon"]].forEach(([n], i) => bind(i, n!));
    const p = this.main;
    gl.useProgram(p);
    const land = made.land[side].keys as Record<string, number>;
    const u = (n: string) => this.u(p, n);
    gl.uniform4f(u("uAir"), s0.i, s1.i, st, made.sky.keys.length);
    gl.uniform2f(u("uMost"), s0.most, s1.most);
    gl.uniform3f(u("uNight"), ...night);
    gl.uniform3f(u("uK0"), ...mul([1, 1, 1], land[a.land]! * a.k));
    gl.uniform3f(u("uK1"), ...mul([1, 1, 1], land[b.land]! * b.k));
    gl.uniform1f(u("uFade"), fade);
    gl.uniform3f(u("uAll"), ...(all.map((v, i) => v * 0.9 + orbLight[i]! * 0.22 * (orb.moon ? 0 : day) + night[i]! * (0.6 + 0.9 * shine)) as RGB));
    gl.uniform4f(u("uOrb"), orb.x, orb.y, orb.moon ? 0.7 : 0.38, orb.moon ? moonUp : 1);
    gl.uniform3f(u("uOrbLight"), ...orbLight);
    const glitter = mix(a.glitter, b.glitter, fade);
    const above = smooth(2.2, -1.5, under);
    gl.uniform3f(u("uGlow"), ...((orb.moon ? [0.11 * full + 0.01, 0.022 * full, 0.09 * full * glitter * moonUp] : [3.4 * above, 0.16 * above, 1.5 * glitter * smooth(0.6, -1, under)]) as RGB));
    gl.uniform4f(u("uPhase"), Math.sin(2 * Math.PI * age), -Math.cos(2 * Math.PI * age), -orb.across * 0.6, orb.moon ? 1 : 0);
    gl.uniform3f(u("uLit"), ...lit);
    gl.uniform3f(u("uShade"), ...shade);
    gl.uniform1f(u("uDay"), Math.min(1, day * 1.5));
    gl.uniform1f(u("uLate"), orb.moon ? risen : late);
    gl.uniform1f(u("uMoonlit"), risen);
    gl.uniform3f(u("uCloud"), gone, clouds, orb.moon ? 0.8 * shine : late);
    gl.bindVertexArray(this.quad);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    // the stars, and other people's windows, far away
    const pts: number[] = [];
    if (dark > 0.02) {
      const washed = 1 - 0.45 * shine; // a full moon puts the faint ones out
      for (const [x, y, mag, red] of starsAt(hour, t)) {
        if (orb.moon && Math.hypot(x - orb.x, (y - orb.y) * 0.75) * WIDE < 0.8) continue; // behind the moon
        const k = dark * dark * Math.min(1, 1.5 * 10 ** (-0.15 * (mag + 0.2))) * washed;
        if (k > 0.01) pts.push(x, y, (mag < 1 ? 13 : mag < 3 ? 9.5 : 8) / made.h, k, 1 - 0.3 * (1 - red), 0.86, 1 - 0.45 * red, 0);
      }
    }
    for (const home of HOMES[side]) {
      const k = lampOf(home, hour) * smooth(0.5, 0.05, air.power);
      if (k < 0.02) continue;
      pts.push(home[0], home[1], 34 / made.h, k, 1, 0.72, 0.36, 1);
      pts.push(home[0], home[1] + 0.034, 90 / made.h, k * 0.16, 1, 0.66, 0.32, 2);
    }
    if (!pts.length) return;
    gl.useProgram(this.dots);
    gl.uniform1f(this.u(this.dots, "uHigh"), this.h);
    gl.uniform3f(this.u(this.dots, "uCloud"), gone, clouds, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.points);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STREAM_DRAW);
    gl.drawArrays(gl.POINTS, 0, pts.length / 8);
  }
}

/** A sky without a view: until the pictures are here, and where the graphics chip cannot be used. */
export function plainSky(g: CanvasRenderingContext2D, hour: number) {
  const { width: w, height: h } = g.canvas;
  const air = airAt(hour);
  const css = (c: RGB, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
  const sky = g.createLinearGradient(0, 0, 0, h * HORIZON);
  sky.addColorStop(0, css(air.high));
  sky.addColorStop(0.55, css(air.mid));
  sky.addColorStop(1, css(air.low));
  g.fillStyle = sky;
  g.fillRect(0, 0, w, h);
  const orb = orbAt(hour);
  if (orb.y < HORIZON) {
    g.fillStyle = orb.moon ? "#efeadb" : css([255, 250, 235]);
    g.beginPath();
    g.arc(orb.x * w, orb.y * h, w * (orb.moon ? 0.028 : 0.02), 0, 7);
    g.fill();
  }
  const land = g.createLinearGradient(0, h * HORIZON, 0, h);
  const k = 0.2 + 0.5 * Math.min(1, air.power);
  land.addColorStop(0, css(mul(air.low, 0.35 + 0.5 * k)));
  land.addColorStop(1, css(mul([150, 128, 96], k)));
  g.fillStyle = land;
  g.fillRect(0, h * HORIZON, w, h);
}

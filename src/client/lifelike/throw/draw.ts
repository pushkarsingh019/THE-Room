// The marigold blanket on the graphics chip. The points of its weave come from where it was worked out how it lies
// (cloth.ts); here a smooth surface is laid through them, it is found out how much of the room each spot of it can see
// past its own folds, and it is drawn in the light that is left.
import { LONG, NX, NY, POINTS, TASSEL, WIDE } from "../../../shared/throw";
import { BASE, LAMP, SUN, SUN_SHADOW } from "../gl/light";
import { depths, Program, smoothly, target, type GL, type Target } from "../gl/chip";
import type { V3 } from "../pieces/place";
import type { RGB } from "../scene";
import { BAND, HEM, ROW, STAR, TWILL_WIDE, weave, type Weave } from "./weave";
import { SOFA, swell, TABLE } from "./world";

/** the smooth surface has so many steps to each one of the weave's */
const FINE = 4;
const W = (NX - 1) * FINE + 1;
const ROWS = NY - TASSEL * 2;
const H = (ROWS - 1) * FINE + 1;
/** The ways the room is looked at from every spot: spread evenly all round. */
const MANY = 24;
export const LOOKS: V3[] = Array.from({ length: MANY }, (_, i) => {
  const z = 1 - (2 * (i + 0.5)) / MANY;
  const a = i * Math.PI * (3 - Math.sqrt(5)) + 0.4;
  const r = Math.sqrt(1 - z * z);
  return [r * Math.cos(a), r * Math.sin(a), z];
});
const TILE = 224;
const ACROSS = 6;
/** tassels to an end, and strands to a tassel */
const TASSELS = 104;
const STRANDS = 3;
const [SIDES, STEPS] = [5, 9];
/** Whoever sits there is this far out from the wall: what of it is behind them, and what in front. */
export const SPLIT = 0.335;

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));
const ALL_300 = `void main(){ gl_Position = vec4(vec2(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0), 0.0, 1.0); }`;

// a smooth surface through (or rather by) the points
const RISE = `
uniform sampler2D uData, uOpen; layout(location = 0) out vec4 at; layout(location = 1) out vec4 open;
vec4 point(sampler2D t, ivec2 p){
  // (past its edge it goes on as it was going)
  ivec2 lo = ivec2(0, ${TASSEL}), hi = ivec2(${NX - 1}, ${NY - 1 - TASSEL}), c = clamp(p, lo, hi);
  vec4 v = texelFetch(t, c, 0);
  if (c == p) return v;
  return 2.0 * v - texelFetch(t, clamp(2 * c - p, lo, hi), 0);
}
vec4 weights(float t){ float s = 1.0 - t; return vec4(s * s * s, 3.0 * t * t * t - 6.0 * t * t + 4.0, 3.0 * s * s * s - 6.0 * s * s + 4.0, t * t * t) / 6.0; }
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy);
  ivec2 i = px / ${FINE}; vec2 t = vec2(px % ${FINE}) / ${f(FINE)};
  vec4 wx = weights(t.x), wy = weights(t.y);
  at = vec4(0.0); open = vec4(0.0);
  for (int b = 0; b < 4; b++) for (int a = 0; a < 4; a++) {
    ivec2 p = i + ivec2(a - 1, b - 1 + ${TASSEL});
    at += point(uData, p) * wx[a] * wy[b];
    open += point(uOpen, p) * wx[a] * wy[b];
  }
}`;
// which way it faces, and how sharply it is bent
const FACE = `
uniform sampler2D uAt; out vec4 o;
vec3 p(ivec2 i){ return texelFetch(uAt, clamp(i, ivec2(0), ivec2(${W - 1}, ${H - 1})), 0).xyz; }
void main(){
  ivec2 i = ivec2(gl_FragCoord.xy);
  vec3 n = cross(p(i + ivec2(1, 0)) - p(i - ivec2(1, 0)), p(i + ivec2(0, 1)) - p(i - ivec2(0, 1)));
  float l = length(n);
  o = vec4(l > 1e-12 ? n / l : vec3(0, 0, 1), 0.0);
}`;

/** What the light of the room is from each of the ways at each of four places, and which of those is near. */
const ROUND = `
uniform sampler2D uWays; uniform mat4 uLook[${MANY}]; uniform float uDeep;
uniform vec3 uFrom[${MANY * 4}];
uniform vec4 uSpots;   // from the left ones to the right, and from the ones by the sofa to those on the table
const vec3 LOOKS[${MANY}] = vec3[${MANY}](${LOOKS.map((d) => `vec3(${d.map(f).join(",")})`).join(", ")});
// how much of the way this look is free of the blanket, from here
float free(int i, vec3 at, float bias){
  vec3 q = (uLook[i] * vec4(at, 1.0)).xyz * 0.5 + 0.5;
  if (q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 1.0;
  vec2 tile = vec2(float(i % ${ACROSS}), float(i / ${ACROSS})) * ${f(TILE)};
  vec2 p = clamp(q.xy * ${f(TILE)} - 0.5, vec2(0.0), vec2(${f(TILE - 1.01)})), g = fract(p);
  ivec2 b = ivec2(tile + floor(p));
  // (the picture is as the light sees it: what is nearer to the light than this place is in the way)
  vec4 d = vec4(texelFetch(uWays, b, 0).r, texelFetch(uWays, b + ivec2(1, 0), 0).r, texelFetch(uWays, b + ivec2(0, 1), 0).r, texelFetch(uWays, b + ivec2(1, 1), 0).r);
  // (where there is nothing at all, nothing is in the way, however far behind it this is)
  vec4 l = max(smoothstep(vec4(-1.3), vec4(-0.5), (d - q.z) * uDeep / bias), step(vec4(0.99999), d));
  return mix(mix(l.x, l.y, g.x), mix(l.z, l.w, g.x), g.y);
}
vec3 from(int i, vec3 at){
  vec2 s = clamp((vec2(at.x, -at.y) - uSpots.xz) / max(uSpots.yw - uSpots.xz, vec2(1e-3)), 0.0, 1.0);
  return mix(mix(uFrom[i], uFrom[${MANY} + i], s.x), mix(uFrom[${MANY * 2} + i], uFrom[${MANY * 3} + i], s.x), s.y);
}`;

const LIGHT = `
uniform sampler2D uAt, uFace, uOpen; layout(location = 0) out vec4 one; layout(location = 1) out vec4 two;
${ROUND}
void main(){
  ivec2 px = ivec2(gl_FragCoord.xy);
  vec3 at = texelFetch(uAt, px, 0).xyz, n = texelFetch(uFace, px, 0).xyz;
  vec2 open = clamp(texelFetch(uOpen, px, 0).xy, 0.0, 1.0);
  for (int k = 0; k < 2; k++) {
    vec3 m = k == 0 ? n : -n, got = vec3(0.0), all = vec3(0.0); float much = 0.0;
    for (int i = 0; i < ${MANY}; i++) {
      float c = dot(m, LOOKS[i]);
      if (c <= 0.0) continue;
      vec3 l = from(i, at) * c;
      got += l * free(i, at + m * 0.006, 0.006); all += l; much += c;
    }
    got /= much; all /= much;
    float o = k == 0 ? open.x : open.y;
    // What cannot see the room sees more of the blanket, which is warm; or what it lies on.
    vec3 c = got * o + (all - got) * o * vec3(0.52, 0.35, 0.17) + all * (1.0 - o) * vec3(0.20, 0.15, 0.10);
    if (k == 0) one = vec4(c, 1.0); else two = vec4(c, 1.0);
  }
}`;

// how much of the room's light the blanket keeps from the table under it, or from the wall and the sofa
const SHADE = `
in vec2 vUv; out vec4 o; uniform vec4 uTop; uniform float uTable; uniform sampler2D uNormal;
`;
const SHADE_MAIN = `
vec3 shaded(vec3 at, vec3 n){
  vec3 got = vec3(0.0), all = vec3(0.0);
  for (int i = 0; i < ${MANY}; i++) {
    float c = dot(n, LOOKS[i]);
    if (c <= 0.0) continue;
    vec3 l = from(i, at) * c;
    got += l * free(i, at + n * 0.004, 0.004); all += l;
  }
  vec3 k = got / max(all, vec3(1e-5));
  return k + (1.0 - k) * vec3(0.10, 0.065, 0.03);
}
void main(){
  if (uTable > 0.5) { o = vec4(shaded(vec3(mix(uTop.x, uTop.y, vUv.x), mix(uTop.w, uTop.z, vUv.y), TZ), vec3(0, 0, 1)), 1.0); return; }
  vec3 n = normalize(texture(uNormal, vUv).rgb * 2.0 - 1.0);
  float d = distSmooth(vUv);
  vec2 other = distOther(vUv, d);
  vec3 c = shaded(placeAt(vUv, d), n);
  if (other.y > 0.0) c = mix(c, shaded(placeAt(vUv, other.x), n), other.y);
  o = vec4(c, 1.0);
}`;

const SEEN = `
uniform mat4 uSees; uniform float uFlip;
vec4 seen(vec3 p){ if (uFlip > 0.0) p.z = 2.0 * uFlip - p.z; return uSees * vec4(p, 1.0); }`;
const PLACED = `
uniform sampler2D uAt;
ivec2 cell(){ return ivec2(gl_VertexID % ${W}, gl_VertexID / ${W}); }`;
const DEEP_V = `${SEEN}${PLACED} void main(){ gl_Position = seen(texelFetch(uAt, cell(), 0).xyz); }`;
const NOTHING = `void main(){}`;
const SOLID_V = `in vec3 aAt; ${SEEN} void main(){ gl_Position = seen(aAt); }`;

const VERT = `${SEEN}${PLACED}
uniform sampler2D uFace, uOne, uTwo;
out vec3 vAt; out vec2 vUv; out vec2 vShare; out float vThin; centroid out vec3 vNormal, vOne, vTwo;
void main(){
  ivec2 i = cell();
  vAt = texelFetch(uAt, i, 0).xyz;
  vNormal = texelFetch(uFace, i, 0).xyz;
  vOne = texelFetch(uOne, i, 0).rgb; vTwo = texelFetch(uTwo, i, 0).rgb;
  vUv = (vec2(i) / vec2(${f(W - 1)}, ${f(H - 1)}) - 0.5) * vec2(${f(WIDE)}, ${f(LONG)});
  vShare = vec2(0.0); vThin = 0.0;
  gl_Position = seen(vAt);
}`;

// a tassel: a few strands of cotton that were knotted together, and that each go their own way after that
const TASSEL_V = `${SEEN}
uniform sampler2D uAt, uData, uOne, uTwo; uniform float uSize;
out vec3 vAt; out vec2 vUv; out vec2 vShare; out float vThin; centroid out vec3 vNormal, vOne, vTwo;
float h(float n){ return fract(sin(n * 12.9898) * 43758.5453); }
vec3 row(int j, float x){ int i = int(floor(x)); i = min(i, ${NX - 2}); return mix(texelFetch(uData, ivec2(i, j), 0).xyz, texelFetch(uData, ivec2(i + 1, j), 0).xyz, x - float(i)); }
vec3 a, b, c; float seed, t0;
vec3 along(float t){
  float s = 1.0 - t;
  vec3 p = s * s * a + 2.0 * s * t * b + t * t * c;
  // they wave, and part from each other toward the end
  float loose = smoothstep(0.12, 1.0, t);
  vec3 q = vec3(sin(t * (5.0 + 5.0 * h(seed + 3.0)) + h(seed) * 6.28), cos(t * (4.0 + 5.0 * h(seed + 4.0)) + h(seed + 1.0) * 6.28), sin(t * 6.0 + h(seed + 2.0) * 6.28));
  vec3 apart_ = vec3(h(seed + 5.0), h(seed + 6.0), h(seed + 7.0) * 0.7) - vec3(0.5, 0.5, 0.2);
  return p + (q * 0.0022 + apart_ * 0.014) * loose * uSize;
}
void main(){
  int end = gl_InstanceID / ${TASSELS * STRANDS}, n = gl_InstanceID % ${TASSELS * STRANDS};
  int tassel = n / ${STRANDS}, strand = n % ${STRANDS};
  seed = float(gl_InstanceID) * 1.37 + 0.5;
  float x = (float(tassel) + 0.5 + (h(float(tassel + end * 977)) - 0.5) * 0.35) / ${f(TASSELS)} * ${f(NX - 1)};
  int up = end == 0 ? 0 : ${H - 1};
  int i = int(x * ${f(FINE)});
  a = texelFetch(uAt, ivec2(i, up), 0).xyz;
  vec3 mid = row(end == 0 ? 1 : ${NY - 2}, x);
  c = row(end == 0 ? 0 : ${NY - 1}, x);
  c = mix(mid, c, 0.72 + 0.5 * h(seed + 9.0));
  b = 2.0 * mid - 0.5 * (a + c);
  // (a tube: two rings of corners to every step)
  int v = gl_VertexID, seg = v / 6, k = v % 6, ring = seg / ${SIDES}, spoke = seg % ${SIDES};
  int r = ring + ((k == 1 || k == 2 || k == 4) ? 1 : 0), s = spoke + ((k == 2 || k == 4 || k == 5) ? 1 : 0);
  float t = float(r) / ${f(STEPS)};
  vec3 at = along(t), way = normalize(along(min(t + 0.03, 1.0)) - along(t - 0.03) + vec3(1e-6));
  vec3 side = normalize(cross(way, abs(way.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0))), over = cross(side, way);
  float w = float(s) / ${f(SIDES)} * 6.2831853 + float(strand);
  vec3 out_ = side * cos(w) + over * sin(w);
  // thick where it is knotted, then a strand, and thin where it ends
  float thick = mix(0.0017, 0.00115, smoothstep(0.03, 0.16, t)) + 0.0011 * exp(-pow((t - 0.075) / 0.045, 2.0));
  thick *= mix(1.0, 0.35, smoothstep(0.75, 1.0, t));
  vAt = at + out_ * thick * uSize;
  if (a.z > ${f(TABLE.top)} - 0.01 && a.y < -${f(TABLE.far)}) vAt.z = max(vAt.z, ${f(TABLE.top)} + 0.0006);
  vNormal = out_;
  vec3 one = texelFetch(uOne, ivec2(i, up), 0).rgb, two = texelFetch(uTwo, ivec2(i, up), 0).rgb;
  vOne = max(one, two) * mix(0.75, 1.0, t); vTwo = min(one, two) * 0.8 + vOne * 0.2;
  vUv = vec2(w * 0.4, t); vShare = vec2(1.0, float(strand) + seed); vThin = 1.0;
  gl_Position = seen(vAt);
}`;

const FRAG = `
in vec3 vAt; in vec2 vUv; in vec2 vShare; in float vThin; centroid in vec3 vNormal, vOne, vTwo;
layout(location = 0) out vec4 o; layout(location = 1) out vec4 high;
uniform sampler2D uStars, uTwill; uniform vec3 uEye; uniform float uExposure, uFlip; uniform vec2 uBetween;
${BASE}${SUN}${SUN_SHADOW}${LAMP}
const vec3 CREAM = vec3(0.890, 0.745, 0.540), GOLD = vec3(0.735, 0.243, 0.024);
void main(){
  high = vec4(0.0);
  if (uFlip > 0.0 && vAt.z < uFlip + 0.0005) discard;
  // (what is behind whoever sits there, or what is in front of them)
  if (-vAt.y < uBetween.x || -vAt.y > uBetween.y) discard;
  bool yarn = vShare.x > 0.5, back = !yarn && !gl_FrontFacing;
  vec3 g = normalize(vNormal) * (back ? -1.0 : 1.0);
  vec3 v = normalize(uEye - vAt);
  vec3 alb, n = g; float deep = 1.0;
  if (yarn) {
    float ply = sin((vUv.y * 60.0 + vUv.x * 2.5 * 2.0) + vShare.y);
    alb = CREAM * (0.98 + 0.05 * ply);
    deep = 0.90 + 0.10 * ply;
  } else {
    vec2 far = vec2(${f(LONG / 2 - BAND)}, ${f(WIDE / 2 - HEM)});
    float band = step(far.x, abs(vUv.y)), hem = step(far.y, abs(vUv.x));
    vec2 q = vUv / vec2(${f(STAR)}, ${f(ROW * 2)}), w = vUv / ${f(TWILL_WIDE)};
    if (hem > 0.5) w = w.yx * vec2(1.0, -1.0);
    vec4 stars = texture(uStars, q), twill = texture(uTwill, w);
    vec4 t = band + hem > 0.5 ? twill : stars;
    float share = back ? t.g : t.r, h = back ? t.a : t.b;
    // cotton is never all one colour: threads that took more of the dye, a slub here and there, a speck
    float cloud = vnoise(vUv * 26.0) * 0.6 + vnoise(vUv * vec2(9.0, 210.0)) * 0.4;
    float weft = vnoise(vUv * vec2(60.0, 900.0));
    alb = mix(CREAM, GOLD, share);
    alb *= mix(vec3(1.0), vec3(1.05, 1.10, 1.25), (cloud - 0.5) * 0.5 * share) * (0.94 + 0.10 * cloud + 0.05 * (weft - 0.5));
    vec2 s = vUv * 420.0, c = floor(s); float speck = hash(c + (back ? 77.0 : 0.0));
    float near = clamp(1.0 - fwidth(s.x) * 0.55, 0.0, 1.0), dot_ = smoothstep(0.5, 0.2, length(fract(s) - 0.5 + 0.2 * (hash(c + 5.0) - 0.5)));
    if (speck > 0.990) alb = mix(alb, CREAM * 1.04, dot_ * near * 0.8);
    else if (speck < 0.012) alb = mix(alb, vec3(0.42, 0.30, 0.18), dot_ * near * 0.35 * (1.0 - share));
    // the threads themselves: round, with a little dark between them
    vec3 dp1 = dFdx(vAt), dp2 = dFdy(vAt);
    vec2 d1 = dFdx(vUv), d2 = dFdy(vUv);
    vec3 p2 = cross(dp2, g), p1 = cross(g, dp1);
    vec3 T = p2 * d1.x + p1 * d2.x, B = p2 * d1.y + p1 * d2.y;
    float m = max(dot(T, T), dot(B, B));
    vec2 slope = vec2(dFdx(h), dFdy(h));
    float grain = clamp(1.0 - length(fwidth(q * 128.0)) * 0.42, 0.0, 1.0);
    vec3 G = p2 * slope.x + p1 * slope.y;
    if (m > 1e-20) n = normalize(g - G / max(dot(dp1, p2), 1e-12) * 0.00022 * grain);
    deep = mix(1.0, 0.70 + 0.42 * h, 0.35 + 0.65 * grain);
    // the hem is rolled over: it stands up a little along its inner side, and so does the end of the pattern
    float roll = (abs(vUv.x) - far.y) / ${f(HEM)};
    if (hem > 0.5) deep *= 0.80 + 0.25 * sqrt(max(1.0 - pow(roll * 2.0 - 1.0, 2.0), 0.0));
    else deep *= 1.0 - 0.28 * exp(-max(-roll, 0.0) * 7.0);
  }
  alb *= deep;
  float nv = max(dot(n, v), 0.03);
  vec3 light = back ? vTwo : vOne, other = back ? vOne : vTwo;
  if (yarn) light = mix(vTwo, vOne, 0.5 + 0.5 * g.z);
  vec3 straight = vec3(0.0), through = vec3(0.0);
  for (int i = 0; i < 2 + uLamps; i++) {
    vec3 l, e;
    if (i < 2) {
      vec3 sun = i == 0 ? uSunA : uSunB;
      l = -(i == 0 ? uDirA : uDirB);
      if (max(sun.r, max(sun.g, sun.b)) < 0.002) continue;
      float in_ = sunIn(vAt, -l);
      if (in_ < 0.004) continue;
      vec3 p = vAt + g * (dot(g, l) > 0.0 ? 0.004 : -0.004);
      e = sun * in_ * (i == 0 ? past(uSunMapA, uSunSees[0], uSunSize[0], p, 10) : past(uSunMapB, uSunSees[1], uSunSize[1], p, 10));
    } else {
      int k = i - 2;
      vec3 d = vAt - uLampAt[k].xyz; float far = length(d);
      l = -d / far;
      e = uLampLight[k] * lampSends(k, d, far);
      if (max(e.r, e.b) < 0.0006) continue;
      e *= lampPast(k, vAt + g * (dot(g, l) > 0.0 ? 0.005 : -0.005), g, 12, hash(gl_FragCoord.xy) * 6.283);
    }
    // (soft cotton is a little furry: the light goes round its edges somewhat)
    float facing = dot(g, l), nl = dot(n, l);
    if (facing > -0.12) straight += e * max((nl + 0.12) / 1.12, 0.0) * smoothstep(-0.12, 0.06, facing);
    if (facing < 0.0) through += e * -facing;
  }
  light += straight;
  vec3 c = alb * light;
  // what comes through it takes the colour of both faces with it
  c += (yarn ? CREAM : vec3(0.80, 0.46, 0.15)) * alb * (other * 0.10 + through * 0.24);
  // and it has a bloom where one looks along it
  c += mix(alb, vec3(dot(alb, LUM)), 0.35) * 0.30 * pow(1.0 - nv, 3.0) * light;
  float most = max(c.r, max(c.g, c.b)) * uExposure;
  if (most > 1.0) c *= (1.0 + 0.42 * log(most)) / most;
  if (uFlip > 0.0) { o = vec4(c, 1.0); high = vec4(vAt.z - uFlip, 1.0, 0.0, 1.0); return; }
  o = vec4(tone(c * uExposure) + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

/** What it is told of the light round it: how bright it is from each of the LOOKS, at four places. */
export interface Round {
  from: Float32Array;
  spots: [number, number, number, number];
}
export interface Look {
  sees: Float32Array;
  eye: V3;
  exposure: number;
  flip: number;
  suns: (p: Program) => void;
  tellSuns: (p: Program) => void;
  tellLamps: (p: Program) => void;
}

const f32 = (...m: number[]) => new Float32Array(m);

export class Blanket {
  readonly low: V3 = [0, 0, 0];
  readonly high: V3 = [0, 0, 0];
  /** goes up each time it lies differently */
  n = 0;
  /**
   * And each time the light on it and round it is worked out again. That is by far the most of what it costs, and light
   * is soft: while it moves a few times a second are enough, and once it lies still it is made exact.
   */
  lit = 0;
  /** the light is still that of a moment ago */
  stale = false;
  private litAt = 0;
  at: Float32Array | null = null;
  private size = 1;
  private p!: Record<"rise" | "face" | "light" | "deep" | "solid" | "cloth" | "tassel", Program>;
  private shades!: Program;
  private made: Weave | null = null;
  private data!: WebGLTexture;
  private open!: WebGLTexture;
  private rise!: { fb: WebGLFramebuffer; at: WebGLTexture; open: WebGLTexture };
  private face!: Target;
  private lamp!: { fb: WebGLFramebuffer; one: WebGLTexture; two: WebGLTexture };
  private ways!: Target;
  private looks = new Float32Array(MANY * 16);
  private deepest = 1;
  private index: Record<1 | 2 | 4, { vao: WebGLVertexArrayObject; count: number }> | null = null;
  private none!: WebGLVertexArrayObject;
  private solids!: { vao: WebGLVertexArrayObject; count: number };

  constructor(private gl: GL, private plane: WebGLVertexArrayObject, private fine: boolean, private all: string, dist: string) {
    this.shadeSource = dist;
  }
  private shadeSource: string;

  /** This chip cannot draw it. The room is there all the same. */
  private broken = false;
  private ready(): boolean {
    if (this.made || this.broken) return !this.broken;
    try {
      this.make();
    } catch (e) {
      console.warn("the blanket cannot be drawn here", e);
      this.broken = true;
    }
    return !this.broken;
  }
  /** Everything it needs, made when there is a blanket for the first time. */
  private make() {
    const { gl } = this;
    this.p = {
      rise: new Program(gl, ALL_300, RISE),
      face: new Program(gl, ALL_300, FACE),
      light: new Program(gl, ALL_300, LIGHT),
      deep: new Program(gl, DEEP_V, NOTHING),
      solid: new Program(gl, SOLID_V, NOTHING, ["aAt"]),
      cloth: new Program(gl, VERT, FRAG),
      tassel: new Program(gl, TASSEL_V, FRAG),
    };
    this.shades = new Program(gl, this.all, SHADE + BASE + this.shadeSource + ROUND + SHADE_MAIN, ["p"]);
    for (const p of [...Object.values(this.p), this.shades]) p.check();
    const plain = (w: number, h: number, format: number) => {
      const t = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
      smoothly(gl, gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST);
      return t;
    };
    const both = (a: WebGLTexture, b: WebGLTexture) => {
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, a, 0);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, b, 0);
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
      return fb;
    };
    this.data = plain(NX, NY, gl.RGBA32F);
    this.open = plain(NX, NY, gl.RGBA32F);
    const [at, open] = [plain(W, H, gl.RGBA32F), plain(W, H, gl.RGBA16F)];
    this.rise = { fb: both(at, open), at, open };
    this.face = target(gl, W, H, gl.RGBA16F);
    smoothly(gl, gl.TEXTURE_2D, gl.NEAREST, gl.NEAREST);
    const [one, two] = [plain(W, H, gl.RGBA16F), plain(W, H, gl.RGBA16F)];
    this.lamp = { fb: both(one, two), one, two };
    this.ways = depths(gl, TILE * ACROSS, TILE * (MANY / ACROSS));
    const mesh = (step: number) => {
      const list: number[] = [];
      for (let y = 0; y + step < H; y += step)
        for (let x = 0; x + step < W; x += step) {
          const [a, b, c, d] = [y * W + x, y * W + x + step, (y + step) * W + x, (y + step) * W + x + step];
          // (the slant goes the other way in every other square: no grain of its own)
          if (((x + y) / step) % 2) list.push(a, b, c, b, d, c);
          else list.push(a, b, d, a, d, c);
        }
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()!);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(list), gl.STATIC_DRAW);
      return { vao, count: list.length };
    };
    this.index = { 1: mesh(1), 2: mesh(2), 4: mesh(4) };
    this.none = gl.createVertexArray()!;
    this.solids = this.solid();
    gl.bindVertexArray(this.plane);
    this.made = weave(gl, this.fine);
  }

  /** The sofa and the table as something that can be in front of it. */
  private solid() {
    const { gl } = this;
    const at: number[] = [];
    const quad = (a: number[], b: number[], c: number[], d: number[]) => at.push(...a, ...b, ...c, ...a, ...c, ...d);
    for (let i = 0; i + 1 < SOFA.length; i++) {
      const [[a, b], [c, d]] = [SOFA[i]!, SOFA[i + 1]!];
      for (let x = -1.36; x < 1.35; x += 0.04) {
        const on = (x: number, out: number, z: number) => {
          const [o, u] = swell(x, out, z);
          return [x, -out - o, z + u];
        };
        quad(on(x, a, b), on(x + 0.04, a, b), on(x + 0.04, c, d), on(x, c, d));
      }
    }
    const { x, far, under, top } = TABLE;
    // (the table goes on toward us, past everything we see of it)
    quad([-3, -far, top - 0.0015], [3, -far, top - 0.0015], [3, -2.3, top - 0.0015], [-3, -2.3, top - 0.0015]);
    quad([-3, -far, under], [3, -far, under], [3, -far, top - 0.0015], [-3, -far, top - 0.0015]);
    void x;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()!);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(at), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    return { vao, count: at.length / 3 };
  }

  /** It lies like this now. `open` is how much of each face can see past the things round it, 0 to 1. */
  lies(at: Float32Array | null, open: Float32Array | null, size: number, still: boolean, every: number) {
    if (this.broken) return;
    if (at === this.at && size === this.size) return this.catchUp(still, every);
    const first = !this.at || !at;
    this.n++;
    this.at = at;
    this.size = size;
    if (!at) return void (this.lit++, (this.stale = false));
    if (!this.ready()) return void (this.at = null);
    const { gl, low, high } = this;
    const [pts, opn] = [new Float32Array(POINTS * 4), new Float32Array(POINTS * 4)];
    low.fill(Infinity);
    high.fill(-Infinity);
    for (let i = 0; i < POINTS; i++) {
      for (let c = 0; c < 3; c++) {
        const v = (pts[i * 4 + c] = at[i * 3 + c]!);
        if (v < low[c]!) low[c] = v;
        if (v > high[c]!) high[c] = v;
      }
      opn[i * 4] = open ? open[i * 2]! : 1;
      opn[i * 4 + 1] = open ? open[i * 2 + 1]! : 1;
    }
    gl.activeTexture(gl.TEXTURE0);
    for (const [t, v] of [[this.data, pts], [this.open, opn]] as const) {
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, NX, NY, gl.RGBA, gl.FLOAT, v);
    }
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.none);
    gl.viewport(0, 0, W, H);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.rise.fb);
    this.p.rise.use().tex("uData", this.data).tex("uOpen", this.open);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.face.fb);
    this.p.face.use().tex("uAt", this.rise.at);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(this.plane);
    this.stale = true;
    this.catchUp(still || first, every);
  }
  private catchUp(now: boolean, every: number) {
    if (!this.stale || (!now && performance.now() - this.litAt < every)) return;
    this.stale = false;
    this.lit++;
    this.litAt = performance.now();
    if (!this.at) return;
    this.gl.disable(this.gl.BLEND);
    this.lookRound();
    this.gl.bindVertexArray(this.plane);
  }

  /** Where it is in the way of itself, and of everything else: seen from each of the ways light comes. */
  private lookRound() {
    const { gl, low, high } = this;
    const mid = [0, 1, 2].map((c) => (low[c]! + high[c]!) / 2) as V3;
    const r = Math.hypot(high[0] - low[0], high[1] - low[1], high[2] - low[2]) / 2 + 0.02;
    this.deepest = r * 2;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.ways.fb);
    gl.viewport(0, 0, this.ways.w, this.ways.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const p = this.p.deep.use().tex("uAt", this.rise.at).f("uFlip", 0);
    const { vao, count } = this.index![4];
    gl.bindVertexArray(vao);
    LOOKS.forEach((d, i) => {
      const w: V3 = [-d[0], -d[1], -d[2]];
      const x0: V3 = Math.abs(w[2]) < 0.9 ? [-w[1], w[0], 0] : [0, -w[2], w[1]];
      const l = Math.hypot(...x0);
      const x = x0.map((v) => v / l) as V3;
      const y: V3 = [w[1] * x[2] - w[2] * x[1], w[2] * x[0] - w[0] * x[2], w[0] * x[1] - w[1] * x[0]];
      const at = (v: V3) => -(v[0] * mid[0] + v[1] * mid[1] + v[2] * mid[2]) / r;
      const m = f32(x[0] / r, y[0] / r, w[0] / r, 0, x[1] / r, y[1] / r, w[1] / r, 0, x[2] / r, y[2] / r, w[2] / r, 0, at(x), at(y), at(w), 1);
      this.looks.set(m, i * 16);
      gl.viewport((i % ACROSS) * TILE, Math.floor(i / ACROSS) * TILE, TILE, TILE);
      p.matrix("uSees", m);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    });
    gl.disable(gl.DEPTH_TEST);
  }
  private tellRound(p: Program, r: Round) {
    return p.tex("uWays", this.ways.tex).matrices("uLook", this.looks).f("uDeep", this.deepest).many("uFrom", 3, r.from).f("uSpots", ...r.spots);
  }

  /** The light that falls on every spot of it. */
  light(r: Round) {
    if (!this.at) return;
    const { gl } = this;
    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lamp.fb);
    gl.viewport(0, 0, W, H);
    this.tellRound(this.p.light.use(), r).tex("uAt", this.rise.at).tex("uFace", this.face.tex).tex("uOpen", this.rise.open);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(this.plane);
  }

  /** It keeps the light of the room off what it lies on. `to` is that light, and `tell` says what else a place there needs. */
  shade(to: Target, top: readonly number[] | null, r: Round, box: [number, number, number, number], tell: (p: Program) => void) {
    if (!this.at) return;
    const { gl } = this;
    const [x0, y0, x1, y1] = [Math.max(0, Math.floor(box[0] * to.w)), Math.max(0, Math.floor(box[1] * to.h)), Math.min(to.w, Math.ceil(box[2] * to.w)), Math.min(to.h, Math.ceil(box[3] * to.h))];
    if (x1 <= x0 || y1 <= y0) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
    gl.viewport(0, 0, to.w, to.h);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(x0, y0, x1 - x0, y1 - y0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    const p = this.tellRound(this.shades.use(), r).f("uTable", top ? 1 : 0);
    if (top) p.f("uTop", top[0]!, top[1]!, top[2]!, top[3]!);
    tell(p);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
  }

  /** Only how far it is, for the shadows it throws. */
  deep(sees: Float32Array) {
    if (!this.at) return;
    const { gl } = this;
    this.p.deep.use().tex("uAt", this.rise.at).matrix("uSees", sees).f("uFlip", 0);
    const { vao, count } = this.index![2];
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
    gl.bindVertexArray(this.plane);
  }

  /** The sofa and the table are in front of what is behind them, though they are not drawn here. */
  behindThings(sees: Float32Array) {
    const { gl } = this;
    if (!this.at) return;
    gl.enable(gl.DEPTH_TEST);
    gl.colorMask(false, false, false, false);
    gl.bindVertexArray(this.solids.vao);
    this.p.solid.use().matrix("uSees", sees).f("uFlip", 0);
    gl.drawArrays(gl.TRIANGLES, 0, this.solids.count);
    gl.colorMask(true, true, true, true);
    gl.bindVertexArray(this.plane);
    gl.disable(gl.DEPTH_TEST);
  }

  /** `from` and `to`: only what is between so far and so far out from the wall. */
  draw(o: Look, from = -1, to = 9) {
    if (!this.at) return;
    const { gl } = this;
    gl.enable(gl.DEPTH_TEST);
    for (const kind of ["cloth", "tassel"] as const) {
      const p = this.p[kind].use().matrix("uSees", o.sees).f("uFlip", o.flip).f("uEye", ...o.eye).f("uExposure", o.exposure).f("uBetween", from, to);
      p.tex("uAt", this.rise.at).tex("uOne", this.lamp.one).tex("uTwo", this.lamp.two).tex("uStars", this.made!.stars).tex("uTwill", this.made!.twill);
      o.suns(p);
      o.tellSuns(p);
      o.tellLamps(p);
      if (kind === "cloth") {
        p.tex("uFace", this.face.tex);
        const { vao, count } = this.index![o.flip ? 2 : 1];
        gl.bindVertexArray(vao);
        gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_INT, 0);
      } else {
        p.tex("uData", this.data).f("uSize", this.size);
        gl.bindVertexArray(this.none);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, SIDES * STEPS * 6, TASSELS * STRANDS * 2);
      }
    }
    gl.bindVertexArray(this.plane);
    gl.disable(gl.DEPTH_TEST);
  }
}
export type { RGB };

// The room itself on the graphics chip: the wall with the sofa and the windows as they were rendered from where we sit,
// and the table as it was from straight above. The rendered lights are put together only when one of them changes, into
// one picture of how the light falls on each; after that a moving eye only has to look things up.
import { type Mood, type RGB, type LightName } from "../scene";
import { ALL, BASE, DIST, LAMP, SKY, SUN, SUN_SHADOW } from "./light";
import { Program, send, smoothly, target, type GL, type Picture, type Target } from "./chip";
import { fetchPacked, numbers, picture, type Packed } from "./file";
import { ROWS, COLS, type Probes } from "./probe";

export interface RoomHead {
  near: number;
  far: number;
  /** the lights that were rendered, in the order their pictures are in */
  names: LightName[];
  lights: Record<string, { wallTop: number; tableTop: number; roundTop: number; wall: number; table: number }>;
  bounce: { wall: { top: number; size: [number, number] }; table: { top: number; size: [number, number] }; many: number; at: { table: [number[], number[]]; wall: [number[], number[]] } };
  ask: Record<string, { us: number[]; vs: number[]; zs: number[]; places: number }>;
  askTiles: number;
  /** what of the table is in its picture: left, right, near, far, in metres */
  top: [number, number, number, number];
  middle: [number, number, number];
  wallLight: [number, number];
  tableLight: [number, number];
  blobs: Record<string, [number, number]>;
}

const N = 7; // lights that were rendered

// ---- putting the light together ---------------------------------------------------------------------------------

// Brightness and colour were packed apart. Put them together again, and smooth away the small steps packing leaves.
const UNPACK = `
in vec2 vUv; out vec4 o;
uniform sampler2D uGrey, uTints; uniform float uRow;
void main(){
  vec2 e = 1.0 / vec2(textureSize(uGrey, 0));
  float c = texture(uGrey, vUv).r, sum = c, n = 1.0;
  for (int i = 0; i < 24; i++) {
    int k = i < 12 ? i : i + 1;
    vec2 at = vec2(float(k % 5) - 2.0, float(k / 5) - 2.0);
    float g = texture(uGrey, vUv + at * e).r;
    float w = (1.0 - smoothstep(0.008, 0.022, abs(g - c))) * exp(-dot(at, at) * 0.18);
    sum += g * w; n += w;
  }
  // (each light's colours are a strip of one picture: stay clear of the next one's)
  float rows = float(textureSize(uTints, 0).y) / ${N}.0;
  vec3 tint = texture(uTints, vec2(vUv.x, (uRow + clamp(vUv.y, 0.5 / rows, 1.0 - 0.5 / rows)) / ${N}.0)).rgb * 2.0;
  o = vec4(clamp(pow(tint, vec3(1.0 / 2.2)) * sum / n * 0.8, 0.0, 1.0), 1.0);
}`;

const MIX = `
in vec2 vUv; out vec4 o;
uniform sampler2DArray uLights; uniform vec3 uLight[${N}]; uniform vec2 uMoved[${N}];
uniform sampler2D uString; uniform float uStringMean, uTable;
${BASE}${DIST}
void main(){
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${N}; i++) {
    vec3 l = lin(texture(uLights, vec3(vUv - uMoved[i], float(i))).rgb / 0.8) * uLight[i];
    if (i == 5) {
      // the string shines where its lamps are
      float here = uStringMean;
      if (uTable < 0.5) {
        float d = distAt(vUv);
        vec3 p = placeAt(vUv, d);
        here = mix(texture(uString, vec2(clamp((800.0 + p.x * U) / 1600.0, 0.0, 1.0), 0.5)).r, uStringMean, clamp((D - d) * 1.6, 0.0, 1.0));
      }
      l *= here;
    }
    c += l;
  }
  o = vec4(c, 1.0);
}`;

// where a piece takes away the light of the room round its foot
const SHADE_V = `
in vec2 p; out vec2 vAt;
uniform mat4 uStand; uniform vec4 uSpan; uniform vec4 uTop; uniform float uTable;
${BASE}
void main(){
  vAt = p * 0.5 + 0.5;
  vec3 at = (uStand * vec4(uSpan.w > 0.5 ? vec3(p * uSpan.x, 0.0) : vec3(p.x * uSpan.x, uSpan.y, p.y * uSpan.x), 1.0)).xyz;
  vec2 uv = uTable > 0.5 ? vec2((at.x - uTop.x) / (uTop.y - uTop.x), (uTop.w - at.y) / (uTop.w - uTop.z)) : uvOf(at);
  gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
}`;
const SHADE = `
in vec2 vAt; out vec4 o;
uniform sampler2DArray uShade; uniform vec3 uFrom[12]; uniform float uOpen[12]; uniform float uLift;
void main(){
  float lod = uLift * 30.0;
  vec2 at = vec2(vAt.x, 1.0 - vAt.y);
  vec3 sum = vec3(0.0), all = vec3(0.0);
  for (int l = 0; l < 4; l++) {
    vec3 s = textureLod(uShade, vec3(at, float(l)), lod).rgb;
    for (int k = 0; k < 3; k++) {
      vec3 e = uFrom[l * 3 + k] * uOpen[l * 3 + k];
      sum += e * mix(1.0, s[k], 1.0 / (1.0 + uLift * 14.0)); all += e;
    }
  }
  o = vec4(sum / max(all, 1e-5), 1.0);
}`;

const LAMPS_ON = `
in vec2 vUv; out vec4 o;
uniform sampler2DArray uBounce; uniform vec3 uShare[13]; uniform float uBounceTop, uTable; uniform vec4 uTop;
uniform sampler2D uNormal; uniform float uOut;
${BASE}${DIST}${LAMP}
vec3 straight(vec3 p, vec3 n){
  vec3 c = vec3(0.0);
  for (int i = 0; i < uLamps; i++) {
    vec3 v = p - uLampAt[i].xyz;
    float d = length(v);
    float e = lampSends(i, v, d) * max(dot(n, -v / d), 0.0);
    if (uTable > 0.5) e = lampUnder(i, p, e);
    if (e * max(uLampLight[i].r, uLampLight[i].b) > 0.0004) e *= lampPast(i, p + n * 0.003 - vec3(0.0, uOut, 0.0), n, 28, hash(gl_FragCoord.xy) * 6.283);
    c += uLampLight[i] * e;
  }
  return c;
}
void main(){
  vec3 c = vec3(0.0);
  for (int i = 0; i < 13; i++) if (uShare[i].r > 0.0) c += lin(texture(uBounce, vec3(vUv, float(i))).rgb) * uBounceTop * uShare[i];
  if (uTable > 0.5) c += straight(vec3(mix(uTop.x, uTop.y, vUv.x), mix(uTop.w, uTop.z, vUv.y), TZ), vec3(0, 0, 1));
  else {
    vec3 n = normalize(texture(uNormal, vUv).rgb * 2.0 - 1.0);
    float d = distSmooth(vUv);
    vec2 other = distOther(vUv, d);
    vec3 here = straight(placeAt(vUv, d), n);
    if (other.y > 0.0) here = mix(here, straight(placeAt(vUv, other.x), n), other.y);
    c += here;
  }
  o = vec4(c, 1.0);
}`;

const SUNS = `
in vec2 vUv; out vec4 o;
uniform float uTable, uOut; uniform vec4 uTop;
${BASE}${DIST}${SUN_SHADOW}
void main(){
  vec3 p = uTable > 0.5 ? vec3(mix(uTop.x, uTop.y, vUv.x), mix(uTop.w, uTop.z, vUv.y), TZ) : placeAt(vUv, distSmooth(vUv)) - vec3(0.0, uOut, 0.0);
  o = vec4(past(uSunMapA, uSunSees[0], uSunSize[0], p, 20), past(uSunMapB, uSunSees[1], uSunSize[1], p, 20), 0.0, 1.0);
}`;

// everything there is to be seen from the table, with the lights as they are now
const ROUND = `
in vec2 vUv; out vec4 o;
uniform sampler2D uRound; uniform vec3 uLight[${N}];
void main(){
  ivec2 at = ivec2(vUv * vec2(512.0, 256.0));
  vec3 c = vec3(0.0);
  for (int i = 0; i < ${N}; i++) c += pow(texelFetch(uRound, at + ivec2(0, i * 256), 0).rgb, vec3(2.2)) * uLight[i];
  o = vec4(c, 1.0);
}`;

// ---- what is seen --------------------------------------------------------------------------------------------------

const SEEN = `
uniform vec2 uSize;        // the picture, in its own pixels
uniform vec3 uView;        // room units at the top left, and room units to a pixel
uniform vec3 uShift;       // how far the eye has moved from where the pictures were made, in metres
uniform float uExposure;
`;

const WALL = `
in vec2 vUv; out vec4 o;
uniform int uFlat;         // 1: the light as it is, over the whole picture, for a table to reflect
uniform sampler2D uAlbedo, uNormal, uMask, uLit, uPast;
uniform vec3 uPaint, uCloth, uFilmGlow;
uniform vec4 uFilm, uFaceA, uFaceB;   // where they hang: left, top, right, bottom
uniform vec3 uFaceLightA, uFaceLightB;
uniform float uDetail;
${BASE}${SEEN}${DIST}${SUN}${SKY}
vec3 eye(){ return vec3(0.0, -D, EZ) + uShift; }
float on(vec4 r, vec2 at){ vec2 a = smoothstep(r.xy - 6.0, r.xy + 6.0, at) * (1.0 - smoothstep(r.zw - 6.0, r.zw + 6.0, at)); return a.x * a.y; }
void main(){
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 room = uFlat == 1 ? VIEW.xz + vUv * (VIEW.yw - VIEW.xz) : uView.xy + px * uView.z;
  vec3 w = onWall(room), e = eye();
  // What the moved eye sees through this point: walk out along the line of sight, and stop at the first thing it meets.
  vec2 uv = uvOf(w);
  if (uFlat == 0 && dot(uShift, uShift) > 1e-9) {
    float was = 0.0, wasGap = 1.0;
    vec2 there = uv;
    for (int i = 0; i <= 28; i++) {
      float far = 1.0 / mix(1.0 / 1.2, 1.0 / (D + 0.01), float(i) / 28.0);
      vec2 q = uvOf(e + (w - e) * ((far - uShift.y) / (D - uShift.y)));
      float gap = distAt(q) - far;
      // in front of it a moment ago, and now just past it: it is here (and not something we have gone round behind)
      if (gap <= 0.0 && gap > -0.22) {
        float back = i == 0 ? 0.0 : clamp(gap / (gap - wasGap), 0.0, 1.0);
        float at = mix(far, was, wasGap > 0.35 ? 0.0 : back);
        there = uvOf(e + (w - e) * ((at - uShift.y) / (D - uShift.y)));
        break;
      }
      // Only open space counts. Where a thing has moved aside and shown a strip the pictures never saw, the strip takes
      // its look from the last bit of background passed on the way, not from the thing itself.
      if (gap > 0.0) { there = q; was = far; wasGap = gap; }
    }
    // settle on the exact spot, now with the distances read smoothly
    for (int i = 0; i < 2; i++) {
      float at = distSmooth(there);
      vec2 q = uvOf(e + (w - e) * ((at - uShift.y) / (D - uShift.y)));
      if (abs(distAt(q) - at) < 0.05) there = q;
    }
    uv = there;
  }
  float d = distSmooth(uv);
  vec3 p = placeAt(uv, d);
  vec3 m = texture(uMask, uv).rgb;
  vec3 alb = lin(texture(uAlbedo, uv).rgb);
  vec2 r0 = VIEW.xz + uv * (VIEW.yw - VIEW.xz);
  // close up, the plaster and the cloth have a grain finer than the picture can hold
  if (uDetail > 0.0) {
    float plaster = vnoise(r0 * 0.9) * 0.6 + vnoise(r0 * 2.3) * 0.4;
    float weave = (sin(r0.x * 5.2 + vnoise(r0 * 0.7) * 2.0) * sin(r0.y * 5.2 + vnoise(r0.yx * 0.7) * 2.0)) * 0.35 + 0.5 + (vnoise(r0 * 1.7) - 0.5) * 0.6;
    alb *= 1.0 + (mix(plaster, weave, m.g) - 0.5) * mix(0.10, 0.2, m.g) * uDetail;
  }
  alb *= mix(vec3(1.0), uPaint, m.r) * mix(vec3(1.0), uCloth, m.g);
  vec3 n = normalize(texture(uNormal, uv).rgb * 2.0 - 1.0);
  vec3 light = texture(uLit, uv).rgb;
  vec2 past = texture(uPast, uv).rg;
  // (along an edge, some of it falls on what is in front there and the rest on what is behind)
  vec3 both = distBoth(uv);
  vec2 sun = vec2(sunIn(placeAt(uv, both.x), uDirA), sunIn(placeAt(uv, both.x), uDirB));
  if (both.z < 1.0) sun = mix(vec2(sunIn(placeAt(uv, both.y), uDirA), sunIn(placeAt(uv, both.y), uDirB)), sun, both.z);
  light += uSunA * sun.x * max(dot(n, -uDirA), 0.0) * past.r + uSunB * sun.y * max(dot(n, -uDirB), 0.0) * past.g;
  // the film spills a little of itself on the wall round it
  light += uFilmGlow * 0.16 * exp(-length(max(max(uFilm.xy - r0, r0 - uFilm.zw), 0.0)) / 90.0) * smoothstep(0.03, 0.0, D - d);
  vec3 sky = skyThrough(w - e, w.x < 0.0);
  if (uFlat == 1) {
    // (outside is a good deal brighter than a screen can show, and a table shows it)
    vec3 c = mix(alb * light, sky * 2.4 / uExposure, m.b);
    c = mix(c, uFaceLightA / uExposure, on(uFaceA, r0));
    c = mix(c, uFaceLightB / uExposure, on(uFaceB, r0));
    c = mix(c, uFilmGlow * 0.8 / uExposure, on(uFilm, r0) * step(0.001, uFilmGlow.g));
    o = vec4(c, 1.0);
    return;
  }
  vec3 c = mix(tone(alb * light * uExposure), tone(sky * 1.05), m.b);
  // past the edge of the pictures (a very wide screen) the room goes on into shadow
  vec2 beyond = max(max(-uv, uv - 1.0), 0.0);
  c *= exp(-(beyond.x + beyond.y) * 26.0);
  o = vec4(c + (hash(gl_FragCoord.xy) - 0.5) / 255.0, 1.0);
}`;

// Things that stand on the table, as oiled oak shows them: clear where they touch it, and the higher up a thing is the
// more it is drawn out toward us and lost. uHigh is how high above the table each part of the picture is.
const SMEAR = `
out vec4 o;
uniform sampler2D uMirror, uHigh;
${BASE}${SEEN}
const int N = 6, M = 2;
// how much of a soft spot of this size lies before x
float upTo(float x){ return 0.5 + 0.5 * tanh(clamp(x * 0.85, -8.0, 8.0)); }
void main(){
  o = vec4(0.0);
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec3 w = onWall(uView.xy + px * uView.z), e = vec3(0.0, -D, EZ) + uShift;
  if (w.z > e.z - 0.02) return;
  vec3 p = e + (w - e) * (TZ - e.z) / (w.z - e.z);
  if (p.y > 0.1) return;
  float far = length(e - p), nv = max((e.z - p.z) / far, 0.05);
  // how far on the screen a slope of the wood throws what is a long way behind it
  float most = 2.0 * 0.124 * D * U / uView.z;
  vec2 reach = most * vec2(nv, 1.0);
  vec4 sum = vec4(0.0);
  for (int j = -M; j <= M; j++) for (int i = -N; i <= N; i++) {
    // (steps that grow outward: what is low needs small ones, what is high needs long ones)
    vec2 c = vec2(j, i) / vec2(float(M) + 0.5, float(N) + 0.5), h = 0.5 / vec2(float(M) + 0.5, float(N) + 0.5);
    vec2 lo = c - h, hi = c + h;
    lo = sign(lo) * lo * lo * reach; hi = sign(hi) * hi * hi * reach;
    vec2 at = (gl_FragCoord.xy + (lo + hi) * 0.5) / uSize;
    float lod = max(log2(max(hi.x - lo.x, hi.y - lo.y)) - 0.6, 0.0);
    vec2 high = textureLod(uHigh, at, lod).rg;
    if (high.g < 1e-3) continue;
    float l = max(high.r / high.g, 0.0) / nv;
    vec2 s = reach * l / (far + l) + vec2(0.35, 0.7);
    float weight = (upTo(hi.x / s.x) - upTo(lo.x / s.x)) * (upTo(hi.y / s.y) - upTo(lo.y / s.y));
    sum += textureLod(uMirror, at, lod) * weight;
  }
  o = sum;
}`;

const TABLE = `
out vec4 o;
uniform sampler2D uAlbedo, uRelief, uLit, uPast, uName, uBehind, uMirror;
uniform vec4 uTop; uniform vec3 uWood, uSideA, uSideB; uniform float uDetail;
${BASE}${SEEN}${SUN}
// what lies that way from here: the wall, a side wall or the ceiling, as wide as the wood blurs it
vec3 thatWay(vec3 p, vec3 r, float wide){
  float t = r.y > 0.0 ? -p.y / r.y : 9.0;
  t = min(t, (HW * sign(r.x) - p.x) / (abs(r.x) < 1e-4 ? 1e-4 : r.x));
  if (r.z > 0.0) t = min(t, (CEIL - p.z) / r.z);
  vec3 q = p + r * t;
  float units = wide * t * U * D / max(q.y + D, 0.2);
  return textureLod(uBehind, clamp(uvOf(q), 0.003, 0.997), max(log2(units / 3.5), 0.0)).rgb;
}
float ggx(float nh, float a){ float d = nh * nh * (a * a - 1.0) + 1.0; return a * a / (PI * d * d); }
void main(){
  vec2 px = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec3 w = onWall(uView.xy + px * uView.z), e = vec3(0.0, -D, EZ) + uShift;
  float t = (TZ - e.z) / min(w.z - e.z, -1e-4);
  vec3 p = e + (w - e) * t;
  vec2 fw = max(fwidth(p.xy), 1e-6);
  // its edges, smooth
  float a = clamp((uTop.w - 0.004 - p.y) / fw.y + 0.5, 0.0, 1.0) * clamp((uTop.y - 0.004 - abs(p.x)) / fw.x + 0.5, 0.0, 1.0);
  if (a <= 0.0 || w.z > e.z - 0.02) discard;
  vec2 uv = vec2((p.x - uTop.x) / (uTop.y - uTop.x), (uTop.w - p.y) / (uTop.w - uTop.z));
  vec3 alb = lin(texture(uAlbedo, uv).rgb);
  if (uDetail > 0.0) alb *= 1.0 + (vnoise(vec2(p.x * 60.0, p.y * 900.0)) - 0.5) * 0.12 * uDetail;
  alb *= uWood;
  // (three greys, one under the other: how it leans along and across, and how rough it is)
  vec2 third = vec2(uv.x, clamp(uv.y, 0.001, 0.999) / 3.0);
  vec3 n = normalize(vec3((texture(uRelief, third).r - 0.5) * 0.5, (texture(uRelief, third + vec2(0.0, 1.0 / 3.0)).r - 0.5) * 0.5, 1.0));
  float rough = clamp(texture(uRelief, third + vec2(0.0, 2.0 / 3.0)).r, 0.2, 0.9), A = rough * rough;
  // the far edge is rounded off
  n = normalize(n + vec3(0.0, smoothstep(0.004, 0.0, uTop.w - 0.004 - p.y) * 0.9, 0.0));

  // the name, carved into it
  float cut = 0.0; vec2 slope = vec2(0.0);
  vec2 q = vec2(p.x / 0.80 + 0.5, (-p.y - 0.80) / 0.32);
  if (q.x > 0.0 && q.x < 1.0 && q.y > 0.0 && q.y < 1.0) {
    vec2 h = 1.0 / vec2(textureSize(uName, 0));
    cut = texture(uName, q).r;
    slope = vec2(texture(uName, q + vec2(h.x * 1.5, 0)).r - texture(uName, q - vec2(h.x * 1.5, 0)).r, texture(uName, q + vec2(0, h.y * 1.5)).r - texture(uName, q - vec2(0, h.y * 1.5)).r);
    alb *= mix(1.0, 0.46, smoothstep(0.2, 0.9, cut));
    n = normalize(n + vec3(slope.x, -slope.y, 0.0) * 0.9);
  }

  vec3 light = texture(uLit, uv).rgb;
  // the cut edges catch whichever side is brighter
  light *= 1.0 + clamp(dot(slope, vec2(dot(uSideB - uSideA, vec3(0.33)), -0.35)) * 1.5, -0.45, 0.9);
  vec2 past = texture(uPast, uv).rg;
  vec3 v = normalize(e - p);
  float nv = max(dot(n, v), 0.05);
  vec3 sunA = uSunA * sunIn(p, uDirA) * past.r, sunB = uSunB * sunIn(p, uDirB) * past.g;
  float la = max(dot(n, -uDirA), 0.0), lb = max(dot(n, -uDirB), 0.0);
  light += sunA * la + sunB * lb;
  vec3 c = alb * light;

  // What it reflects. Oiled oak is not smooth: what stands upright is drawn out long toward us, and hardly sideways.
  // Of all the ways its surface leans, those that lean towards the eye are seen most (vh; along the far edge all of them
  // lean away from it, and something has to be left), and those that lie in the shade of the next least (past).
  vec3 flat_ = normalize(vec3(p.xy - e.xy, 0.0));
  vec3 shine = vec3(0.0); float all = 0.0, most = 0.0;
  for (int i = 0; i < 9; i++) {
    float s = (float(i) - 4.0) / 4.0 * 1.9;
    vec3 h = normalize(n + flat_ * s * A * 0.72);
    vec3 r = reflect(-v, h);
    r.z = max(r.z, 0.02);
    float vh = max(dot(v, h), 0.02), weight = exp(-s * s) * vh / max(h.z, 0.3), up = max(r.z, 0.02);
    float fr = (0.036 + 0.964 * pow(1.0 - vh, 5.0)) * 2.0 / (1.0 + sqrt(1.0 + A * A * (1.0 / (up * up) - 1.0)));
    shine += thatWay(p, normalize(r), 1.7 * A * nv + 0.05) * weight * fr;
    most += weight * fr;
    all += weight;
  }
  shine /= all;
  // things standing on it are in the way of that, and are seen in it themselves
  // (SMEAR has drawn them out already. The grain nudges them a little, so that they lie in the wood and not over it)
  vec4 mirror = texture(uMirror, gl_FragCoord.xy / uSize + n.xy * vec2(0.012, 0.03));
  shine = shine * (1.0 - mirror.a) + mirror.rgb * most / all;
  c += shine * mix(1.0, 0.6, cut);
  // and the sun glances off it
  vec3 ha = normalize(v - uDirA), hb = normalize(v - uDirB);
  c += sunA * la * PI * ggx(max(dot(n, ha), 0.0), A) * (0.036 + 0.964 * pow(1.0 - max(dot(v, ha), 0.0), 5.0)) / (4.0 * max(nv, la) * max(min(nv, la), 0.1) + 0.05);
  c += sunB * lb * PI * ggx(max(dot(n, hb), 0.0), A) * (0.036 + 0.964 * pow(1.0 - max(dot(v, hb), 0.0), 5.0)) / (4.0 * max(nv, lb) * max(min(nv, lb), 0.1) + 0.05);
  vec3 seen = tone(c * uExposure) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(seen * a, a);
}`;

// how light falls on a sheet of paper on the wall, for what hangs there
const PAPER = `
out vec4 o;
uniform sampler2D uLit, uPast; uniform vec4 uFilm; uniform vec3 uFilmGlow;
${BASE}${SEEN}${SUN}
void main(){
  vec2 room = uView.xy + vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y) * uView.z;
  vec3 w = onWall(room);
  // Lower down the pictures show the sofa, not the wall. Something hung in front of that is lit like the wall just above
  // it, or its folds would show through it.
  float low = mix(mix(576.0, 528.0, smoothstep(360.0, 420.0, abs(room.x - 800.0))), 484.0, smoothstep(520.0, 560.0, abs(room.x - 800.0)));
  vec2 uv = uvOf(onWall(vec2(room.x, min(room.y, low))));
  vec3 c = texture(uLit, uv).rgb;
  vec2 past = texture(uPast, uv).rg;
  c += uSunA * sunIn(w, uDirA) * max(uDirA.y, 0.0) * past.r + uSunB * sunIn(w, uDirB) * max(uDirB.y, 0.0) * past.g;
  c += uFilmGlow * 0.10 * exp(-length(max(max(uFilm.xy - room, room - uFilm.zw), 0.0)) / 120.0);
  // paper keeps more of its own colour than the wall does: the eye makes up for warm light
  vec3 seen = min(tone(c * uExposure) / 0.95, 1.0);
  float grey = dot(seen, vec3(0.3, 0.6, 0.1));
  // and by lamplight it is still easy to read and to draw on (brighter, but in the colour that the light has)
  o = vec4(min(mix(vec3(grey), seen, 0.8) * pow(max(grey, 0.001), -0.34), 1.0), 1.0);
}`;

/** The view, as every program that draws to the screen wants it. */
export interface Seeing {
  w: number;
  h: number;
  left: number;
  top: number;
  /** room units to a pixel */
  perPixel: number;
  shift: RGB;
  exposure: number;
  detail: number;
}

export interface Suns {
  a: { dir: RGB; light: RGB };
  b: { dir: RGB; light: RGB };
  time: number;
}

type Box = { x: number; y: number; w: number; h: number } | null;
export interface Wall {
  paint: RGB;
  cloth: RGB;
  wood: RGB;
  film: Box;
  filmGlow: RGB;
  faces: { a: Box; b: Box };
  faceLight: { a: RGB; b: RGB };
}

const AWAY = [-9e4, -9e4, -9e4, -9e4] as const;
const edges = (r: Box): [number, number, number, number] => (r ? [r.x, r.y, r.x + r.w, r.y + r.h] : [...AWAY]);

export class Room {
  head!: RoomHead;
  probes!: Probes;
  wallLit!: Target;
  /** the same for paper on the wall, once something else hangs there, and how far that reaches into the room */
  private paperLit: Target | null = null;
  private paperPast: Target | null = null;
  private out = 0;
  tableLit!: Target;
  wallPast!: Target;
  tablePast!: Target;
  behind!: Target;
  round!: Target;
  private p!: Record<"mix" | "shade" | "lamps" | "suns" | "round" | "wall" | "table" | "smear" | "paper", Program>;
  private pics = new Map<string, Picture>();
  private wallLights!: WebGLTexture;
  private tableLights!: WebGLTexture;
  private bounce!: Record<"wall" | "table", WebGLTexture>;
  private stringMean = 0;

  constructor(private gl: GL) {}

  async load(base: string, version: string, fine: boolean) {
    const gl = this.gl;
    const [room, made] = await Promise.all([fetchPacked<RoomHead>(`${base}/empty.room?v=${version}`), fetchPacked<RoomHead>(`${base}/${fine ? "fine" : "small"}.room?v=${version}`)]);
    this.head = room.head;
    const names = [...this.head.names.flatMap((n) => [`wall-${n}`, `table-${n}`]), "wall-tints", "table-tints", "wall-normal", "wall-dist", "wall-mask", "round", "bounce-wall", "bounce-table"];
    const [pictures, surfaces, ask] = await Promise.all([
      Promise.all(names.map((n) => picture(room.part(n)))),
      Promise.all(["wall", "table", "table-normal"].map((n) => picture(made.part(n)))),
      numbers(room.part("ask")),
    ]);
    if (gl.isContextLost()) return;
    const of = (n: string) => pictures[names.indexOf(n)]!;
    this.programs();
    this.pics.set("normal", send(gl, of("wall-normal")));
    this.pics.set("dist", send(gl, of("wall-dist"), { exact: true }));
    this.pics.set("mask", send(gl, of("wall-mask")));
    this.pics.set("roundSheet", send(gl, of("round"), { exact: true }));
    this.pics.set("wall", send(gl, surfaces[0]!, { mips: true }));
    this.pics.set("table", send(gl, surfaces[1]!, { mips: true }));
    this.pics.set("relief", send(gl, surfaces[2]!, { mips: true }));
    for (const n of ["skyA", "skyB", "name"]) this.pics.set(n, send(gl, new ImageData(new Uint8ClampedArray([0, 0, 0, 255]), 1, 1)));
    this.string([]);
    this.wallLights = this.unpackLights("wall", of);
    this.tableLights = this.unpackLights("table", of);
    this.bounce = { wall: this.layers(of("bounce-wall"), this.head.bounce.wall.size), table: this.layers(of("bounce-table"), this.head.bounce.table.size) };
    this.wallLit = target(gl, ...this.head.wallLight, gl.RGBA16F);
    this.wallPast = target(gl, ...this.head.wallLight, gl.RGBA8);
    // (fine enough for the edge of a shadow close to us)
    const wide = fine ? 2048 : 1280;
    const deep = Math.round((wide * (this.head.top[3] - this.head.top[2])) / (this.head.top[1] - this.head.top[0]));
    this.tableLit = target(gl, wide, deep, gl.RGBA16F);
    this.tablePast = target(gl, wide, deep, gl.RGBA8);
    this.behind = target(gl, 800, 514, gl.RGBA16F, 8);
    this.round = target(gl, 512, 256, gl.RGBA16F, 8);
    this.probes = askedFor(room, ask);
    for (const pic of [...pictures, ...surfaces]) pic.close();
  }

  private programs() {
    const gl = this.gl;
    const all = (frag: string) => new Program(gl, ALL, frag, ["p"]);
    this.p = { mix: all(MIX), shade: new Program(gl, SHADE_V, SHADE, ["p"]), lamps: all(LAMPS_ON), suns: all(SUNS), round: all(ROUND), wall: all(WALL), table: all(TABLE), smear: all(SMEAR), paper: all(PAPER) };
    for (const p of Object.values(this.p)) p.check();
  }

  private unpackLights(kind: "wall" | "table", of: (n: string) => ImageBitmap): WebGLTexture {
    const gl = this.gl;
    const [w, h] = this.head[`${kind}Light`];
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGB10_A2, w, h, N);
    smoothly(gl, gl.TEXTURE_2D_ARRAY, gl.LINEAR);
    const prog = new Program(gl, ALL, UNPACK, ["p"]);
    prog.check();
    const tints = send(gl, of(`${kind}-tints`));
    const fb = gl.createFramebuffer()!;
    gl.viewport(0, 0, w, h);
    this.head.names.forEach((n, i) => {
      const grey = send(gl, of(`${kind}-${n}`), { grey: true });
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTextureLayer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, tex, 0, i);
      prog.use().tex("uGrey", grey.tex).tex("uTints", tints.tex).f("uRow", i);
      this.fill();
      gl.deleteTexture(grey.tex);
    });
    gl.deleteTexture(tints.tex);
    gl.deleteFramebuffer(fb);
    gl.deleteProgram(prog.id);
    return tex;
  }

  private layers(sheet: ImageBitmap, [w, h]: [number, number]): WebGLTexture {
    const gl = this.gl;
    const n = Math.round(sheet.height / h);
    const c = new OffscreenCanvas(w, h);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 1, gl.RGBA8, w, h, n);
    for (let i = 0; i < n; i++) {
      g.drawImage(sheet, 0, -i * h);
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, w, h, 1, gl.RGBA, gl.UNSIGNED_BYTE, g.getImageData(0, 0, w, h));
    }
    smoothly(gl, gl.TEXTURE_2D_ARRAY, gl.LINEAR);
    return tex;
  }

  /** Draw over all of what is being drawn to. */
  fill() {
    this.gl.drawArrays(this.gl.TRIANGLES, 0, 3);
  }

  show(name: "skyA" | "skyB" | "name", src: TexImageSource) {
    const was = this.pics.get(name)!;
    this.pics.set(name, send(this.gl, src, { was: was.tex }));
  }
  pic(name: string) {
    return this.pics.get(name)!.tex;
  }

  /** Where along the wall the lamps on the string are, in room units. */
  string(xs: number[]) {
    const n = 128;
    const px = new Uint8ClampedArray(n * 4);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const at = ((i + 0.5) / n) * 1600;
      let v = 0;
      for (const x of xs) v += Math.exp(-(((at - x) / 70) ** 2));
      const here = Math.min(1, v * 0.62);
      sum += here;
      px[i * 4] = here * 255;
      px[i * 4 + 3] = 255;
    }
    this.stringMean = sum / n;
    this.pics.set("string", send(this.gl, new ImageData(px, n, 1), { was: this.pics.get("string")?.tex }));
  }
  get stringShare() {
    return this.stringMean;
  }

  private dist(p: Program) {
    return p.tex("uDist", this.pic("dist")).f("uNear", this.head.near).f("uFar", this.head.far);
  }

  /** Put the rendered lights together. What stands in the room is laid over it after that (`shade`, `lampsOn`). */
  mix(mood: Mood, moved: Partial<Record<LightName, [number, number]>>) {
    const gl = this.gl;
    const names = this.head.names;
    for (const kind of ["wall", "table"] as const) {
      const to = kind === "wall" ? this.wallLit : this.tableLit;
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      const span = kind === "wall" ? [2800, 1800] : [(this.head.top[1] - this.head.top[0]) * 560, 1e9];
      this.dist(this.p.mix.use())
        .tex("uLights", kind === "wall" ? this.wallLights : this.tableLights, gl.TEXTURE_2D_ARRAY)
        .tex("uString", this.pic("string"))
        .many("uLight", 3, names.flatMap((n) => mood.lights[n].map((v) => v * this.head.lights[n]![`${kind}Top`])))
        // (the film and the two faces can be moved: their light goes along with them)
        .many("uMoved", 2, names.flatMap((n) => [(moved[n]?.[0] ?? 0) / span[0]!, (moved[n]?.[1] ?? 0) / span[1]!]))
        .f("uStringMean", this.stringMean)
        .f("uTable", kind === "table" ? 1 : 0);
      this.fill();
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.round.fb);
    gl.viewport(0, 0, 512, 256);
    this.p.round
      .use()
      .tex("uRound", this.pic("roundSheet"))
      .many("uLight", 3, names.flatMap((n) => mood.lights[n].map((v) => v * this.head.lights[n]!.roundTop * (n === "string" ? this.stringMean : 1))));
    this.fill();
    gl.bindTexture(gl.TEXTURE_2D, this.round.tex);
    gl.generateMipmap(gl.TEXTURE_2D);
  }

  /** A piece takes the room's light away from round its foot. */
  shade(on: "wall" | "table", s: { stand: Float32Array; reach: number; back: number; upright: boolean; picture: WebGLTexture; from: Float32Array; open: number[]; lift: number }) {
    const gl = this.gl;
    const to = on === "wall" ? this.wallLit : this.tableLit;
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
    gl.viewport(0, 0, to.w, to.h);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.DST_COLOR, gl.ZERO);
    this.p.shade
      .use()
      .matrix("uStand", s.stand)
      .f("uSpan", s.reach, s.back, 0, s.upright ? 1 : 0)
      .f("uTop", ...this.head.top)
      .f("uTable", on === "table" ? 1 : 0)
      .tex("uShade", s.picture, gl.TEXTURE_2D_ARRAY)
      .many("uFrom", 3, s.from)
      .many("uOpen", 1, s.open)
      .f("uLift", s.lift);
    gl.drawArrays(gl.TRIANGLES, 3, 6);
    gl.disable(gl.BLEND);
  }

  /**
   * Paper may hang in front of a shelf or a frame, and is not dark where that touches the wall. So what hangs on the wall
   * is shaded in after this, and from here on paper has a light of its own, with its shadows looked for `out` metres in
   * front of the wall. (Where nothing hangs, `out` is 0, and it has the wall's.)
   */
  paperApart(out: number) {
    const { gl, wallLit: { fb, w, h } } = this;
    this.out = out;
    if (!out) return;
    this.paperLit ??= target(gl, w, h, gl.RGBA16F);
    this.paperPast ??= target(gl, w, h, gl.RGBA8);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, fb);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.paperLit.fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  }

  /** What a program has to know to find the places the light on the wall is of. */
  tellWall = (p: Program) => this.dist(p).tex("uNormal", this.pic("normal"));

  /** The lamps, over what the rest of the light has done. `set` hands a program everything about them. */
  lampsOn(set: (p: Program) => void, shares: Float32Array) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (const [kind, to, out] of [["wall", this.wallLit, 0], ["table", this.tableLit, 0], ["wall", this.out ? this.paperLit : null, this.out]] as const) {
      if (!to) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      const p = this.dist(this.p.lamps.use())
        .f("uOut", out)
        .tex("uNormal", this.pic("normal"))
        .tex("uBounce", this.bounce[kind], gl.TEXTURE_2D_ARRAY)
        .many("uShare", 3, shares)
        .f("uBounceTop", this.head.bounce[kind].top)
        .f("uTable", kind === "table" ? 1 : 0)
        .f("uTop", ...this.head.top);
      set(p);
      this.fill();
    }
    gl.disable(gl.BLEND);
  }

  /** What of the two suns gets past the furniture, or all of it. */
  sunsPast(set: ((p: Program) => void) | null) {
    const gl = this.gl;
    for (const [kind, to, out] of [["wall", this.wallPast, 0], ["table", this.tablePast, 0], ["wall", this.out ? this.paperPast : null, this.out]] as const) {
      if (!to) continue;
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.fb);
      gl.viewport(0, 0, to.w, to.h);
      if (!set) {
        gl.clearColor(1, 1, 1, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        continue;
      }
      const p = this.dist(this.p.suns.use()).f("uOut", out).f("uTable", kind === "table" ? 1 : 0).f("uTop", ...this.head.top);
      set(p);
      this.fill();
    }
  }

  suns(p: Program, s: Suns) {
    return p.f("uSunA", ...s.a.light).f("uSunB", ...s.b.light).f("uDirA", ...s.a.dir).f("uDirB", ...s.b.dir).f("uTime", s.time);
  }
  private seeing(p: Program, s: Seeing) {
    return p.f("uSize", s.w, s.h).f("uView", s.left, s.top, s.perPixel).f("uShift", ...s.shift).f("uExposure", s.exposure);
  }

  /** The wall, the sofa and the windows. With `flat`, all of it as light, for the table to reflect. */
  wall(see: Seeing, suns: Suns, w: Wall, flat = false) {
    const gl = this.gl;
    if (flat) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.behind.fb);
      gl.viewport(0, 0, this.behind.w, this.behind.h);
    }
    const p = this.dist(this.seeing(this.p.wall.use(), see))
      .i("uFlat", flat ? 1 : 0)
      .tex("uAlbedo", this.pic("wall"))
      .tex("uNormal", this.pic("normal"))
      .tex("uMask", this.pic("mask"))
      .tex("uLit", this.wallLit.tex)
      .tex("uPast", this.wallPast.tex)
      .tex("uSkyA", this.pic("skyA"))
      .tex("uSkyB", this.pic("skyB"))
      .f("uPaint", ...w.paint)
      .f("uCloth", ...w.cloth)
      .f("uFilmGlow", ...w.filmGlow)
      .f("uFilm", ...edges(w.film))
      .f("uFaceA", ...edges(w.faces.a))
      .f("uFaceB", ...edges(w.faces.b))
      .f("uFaceLightA", ...w.faceLight.a)
      .f("uFaceLightB", ...w.faceLight.b)
      .f("uDetail", flat ? 0 : see.detail);
    this.suns(p, suns);
    this.fill();
    if (flat) {
      gl.bindTexture(gl.TEXTURE_2D, this.behind.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
  }

  /** What stands on the table, upside down, as the wood will show it. Drawn to whatever is being drawn to. */
  smear(see: Seeing, mirror: WebGLTexture, high: WebGLTexture) {
    this.seeing(this.p.smear.use(), see).tex("uMirror", mirror).tex("uHigh", high);
    this.fill();
  }

  /** The table, over what is there. `mirror` is what stands on it, as it is seen in the wood. */
  table(see: Seeing, suns: Suns, w: Wall, mood: Mood, mirror: WebGLTexture) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const p = this.seeing(this.p.table.use(), see)
      .tex("uAlbedo", this.pic("table"))
      .tex("uRelief", this.pic("relief"))
      .tex("uLit", this.tableLit.tex)
      .tex("uPast", this.tablePast.tex)
      .tex("uName", this.pic("name"))
      .tex("uBehind", this.behind.tex)
      .tex("uMirror", mirror)
      .f("uTop", ...this.head.top)
      .f("uWood", ...w.wood)
      .f("uSideA", ...mood.lights.sideA)
      .f("uSideB", ...mood.lights.sideB)
      .f("uDetail", see.detail);
    this.suns(p, suns);
    this.fill();
    gl.disable(gl.BLEND);
  }

  paper(see: Seeing, suns: Suns, w: Wall) {
    const p = this.seeing(this.p.paper.use(), see)
      .tex("uLit", (this.out ? this.paperLit! : this.wallLit).tex)
      .tex("uPast", (this.out ? this.paperPast! : this.wallPast).tex)
      .f("uFilm", ...edges(w.film))
      .f("uFilmGlow", ...w.filmGlow);
    this.suns(p, suns);
    this.fill();
  }
}

/** The tiny pictures from everywhere a piece can stand, as numbers. */
function askedFor(room: Packed<RoomHead>, sheet: ImageData): Probes {
  const { head } = room;
  const bytes = room.part("ask-scale");
  const scale = new Float32Array(bytes.slice().buffer);
  const lights = head.names.length + head.bounce.many;
  const on: Probes["on"] = {};
  let tile = 0;
  for (const [name, g] of Object.entries(head.ask)) {
    const values = new Float32Array(g.places * lights * ROWS * COLS * 3);
    let at = 0;
    for (let i = 0; i < g.places * lights; i++, tile++) {
      const [x0, y0] = [(tile % head.askTiles) * COLS, Math.floor(tile / head.askTiles) * ROWS];
      const [most, r, gr, b] = [scale[tile * 4]!, scale[tile * 4 + 1]!, scale[tile * 4 + 2]!, scale[tile * 4 + 3]!];
      for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLS; x++) {
          const v = (sheet.data[((y0 + y) * sheet.width + x0 + x) * 4]! / 255) ** 2 * most;
          values[at++] = v * r;
          values[at++] = v * gr;
          values[at++] = v * b;
        }
    }
    // (the places were asked height by height, then out from the wall, then across: as `around` reads them)
    on[name] = { us: g.us, vs: g.vs, zs: g.zs, values };
  }
  return { lights, on };
}

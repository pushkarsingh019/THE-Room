// The light of the room as the graphics chip works it out, in the parts every program here shares. Places are in metres:
// x to the right, y away from us with the wall at 0, z up from the floor. Light is as the renders have it: how bright a
// white, dull surface would be.
import { EYE_D, EYE_Y, EYE_Z, HALF_W, SIDE_WINDOW, TABLE_Z, UNITS, VIEW } from "../../../shared/camera";
import { HORIZON } from "../sky-picture";

const f = (n: number) => (Number.isInteger(n) ? `${n}.0` : String(n));
/** how many lamps can throw shadows at once; what is on beyond that only glows */
export const LAMPS = 6;

/** Draws over all of the picture. */
export const ALL = `in vec2 p; out vec2 vUv; void main(){ vUv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

export const BASE = `
const vec4 VIEW = vec4(${VIEW.map(f).join(", ")});
const float U = ${f(UNITS)}, EY = ${f(EYE_Y)}, EZ = ${f(EYE_Z)}, D = ${f(EYE_D)}, HW = ${f(HALF_W)}, TZ = ${f(TABLE_Z)}, CEIL = 2.62;
const float PI = 3.14159265;
const vec3 LUM = vec3(0.2126, 0.7152, 0.0722);
// the place on the wall that is behind a point of the picture (in room units)
vec3 onWall(vec2 r){ return vec3((r.x - 800.0) / U, 0.0, EZ - (r.y - EY) / U); }
// where the room's pictures have a place, seen from where they were made
vec2 uvOf(vec3 p){ float k = D / max(p.y + D, 0.02) * U; return (vec2(800.0 + p.x * k, EY - (p.z - EZ) * k) - VIEW.xz) / (VIEW.yw - VIEW.xz); }
vec3 lin(vec3 c){ return pow(c, vec3(2.2)); }
vec3 tone(vec3 x){ x = max(x, 0.0); return pow(clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0), vec3(1.0 / 2.2)); }
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float vnoise(vec2 p){ vec2 i = floor(p), g = fract(p); g = g * g * (3.0 - 2.0 * g);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), g.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), g.x), g.y); }
// points spread evenly over a round patch
vec2 spread(int i, int n, float turn){ float r = sqrt((float(i) + 0.5) / float(n)), a = float(i) * 2.39996323 + turn; return r * vec2(cos(a), sin(a)); }
`;

/** What the camera saw from its place: how far away each point of the picture is. */
export const DIST = `
uniform sampler2D uDist;
uniform float uNear, uFar;
float distAt(vec2 uv){
  ivec2 n = textureSize(uDist, 0);
  vec2 c = floor(texelFetch(uDist, clamp(ivec2(uv * vec2(n)), ivec2(0), n - 1), 0).rg * 255.0 + 0.5);
  return uNear + (c.x * 256.0 + c.y) / 65535.0 * (uFar - uNear);
}
// the same, without steps, except across an edge
float distSmooth(vec2 uv){
  vec2 n = vec2(textureSize(uDist, 0));
  vec2 p = uv * n - 0.5, f = fract(p), o = (floor(p) + 0.5) / n, e = 1.0 / n;
  float a = distAt(o), b = distAt(o + vec2(e.x, 0)), c = distAt(o + vec2(0, e.y)), d = distAt(o + e);
  float lo = min(min(a, b), min(c, d)), hi = max(max(a, b), max(c, d));
  return hi - lo > 0.05 ? distAt(uv) : mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
// where an edge runs through a spot: how far away the other side of it is, and how much of the spot is that (up to half)
vec2 distOther(vec2 uv, float d){
  ivec2 n = textureSize(uDist, 0), at = clamp(ivec2(uv * vec2(n)), ivec2(0), n - 1);
  float much = texelFetch(uDist, at, 0).b * 0.5, o = d;
  if (much > 0.0) for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    float t = distAt((vec2(at + ivec2(i, j)) + 0.5) / vec2(n));
    if (abs(t - d) > abs(o - d)) o = t;
  }
  return vec2(o, much);
}
// both sides of an edge that runs through a spot, the near one and the far one, and how much of the spot is the near one:
// as smooth as every other picture of the wall is between its points. Where there is no edge both are the same.
vec3 distBoth(vec2 uv){
  ivec2 n = textureSize(uDist, 0);
  vec2 p = uv * vec2(n) - 0.5, f = fract(p);
  vec4 w = vec4((1.0 - f.x) * (1.0 - f.y), f.x * (1.0 - f.y), (1.0 - f.x) * f.y, f.x * f.y);
  vec4 t, m; // how far away each of the four points round it is, and how much of each belongs to the other side
  for (int i = 0; i < 4; i++) {
    vec3 c = texelFetch(uDist, clamp(ivec2(floor(p)) + ivec2(i & 1, i >> 1), ivec2(0), n - 1), 0).rgb;
    vec2 k = floor(c.rg * 255.0 + 0.5);
    t[i] = uNear + (k.x * 256.0 + k.y) / 65535.0 * (uFar - uNear);
    m[i] = c.b * 0.5;
  }
  float lo = min(min(t.x, t.y), min(t.z, t.w)), hi = max(max(t.x, t.y), max(t.z, t.w)), d = dot(t, w), much = dot(m, w);
  if (hi - lo <= 0.05) {
    if (much < 1e-3) return vec3(d, d, 1.0);
    // (the edge runs right beside these four)
    float o = d, most = max(max(m.x, m.y), max(m.z, m.w));
    for (int i = 0; i < 4; i++) if (m[i] == most) { o = distOther((floor(p) + vec2(i & 1, i >> 1) + 0.5) / vec2(n), t[i]).x; break; }
    return o > d ? vec3(d, o, 1.0 - much) : vec3(o, d, much);
  }
  vec4 near = step(t, vec4((lo + hi) * 0.5)), far = 1.0 - near;
  return vec3(dot(t, near * (w + 1e-4)) / dot(near, w + 1e-4), dot(t, far * (w + 1e-4)) / dot(far, w + 1e-4), dot(near * (1.0 - m) + far * m, w));
}
vec3 placeAt(vec2 uv, float d){ vec3 w = onWall(VIEW.xz + uv * (VIEW.yw - VIEW.xz)); vec3 e = vec3(0.0, -D, EZ); return e + (w - e) * (d / D); }
`;

/** The two suns: in through a side window, past the leaves of a tree outside, and past whatever stands in the way. */
export const SUN = `
const vec4 WIN = vec4(${SIDE_WINDOW.map(f).join(", ")});
uniform vec3 uSunA, uSunB, uDirA, uDirB;
uniform float uTime;
float inside(float v, float a, float b, float s){ return smoothstep(a - s, a + s, v) * (1.0 - smoothstep(b - s, b + s, v)); }
// follow the light back from this place to the window it came in by
float sunIn(vec3 p, vec3 dir){
  float side = sign(dir.x);
  float t = (p.x * side + HW) / max(abs(dir.x), 1e-4);
  if (t < 0.0) return 0.0;
  float y = p.y - dir.y * t, z = p.z - dir.z * t;
  float s = 0.004 + 0.011 * t;
  float w = inside(y, WIN.x, WIN.y, s) * inside(z, WIN.z, WIN.w, s);
  if (w <= 0.0) return 0.0;
  float ym = (WIN.x + WIN.y) * 0.5, zm = WIN.z + (WIN.w - WIN.z) * 0.62;
  float soft = 1.0 / (1.0 + s * 26.0);
  w *= 1.0 - inside(y, ym - 0.017, ym + 0.017, s) * mix(0.5, 1.0, soft);
  w *= 1.0 - inside(z, zm - 0.015, zm + 0.015, s) * mix(0.5, 1.0, soft);
  // the leaves of the tree hardly move
  vec2 q = vec2(y, z) * 5.2 + vec2(sin(uTime * 0.31 + z * 2.0), cos(uTime * 0.23 + y * 2.0)) * 0.10;
  float leaf = vnoise(q) * 0.6 + vnoise(q * 2.3 + 7.0) * 0.4;
  float shade = smoothstep(0.40 - s * 3.0, 0.60 + s * 3.0, leaf + (z - 1.35) * -0.12 + 0.08);
  return w * mix(0.30, 1.0, shade);
}
`;

/** What of a sun gets past the furniture. The further behind a thing, the softer the edge of its shadow. */
export const SUN_SHADOW = `
uniform sampler2D uSunMapA, uSunMapB;
uniform mat4 uSunSees[2];
uniform vec2 uSunSize[2];     // across and deep, in metres, of what each map covers
float past(sampler2D map, mat4 sees, vec2 size, vec3 p, int looks){
  vec3 q = (sees * vec4(p, 1.0)).xyz * 0.5 + 0.5;
  if (size.x <= 0.0 || q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 1.0;
  float bias = 0.0025 / size.y;
  vec2 texel = 1.0 / vec2(textureSize(map, 0));
  float sum = 0.0, n = 0.0;
  float far = 0.004 / size.x;
  for (int i = 0; i < 8; i++) {
    float d = texture(map, q.xy + spread(i, 8, 0.0) * far).r;
    if (d < q.z - bias) { sum += d; n += 1.0; }
  }
  if (n < 0.5) return 1.0;
  float gap = (q.z - sum / n) * size.y;
  float r = max((0.0007 + 0.0075 * gap) / size.x, texel.x * 0.8);
  float lit = 0.0;
  for (int i = 0; i < looks; i++) {
    // between the four nearest, so that no steps show
    vec2 at = (q.xy + spread(i, looks, 1.0) * r) / texel - 0.5, f = fract(at);
    vec2 o = (floor(at) + 0.5) * texel;
    vec4 d = vec4(texture(map, o).r, texture(map, o + vec2(texel.x, 0)).r, texture(map, o + vec2(0, texel.y)).r, texture(map, o + texel).r);
    vec4 l = step(vec4(q.z - bias), d);
    lit += mix(mix(l.x, l.y, f.x), mix(l.z, l.w, f.x), f.y);
  }
  return lit / float(looks);
}
`;

/** The lamps that are on, wherever they stand: how much each sends every way, and what is in the way of it. */
export const LAMP = `
#define LAMPS ${LAMPS}
uniform int uLamps;
uniform vec4 uLampAt[LAMPS];     // the bulb, and how big the lamp is
uniform vec4 uLampFoot[LAMPS];   // where it stands on the table, or z = 0
uniform vec3 uLampLight[LAMPS];
uniform sampler2D uSends;        // for each lamp a row by the angle from straight down, and a row by how far off it is on the table
uniform sampler2D uLampMap;      // for each lamp a row of six looks round it
const float LN = 0.02, LF = 5.0;
// which of the six looks sees this way, where in it, and how deep
vec3 lookOf(vec3 v, out float deep){
  vec3 a = abs(v);
  float face; vec2 q;
  if (a.x >= a.y && a.x >= a.z) { face = v.x > 0.0 ? 0.0 : 1.0; q = v.yz; deep = a.x; }
  else if (a.y >= a.z) { face = v.y > 0.0 ? 2.0 : 3.0; q = v.xz; deep = a.y; }
  else { face = v.z > 0.0 ? 4.0 : 5.0; q = v.xy; deep = a.z; }
  return vec3(q / deep * 0.5 + 0.5, face);
}
float lampSees(int i, vec3 v, out float deep){
  vec3 l = lookOf(v, deep);
  vec2 n = vec2(textureSize(uLampMap, 0));
  float s = n.x / 6.0;
  vec2 at = clamp(l.xy * s, 0.5, s - 0.5);
  float z = texelFetch(uLampMap, ivec2(vec2(l.z * s, float(i) * s) + at), 0).r * 2.0 - 1.0;
  return 2.0 * LF * LN / (LF + LN - z * (LF - LN));
}
float lampPast(int i, vec3 p, vec3 n, int looks, float turn){
  vec3 v = p - uLampAt[i].xyz;
  float d = length(v);
  vec3 w = v / d;
  vec3 s = normalize(cross(w, abs(w.z) < 0.9 ? vec3(0, 0, 1) : vec3(1, 0, 0))), t = cross(w, s);
  float bulb = 0.026, deep, sum = 0.0, c = 0.0;
  float bias = 0.004 + 0.006 * d;
  for (int k = 0; k < 8; k++) {
    vec2 o = spread(k, 8, turn) * bulb * 0.8;
    float z = lampSees(i, v + s * o.x + t * o.y, deep);
    if (z < deep - bias) { sum += z / deep; c += 1.0; }
  }
  if (c < 0.5) return 1.0;
  float b = sum / c;
  float r = clamp(bulb * (1.0 - b) / max(b, 0.05), 0.0012, 0.12);
  float lit = 0.0;
  for (int k = 0; k < looks; k++) {
    vec2 o = spread(k, looks, turn) * r;
    float z = lampSees(i, v + s * o.x + t * o.y, deep);
    lit += smoothstep(-bias * 1.3, -bias * 0.7, z - deep);
  }
  return lit / float(looks);
}
// how much of a lamp comes this way, however the surface lies
float lampSends(int i, vec3 v, float d){
  float a = acos(clamp(-v.z / d, -1.0, 1.0)) / PI;
  return texture(uSends, vec2((a * 128.0 + 0.5) / 129.0, (float(i * 2) + 0.5) / float(LAMPS * 2))).r / (d * d);
}
// what a lamp does to the table it stands on, close by, where its shade is anything but a point
float lampUnder(int i, vec3 p, float far){
  float k = uLampAt[i].w, r = length(p.xy - uLampFoot[i].xy) / k;
  float near = texture(uSends, vec2((sqrt(r / 1.6) * 95.0 + 0.5) / 129.0, (float(i * 2) + 1.5) / float(LAMPS * 2))).r / (k * k);
  return uLampFoot[i].z > 0.5 ? mix(near, far, smoothstep(1.1, 1.5, r)) : far;
}
`;

/** The sky in a side window, as it is on that side now. */
export const SKY = `
uniform sampler2D uSkyA, uSkyB;
vec3 skyThrough(vec3 dir, bool left){
  float az = degrees(atan(abs(dir.x), dir.y));
  float el = degrees(atan(dir.z, length(dir.xy)));
  vec2 uv = vec2((left ? 76.0 - az : az - 18.0) / 58.0, ${f(HORIZON)} - el / 43.5);
  uv = clamp(uv, 0.002, 0.998);
  // (it is a finished picture: this undoes tone(), which then gives back just what was in it)
  vec3 y = lin(left ? texture(uSkyA, uv).rgb : texture(uSkyB, uv).rgb), b = 0.59 * y - 0.03, a = 2.51 - 2.43 * y;
  return (b + sqrt(b * b + 0.56 * a * y)) / (2.1 * a);
}
`;

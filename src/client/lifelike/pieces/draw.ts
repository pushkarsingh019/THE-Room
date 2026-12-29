// The furniture on the graphics chip: real shapes, lit by whatever light the room has where they stand.
//
// What made it look real was worked out beforehand (art/bake.py): how each corner of a piece answers light from twelve
// ways, its own shade and the light bounced about in it included. Here it is asked how bright it is from those twelve
// ways at this place (gl/probe.ts), and that is all added up. What cannot be known beforehand is done as it happens: the
// sun, the lamps, what they are kept from by other things, and what is reflected.
import { ALL, BASE, LAMP, LAMPS, SUN, SUN_SHADOW } from "../gl/light";
import { depths, Program, send, smoothly, type GL, type Target } from "../gl/chip";
import { fetchPacked, inflate, picture } from "../gl/file";
import type { RGB } from "../scene";
import { matrix, turned, type Stand, type V3 } from "./place";
import { footOf, readMeshes, rimOf, type Mesh, type ShapeHead } from "./shape";

const ATTRS = ["aAt", "aNormal", "aUv", "aMade", "aMore", "aL0", "aL1", "aL2", "aL3", "aO0", "aO1", "aO2", "aO3"];

const PLACE = `
in vec3 aAt; in vec2 aUv;
uniform mat4 uStand, uPart, uSees; uniform float uFlip;
`;

const VERT = `${PLACE}
in vec3 aNormal; in vec4 aMade, aMore, aL0, aL1, aL2, aL3, aO0, aO1, aO2, aO3;
uniform vec3 uFrom[24];      // how bright it is from each of the twelve ways, at its left end and at its right
uniform vec3 uWays[12];
uniform float uTops[16];
uniform vec2 uEnds;
uniform vec3 uBelow, uGlow;  // the light on what it stands on, and what its own bulb gives
uniform float uBoth;
uniform vec4 uCover1, uCover2; // where on the cover a place on it is
// (at an edge a pixel is only partly on the triangle: the light is that of the part, not of a place just past it)
out vec2 vCover, vUv; out vec3 vAt, vTurn;
centroid out vec3 vNormal, vLight, vOther, vBend, vBendO; centroid out vec4 vMade, vMore; centroid out float vOpen;
void sum(vec4 a, vec4 b, vec4 c, vec4 d, float s, out vec3 light, out vec3 bend, out float open){
  float t[16] = float[16](a.x, a.y, a.z, a.w, b.x, b.y, b.z, b.w, c.x, c.y, c.z, c.w, d.x, d.y, d.z, d.w);
  light = vec3(0.0); bend = vec3(0.0); open = 0.0;
  for (int k = 0; k < 12; k++) {
    float v = t[k] * t[k] * uTops[k];
    vec3 e = v * mix(uFrom[k], uFrom[12 + k], s);
    light += e;
    bend += uWays[k] * dot(e, vec3(0.2126, 0.7152, 0.0722));
    open += v;
  }
  light += t[12] * t[12] * uTops[12] * uBelow + t[13] * t[13] * t[13] * t[13] * uTops[13] * uGlow;
}
void main(){
  vec4 at = uStand * (uPart * vec4(aAt, 1.0));
  vAt = at.xyz;
  vNormal = vTurn = mat3(uStand) * (mat3(uPart) * aNormal);
  vCover = vec2(dot(uCover1, vec4(aAt, 1.0)), 1.0 - dot(uCover2, vec4(aAt, 1.0)));
  vUv = aUv; vMade = aMade; vMore = aMore;
  float s = clamp((at.x - uEnds.x) / max(uEnds.y - uEnds.x, 1e-3), 0.0, 1.0);
  sum(aL0, aL1, aL2, aL3, s, vLight, vBend, vOpen);
  float open;
  vOther = vec3(0.0); vBendO = vec3(0.0);
  if (uBoth > 0.5) sum(aO0, aO1, aO2, aO3, s, vOther, vBendO, open);
  if (uFlip > 0.0) at.z = 2.0 * uFlip - at.z;
  gl_Position = uSees * at;
}`;

const FRAG = `
in vec2 vCover, vUv; in vec3 vAt, vTurn;   // (vTurn is vNormal, to tell from one pixel to the next how much it turns)
centroid in vec3 vNormal, vLight, vOther, vBend, vBendO; centroid in vec4 vMade, vMore; centroid in float vOpen;
layout(location = 0) out vec4 o; layout(location = 1) out vec4 high;   // ("high" is only for what is seen in the table)
uniform sampler2D uColour, uRelief, uRound, uCover, uThrough;   // (uThrough: the colour of what light comes through it)
uniform vec3 uEye, uWorn, uMiddle, uPaint, uWood, uGlow;
uniform float uExposure, uBoth, uMasked, uRows, uFlip, uCoverOn, uLit, uPeak; // (uPeak: the most its bulb gives any part of it)
uniform int uWhat;           // 0 as it is, 1 a record, 2 something with the cover on it
uniform vec3 uAxis;
uniform vec3 uOut;           // out of what it stands on
uniform int uOwn;            // which of the lamps this one is, or -1
${BASE}${SUN}${SUN_SHADOW}${LAMP}
// what the room looks like from here, that way, as blurred as this surface sees it
vec3 roomThat(vec3 p, vec3 r, float a){
  vec3 to = vec3(r.x > 0.0 ? HW : -HW, r.y > 0.0 ? 0.0 : -4.6, r.z > 0.0 ? CEIL : TZ);
  vec3 t3 = (to - p) / (abs(r.x) + abs(r.y) + abs(r.z) > 0.0 ? mix(r, vec3(1e-4), vec3(lessThan(abs(r), vec3(1e-4)))) : vec3(1.0));
  float t = max(min(min(t3.x, t3.y), t3.z), 0.02);
  vec3 q = p + r * t, d = normalize(q - uMiddle);
  vec2 uv = vec2(atan(d.x, d.y) / (2.0 * PI) + 0.5, 0.5 - asin(clamp(d.z, -1.0, 1.0)) / PI);
  vec3 c = textureLod(uRound, uv, log2(max(a, 0.006) / 0.0123)).rgb;
  // (it was seen when everything in it was as it was made, and with no piece standing on the table to keep the light off it)
  return c * (t == t3.z && r.z < 0.0 ? uWood * mix(0.12, 1.0, smoothstep(0.0, 0.12, t)) : mix(vec3(1.0), uPaint, 0.75));
}
float ggx(float nh, float a){ float d = nh * nh * (a * a - 1.0) + 1.0; return a * a / (PI * d * d); }
float smith(float nl, float nv, float a){ float k = a * 0.5; return 0.25 / ((nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)); }
vec3 fresnel(vec3 f0, float c){ return f0 + (1.0 - f0) * pow(1.0 - clamp(c, 0.0, 1.0), 5.0); }
// how a rough surface sees what is all round it, for a colour of its shine (Karis)
vec2 share(float rough, float nv){
  vec4 r = rough * vec4(-1.0, -0.0275, -0.572, 0.022) + vec4(1.0, 0.0425, 1.04, -0.04);
  float a = min(r.x * r.x, exp2(-9.28 * nv)) * r.x + r.y;
  return vec2(-1.04, 1.04) * a + r.zw;
}
void main(){
  high = vec4(0.0);
  if (uFlip > 0.0 && vAt.z < uFlip + 0.0005) discard;
  bool back = uBoth > 0.5 && !gl_FrontFacing;
  vec2 uv = vUv;
  vec4 base = texture(uColour, uv);
  float alpha = 1.0;
  if (uMasked > 0.5) {
    alpha = clamp((base.a - 0.5) / max(fwidth(base.a), 0.04) + 0.5, 0.0, 1.0);
    if (alpha < 0.04) discard;
  }
  vec3 alb = lin(base.rgb);
  float metal = vMade.x, through = vMade.y, who = vMade.z, glass = vMade.w, coat = vMore.x, sheen = vMore.y, shines = vMore.z, spec = vMore.w;
  vec3 lets = lin(texture(uThrough, uv).rgb);
  // the relief: along and up, how rough it is, and how much of a person's colour it takes, one under the other
  vec4 row = (vec4(0.0, 1.0, 2.0, 3.0) + uv.y) / uRows;
  vec2 bump = vec2(texture(uRelief, vec2(uv.x, row.x)).r, texture(uRelief, vec2(uv.x, row.y)).r) * 2.0 - 1.0;
  float rough = clamp(texture(uRelief, vec2(uv.x, row.z)).r, 0.045, 1.0);
  if (uRows > 3.5) who *= texture(uRelief, vec2(uv.x, row.w)).r;
  alb = mix(alb, min(alb * uWorn, 0.92), who);
  vec3 g = normalize(vNormal) * (back ? -1.0 : 1.0);
  vec3 dp1 = dFdx(vAt), dp2 = dFdy(vAt);
  vec2 du1 = dFdx(uv), du2 = dFdy(uv);
  vec3 p2 = cross(dp2, g), p1 = cross(g, dp1);
  vec3 T = p2 * du1.x + p1 * du2.x, B = p2 * du1.y + p1 * du2.y;
  float m = max(dot(T, T), dot(B, B));
  vec3 n = g;
  if (m > 1e-20) n = normalize(g + (T * bump.x - B * bump.y) / sqrt(m) * (uFlip > 0.0 ? 0.0 : 1.0));
  vec3 v = normalize(uEye - vAt);
  vec3 axisT = vec3(0.0); float cut = 0.0;
  if (uWhat == 1) {
    // a record: black, and cut all round into grooves too fine to see, with a wider one between the songs
    vec3 d = vAt - uAxis; float r = length(d.xy);
    axisT = normalize(cross(uOut, d));
    // (its picture says where it is cut: smooth between the songs and at its edges, with the dust and the hairs of a life)
    cut = smoothstep(0.24, 0.42, rough);
    alb = max(alb, 0.006);
    rough = mix(max(rough, 0.12), 0.24, cut);
  } else if (uWhat == 2) {
    if (uCoverOn > 0.5 && !back) { alb = lin(texture(uCover, vCover).rgb) * 0.92; rough = 0.42; }
  }
  float nv = max(dot(n, v), 0.03);

  // ---- light that is scattered
  vec3 light = back ? vOther : vLight, other = back ? vLight : vOther;
  vec3 bend = back ? vBendO : vBend;
  float bl = length(bend);
  if (bl > 1e-6) { bend /= bl; light *= clamp(max(dot(n, bend), 0.0) / max(dot(g, bend), 0.25) , 0.4, 1.7) * 0.8 + 0.2; }
  // how much of the round it sees at all: also for what it reflects
  float open = clamp(vOpen / max((1.0 + dot(g, uOut)) * 0.5, 0.08), 0.0, 1.0);
  vec3 r = reflect(-v, n);
  float seen = clamp(pow(nv + open, exp2(-16.0 * rough - 1.0)) - 1.0 + open, 0.0, 1.0);

  // where it bends a great deal within one pixel, as a thin rim does, that pixel sees a wide piece of the room
  vec3 nx = dFdx(vTurn), ny = dFdy(vTurn);
  float bends = min(0.35 * (dot(nx, nx) + dot(ny, ny)), 0.18);
  float a = sqrt(rough * rough * rough * rough + bends), gloss = sqrt(0.000144 + bends);
  // (a cloth throws back much less than a glaze, also when one looks along it)
  vec3 f0 = mix(vec3(0.08 * spec), alb, metal);
  float most_ = min(f0.g * 50.0, 1.0);
  vec3 shine = vec3(0.0);
  vec2 sh = share(rough, nv) * vec2(1.0, most_);
  vec3 lacquer = vec3(0.0);
  // the sun, and the lamps
  for (int i = 0; i < 2 + uLamps; i++) {
    vec3 l, e; float wide = a;
    if (i < 2) {
      vec3 sun = i == 0 ? uSunA : uSunB;
      l = -(i == 0 ? uDirA : uDirB);
      if (max(sun.r, max(sun.g, sun.b)) < 0.002) continue;
      float in_ = sunIn(vAt, -l);
      if (in_ < 0.004) continue;
      vec3 p = vAt + g * 0.0022;
      e = sun * in_ * (i == 0 ? past(uSunMapA, uSunSees[0], uSunSize[0], p, 10) : past(uSunMapB, uSunSees[1], uSunSize[1], p, 10));
    } else {
      int k = i - 2;
      if (k == uOwn) continue;
      vec3 d = vAt - uLampAt[k].xyz; float far = length(d);
      l = -d / far;
      e = uLampLight[k] * lampSends(k, d, far);
      if (max(e.r, e.b) < 0.0006) continue;
      e *= lampPast(k, vAt + g * 0.003, g, 12, hash(gl_FragCoord.xy) * 6.283);
      wide = min(a + 0.05 / far, 1.0);
    }
    float nl = dot(n, l);
    if (dot(g, l) > 0.0) light += e * max(nl, 0.0);
    else other += e * max(-dot(g, l), 0.0);
    if (nl > 0.0 && dot(g, l) > 0.0) {
      vec3 h = normalize(l + v);
      float nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
      float dd = ggx(nh, wide) * (a / wide) * (a / wide);
      if (uWhat == 1) {
        // light only glances off a groove across it: two bright wedges, which stay where they are as it turns
        float th = dot(h, axisT), rh = dot(h, normalize(cross(axisT, uOut)));
        dd = mix(dd, exp(-(th * th / 0.0035 + rh * rh / 0.30) / max(nh * nh, 0.05)) * 7.0, cut);
      }
      shine += e * nl * PI * dd * smith(nl, nv, a) * mix(f0, fresnel(f0, vh), most_);
      if (coat > 0.01) lacquer += e * nl * PI * ggx(nh, gloss) * smith(nl, nv, gloss) * fresnel(vec3(0.04), vh);
    }
  }
  // ---- what it reflects
  if (uWhat == 1) {
    vec3 across = normalize(cross(axisT, uOut)), sum = vec3(0.0); float all = 0.0;
    for (int i = 0; i < 13; i++) {
      float s = (float(i) - 6.0) / 6.0, w = exp(-s * s * 2.0);
      vec3 h = normalize(n + across * s * 0.66);
      vec3 rr = reflect(-v, h);
      sum += roomThat(vAt, rr, 0.16) * fresnel(vec3(0.04), max(dot(h, v), 0.0)) * w * smoothstep(-0.12, 0.22, dot(rr, uOut));   // (each sees as much as lies between it and the next)
      all += w;
    }
    // (what is dim is lost in the black of it: the windows are what one sees)
    sum /= all;
    sum *= smoothstep(0.0, 0.11, dot(sum, LUM) * uExposure);
    shine += seen * mix(roomThat(vAt, normalize(mix(r, n, a * 0.4)), a) * (f0 * sh.x + sh.y), sum, cut);
  } else shine += roomThat(vAt, normalize(mix(r, n, a * 0.4)), a) * (f0 * sh.x + sh.y) * seen;
  // (what it does not see of the room is something else close by, in much the same light as itself)
  shine += (1.0 - seen) * light * 0.4 * (f0 * sh.x + sh.y);
  if (coat > 0.01) {
    float fc = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
    lacquer += roomThat(vAt, r, max(0.008, gloss * 0.7)) * fc * seen;
  }

  vec3 c = (1.0 - metal) * (alb * light * (1.0 - through) + lets * other * through);
  // (the metal of a lamp shows its own bulb)
  c += alb * metal * uLit * light * 0.5;
  c += alb * sheen * 0.35 * pow(1.0 - nv, 3.0) * light;
  c += shines * uLit * uGlow * 1.2;
  c = c * (1.0 - coat * (0.04 + 0.96 * pow(1.0 - nv, 5.0))) + shine + lacquer * coat;
  if (glass > 0.5) alpha *= clamp(0.10 + dot(shine, LUM) * uExposure + pow(1.0 - nv, 3.0) * 0.5, 0.0, 1.0);
  // A lit shade is many times brighter than the room. A photograph would show it as a white hole; an eye still sees
  // that it is warm, so what is very bright is held back with its colour kept.
  float most = max(c.r, max(c.g, c.b)) * uExposure;
  float peak = through * uLit * uPeak * max(uGlow.r * lets.r, max(uGlow.g * lets.g, uGlow.b * lets.b)) * uExposure;
  if (peak > 1.0) c *= (1.0 + 0.62 * log(peak)) * pow(min(most / peak, 1.0), 0.7) / max(most, 1e-4); // (brightest round the bulb)
  else if (most > 1.0) c *= (1.0 + 0.42 * log(most)) / most;
  if (uFlip > 0.0) { o = vec4(c * alpha, alpha); high = vec4(vec2(vAt.z - uFlip, 1.0) * alpha, 0.0, alpha); return; }
  vec3 out_ = tone(c * uExposure) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
  o = vec4(out_ * alpha, alpha);
}`;

const DEEP_V = `${PLACE}
out vec2 vUv;
void main(){ vUv = aUv; gl_Position = uSees * (uStand * (uPart * vec4(aAt, 1.0))) + vec4(0.0, 0.0, 0.0, uFlip * 0.0); }`;
const DEEP = `
in vec2 vUv; uniform sampler2D uColour; uniform float uMasked;
void main(){ if (uMasked > 0.5 && texture(uColour, vUv).a < 0.5) discard; }`;

const LAY = `
in vec2 vUv; out vec4 o; uniform sampler2D uPic; uniform vec4 uPart;
void main(){ o = textureLod(uPic, uPart.xy + vUv * uPart.zw, 0.0); }`;

const FLAME_V = `
in vec2 p; out vec2 vAt; uniform mat4 uSees; uniform vec3 uFoot, uSide; uniform vec2 uBig; uniform float uFlip;
void main(){ vAt = p; vec3 at = uFoot + uSide * p.x * uBig.x + vec3(0.0, 0.0, (p.y * 0.5 + 0.5) * uBig.y); if (uFlip > 0.0) at.z = 2.0 * uFlip - at.z; gl_Position = uSees * vec4(at, 1.0); }`;
const FLAME = `
in vec2 vAt; layout(location = 0) out vec4 o; layout(location = 1) out vec4 high; uniform float uTime, uExposure, uFlip, uUp; uniform vec2 uBig;
void main(){
  float y = vAt.y * 0.5 + 0.5;
  float sway = sin(uTime * 2.1) * 0.10 * y * y + sin(uTime * 5.3 + 1.0) * 0.04 * y;
  float x = vAt.x - sway;
  float w = 0.62 * sqrt(max(y, 0.0)) * pow(max(1.0 - y, 0.0), 0.62) * 1.7;
  float a = smoothstep(w, w * 0.5, abs(x));
  // nearly white over most of its width, with a thin warm rim, deeper toward the tip; blue and hardly there at the wick
  float core = smoothstep(w * 0.95, w * 0.3, abs(x)) * smoothstep(0.02, 0.3, y);
  vec3 rim = mix(vec3(1.0, 0.70, 0.30), vec3(1.0, 0.58, 0.20), smoothstep(0.55, 1.0, y));
  vec3 heart = mix(vec3(1.0, 0.95, 0.76), vec3(1.0, 0.86, 0.55), smoothstep(0.6, 1.0, y));
  vec3 c = mix(vec3(0.25, 0.35, 0.9) * 0.4, mix(rim, heart, core), smoothstep(0.05, 0.3, y));
  a *= mix(0.35, 0.95, smoothstep(0.03, 0.3, y));
  o = vec4(c * a * (uFlip > 0.0 ? 3.0 / uExposure : 1.0), a);
  high = vec4(vec2(uUp + y * uBig.y, 1.0) * a, 0.0, a);
}`;

interface Shape {
  head: ShapeHead;
  meshes: Mesh[];
  foot: [number, number, number, number];
  rim: V3[];
  /** the same without what is only there now and then: a record player without a sleeve in its stand */
  bare: { meshes: Mesh[]; rim: V3[] } | null;
  parts: { mesh: Mesh; vao: WebGLVertexArrayObject; count: number; wide: boolean }[];
  colour: WebGLTexture;
  relief: WebGLTexture;
  through: WebGLTexture;
  shade: WebGLTexture;
}

/** One piece as it is to be drawn now. */
export interface Placed {
  id: string;
  kind: string;
  on: "table" | "sofa" | "wall";
  stand: Stand;
  /** how far it is held up over its place */
  lift: number;
  /** its colour against the grey it was made in */
  worn: RGB;
  lit: boolean;
  /** the light on it: from each lobe's way at its left end and its right (24 colours), and from what it stands on */
  from: Float32Array;
  below: RGB;
  /** a record player: what it is doing */
  deck?: { angle: number; arm: number; up: number; cover: boolean };
}

export interface LampOn {
  id: string;
  at: V3;
  size: number;
  foot: [number, number] | null;
  light: RGB;
  row: number;
}

const AS_IT_IS: Stand = { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], size: 1, at: [0, 0, 0] };
const f32 = (...m: number[]) => new Float32Array(m);
/** the parts that are there only while a record is on: the front of its cover, and the card behind that */
const WITH_A_RECORD = new Set(["sleeve", "card"]);
const ONE = f32(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);

export class Furniture {
  readonly shapes = new Map<string, Shape>();
  private asked = new Map<string, Promise<void>>();
  private p!: { piece: Program; deep: Program; lay: Program; flame: Program };
  private sun: [Target, Target] | null = null;
  private sunSees = new Float32Array(32);
  private sunSize = [0, 0, 0, 0];
  private lampMap: Target | null = null;
  private none: Target;
  private sends: WebGLTexture;
  private sendRows = new Float32Array(129 * LAMPS * 2);
  private blank: WebGLTexture;
  private cover: { tex: WebGLTexture; id: string } | null = null;
  lamps: LampOn[] = [];
  /** something else that throws shadows, and what it takes up: the blanket */
  also: { low: V3; high: V3; deep: (sees: Float32Array) => void } | null = null;
  /** one that was missing has come, or is worth asking for again */
  onReady: () => void = () => {};

  constructor(
    private gl: GL,
    private plane: WebGLVertexArrayObject,
    private url: (kind: string) => string,
  ) {
    this.none = depths(gl, 1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.none.fb);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    this.blank = send(gl, new ImageData(new Uint8ClampedArray([128, 128, 128, 255]), 1, 1)).tex;
    this.sends = gl.createTexture()!;
    this.p = { piece: new Program(gl, VERT, FRAG, ATTRS), deep: new Program(gl, DEEP_V, DEEP, ATTRS), lay: new Program(gl, ALL, LAY, ["p"]), flame: new Program(gl, FLAME_V, FLAME, ["p"]) };
  }
  check() {
    for (const p of Object.values(this.p)) p.check();
  }

  /** Fetch a kind that is not here yet. It is drawn once it has come. */
  want(kind: string) {
    if (this.asked.has(kind)) return this.asked.get(kind)!;
    const job = this.fetch(kind).then(
      () => this.onReady(),
      (e) => {
        console.warn(`a piece of furniture could not be loaded: ${kind}`, e);
        // whoever paints asks for it again, and by then the line may be back
        setTimeout(() => (this.asked.delete(kind), this.onReady()), 5000);
      },
    );
    this.asked.set(kind, job);
    return job;
  }

  private async fetch(kind: string) {
    const gl = this.gl;
    const file = await fetchPacked<ShapeHead>(this.url(kind));
    const some = file.head.blobs.through ? [picture(file.part("through"))] : [];
    const [bytes, colour, relief, shade, through] = await Promise.all([inflate(file.part("mesh")), picture(file.part("colour")), picture(file.part("relief")), picture(file.part("shade")), ...some]);
    if (gl.isContextLost()) return;
    const head = file.head;
    const meshes = readMeshes(head, bytes);
    const buffer = (kind: number, data: ArrayBufferView) => {
      gl.bindBuffer(kind, gl.createBuffer()!);
      gl.bufferData(kind, data as any, gl.STATIC_DRAW);
    };
    const parts = meshes.map((mesh) => {
      const vao = gl.createVertexArray()!;
      gl.bindVertexArray(vao);
      const attr = (name: string, size: number, type: number, norm: boolean, stride = 0, at = 0) => {
        const i = ATTRS.indexOf(name);
        gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(i, size, type, norm, stride, at);
      };
      buffer(gl.ARRAY_BUFFER, mesh.at);
      attr("aAt", 3, gl.FLOAT, false);
      buffer(gl.ARRAY_BUFFER, mesh.normal);
      attr("aNormal", 3, gl.SHORT, true, 8);
      buffer(gl.ARRAY_BUFFER, mesh.uv);
      attr("aUv", 2, gl.UNSIGNED_SHORT, true);
      buffer(gl.ARRAY_BUFFER, mesh.made);
      attr("aMade", 4, gl.UNSIGNED_BYTE, true, 8, 0);
      attr("aMore", 4, gl.UNSIGNED_BYTE, true, 8, 4);
      buffer(gl.ARRAY_BUFFER, mesh.light);
      for (let i = 0; i < 4; i++) attr(`aL${i}`, 4, gl.UNSIGNED_BYTE, true, 16, i * 4);
      if (mesh.other) {
        buffer(gl.ARRAY_BUFFER, mesh.other);
        for (let i = 0; i < 4; i++) attr(`aO${i}`, 4, gl.UNSIGNED_BYTE, true, 16, i * 4);
      }
      buffer(gl.ELEMENT_ARRAY_BUFFER, mesh.index);
      return { mesh, vao, count: mesh.index.length, wide: mesh.index instanceof Uint32Array };
    });
    gl.bindVertexArray(this.plane);
    const less = meshes.filter((m) => !WITH_A_RECORD.has(m.part.part));
    const bare = less.length < meshes.length ? { meshes: less, rim: rimOf(less) } : null;
    const own = send(gl, colour, { mips: true }).tex;
    this.shapes.set(kind, {
      head, meshes, foot: footOf(meshes), rim: rimOf(meshes), bare, parts,
      colour: own, relief: send(gl, relief, { mips: true }).tex, through: through ? send(gl, through, { mips: true }).tex : own, shade: this.shades(shade, head.shadePx),
    });
    for (const p of [colour, relief, shade, through]) p?.close();
  }

  /** Twelve greys, three across and four down, as four pictures of three. */
  private shades(sheet: ImageBitmap, px: number): WebGLTexture {
    const gl = this.gl;
    const c = new OffscreenCanvas(px * 3, px * 4);
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(sheet, 0, 0);
    const from = g.getImageData(0, 0, px * 3, px * 4).data;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, tex);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 5, gl.RGBA8, px, px, 4);
    for (let l = 0; l < 4; l++) {
      const to = new Uint8Array(px * px * 4);
      for (let y = 0; y < px; y++)
        for (let x = 0; x < px; x++) for (let k = 0; k < 3; k++) to[(y * px + x) * 4 + k] = from[((l * px + y) * px * 3 + k * px + x) * 4]!;
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, l, px, px, 1, gl.RGBA, gl.UNSIGNED_BYTE, to);
    }
    smoothly(gl, gl.TEXTURE_2D_ARRAY, gl.LINEAR_MIPMAP_LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
    return tex;
  }

  setCover(src: CanvasImageSource, id: string) {
    if (this.cover?.id === id) return;
    // (through a canvas: it can be any kind of picture, of any size)
    const c = document.createElement("canvas");
    c.width = c.height = 512;
    c.getContext("2d")!.drawImage(src, 0, 0, 512, 512);
    this.cover = { tex: send(this.gl, c, { mips: true, was: this.cover?.tex }).tex, id };
  }

  /** The parts of a piece, and how each is turned right now. */
  private *turning(o: Placed): Generator<{ part: Shape["parts"][number]; m: Float32Array }> {
    const s = this.shapes.get(o.kind)!;
    for (const part of s.parts) {
      const { part: name, pivot, edge = 0, end = 0, lift = 0 } = part.mesh.part;
      if (name === "flame") continue;
      // (a sleeve comes with the record that is on: until then its stand is empty)
      if (WITH_A_RECORD.has(name) && !o.deck?.cover) continue;
      const m = ONE.slice();
      if (name === "arm") {
        // (0 at rest, 1 with the needle at the edge of the record, 2 at its label)
        const on = o.deck?.arm ?? 0;
        const turn = on < 1 ? edge * on : edge + (end - edge) * (on - 1);
        const up = (o.deck?.up ?? 0) * lift;
        const [c, s_, cu, su] = [Math.cos(turn), Math.sin(turn), Math.cos(up), Math.sin(up)];
        // first tipped up about its own cross-piece, then swung round
        m.set([c, s_, 0, 0, -s_ * cu, c * cu, su, 0, s_ * su, -c * su, cu, 0]);
      }
      if ((name === "label" || name === "record") && o.deck?.angle) {
        // (Clockwise, seen from above. Both are flat and round, so the light on them stays where it is, and only what is
        // printed or has settled on them goes round. The dots on the platter's rim are there to look still at the right speed)
        const [c, s_] = [Math.cos(o.deck.angle), Math.sin(o.deck.angle)];
        m.set([c, -s_, 0, 0, s_, c, 0, 0]);
      }
      m.set(pivot, 12);
      yield { part, m };
    }
  }

  // ---------------------------------------------------------------- shadows
  /** They are only in front of what is behind them, and not to be seen. */
  only(sees: Float32Array, all: Placed[]) {
    const gl = this.gl;
    gl.enable(gl.DEPTH_TEST);
    gl.colorMask(false, false, false, false);
    this.deep(sees, all, null, false);
    gl.colorMask(true, true, true, true);
    gl.disable(gl.DEPTH_TEST);
  }
  private deep(sees: Float32Array, all: Placed[], but: string | null, also = true) {
    const gl = this.gl;
    if (also) this.also?.deep(sees);
    const p = this.p.deep.use().matrix("uSees", sees);
    for (const o of all) {
      if (o.id === but) continue;
      const s = this.shapes.get(o.kind);
      if (!s) continue;
      p.matrix("uStand", matrix(o.stand)).tex("uColour", s.colour).f("uMasked", s.head.masked ? 1 : 0);
      for (const { part, m } of this.turning(o)) {
        p.matrix("uPart", m);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, part.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
      }
    }
    gl.bindVertexArray(this.plane);
  }

  /** What each sun sees of the furniture. False when neither shines on any of it. */
  sunShadows(all: Placed[], dirs: [RGB, RGB], shining: [boolean, boolean], size: number): boolean {
    const gl = this.gl;
    const there = all.filter((o) => this.shapes.has(o.kind));
    this.sunSize = [0, 0, 0, 0];
    if (!(there.length || this.also) || !(shining[0] || shining[1])) return false;
    this.sun ??= [depths(gl, size, size), depths(gl, size, size)];
    gl.enable(gl.DEPTH_TEST);
    dirs.forEach((dir, i) => {
      if (!shining[i]) return;
      const map = this.sun![i]!;
      const w = dir as V3;
      const side = Math.hypot(w[1], w[0]);
      const r: V3 = [w[1] / side, -w[0] / side, 0];
      const u: V3 = [r[1] * w[2] - r[2] * w[1], r[2] * w[0] - r[0] * w[2], r[0] * w[1] - r[1] * w[0]];
      // no wider than what there is to throw a shadow
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      const boxes = there.map((o) => ({ stand: o.stand, ...this.shapes.get(o.kind)!.head }));
      for (const { stand, low, high } of [...boxes, ...(this.also ? [{ stand: AS_IT_IS, low: this.also.low, high: this.also.high }] : [])]) {
        for (let c = 0; c < 8; c++) {
          const q = turned(stand, [c & 1 ? high[0] : low[0], c & 2 ? high[1] : low[1], c & 4 ? high[2] : low[2]]).map((v, k) => v * stand.size + stand.at[k]!) as V3;
          [r, u, w].forEach((axis, k) => {
            const d = axis[0]! * q[0] + axis[1]! * q[1] + axis[2]! * q[2];
            lo[k] = Math.min(lo[k]!, d - 0.01);
            hi[k] = Math.max(hi[k]!, d + 0.01);
          });
        }
      }
      const wide = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!);
      hi[2]! += 3; // (and it falls on whatever is behind)
      const long = hi[2]! - lo[2]!;
      const [a, b, c] = [2 / wide, 2 / wide, 2 / long];
      const m = f32(r[0] * a, u[0] * b, w[0] * c, 0, r[1] * a, u[1] * b, w[1] * c, 0, r[2] * a, u[2] * b, w[2] * c, 0, (-(lo[0]! + hi[0]!) / 2) * a, (-(lo[1]! + hi[1]!) / 2) * b, (-(lo[2]! + hi[2]!) / 2) * c, 1);
      this.sunSees.set(m, i * 16);
      this.sunSize[i * 2] = wide;
      this.sunSize[i * 2 + 1] = long;
      gl.bindFramebuffer(gl.FRAMEBUFFER, map.fb);
      gl.viewport(0, 0, size, size);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      this.deep(m, there, null);
    });
    gl.disable(gl.DEPTH_TEST);
    return true;
  }

  /** What each lamp that is on sees of everything but itself, all round. */
  lampShadows(all: Placed[], strength: RGB, size: number) {
    const gl = this.gl;
    this.lamps = [];
    for (const o of all) {
      const head = this.shapes.get(o.kind)?.head;
      if (!o.lit || !head?.bulb || !head.sends || this.lamps.length === LAMPS) continue;
      const row = this.lamps.length;
      this.sendRows.fill(0, row * 258, row * 258 + 258);
      this.sendRows.set(head.sends.slice(0, 129), row * 258);
      if (head.under) this.sendRows.set(head.under.slice(0, 129), row * 258 + 129);
      const b = turned(o.stand, head.bulb);
      const k = o.stand.size;
      this.lamps.push({ id: o.id, row, size: k, at: [b[0] * k + o.stand.at[0], b[1] * k + o.stand.at[1], b[2] * k + o.stand.at[2]], foot: o.on === "table" && !o.lift && head.under ? [o.stand.at[0], o.stand.at[1]] : null, light: strength });
    }
    if (!this.lamps.length) return;
    gl.bindTexture(gl.TEXTURE_2D, this.sends);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, 129, LAMPS * 2, 0, gl.RED, gl.FLOAT, this.sendRows);
    smoothly(gl, gl.TEXTURE_2D, gl.LINEAR);
    if (!this.lampMap || this.lampMap.h < size * this.lamps.length) {
      if (this.lampMap) {
        gl.deleteTexture(this.lampMap.tex);
        gl.deleteFramebuffer(this.lampMap.fb);
      }
      this.lampMap = depths(gl, size * 6, size * this.lamps.length);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.lampMap.fb);
    gl.viewport(0, 0, this.lampMap.w, this.lampMap.h);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST);
    const [n, f] = [0.02, 5];
    this.lamps.forEach((l, row) => {
      // six looks: each a way to look and what is across and up in it, as LAMP in gl/light.ts takes them
      const looks: [V3, V3, V3][] = [
        [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
        [[-1, 0, 0], [0, 1, 0], [0, 0, 1]],
        [[0, 1, 0], [1, 0, 0], [0, 0, 1]],
        [[0, -1, 0], [1, 0, 0], [0, 0, 1]],
        [[0, 0, 1], [1, 0, 0], [0, 1, 0]],
        [[0, 0, -1], [1, 0, 0], [0, 1, 0]],
      ];
      looks.forEach(([w, r, u], i) => {
        const z = (f + n) / (f - n);
        const at = (v: V3) => -(v[0] * l.at[0] + v[1] * l.at[1] + v[2] * l.at[2]);
        const m = f32(r[0], u[0], w[0] * z, w[0], r[1], u[1], w[1] * z, w[1], r[2], u[2], w[2] * z, w[2], at(r), at(u), at(w) * z - (2 * f * n) / (f - n), at(w));
        gl.viewport(i * size, row * size, size, size);
        gl.enable(gl.SCISSOR_TEST);
        gl.scissor(i * size, row * size, size, size);
        this.deep(m, all, l.id);
      });
    });
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.DEPTH_TEST);
  }

  /** Tell a program about the suns' shadows. */
  tellSuns = (p: Program) =>
    p
      .tex("uSunMapA", this.sun?.[0].tex ?? this.none.tex)
      .tex("uSunMapB", this.sun?.[1].tex ?? this.none.tex)
      .matrices("uSunSees", this.sunSees)
      .many("uSunSize", 2, this.sunSize);

  /** Tell a program about the lamps. */
  tellLamps = (p: Program) =>
    p
      .i("uLamps", this.lamps.length)
      .many("uLampAt", 4, this.lamps.flatMap((l) => [...l.at, l.size]))
      .many("uLampFoot", 4, this.lamps.flatMap((l) => [...(l.foot ?? [0, 0]), l.foot ? 1 : 0, 0]))
      .many("uLampLight", 3, this.lamps.flatMap((l) => l.light))
      .tex("uSends", this.sends)
      .tex("uLampMap", (this.lampMap ?? this.none).tex);

  // ---------------------------------------------------------------- drawing
  /** Draw pieces to whatever is being drawn to. `flip` is the height they are mirrored in, or 0. */
  draw(all: Placed[], o: { sees: Float32Array; eye: V3; exposure: number; round: WebGLTexture; middle: V3; paint: RGB; wood: RGB; suns: (p: Program) => void; flip: number; time: number; glow: RGB }) {
    const gl = this.gl;
    const p = this.p.piece.use().matrix("uSees", o.sees).f("uEye", ...o.eye).f("uExposure", o.exposure).tex("uRound", o.round).f("uMiddle", ...o.middle).f("uPaint", ...o.paint).f("uWood", ...o.wood).f("uFlip", o.flip);
    o.suns(p);
    this.tellSuns(p);
    this.tellLamps(p);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    if (!o.flip) gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    for (const q of all) {
      const s = this.shapes.get(q.kind);
      if (!s) continue;
      const { head } = s;
      const [a, b] = ends(q, head);
      p.matrix("uStand", matrix(q.stand))
        .tex("uColour", s.colour)
        .tex("uRelief", s.relief)
        .tex("uThrough", s.through)
        .f("uRows", head.rows ?? 3)
        .tex("uCover", this.cover?.tex ?? this.blank)
        .f("uCoverOn", q.deck?.cover && this.cover ? 1 : 0)
        .f("uMasked", head.masked ? 1 : 0)
        .f("uWorn", ...q.worn)
        .f("uEnds", a, b)
        .many("uFrom", 3, q.from)
        .many("uWays", 3, head.lobes.flatMap((l) => turned(q.stand, l)))
        .f("uOut", ...turned(q.stand, head.lobes[0]!))
        .many("uTops", 1, [...head.tops, 0, 0, 0].slice(0, 16))
        .f("uBelow", ...q.below)
        .f("uLit", q.lit ? 1 : 0)
        .f("uPeak", head.tops[13] ?? 0)
        .f("uGlow", ...(q.lit ? (o.glow.map((v) => v / q.stand.size ** 2) as RGB) : ([0, 0, 0] as RGB)))
        .i("uOwn", this.lamps.findIndex((l) => l.id === q.id));
      for (const { part, m } of this.turning(q)) {
        const name = part.mesh.part.part;
        const c = m.subarray(12, 15);
        const axis = turned(q.stand, [c[0]!, c[1]!, c[2]!]).map((v, i) => v * q.stand.size + q.stand.at[i]!) as V3;
        p.matrix("uPart", m)
          .f("uBoth", part.mesh.other ? 1 : 0)
          .i("uWhat", name === "record" ? 1 : name === "label" || name === "sleeve" ? 2 : 0)
          .f("uCover1", ...(part.mesh.part.cover?.slice(0, 4) ?? [0, 0, 0, 0]))
          .f("uCover2", ...(part.mesh.part.cover?.slice(4) ?? [0, 0, 0, 0]))
          .f("uAxis", ...axis);
        gl.bindVertexArray(part.vao);
        gl.drawElements(gl.TRIANGLES, part.count, part.wide ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT, 0);
      }
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.bindVertexArray(this.plane);
    this.flames(all, o);
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
  }

  private flames(all: Placed[], o: { sees: Float32Array; eye: V3; exposure: number; flip: number; time: number }) {
    const gl = this.gl;
    let p: Program | null = null;
    for (const q of all) {
      const s = this.shapes.get(q.kind);
      if (!s || !q.lit) continue;
      s.meshes.forEach((m, i) => {
        if (m.part.part !== "flame") return;
        const at = lowest(m);
        const foot = turned(q.stand, at.foot).map((v, k) => v * q.stand.size + q.stand.at[k]!) as V3;
        p ??= this.p.flame.use().matrix("uSees", o.sees).f("uExposure", o.exposure).f("uFlip", o.flip);
        const d = [o.eye[1] - foot[1], -(o.eye[0] - foot[0])];
        const n = Math.hypot(d[0]!, d[1]!);
        p.f("uFoot", ...foot).f("uSide", d[0]! / n, d[1]! / n, 0).f("uBig", at.wide * q.stand.size, at.high * q.stand.size).f("uTime", o.time + i * 1.7).f("uUp", foot[2] - o.flip);
        gl.depthMask(false);
        gl.drawArrays(gl.TRIANGLES, 3, 6);
        gl.depthMask(true);
      });
    }
  }

  /** Whether it has a flame, which never keeps still. */
  burns(kind: string) {
    return !!this.shapes.get(kind)?.meshes.some((m) => m.part.part === "flame");
  }

  /** Lay a finished picture over what is being drawn to. */
  lay(pic: Target, w: number, h: number) {
    const gl = this.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.p.lay.use().tex("uPic", pic.tex).f("uPart", 0, 0, w / pic.w, h / pic.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.BLEND);
  }
}

/** From where to where a piece reaches across the room, in metres. */
export function ends(q: { stand: Stand }, head: Pick<ShapeHead, "low" | "high">): [number, number] {
  const xs = [0, 1, 2, 3, 4, 5, 6, 7].map((c) => turned(q.stand, [c & 1 ? head.high[0] : head.low[0], c & 2 ? head.high[1] : head.low[1], c & 4 ? head.high[2] : head.low[2]])[0] * q.stand.size + q.stand.at[0]);
  return [Math.min(...xs), Math.max(...xs)];
}

const feet = new WeakMap<Mesh, { foot: V3; wide: number; high: number }>();
/** Where a flame stands, and how big it is. */
function lowest(m: Mesh) {
  let f = feet.get(m);
  if (!f) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < m.at.length; i++) {
      lo[i % 3] = Math.min(lo[i % 3]!, m.at[i]!);
      hi[i % 3] = Math.max(hi[i % 3]!, m.at[i]!);
    }
    const at = (i: number) => (lo[i]! + hi[i]!) / 2 + m.part.pivot[i]!;
    f = { foot: [at(0), at(1), lo[2]! + m.part.pivot[2]], wide: (hi[0]! - lo[0]!) * 0.9, high: (hi[2]! - lo[2]!) * 1.15 };
    feet.set(m, f);
  }
  return f;
}

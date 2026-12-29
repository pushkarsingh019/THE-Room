// The cloth of the marigold blanket, thread by thread, as it was measured from photographs of a real one: stars of six
// petals, marigold on cream on one face and cream on marigold on the other, and a plain twill of both at the ends.
import { ALL } from "../gl/light";
import { Program, smoothly, type GL } from "../gl/chip";

/** From star to star along a row, and from row to row, in metres. */
export const STAR = 0.072;
export const ROW = STAR * 1.22;
/** how deep the plain twill at each end is, and how wide the rolled hem along each side */
export const BAND = 0.09;
export const HEM = 0.0095;
/** threads from star to star; and in two rows of stars, after which it all comes again */
const ENDS = 128;
const PICKS = 312;
/** the twill comes again after so many threads */
const TWILL = 16;

const WEAVE = `
in vec2 vUv; out vec4 o;
uniform float uTwill;
const float H = 1.22;
float side(vec2 a, vec2 b, vec2 p){ return (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x); }
bool petal(vec2 p, vec2 from, vec2 e, vec2 one, vec2 two, float wide){
  // the four corners: two on the line from star to star, two toward the middles of the threes beside it
  vec2 m = from + e * 0.5, t = e * 0.385;
  vec2 a = m - t, b = m + (from + one - m) * wide, c = m + t, d = m + (from + two - m) * wide;
  float w = side(a, b, p), x = side(b, c, p), y = side(c, d, p), z = side(d, a, p);
  return (w > 0.0 && x > 0.0 && y > 0.0 && z > 0.0) || (w < 0.0 && x < 0.0 && y < 0.0 && z < 0.0);
}
bool marigold(vec2 p){
  for (int r = -1; r <= 2; r++) for (int k = -2; k <= 2; k++) {
    vec2 v = vec2(float(k) + (abs(r) == 1 ? 0.5 : 0.0), float(r) * H);
    if (petal(p, v, vec2(1.0, 0.0), vec2(0.5, H / 3.0), vec2(0.5, -H / 3.0), 0.69)) return true;
    if (petal(p, v, vec2(0.5, H), vec2(0.5, H / 3.0), vec2(0.0, H * 2.0 / 3.0), 0.47)) return true;
    if (petal(p, v, vec2(-0.5, H), vec2(0.0, H * 2.0 / 3.0), vec2(-0.5, H / 3.0), 0.47)) return true;
  }
  return false;
}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float round_(float t){ t = t * 2.0 - 1.0; return sqrt(max(1.0 - t * t * 0.92, 0.0)); }
// one face: which colour is seen here, and how high the thread lies
vec2 face(vec2 cell, vec2 f, bool own, float turn, vec2 n){
  // a satin of eight: each thread floats over seven others and goes under one
  float d = mod(cell.x * 3.0 + cell.y * turn + 64.0, 8.0);
  vec2 g = f;
  float fluff = hash(mod(cell, n) + turn);
  if (d < 0.5) return vec2(own ? 0.12 : 0.88, 0.50 * round_(g.y) * (0.6 + 0.4 * round_(g.x)) + 0.12);
  float near = min(d, 8.0 - d);
  float h = round_(g.x) * (near < 1.5 ? 0.86 : 1.0) * (0.88 + 0.12 * fluff);
  return vec2(own ? 1.0 : 0.0, h);
}
void main(){
  if (uTwill > 0.5) {
    vec2 q = vUv * ${TWILL}.0, c = floor(q), f = fract(q);
    float d = mod(c.x + c.y, 4.0);
    // two over, two under: slanting lines of the one and of the other
    bool up = d < 2.0;
    float h = up ? round_(f.x) : round_(f.y) * 0.8;
    o = vec4(up ? 0.0 : 1.0, up ? 0.0 : 1.0, h, h);
    return;
  }
  vec2 n = vec2(${ENDS}.0, ${PICKS}.0), q = vUv * n, c = floor(q), f = fract(q);
  // (a thread is one colour or the other: that makes the small steps along the edge of a petal)
  bool m = marigold((c + 0.5) / n * vec2(1.0, 2.0 * H));
  vec2 a = face(c, f, m, 1.0, n), b = face(c, f, !m, 7.0, n);
  o = vec4(a.x, b.x, a.y, b.y);
}`;

export interface Weave {
  stars: WebGLTexture;
  twill: WebGLTexture;
}
/** Woven once, on the chip: red and green are how marigold the one face and the other are, blue and alpha how high their threads lie. */
export function weave(gl: GL, fine: boolean): Weave {
  const p = new Program(gl, ALL, WEAVE, ["p"]);
  p.check();
  const make = (w: number, h: number, twill: number) => {
    const tex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(w, h))) + 1, gl.RGBA8, w, h);
    smoothly(gl, gl.TEXTURE_2D, gl.LINEAR_MIPMAP_LINEAR, gl.LINEAR, gl.REPEAT);
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.viewport(0, 0, w, h);
    p.use().f("uTwill", twill);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.deleteFramebuffer(fb);
    gl.generateMipmap(gl.TEXTURE_2D);
    return tex;
  };
  const k = fine ? 6 : 4;
  const res = { stars: make(ENDS * k, PICKS * k, 0), twill: make(TWILL * k, TWILL * k, 1) };
  gl.deleteProgram(p.id);
  return res;
}
export const TWILL_WIDE = (STAR / ENDS) * TWILL;

// How the light plays on the painted box: what a board looks like, and what is seen in the innermost place. All of it in
// one program, because a kavad is only boards (scene.ts puts them where they are).

/** What the picture looks like for so much light, and how much light it takes to look like that. */
const TONE = `
vec3 shown(vec3 x) { return 1. - exp(-1.25 * max(x, 0.)); }
vec3 unshown(vec3 p) { return -log(1. - min(p, .985)) / 1.25; }
`;

export const BOARD_VERT = `#version 300 es
layout(location=0) in vec3 aAt;      // a box from -1 to 1
layout(location=1) in vec3 aOut;
uniform mat4 uSee, uAt;
uniform vec3 uHalf;
uniform float uSlice;                // for what is cut out: how deep in the board this slice is, -1 to 1 (2: not a slice)
out vec3 vAt, vN, vU, vV;
out vec2 vUV;
flat out int vSide;                  // 0 the front, 1 the back, 2 an edge
out vec2 vEdge;                      // how far from its middle, in the board's own measure
void main() {
  vec3 p = aAt;
  if (uSlice < 1.5) p.z = uSlice;
  vec4 w = uAt * vec4(p * uHalf, 1.);
  vAt = w.xyz;
  mat3 m = mat3(uAt);
  vN = m * aOut; vU = m * vec3(1., 0., 0.); vV = m * vec3(0., 1., 0.);
  vSide = aOut.z > .5 ? 0 : aOut.z < -.5 ? 1 : 2;
  if (uSlice < 1.5) vSide = aOut.z > .5 ? 0 : 1;
  vUV = vSide == 1 ? vec2(.5 - aAt.x * .5, .5 - aAt.y * .5) : vec2(aAt.x * .5 + .5, .5 - aAt.y * .5);
  if (vSide == 2) vUV = abs(aOut.x) > .5 ? vec2(aAt.z * uHalf.z, aAt.y * uHalf.y) : vec2(aAt.z * uHalf.z, aAt.x * uHalf.x);
  vEdge = aAt.xy * uHalf.xy;
  gl_Position = uSee * w;
}`;

/** Only how far off it is, for the shadows. */
export const SHADE_FRAG = `#version 300 es
precision highp float;
in vec2 vUV;
flat in int vSide;
uniform sampler2D uColour;
uniform bool uCut;
void main() { if (uCut && texture(uColour, vUV).a < .5) discard; }`;

export const BOARD_FRAG = `#version 300 es
precision highp float;
precision highp sampler2DShadow;
in vec3 vAt, vN, vU, vV;
in vec2 vUV, vEdge;
flat in int vSide;
out vec4 outColour;

uniform int uKind;                   // 0 a painted board, 1 the table under it, 2 brass, 3 a layer of the room, 4 somebody, 5 paper
uniform sampler2D uColour, uStuff, uColourBack, uStuffBack;
uniform bool uCut;
uniform int uBare;                   // which sides were never painted: 1 the front, 2 the back
uniform float uSlice;
uniform vec3 uHalf;
uniform vec3 uEye;
uniform vec3 uSunTo[2];
uniform vec3 uSun[2];
uniform mat4 uSunSee[2];
uniform sampler2DShadow uSunNear[2];
uniform vec3 uLamp;                  // where the lamp inside is, and its light
uniform vec3 uLampLight;
uniform sampler2D uJali;
uniform mat4 uLeaf[4];               // from the room to each leaf of the inner doors, its hole pattern from 0 to 1
uniform mat4 uDoor[4];               // the same for the painted doors, which let nothing through
uniform vec3 uAir[2];                // the light of the two skies, all round
uniform float uSeed;
uniform float uInside;               // how much this board is inside the box
// the innermost place
uniform sampler2D uPeople[2];        // the two of them: colour above, outline below
uniform vec4 uCell[2];               // which part of it is seen now: from and size
uniform sampler2D uStill[2];
uniform vec2 uStir;                  // 0 the still picture, 1 the moving one
uniform vec4 uPlace[2];              // where they are in the niche: x0, y0, w, h (metres)
uniform int uWho;
uniform float uOpen;                 // how far the inner doors are open
uniform float uFlash;

${TONE}
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * .5 + noise(p * 2.03 + 7.) * .25 + noise(p * 4.1 + 3.) * .125 + noise(p * 8.3) * .0625; }

const vec2 DISC[12] = vec2[](vec2(-.326,-.406),vec2(-.840,-.074),vec2(-.696,.457),vec2(-.203,.621),vec2(.962,-.195),vec2(.473,-.480),vec2(.519,.767),vec2(.185,-.893),vec2(.507,.064),vec2(.896,.412),vec2(-.322,-.933),vec2(-.792,-.598));
float sunOn(int i, vec3 p, vec3 n) {
  vec4 q = (i == 0 ? uSunSee[0] : uSunSee[1]) * vec4(p + n * .006, 1.);
  vec3 c = q.xyz * .5 + .5;
  if (any(lessThan(c, vec3(0.))) || any(greaterThan(c, vec3(1.)))) return 1.;
  float a = hash(gl_FragCoord.xy) * 6.283;
  mat2 r = mat2(cos(a), sin(a), -sin(a), cos(a)) * .0042;
  float s = 0.;
  for (int k = 0; k < 12; k++) {
    vec3 at = vec3(c.xy + r * DISC[k], c.z - .0012);
    s += i == 0 ? texture(uSunNear[0], at) : texture(uSunNear[1], at);
  }
  return s / 12.;
}
/** How much of the lamp inside reaches a place outside: past the frame, and through the holes of the inner doors. */
float lampThrough(vec3 p) {
  vec3 d = p - uLamp;
  if (p.z < -.02) return 1.;
  float t = -uLamp.z / d.z;                       // where the way to it leaves the box
  vec2 out_ = uLamp.xy + d.xy * t;
  float soft = .012 + .03 * length(d) * (1. - t);
  float open = smoothstep(-soft, soft, .55 - abs(out_.x)) * smoothstep(-soft, soft, out_.y - .225) * smoothstep(-soft, soft, 1.235 - out_.y - .32 * pow(abs(out_.x) / .55, 3.));
  if (open <= 0.) return 0.;
  float through = 1.;
  for (int i = 0; i < 4; i++) {
    vec3 a = (uLeaf[i] * vec4(uLamp, 1.)).xyz, b = (uLeaf[i] * vec4(p, 1.)).xyz;
    if (a.z * b.z >= 0.) continue;
    float k = a.z / (a.z - b.z);
    vec2 h = mix(a.xy, b.xy, k);
    if (h.x < 0. || h.x > 1. || h.y < 0. || h.y > 1.) continue;
    float far = length(d) * (1. - k);
    through *= 1. - textureLod(uJali, vec2(h.x, 1. - h.y), clamp(log2(1. + far * 9.) * 1.5, 0., 5.)).a;
  }
  for (int i = 0; i < 4; i++) {
    vec3 a = (uDoor[i] * vec4(uLamp, 1.)).xyz, b = (uDoor[i] * vec4(p, 1.)).xyz;
    if (a.z * b.z >= 0. || abs(b.z) < .02) continue;
    vec2 h = abs(mix(a.xy, b.xy, a.z / (a.z - b.z)) - .5);
    through *= smoothstep(-.012, .012, max(h.x, h.y) - .5);
  }
  return open * through;
}
/** The room round it, as something polished shows it: a window on each side, and dimness. */
vec3 around(vec3 d, float rough) {
  float up = d.y * .5 + .5;
  vec3 c = mix(vec3(.16, .11, .07), vec3(.55, .48, .40), up) * (uAir[0] + uAir[1]) * .8;
  float soft = mix(.06, .5, rough);
  for (int i = 0; i < 2; i++) {
    float s = i == 0 ? -1. : 1.;
    vec3 q = vec3(d.x * s, d.y, d.z);
    float w = smoothstep(-soft, soft, q.x - .52) * smoothstep(-soft, soft, .93 - q.x) * smoothstep(-soft, soft, q.y + .05) * smoothstep(-soft, soft, .62 - q.y) * step(-.2, q.z);
    c += (uAir[i] * 1.5 + uSun[i] * .35) * w * mix(1.4, .5, rough);
  }
  return c;
}
vec3 lit(vec3 p, vec3 n, vec3 v, vec3 base, float metal, float rough, float cover) {
  vec3 f0 = mix(vec3(.045), base, metal), body = base * (1. - metal);
  float nv = max(dot(n, v), .03);
  vec3 sum = vec3(0.);
  float a = rough * rough, a2 = a * a, k = (rough + 1.) * (rough + 1.) / 8.;
  for (int i = 0; i < 3; i++) {
    vec3 l, much;
    if (i < 2) {
      l = uSunTo[i];
      much = uSun[i];
      if (dot(n, l) <= 0. || max(much.r, much.b) < .002) continue;
      much *= sunOn(i, p, vN * (gl_FrontFacing ? 1. : 1.)) * mix(1., .22, uInside);
    } else {
      vec3 d = uLamp - p;
      float r2 = dot(d, d);
      l = d / sqrt(r2);
      if (dot(n, l) <= 0.) continue;
      much = uLampLight * lampThrough(p) / (r2 + .05);
    }
    vec3 h = normalize(l + v);
    float nl = max(dot(n, l), 0.), nh = max(dot(n, h), 0.), vh = max(dot(v, h), 0.);
    float dd = nh * nh * (a2 - 1.) + 1.;
    vec3 f = f0 + (1. - f0) * pow(1. - vh, 5.);
    vec3 spec = f * (a2 / (3.1416 * dd * dd)) / (4. * (nl * (1. - k) + k) * (nv * (1. - k) + k));
    sum += (body / 3.1416 * (1. - f) + min(spec, vec3(6.))) * much * nl;
  }
  float up = n.y * .5 + .5;
  vec3 air = mix(uAir[0], uAir[1], clamp(.5 + n.x * .45 + p.x * .16, 0., 1.));
  vec3 all = air * mix(.45, 1., up) * mix(1., .3, uInside);
  vec3 f = f0 + (max(vec3(1. - rough), f0) - f0) * pow(1. - nv, 5.);
  sum += (body * (1. - f) * all * .55 + f * around(reflect(-v, n), rough) * mix(.45, 1., metal) * mix(1., .4, uInside)) * cover;
  return sum;
}

// Their pictures have two halves. Below is what they look like. Above is how much of it is them, in one grey: black where
// there is nothing, half way for the rim of card they are cut out of, and white for themselves (see figure.ts).
vec4 two(int i, vec2 q, float half_, float soft) {
  vec2 c = clamp(q, .004, .996);
  vec4 cell = i == 0 ? uCell[0] : uCell[1];
  vec2 m = cell.xy + c * cell.zw;
  c.y = c.y * .5 + half_;
  m.y = m.y * .5 + half_;
  float stir = i == 0 ? uStir.x : uStir.y;
  vec4 s = vec4(0.), t = vec4(0.);
  if (stir < 1.) s = i == 0 ? texture(uStill[0], c, soft) : texture(uStill[1], c, soft);
  if (stir > 0.) t = i == 0 ? texture(uPeople[0], m, soft - 1.) : texture(uPeople[1], m, soft - 1.);
  return mix(s, t, stir);
}
vec2 onPerson(int i, vec2 p) { vec4 at = i == 0 ? uPlace[0] : uPlace[1]; return vec2((p.x - at.x) / at.z, 1. - (p.y - at.y) / at.w); }
float them(int i, vec2 p, float soft) {
  if ((i == 0 ? uPlace[0].z : uPlace[1].z) <= 0.) return 0.;
  // (looked up everywhere and only then left out: at the edge of a branch there is no telling how small a picture to take)
  vec2 q = onPerson(i, p);
  vec2 in_ = step(vec2(0.), q) * step(q, vec2(1.));
  return two(i, q, 0., soft).g * in_.x * in_.y;
}

void main() {
  vec3 v = normalize(uEye - vAt);
  vec3 n = normalize(vN);

  if (uKind == 3 || uKind == 4) {                                   // the room, or one of the two, in layers of card
    if (vSide == 1) discard;
    vec2 p = vAt.xy;
    float a = 1.;
    vec3 c;
    float depth = 0.;
    if (uKind == 3) {
      vec4 t = texture(uColour, vUV);
      a = t.a;
      c = t.rgb / max(a, .001);
      if (uCut) { a = smoothstep(.35, .65, a); if (a < .01) discard; }
      if (!uCut) {
        // what stands before the wall throws its shadow on it
        float sh = 0.;
        for (int i = 0; i < 2; i++) for (int k = 0; k < 6; k++) sh += .1 * smoothstep(.1, .6, them(i, p + vec2(i == 0 ? .016 : -.016, .034) + DISC[k] * .022, 3.));
        c *= 1. - .5 * clamp(sh, 0., 1.);
      }
    } else {
      float m = them(uWho, p, 0.);
      a = clamp((m - .22) / max(fwidth(m), .02) + .5, 0., 1.);
      if (a < .02) discard;
      vec3 me = two(uWho, onPerson(uWho, p), .5, 0.).rgb;
      // cut out of card, with a hair of it left all round
      vec2 e = vec2(them(uWho, p + vec2(.0025, 0.), 1.) - them(uWho, p - vec2(.0025, 0.), 1.), them(uWho, p + vec2(0., .0025), 1.) - them(uWho, p - vec2(0., .0025), 1.));
      vec3 paper = vec3(.88, .835, .74) * (1. - .3 * clamp(dot(e, vec2(-.35, .8)), -.4, 1.)) * (.97 + .03 * noise(p * 900.));
      c = mix(paper, me, smoothstep(.6, .9, m));
      if (uWho == 0) {                                              // the other sits a little before them
        float sh = 0.;
        for (int k = 0; k < 6; k++) sh += .167 * smoothstep(.1, .6, them(1, p + vec2(-.009, .014) + DISC[k] * .012, 2.));
        c *= 1. - .5 * sh;
      }
      depth = 1.;
    }
    // the lamp over them, and the dimness in the corners of the box
    float top = smoothstep(1.27, 1.0, p.y);
    float dim = mix(.62, 1.06, top) * mix(.8, 1., smoothstep(.0, .16, .58 - abs(p.x)));
    vec3 light = mix(vec3(1.), vec3(1.05, .99, .9), .6) * dim * mix(.84, 1.0, depth);
    vec3 x = unshown(pow(c, vec3(2.2))) * light * (1. + uFlash * 2.);
    // a little of the room outside comes in as well
    outColour = vec4(x * a, a);
    return;
  }

  if (uKind == 1) {                                                 // the table it stands on
    vec2 q = vAt.xz;
    float plank = floor(q.y / .52 + 20.);
    vec2 g = vec2(q.x * 1.1 + plank * 3.7, q.y * 9.);
    float ring = fbm(g + fbm(g * .6) * 1.7);
    float fine = noise(vec2(q.x * 14., q.y * 420.));
    vec3 base = mix(vec3(.13, .062, .03), vec3(.29, .155, .075), ring * 1.1) * (.86 + .24 * fine);
    float gap = smoothstep(.0, .006, abs(fract(q.y / .52 + 20.) - .5) * -1.04 + .52);
    base *= mix(.35, 1., gap);
    // where it stands, no light gets under it
    vec2 d = max(abs(q - vec2(0., -.15)) - vec2(.69, .19), 0.);
    float under = 1. - .8 * exp(-length(d) * 13.);
    float rough = .42 + .2 * ring;
    vec3 c = lit(vAt, normalize(vec3((fine - .5) * .05, 1., (ring - .5) * .03)), v, base, 0., rough, under) * mix(.55, 1., under);
    float a = smoothstep(2.35, 1.1, length(q * vec2(.86, 1.25) - vec2(0., .25)));
    outColour = vec4(c * a, a);
    return;
  }
  if (uKind == 2) {                                                 // brass
    float s = noise(vAt.xy * 90.) * .5 + noise(vAt.zy * 60.) * .5;
    outColour = vec4(lit(vAt, n, v, vec3(.86, .60, .26) * (.75 + .3 * s), 1., .24 + .22 * s, 1.), 1.);
    return;
  }
  if (uKind == 5) {                                                 // a slip of paper
    vec3 base = vec3(.93, .88, .76) * (.94 + .06 * noise(vUV * 300.));
    outColour = vec4(lit(vAt, n, v, base, 0., .9, 1.), 1.);
    return;
  }

  // ---- a painted board
  vec3 wood = mix(vec3(.23, .115, .05), vec3(.42, .24, .115), fbm(vec2(vAt.x * 60. + uSeed, vAt.y * 3.)));
  vec3 base;
  float metal = 0., rough = .5, cover = 1., edgeOf = 1.;            // (edgeOf: how much of this dot the board covers)
  vec3 N = n;
  bool sawn = false;
  if (vSide == 2 || (abs(uSlice) < .99 && uCut) || (uCut && uSlice < 0. && vSide == 0) || (uCut && uSlice > 0. && vSide == 1) || (vSide == 0 && (uBare & 1) != 0) || (vSide == 1 && (uBare & 2) != 0)) {
    // an edge: red lead over wood, rubbed off where hands have been
    float rub = fbm(vUV * vec2(60., 26.) + uSeed);
    base = mix(vec3(.36, .035, .02), wood, smoothstep(.42, .6, rub));
    rough = .6;
    if (uCut) {
      vec4 t = texture(uColour, vUV);
      edgeOf = clamp((t.a - .5) / (fwidth(t.a) + .001) + .5, 0., 1.);
      if (edgeOf < .02) discard;
      // (it looks the way it was sawn, into the opening, and not at whoever is before the box)
      vec2 px = 2.5 / vec2(textureSize(uColour, 0));
      #define SAWN(o) textureLod(uColour, vUV + (o) * px, 0.).a
      vec2 g = vec2(SAWN(vec2(1., 0.)) - SAWN(vec2(-1., 0.)), SAWN(vec2(0., -1.)) - SAWN(vec2(0., 1.)));
      if (dot(g, g) > .0004) N = normalize(n * .25 - normalize(vU * g.x + vV * g.y));
      cover = .6;
      rough = .92;
      sawn = true;
    }
  } else {
    bool back = vSide == 1;
    vec4 t = back ? texture(uColourBack, vUV) : texture(uColour, vUV);
    if (uCut) { float w = fwidth(t.a) + .001; edgeOf = clamp((t.a - .5) / w + .5, 0., 1.); if (edgeOf < .02) discard; }
    vec4 s = back ? texture(uStuffBack, vUV) : texture(uStuff, vUV);
    vec2 px = 1. / vec2(textureSize(uStuff, 0));
    vec2 at = vUV * uHalf.xy * 2.;
    // the paint lies in strokes over the grain of the wood
    #define HIGH(o) ((back ? texture(uStuffBack, vUV + o * px).r : texture(uStuff, vUV + o * px).r))
    vec2 slope = vec2(HIGH(vec2(1.2, 0.)) - HIGH(vec2(-1.2, 0.)), HIGH(vec2(0., -1.2)) - HIGH(vec2(0., 1.2)));
    vec2 g = vec2(at.x * 210., at.y * 11.) + uSeed;
    float grain = fbm(g), e = .35;
    vec2 gs = vec2(fbm(g + vec2(e, 0.)) - grain, 0.) * .5;
    vec2 q = at * 150. + uSeed * 3.;
    float stroke = noise(vec2(q.x * .35 + q.y * .12, q.y * 2.1 - q.x * .2));
    float near = clamp(1.4 - fwidth(vUV.x) * 700., 0., 1.);         // (none of it is seen from far)
    N = normalize(n - (vU * (slope.x * .85 + gs.x * near) + vV * (slope.y * .85 + (stroke - .5) * .05 * near)));
    base = min(t.rgb / max(t.a, .001), 1.);
    base = pow(base, vec3(2.2));
    base *= mix(1., .9 + .2 * stroke, near) * (.93 + .12 * grain);
    base *= mix(1., .5, smoothstep(.6, 1., uInside));              // (the sides of the innermost place keep back)
    metal = s.g * .72;
    rough = mix(.44 + .12 * stroke, .3 + .16 * stroke, metal);
    if (metal > .3) base = mix(base, vec3(1., .66, .2), .6) * (.82 + .3 * noise(at * 130.));
    // old: rubbed at the corners and along the edges, and a few chips
    vec2 far = uHalf.xy - abs(vEdge);
    float edge = min(far.x, far.y);
    float rub = fbm(at * 34. + uSeed * 1.7) + .55 * exp(-edge * 90.) + .35 * exp(-(far.x + far.y) * 14.);
    float chip = smoothstep(.93, .99, rub);
    base = mix(base, wood, chip);
    metal *= 1. - chip;
    rough = mix(rough, .75, chip);
    // dust in the hollows
    base *= 1. - .22 * smoothstep(.02, .0, edge);
  }
  vec3 c = lit(vAt, N, v, base, metal, rough, cover);
  if (sawn) c /= 1. + 1.6 * max(c.r, max(c.g, c.b));                // (a lamp hangs a finger from it: warm, and not a glare)
  outColour = vec4(c, edgeOf);
}`;

export const FLAT_VERT = `#version 300 es
layout(location=0) in vec2 aAt;
out vec2 vUV;
void main() { vUV = aAt * .5 + .5; gl_Position = vec4(aAt, 0., 1.); }`;

/** A little at a time, smaller and smaller: for the glow round what is bright. */
export const DOWN_FRAG = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uFrom; uniform vec2 uPx; uniform float uFirst;
void main() {
  vec4 s = texture(uFrom, vUV) * 4.;
  s += texture(uFrom, vUV + uPx * vec2(1, 1)) + texture(uFrom, vUV + uPx * vec2(-1, 1)) + texture(uFrom, vUV + uPx * vec2(1, -1)) + texture(uFrom, vUV + uPx * vec2(-1, -1));
  s /= 8.;
  if (uFirst > .5) { float l = max(s.r, max(s.g, s.b)); s *= smoothstep(1.5, 4., l); s = min(s, vec4(8.)); }
  o = s;
}`;
export const UP_FRAG = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uFrom; uniform vec2 uPx;
void main() {
  vec4 s = vec4(0.);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) s += texture(uFrom, vUV + uPx * vec2(x, y) * 1.4) * float((2 - abs(x)) * (2 - abs(y)));
  o = s / 16.;
}`;
export const LAST_FRAG = `#version 300 es
precision highp float;
in vec2 vUV; out vec4 o;
uniform sampler2D uPic, uGlow;
uniform float uFade, uFlash;
${TONE}
void main() {
  vec4 p = texture(uPic, vUV);
  vec3 g = texture(uGlow, vUV).rgb;
  // (light first, and only then as a screen has it; the glow lies over what is behind the page as well)
  vec3 c = pow(shown(p.rgb / max(p.a, .001) + g * .35), vec3(1. / 2.2)) * p.a;
  c += pow(shown(g * .35), vec3(1. / 1.6)) * (1. - p.a);
  c = mix(c, vec3(1., .975, .92), uFlash);
  o = vec4(c, mix(p.a, 1., uFlash)) * uFade;
}`;

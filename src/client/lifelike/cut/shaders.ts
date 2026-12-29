// The steps by which a person is lifted out of their picture and set down in the room, one small program each.

const HEAD = `#version 300 es
precision highp float;
in vec2 uv; out vec4 outc;`;

/**
 * 1. The outline over time. Where the picture stands still, the outline does too: what the model changes its mind about
 * there is only doubt, and is averaged away. Where the picture moves, the newest outline counts and nothing else, so
 * nobody drags a trail behind them. (Keeps the small picture beside the outline, to compare the next one with.)
 */
export const STEADY = `${HEAD}
uniform sampler2D uPic, uMask, uWas;
uniform float uFresh, uStep;
void main(){
  vec2 s = 0.5 / vec2(textureSize(uMask, 0));
  vec3 c = vec3(0.0);
  for (int y = -1; y <= 1; y += 2) for (int x = -1; x <= 1; x += 2) c += texture(uPic, uv + vec2(x, y) * s).rgb * 0.25;
  float now = texture(uMask, uv).r;
  vec4 was = texture(uWas, uv);
  // movement near by counts too: an edge is on its way before it is here
  float moved = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 q = uv + vec2(x, y) * s * 4.0;
    vec3 d = abs(texture(uPic, q).rgb - texture(uWas, q).rgb);
    moved = max(moved, max(d.r, max(d.g, d.b)) * (x == 0 && y == 0 ? 1.0 : 0.8));
  }
  float follow = mix(uStep, 1.0, smoothstep(0.035, 0.13, moved));
  // (a pale hand that has left a pale wall hardly changes the picture: where there is surely nobody now, that is no doubt)
  follow = max(follow, 0.7 * smoothstep(0.06, 0.0, now) * smoothstep(0.05, 0.0, texture(uMask, uv, 2.0).r));
  outc = vec4(c, mix(was.a, now, max(follow, uFresh)));
}`;

/** 2 and 3. What is surely the person (or surely not), on its own, for its colours to be spread from there. */
export const SURE = `${HEAD}
uniform sampler2D uPic, uEdge;
uniform float uOther;
void main(){
  // sure means sure all round: a pixel beside a doubtful one has some of the other's colour in it
  vec2 s = 1.0 / vec2(textureSize(uEdge, 0));
  float a = texture(uEdge, uv).a;
  float lo = a, hi = a;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(i == 0 ? 1.0 : i == 1 ? -1.0 : 0.0, i == 2 ? 1.0 : i == 3 ? -1.0 : 0.0) * s * 1.2;
    float b = texture(uEdge, uv + o).a; lo = min(lo, b); hi = max(hi, b);
  }
  float w = mix(smoothstep(0.86, 0.985, lo), 1.0 - smoothstep(0.015, 0.14, hi), uOther);
  outc = vec4(texture(uPic, uv).rgb * w, w);
}`;

/** The colour that is spread to a place from the nearest sure ones: near ones if there are any, else from further off. */
const SPREAD = `
vec4 spread(sampler2D t, vec2 q, float from){
  vec3 c = vec3(0.0); float w = 0.0;
  for (int i = 0; i < 6; i++) {
    vec4 v = textureLod(t, q, from + float(i) * 1.15);
    float k = (1.0 - w) * smoothstep(0.0, 0.35, v.a);
    if (v.a > 0.002) { c += v.rgb / v.a * k; w += k; }
  }
  return w > 0.001 ? vec4(c / w, w) : vec4(0.0);
}`;

/**
 * 4. The outline and the colours at the size of the picture. The outline comes smaller than the picture, so it is
 * sharpened against it; and at the rim, where person and wall are mixed in one pixel, the wall's part is taken out.
 */
export const LIFT = `${HEAD}
uniform sampler2D uPic, uEdge, uMine, uTheirs;
uniform float uCoarse;
${SPREAD}
void main(){
  vec3 c = texture(uPic, uv).rgb;
  vec2 s = 1.0 / vec2(textureSize(uEdge, 0));
  float sum = 0.0, w = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec2 o = vec2(x, y) * s * 0.9;
    vec3 d = texture(uPic, uv + o).rgb - c;
    float k = exp(-dot(d, d) * 46.0 - float(x * x + y * y) * mix(0.75, 0.2, uCoarse));
    sum += texture(uEdge, uv + o).a * k; w += k;
  }
  float a = sum / w;
  if (a < 0.004) { outc = vec4(0.0); return; }
  if (a > 0.996) { outc = vec4(c, 1.0); return; }
  vec4 F = spread(uMine, uv, 1.0), B = spread(uTheirs, uv, 1.0);
  // Only a colour from close by says anything: a whole hand the model is not sure of must not take on that of a sleeve.
  float close = smoothstep(0.02, 0.14, textureLod(uMine, uv, 3.4).a) * smoothstep(0.02, 0.14, textureLod(uTheirs, uv, 3.4).a);
  if (F.a > 0.0 && B.a > 0.0 && close > 0.0) {
    // How much of the person is in this pixel, told by its colour, where the two are different enough to tell.
    vec3 d = F.rgb - B.rgb;
    float far = dot(d, d);
    float told = clamp(dot(c - B.rgb, d) / max(far, 1e-3), 0.0, 1.0);
    float doubt = smoothstep(0.02, 0.2, a) * smoothstep(0.98, 0.8, a);
    a = mix(a, told, 0.62 * doubt * close * smoothstep(0.03, 0.16, far));
    vec3 own = clamp(F.rgb + a * (c - a * F.rgb - (1.0 - a) * B.rgb), 0.0, 1.0);
    c = mix(c, mix(F.rgb, own, smoothstep(0.05, 0.6, a)), close);
  }
  outc = vec4(c, smoothstep(0.04, 0.95, a));
}`;

/**
 * Where a place on the canvas comes from in the picture. Inside the picture, from right there. Past its edge, the outline
 * goes on along the line the body was taking (`edge` is the place on the picture's edge it belongs to): past the left and
 * the right it sinks the way the shoulder does, and in the end hangs straight down as an arm; an elbow, a hand or the top
 * of a head closes round; past the foot the body widens to the arms. What it looks like is borrowed from just inside, so
 * folds and colours go on without a seam, because they are the same ones: its soft colours are drawn out from the edge
 * (`cloth`), while its grain (`grain`) is that of the cloth further in. (Either alone is seen for what it is: cloth that
 * is only drawn out turns into threads, and folds that are only turned back stand there twice, like in a kaleidoscope.)
 */
const SOURCE = `
uniform vec4 uPlace;            // canvas to picture: size, then offset
uniform float uAspect, uMirror;
uniform vec4 uLeft, uRight;     // from, slope, reach, round
uniform vec3 uArms[4];          // two on the left, two on the right: middle, half, rise
uniform vec4 uBendLeft, uBendRight; // an arm from the hand to the elbow: middle, half, how far down, how far out
uniform vec4 uBends;            // left and right: half its width at the elbow, how much of it there is
uniform vec4 uSleeves;          // left and right: where the shoulder begins, whose sleeve it wears; how far inside to look
uniform vec4 uTops[3];          // middle, half, rise, where hair begins
uniform vec4 uHead;             // the oval of a head that is partly out at a side: middle, half its width and height
uniform vec2 uLeaves;           // how far they are on their way out of the picture, at the left and at the right: 0 to 1
uniform float uMiddle;
uniform vec3 uFootLeft, uFootRight; // half, slope, more
const float IN = 0.007;         // the very last columns of a camera's picture are often no good
const float HEM = 0.09;         // the lowest strip of the picture, which is drawn out downwards
struct From { vec2 edge; vec2 cloth; vec2 grain; float far; float under; float there; float turn; float head; float both; float stays; };
From source(vec2 at){
  vec2 p = at * uPlace.xy + uPlace.zw;
  p.x = mix(p.x, 1.0 - p.x, uMirror);
  float px = length(dFdx(p) * vec2(uAspect, 1.0)) * 1.3;
  From f; f.far = 0.0; f.under = 0.0; f.there = 1.0; f.turn = 0.0; f.head = 0.0; f.both = -1.0;
  vec2 g = p;
  // Past the foot, the last strip of the picture is drawn out, more and more: no fold is turned back on itself.
  if (p.y > 1.0 - HEM) {
    float u = p.y - 1.0 + HEM, under = max(0.0, p.y - 1.0);
    vec3 e = p.x < uMiddle ? uFootLeft : uFootRight;
    float wider = 1.0 + e.z * (1.0 - exp(-e.y * under / e.z)) / e.x;
    p = vec2(uMiddle + (p.x - uMiddle) / wider, 1.0 - IN - (HEM - IN) * exp(-u / HEM));
    g = vec2(uMiddle + (g.x - uMiddle) / wider, g.y - max(0.0, 2.0 * (g.y - 1.0 + IN)));
    f.far = u * 0.45;
    f.under = u;
  }
  vec2 c = p, at_ = p;
  float dl = (IN - p.x) * uAspect, dr = (p.x - 1.0 + IN) * uAspect;
  // Half a face is not made whole: nobody would know it. Whoever leans that far out is let go of softly at that side.
  float soft = max(0.02, uHead.z);
  f.stays = mix(1.0, smoothstep(0.0, soft, -dl), uLeaves.x) * mix(1.0, smoothstep(0.0, soft, -dr), uLeaves.y);
  float d = max(dl, dr);
  if (d > 0.0) {
    bool left = dl > 0.0;
    float x = left ? IN : 1.0 - IN;
    if (uHead.z > 0.0) f.head = smoothstep(px / uHead.z, -px / uHead.z, length((p - uHead.xy) * vec2(uAspect, 1.0) / uHead.zw) - 1.0);
    vec4 e = left ? uLeft : uRight;
    // (an arm that hangs long is not plumb: it draws in, a little more the further down)
    float low = max(0.0, p.y - e.x - e.y * e.z - e.w), out_ = e.z - min(0.35 * e.z, 0.05 * low + 0.3 * low * low);
    float t = d / out_;
    float y = p.y - e.y * d - e.w * (1.0 - sqrt(1.0 - min(t, 1.0) * min(t, 1.0)));
    f.there = smoothstep(0.0, px / out_ * 1.4, 1.0 - t) * smoothstep(e.x - 0.012 - px, e.x - 0.012, y);
    f.turn = pow(min(t, 1.0), 3.0);
    // an elbow or a hand that is out ends round, and in front of the shoulder
    for (int i = 0; i < 2; i++) {
      vec3 a = uArms[left ? i : i + 2];
      if (a.y <= 0.0) continue;
      float s = min(d / a.z, 0.9995), v = (p.y - a.x) / sqrt(1.0 - s * s);
      float here = smoothstep(0.0, px / a.z * 1.4, 1.0 - d / a.z) * smoothstep(a.y + 0.02 + px, a.y + 0.02, abs(v));
      if (here > f.there) { f.there = here; y = a.x + v; f.turn = 0.6 * s * s * s; }
    }
    vec2 back = vec2(0.02 * (1.0 - exp(-d / 0.02)), 0.2 * (1.0 - exp(-d / 0.2))) / uAspect * (left ? 1.0 : -1.0);
    // (level, whatever the outline does: so stripes stay stripes, and hair that falls on a shoulder does not become a sleeve)
    c = vec2(x + back.x, p.y);
    g = vec2(x + back.y, g.y);
    p = vec2(x, y);
    f.far = max(f.far, d);
    // An arm whose hand is in the picture and whose elbow is not: a quarter of an oval, from the wrist out and down. It is
    // skin at first, going by the hand, and then a sleeve, going by the shoulder.
    vec4 b = left ? uBendLeft : uBendRight;
    if (b.y > 0.0) {
      vec2 w = left ? uBends.xy : uBends.zw, size = vec2(b.w, b.z - b.x);
      vec2 q = vec2(d, max(0.0, b.z - at_.y)) / size;
      float k = length(q), along = q.y > 0.0 ? atan(q.x, q.y) / 1.5708 : 1.0;
      float thick = mix(b.y, w.x, smoothstep(0.0, 0.7, along));
      float over = (q.y > 0.0 ? (k - 1.0) * k / max(1e-4, length(q / size)) : d - b.w) / thick;
      float here = smoothstep(1.0 + px / thick, 1.0, abs(over)) * smoothstep(w.y + 0.04, w.y - 0.04, along * 0.9);
      if (here > 0.5 || here > f.there) {
        f.there = here; f.head = 0.0;
        f.turn = 0.75 * pow(min(1.0, abs(over)), 4.0);
        vec2 s = left ? uSleeves.xy : uSleeves.zw;
        float from = s.x, look = left ? max(IN, s.y) : 1.0 - max(IN, s.y);
        c = vec2(look + back.x, b.x - over * b.y * 0.9);
        g = vec2(x + back.y, min(0.97, from + b.y * 0.4 + w.x * (0.9 + 0.7 * over + 1.2 * along)));
        p = along < 0.4 ? vec2(look, b.x) : vec2(x, min(0.97, from + w.x));
        f.both = smoothstep(0.3, 0.36, along);
      }
    }
  }
  if (p.y < IN) {
    float u = IN - p.y;
    float best = 1e3; vec4 top = vec4(0.5, 0.0, 1e-3, 9.0);
    for (int i = 0; i < 3; i++) if (uTops[i].y > 0.0) {
      float o = abs(p.x - uTops[i].x) * uAspect - uTops[i].y;
      if (o < best) { best = o; top = uTops[i]; }
    }
    float t = u / top.z;
    f.there *= smoothstep(0.0, px / top.z * 1.4, 1.0 - t);
    t = min(t, 0.9995);
    p = vec2(top.x + (p.x - top.x) / sqrt(1.0 - t * t), IN);
    // (only what belongs to it: along the edge there may be something else, a hand or a head)
    f.there *= smoothstep(0.03 + px, 0.015, abs(p.x - top.x) * uAspect - top.y);
    c = g = vec2(p.x, IN + 0.016 * (1.0 - exp(-u / 0.016)));
    if (top.w < 8.0) {
      // The top of a head: what is along the edge goes round in an arch, the forehead inside and the hair at the two sides
      // over it, until both meet in a parting. The forehead ends where foreheads do. (Somebody without hair has skin at
      // the sides, and so has the top of their head.) At the very edge every place shows itself, so nothing gives away where
      // the picture stopped; higher up it is the hair beside the face, mirrored upwards, so waves go on as waves.
      vec2 o = vec2((at.x * uPlace.x + uPlace.z - (uMirror > 0.5 ? 1.0 - top.x : top.x)) * (uMirror > 0.5 ? -1.0 : 1.0) * uAspect / top.y, t);
      float round_ = min(1.0, length(o)), angle = atan(o.y, abs(o.x));
      float line = top.w / top.z;                 // (nothing: then hardly any of the forehead is cut off)
      float up = sin(angle); up *= up;
      float r = pow(round_, mix(1.0, clamp(log(0.7) / log(clamp(line, 0.02, 0.75)), 0.25, 1.0), up * mix(0.6, 1.0, smoothstep(0.02, 0.3, line))));
      c = vec2((o.x < 0.0 ? -1.0 : 1.0) * (r - 0.17 * up * smoothstep(0.7, 1.05, r)) * top.y / uAspect, IN + min(0.2, 0.55 * sin(angle) * r * r * r * top.y));
      // (the grain is the same place on the other side here, and both is how much of it is seen: they flow into each other)
      g = vec2(top.x - c.x, c.y); c.x += top.x;
      f.both = 0.5 * up * smoothstep(0.5, 0.0, abs(o.x));
    }
    f.far = max(f.far, u);
  }
  f.edge = p; f.cloth = c; f.grain = g;
  return f;
}`;

/** 5. The whole outline, what lies past the picture included: small, for shadows and for knowing which way things turn. */
export const WHOLE = `${HEAD}
uniform sampler2D uLift;
${SOURCE}
void main(){
  From f = source(uv);
  outc = vec4(max(texture(uLift, f.edge).a * f.there, f.head) * f.stays);
}`;

/** 6. The same out of focus: a little (red) and a lot (green). */
export const SOFTEN = `${HEAD}
uniform sampler2D uFrom;
uniform vec2 uNear, uWide;
void main(){
  float a = 0.0, b = 0.0, w = 0.0;
  for (int i = -7; i <= 7; i++) {
    float t = float(i) / 7.0, k = exp(-t * t * 3.2);
    a += texture(uFrom, uv + uNear * t).r * k;
    b += texture(uFrom, uv + uWide * t).g * k;
    w += k;
  }
  outc = vec4(a / w, b / w, 0.0, 1.0);
}`;

/** 7. The person, lit by the room, with the shadow they throw on what is behind them. */
export const SEAT = `${HEAD}
uniform sampler2D uLift, uMine, uSoft;
uniform vec3 uTint, uFromLeft, uFromRight;
uniform float uBright, uDepth;
uniform vec4 uShade;            // which way the near and the far shadow lean, as parts of the canvas
uniform vec2 uDark;             // and how dark each is
${SOURCE}
${SPREAD}
void main(){
  // the shadow: close and soft on the sofa they lean against, wide and faint on the wall
  float near = texture(uSoft, uv - uShade.xy).r, wide = texture(uSoft, uv - uShade.zw).g;
  vec2 rim = min(uv, 1.0 - uv);
  float shadow = 1.0 - (1.0 - uDark.x * near) * (1.0 - uDark.y * wide);
  shadow *= smoothstep(0.0, 0.05, min(rim.x, uv.y > 0.5 ? rim.y : 1.0));

  From f = source(uv);
  vec4 v = texture(uLift, f.cloth);
  float a = texture(uLift, f.edge).a;
  // (what is only half there would be drawn out into a veil: past the foot it is there, or it is not)
  a = mix(a, smoothstep(0.35, 0.65, a), smoothstep(0.0, 0.03, f.under));
  a = max(a * f.there, f.head) * f.stays;
  if (a > 0.003) {
    vec3 c = v.rgb;
    if (f.both >= 0.0) {
      vec4 near = spread(uMine, f.cloth, 1.5), over = texture(uLift, f.grain), overNear = spread(uMine, f.grain, 1.5);
      c = mix(mix(near.rgb, c, smoothstep(0.8, 1.0, v.a)), mix(overNear.rgb, over.rgb, smoothstep(0.8, 1.0, over.a)), f.both);
    } else if (f.far > 0.0) {
      // (where the place it is borrowed from is not the person at all, the nearest of their colours there is)
      vec4 soft = spread(uMine, f.cloth, 1.2 + min(2.6, f.far * 11.0)), under = spread(uMine, f.grain, 1.8);
      vec4 g = texture(uLift, f.grain);
      // (grain is small differences: a large one is the edge of something, which does not go on)
      vec3 grain = (g.rgb - under.rgb) * smoothstep(0.6, 0.98, g.a);
      grain *= (1.0 - smoothstep(0.08, 0.34, f.far)) / (1.0 + mix(4.0, 16.0, smoothstep(0.0, 0.05, f.under)) * length(grain));
      if (soft.a > 0.0 && under.a > 0.0) c = mix(c, clamp(soft.rgb + grain, 0.0, 1.0), smoothstep(0.0, 0.03, f.far));
    }
    vec3 l = pow(c, vec3(2.2));
    float grey = dot(l, vec3(0.2126, 0.7152, 0.0722));
    l = mix(vec3(grey), l, 0.95) * uTint * uBright;
    // Which way this part of them faces, going by how near the outline is and on which side. What is turned to a window
    // takes that window's light: more of their own colour, never a wash over it.
    float o = 0.045 / (uPlace.x * uAspect);
    float turn = texture(uSoft, uv - vec2(o, 0.0)).g - texture(uSoft, uv + vec2(o, 0.0)).g;
    float left = min(1.0, max(0.0, -turn) * 3.2), right = min(1.0, max(0.0, turn) * 3.2);
    left *= left; right *= right;
    l *= 1.0 + uFromLeft * left + uFromRight * right;
    l *= 1.0 - 0.2 * (left * uDepth + right * (1.0 - uDepth));
    l *= 1.0 - 0.34 * f.turn;
    c = pow(clamp(l, 0.0, 1.0), vec3(1.0 / 2.2));
    outc = vec4(c * a + vec3(0.075, 0.045, 0.02) * shadow * (1.0 - a), a + shadow * (1.0 - a));
  } else outc = vec4(vec3(0.075, 0.045, 0.02) * shadow, shadow);
}`;

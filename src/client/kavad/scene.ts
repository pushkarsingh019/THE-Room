// The kavad itself: where each board is when the doors stand so far open, and painting all of it. It knows nothing of
// time or of hands (play.ts does): it is told how it stands, and shows that.
import { airAt, type RGB } from "../lifelike/scene";
import type { Facts } from "./facts";
import { board, SIZES, type Board, type Portraits } from "./art/panels";
import { add, alongWall, back, cross, flat, frame, lookFrom, move, mul, seeing, unit, type M4, type V3 } from "./mat";
import { BOARD_FRAG, BOARD_VERT, DOWN_FRAG, FLAT_VERT, LAST_FRAG, SHADE_FRAG, UP_FRAG } from "./wood";

/** One of the two as they were: a sharp picture, and a short while of them moving. Both have two halves (see wood.ts). */
export interface Figure {
  still: TexImageSource;
  /** `n` pictures in a sheet of so many across and down, so many a second */
  stir: { sheet: TexImageSource; across: number; down: number; n: number; fps: number } | null;
  /** how wide their picture is against its height, and in it: how wide the head is, where its middle and its top are */
  aspect: number;
  head: { w: number; x: number; top: number };
}
export interface Inside {
  /** the room behind them, and the table before them with what stands on it; both of the same part of the room */
  wall: TexImageSource;
  front: TexImageSource;
  /** how far up that picture the table's edge is, 0 to 1 */
  edge: number;
  a: Figure | null;
  b: Figure | null;
}

export interface Pose {
  /** the painted doors, the leaves folded into them, the pierced doors, the drawer: 0 shut, 1 open */
  doors: number;
  folds: number;
  jali: number;
  drawer: number;
  eye: V3;
  to: V3;
  /** how much is seen from top to bottom, one metre off */
  tall: number;
  /** which of the moving pictures is on (not a whole number: between two), or null for the still one; 0 to 1 how much of it */
  frame: number;
  stir: number;
  flash: number;
  fade: number;
  slips: { a: boolean; b: boolean };
}

/** Half as wide as the opening, where it begins and ends, how deep it is (metres; a door is 0.58 by 1.04). */
export const NICHE = { half: 0.58, y0: 0.22, y1: 1.26, deep: 0.32 };
const D = Math.PI / 180;
const LAMP: V3 = [0, 1.1, -0.12];
/** How wide a head is in there. */
const HEAD = 0.18;
/** How far from the middle each of them sits: shoulder to shoulder. */
const SEAT = 0.168;

const ALL: Board[] = ["outA", "outB", "foldA", "foldB", "skyA", "skyB", "storyA", "storyB", "lintel", "foot", "drawer", "crest", "arch", "wall", "post", "jali"];

interface Tex {
  colour: WebGLTexture;
  stuff: WebGLTexture;
}
interface Slab {
  at: M4;
  half: V3;
  front?: Board;
  back?: Board;
  cut?: boolean;
  /** what it is called when it is pressed */
  name?: "a" | "b" | "jali" | "drawer";
  inside?: number;
}
interface Brass {
  at: M4;
  half: V3;
  mesh: "ball" | "rod" | "ring";
}

class Prog {
  readonly p: WebGLProgram;
  private where = new Map<string, WebGLUniformLocation | null>();
  constructor(
    readonly gl: WebGL2RenderingContext,
    vert: string,
    frag: string,
    name: string,
  ) {
    const p = (this.p = gl.createProgram()!);
    for (const [k, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(k)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`${name}: ${gl.getProgramInfoLog(p)} ${(gl.getAttachedShaders(p) ?? []).map((s) => gl.getShaderInfoLog(s)).join(" ")}`);
  }
  on() {
    this.gl.useProgram(this.p);
    return this;
  }
  at(k: string) {
    if (!this.where.has(k)) this.where.set(k, this.gl.getUniformLocation(this.p, k));
    return this.where.get(k)!;
  }
  f = (k: string, v: number) => this.gl.uniform1f(this.at(k), v);
  i = (k: string, v: number) => this.gl.uniform1i(this.at(k), v);
  v2 = (k: string, v: readonly number[]) => this.gl.uniform2fv(this.at(k), v);
  v3 = (k: string, v: readonly number[]) => this.gl.uniform3fv(this.at(k), v);
  v4 = (k: string, v: readonly number[]) => this.gl.uniform4fv(this.at(k), v);
  m = (k: string, v: M4) => this.gl.uniformMatrix4fv(this.at(k), false, v);
}

/** Turned about its own upright axis, standing in the room: its middle is at `mid`, its front looks along `out`. */
const upright = (along: V3, mid: V3): M4 => frame(along, [0, 1, 0], cross(along, [0, 1, 0]), mid);

/** From the room to a board's own measure: 0 to 1 across it and up it, and how far off it is. */
const over = (at: M4, w: number, h: number) => mul(new Float32Array([1 / w, 0, 0, 0, 0, 1 / h, 0, 0, 0, 0, 1, 0, 0.5, 0.5, 0, 1]), back(at));

export class KavadScene {
  private gl: WebGL2RenderingContext;
  private wood: Prog;
  private shade: Prog;
  private down: Prog;
  private up: Prog;
  private last: Prog;
  private boards = new Map<Board, Tex>();
  private meshes = new Map<string, { vao: WebGLVertexArrayObject; n: number }>();
  private plane: WebGLVertexArrayObject;
  private suns: { tex: WebGLTexture; fb: WebGLFramebuffer; see: M4; to: V3; light: RGB }[] = [];
  private pics = new Map<string, WebGLTexture>();
  private figures: { a: Figure | null; b: Figure | null } = { a: null, b: null };
  private to: { w: number; h: number; ms: WebGLFramebuffer; msColour: WebGLRenderbuffer; msDepth: WebGLRenderbuffer; pic: Tgt; glow: Tgt[] } | null = null;
  private air: [RGB, RGB];
  private lamp: RGB;
  private white: WebGLTexture;
  private shadowsWere = "";
  private edge = 0.28;
  lost = false;

  constructor(
    readonly canvas: HTMLCanvasElement,
    public facts: Facts,
    private fine: { k: number; shadow: number; samples: number } = { k: 1.35, shadow: 2048, samples: 4 },
  ) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, preserveDrawingBuffer: true });
    if (!gl || !(gl.getExtension("EXT_color_buffer_float") || gl.getExtension("EXT_color_buffer_half_float"))) throw new Error("no webgl2");
    this.gl = gl;
    canvas.addEventListener("webglcontextlost", () => (this.lost = true));
    gl.getExtension("OES_texture_float_linear");
    this.wood = new Prog(gl, BOARD_VERT, BOARD_FRAG, "wood");
    this.shade = new Prog(gl, BOARD_VERT, SHADE_FRAG, "shade");
    this.down = new Prog(gl, FLAT_VERT, DOWN_FRAG, "down");
    this.up = new Prog(gl, FLAT_VERT, UP_FRAG, "up");
    this.last = new Prog(gl, FLAT_VERT, LAST_FRAG, "last");
    this.meshes.set("box", this.mesh(box()));
    this.meshes.set("card", this.mesh(card()));
    this.meshes.set("ball", this.mesh(ball(20, 12)));
    this.meshes.set("rod", this.mesh(rod(16)));
    this.meshes.set("ring", this.mesh(ring(28, 10)));
    this.plane = gl.createVertexArray()!;
    gl.bindVertexArray(this.plane);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.white = this.texture(null, 1, 1);

    // It keeps the light of the minute it was made in: from the left that of the one, from the right that of the other.
    const light = (hour: number, moon: boolean, side: -1 | 1) => {
      const air = airAt(hour);
      const high = moon ? 0.62 : Math.sin(Math.PI * Math.min(1, Math.max(0, (hour - 5.9) / 13.3)));
      const to = unit([side * (0.95 - 0.35 * high), 0.42 + 0.75 * high, 0.95]);
      // (and when there is little of it, the lamps of the room have been lit)
      const lamps = 1 - Math.min(1, moon ? 0.35 : air.sunPower * 1.6);
      const own = moon ? [0.75, 0.95, 1.4] : air.sun.map((v) => v * (0.9 + air.sunPower * 2.2));
      const sun = own.map((v, i) => v + lamps * [2.75, 2.25, 1.65][i]!) as RGB;
      const soft = air.light.map((v, i) => v * (0.16 + air.power * 0.5) + (0.12 + 0.14 * lamps) * [1.15, 1, 0.84][i]!) as RGB;
      return { to, sun, soft };
    };
    const [a, b] = [light(facts.a.hour, facts.a.moon, -1), light(facts.b.hour, facts.b.moon, 1)];
    this.air = [a.soft, b.soft];
    const day = (airAt(facts.a.hour).power + airAt(facts.b.hour).power) / 2;
    this.lamp = [1.0, 0.6, 0.27].map((v) => v * (2.9 + 2.9 * (1 - Math.min(1, day)))) as RGB;
    for (const l of [a, b]) {
      const at = add([0, 0.78, 0.2], l.to, 4);
      this.suns.push({ ...this.depth(fine.shadow), see: mul(flat(4.3, 3.6, 1, 8), lookFrom(at, [0, 0.78, 0.2])), to: l.to, light: l.sun });
    }
  }

  /** Paint all of its boards. (Letters need their fonts: see `ready` in play.ts.) */
  paintBoards(faces: Portraits, some: Board[] = ALL) {
    for (const which of some) {
      const b = board(which, this.facts, faces, which === "wall" || which === "post" ? Math.min(1, this.fine.k) : this.fine.k);
      const gl = this.gl;
      const old = this.boards.get(which);
      if (old) for (const t of [old.colour, old.stuff]) gl.deleteTexture(t);
      this.boards.set(which, { colour: this.texture(b.colour.canvas, 0, 0, true), stuff: this.texture(b.stuff.canvas, 0, 0, true) });
      // (the paper it was painted on is not needed any more, and an iPhone has little room for such things)
      b.colour.canvas.width = b.stuff.canvas.width = 0;
    }
    this.shadowsWere = "";
  }

  setInside(i: Inside) {
    this.edge = i.edge;
    this.figures = { a: i.a, b: i.b };
    const put = (name: string, pic: TexImageSource | null | undefined) => {
      const old = this.pics.get(name);
      if (old) this.gl.deleteTexture(old);
      this.pics.delete(name);
      if (pic) this.pics.set(name, this.texture(pic, 0, 0, true));
    };
    put("wall", i.wall);
    put("front", i.front);
    for (const w of ["a", "b"] as const) {
      put(`still-${w}`, i[w]?.still);
      put(`stir-${w}`, i[w]?.stir?.sheet);
    }
  }

  // ---------------------------------------------------------------- where everything is
  /** Where a figure's picture is in the niche: from its lower left corner, and how large. */
  private seat(w: "a" | "b"): [number, number, number, number] {
    const f = this.figures[w];
    if (!f) return [0, 0, 0, 0];
    const wide = HEAD / f.head.w;
    const tall = wide / f.aspect;
    const top = NICHE.y0 + this.edge * (NICHE.y1 - NICHE.y0) + HEAD * 2.28;
    const both = this.figures.a && this.figures.b;
    const x = both ? (w === "a" ? -SEAT : SEAT) : 0;
    return [x - f.head.x * wide, top + f.head.top * tall - tall, wide, tall];
  }

  slabs(p: Pose): { slabs: Slab[]; brass: Brass[]; leaves: M4[]; doors: M4[]; papers: Slab[] } {
    const slabs: Slab[] = [];
    const brass: Brass[] = [];
    const leaves: M4[] = [];
    const doors: M4[] = [];
    const mid = (NICHE.y0 + NICHE.y1) / 2;
    const tall = (NICHE.y1 - NICHE.y0) / 2;
    const at = (x: number, y: number, z: number, w: number, h: number, d: number, more: Partial<Slab> = {}) => slabs.push({ at: move(x, y, z), half: [w / 2, h / 2, d / 2], ...more });
    // the body
    at(0, -0.02, -0.15, 1.42, 0.04, 0.5);
    at(0, 0.11, -0.155, 1.32, 0.22, 0.4, { front: "foot" });
    at(0, mid, -0.345, 1.32, tall * 2, 0.02);
    at(0, 1.306, -0.155, 1.34, 0.092, 0.39, { front: "lintel" });
    slabs.push({ at: move(0, 1.345 + SIZES.crest.h / 2000, 0.012), half: [SIZES.crest.w / 2000, SIZES.crest.h / 2000, 0.016], front: "crest", cut: true });
    for (const s of [-1, 1]) {
      at(s * 0.62, mid, -0.155, 0.08, tall * 2, 0.36, { front: "post" });
      slabs.push({ at: upright([0, 0, -s], [s * 0.665, mid, -0.155]), half: [0.18, tall, 0.004], front: "wall" });
      slabs.push({ at: upright([0, 0, s], [s * 0.579, mid, -0.165]), half: [0.165, tall, 0.002], front: "wall", inside: 1 });
    }
    slabs.push({ at: move(0, mid, -0.018), half: [NICHE.half, tall, 0.011], front: "arch", cut: true, inside: 0.35 });
    // the painted doors, and the leaf folded into each
    const W = 0.578;
    const T = 0.011;
    for (const s of [-1, 1] as const) {
      const w = s < 0 ? "A" : "B";
      const who = s < 0 ? "a" : "b";
      // (0 lies over the opening, and it swings out toward us)
      const a = p.doors * 154 * D;
      const dir = ([c, , z]: V3): V3 => [-s * c, 0, z];
      const along = dir(alongWall(a));
      const inner = dir(alongWall(a + Math.PI / 2)).map((v) => -v) as V3; // (the side that lay against the box)
      const hinge: V3 = [s * 0.58, mid, 0.058];
      const m = add(hinge, along, W / 2);
      // its front is what is seen when it is shut
      slabs.push({ at: upright(s < 0 ? along : (along.map((v) => -v) as V3), m), half: [W / 2, tall - 0.006, T], front: `out${w}`, back: `sky${w}`, name: who });
      const fold = p.folds * 170 * D;
      // from lying back on the door, over toward us, to going on from it
      const on = add(along.map((v) => -v * Math.cos(fold)) as V3, inner, Math.sin(fold)) as V3;
      const pin = add(add(hinge, along, W + 0.002), inner, 0.024 * (1 - p.folds * 0.9));
      const fm = add(pin, on, W / 2);
      const thick = add(fm, inner, 0);
      // (lying on the door it shows us its back, the garden; unfolded, the side it had kept against the door)
      const flip = on.map((v) => v * -s) as V3;
      slabs.push({ at: upright(flip, thick), half: [W / 2, tall - 0.006, T * 0.9], front: s < 0 ? `story${w}` : `story${w}`, back: `fold${w}`, name: who });
      doors.push(over(slabs.at(-2)!.at, W, tall * 2), over(slabs.at(-1)!.at, W, tall * 2));
      for (const y of [-0.36, 0, 0.36]) {
        brass.push({ at: move(s * 0.584, mid + y, 0.058), half: [0.0085, 0.045, 0.0085], mesh: "rod" });
        const q = add(pin, [0, 1, 0], y);
        brass.push({ at: move(...q), half: [0.0065, 0.036, 0.0065], mesh: "rod" });
      }
      // a ring to pull it by
      const out = inner.map((v) => -v) as V3;
      const hold = add(add(hinge, along, W - 0.045), out, 0.014);
      brass.push({ at: move(...add(hold, [0, 1, 0], -0.1)), half: [0.016, 0.016, 0.016], mesh: "ball" });
      brass.push({ at: frame(along, [0, 1, 0], cross(along, [0, 1, 0]), add(add(hold, [0, 1, 0], -0.13), out, 0.012)), half: [0.028, 0.032, 0.028], mesh: "ring" });

      // the pierced doors: two leaves on each side, that fold together as they open
      const j = p.jali * 88 * D;
      const L = SIZES.jali.w / 1000;
      const one = dir(alongWall(j));
      const two = dir(alongWall(-j));
      const root: V3 = [s * 0.58, mid, 0.012 + 0.004 * p.jali];
      const knee = add(root, one, L);
      for (const [from, way] of [[root, one], [knee, two]] as const) {
        const f = upright(s < 0 ? way : (way.map((v) => -v) as V3), add(from, way, L / 2));
        slabs.push({ at: f, half: [L / 2 - 0.0015, tall - 0.004, 0.0055], front: "jali", back: "jali", cut: true, name: "jali" });
        leaves.push(over(f, L, tall * 2));
      }
      brass.push({ at: move(...add(add(knee, two, L - 0.018), [0, 0, 1], 0.012)), half: [0.009, 0.009, 0.009], mesh: "ball" });
    }
    // the drawer for what is given in secret
    const z = 0.048 + p.drawer * 0.2;
    const [dw, dh] = [SIZES.drawer.w / 1000, SIZES.drawer.h / 1000];
    at(0, 0.11, z, dw, dh, 0.014, { front: "drawer", name: "drawer" });
    at(0, 0.055, z - 0.12, dw - 0.02, 0.008, 0.23);
    for (const s of [-1, 1]) at(s * (dw / 2 - 0.014), 0.1, z - 0.12, 0.008, 0.096, 0.23);
    brass.push({ at: move(0, 0.11, z + 0.02), half: [0.014, 0.014, 0.014], mesh: "ball" });
    const papers: Slab[] = [];
    for (const [who, s] of [["a", -1], ["b", 1]] as const) if (p.slips[who]) papers.push({ at: mul(move(s * 0.062, 0.094, z - 0.06), frame([1, 0, s * 0.18], [0, 0.35, -0.94], [-s * 0.18, 0.94, 0.35], [0, 0, 0])), half: [0.052, 0.036, 0.0015], name: "drawer" });
    // and what stands on top
    const top = 1.345 + (SIZES.crest.h - 6) / 1000;
    for (const [y, r] of [[-0.006, 0.02], [0.022, 0.014], [0.044, 0.0085]] as const) brass.push({ at: move(0, top + y, 0.012), half: [r, r, r], mesh: "ball" });
    brass.push({ at: move(0, top + 0.064, 0.012), half: [0.003, 0.016, 0.003], mesh: "ball" });
    return { slabs, brass, leaves, doors, papers };
  }

  // ---------------------------------------------------------------- painting
  /** `bare`: only the box, without the table it stands on, for hanging it on a wall. */
  paint(p: Pose, w: number, h: number, bare = false) {
    if (this.lost || !this.boards.size) return;
    const gl = this.gl;
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.sizes(w, h);
    const to = this.to!;
    const { slabs, brass, leaves, doors, papers } = this.slabs(p);
    const see = mul(seeing(p.tall, w / h, 0.05, 14), lookFrom(p.eye, p.to));

    // ---- the shadows, when something has moved
    const key = [p.doors, p.folds, p.jali, p.drawer].map((v) => v.toFixed(4)).join();
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    if (key !== this.shadowsWere) {
      this.shadowsWere = key;
      const s = this.shade.on();
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 3);
      for (const sun of this.suns) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, sun.fb);
        gl.viewport(0, 0, this.fine.shadow, this.fine.shadow);
        gl.clear(gl.DEPTH_BUFFER_BIT);
        s.m("uSee", sun.see);
        s.i("uColour", 0);
        for (const b of slabs) {
          s.i("uCut", b.cut ? 1 : 0);
          this.tex(0, b.cut ? this.boards.get(b.front!)!.colour : this.white);
          this.slab(s, b, b.cut ? [0] : [2]);
        }
        s.i("uCut", 0);
        for (const b of brass) this.solid(s, b);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, to.ms);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    const s = this.wood.on();
    s.m("uSee", see);
    s.v3("uEye", p.eye);
    s.v3("uSunTo[0]", this.suns.flatMap((l) => l.to));
    s.v3("uSun[0]", this.suns.flatMap((l) => l.light));
    gl.uniformMatrix4fv(s.at("uSunSee[0]"), false, new Float32Array(this.suns.flatMap((l) => [...l.see])));
    gl.uniformMatrix4fv(s.at("uLeaf[0]"), false, new Float32Array(leaves.flatMap((m) => [...m])));
    gl.uniformMatrix4fv(s.at("uDoor[0]"), false, new Float32Array(doors.flatMap((m) => [...m])));
    s.v3("uLamp", LAMP);
    s.v3("uLampLight", this.lamp);
    s.v3("uAir[0]", this.air.flat());
    s.f("uOpen", p.jali);
    s.f("uFlash", p.flash);
    ["uColour", "uStuff", "uColourBack", "uStuffBack"].forEach((n, i) => s.i(n, i));
    gl.uniform1iv(s.at("uSunNear[0]"), [4, 5]);
    s.i("uJali", 6);
    gl.uniform1iv(s.at("uPeople[0]"), [7, 8]);
    gl.uniform1iv(s.at("uStill[0]"), [9, 10]);
    this.suns.forEach((l, i) => this.tex(4 + i, l.tex));
    this.tex(6, this.boards.get("jali")!.colour);
    const cells: number[] = [];
    (["a", "b"] as const).forEach((who, i) => {
      this.tex(7 + i, this.pics.get(`stir-${who}`) ?? this.white);
      this.tex(9 + i, this.pics.get(`still-${who}`) ?? this.white);
      const f = this.figures[who]?.stir;
      const n = f ? Math.min(f.n - 1, Math.max(0, Math.floor(p.frame))) : 0;
      cells.push(...(f ? [(n % f.across) / f.across, Math.floor(n / f.across) / f.down, 1 / f.across, 1 / f.down] : [0, 0, 1, 1]));
    });
    s.v4("uCell[0]", cells);
    s.v2("uStir", (["a", "b"] as const).map((who) => (this.figures[who]?.stir ? p.stir : 0)));
    s.v4("uPlace[0]", [...this.seat("a"), ...this.seat("b")]);

    // ---- the table it stands on
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    s.i("uKind", 1);
    s.i("uCut", 0);
    s.f("uInside", 0);
    if (!bare) this.slab(s, { at: frame([1, 0, 0], [0, 0, -1], [0, 1, 0], [0, -0.041, 0.2]), half: [3.2, 2.6, 0.0005] }, [2]);
    gl.disable(gl.BLEND);

    // ---- the boards (the nearest first: what is behind them need not be painted at all)
    s.i("uKind", 0);
    const off = (b: Slab) => Math.hypot(b.at[12]! - p.eye[0], b.at[13]! - p.eye[1], b.at[14]! - p.eye[2]);
    const boards = slabs.map((b, i) => ({ b, far: off(b), seed: 1 + ((i * 7.31) % 37) })).sort((p, q) => p.far - q.far);
    for (const { b, seed } of boards) {
      if (b.cut) continue;
      s.f("uSeed", seed);
      this.face(s, b);
      this.slab(s, b, [2]);
    }
    s.i("uKind", 2);
    for (const b of brass) this.solid(s, b);
    s.i("uKind", 5);
    for (const b of papers) this.slab(s, b, [2]);

    // ---- the innermost place: the room, the two of them, and the table before them, each on a card of its own
    if (this.pics.has("wall")) {
      gl.enable(gl.BLEND);
      const mid = (NICHE.y0 + NICHE.y1) / 2;
      const tall = (NICHE.y1 - NICHE.y0) / 2;
      const layer = (z: number, pic: string | null, kind: number, cut: boolean, who = 0) => {
        s.i("uKind", kind);
        s.i("uCut", cut ? 1 : 0);
        s.i("uWho", who);
        s.f("uInside", 1);
        this.tex(0, pic ? this.pics.get(pic)! : this.white);
        this.slab(s, { at: move(0, mid, z), half: [NICHE.half, tall, 0.0001] }, [0]);
      };
      layer(-0.3, "wall", 3, false);
      if (this.figures.a) layer(-0.17, null, 4, false, 0);
      if (this.figures.b) layer(-0.14, null, 4, false, 1);
      layer(-0.062, "front", 3, true);
      gl.disable(gl.BLEND);
    }

    // ---- what is cut through: many thin slices make it as thick as it is
    gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.ONE, gl.ZERO, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    s.i("uKind", 0);
    for (const { b } of boards) {
      if (!b.cut) continue;
      s.f("uSeed", 5.5);
      this.face(s, b);
      const n = b.front === "jali" ? 7 : b.front === "arch" ? 21 : 11;
      const front = turn(back(b.at), p.eye, 1)[2]! > 0 ? 1 : -1;
      this.slab(s, b, Array.from({ length: n }, (_, i) => front * (1 - (2 * i) / (n - 1))));
    }
    gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE);
    gl.disable(gl.BLEND);

    // ---- to one picture, its glow, and the page
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, to.ms);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, to.pic.fb);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.disable(gl.DEPTH_TEST);
    gl.bindVertexArray(this.plane);
    const d = this.down.on();
    d.i("uFrom", 0);
    let from = to.pic;
    to.glow.forEach((t, i) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
      gl.viewport(0, 0, t.w, t.h);
      this.tex(0, from.tex);
      d.v2("uPx", [1 / from.w, 1 / from.h]);
      d.f("uFirst", i ? 0 : 1);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      from = t;
    });
    const u = this.up.on();
    u.i("uFrom", 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = to.glow.length - 1; i > 0; i--) {
      const [small, large] = [to.glow[i]!, to.glow[i - 1]!];
      gl.bindFramebuffer(gl.FRAMEBUFFER, large.fb);
      gl.viewport(0, 0, large.w, large.h);
      this.tex(0, small.tex);
      u.v2("uPx", [1 / small.w, 1 / small.h]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    const l = this.last.on();
    l.i("uPic", 0);
    l.i("uGlow", 1);
    l.f("uFade", p.fade);
    l.f("uFlash", p.flash);
    this.tex(0, to.pic.tex);
    this.tex(1, to.glow[0]!.tex);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private face(s: Prog, b: Slab) {
    const front = b.front ? this.boards.get(b.front)! : null;
    const behind = b.back ? this.boards.get(b.back)! : null;
    s.i("uCut", b.cut ? 1 : 0);
    s.f("uInside", b.inside ?? 0);
    s.i("uBare", (front ? 0 : 1) + (behind ? 0 : 2));
    this.tex(0, front?.colour ?? this.white);
    this.tex(1, front?.stuff ?? this.white);
    this.tex(2, behind?.colour ?? this.white);
    this.tex(3, behind?.stuff ?? this.white);
  }
  private slab(s: Prog, b: Slab, slices: number[]) {
    const gl = this.gl;
    s.m("uAt", b.at);
    s.v3("uHalf", b.half);
    const whole = slices[0] === 2;
    const m = this.meshes.get(whole ? "box" : "card")!;
    gl.bindVertexArray(m.vao);
    for (const z of slices) {
      s.f("uSlice", z);
      gl.drawArrays(gl.TRIANGLES, 0, m.n);
    }
  }
  private solid(s: Prog, b: Brass) {
    const gl = this.gl;
    const m = this.meshes.get(b.mesh)!;
    s.m("uAt", b.at);
    s.v3("uHalf", b.half);
    s.f("uSlice", 2);
    s.f("uInside", 0);
    gl.bindVertexArray(m.vao);
    gl.drawArrays(gl.TRIANGLES, 0, m.n);
  }

  /** What is under a place on the page (from -1 to 1 each way, up is up). */
  hit(p: Pose, x: number, y: number, aspect: number): "a" | "b" | "jali" | "drawer" | "them" | "box" | null {
    const m = lookFrom(p.eye, p.to);
    const inv = back(m);
    const way = unit([0, 1, 2].map((i) => inv[i]! * x * (p.tall / 2) * aspect + inv[4 + i]! * y * (p.tall / 2) - inv[8 + i]!) as V3);
    let best: { t: number; name: string } | null = null;
    const { slabs } = this.slabs(p);
    for (const s of slabs) {
      const own = back(s.at);
      const o = turn(own, p.eye, 1);
      const d = turn(own, way, 0);
      let [near, far] = [0, Infinity];
      for (let i = 0; i < 3; i++) {
        const [a, b] = [(-s.half[i]! - o[i]!) / d[i]!, (s.half[i]! - o[i]!) / d[i]!];
        near = Math.max(near, Math.min(a, b));
        far = Math.min(far, Math.max(a, b));
      }
      if (near > far || (best && best.t < near)) continue;
      if (s.front === "arch") {
        const px = p.eye[0] + way[0] * near;
        const py = p.eye[1] + way[1] * near;
        if (Math.abs(px) < 0.53 && py < 1.1) continue;
      }
      best = { t: near, name: s.name ?? "box" };
    }
    if (best?.name !== "box") return (best?.name as any) ?? null;
    const t = (0 - p.eye[2]) / way[2];
    const [px, py] = [p.eye[0] + way[0] * t, p.eye[1] + way[1] * t];
    return p.jali > 0.5 && Math.abs(px) < 0.54 && py > NICHE.y0 && py < 1.2 ? "them" : "box";
  }

  // ---------------------------------------------------------------- the chip
  private tex(unit_: number, t: WebGLTexture) {
    this.gl.activeTexture(this.gl.TEXTURE0 + unit_);
    this.gl.bindTexture(this.gl.TEXTURE_2D, t);
  }
  private texture(pic: TexImageSource | null, w: number, h: number, smaller = false) {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE15);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (pic) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pic);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(w * h * 4).fill(255));
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    if (smaller) {
      gl.generateMipmap(gl.TEXTURE_2D);
      const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    }
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, smaller ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  private depth(size: number) {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, size, size, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, tex, 0);
    gl.drawBuffers([gl.NONE]);
    return { tex, fb };
  }
  private sizes(w: number, h: number) {
    if (this.to?.w === w && this.to.h === h) return;
    const gl = this.gl;
    if (this.to) {
      gl.deleteFramebuffer(this.to.ms);
      gl.deleteRenderbuffer(this.to.msColour);
      gl.deleteRenderbuffer(this.to.msDepth);
      for (const t of [this.to.pic, ...this.to.glow]) {
        gl.deleteFramebuffer(t.fb);
        gl.deleteTexture(t.tex);
      }
    }
    const ms = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, ms);
    const buffer = (kind: number, where: number) => {
      const r = gl.createRenderbuffer()!;
      gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, Math.min(this.fine.samples, gl.getParameter(gl.MAX_SAMPLES)), kind, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, where, gl.RENDERBUFFER, r);
      return r;
    };
    const msColour = buffer(gl.RGBA16F, gl.COLOR_ATTACHMENT0);
    const msDepth = buffer(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    const target = (tw: number, th: number): Tgt => {
      const tex = gl.createTexture()!;
      gl.activeTexture(gl.TEXTURE15);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, tw, th, 0, gl.RGBA, gl.HALF_FLOAT, null);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer()!;
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
      return { tex, fb, w: tw, h: th };
    };
    const glow: Tgt[] = [];
    for (let i = 1, [gw, gh] = [w >> 1, h >> 1]; i <= 6 && Math.min(gw, gh) > 6; i++, gw >>= 1, gh >>= 1) glow.push(target(gw, gh));
    this.to = { w, h, ms, msColour, msDepth, pic: target(w, h), glow };
  }
  private mesh(v: number[]) {
    const gl = this.gl;
    const vao = gl.createVertexArray()!;
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    for (const i of [0, 1]) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, 3, gl.FLOAT, false, 24, i * 12);
    }
    return { vao, n: v.length / 6 };
  }
  destroy() {
    this.lost = true;
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
interface Tgt {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

const turn = (m: M4, v: V3, w: number): V3 => [0, 1, 2].map((i) => m[i]! * v[0] + m[4 + i]! * v[1] + m[8 + i]! * v[2] + m[12 + i]! * w) as V3;

// ---------------------------------------------------------------- shapes, as places and ways out
function box(): number[] {
  const v: number[] = [];
  for (let axis = 0; axis < 3; axis++)
    for (const s of [-1, 1]) {
      const n = [0, 0, 0];
      n[axis] = s;
      const [a, b] = [(axis + 1) % 3, (axis + 2) % 3];
      for (const [p, q] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) {
        const at = [0, 0, 0];
        at[axis] = s;
        at[a] = p;
        at[b] = q;
        v.push(...at, ...n);
      }
    }
  return v;
}
/** One slice, seen from both sides. */
const card = () => [1, -1].flatMap((n) => ([[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const).flatMap(([x, y]) => [x, y, 0, 0, 0, n]));
function sheet(across: number, down: number, at: (u: number, v: number) => [V3, V3]): number[] {
  const out: number[] = [];
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++)
      for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const) {
        const [p, n] = at((i + a) / across, (j + b) / down);
        out.push(...p, ...n);
      }
  return out;
}
const ball = (a: number, d: number) =>
  sheet(a, d, (u, v) => {
    const [t, f] = [u * Math.PI * 2, v * Math.PI];
    const p: V3 = [Math.sin(f) * Math.cos(t), Math.cos(f), Math.sin(f) * Math.sin(t)];
    return [p, p];
  });
const rod = (a: number) => [
  ...sheet(a, 1, (u, v) => {
    const t = u * Math.PI * 2;
    return [[Math.cos(t), 1 - v * 2, Math.sin(t)], [Math.cos(t), 0, Math.sin(t)]];
  }),
  ...sheet(a, 1, (u, v) => {
    const t = u * Math.PI * 2;
    return [[Math.cos(t) * v, 1, Math.sin(t) * v], [0, 1, 0]];
  }),
];
const ring = (a: number, d: number) =>
  sheet(a, d, (u, v) => {
    const [t, f] = [u * Math.PI * 2, v * Math.PI * 2];
    const r = 0.14;
    const n: V3 = [Math.cos(t) * Math.cos(f), Math.sin(t) * Math.cos(f), Math.sin(f)];
    return [[Math.cos(t) * (1 - r) + n[0] * r, Math.sin(t) * (1 - r) + n[1] * r, n[2] * r], n];
  });

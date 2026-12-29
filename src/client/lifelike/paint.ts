// Paints the lifelike room. The room was rendered once for each of its lights (gl/room.ts mixes them), and the furniture
// is real shapes that stand in that light (pieces/draw.ts). This is what puts the two together, and does each part of the
// work only when something it depends on has changed.
import { AS_MADE } from "../../shared/finishes";
import { EYE_D, EYE_Y, EYE_Z, TABLE_Z, UNITS, VIEW } from "../../shared/camera";
import { modelOf, modelsOf, type PieceProps } from "../../shared/pieces";
import { Smooth, target, type GL, type Target } from "./gl/chip";
import { around, lampShares, mixed, onFlat, onLobes, WAYS, weights } from "./gl/probe";
import { Room, type Seeing, type Suns, type Wall } from "./gl/room";
import { ends, Furniture, type Placed } from "./pieces/draw";
import { ALL, DIST } from "./gl/light";
import { Blanket, LOOKS, SPLIT, type Round } from "./throw/draw";
import { eyeAt, matrix, pieceAt, seenBox, seenRound, standing, type Standee, type V3 } from "./pieces/place";
import { LIGHT_NAMES, type Averages, type LightName, type Mood, type RGB } from "./scene";
import type { Deck } from "../music/deck";

/** A piece of furniture as the room says it is, and how it is being held. */
export interface Out {
  id: string;
  props: PieceProps;
  /** held up over its place, in metres */
  lift: number;
  /** its colour against the grey it was made in */
  worn: RGB;
}

type Box = { x: number; y: number; w: number; h: number } | null;
export interface Frame {
  /** room units at the top left of the screen, and screen pixels to a room unit */
  left: number;
  top: number;
  zoom: number;
  shift: RGB;
  mood: Mood;
  /** seconds, for a flame; and for the leaves before the sun, which are not painted as often */
  time: number;
  breeze: number;
  /** the room's own colours, against the ones it was made in */
  look: { paint: RGB; cloth: RGB; wood: RGB };
  pieces: Out[];
  deck: Deck;
  /** where its arm has got to: 0 at rest, 1 at the edge of the record, 2 at its label; and how far it is lifted, 0 to 1 */
  arm: { arm: number; up: number };
  film: Box;
  filmGlow: RGB;
  faces: { a: Box; b: Box };
  moved: Partial<Record<LightName, [number, number]>>;
  /** the blanket, however it lies: where each point of it is, how much of the room each sees past other things, and its size */
  cloth: { id: string; at: Float32Array; open: Float32Array | null; size: number; still: boolean; mesh: Standee["meshes"][number] } | null;
  /** what is between the room and the furniture on the table: things on the wall (room units), or true for people, anywhere */
  between: true | { x: number; y: number; w: number; h: number }[];
}

/** What light falls on a piece from each light of the room, until it is moved. */
interface Stood {
  key: string;
  left: Float32Array;
  right: Float32Array;
}

/** What two parts of the screen have in common. */
function both(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const [x, y] = [Math.max(a.x, b.x), Math.max(a.y, b.y)];
  const [w, h] = [Math.min(a.x + a.w, b.x + b.w) - x, Math.min(a.y + a.h, b.y + b.h) - y];
  return w > 0 && h > 0 ? { x, y, w, h } : null;
}
const plus = (a: RGB, b: RGB, k = 1): RGB => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const times = (a: RGB, b: RGB): RGB => [a[0] * b[0], a[1] * b[1], a[2] * b[2]];
const brightest = (c: RGB) => Math.max(...c);
const short = (v: unknown) => JSON.stringify(v, (_, x) => (typeof x === "number" ? Math.round(x * 5000) / 5000 : x));

export class Painter {
  averages: Averages | null = null;
  lost = false;
  /** what is out right now, for finding out what is under a finger */
  standees: Standee[] = [];
  /** how many times each part of the work was done, for the tests */
  readonly done = { paints: 0, patches: 0, mixes: 0, shadows: 0, skies: 0 };
  onReady: () => void = () => {};
  private gl: GL;
  private room: Room;
  private things!: Furniture;
  private blanket!: Blanket;
  private smooth!: Smooth;
  /** What stands on the table, upside down; how high above it each part of that is; and all of it as the wood shows it. */
  private mirror: { to: Target; high: Target; seen: Target; depth: WebGLRenderbuffer; was: string } | null = null;
  /** the light on the wall as a small picture, and how often it has been another */
  readonly light = { n: 0, pic: Object.assign(document.createElement("canvas"), { width: LIGHT.w, height: LIGHT.h }), key: "" };
  private toLight = this.light.pic.getContext("2d")!;
  /** how long the chip took for the last few frames, in milliseconds, and the one being timed */
  private took: number[] = [];
  private timed: { fence: WebGLSync; at: number } | null = null;
  private stood = new Map<string, Stood>();
  private weigh = new Map<string, Float32Array>();
  private flat = new Map<string, number[]>();
  private was = { mix: "", pieces: "", sun: "", behind: "" };
  private changes = 0;
  /** everything the last picture was made of, but for what turns or burns in it */
  private painted = "";
  /** how the blanket lay in the last picture, and what of the screen it took up */
  private clothWas: { n: number; box: Box } = { n: -1, box: null };
  private frontWas: { x: number; y: number; w: number; h: number } | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: "high-performance", preserveDrawingBuffer: true });
    // (what was painted stays there, so that only a patch of it need be painted again)
    // (light has to be kept in more steps than a screen has)
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) throw new Error("no webgl2");
    this.gl = gl;
    this.room = new Room(gl);
    // (whoever started this gives up on it then, and starts another: see Backdrop.tsx)
    canvas.addEventListener("webglcontextlost", () => (this.lost = true));
  }

  /** Fetch the pictures of the room and get ready to paint. `fine` picks the sharper surfaces. */
  async load(base: string, version: string, fine: boolean) {
    const gl = this.gl;
    // one triangle over everything, and then a square of two
    const plane = gl.createVertexArray()!;
    gl.bindVertexArray(plane);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3, -1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.things = new Furniture(gl, plane, (kind) => `${base}/pieces/${kind}.piece?v=${version}`);
    this.things.onReady = () => this.onReady();
    this.blanket = new Blanket(gl, plane, fine, ALL, DIST);
    await this.room.load(base, version, fine);
    if (this.lost) return;
    this.things.check();
    this.smooth = new Smooth(gl);
    this.averages = Object.fromEntries(LIGHT_NAMES.map((n) => [n, this.room.head.lights[n]!])) as unknown as Averages;
  }

  /** Give everything on the graphics chip back at once, rather than some time later. */
  letGo() {
    this.lost = true;
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }

  get ready() {
    return !!this.averages && !this.lost;
  }

  /** Have these kinds ready before the room is shown. */
  bring(kinds: string[]) {
    return Promise.all(kinds.map((k) => this.things.want(k)));
  }
  shapeOf(kind: string) {
    return this.things?.shapes.get(kind)?.head ?? null;
  }

  /** Whether it has a flame, which never keeps still. */
  burns(kind: string) {
    return !!this.things?.burns(kind);
  }
  /** All of its shape, for what falls on it. */
  solidOf(kind: string) {
    const s = this.things?.shapes.get(kind);
    if (!s) return void this.things?.want(kind), null;
    return s;
  }
  footOf(kind: string) {
    return this.things?.shapes.get(kind)?.foot ?? null;
  }

  sky(side: "a" | "b", picture: HTMLCanvasElement) {
    if (!this.ready) return;
    this.room.show(side === "a" ? "skyA" : "skyB", picture);
    // (a cloud has moved on. The light in here is still the light that comes from that hour)
    this.done.skies++;
  }
  name(picture: HTMLCanvasElement) {
    if (!this.ready) return;
    this.room.show("name", picture);
    this.painted = "";
  }
  /** Where along the wall the lamps on the string are, in room units. */
  lamps(xs: number[]) {
    this.room.string(xs);
    this.changes++;
  }

  /** The piece under a point of the room, if any. */
  at(x: number, y: number, shift: { x: number; y: number; z: number }, slack: number): string | null {
    return pieceAt(eyeAt(shift), x, y, this.standees, slack);
  }

  // ---------------------------------------------------------------- the light on each piece
  private place(o: Out, f: Frame): Placed | null {
    let kind = modelOf(o.props);
    if (!this.things.shapes.has(kind)) {
      void this.things.want(kind);
      // (one that is given to the other person stays as it was until theirs has come)
      kind = modelsOf(o.props.kind).find((k) => this.things.shapes.has(k)) ?? kind;
    }
    const shape = this.things.shapes.get(kind);
    if (!shape) return null;
    const { head } = shape;
    const stand = standing(o.props, o.id, o.lift);
    const placed: Placed = { id: o.id, kind, on: o.props.on, stand, lift: o.lift, worn: o.worn, lit: !!o.props.lit, from: new Float32Array(72), below: [0, 0, 0] };
    const key = short([kind, stand]);
    let s = this.stood.get(o.id);
    if (s?.key !== key) {
      const turn = short([kind, stand.x, stand.y]);
      let w = this.weigh.get(turn);
      // (a piece that is being turned stands every way in between for a moment)
      if (this.weigh.size > 64) this.weigh.clear();
      if (!w) this.weigh.set(turn, (w = weights(head.lobes, head.sharp, stand)));
      const p = this.room.probes;
      const [a, b] = ends(placed, head);
      const [out, up] = [-stand.at[1] + (o.props.on === "wall" ? 0.07 : 0), stand.at[2] + ((head.low[2] + head.high[2]) / 2) * stand.size];
      const end = (u: number) => onLobes(around(p, o.props.on, u, out, up), p.lights, w);
      this.stood.set(o.id, (s = { key, left: end(a * 0.8 + b * 0.2), right: end(a * 0.2 + b * 0.8) }));
    }
    const lights = this.strengths(f);
    mixed(s.left, lights, placed.from, 0);
    mixed(s.right, lights, placed.from, 36);
    placed.below = this.under(placed, f);
    return placed;
  }

  private strong: { of: Frame | null; v: RGB[] } = { of: null, v: [] };
  /** How strong each light is that pieces were asked about: the room's own, and then a lamp in each of a few places. */
  private strengths(f: Frame): RGB[] {
    if (this.strong.of === f) return this.strong.v;
    const v = LIGHT_NAMES.map((n) => (n === "string" ? (f.mood.lights[n].map((x) => x * this.room.stringShare) as RGB) : f.mood.lights[n]));
    const lamps = Array.from({ length: this.room.head.bounce.many }, () => [0, 0, 0] as RGB);
    for (const o of f.pieces) {
      const head = this.things.shapes.get(modelOf(o.props))?.head;
      if (!o.props.lit || !head?.sends) continue;
      const k = much(head.sends);
      lampShares(this.room.head.bounce.at, o.props.on, o.props.u, o.props.v).forEach((s, i) => (lamps[i] = plus(lamps[i]!, f.mood.lamp, s * k)));
    }
    this.strong = { of: f, v: [...v, ...lamps] };
    return this.strong.v;
  }

  /** What comes back up from what it stands on: the light that falls there, in the colour of it. */
  private under(o: Placed, f: Frame): RGB {
    const { head } = this.things.shapes.get(o.kind)!;
    const open = this.open(o.kind);
    let light: RGB = [0, 0, 0];
    for (let k = 0; k < 12; k++) light = plus(light, [0, 1, 2].map((c) => (o.from[k * 3 + c]! + o.from[36 + k * 3 + c]!) / 2) as RGB, open[k]);
    if (o.on === "table") {
      const at = o.stand.at;
      for (const q of f.pieces) {
        const lamp = this.things.shapes.get(modelOf(q.props))?.head;
        if (!q.props.lit || q.id === o.id || !lamp?.sends || !lamp.bulb) continue;
        const s = standing(q.props, q.id);
        const d = [at[0] - s.at[0] - lamp.bulb[0] * s.size, at[1] - s.at[1] - lamp.bulb[1] * s.size, TABLE_Z - s.at[2] - lamp.bulb[2] * s.size];
        const far = Math.hypot(...d);
        const angle = Math.acos(Math.min(1, Math.max(-1, -d[2]! / far))) / Math.PI;
        light = plus(light, f.mood.lamp, ((lamp.sends[Math.round(angle * 128)] ?? 0) / (far * far)) * Math.max(0, -d[2]! / far));
      }
    }
    void head;
    const made = o.on === "table" ? AS_MADE.wood : o.on === "sofa" ? AS_MADE.cloth : AS_MADE.paint;
    const now = o.on === "table" ? f.look.wood : o.on === "sofa" ? f.look.cloth : f.look.paint;
    return times(light, times(made, now));
  }

  /** The light round the blanket: at its left and its right, by the sofa and over the table. */
  private round(f: Frame): Round {
    const { low, high } = this.blanket;
    const [x0, x1] = [low[0] * 0.8 + high[0] * 0.2, low[0] * 0.2 + high[0] * 0.8];
    const lights = this.strengths(f);
    const from = new Float32Array(LOOKS.length * 12);
    const w = (this.ways ??= Float32Array.from(LOOKS.flatMap((l) => {
      const e = WAYS.map(({ d, much }) => Math.exp(9 * (d[0] * l[0] + d[1] * l[1] + d[2] * l[2] - 1)) * much);
      const all = e.reduce((a, b) => a + b, 0);
      return e.map((v) => v / all);
    })));
    const p = this.room.probes;
    [["sofa", x0], ["sofa", x1], ["table", x0], ["table", x1]].forEach(([on, x], i) => {
      const [out, up] = on === "sofa" ? [0.3, 0.86] : [Math.max(0.6, Math.min(1.2, -(low[1] + high[1]) / 2)), 0.84];
      const key = `${on} ${Math.round((x as number) * 20)} ${Math.round(out * 20)}`;
      let there = this.about.get(key);
      if (this.about.size > 40) this.about.clear();
      if (!there) this.about.set(key, (there = onLobes(around(p, on as string, x as number, out, up), p.lights, w)));
      mixed(there, lights, from, i * LOOKS.length * 3);
    });
    return { from, spots: [x0, x1, 0.36, 0.66] };
  }
  private ways: Float32Array | null = null;
  private about = new Map<string, Float32Array>();

  private open(kind: string) {
    let o = this.flat.get(kind);
    if (!o) {
      const { head } = this.things.shapes.get(kind)!;
      this.flat.set(kind, (o = onFlat(head.lobes, head.sharp)));
    }
    return o;
  }

  // ---------------------------------------------------------------- the eye
  /** From places in the room to a picture of this part of the screen (pixels). */
  private sees(f: Frame, sharp: number, x: number, y: number, w: number, h: number): Float32Array {
    const e = eyeAt({ x: f.shift[0], y: f.shift[1], z: f.shift[2] });
    const d = -e[1];
    const px = f.zoom * sharp;
    // a place is seen where the line to it from the eye meets the wall
    const [sx, sy] = [(2 * UNITS * px) / w, (2 * UNITS * px) / h];
    const cx = ((800 + e[0] * UNITS - f.left) * px - x) * (2 / w) - 1;
    const cy = 1 - ((EYE_Y + (EYE_Z - e[2]) * UNITS - f.top) * px - y) * (2 / h);
    const [n, r] = [0.25, 3.2];
    const z = (r + n) / (r - n);
    // across, up and depth, each over how far off it is
    return new Float32Array([sx * d, 0, 0, 0, cx, cy, z, 1, 0, sy * d, 0, 0, -e[0] * sx * d - e[1] * cx, -e[2] * sy * d - e[1] * cy, -e[1] * z - (2 * r * n) / (r - n), -e[1]]);
  }

  // ---------------------------------------------------------------- painting
  /**
   * Paint the room. `w` and `h` are the screen in CSS pixels; `sharp` is how many real pixels each gets. When all that is
   * different is a record that has turned or a flame that moved, only the patch it is in is painted; and when nothing is,
   * nothing.
   */
  paint(f: Frame, w: number, h: number, sharp: number, front: HTMLCanvasElement | null) {
    if (!this.ready) return;
    const gl = this.gl;
    const room = this.room;
    const cw = Math.round(w * sharp);
    const ch = Math.round(h * sharp);
    if (this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
    }
    const placed = f.pieces.map((o) => this.place(o, f)).filter((o) => !!o);
    const ids = new Set(f.pieces.map((o) => o.id));
    for (const id of this.stood.keys()) if (!ids.has(id)) this.stood.delete(id);
    for (const o of placed) if (o.kind === "record-player" || o.kind === "record-sleeve") o.deck = { angle: f.deck.angle, ...f.arm, cover: !!f.deck.cover };
    this.standees = placed.map((o) => {
      const shape = this.things.shapes.get(o.kind)!;
      return { id: o.id, stand: o.stand, ...shape, ...(o.deck?.cover ? null : shape.bare) };
    });
    const cloth = this.blanket;
    cloth.lies(f.cloth?.at ?? null, f.cloth?.open ?? null, f.cloth?.size ?? 1, f.cloth?.still ?? true, f.between === true ? 450 : 70);
    this.things.also = f.cloth ? cloth : null;
    if (f.cloth) this.standees.push({ id: f.cloth.id, stand: { x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], size: 1, at: [0, 0, 0] }, head: cloth, meshes: [f.cloth.mesh], rim: rimOfCloth(f.cloth.at) });
    if (f.deck.cover) this.things.setCover(f.deck.cover, f.deck.coverId);

    const eye = eyeAt({ x: f.shift[0], y: f.shift[1], z: f.shift[2] });
    // (a needle creeping along its groove is only news for the patch the record turns in, until its shadow has moved too)
    const arm = f.arm.up ? [Math.round(f.arm.arm * 200), Math.round(f.arm.up * 20)] : [Math.round(f.arm.arm * 60)];
    const meets = !!f.cloth && f.between !== true && -cloth.low[1] > 0.5 && f.between.some((b) => this.meetCloth(b, f.cloth!.at, eye));
    const all = short([cw, ch, f.left, f.top, f.zoom, f.shift, f.mood, f.look, f.breeze, arm, f.deck.cover && f.deck.coverId, f.film, f.filmGlow, f.faces, f.moved, f.between, meets, cloth.lit, f.pieces, placed.length, this.changes, this.done.skies, !!front]);
    let patch: Box | undefined = all === this.painted ? this.restless(placed, f, eye, sharp, cw, ch) : undefined;
    // (while the blanket falls, only where it is and where it just was: the light round it follows a little later)
    const drawn = f.cloth ? this.coversCloth(f.cloth.at, f, eye, sharp, cw, ch) : null;
    if (patch !== undefined && cloth.n !== this.clothWas.n) patch = around2(patch, around2(drawn, this.clothWas.box));
    this.clothWas = { n: cloth.n, box: drawn };
    if (patch === null) return;
    this.painted = all;
    this.done[patch ? "patches" : "paints"]++;
    /** From here on only the patch of the screen is painted on; or again anywhere, as on every other picture. */
    const within = (on: boolean) => {
      if (!patch) return;
      if (on) gl.enable(gl.SCISSOR_TEST);
      else gl.disable(gl.SCISSOR_TEST);
      gl.scissor(patch.x, ch - patch.y - patch.h, patch.w, patch.h);
    };

    const suns: Suns = { a: f.mood.sunA, b: f.mood.sunB, time: f.breeze };
    const see: Seeing = { w: cw, h: ch, left: f.left, top: f.top, perPixel: 1 / (f.zoom * sharp), shift: f.shift, exposure: f.mood.exposure, detail: Math.max(0, Math.min(1, (f.zoom - 0.5) / 0.6)) };
    const wall: Wall = {
      ...f.look,
      film: f.film,
      filmGlow: f.filmGlow,
      faces: f.faces,
      faceLight: { a: glass(f.mood.lights.faceA), b: glass(f.mood.lights.faceB) },
    };

    // ---- the light, when it is another
    gl.disable(gl.BLEND);
    const stands = short([placed.map((o) => [o.id, o.kind, o.stand, o.lit]), cloth.lit]);
    const pieces = stands + (placed.some((o) => o.deck) ? short([arm, !!f.deck.cover]) : "");
    if (pieces !== this.was.pieces) this.things.lampShadows(placed, f.mood.lamp, 512);
    for (const l of this.things.lamps) l.light = f.mood.lamp;
    // (the arm of the record player is only seen in the shadows)
    const mix = short([f.mood.lights, f.mood.lamp, f.moved, this.changes, f.look.wood]) + (this.things.lamps.length ? pieces : stands);
    if (mix !== this.was.mix) {
      this.done.mixes++;
      room.mix(f.mood, f.moved);
      const hung = placed.filter((o) => o.on === "wall");
      for (const o of placed) if (o.on !== "wall") this.shade(o);
      if (f.cloth) {
        const round = this.round(f);
        cloth.light(round);
        const [t, { low, high }, more] = [room.head.top as number[], cloth, 0.4];
        const across = (x: number) => (x - t[0]!) / (t[1]! - t[0]!);
        const deep = (y: number) => (t[3]! - y) / (t[3]! - t[2]!);
        cloth.shade(room.tableLit, t, round, [across(low[0] - more), deep(high[1] + more), across(high[0] + more), deep(low[1] - more)], () => {});
        cloth.shade(room.wallLit, null, round, [0, 0, 1, 1], room.tellWall);
      }
      room.paperApart(Math.max(0, ...hung.map((o) => this.reaches(o))));
      for (const o of hung) this.shade(o);
      if (this.things.lamps.length) {
        const shares = new Float32Array(39);
        this.strengths(f).slice(LIGHT_NAMES.length).forEach((c, i) => shares.set(c, i * 3));
        room.lampsOn(this.things.tellLamps, shares);
      }
    }
    const sun = short([f.mood.sunA.dir, f.mood.sunB.dir, brightest(f.mood.sunA.light) > 0.004, brightest(f.mood.sunB.light) > 0.004]) + pieces;
    if (sun !== this.was.sun) {
      this.done.shadows++;
      const any = this.things.sunShadows(placed, [f.mood.sunA.dir, f.mood.sunB.dir], [brightest(f.mood.sunA.light) > 0.004, brightest(f.mood.sunB.light) > 0.004], 2048);
      room.sunsPast(any ? this.things.tellSuns : null);
    }
    const light = mix + sun + short([wall, f.mood.exposure]);
    const behind = light + this.done.skies;
    if (behind !== this.was.behind) room.wall({ ...see, shift: [0, 0, 0] }, suns, wall, true);
    this.was = { mix, pieces, sun, behind };
    if (!patch) this.lightWall(f, wall, light + (brightest(suns.a.light) > 0.004 || brightest(suns.b.light) > 0.004 ? short(f.breeze) : ""));

    // ---- the furniture
    const draw = (all: Placed[], x: number, y: number, dw: number, dh: number, flip = 0) =>
      this.things.draw(all, {
        sees: this.sees(f, (sharp * (flip ? this.mirror!.to.w : cw)) / cw, x, y, dw, dh),
        eye,
        exposure: f.mood.exposure,
        round: room.round.tex,
        middle: room.head.middle,
        paint: f.look.paint,
        wood: f.look.wood,
        suns: (p) => void room.suns(p, suns),
        flip,
        time: f.time,
        glow: f.mood.lamp,
      });
    const onTable = placed.filter((o) => o.on === "table");
    const back = placed.filter((o) => o.on !== "table");
    /** The blanket, between so far and so far out from the wall: whatever is in front of it there is in front of it here. */
    const drape = (x: number, y: number, dw: number, dh: number, from: number, to: number, flip = 0) =>
      cloth.draw({ sees: this.sees(f, (sharp * (flip ? this.mirror!.to.w : cw)) / cw, x, y, dw, dh), eye, exposure: f.mood.exposure, flip, suns: (p) => void room.suns(p, suns), tellSuns: this.things.tellSuns, tellLamps: this.things.tellLamps }, from, to);
    /** What is in front of the table's far edge, and the blanket with it. */
    const inFront = (b: { x: number; y: number; w: number; h: number }, pieces: Placed[], from: number, to: number) => {
      const sees = f.cloth ? this.sees(f, sharp, b.x, b.y, b.w, b.h) : null;
      if (sees) {
        cloth.behindThings(sees);
        this.things.only(sees, back);
      }
      draw(pieces, b.x, b.y, b.w, b.h);
      if (sees) drape(b.x, b.y, b.w, b.h, from, to);
    };
    const reaches = f.cloth ? -cloth.low[1] : 0;

    // what stands on the table, upside down in it
    const [mw, mh] = [Math.max(2, Math.round(cw / 3)), Math.max(2, Math.round(ch / 3))];
    if (!this.mirror || this.mirror.to.w !== mw || this.mirror.to.h !== mh) this.newMirror(mw, mh);
    const mirror = this.mirror!;
    const seen = behind + short([f.left, f.top, f.zoom, f.shift, onTable.map((o) => o.worn), onTable.some((o) => o.lit && this.things.burns(o.kind)) ? f.time : 0]);
    if (seen !== mirror.was) {
      mirror.was = seen;
      gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.to.fb);
      gl.viewport(0, 0, mw, mh);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const over = reaches > 0.5;
      if (onTable.length) draw(onTable, 0, 0, mw, mh, TABLE_Z);
      if (over) drape(0, 0, mw, mh, 0.5, 9, TABLE_Z);
      for (const t of [mirror.to, mirror.high]) {
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.seen.fb);
      if (onTable.length || over) room.smear({ ...see, w: mw, h: mh, perPixel: (see.perPixel * cw) / mw }, mirror.to.tex, mirror.high.tex);
      else gl.clear(gl.COLOR_BUFFER_BIT);
    }

    // what stands in front of whoever sits there goes on a canvas over them
    // when there is anything between it and the room
    const whole = around2(this.covers(onTable, f, eye, sharp, cw, ch), drawn);
    const box = whole && patch ? both(whole, patch) : whole;
    const apart = !!front && !!box && (f.between === true || f.between.some((b) => onTable.some((o) => this.meet(b, o, eye)) || (!!f.cloth && reaches > 0.5 && this.meetCloth(b, f.cloth.at, eye))));
    // (over the back of the sofa it hangs behind whoever sits there, and behind what hangs on the wall)
    const split = f.between === true ? SPLIT : 0.5;
    if (front) front.hidden = !apart;
    if (front && (apart || this.frontWas)) {
      if (front.width !== cw || front.height !== ch) {
        front.width = cw;
        front.height = ch;
        this.frontWas = null;
      }
      const g = front.getContext("2d")!;
      const old = patch ?? this.frontWas;
      if (old) g.clearRect(old.x, old.y, old.w, old.h);
      if (apart && box) {
        this.smooth.begin(box.w, box.h);
        inFront(box, onTable, split, 9);
        const pic = this.smooth.end(box.w, box.h);
        within(true);
        this.toScreen(pic, box, ch, true);
        within(false);
        g.drawImage(this.canvas, box.x, box.y, box.w, box.h, box.x, box.y, box.w, box.h);
      }
      this.frontWas = apart ? whole : null;
    }

    // and then the room
    const behindUs = this.covers(back, f, eye, sharp, cw, ch);
    const there = behindUs && patch ? both(behindUs, patch) : behindUs;
    let pic: Target | null = null;
    if (there) {
      this.smooth.begin(there.w, there.h);
      draw(back, there.x, there.y, there.w, there.h);
      pic = this.smooth.end(there.w, there.h);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, cw, ch);
    within(true);
    room.wall(see, suns, wall);
    if (pic) this.toScreen(pic, there!, ch, false);
    gl.viewport(0, 0, cw, ch);
    room.table(see, suns, wall, f.mood, mirror.seen.tex);
    within(false);
    const rest = apart ? (drawn && patch ? both(drawn, patch) : drawn) : box;
    if (rest) {
      this.smooth.begin(rest.w, rest.h);
      if (apart) inFront(rest, [], -1, split + 0.012);
      else inFront(rest, onTable, -1, 9);
      this.toScreen(this.smooth.end(rest.w, rest.h), rest, ch, false);
    }
    if (!patch) this.time();
  }

  /** The part of the screen with what never keeps still by itself in it, or null when there is no such thing. */
  private restless(placed: Placed[], f: Frame, eye: V3, sharp: number, cw: number, ch: number) {
    const flames = placed.filter((o) => o.lit && this.things.burns(o.kind));
    const moves = f.deck.turning ? [...flames, ...placed.filter((o) => o.kind === "record-player")] : flames;
    const at = moves.length ? this.covers(moves, f, eye, sharp, cw, ch) : null;
    // (a flame is also seen in the table under it)
    if (at && flames.some((o) => o.on === "table")) at.h = Math.min(ch - at.y, Math.round(at.h * 2.2));
    return at;
  }

  /** Whether a piece is seen in front of this, or a hair beside it. */
  private meet(b: { x: number; y: number; w: number; h: number }, o: Placed, eye: V3) {
    const p = seenRound(eye, o.stand, this.things.shapes.get(o.kind)!.rim);
    return p.x < b.x + b.w + 6 && b.x < p.x + p.w + 6 && p.y < b.y + b.h + 6 && b.y < p.y + p.h + 6;
  }

  // ---------------------------------------------------------------- how long it takes
  private time() {
    if (this.timed) return;
    const fence = this.gl.fenceSync(this.gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    this.gl.flush();
    if (fence) this.timed = { fence, at: performance.now() };
  }
  /** What a frame costs on this device, in milliseconds: the least of the last few, as anything else may have been busy too.
   * One alone says nothing: the first after a while is always slow. */
  get cost() {
    return this.took.length > 2 ? Math.min(...this.took) : 0;
  }
  /** The blanket has moved on since the light was worked out. */
  get behindhand() {
    return this.blanket.stale;
  }
  /** Frames of another size cost something else. */
  forget() {
    this.took = [];
    if (this.timed) this.gl.deleteSync(this.timed.fence);
    this.timed = null;
  }

  private toScreen(pic: Target, b: { x: number; y: number; w: number; h: number }, ch: number, clear: boolean) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    if (clear) {
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    gl.viewport(b.x, ch - b.y - b.h, b.w, b.h);
    this.things.lay(pic, b.w, b.h);
  }

  private newMirror(w: number, h: number) {
    const gl = this.gl;
    if (this.mirror) {
      for (const t of [this.mirror.to, this.mirror.high, this.mirror.seen]) {
        gl.deleteTexture(t.tex);
        gl.deleteFramebuffer(t.fb);
      }
      gl.deleteRenderbuffer(this.mirror.depth);
    }
    const high = target(gl, w, h, gl.RG16F, 6);
    const seen = target(gl, w, h, gl.RGBA16F);
    const to = target(gl, w, h, gl.RGBA16F, 6);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, high.tex, 0);
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
    const depth = gl.createRenderbuffer()!;
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
    this.mirror = { to, high, seen, depth, was: "" };
  }

  private shade(o: Placed) {
    const { head, shade } = this.things.shapes.get(o.kind)!;
    const from = new Float32Array(36);
    for (let i = 0; i < 36; i++) from[i] = (o.from[i]! + o.from[36 + i]!) / 2;
    // (held up, it still shades the table under it, not the air under its foot)
    const flat = { ...o.stand, at: (o.on === "table" ? [o.stand.at[0], o.stand.at[1], TABLE_Z] : [o.stand.at[0], o.stand.at[1] + o.lift, o.stand.at[2]]) as V3 };
    this.room.shade(o.on === "table" ? "table" : "wall", { stand: matrix(flat), reach: head.reach, back: head.back, upright: o.on === "table", picture: shade, from, open: this.open(o.kind), lift: o.lift });
  }

  /** How far something on the wall reaches into the room, in metres, and a little more. */
  private reaches(o: Placed) {
    const { low, high } = this.things.shapes.get(o.kind)!.head;
    return Math.max(-low[1], high[1]) * o.stand.size + o.lift + 0.02;
  }

  /** The part of the screen the blanket takes up, in whole pixels. */
  private coversCloth(at: Float32Array, f: Frame, eye: V3, sharp: number, cw: number, ch: number) {
    const b = seenPoints(eye, at, -1);
    const px = f.zoom * sharp;
    const more = 0.02 * UNITS;
    const x = Math.max(0, Math.floor((b.x - more - f.left) * px));
    const y = Math.max(0, Math.floor((b.y - more - f.top) * px));
    const w = Math.min(cw, Math.ceil((b.x + b.w + more - f.left) * px)) - x;
    const h = Math.min(ch, Math.ceil((b.y + b.h + more - f.top) * px)) - y;
    return w > 1 && h > 1 ? { x, y, w, h } : null;
  }
  private meetCloth(b: { x: number; y: number; w: number; h: number }, at: Float32Array, eye: V3) {
    const p = seenPoints(eye, at, 0.5);
    return p.x < b.x + b.w + 6 && b.x < p.x + p.w + 6 && p.y < b.y + b.h + 6 && b.y < p.y + p.h + 6;
  }

  /** The part of the screen these pieces take up, in whole pixels, or null when none of them shows. */
  private covers(all: Placed[], f: Frame, eye: V3, sharp: number, cw: number, ch: number) {
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    const px = f.zoom * sharp;
    for (const o of all) {
      const { low, high } = this.things.shapes.get(o.kind)!.head;
      const b = seenBox(eye, o.stand, low, high);
      x0 = Math.min(x0, (b.x - f.left) * px - 4);
      y0 = Math.min(y0, (b.y - f.top) * px - 4);
      x1 = Math.max(x1, (b.x + b.w - f.left) * px + 4);
      y1 = Math.max(y1, (b.y + b.h - f.top) * px + 4);
    }
    const x = Math.max(0, Math.floor(x0));
    const y = Math.max(0, Math.floor(y0));
    const w = Math.min(cw, Math.ceil(x1)) - x;
    const h = Math.min(ch, Math.ceil(y1)) - y;
    return w > 1 && h > 1 && Number.isFinite(w + h) ? { x, y, w, h } : null;
  }

  // ---------------------------------------------------------------- light for what hangs on the wall
  /**
   * How the light falls across the wall, as a small picture of all of it, for what hangs there. It is painted in a corner
   * of the screen's own canvas, which the room is painted over a moment later, and taken from there: that stays on the
   * chip. (Asking the chip for the numbers holds up the whole page until it has done everything else it was given, and
   * then a record that plays has gaps in it.)
   */
  private lightWall(f: Frame, wall: Wall, key: string) {
    if (key === this.light.key) return;
    this.light.key = key;
    this.light.n++;
    const { gl, canvas } = this;
    const less = Math.max(1, LIGHT.w / canvas.width, LIGHT.h / canvas.height); // (on a phone there is less room for it)
    const [w, h] = [Math.floor(LIGHT.w / less), Math.floor(LIGHT.h / less)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, w, h);
    this.room.paper(
      { w, h, left: VIEW[0], top: VIEW[2], perPixel: less * LIGHT.unit, shift: [0, 0, 0], exposure: f.mood.exposure, detail: 0 },
      { a: f.mood.sunA, b: f.mood.sunB, time: f.breeze },
      wall,
    );
    this.toLight.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, LIGHT.w, LIGHT.h);
  }

  /** Whether the chip still owes an answer: how long the last frame took it. */
  get waiting() {
    return !this.lost && !!this.timed;
  }
  /** Look whether it has come. */
  came() {
    if (this.lost || !this.timed || this.gl.clientWaitSync(this.timed.fence, 0, 0) === this.gl.TIMEOUT_EXPIRED) return;
    this.took = [...this.took.slice(-4), performance.now() - this.timed.at];
    this.gl.deleteSync(this.timed.fence);
    this.timed = null;
  }
}

const around2 = (a: Box, b: Box): Box => {
  if (!a || !b) return a ?? b;
  const [x, y] = [Math.min(a.x, b.x), Math.min(a.y, b.y)];
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};
/** The box round the points of the blanket that are at least so far out from the wall, as an eye sees them, in room units. */
function seenPoints(eye: V3, at: Float32Array, out: number) {
  let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
  for (let i = 0; i < at.length; i += 3) {
    if (-at[i + 1]! < out) continue;
    const k = (-eye[1] / (at[i + 1]! - eye[1])) * UNITS;
    const x = 800 + eye[0] * UNITS + (at[i]! - eye[0]) * k;
    const y = EYE_Y + (EYE_Z - eye[2]) * UNITS - (at[i + 2]! - eye[2]) * k;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** Points all over the blanket, few enough to look at each time: those that can be seen past the table's edge. */
function rimOfCloth(at: Float32Array): V3[] {
  const all: V3[] = [];
  const seen: V3[] = [];
  for (let i = 0; i < at.length; i += 21) {
    const p: V3 = [at[i]!, at[i + 1]!, at[i + 2]!];
    all.push(p);
    if (-p[1] > 0.5 || p[2] > 0.69) seen.push(p);
  }
  return seen.length ? seen : all;
}

/** The small picture of the light on the wall: of all of the room's view, and how many room units to one of its pixels. */
export const LIGHT = { unit: 6.25, w: Math.round((VIEW[1] - VIEW[0]) / 6.25), h: Math.round((VIEW[3] - VIEW[2]) / 6.25) };

/** How much light a lamp gives in all. */
const totals = new WeakMap<number[], number>();
function much(sends: number[]): number {
  let t = totals.get(sends);
  if (t === undefined) {
    t = sends.reduce((sum, v, i) => sum + v * Math.sin((i / (sends.length - 1)) * Math.PI), 0) / sends.length;
    totals.set(sends, t);
  }
  return t;
}

/** A window on the wall is as bright, for a table to reflect, as it looks. */
const glass = (c: RGB): RGB => {
  const most = Math.max(1e-4, ...c);
  return c.map((v) => (v / most) * 0.55 * Math.min(1, most * 2.4)) as RGB;
};

export { EYE_D, TABLE_Z };

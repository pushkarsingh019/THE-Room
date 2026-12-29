// Paints one person without their background, whole, in the light of the room, with their shadow behind them.
import type { RGB } from "../scene";
import { MOST_ARMS, MOST_TOPS, type Bend, type Beyond, type End, type Foot, type Side } from "./beyond";
import { free, Program, target, texture, type Target } from "./gl";
import { LIFT, SEAT, SOFTEN, STEADY, SURE, WHOLE } from "./shaders";

export interface Glow {
  tint: RGB;
  bright: number;
  rim: RGB;
}

export interface Outline {
  data: Uint8Array;
  w: number;
  h: number;
}

export interface Light {
  tint: RGB;
  bright: number;
  /** what comes in through the window on the left and on the right */
  left: RGB;
  right: RGB;
  /** 0 when the brighter window is on the left, 1 when it is on the right */
  shade: number;
  /** how dark their shadow is, close by and further off */
  dark: readonly [number, number];
}

/** How much more than the picture the canvas shows, as parts of the picture: room for what is carried on, and for the shadow. */
export interface Room {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

const roomFor = (now: Room, b: Beyond, aspect: number, below: number): Room => {
  const step = (was: number, need: number) => Math.max(was, Math.min(0.6, Math.ceil(need * 10) / 10));
  // (when a shoulder is all there, the arm may still widen on its way down)
  const wide = (s: Side, arms: End[], bend: Bend | null) => Math.max(s.from < 1 ? s.reach : 0.05, bend ? bend.out + bend.wide : 0, ...arms.map((a) => a.rise));
  return {
    left: step(now.left, wide(b.left, b.arms[0], b.bends[0]) / aspect + 0.05),
    right: step(now.right, wide(b.right, b.arms[1], b.bends[1]) / aspect + 0.05),
    top: step(now.top, 0.06 + Math.max(0, ...b.tops.map((t) => t.rise))),
    bottom: step(now.bottom, below + 0.06),
  };
};

export class PersonPainter {
  private gl: WebGL2RenderingContext;
  private steady: Program;
  private sure: Program;
  private lift: Program;
  private whole: Program;
  private soften: Program;
  private seat: Program;
  private pic: WebGLTexture;
  private mask: WebGLTexture;
  private maskSize = "";
  private edges: Target[] = [];
  private mine: Target | null = null;
  private theirs: Target | null = null;
  private lifted: Target | null = null;
  private soft: Target[] = [];
  private fresh = true;
  private fine: boolean;
  /** what the canvas shows round the picture right now */
  room: Room = { left: 0.1, right: 0.1, top: 0.1, bottom: 0.1 };

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false });
    if (!gl) throw new Error("no webgl2");
    this.gl = gl;
    this.fine = !!gl.getExtension("EXT_color_buffer_float") || !!gl.getExtension("EXT_color_buffer_half_float");
    this.steady = new Program(gl, STEADY, "steady");
    this.sure = new Program(gl, SURE, "sure");
    this.lift = new Program(gl, LIFT, "lift");
    this.whole = new Program(gl, WHOLE, "whole");
    this.soften = new Program(gl, SOFTEN, "soften");
    this.seat = new Program(gl, SEAT, "seat", true);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.pic = texture(gl);
    this.mask = texture(gl);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  }

  /** `below`: how far under the picture the body goes on, in picture heights. `dt`: seconds since the picture before. */
  paint(picture: TexImageSource, width: number, height: number, mask: Outline, beyond: Beyond, light: Light, opts: { mirror: boolean; below: number; dt: number }) {
    const gl = this.gl;
    const aspect = width / height;
    this.sizes(width, height, mask, roomFor(this.room, beyond, aspect, opts.below));
    gl.bindTexture(gl.TEXTURE_2D, this.pic);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.bindTexture(gl.TEXTURE_2D, this.mask);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, mask.w, mask.h, 0, gl.RED, gl.UNSIGNED_BYTE, mask.data);

    const [was, now] = this.edges as [Target, Target];
    this.steady.use({ uFresh: this.fresh || opts.dt > 0.25 ? 1 : 0, uStep: 1 - Math.exp(-opts.dt / 0.12) }, { uPic: this.pic, uMask: this.mask, uWas: was.tex });
    this.onto(now);
    this.edges.reverse();
    this.fresh = false;

    for (const [t, other] of [[this.mine!, 0], [this.theirs!, 1]] as const) {
      this.sure.use({ uOther: other }, { uPic: this.pic, uEdge: now.tex });
      this.onto(t);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.generateMipmap(gl.TEXTURE_2D);
    }
    this.lift.use({ uCoarse: Math.max(mask.w, mask.h) >= 384 ? 0 : 1 }, { uPic: this.pic, uEdge: now.tex, uMine: this.mine!.tex, uTheirs: this.theirs!.tex });
    this.onto(this.lifted!);

    const r = this.room;
    const [across, down] = [1 + r.left + r.right, 1 + r.top + r.bottom];
    const side = (s: Side) => [s.from, s.slope, s.reach, s.round] as const;
    const arms = (all: End[]) => Array.from({ length: MOST_ARMS }, (_, i) => all[i]).map((e) => (e ? [e.at, e.half, e.rise] : [0, -1, 1]));
    const bend = (b: Bend | null) => (b ? ([b.at, b.half, b.to, b.out] as const) : ([0, -1, 1, 1] as const));
    const foot = (f: Foot) => [f.half, f.slope, f.more] as const;
    // (as in a mirror: what is on the left of the canvas is on the right of the picture)
    const source = {
      uPlace: [across, down, -(opts.mirror ? r.right : r.left), -r.top] as const,
      uAspect: aspect,
      uMirror: opts.mirror ? 1 : 0,
      uLeft: side(beyond.left),
      uRight: side(beyond.right),
      uHead: beyond.head ? ([beyond.head.x, beyond.head.y, beyond.head.rx, beyond.head.ry] as const) : ([0, 0, 0, 0] as const),
      uLeaves: beyond.leaves,
      uMiddle: beyond.middle,
      uFootLeft: foot(beyond.feet[0]),
      uFootRight: foot(beyond.feet[1]),
      uArms: [...arms(beyond.arms[0]), ...arms(beyond.arms[1])],
      uBendLeft: bend(beyond.bends[0]),
      uBendRight: bend(beyond.bends[1]),
      uBends: [beyond.bends[0]?.wide ?? 0, beyond.bends[0]?.grown ?? 0, beyond.bends[1]?.wide ?? 0, beyond.bends[1]?.grown ?? 0] as const,
      uSleeves: beyond.bends.flatMap((b) => [b?.from ?? 1, b?.inside ?? 0]),
      uTops: Array.from({ length: MOST_TOPS }, (_, i) => beyond.tops[i]).map((t) => (t ? [t.at, t.half, t.rise, t.hair ?? 9] : [0, -1, 1, 9])),
    };
    const [a, b] = this.soft as [Target, Target];
    this.whole.use(source, { uLift: this.lifted!.tex });
    this.onto(a);
    // (in picture heights, whatever the canvas is)
    const [near, wide] = [0.035, 0.15];
    this.soften.use({ uNear: [near / aspect / across, 0], uWide: [wide / aspect / across, 0] }, { uFrom: a.tex });
    this.onto(b);
    this.soften.use({ uNear: [0, near / down], uWide: [0, wide / down] }, { uFrom: b.tex });
    this.onto(a);

    const lean = (light.shade - 0.5) * -2; // away from the brighter window
    this.seat.use(
      {
        ...source,
        uTint: light.tint,
        uBright: light.bright,
        uFromLeft: light.left,
        uFromRight: light.right,
        uDepth: light.shade,
        uShade: [(lean * 0.018) / aspect / across, 0.016 / down, (lean * 0.06) / aspect / across, 0.045 / down],
        uDark: light.dark,
      },
      { uLift: this.lifted!.tex, uMine: this.mine!.tex, uSoft: a.tex },
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private onto(t: Target) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
    gl.viewport(0, 0, t.w, t.h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  private sizes(w: number, h: number, mask: Outline, room: Room) {
    const gl = this.gl;
    const small = `${mask.w}x${mask.h}`;
    if (small !== this.maskSize) {
      this.maskSize = small;
      for (const t of this.edges) free(gl, t);
      this.edges = [target(gl, mask.w, mask.h), target(gl, mask.w, mask.h)];
      this.fresh = true;
    }
    if (this.lifted?.w !== w || this.lifted.h !== h) {
      for (const t of [this.lifted, this.mine, this.theirs]) free(gl, t);
      this.lifted = target(gl, w, h);
      const half = [Math.ceil(w / 2), Math.ceil(h / 2)] as const;
      this.mine = target(gl, ...half, { fine: this.fine, smaller: true });
      this.theirs = target(gl, ...half, { fine: this.fine, smaller: true });
    }
    this.room = room;
    const [cw, ch] = [Math.round(w * (1 + room.left + room.right)), Math.round(h * (1 + room.top + room.bottom))];
    if (!this.soft.length || this.canvas.width !== cw || this.canvas.height !== ch) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      for (const t of this.soft) free(gl, t);
      this.soft = [target(gl, Math.ceil(cw / 6), Math.ceil(ch / 6)), target(gl, Math.ceil(cw / 6), Math.ceil(ch / 6))];
    }
  }

  destroy() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}

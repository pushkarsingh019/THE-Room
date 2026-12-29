// Keeps the painted room in step with the real one: the hour, the film, the view, and where you are looking from.
// It paints only when something has changed, and rests while the page is out of sight.
import type { Obj } from "../../shared/doc";
import { repaint } from "../../shared/finishes";
import { isPiece, modelOf, type PieceProps } from "../../shared/pieces";
import { deckNow, onDeck } from "../music/deck";
import { get, isCinema, isFilm, stageCentre, subscribe } from "../store";
import type { Sky } from "../sky";
import { carving } from "./carve";
import type { Glow } from "./cut/paint";
import { LIGHT, Painter, type Frame, type Out } from "./paint";
import { onHold, Settling } from "./pieces/hold";
import { seenRound, type V3 } from "./pieces/place";
import { inSight } from "./pieces/in-sight";
import { blanket, isThrow, whoSits } from "./throw/keep";
import { EYE_D, EYE_Z, moodOf, TABLE_Z, UNITS, VIEW, type Mood, type RGB, type Scene } from "./scene";
import { onSky, skyPicture } from "./skies-now";
import { onCut } from "../wall/cut-out";
import { silhouette } from "../wall/silhouette";

const DEFAULT_FACE = { a: { x: 100, y: 230, w: 340, h: 255 }, b: { x: 1160, y: 230, w: 340, h: 255 } };
const DEFAULT_FILM = { x: 480, y: 112, w: 640, h: 398 };

const still = matchMedia("(prefers-reduced-motion: reduce)");
const coarse = matchMedia("(pointer: coarse)");
const ease = (from: number, to: number, dt: number, tau: number) => (Math.abs(to - from) < 1e-4 ? to : from + (to - from) * (1 - Math.exp(-dt / tau)));
const middle = (r: { x: number; y: number; w: number; h: number }) => [r.x + r.w / 2, r.y + r.h / 2] as const;

/** A person's colour as paint or cloth: less loud than on a screen, and never so dark that it is lost. */
export function cloth(hex: string): RGB {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "8a8a8a", 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255) ** 2.2) as RGB;
  const grey = 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  const soft = c.map((v) => grey + (v - grey) * 0.62) as RGB;
  const k = Math.min(1.5, Math.max(0.55, 0.2 / Math.max(0.03, grey)));
  // the cushions and the cups were rendered in a mid grey of 0.6
  return soft.map((v) => Math.min(0.85, v * k + 0.012) / 0.6) as RGB;
}

/** What takes a colour is made in a grey, so that any can go over it. A blanket is made of oat wool: that much is taken out first. */
const UNDYED: Record<string, RGB> = { blanket: [0.6 / 0.56, 0.6 / 0.49, 0.6 / 0.385] };
export const dyed = (kind: string, hex: string): RGB => cloth(hex).map((v, i) => v * (UNDYED[kind]?.[i] ?? 1)) as RGB;

/** What the film on the wall is giving off. A shared window tells us; for YouTube nobody can look, so it is imagined. */
let given: { light: RGB; at: number } | null = null;
export function filmLight(light: RGB) {
  given = { light, at: performance.now() };
}
function filmNow(t: number): RGB {
  if (given && performance.now() - given.at < 1500) return given.light;
  const cut = Math.floor(t / 3.7);
  const r = (n: number) => {
    const v = Math.sin(cut * 127.1 + n * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const k = 0.62 + 0.5 * r(1) + 0.05 * Math.sin(t * 2.3);
  const warm = r(2);
  return [k * (0.78 + 0.3 * warm), k * 0.92, k * (1.22 - 0.42 * warm)];
}

/** How the eye has moved, for anything on the page that should move with it. In metres. */
export const eye: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 };
/** Where your head is, from -1 to 1 each way, when the camera can tell. */
let head: { x: number; y: number; at: number } | null = null;
export function headAt(x: number, y: number) {
  head = { x, y, at: performance.now() };
}

/** The room's light on whoever sits on each side of the table, kept up to date for the seats. */
export const glowOn: Record<"a" | "b", Glow> = { a: { tint: [1, 1, 1], bright: 1, rim: [0, 0, 0] }, b: { tint: [1, 1, 1], bright: 1, rim: [0, 0, 0] } };

function glowOf(m: Mood, side: "a" | "b", lamps: number): Glow {
  const l = m.lights;
  const parts: [RGB, number][] = [
    [l.sideA, side === "a" ? 0.55 : 0.25],
    [l.sideB, side === "b" ? 0.55 : 0.25],
    [l.fill, 0.5],
    [m.lamp, lamps],
    [l.string, 0.22],
    [l.film, 0.6],
  ];
  const c = [0, 1, 2].map((i) => parts.reduce((sum, [v, k]) => sum + v[i]! * k, 0)) as RGB;
  const grey = Math.max(1e-4, 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]);
  const near = side === "a" ? l.sideA : l.sideB;
  const sun = side === "a" ? m.sunA.light : m.sunB.light;
  return {
    // half way to the colour of the light: a camera has already made up for the light where they really are
    tint: c.map((v) => 0.55 + 0.45 * (v / grey)) as RGB,
    bright: Math.min(1.06, Math.max(0.6, Math.sqrt(grey * m.exposure * 1.7))),
    rim: near.map((v, i) => Math.min(1.6, (v * 0.8 + sun[i]! * 0.5) * m.exposure)) as RGB,
  };
}

/** Told each time the room has been painted, for what has to stay on top of something painted. */
const painted = new Set<() => void>();
export const onPainted = (l: () => void) => (painted.add(l), () => void painted.delete(l));

/** The box round a thing on the wall, however it is turned, with its frame. */
function round(o: Obj) {
  const a = (o.rot * Math.PI) / 180;
  const [c, d] = [Math.abs(Math.cos(a)), Math.abs(Math.sin(a))];
  const more = o.type === "tile" ? FRAME.foot : 8;
  const [w, h] = [o.w * c + o.h * d + more * 2, o.w * d + o.h * c + more * 2];
  return { x: o.x + o.w / 2 - w / 2, y: o.y + o.h / 2 - h / 2, w, h };
}

const copyOf = (c: HTMLCanvasElement) => {
  const to = Object.assign(document.createElement("canvas"), { width: c.width, height: c.height });
  to.getContext("2d")!.drawImage(c, 0, 0);
  return to;
};

/** How sharp the room is painted while something moves, from all there is to half of it. */
const LEVELS = [1, 0.8, 0.64, 0.5];

export class Backdrop {
  private painter: Painter;
  private skies: { a: Sky; b: Sky } | null = null;
  private things: HTMLCanvasElement | null = null;
  private front: HTMLCanvasElement | null = null;
  private asking: ReturnType<typeof setTimeout> | undefined;
  private laid: unknown[] = [];
  private landed = 0;
  private landing: ReturnType<typeof setTimeout> | undefined;
  private frame: Frame | null = null;
  /** how sharp the room is painted while something moves, against how sharp it can be */
  private level = 0;
  private levelAt = 0;
  /** something is on the move: the eye, a piece, a colour that dries, the arm of the record player */
  private stirs = false;
  private seen: unknown[] = [];
  /** the time as the leaves and the film have it, and when that was last looked at */
  private breeze = 0;
  private breezeAt = 0;
  /** nothing stirs but the blanket, coming to rest */
  private falls = false;
  private raf = 0;
  private slow: ReturnType<typeof setTimeout> | undefined;
  private last = 0;
  private film = 0;
  private mouse = { x: 0, y: 0 };
  private name = "";
  private lampDays: string[] | null = null;
  private seenAt = new Map<string, number>();
  private stop: (() => void)[] = [];
  private t0 = performance.now();

  constructor(
    canvas: HTMLCanvasElement,
    private lampsAt: (days: string[]) => number[],
  ) {
    this.painter = new Painter(canvas);
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      this.mouse = { x: (e.clientX / innerWidth) * 2 - 1, y: (e.clientY / innerHeight) * 2 - 1 };
      this.want();
    };
    addEventListener("pointermove", move, { passive: true });
    this.painter.onReady = () => this.want();
    onHold(() => this.want());
    blanket.wake = () => this.want();
    this.stop.push(
      subscribe(() => this.want()),
      onDeck(() => this.want()),
      onSky((side) => {
        this.painter.sky(side, skyPicture(side));
        this.want();
      }),
      onCut(() => {
        this.landed++; // (its outline is known only now: the light is laid over it as well)
        this.want();
      }),
      () => removeEventListener("pointermove", move),
    );
  }

  async load(base: string, version: string) {
    const out = Object.values(get().doc?.objects ?? {}).filter((o) => isPiece(o) && !o.boxed);
    await this.painter.load(base, version, !coarse.matches);
    // (whoever comes in finds the room as it is, not its furniture arriving)
    await this.painter.bring([...new Set(out.filter((o) => !isThrow(o.props)).map((o) => modelOf(o.props as PieceProps)))]);
    for (const s of ["a", "b"] as const) this.painter.sky(s, skyPicture(s));
    this.want();
  }

  setSkies(a: Sky, b: Sky) {
    this.skies = { a, b };
    this.want();
  }

  setThings(c: HTMLCanvasElement | null) {
    this.things = c;
    this.want();
  }

  setFront(c: HTMLCanvasElement | null) {
    this.front = c;
    this.want();
  }

  /** The piece of furniture seen at a point of the room (room units), if there is one. */
  pieceAt(x: number, y: number, slack = 0): string | null {
    return this.painter.at(x, y, eye, slack);
  }
  /** The box it is seen in right now, in room units. */
  boxOf(id: string) {
    const o = this.painter.standees.find((o) => o.id === id);
    return o ? seenRound([eye.x, -EYE_D + eye.y, EYE_Z + eye.z] as V3, o.stand, o.rim) : null;
  }
  /**
   * The room once more, small, for a kavad (kavad/shoot.ts): this part of it, with everything where `piece` and `thing` put
   * it. What stands on the table comes by itself. Nobody sees it being done: the room is painted again before the page is.
   */
  small(part: { x: number; y: number; w: number; h: number; k: number }, piece: (p: PieceProps) => PieceProps, thing: (o: Obj) => Obj) {
    const f = this.frame;
    if (!f || !this.painter.ready) return null;
    const front = document.createElement("canvas");
    const on = (o: Obj | null) => o && thing(o);
    const paint = () =>
      this.painter.paint(
        {
          ...f,
          left: part.x,
          top: part.y,
          zoom: 1,
          shift: [0, 0, 0],
          pieces: f.pieces.map((o) => ({ ...o, props: piece(o.props), lift: 0 })),
          cloth: null,
          film: on(f.film as Obj | null),
          faces: { a: on(f.faces.a as Obj | null), b: on(f.faces.b as Obj | null) },
          between: true,
        },
        part.w,
        part.h,
        part.k,
        front,
      );
    paint();
    const out = { wall: copyOf(this.painter.canvas), front, light: copyOf(this.painter.light.pic) };
    cancelAnimationFrame(this.raf);
    this.draw(performance.now());
    return out;
  }
  /** What a kind takes up of what it stands on, once its shape is here. */
  footOf(kind: string) {
    return this.painter.footOf(kind);
  }
  /** What was done so far, for the tests. */
  get done() {
    return this.painter.done;
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.slow);
    clearTimeout(this.asking);
    clearTimeout(this.landing);
    for (const s of this.stop) s();
    this.painter.letGo();
  }

  want() {
    if (!this.raf) this.raf = requestAnimationFrame((t) => this.draw(t));
  }

  private draw(t: number) {
    this.raf = 0;
    clearTimeout(this.slow);
    const s = get();
    if (!this.painter.ready || !this.skies || !s.doc || !this.painter.averages) return;
    const dt = Math.min(0.1, (t - this.last) / 1000);
    // the room is being pushed about, or something in it carried
    const seen = [s.view, s.doc.objects];
    const pushed = t - this.last < 50 && seen.some((v, i) => v !== this.seen[i]);
    const going = (this.stirs && !this.falls) || pushed;
    this.seen = seen;
    this.last = t;
    const time = (t - this.t0) / 1000;
    // Leaves before the sun, and a film, change the light on everything: that is not painted sixty times a second, and
    // a slow device is given time to rest in between, or it would do nothing else. A phone and a very slow one are spared
    // the leaves: also while a record turns, or a flame burns, and the room is looked at again all the time for that.
    const rest = this.painter.cost * 5;
    const spared = coarse.matches || rest >= 250;
    if (going || ((this.film > 0.01 || !spared) && t - this.breezeAt >= Math.max(this.film > 0.01 ? 55 : 85, rest))) {
      this.breeze = time;
      this.breezeAt = t;
    }

    const objects = Object.values(s.doc.objects).filter((o) => !o.boxed);
    // with a paused video and a shared window both out, the light comes from the one that is on
    const screens = objects.filter((o) => o.type === "activity" && (o.props.activity === "video" || o.props.activity === "window"));
    const film = screens.find(isFilm) ?? screens[0];
    const down = isCinema(s.doc) ? 1 : 0;
    this.film = still.matches ? down : ease(this.film, down, dt, 0.55);

    // All of it small: behind the edges of near things there is nothing painted, and a big step would show that.
    // The eye follows the pointer a little, and your head when the camera is on; panning walks you along the room
    const h = head && performance.now() - head.at < 900 ? head : null;
    const calm = still.matches ? 0 : 1 - 0.6 * this.film;
    const wantX = calm * (h ? h.x * 0.07 : this.mouse.x * 0.04) + ((s.view.cx - 800) / UNITS) * 0.06;
    const wantZ = calm * (h ? -h.y * 0.045 : -this.mouse.y * 0.02);
    const wantY = EYE_D * 0.08 * Math.max(0, 1 - (s.fit * 1.03) / s.view.zoom);
    eye.x = still.matches ? wantX : ease(eye.x, wantX, dt, h ? 0.12 : 0.22);
    eye.z = still.matches ? wantZ : ease(eye.z, wantZ, dt, h ? 0.12 : 0.22);
    eye.y = wantY;

    if (s.doc.name !== this.name) {
      this.name = s.doc.name;
      const cut = () => {
        this.painter.name(carving(this.name));
        this.want();
      };
      cut();
      void document.fonts?.load(`600 100px "Caveat Variable"`).then(cut);
    }
    if (s.doc.together !== this.lampDays) {
      this.lampDays = s.doc.together;
      this.painter.lamps(this.lampsAt(s.doc.together));
    }

    const standing = objects.filter(isPiece).filter((o) => !isThrow(o.props) && inSight(o.props));
    const thrown = objects.filter(isPiece).find((o) => isThrow(o.props)) ?? null;
    const people = thrown && (s.seated.a || s.seated.b) ? whoSits() : [];
    const gliding = blanket.on(thrown, standing, people, (kind) => this.painter.solidOf(kind), dt);
    const busy = this.settling.on(standing, dt, still.matches);
    const drying = this.dry(s.doc.look, dt);
    const deck = deckNow(t);
    const swinging = this.swing(deck.arm === null ? 0 : 1 + deck.arm, dt);
    const light = filmNow(this.breeze);
    const tile = (u: "a" | "b") => objects.find((o) => o.type === "tile" && o.props.user === u);
    const size = (o: Obj | undefined, d: { w: number; h: number }) => (o ? Math.min(2.4, (o.w * o.h) / (d.w * d.h)) : 0);
    const off = (o: Obj | undefined, d: typeof DEFAULT_FILM): [number, number] => {
      if (!o) return [0, 0];
      const [x, y] = middle(o);
      const [dx, dy] = middle(d);
      return [x - dx, (y - dy) * 0.25];
    };
    const [ta, tb] = [tile("a"), tile("b")];
    const scene: Scene = {
      ...this.skies,
      lamps: s.doc.together.length,
      film: this.film,
      filmLight: light,
      faceA: size(ta, DEFAULT_FACE.a),
      faceB: size(tb, DEFAULT_FACE.b),
      screen: size(film, DEFAULT_FILM),
      lit: standing.filter((o) => o.props.lit).length,
    };
    const mood = moodOf(scene, this.painter.averages);
    // (the leaves keep still in moonlight: the night is long, and nobody's computer should paint all through it)
    const { a, b } = this.skies;
    const sunny = (!a.orb.moon && Math.max(...mood.sunA.light) > 0.12) || (!b.orb.moon && Math.max(...mood.sunB.light) > 0.12);
    const c = stageCentre(s);
    const zoom = s.view.zoom;
    const glow = this.film > 0.01 && film ? this.film : 0;
    const frame: Frame = {
      left: s.view.cx - c.x / zoom,
      top: s.view.cy - c.y / zoom,
      zoom,
      shift: [eye.x, eye.y, eye.z],
      mood,
      time: still.matches ? 0 : time,
      breeze: still.matches || !(sunny || this.film > 0.01) ? 0 : this.breeze,
      look: { ...this.look! },
      pieces: standing.map((o): Out => {
        const own = o.props.colour ?? (o.props.who ? s.people?.[o.props.who].color : undefined);
        return { id: o.id, ...(this.settling.of(o.id) ?? { props: o.props, lift: 0 }), worn: own ? dyed(o.props.kind, own) : [1, 1, 1] };
      }),
      cloth: thrown && blanket.at ? { id: thrown.id, at: blanket.at, open: blanket.open, size: blanket.size, still: !blanket.busy, mesh: blanket.mesh } : null,
      deck,
      arm: this.arm,
      film: film ?? null,
      filmGlow: light.map((v) => v * glow) as RGB,
      faces: { a: ta ?? null, b: tb ?? null },
      between: s.seated.a || s.seated.b ? true : objects.filter((o) => !isPiece(o)).map(round),
      moved: { faceA: off(ta, DEFAULT_FACE.a), faceB: off(tb, DEFAULT_FACE.b), film: off(film, DEFAULT_FILM) },
    };
    // (the whole screen, which on an iPhone is a little taller than the part the room keeps to)
    const full = Math.min(devicePixelRatio || 1, coarse.matches ? 1.5 : 2);
    if (going) this.pace(t);
    const level = going ? this.level : 0;
    this.painter.paint(frame, innerWidth, innerHeight, Math.max(full * LEVELS[level]!, Math.min(1, full)), this.front);
    if (this.front) {
      // (in pixels: on a phone `100vh` is the screen without the browser's own bar, and this one has it)
      const at = this.front.style;
      at.width = `${innerWidth}px`;
      at.height = `${innerHeight}px`;
      at.transform = `translate3d(${frame.left}px, ${frame.top}px, 0) scale(${1 / zoom})`;
    }
    this.frame = frame;
    const root = document.documentElement.style;
    root.setProperty("--wall-light", mood.onPaper.toFixed(2));
    this.listen();
    this.lay();

    root.setProperty("--ex", (eye.x * UNITS).toFixed(1));
    root.setProperty("--ez", (eye.z * UNITS).toFixed(1));
    // the table's far edge, and the people just behind it, as the moved eye sees them
    const nearer = (d: number) => (EYE_D - eye.y) / (d - eye.y);
    const edge = (eye.z + (TABLE_Z - EYE_Z - eye.z) * nearer(2.1)) * -UNITS - 370;
    root.setProperty("--table", `${edge.toFixed(1)}px`);
    root.setProperty("--seat-x", `${(eye.x * (1 - nearer(2.32)) * UNITS).toFixed(1)}px`);
    root.setProperty("--seat-k", (nearer(2.32) / (EYE_D / 2.32)).toFixed(4));
    // a lamp lights whoever is near it, and the other one a little
    const lamps = (side: number) => standing.reduce((sum, o) => sum + (o.props.lit ? 0.2 + 0.35 * Math.min(1, Math.max(0, 0.5 + o.props.u * side)) : 0), 0);
    glowOn.a = glowOf(mood, "a", Math.min(0.9, lamps(-1)));
    glowOn.b = glowOf(mood, "b", Math.min(0.9, lamps(1)));

    for (const l of painted) l();

    // go on while something is still settling; otherwise only a flame moves, or the leaves outside, and slowly
    const moving = Math.abs(this.film - down) > 0.002 || Math.abs(eye.x - wantX) > 0.0004 || Math.abs(eye.z - wantZ) > 0.0004;
    this.stirs = moving || busy || drying || swinging || gliding || (blanket.busy && !!thrown) || this.painter.behindhand;
    // (while somebody sits there this computer has them to cut out as well: the blanket makes do with half as many pictures)
    this.falls = this.stirs && !blanket.held && !moving && !busy && !drying && !swinging;
    if (this.falls && people.length) this.slow = setTimeout(() => this.want(), 30);
    else if (this.stirs) this.want();
    // what was painted a little less sharp while it moved is painted once more now that it is still
    else if (level) this.slow = setTimeout(() => this.want(), 130);
    else if (!still.matches) {
      // Only a small patch of the room is painted for the first two. Even so the browser shows all of the page anew each
      // time, and a side of a record is long: thirty times a second is enough for it to turn, and less where that is a lot.
      if (deck.turning) this.slow = setTimeout(() => this.want(), Math.min(90, Math.max(24, this.painter.cost * 1.5)));
      else if (standing.some((o) => o.props.lit && this.painter.burns(o.props.kind))) this.slow = setTimeout(() => this.want(), 30);
      else if (down || h) this.slow = setTimeout(() => this.want(), Math.max(60, rest));
      else if (sunny && !spared) this.slow = setTimeout(() => this.want(), Math.max(90, rest));
    }
  }

  /** Paint a little less sharp while things move, on a device that cannot keep up; and sharper again on one that can. */
  private pace(t: number) {
    const cost = this.painter.cost;
    // (sooner down than up again, or a slow device would go to and fro)
    if (!cost || t - this.levelAt < (cost > 15 ? 350 : 2000)) return;
    // (it is looked at 6 ms after it was asked for, and then again and again: nothing is ever found to have cost less)
    const next = cost > 15 ? Math.min(LEVELS.length - 1, this.level + 1) : cost < 10 ? Math.max(0, this.level - 1) : this.level;
    if (next === this.level) return;
    this.level = next;
    this.levelAt = t;
    this.painter.forget();
  }

  /** Hear how long the chip took, a moment after it was asked. */
  private listen() {
    if (this.asking || !this.painter.waiting) return;
    this.asking = setTimeout(() => {
      this.asking = undefined;
      this.painter.came();
      this.listen();
    }, 6);
  }

  private settling = new Settling();
  private look: Frame["look"] | null = null;
  /** Another paint, cloth or wood comes in over a moment, as if it dried. True while it does. */
  private dry(want: { paint: string; cloth: string; wood: string }, dt: number): boolean {
    const to = { paint: repaint("paint", want.paint), cloth: repaint("cloth", want.cloth), wood: repaint("wood", want.wood) };
    if (!this.look || still.matches) {
      this.look = to;
      return false;
    }
    let busy = false;
    for (const k of ["paint", "cloth", "wood"] as const)
      this.look[k] = this.look[k].map((v, i) => {
        const next = Math.abs(to[k][i]! - v) < 0.003 ? to[k][i]! : v + (to[k][i]! - v) * (1 - Math.exp(-dt / 0.16));
        if (next !== to[k][i]) busy = true;
        return next;
      }) as RGB;
    return busy;
  }

  private arm = { arm: 0, up: 0 };
  /** The arm of the record player is lifted, carried across and let down again; it never jumps. */
  private swing(to: number, dt: number): boolean {
    const a = this.arm;
    const far = to - a.arm;
    // a needle in its groove creeps along by itself
    if (still.matches || (Math.abs(far) < 0.02 && a.up === 0)) {
      this.arm = { arm: to, up: 0 };
      return false;
    }
    if (Math.abs(far) > 0.004 && a.up < 1) this.arm = { arm: a.arm, up: Math.min(1, a.up + dt / 0.35) };
    else if (Math.abs(far) > 0.004) this.arm = { arm: a.arm + Math.sign(far) * Math.min(Math.abs(far), dt * (0.12 + Math.min(1, Math.abs(far) * 2.4) * 0.8)), up: 1 };
    else this.arm = { arm: to, up: Math.max(0, a.up - dt / 0.6) };
    return true;
  }

  /** Lay the room's light over the things on the wall: the same sun crosses the plaster and the note pinned to it. */
  private lay() {
    const [c, frame, s, light] = [this.things, this.frame, get(), this.painter.light];
    if (!c || !frame || !s.doc || !light.n) return;
    // (nothing of this changes because something on the table moves, or the eye does)
    const now = [c, frame.left, frame.top, frame.zoom, innerWidth, innerHeight, light.n, s.doc.objects, s.fresh, this.landed];
    if (now.every((v, i) => v === this.laid[i])) return;
    this.laid = now;
    const t = performance.now();
    const objects = Object.values(s.doc.objects).filter((o) => !o.boxed && !isPiece(o)); // (furniture stands in the room's light already)
    const g = c.getContext("2d")!;
    if (c.width !== innerWidth || c.height !== innerHeight) {
      c.width = innerWidth;
      c.height = innerHeight;
    } else g.clearRect(0, 0, c.width, c.height);
    // it lies in the room, so it is moved and sized to cover just what is on the screen
    c.style.transform = `translate3d(${frame.left}px, ${frame.top}px, 0) scale(${1 / frame.zoom})`;
    const z = frame.zoom;
    g.imageSmoothingQuality = "high";
    const from = [(frame.left - VIEW[0]) / LIGHT.unit, (frame.top - VIEW[2]) / LIGHT.unit, c.width / z / LIGHT.unit, c.height / z / LIGHT.unit] as const;
    // From the back to the front: what hangs on the wall takes the wall's light, and a film or a face in its window,
    // which has a light of its own, keeps it, also where it hangs over a note.
    let lit: Path2D | null = null;
    const shade = () => {
      if (!lit) return;
      g.save();
      g.clip(lit);
      g.drawImage(light.pic, ...from, 0, 0, c.width, c.height);
      g.restore();
      lit = null;
    };
    let soon = Infinity;
    for (const o of objects.sort((p, q) => p.z - q.z)) {
      // a thing that has just landed is still moving: it takes the light once it is still
      if (!this.seenAt.has(o.id)) this.seenAt.set(o.id, t);
      const here = t - this.seenAt.get(o.id)!;
      if (here < 520) {
        soon = Math.min(soon, 540 - here);
        continue;
      }
      const m = new DOMMatrix()
        .translate((o.x + o.w / 2 - frame.left) * z, (o.y + o.h / 2 - frame.top) * z)
        .rotate(o.rot)
        .scale(z);
      const add = (to: Path2D, x: number, y: number, w: number, h: number, r: number) => {
        const p = new Path2D();
        p.roundRect(x, y, w, h, r);
        to.addPath(p, m);
      };
      const [x, y] = [-o.w / 2, -o.h / 2];
      const own = o.type === "tile" || (o.type === "activity" && (o.props.activity === "video" || o.props.activity === "window"));
      if (!own) {
        // what was left for you has a light of its own on it until you have looked
        if (s.fresh.includes(o.id)) continue;
        lit ??= new Path2D();
        const shape = silhouette(o); // what does not fill its box, like a sticker, is lit in its own shape
        if (shape) lit.addPath(shape, m);
        else add(lit, x, y, o.w, o.h, o.type === "activity" ? 6 : 2);
        continue;
      }
      // a window's frame is lit by the room; what is behind the glass is not
      if (o.type === "tile") add((lit ??= new Path2D()), x - FRAME.side, y - FRAME.top, o.w + FRAME.side * 2, o.h + FRAME.top + FRAME.foot, 0);
      shade();
      const glass = new Path2D();
      add(glass, x, y, o.w, o.h, o.type === "tile" ? 0 : 7);
      g.save();
      g.globalCompositeOperation = "destination-out";
      g.fill(glass);
      g.restore();
    }
    shade();
    clearTimeout(this.landing);
    if (soon < Infinity) this.landing = setTimeout(() => (this.landed++, this.lay()), soon);
  }
}

/** How far a window's frame reaches out round its glass, in room units (styles.css draws the same). */
export const FRAME = { side: 28, top: 28, foot: 40 };

// The painter's hand. A kavad is painted in flat mineral colours with a dark line round everything and rows of white dots.
// Two sheets are painted at once: what colour a place has, and what it is made of (how thick the paint lies there, how much
// of it is gold), so that the light can play on it later (../scene.ts).

export type Hue = string;

/** Ground colours as a painter in Bassi mixes them: red lead, turmeric, indigo, leaf, lampblack, chalk. */
export const INK = {
  red: "#c42a1a",
  deep: "#7f1710",
  yellow: "#f3b01c",
  orange: "#e9701a",
  leaf: "#2c7a3a",
  parrot: "#7aa828",
  indigo: "#1d3576",
  peacock: "#167a9c",
  sky: "#6fb7cf",
  pink: "#e2678a",
  black: "#1c1310",
  chalk: "#f7eedb",
  brown: "#7a4320",
  gold: "#d9a032",
} as const;

export type Shape = Path2D | ((p: Path2D) => void);
export const path = (s: Shape | string): Path2D => {
  if (typeof s === "string") return new Path2D(s);
  if (s instanceof Path2D) return s;
  const p = new Path2D();
  s(p);
  return p;
};

/** The same small accidents every time for the same picture. */
export function dice(seed: number): () => number {
  let a = seed >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface How {
  /** how thick the paint lies, 0 to 1 (the bare ground is 0.3) */
  lift?: number;
  /** gold leaf, 0 to 1 */
  gold?: number;
  /** the dark line round it: how wide, or none */
  line?: number;
  ink?: Hue;
}

export class Brush {
  readonly colour: CanvasRenderingContext2D;
  readonly stuff: CanvasRenderingContext2D;
  readonly rnd: () => number;

  /** `w` by `h` in the painter's own measure, `k` dots to each. */
  constructor(
    readonly w: number,
    readonly h: number,
    readonly k: number,
    seed = 7,
  ) {
    const sheet = () => {
      const c = document.createElement("canvas");
      c.width = Math.round(w * k);
      c.height = Math.round(h * k);
      const g = c.getContext("2d")!;
      g.scale(c.width / w, c.height / h);
      g.lineJoin = g.lineCap = "round";
      return g;
    };
    this.colour = sheet();
    this.stuff = sheet();
    this.stuff.fillStyle = "rgb(76,0,0)";
    this.stuff.fillRect(0, 0, w, h);
    this.rnd = dice(seed);
  }

  /** Do this with the sheet moved, turned and made bigger or smaller (`sx` below 0: seen in a mirror). */
  at(x: number, y: number, sx: number, turn: number, what: () => void, sy = Math.abs(sx)) {
    for (const g of [this.colour, this.stuff]) {
      g.save();
      g.translate(x, y);
      if (turn) g.rotate(turn);
      g.scale(sx, sy);
    }
    what();
    for (const g of [this.colour, this.stuff]) g.restore();
  }
  /** Do this only inside a shape. */
  inside(s: Shape | string, what: () => void) {
    const p = path(s);
    for (const g of [this.colour, this.stuff]) {
      g.save();
      g.clip(p);
    }
    what();
    for (const g of [this.colour, this.stuff]) g.restore();
  }

  private matter(how: How, by: number) {
    return `rgb(${Math.round(255 * Math.min(1, how.lift ?? by))},${Math.round(255 * (how.gold ?? 0))},0)`;
  }

  fill(s: Shape | string, hue: Hue | CanvasGradient, how: How = {}) {
    const p = path(s);
    this.colour.fillStyle = hue;
    this.colour.fill(p);
    this.stuff.fillStyle = this.matter(how, 0.5);
    this.stuff.fill(p);
    if (how.line) this.line(p, how.ink ?? INK.black, how.line, { lift: 0.62 });
    return p;
  }
  line(s: Shape | string, hue: Hue, wide: number, how: How = {}) {
    const p = path(s);
    this.colour.strokeStyle = hue;
    this.colour.lineWidth = wide;
    this.colour.stroke(p);
    this.stuff.strokeStyle = this.matter(how, 0.68);
    this.stuff.lineWidth = wide;
    this.stuff.stroke(p);
    return p;
  }
  dot(x: number, y: number, r: number, hue: Hue = INK.chalk, how: How = {}) {
    const off = r * 0.16;
    const p = new Path2D();
    p.ellipse(x + (this.rnd() - 0.5) * off, y + (this.rnd() - 0.5) * off, r * (0.94 + this.rnd() * 0.12), r * (0.94 + this.rnd() * 0.12), 0, 0, 7);
    this.fill(p, hue, { lift: 0.85, ...how });
  }
  /** A row of dots from one place to another, as many as fit. */
  dots(x0: number, y0: number, x1: number, y1: number, gap: number, r: number, hue: Hue = INK.chalk) {
    const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / gap));
    for (let i = 0; i <= n; i++) this.dot(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, r, hue);
  }
  /** Dots round a middle. */
  ring(x: number, y: number, rx: number, ry: number, n: number, r: number, hue: Hue = INK.chalk, from = 0, to = Math.PI * 2) {
    for (let i = 0; i < n; i++) {
      const a = from + ((to - from) * i) / (to - from >= 6.28 ? n : n - 1);
      this.dot(x + Math.cos(a) * rx, y + Math.sin(a) * ry, r, hue);
    }
  }
  petals(x: number, y: number, n: number, inner: number, outer: number, wide: number, hue: Hue, how: How = {}, turn = 0) {
    for (let i = 0; i < n; i++)
      this.at(x, y, 1, turn + (i / n) * Math.PI * 2, () => this.fill(`M0 ${-inner}C${wide} ${-inner - (outer - inner) * 0.35} ${wide * 0.8} ${-outer + (outer - inner) * 0.12} 0 ${-outer}C${-wide * 0.8} ${-outer + (outer - inner) * 0.12} ${-wide} ${-inner - (outer - inner) * 0.35} 0 ${-inner}Z`, hue, how));
  }

  /** Letters as a sign painter makes them: a body, a dark line, and a shade thrown to one side. */
  letters(text: string, x: number, y: number, size: number, opt: { hue?: Hue; shade?: Hue; most?: number; align?: CanvasTextAlign; font?: string; line?: number; gold?: number; throw_?: number } = {}) {
    const { hue = INK.chalk, shade = INK.black, most = 1e9, align = "center", font = SIGN, line = 0.05, gold = 0, throw_ = 0.06 } = opt;
    const g = this.colour;
    let s = size;
    g.font = font.replace("$", String(s));
    const wide = g.measureText(text).width;
    if (wide > most) s = (size * most) / wide;
    const f = font.replace("$", s.toFixed(1));
    for (const c of [this.colour, this.stuff]) {
      c.font = f;
      c.textAlign = align;
      c.textBaseline = "alphabetic";
      c.lineJoin = "round";
    }
    if (throw_) {
      g.fillStyle = g.strokeStyle = shade;
      g.lineWidth = s * line * 2;
      const n = Math.ceil(s * throw_ * this.k);
      for (let i = n; i > 0; i--) {
        const d = (i / n) * s * throw_;
        g.strokeText(text, x + d, y + d);
        g.fillText(text, x + d, y + d);
      }
    }
    if (line) {
      g.strokeStyle = shade;
      g.lineWidth = s * line * 2;
      g.strokeText(text, x, y);
      this.stuff.strokeStyle = "rgb(140,0,0)";
      this.stuff.lineWidth = s * line * 2;
      this.stuff.strokeText(text, x, y);
    }
    g.fillStyle = hue;
    g.fillText(text, x, y);
    this.stuff.fillStyle = `rgb(215,${Math.round(gold * 255)},0)`;
    this.stuff.fillText(text, x, y);
    return s;
  }
}

/** `$` is the size. */
export const SIGN = `800 $px "Bricolage Grotesque Variable", system-ui, sans-serif`;
export const HAND = `700 $px "Caveat Variable", cursive`;

// ---------------------------------------------------------------- colours of the two people

/** Someone's own colour as a painter's ground: as deep as red lead or indigo, whatever it is on a screen. */
export function ground(hex: string, light = 0.36, strong = 0.72): Hue {
  const [h, s] = hsl(hex);
  // (yellows and greens look lighter than reds and blues of the same strength)
  const l = light * (h > 40 && h < 190 ? 0.82 : h >= 190 && h < 280 ? 0.92 : 1);
  return `hsl(${h.toFixed(0)} ${(Math.min(1, Math.max(0.35, s) * 1.05) * strong * 100).toFixed(0)}% ${(l * 100).toFixed(0)}%)`;
}
export function hsl(hex: string): [number, number, number] {
  const n = parseInt(/^#[0-9a-f]{6}$/i.test(hex) ? hex.slice(1) : "c42a1a", 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255) as [number, number, number];
  const [hi, lo] = [Math.max(r, g, b), Math.min(r, g, b)];
  const d = hi - lo;
  const l = (hi + lo) / 2;
  if (!d) return [0, 0, l];
  const h = hi === r ? ((g - b) / d + 6) % 6 : hi === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, d / (1 - Math.abs(2 * l - 1)), l];
}

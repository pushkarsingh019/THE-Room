// All the painted boards of one kavad, made from what is true about the minute it was made in (../facts.ts).
import { nth, seedOf, type Facts, type Side } from "../facts";
import { airAt } from "../../lifelike/scene";
import { Brush, ground, HAND, INK, path, type Hue } from "./brush";
import * as m from "./motifs";
import { diya, papers, THINGS } from "./things";

/** A door, and how big everything else is, in the painter's own measure. */
export const DOOR = { w: 580, h: 1040 };
export const SIZES = {
  door: DOOR,
  /** the beam over the doors */
  lintel: { w: 1320, h: 92 },
  /** the long picture along the foot, with the drawer in its middle */
  foot: { w: 1320, h: 220 },
  drawer: { w: 340, h: 132 },
  crest: { w: 1400, h: 470 },
  /** the arch that the room is seen through */
  arch: { w: 1160, h: 1040 },
  wall: { w: 300, h: 1040 },
  post: { w: 80, h: 1040 },
  /** one leaf of the inner doors: there are two on each side, that fold together */
  jali: { w: 290, h: 1040 },
} as const;
export type Board = "outA" | "outB" | "foldA" | "foldB" | "skyA" | "skyB" | "storyA" | "storyB" | "lintel" | "foot" | "drawer" | "crest" | "arch" | "wall" | "post" | "jali";

const PARTNER = (f: Facts) => {
  // what goes with a ground: something light on the other side of the wheel
  const pick = (c: string): Hue => (/hsl\((\d+)/.test(c) && Number(RegExp.$1) > 170 && Number(RegExp.$1) < 290 ? INK.red : INK.leaf);
  return { a: pick(ground(f.a.colour)), b: pick(ground(f.b.colour)) };
};

export type Portraits = Record<"a" | "b", HTMLCanvasElement | null>;

/** Paint one board. `k`: how many dots to each of the painter's measures. */
export function board(which: Board, f: Facts, faces: Portraits, k: number): Brush {
  const size = SIZES[which === "lintel" || which === "foot" || which === "drawer" || which === "crest" || which === "arch" || which === "wall" || which === "post" || which === "jali" ? which : "door"];
  const seed = seedOf(f) ^ (which.length * 7919 + which.charCodeAt(which.length - 1) * 104729);
  const b = new Brush(size.w, size.h, k, seed);
  const s = which.endsWith("A") ? "a" : "b";
  PAINT[which.replace(/[AB]$/, "")]!(b, f, s, faces);
  return b;
}

const all = (b: Brush, hue: Hue | CanvasGradient) => b.fill(`M0 0H${b.w}V${b.h}H0Z`, hue, { lift: 0.3 });
/** Facing the middle: what is on the left looks right, and what is on the right looks left. */
const inward = (s: "a" | "b") => (s === "a" ? 1 : -1);

/** The shape of it, all in one colour. */
function tinted(pic: HTMLCanvasElement, hue: string) {
  const c = Object.assign(document.createElement("canvas"), { width: pic.width, height: pic.height });
  const g = c.getContext("2d")!;
  g.fillStyle = hue;
  g.fillRect(0, 0, c.width, c.height);
  g.globalCompositeOperation = "destination-in";
  g.drawImage(pic, 0, 0);
  return c;
}

/** How far down it goes, 0 to 1: the last row in which there is a good deal of it. */
function lowest(pic: HTMLCanvasElement) {
  const { width: w, height: h } = pic;
  const px = pic.getContext("2d")!.getImageData(0, 0, w, h).data;
  for (let y = h - 1; y > 0; y--) {
    let n = 0;
    for (let x = 0; x < w; x += 4) if (px[(y * w + x) * 4 + 3]! > 128) n++;
    if (n * 4 > w * 0.2) return y / h;
  }
  return 1;
}

const PAINT: Record<string, (b: Brush, f: Facts, s: "a" | "b", faces: Portraits) => void> = {
  // ------------------------------------------------------------ the doors, shut: who it belongs to
  out(b, f, s, faces) {
    const side = f[s];
    const hue = ground(side.colour);
    const light = ground(side.colour, 0.5, 0.85);
    all(b, hue);
    const { x, y, w, h } = m.border(b, 0, 0, b.w, b.h, PARTNER(f)[s], "teeth");
    m.strewn(b, x + 6, y + 100, w - 12, h - 108, 44);
    const mid = b.w / 2;
    // the name, on a board of its own
    b.fill(`M${x + 6} ${y + 8}H${x + w - 6}V${y + 118}H${x + 6}Z`, ground(side.colour, 0.24, 0.8), { line: 4 });
    b.line(`M${x + 15} ${y + 17}H${x + w - 15}V${y + 109}H${x + 15}Z`, INK.yellow, 3, { gold: 1 });
    b.letters(side.name, mid, y + 92, 88, { hue: INK.yellow, most: w - 70, gold: 1, shade: INK.black, throw_: 0.09 });
    // the one it is, under an arch
    const [x0, x1, y0, y1] = [mid - 172, mid + 172, y + 152, y + 556];
    const arch = path(m.cusped(x0, y0, x1, y0 + 128, y1));
    b.line(arch, INK.black, 30);
    b.line(arch, INK.yellow, 23, { gold: 1, lift: 0.8 });
    b.line(arch, INK.black, 7);
    b.fill(arch, light);
    b.inside(arch, () => {
      const air = b.colour.createRadialGradient(mid, y1 - 170, 30, mid, y1 - 170, 330);
      air.addColorStop(0, "#ffe6a0");
      air.addColorStop(0.55, "#f2a63c");
      air.addColorStop(1, ground(side.colour, 0.42, 0.9));
      b.fill(arch, air);
      for (let i = 0; i < 40; i++) b.at(mid, y1 - 190, 1, (i / 40) * Math.PI * 2, () => b.line(`M0-150V-${i % 2 ? 330 : 290}`, i % 2 ? INK.yellow : INK.orange, 5, { gold: 0.8 }));
      const face = faces[s];
      if (face && side.here) {
        // down to the chest, with the paint lying over the gold behind them
        // (somebody of whom less was seen is painted larger, and then lower, so that nobody ends in the air)
        const shape = face.height / face.width;
        const low = lowest(face) * shape;
        const wide = Math.min(760, Math.max(600, (y1 - y0 - 22) / low));
        const at = [mid - wide / 2, Math.max(y0 + 30, y1 + 8 - wide * low), wide, wide * shape] as const;
        b.colour.drawImage(face, ...at);
        b.stuff.drawImage(tinted(face, "rgb(150,0,0)"), ...at);
      } else {
        b.at(mid, y1 - 120, 2.5, 0, () => diya(b));
        b.fill(`M${x0} ${y1 - 120}H${x1}V${y1}H${x0}Z`, INK.leaf, { line: 4 });
        for (let i = 0; i < 8; i++) m.flower(b, x0 + 24 + i * 43, y1 - 60 + (i % 2) * 24, 17, i % 2 ? INK.pink : INK.orange);
      }
    });
    b.line(arch, INK.black, 4);
    m.garland(b, x0 - 14, y0 + 60, mid, y0 + 24, 26, 9);
    m.garland(b, mid, y0 + 24, x1 + 14, y0 + 60, 26, 9);
    for (const q of [-1, 1]) m.flower(b, mid + q * 196, y0 + 26, 25, INK.pink);
    b.fill(`M${x0 - 34} ${y1 + 2}H${x1 + 34}V${y1 + 24}H${x0 - 34}Z`, INK.yellow, { line: 4, gold: 1 });
    b.dots(x0 - 22, y1 + 13, x1 + 22, y1 + 13, 13, 3.4, INK.red);
    // and the bird, on a bank of flowers, that looks across at the other
    const foot = y + h - 48;
    b.fill(`M${x - 8} ${foot + 10}Q${mid - 120} ${foot - 26} ${mid} ${foot - 4}T${x + w + 8} ${foot + 2}V${y + h + 8}H${x - 8}Z`, INK.leaf, { line: 4 });
    b.at(mid + inward(s) * 98, foot, inward(s) * 1.22, 0, () => m.peacock(b), 1.22);
    for (let i = 0; i < 9; i++) (i % 2 ? m.flower(b, x + 24 + i * 54, foot + 22, 13, i % 4 === 1 ? INK.pink : INK.orange) : b.dots(x + 14 + i * 54, foot + 26, x + 34 + i * 54, foot + 26, 10, 3, INK.chalk));
  },

  // ------------------------------------------------------------ half way: a garden
  fold(b, f, s) {
    all(b, INK.yellow);
    const { x, y, w, h } = m.border(b, 0, 0, b.w, b.h, ground(f[s].colour), "dots");
    b.fill(`M${x - 6} ${y - 6}H${x + w + 6}V${y + h + 6}H${x - 6}Z`, "#f7d36a", { line: 3 });
    m.strewn(b, x + 4, y + 4, w - 8, h - 200, 46, INK.red);
    const mid = b.w / 2;
    m.toran(b, x + 8, x + w - 8, y + 14, 46);
    b.fill(`M${x - 6} ${y + h - 96}Q${mid} ${y + h - 150} ${x + w + 6} ${y + h - 90}V${y + h + 6}H${x - 6}Z`, INK.leaf, { line: 4 });
    b.at(mid, y + h - 110, 1.12, 0, () => m.tree(b, 370, 520, 130, f[s].moon ? INK.chalk : INK.orange));
    b.at(mid - inward(s) * 128, y + 300, inward(s) * 1.5, 0, () => m.parrot(b));
    b.at(mid + inward(s) * 128, y + 226, -inward(s) * 1.5, 0, () => m.parrot(b));
    for (let i = 0; i < 6; i++) b.at(x + 40 + i * 82, y + h - 8 - (i % 2) * 26, 0.9, 0, () => m.lotus(b, i % 2 ? INK.pink : INK.orange));
  },

  // ------------------------------------------------------------ what stood in the window of each of them
  sky(b, f, s) {
    const side = f[s];
    const hue = ground(side.colour);
    all(b, hue);
    const { x, y, w, h } = m.border(b, 0, 0, b.w, b.h, PARTNER(f)[s], "vine");
    m.strewn(b, x + 4, y + 4, w - 8, h - 180, 40);
    const mid = b.w / 2;
    const [x0, x1, y0, y1] = [mid - 196, mid + 196, y + 38, y + 700];
    const arch = path(m.cusped(x0, y0, x1, y0 + 170, y1, 5));
    b.line(arch, INK.black, 40);
    b.line(arch, INK.chalk, 33, { lift: 0.75 });
    b.line(arch, INK.black, 7);
    b.inside(arch, () => outside(b, f, side, x0, y0, x1 - x0, y1 - y0));
    b.line(arch, INK.black, 4);
    for (const q of [-1, 1]) m.flower(b, mid + q * 198, y0 + 34, 30, INK.pink);
    // the sill, carved like a balcony
    b.fill(`M${x0 - 34} ${y1 - 4}H${x1 + 34}V${y1 + 26}H${x0 - 34}Z`, INK.yellow, { line: 4, gold: 1 });
    b.fill(`M${x0 - 22} ${y1 + 26}H${x1 + 22}L${x1 + 4} ${y1 + 92}H${x0 - 4}Z`, INK.chalk, { line: 4 });
    for (let i = 0; i < 9; i++) b.fill(m.cusped(x0 + 10 + i * 42.6, y1 + 36, x0 + 38 + i * 42.6, y1 + 52, y1 + 84, 2), ground(side.colour, 0.26, 0.8), { line: 2.4 });
    b.at(mid - inward(s) * 128, y1 - 8, inward(s) * 0.95, 0, () => m.parrot(b));
    // and what the clock said there
    const [time, half] = side.clock.split(" ") as [string, string];
    b.letters(time, mid, y + h - 62, 112, { hue: INK.yellow, gold: 1, most: w - 60, throw_: 0.08 });
    b.letters(`${side.weekday}, ${said(side, half)}`, mid, y + h - 14, 42, { font: HAND, hue: INK.chalk, line: 0, throw_: 0.05, most: w - 20 });
  },

  // ------------------------------------------------------------ what there is to tell
  story(b, f, s) {
    const side = f[s];
    all(b, INK.red);
    const { x, y, w, h } = m.border(b, 0, 0, b.w, b.h, ground(side.colour), "teeth");
    const each = (h - 28) / 3;
    const rows = s === "a" ? [lamps, table, papersUp] : [music, moonThen, asked];
    const grounds = s === "a" ? [INK.indigo, INK.yellow, "#c9572c"] : [INK.leaf, "#17264f", INK.yellow];
    rows.forEach((tell, i) => {
      const top = y + i * (each + 14);
      const p = b.fill(`M${x} ${top}H${x + w}V${top + each}H${x}Z`, grounds[i]!, { line: 5, lift: 0.4 });
      b.inside(p, () => tell(b, f, x, top, w, each));
      b.line(p, INK.black, 5);
      b.line(`M${x + 9} ${top + 9}H${x + w - 9}V${top + each - 9}H${x + 9}Z`, i % 2 ? INK.red : INK.yellow, 2.6, { gold: i % 2 ? 0 : 1 });
    });
  },

  // ------------------------------------------------------------ the frame
  lintel(b, f) {
    all(b, INK.deep);
    b.line(`M8 8H${b.w - 8}V${b.h - 8}H8Z`, INK.black, 5);
    b.line(`M14 14H${b.w - 14}V${b.h - 14}H14Z`, INK.yellow, 5, { gold: 1 });
    const text = f.a.day === f.b.day ? `${f.a.day} ${f.a.year}` : `${f.a.day}  ·  ${f.b.day} ${f.b.year}`;
    b.letters(text, b.w / 2, 63, 50, { hue: INK.yellow, gold: 1, most: 760, throw_: 0.08 });
    for (const q of [-1, 1]) {
      for (let i = 0; i < 5; i++) {
        const x = b.w / 2 + q * (430 + i * 48);
        i % 2 ? m.marigold(b, x, 46, 10, INK.orange) : m.flower(b, x, 46, 23, i % 4 ? INK.orange : INK.pink);
      }
    }
  },
  foot(b, f) {
    // They come from the two ends of it, and with every lamp on the string they are a step nearer to each other.
    const near = 1 - 1 / (1 + f.days / 45);
    all(b, "#2f7a4a");
    b.fill(`M0 0H${b.w}V${b.h * 0.62}H0Z`, "#f4c95c");
    b.fill(`M0 ${b.h * 0.66}Q${b.w * 0.12} ${b.h * 0.52} ${b.w * 0.25} ${b.h * 0.64}T${b.w * 0.5} ${b.h * 0.64}T${b.w * 0.75} ${b.h * 0.64}T${b.w} ${b.h * 0.62}V${b.h}H0Z`, "#3b8a4c", { line: 3 });
    b.line(`M0 ${b.h - 24}H${b.w}`, "#e9c27a", 20, { lift: 0.4 });
    b.dots(0, b.h - 24, b.w, b.h - 24, 20, 2.4, INK.brown);
    const hidden = SIZES.drawer.w / 2 + 14;
    const [from, to] = [96, b.w / 2 - hidden - 108];
    const x = from + (to - from) * near;
    for (const q of [-1, 1]) {
      const n = 4;
      for (let i = 0; i < n; i++) {
        const tx = 46 + i * ((b.w / 2 - hidden - 60) / (n - 1)) + (b.rnd() - 0.5) * 20;
        if (Math.abs(tx - x) > 96) b.at(b.w / 2 + q * (b.w / 2 - tx), b.h * 0.72, 0.62, 0, () => m.tree(b, 90, 118, 44, i % 2 ? INK.orange : INK.yellow));
        else m.flower(b, b.w / 2 + q * (b.w / 2 - tx), b.h * 0.8, 12, INK.pink);
      }
    }
    const step = (f.days % 2 ? 1 : -1) * 6;
    b.at(x, b.h - 30, 0.92, 0, () => m.camel(b, step, "#d9a463", ground(f.a.colour)));
    b.at(b.w - x, b.h - 30, -0.92, 0, () => m.elephant(b, step, "#4d5f73", ground(f.b.colour)), 0.92);
    for (const [y, t] of [[0, 14], [b.h - 12, 12]] as const) {
      b.fill(`M0 ${y}H${b.w}V${y + t}H0Z`, INK.red, { line: 3 });
      b.dots(8, y + t / 2, b.w - 8, y + t / 2, 15, 2.8);
    }
  },
  drawer(b) {
    all(b, INK.indigo);
    b.line(`M6 6H${b.w - 6}V${b.h - 6}H6Z`, INK.black, 6);
    b.line(`M16 16H${b.w - 16}V${b.h - 16}H16Z`, INK.yellow, 6, { gold: 1 });
    b.dots(30, 30, b.w - 30, 30, 11, 2.4);
    b.dots(30, b.h - 30, b.w - 30, b.h - 30, 11, 2.4);
    for (const q of [-1, 1]) {
      b.at(b.w / 2 + q * 92, b.h / 2 + 22, 0.86, 0, () => m.lotus(b));
      m.leaf(b, b.w / 2 + q * 128, b.h / 2 + 14, 24, q > 0 ? -0.5 : Math.PI + 0.5);
    }
    m.flower(b, b.w / 2, b.h / 2, 40, INK.orange, INK.yellow, 12);
  },
  crest(b, f) {
    const shape = path(crestShape(b.w, b.h));
    b.colour.clearRect(0, 0, b.w, b.h);
    b.fill(shape, INK.red, { lift: 0.3 });
    b.inside(shape, () => {
      const mid = b.w / 2;
      // each half of it lies under the sky of one of them
      for (const [side, x0] of [[f.a, 0], [f.b, mid]] as const) {
        const air = airAt(side.hour);
        const g = b.colour.createLinearGradient(0, 40, 0, b.h);
        g.addColorStop(0, tone(air.high, 1.12));
        g.addColorStop(1, tone(air.low, 1.0));
        b.fill(`M${x0} 0h${mid}V${b.h}h${-mid}Z`, g, { lift: 0.3 });
        if (side.moon) for (let i = 0; i < 22; i++) m.star(b, x0 + b.rnd() * mid, 60 + b.rnd() * (b.h - 110), 3 + b.rnd() * 5);
      }
      for (const [side, q] of [[f.a, -1], [f.b, 1]] as const) {
        if (!side.moon) m.cloud(b, mid + q * 250, 210, 0.7);
        b.at(mid + q * 322, b.h - 42, -q * 0.78, 0, () => m.peacock(b), 0.78);
      }
      b.fill(`M0 ${b.h - 44}H${b.w}V${b.h}H0Z`, INK.leaf, { line: 4 });
      for (let i = 0; i < 25; i++) m.flower(b, 30 + i * 56, b.h - 20, 14, i % 3 ? (i % 3 === 1 ? INK.pink : INK.orange) : INK.yellow);
      b.at(mid, 268, 1, 0, () => m.bothSkies(b, { moon: f.a.moon, ...f.moon }, { moon: f.b.moon, ...f.moon }, 118));
      b.line(shape, INK.black, 58);
      b.line(shape, INK.yellow, 48, { gold: 1, lift: 0.8 });
      b.line(shape, INK.black, 8);
    });
    b.inside(shape, () => {
      // dots along the gold
      const n = 92;
      const pts = crestPoints(b.w, b.h, n);
      for (let i = 1; i < n; i++) {
        const [px, py, nx, ny] = pts[i]!;
        b.dot(px + nx * 14, py + ny * 14, 5, i % 2 ? INK.red : INK.leaf, { line: 1.2 });
      }
    });
  },
  arch(b, f) {
    all(b, INK.red);
    const [x0, x1] = [52, b.w - 52];
    const hole = path(m.cusped(x0, 64, x1, 300, b.h + 60, 7));
    m.strewn(b, 20, 10, b.w - 40, 300, 38);
    for (const q of [-1, 1]) {
      b.at(b.w / 2 + q * 455, 108, 1, 0, () => m.flower(b, 0, 0, 44, INK.pink, INK.yellow, 10));
      for (let i = 0; i < 5; i++) m.leaf(b, b.w / 2 + q * 455, 108, 78, (q > 0 ? 0.4 : 1.2) + i * 0.4, i % 2 ? INK.parrot : INK.leaf);
      m.flower(b, b.w / 2 + q * 455, 108, 44, INK.pink, INK.yellow, 10);
    }
    b.line(hole, INK.black, 40);
    b.line(hole, INK.yellow, 31, { gold: 1, lift: 0.85 });
    b.line(hole, INK.black, 7);
    b.colour.globalCompositeOperation = "destination-out";
    b.colour.fill(hole);
    b.colour.globalCompositeOperation = "source-over";
    void f;
  },
  wall(b) {
    all(b, "#e9a93a");
    m.strewn(b, 10, 10, b.w - 20, b.h - 20, 46, INK.red);
    b.line(`M8 8H${b.w - 8}V${b.h - 8}H8Z`, INK.red, 12);
  },
  post(b, f, s) {
    void s;
    all(b, INK.deep);
    b.line(`M6 6H${b.w - 6}V${b.h - 6}H6Z`, INK.yellow, 5, { gold: 1 });
    for (let i = 0; i < 16; i++) (i % 2 ? m.marigold(b, b.w / 2, 40 + i * 64, 9, INK.orange) : m.flower(b, b.w / 2, 40 + i * 64, 21, i % 4 ? INK.orange : INK.pink));
    void f;
  },

  // ------------------------------------------------------------ the inner doors, cut through like the screens of a palace
  jali(b) {
    all(b, INK.deep);
    b.line(`M7 7H${b.w - 7}V${b.h - 7}H7Z`, INK.yellow, 6, { gold: 1 });
    const pad = 28;
    const cols = 3;
    const s = (b.w - pad * 2) / cols;
    const rows = Math.floor((b.h - pad * 2) / s);
    const y0 = (b.h - rows * s) / 2;
    b.fill(`M${pad - 9} ${y0 - 9}H${b.w - pad + 9}V${b.h - y0 + 9}H${pad - 9}Z`, "#0f5468", { line: 3, lift: 0.5 });
    const holes = path((p) => {
      for (let j = 0; j < rows; j++)
        for (let i = 0; i < cols; i++) {
          const [cx, cy] = [pad + (i + 0.5) * s, y0 + (j + 0.5) * s];
          // a star of eight, and round it what is left between it and its neighbours
          for (let q = 0; q < 16; q++) {
            const a = (q / 16) * Math.PI * 2;
            const r = q % 2 ? s * 0.2 : s * 0.33;
            q ? p.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r) : p.moveTo(cx + r, cy);
          }
          p.closePath();
        }
      for (let j = 0; j <= rows; j++)
        for (let i = 0; i <= cols; i++) {
          const [cx, cy] = [pad + i * s, y0 + j * s];
          const r = s * 0.215;
          const c = [[0, -r], [r, 0], [0, r], [-r, 0]].map(([dx, dy]) => [Math.min(b.w - pad, Math.max(pad, cx + dx!)), Math.min(b.h - y0, Math.max(y0, cy + dy!))]);
          c.forEach(([px, py], n) => (n ? p.lineTo(px!, py!) : p.moveTo(px!, py!)));
          p.closePath();
        }
    });
    b.line(holes, INK.yellow, 9, { gold: 1, lift: 0.85 });
    b.line(holes, INK.black, 3);
    b.colour.globalCompositeOperation = "destination-out";
    b.colour.fill(holes);
    b.colour.globalCompositeOperation = "source-over";
  },
};

const said = (side: Side, half: string) =>
  half === "am" ? (side.hour < 4 ? "in the middle of the night" : "in the morning") : side.hour < 17 ? "in the afternoon" : side.hour < 21 ? "in the evening" : "at night";

const tone = (c: readonly number[], k: number) => `rgb(${c.map((v) => Math.round(Math.min(255, v * k))).join(",")})`;

/** The land and the sky outside, at that hour. */
function outside(b: Brush, f: Facts, side: Side, x: number, y: number, w: number, h: number) {
  const air = airAt(side.hour);
  const g = b.colour.createLinearGradient(0, y, 0, y + h * 0.72);
  const rich = (c: readonly number[]) => {
    const mean = (c[0]! + c[1]! + c[2]!) / 3;
    return tone(c.map((v) => mean + (v - mean) * 1.35), 1.04);
  };
  g.addColorStop(0, rich(air.high));
  g.addColorStop(0.55, rich(air.mid));
  g.addColorStop(1, rich(air.low));
  b.fill(`M${x} ${y}h${w}v${h}h${-w}Z`, g, { lift: 0.3 });
  const dark = air.power < 0.3;
  const across = side.moon ? ((side.hour - 20.1 + 24) % 24) / 9.2 : Math.min(1, Math.max(0, (side.hour - 5.9) / 13.3));
  const up = Math.sin(Math.PI * across);
  const horizon = y + h * 0.66;
  if (dark) for (let i = 0; i < (side.moon ? 46 : 14); i++) m.star(b, x + b.rnd() * w, y + 30 + b.rnd() * (h * 0.5), 2.2 + b.rnd() ** 2 * 8);
  b.at(x + w * (0.24 + across * 0.52), horizon - 74 - up * (h * 0.29), 1, 0, () => m.orb(b, { moon: side.moon, ...f.moon }, side.moon ? 46 : 42));
  if (!dark) {
    m.cloud(b, x + w * 0.24, y + h * 0.36, 0.95);
    m.cloud(b, x + w * 0.8, y + h * 0.46, 0.78);
  } else m.cloud(b, x + w * (across > 0.5 ? 0.22 : 0.78), y + h * 0.5, 0.8, side.moon ? "#3d4c78" : "#a8637f", side.moon ? "#8fa0cc" : "#f0b48c");
  const low = side.hour > 16 && side.hour < 20.5 ? 1 : side.hour > 5 && side.hour < 9 ? -1 : 0;
  if (low) for (let i = 0; i < 5; i++) m.crane(b, x + w * (0.3 + i * 0.13), y + h * (0.29 + Math.abs(i - 2) * 0.025), 0.62, i % 2);
  // hills, one behind the other, darker as they come nearer
  const shade = Math.min(1, 0.34 + air.power * 0.66);
  const hill = (c: [number, number, number], at: number, tall: number, turn: number) =>
    b.fill((p) => {
      p.moveTo(x - 4, horizon + at);
      for (let i = 0; i <= 24; i++) p.lineTo(x - 4 + ((w + 8) * i) / 24, horizon + at - tall * (0.5 + 0.5 * Math.sin(i * 0.52 + turn)) - tall * 0.25 * Math.sin(i * 1.3 + turn * 2));
      p.lineTo(x + w + 4, y + h);
      p.lineTo(x - 4, y + h);
      p.closePath();
    }, tone(c, shade), { line: 2.6 });
  hill([150, 130, 170], 6, 60, 1.2);
  hill([96, 140, 96], 26, 44, 3.4);
  // a little palace, with its lights on when it is dark
  b.at(x + w * 0.7, horizon + 16, 0.9, 0, () => {
    const wall = tone([250, 232, 200], Math.max(0.5, shade));
    const lit = dark ? "#ffcf5a" : INK.deep;
    b.fill("M-52 0V-44H52V0Z", wall, { line: 2.4 });
    for (const [dx, r, up_] of [[-40, 15, 44], [0, 22, 58], [40, 15, 44]] as const) {
      if (dx === 0) b.fill("M-20-44H20V-58H-20Z", wall, { line: 2.2 });
      b.fill(`M${dx - r}-${up_}C${dx - r}-${up_ + r * 1.3} ${dx - 3}-${up_ + r * 1.2} ${dx}-${up_ + r * 1.9}C${dx + 3}-${up_ + r * 1.2} ${dx + r}-${up_ + r * 1.3} ${dx + r}-${up_}Z`, tone([214, 92, 60], Math.max(0.55, shade)), { line: 2.2 });
    }
    for (let i = 0; i < 5; i++) b.fill(m.cusped(-46 + i * 20, -32, -34 + i * 20, -25, 0, 2), lit, { line: 1.6, gold: dark ? 0.6 : 0 });
  });
  // the lake
  const lake = b.fill(`M${x - 4} ${horizon + 40}Q${x + w * 0.5} ${horizon + 28} ${x + w + 4} ${horizon + 40}V${y + h}H${x - 4}Z`, tone([60, 128, 158], Math.max(0.42, shade)), { line: 2.6 });
  b.inside(lake, () => {
    for (let r = 0; r < 9; r++) for (let i = 0; i < 9; i++) b.line(`M${x + i * 52 + (r % 2) * 26 - 10} ${horizon + 58 + r * 21}q13-9 26 0`, tone([170, 214, 224], Math.max(0.5, shade)), 2);
  });
  for (const [q, d, s] of [[0.2, 96, 0.72], [0.62, 118, 0.9], [0.86, 84, 0.6], [0.4, 150, 1]] as const) b.at(x + w * q, horizon + d, s, 0, () => m.lotus(b));
}

type Tell = (b: Brush, f: Facts, x: number, y: number, w: number, h: number) => void;
const caption = (b: Brush, text: string, x: number, y: number, w: number, h: number, hue: Hue = INK.chalk, shade: Hue = INK.black) => b.letters(text, x + w / 2, y + h - 26, 44, { font: HAND, most: w - 44, hue, shade, line: 0.05, throw_: 0.05 });

const lamps: Tell = (b, f, x, y, w, h) => {
  for (let i = 0; i < 26; i++) m.star(b, x + 16 + b.rnd() * (w - 32), y + 16 + b.rnd() * (h * 0.6), 2 + b.rnd() * 3.4);
  // as many as there are, up to what a hand can paint
  const n = Math.min(f.days, 21);
  const rows = n > 14 ? 3 : n > 7 ? 2 : 1;
  const per = Math.ceil(n / rows);
  for (let r = 0; r < rows; r++) {
    const top = y + 34 + r * (rows > 2 ? 58 : 76) + (rows === 1 ? 26 : 0);
    b.line(`M${x} ${top}Q${x + w / 2} ${top + 46} ${x + w} ${top}`, INK.black, 5);
    b.line(`M${x} ${top}Q${x + w / 2} ${top + 46} ${x + w} ${top}`, INK.brown, 2.4);
    const here = r === rows - 1 ? n - per * (rows - 1) : per;
    for (let i = 0; i < here; i++) {
      const t = (i + 0.5) / here;
      const [px, py] = [x + w * t, top + 46 * 2 * t * (1 - t)];
      const s = rows === 1 ? 1 : rows === 2 ? 0.84 : 0.68;
      b.at(px, py, s, 0, () => {
        for (let k = 0; k < 10; k++) b.at(0, 27, 1, (k / 10) * Math.PI * 2, () => b.line("M0-24V-32", INK.yellow, 3, { gold: 0.9 }));
        b.fill("M-6 0H6V12H-6Z", INK.black);
        b.fill("M-6 11C-20 20-14 44 0 44C14 44 20 20 6 11Z", "#ffe08a", { line: 2.6, gold: 0.5 });
        b.line("M-5 24L0 32L5 24", INK.orange, 2.4);
      });
    }
  }
  caption(b, f.days ? `the ${nth(f.days)} lamp on our string` : "the string is waiting", x, y, w, h);
};
const table: Tell = (b, f, x, y, w, h) => {
  const seen = [...new Set(f.things)].filter((t) => THINGS[t]).slice(0, 6);
  const base = y + h - 74;
  b.fill(`M${x + 14} ${base}H${x + w - 14}V${base + 15}H${x + 14}Z`, INK.brown, { line: 3 });
  // side by side (the horn of the record player reaches out to one side), and spread out if there is room to spare
  const wide = seen.map((t) => (t === "record-player" ? 122 : t === "mug" ? 74 : 94));
  const all = wide.reduce((p, q) => p + q, 0);
  const s = Math.min(1.35, (w - 36) / Math.max(1, all), (h - 120) / 104);
  const gap = (w - 36 - all * s) / Math.max(1, seen.length);
  let at = x + 18;
  seen.forEach((t, i) => {
    const mid = at + gap / 2 + (t === "record-player" ? 48 : wide[i]! / 2) * s;
    b.at(mid, base, s, 0, () => THINGS[t]!(b, ground(i % 2 ? f.b.colour : f.a.colour, 0.44, 0.9)));
    at += gap + wide[i]! * s;
  });
  if (!seen.length) b.at(x + w / 2, base, 1.4, 0, () => THINGS.mug!(b, INK.red));
  caption(b, seen.length ? "what stood on our table" : "a bare table, and us", x, y, w, h, INK.deep, "#ffe9a8");
};
const papersUp: Tell = (b, f, x, y, w, h) => {
  const { notes, photos, stickers } = f.wall;
  const count = (n: number, one: string) => (n ? `${n} ${one}${n > 1 ? "s" : ""}` : "");
  const words = [count(notes, "note"), count(photos, "photo")].filter(Boolean).join(", ");
  if (notes + photos + stickers) b.at(x + w / 2, y + (h - 52) / 2 + 6, 1, 0, () => papers(b, notes, photos, stickers, w - 40));
  else b.at(x + w / 2, y + h - 84, 1, 0, () => m.tree(b, 190, 130, 40));
  caption(b, words ? `on the wall: ${words}` : "the wall still bare", x, y, w, h);
};
const music: Tell = (b, f, x, y, w, h) => {
  if (!f.song) {
    // two who need no music
    b.line(`M${x} ${y + h - 96}Q${x + w / 2} ${y + h - 76} ${x + w} ${y + h - 96}`, INK.brown, 12);
    for (let i = 0; i < 8; i++) m.leaf(b, x + 30 + i * 60, y + h - 90 + Math.sin(i) * 4, 30, i % 2 ? -0.9 : 0.7, INK.parrot);
    b.at(x + w / 2 - 66, y + h - 88, 1.35, 0, () => m.parrot(b));
    b.at(x + w / 2 + 66, y + h - 88, -1.35, 0, () => m.parrot(b));
    caption(b, "no record on, only our voices", x, y, w, h);
    return;
  }
  b.at(x + 116, y + h - 88, 1.42, 0, () => THINGS["record-player"]!(b, INK.red));
  // the notes that come out of the horn
  [[218, 70, 0], [262, 112, 1], [300, 58, 0], [346, 98, 1], [392, 62, 0], [428, 108, 1]].forEach(([dx, dy, two], i) => {
    if (dx! > w - 30) return;
    b.at(x + dx!, y + dy! + 24, 0.9, (i % 2 ? 1 : -1) * 0.12, () => {
      b.line(two ? "M0 0V-34H22V-4" : "M0 0V-34Q14-28 12-16", INK.chalk, 4);
      b.fill((p) => p.ellipse(-5, 1, 8, 6, -0.4, 0, 7), i % 3 ? INK.yellow : INK.pink, { line: 2 });
      if (two) b.fill((p) => p.ellipse(17, -3, 8, 6, -0.4, 0, 7), INK.yellow, { line: 2 });
    });
  });
  b.letters(f.song.name, x + w - 24, y + h - 92, 46, { align: "right", most: w - 226, hue: INK.yellow, gold: 0.9, throw_: 0.07 });
  caption(b, f.song.by, x, y, w, h);
};
const moonThen: Tell = (b, f, x, y, w, h) => {
  for (let i = 0; i < 40; i++) m.star(b, x + 14 + b.rnd() * (w - 28), y + 14 + b.rnd() * (h - 90), 2 + b.rnd() ** 2 * 7);
  b.at(x + w / 2, y + (h - 50) / 2 + 2, 1, 0, () => m.orb(b, { moon: true, ...f.moon }, 78));
  m.cloud(b, x + 78, y + h - 84, 0.86, "#33447a", "#93a5d4");
  m.cloud(b, x + w - 74, y + h - 100, 0.74, "#33447a", "#93a5d4");
  caption(b, "our moon that night", x, y, w, h);
};
const asked: Tell = (b, f, x, y, w, h) => {
  // whose idea it was: their own bird, with a camera
  const who = f[f.by];
  b.fill(`M${x} ${y + h - 84}Q${x + w / 2} ${y + h - 104} ${x + w} ${y + h - 80}V${y + h}H${x}Z`, INK.leaf, { line: 3.4 });
  const q = f.by === "a" ? 1 : -1;
  b.at(x + w / 2 - q * 36, y + h - 82, q * 0.82, 0, () => m.peacock(b, ground(who.colour, 0.42, 0.9)), 0.82);
  b.at(x + w / 2 + q * 128, y + h - 80, 1, 0, () => {
    for (const d of [-26, 0, 26]) b.line(`M0-92L${d} 0`, INK.brown, 5);
    b.fill("M-34-138H34V-90H-34Z", INK.brown, { line: 3 });
    b.fill("M-14-150H14V-138H-14Z", INK.red, { line: 2.4 });
    b.dot(-q * 4, -114, 17, INK.yellow, { line: 3, gold: 1 });
    b.dot(-q * 4, -114, 10, INK.black);
    b.dot(-q * 4 - 3, -118, 3, INK.chalk);
  });
  caption(b, `made by ${who.name}, for both of us`, x, y, w, h);
};

// ---------------------------------------------------------------- the crest
/** The outline of the crest, from its left foot over its point to its right foot. */
export function crestShape(w: number, h: number): (p: Path2D) => void {
  return (p) => {
    const m2 = w / 2;
    p.moveTo(0, h);
    p.lineTo(0, h - 96);
    p.bezierCurveTo(w * 0.03, h - 150, w * 0.09, h - 156, w * 0.13, h - 128);
    p.bezierCurveTo(w * 0.16, h - 220, w * 0.25, h - 262, w * 0.32, h - 250);
    p.bezierCurveTo(w * 0.36, h - 330, w * 0.42, h - 396, m2 - 40, h - 408);
    p.bezierCurveTo(m2 - 22, h - 412, m2 - 8, h - 430, m2, 6);
    p.bezierCurveTo(m2 + 8, h - 430, m2 + 22, h - 412, m2 + 40, h - 408);
    p.bezierCurveTo(w * 0.58, h - 396, w * 0.64, h - 330, w * 0.68, h - 250);
    p.bezierCurveTo(w * 0.75, h - 262, w * 0.84, h - 220, w * 0.87, h - 128);
    p.bezierCurveTo(w * 0.91, h - 156, w * 0.97, h - 150, w, h - 96);
    p.lineTo(w, h);
    p.closePath();
  };
}
type Pt = [x: number, y: number, inX: number, inY: number];
/** Points along it at even steps, each with the way in. */
export function crestPoints(w: number, h: number, n: number): Pt[] {
  const fine: [number, number][] = [];
  let at: [number, number] = [0, 0];
  const rec = {
    moveTo: (x: number, y: number) => void fine.push((at = [x, y])),
    lineTo: (x: number, y: number) => {
      for (let i = 1; i <= 8; i++) fine.push([at[0] + ((x - at[0]) * i) / 8, at[1] + ((y - at[1]) * i) / 8]);
      at = [x, y];
    },
    bezierCurveTo: (a: number, b: number, c: number, d: number, x: number, y: number) => {
      for (let i = 1; i <= 24; i++) {
        const [t, u] = [i / 24, 1 - i / 24];
        fine.push([u ** 3 * at[0] + 3 * u * u * t * a + 3 * u * t * t * c + t ** 3 * x, u ** 3 * at[1] + 3 * u * u * t * b + 3 * u * t * t * d + t ** 3 * y]);
      }
      at = [x, y];
    },
    closePath() {},
  };
  crestShape(w, h)(rec as unknown as Path2D);
  const far = [0];
  for (let i = 1; i < fine.length; i++) far.push(far[i - 1]! + Math.hypot(fine[i]![0] - fine[i - 1]![0], fine[i]![1] - fine[i - 1]![1]));
  const all = far.at(-1)!;
  const out: Pt[] = [];
  for (let k = 0, i = 1; k <= n; k++) {
    const want = (all * k) / n;
    while (i < far.length - 1 && far[i]! < want) i++;
    const t = (want - far[i - 1]!) / Math.max(1e-6, far[i]! - far[i - 1]!);
    const [p, q] = [fine[i - 1]!, fine[i]!];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    out.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, -(q[1] - p[1]) / l, (q[0] - p[0]) / l]);
  }
  return out;
}

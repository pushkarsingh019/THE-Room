// Draws the string itself: the twisted cloth cable, laid along the line it hangs in from one photographed piece of it, the
// brass hooks, the soft shadow of all of it on the plaster, and the bloom round the lamps. Each is drawn once and then left
// alone, so that hundreds of lamps cost nothing while nothing changes.
import { HOOKS, type Hung, type Lamp } from "./hang";

type At = readonly [number, number];

/** What the photographs measure, in room units (art/lamps.py). */
const PIECE = { w: 88, h: 4.8 };
const HOOK = { w: 18, h: 24, x: 9, y: 9 };
/** The part of the room the drawing covers: a little more than the string. */
export const AREA = { x: 60, y: -8, w: 1480 };
export const GLOW = { top: -84, reach: 96 };

/** A soft line through a few points. */
function curve(points: At[]): At[] {
  const out: At[] = [];
  const p = [points[0]!, ...points, points[points.length - 1]!];
  for (let i = 1; i < p.length - 2; i++) {
    const [a, b, c, d] = [p[i - 1]!, p[i]!, p[i + 1]!, p[i + 2]!];
    for (let k = 0; k < 10; k++) {
      const t = k / 10;
      const f = (n: 0 | 1) => 0.5 * (2 * b[n] + (c[n] - a[n]) * t + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * t * t + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * t ** 3);
      out.push([f(0), f(1)]);
    }
  }
  out.push(points[points.length - 1]!);
  return out;
}

/**
 * The way the whole string goes. It is one long cable: it goes over the last hook of a row, drops to the hook below and
 * comes back. The end it began with hangs loose, and what is left over is looped on the last hook, for the years to come.
 */
function way(hung: Hung): { along: At[]; start: At[]; spare: At[][] } {
  const along: At[] = [];
  const [left, , right] = HOOKS;
  hung.rows.forEach((row, r) => {
    const line: At[] = Array.from(row.y, (y, i) => [row.from + i, y] as const);
    if (r % 2) line.reverse();
    along.push(...line);
    const below = hung.rows[r + 1];
    if (!below) return;
    const [x, y] = line[line.length - 1]!;
    const out = r % 2 ? -1 : 1;
    along.push(...curve([[x, y], [x + 4 * out, y + 2], [x + 8.5 * out, y + 11], [x + 8.2 * out, y + 22], [x + 5.4 * out, y + 29.4], [x + 2.4 * out, y + 31.7], [x, below.y[r % 2 ? 0 : below.y.length - 1]!]]).slice(1));
  });
  const y0 = hung.rows[0]!.y[0]!;
  const start = curve([[left, y0], [left - 3.6, y0 + 1.2], [left - 5.6, y0 + 6], [left - 5.2, y0 + 13], [left - 6.4, y0 + 19.5]]);
  const n = hung.rows.length;
  const [ex, out] = n % 2 ? [right, 1] : [left, -1];
  const ey = hung.rows[n - 1]!.y[n % 2 ? hung.rows[n - 1]!.y.length - 1 : 0]!;
  const loop = (w: number, h: number, lean: number): At[] =>
    curve([[ex, ey], [ex + (w * 0.62 + lean) * out, ey + h * 0.22], [ex + (w + lean) * out, ey + h * 0.62], [ex + (w * 0.5 + lean * 1.6) * out, ey + h * 0.96], [ex + (-w * 0.45 + lean * 1.6) * out, ey + h * 0.97], [ex + (-w * 0.92 + lean) * out, ey + h * 0.64], [ex + (-w * 0.55 + lean) * out, ey + h * 0.24], [ex, ey + 0.4]]);
  return { along, start, spare: [loop(8.6, 37, -0.4), loop(5.2, 26, 1.3), loop(6.6, 31.5, 0.1)] };
}

const line = (g: CanvasRenderingContext2D, p: At[], dx = 0, dy: (x: number) => number = () => 0) => {
  g.beginPath();
  p.forEach(([x, y], i) => (i ? g.lineTo(x + dx, y + dy(x)) : g.moveTo(x + dx, y + dy(x))));
};

const canvas = (w: number, h: number) => {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return c;
};

/** The cable and the hooks, at `per` pixels to a room unit. */
export function drawString(to: HTMLCanvasElement, hung: Hung, per: number, piece: HTMLImageElement, hook: HTMLImageElement) {
  const h = hung.foot + 24 - AREA.y;
  to.width = Math.ceil(AREA.w * per);
  to.height = Math.ceil(h * per);
  const g = to.getContext("2d")!;
  const long = PIECE.w * hung.thick;
  // the piece of cable at this size first, twice end to end, so that short lengths can be cut from it anywhere
  const [pw, ph] = [Math.round(long * per), Math.round(PIECE.h * hung.thick * per)];
  const cut = canvas(pw * 2, ph);
  const c = cut.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  c.drawImage(piece, 0, 0, pw, ph);
  c.drawImage(piece, pw, 0, pw, ph);

  let gone = 0;
  // short lengths one after another; the tighter it bends, the shorter they have to be for nobody to see that
  const lay = (p: At[], step = 0.7) => {
    let left = 0; // how much of the last short length reaches past the point it was laid from
    for (let i = 1; i < p.length; i++) {
      const [a, b] = [p[i - 1]!, p[i]!];
      const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
      while (left < d) {
        const t = left / d;
        // the way it goes here, looked at over a few points, so that it bends and does not break
        const [q, r] = [p[Math.max(0, i - 2)]!, p[Math.min(p.length - 1, i + 1)]!];
        let turn = Math.atan2(r[1] - q[1], r[0] - q[0]);
        // the light comes from above, whichever way along the cable we are going
        const back = Math.cos(turn) < -1e-3;
        if (back) turn += Math.PI;
        const from = ((back ? 2 * long - (gone % long) : gone % long) * pw) / long;
        const n = (step + 0.4) * per;
        g.setTransform(Math.cos(turn), Math.sin(turn), -Math.sin(turn), Math.cos(turn), (a[0] + (b[0] - a[0]) * t - AREA.x) * per, (a[1] + (b[1] - a[1]) * t - AREA.y) * per);
        g.drawImage(cut, from - (back ? n : 0), 0, n, ph, back ? -n : 0, -ph / 2, n, ph);
        gone += step;
        left += step;
      }
      left -= d;
    }
  };
  const units = () => g.setTransform(per, 0, 0, per, -AREA.x * per, -AREA.y * per);

  const { along, start, spare } = way(hung);
  lay(start);
  units();
  const [ex, ey] = start[start.length - 1]!;
  capped(g, ex, ey, hung.thick);
  for (const s of spare) {
    // where one loop lies on another it keeps the light off it
    units();
    g.globalCompositeOperation = "source-atop";
    g.strokeStyle = "rgb(20 11 5 / 0.2)";
    line(g, s, 0, () => 0.9);
    for (const w of [3.4, 4.3, 5.2]) {
      g.lineWidth = w * hung.thick;
      g.stroke();
    }
    g.globalCompositeOperation = "source-over";
    lay(s);
  }
  lay(along, 1.6);
  for (const l of hung.lamps) if (l.lead) lay([[l.x, l.y], [l.x + l.turn * 0.12, l.y + l.lead * 0.5], [l.x, l.y + l.lead]]);
  units();
  g.imageSmoothingQuality = "high";
  for (const r of hung.rows) for (const k of r.hooks) g.drawImage(hook, k.x - HOOK.x, k.y - HOOK.y, HOOK.w, HOOK.h);
}

/** The loose end, bound off with waxed thread so that it does not fray. */
function capped(g: CanvasRenderingContext2D, x: number, y: number, thick: number) {
  const shine = g.createLinearGradient(x - 2, 0, x + 2, 0);
  shine.addColorStop(0, "#1c120c");
  shine.addColorStop(0.35, "#5a4636");
  shine.addColorStop(0.6, "#2c1e15");
  shine.addColorStop(1, "#120b07");
  g.save();
  g.translate(x, y);
  g.rotate(0.16);
  g.scale(thick, thick);
  g.translate(-x, -y);
  g.fillStyle = shine;
  g.beginPath();
  g.roundRect(x - 1.9, y - 4.6, 3.8, 5.4, [0.6, 0.6, 1.4, 1.4]);
  g.fill();
  g.strokeStyle = "rgb(12 7 4 / 0.55)";
  g.lineWidth = 0.18;
  for (let i = 0; i < 6; i++) {
    g.beginPath();
    g.moveTo(x - 1.9, y - 4 + i * 0.75);
    g.lineTo(x + 1.9, y - 3.8 + i * 0.75);
    g.stroke();
  }
  g.restore();
}

/** The shadow of it all on the wall behind. How far it leans to one side is for the page to say (garland.css). */
export function drawShadow(to: HTMLCanvasElement, hung: Hung) {
  const per = 2;
  const h = hung.foot + 40 - AREA.y;
  to.width = Math.ceil(AREA.w * per);
  to.height = Math.ceil(h * per);
  const { along, start, spare } = way(hung);
  // the cable touches the wall's light nearest the hooks; between them it hangs further out, and its shadow falls further down
  const off = (x: number) => 2.4 + 4.6 * Math.min(1, Math.min(...HOOKS.map((k) => Math.abs(x - k))) / 70);
  const shapes = [canvas(to.width, to.height), canvas(to.width, to.height)].map((c) => {
    const g = c.getContext("2d")!;
    g.setTransform(per, 0, 0, per, -AREA.x * per, -AREA.y * per);
    return g;
  }) as [CanvasRenderingContext2D, CanvasRenderingContext2D];
  const [thin, thick] = shapes;
  thin.lineWidth = 3 * hung.thick;
  thin.lineJoin = "round";
  for (const p of [along, start, ...spare]) {
    line(thin, p, 0, off);
    thin.stroke();
  }
  for (const r of hung.rows) for (const k of r.hooks) {
    thin.beginPath();
    thin.arc(k.x, k.y + 1.4, 5.6, 0, 7);
    thin.fill();
  }
  for (const l of hung.lamps) lampShadow(thick, l, off(l.x) + 1.5);
  const g = to.getContext("2d")!;
  const cast = (from: CanvasRenderingContext2D, blur: number, down: number, strength: number) => {
    // only the shadow of the shapes is wanted, so they themselves are drawn out of the picture
    g.shadowColor = `rgb(38 22 9 / ${strength})`;
    g.shadowBlur = blur * 2 * per;
    g.shadowOffsetX = to.width * 2;
    g.shadowOffsetY = down * per;
    g.drawImage(from.canvas, -to.width * 2, 0);
  };
  cast(thin, 1.1, 0, 0.34);
  cast(thin, 4, 3, 0.2);
  cast(thick, 1.5, 0, 0.5);
  cast(thick, 5, 5, 0.32);
}

/** Bakelite keeps the light off the wall; clear glass hardly does, but its edge does, and its middle gathers some. */
function lampShadow(g: CanvasRenderingContext2D, l: Lamp, down: number) {
  g.save();
  g.translate(l.x, l.y + l.lead + down);
  g.rotate((l.turn * Math.PI) / 180);
  g.scale(l.size, l.size);
  g.beginPath();
  g.roundRect(-4, -2, 8, 15, 2);
  g.fill();
  const glass = new Path2D("M-3.4 13C-3.6 17 -9 19.500 -9 25.500C-9 31.500 -5 35.500 0 35.500S9 31.500 9 25.500C9 19.500 3.600 17 3.400 13Z");
  g.globalAlpha = 0.2;
  g.fill(glass);
  g.globalAlpha = 0.4;
  g.lineWidth = 1.7;
  g.stroke(glass);
  g.restore();
}

/**
 * The bloom round the lamps, as it is seen: the light of all of them is added up first, and only then turned into a colour,
 * the way a photograph does it. So where two of them meet there is simply more light, and never an edge.
 */
export function drawGlow(to: HTMLCanvasElement, hung: Hung) {
  const [w, h] = [1600, Math.ceil(hung.foot + GLOW.reach - 6 - GLOW.top)];
  const { reach } = GLOW;
  const sum = new Float32Array(w * h);
  const size = hung.lamps[0]?.size ?? 1;
  const across = reach * 2 + 1;
  const one = new Float32Array(across * across);
  for (let y = -reach; y <= reach; y++)
    for (let x = -reach; x <= reach; x++) {
      const d = Math.hypot(x, y);
      if (d >= reach) continue;
      const edge = (1 - (d / reach) ** 2) ** 2;
      // the socket is in the way of what would go up
      const up = 1 - 0.4 * Math.max(0, -y / (d + 3)) ** 2;
      one[(y + reach) * across + x + reach] = (0.42 / (1 + (d / 7) ** 2) + 0.24 / (1 + (d / 20) ** 2) ** 1.2) * edge * up * size ** 1.4;
    }
  for (const l of hung.lamps) {
    const cx = Math.round(l.x);
    const cy = Math.round(l.y + l.lead + 24.5 * l.size - GLOW.top);
    for (let y = Math.max(0, cy - reach); y <= Math.min(h - 1, cy + reach); y++) {
      const from = (y - cy + reach) * across - cx + reach;
      const row = y * w;
      for (let x = Math.max(0, cx - reach); x <= Math.min(w - 1, cx + reach); x++) sum[row + x]! += one[from + x]!;
    }
  }
  to.width = w;
  to.height = h;
  const g = to.getContext("2d")!;
  const px = g.createImageData(w, h);
  // what each amount of light looks like, looked up and not worked out for every one of half a million spots
  const steps = 2048;
  const most = 4;
  const looks = Array.from({ length: steps + 1 }, (_, i) => {
    const c = [1, 0.6, 0.22].map((k) => 1 - Math.exp(((-i * most) / steps) * k * 1.1));
    const a = c[0] || 1;
    return [...c.map((k) => (k / a) ** (1 / 2.2) * 255), c[0]! * 255] as [number, number, number, number];
  });
  for (let i = 0; i < sum.length; i++) {
    const v = sum[i]!;
    if (v < 0.001) continue;
    const c = looks[Math.min(steps, Math.ceil((v / most) * steps))]!;
    px.data[i * 4] = c[0];
    px.data[i * 4 + 1] = c[1];
    px.data[i * 4 + 2] = c[2];
    px.data[i * 4 + 3] = c[3] + Math.random() - 0.5; // without this, so faint a light would show as rings
  }
  g.putImageData(px, 0, 0);
}

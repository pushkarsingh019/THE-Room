// An emoji as a sticker: printed on white vinyl, cut out with an even margin round it, and stuck on the wall by hand, so
// that one edge has not quite gone down. It is drawn once on this device, from the device's own emoji, and kept.

export interface CutOut {
  /** The picture, square. */
  url: string;
  /** Its outline in thousandths of the picture's size, round the middle; for the room's light (silhouette.ts). */
  path: Path2D;
}

const made = new Map<string, CutOut>();
const asked = new Map<string, Promise<CutOut>>();
const waiting: (() => void)[] = [];
let busy = false;
const watchers = new Set<() => void>();

/** The sticker, if it has been cut already. `size` is how many dots across: large for the wall, small for the drawer and the box. */
export const cutAlready = (emoji: string, size: number) => made.get(`${size} ${emoji}`);

/** Cutting one out takes a slow computer a tenth of a second. So they are cut one after another, whenever there is a moment. */
export function cutOut(emoji: string, size: number): Promise<CutOut> {
  const key = `${size} ${emoji}`;
  let c = asked.get(key);
  if (!c) {
    if (asked.size > 200) {
      asked.clear();
      made.clear();
    }
    c = new Promise((done) => {
      waiting.push(() => {
        const it = cut(emoji, size);
        made.set(key, it);
        done(it);
        for (const w of watchers) w();
      });
    });
    asked.set(key, c);
    if (!busy) soon();
  }
  return c;
}

/** Tells when another one has been cut. */
export function onCut(cb: () => void) {
  watchers.add(cb);
  return () => void watchers.delete(cb);
}

function soon() {
  const next = waiting.shift();
  busy = !!next;
  if (!next) return;
  const go = () => {
    try {
      next();
    } finally {
      soon();
    }
  };
  // (not every Safari says when it has a moment)
  if ("requestIdleCallback" in globalThis) requestIdleCallback(go, { timeout: 400 });
  else setTimeout(go, 30);
}

function cut(emoji: string, n: number): CutOut {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = n;
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  const margin = 0.042 * n; // the white round the print
  const soft = 0.055 * n; // how wide a notch has to be for the knife to go into it
  const wide = n - 2 * (margin + 0.038 * n); // and room for the shadow under the edge that lifts
  const print = printed(g, emoji, n, wide) ?? printed(g, "✦", n, wide)!;

  // The knife follows the print at a distance: out by more than the margin, and back again, which leaves only soft bends.
  // It goes round the outside only; what the print leaves open in its middle stays white. (All this on a slightly larger
  // sheet, so that there is an outside everywhere.)
  const q = Math.ceil(margin + soft);
  const m = n + 2 * q;
  const inkAt = new Uint8Array(m * m);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (print.data[(y * n + x) * 4 + 3]! > 90) inkAt[(y + q) * m + x + q] = 1;
  const near = distance(m, inkAt);
  const outer = new Uint8Array(m * m);
  const todo = [0];
  outer[0] = 1;
  while (todo.length) {
    const i = todo.pop()!;
    const x = i % m;
    for (const j of [x > 0 ? i - 1 : -1, x < m - 1 ? i + 1 : -1, i - m, i + m]) {
      if (j < 0 || j >= outer.length || outer[j] || near[j]! <= margin + soft) continue;
      outer[j] = 1;
      todo.push(j);
    }
  }
  const far = blurred(distance(m, outer), m);
  const inside = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) inside[y * n + x] = far[(y + q) * m + x + q]! - soft;

  // Which edge lifts: always one of the lower ones, another for each emoji.
  let seed = 0;
  for (const ch of emoji) seed = (seed * 31 + ch.codePointAt(0)!) % 997;
  const lean = 0.5 + (seed % 7) * 0.27; // from right-hand side, down, to the left
  const [ux, uy] = [Math.cos(lean), Math.sin(lean)];
  let reach = -Infinity;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (inside[y * n + x]! > 0) reach = Math.max(reach, x * ux + y * uy);
  const fold = 0.2 * n; // how far in from that edge it is loose

  const out = g.createImageData(n, n);
  const [p, o] = [print.data, out.data];
  const bell = (v: number, wide: number) => Math.exp(-((v / wide) ** 2));
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const i = y * n + x;
      const d = inside[i]!;
      if (d < -0.045 * n) continue;
      const loose = Math.max(0, 1 - (reach - (x * ux + y * uy)) / fold);
      const solid = Math.min(1, Math.max(0, d + 0.5));
      // the wall in the shadow of the loose edge
      const under = solid < 1 && loose > 0 ? 0.42 * Math.min(1, loose * 1.5) * bell(Math.min(0, d), 0.018 * n) * (1 - solid) : 0;
      const a = solid + under;
      if (a < 0.004) continue;
      // vinyl is satin: a broad soft band of light, where it lies flat
      const across = (x + y * 0.55) / n;
      const sheen = 0.5 * bell(across - 0.47, 0.2) + 0.5 * bell(across - 1.02, 0.09);
      let light = 0.945 + 0.02 * sheen - 0.012 * (y / n);
      if (d < 0.02 * n) {
        // it has a hair of thickness: its upper edge takes the light, its lower one turns away from it
        const slope = inside[Math.min(n - 1, y + 1) * n + x]! - inside[Math.max(0, y - 1) * n + x]!;
        light += (slope > 0 ? 0.025 : 0.085) * slope * Math.exp(-Math.max(0, d) / (0.0042 * n));
      }
      let gloss = 0.05 * sheen;
      if (loose > 0) {
        // where it begins to lift there is a faint hollow, and then the loose part leans up into the light
        light += 0.055 * loose ** 1.5 - 0.075 * bell(loose - 0.14, 0.12);
        gloss += 0.3 * bell(loose - 0.52, 0.16) * Math.min(1, Math.max(0, d) / (0.02 * n));
      }
      const k = i * 4;
      const ink = p[k + 3]! / 255;
      // ink on vinyl is never as loud as on a screen
      const grey = 9 + 0.0945 * (0.3 * p[k]! + 0.59 * p[k + 1]! + 0.11 * p[k + 2]!);
      const lay = (c: number, paper: number, wall: number) => {
        const v = (paper + (grey + 0.85 * p[k + c]! - paper) * ink) * light;
        o[k + c] = ((v + (255 - v) * gloss) * solid + wall * under) / a;
      };
      lay(0, 255, 44);
      lay(1, 253, 27);
      lay(2, 248, 14);
      o[k + 3] = 255 * a;
    }
  }
  g.putImageData(out, 0, 0);
  return { url: canvas.toDataURL("image/webp", 0.92), path: around(inside, n) };
}

/** The emoji by itself, as large as `wide`, in the middle; null when this device has nothing to draw for it. */
function printed(g: CanvasRenderingContext2D, emoji: string, n: number, wide: number): ImageData | null {
  let [px, dx, dy] = [n * 0.6, 0, 0];
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillStyle = emoji === "✦" ? "#b9862f" : "#33291f"; // (only for signs that have no colour of their own)
  for (let round = 0; ; round++) {
    g.clearRect(0, 0, n, n);
    g.font = `${px}px "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji", sans-serif`;
    g.fillText(emoji, n / 2 + dx, n / 2 + dy);
    const im = g.getImageData(0, 0, n, n);
    if (round === 2) return im;
    let [x0, y0, x1, y1] = [n, n, -1, -1];
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        if (im.data[(y * n + x) * 4 + 3]! < 40) continue;
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
    }
    if (x1 < 0) return null;
    const k = wide / Math.max(x1 - x0 + 1, y1 - y0 + 1);
    [px, dx, dy] = [px * k, (dx + n / 2 - (x0 + x1 + 1) / 2) * k, (dy + n / 2 - (y0 + y1 + 1) / 2) * k];
  }
}

/** How far every dot is from the nearest one that is `on` (Felzenszwalb and Huttenlocher's way: down the columns, then along the rows). */
function distance(n: number, on: Uint8Array): Float32Array {
  const f = new Float32Array(n * n);
  for (let i = 0; i < f.length; i++) f[i] = on[i] ? 0 : 1e9;
  const line = new Float32Array(n);
  const at = new Int32Array(n);
  const from = new Float32Array(n + 1);
  const pass = (start: number, step: number) => {
    let k = 0;
    at[0] = 0;
    from[0] = -Infinity;
    from[1] = Infinity;
    for (let q = 0; q < n; q++) line[q] = f[start + q * step]!;
    for (let q = 1; q < n; q++) {
      let s: number;
      do {
        const v = at[k]!;
        s = (line[q]! + q * q - line[v]! - v * v) / (2 * (q - v));
      } while (s <= from[k]! && --k >= 0);
      at[++k] = q;
      from[k] = s;
      from[k + 1] = Infinity;
    }
    k = 0;
    for (let q = 0; q < n; q++) {
      while (from[k + 1]! < q) k++;
      f[start + q * step] = (q - at[k]!) ** 2 + line[at[k]!]!;
    }
  };
  for (let x = 0; x < n; x++) pass(x, n);
  for (let y = 0; y < n; y++) pass(y * n, 1);
  for (let i = 0; i < f.length; i++) f[i] = Math.sqrt(f[i]!);
  return f;
}

/** Takes the steps out of a distance that was measured from dot to dot. */
function blurred(f: Float32Array, n: number): Float32Array {
  const out = f.slice();
  for (let y = 1; y < n - 1; y++) {
    for (let x = 1; x < n - 1; x++) {
      const i = y * n + x;
      out[i] = (f[i]! * 4 + (f[i - 1]! + f[i + 1]! + f[i - n]! + f[i + n]!) * 2 + f[i - n - 1]! + f[i - n + 1]! + f[i + n - 1]! + f[i + n + 1]!) / 16;
    }
  }
  return out;
}

// which sides of a square of four dots the outline enters and leaves by, for each way they can lie in or out (0 is the
// upper side, then round with the clock)
const WALK = [[], [3, 2], [2, 1], [3, 1], [1, 0], [3, 0, 1, 2], [2, 0], [3, 0], [0, 3], [0, 2], [0, 1, 2, 3], [0, 1], [1, 3], [1, 2], [2, 3], []];

/** The outline as a path that runs with the clock, and against it round a hole. */
function around(inside: Float32Array, n: number): Path2D {
  const step = Math.max(1, Math.round(n / 110)); // light is soft: not every dot is asked
  const m = Math.floor((n - 1) / step);
  const at = (x: number, y: number) => inside[y * step * n + x * step]!;
  const next = new Map<number, number>();
  const where = new Map<number, [number, number]>();
  for (let y = 0; y < m; y++) {
    for (let x = 0; x < m; x++) {
      const [a, b, c, d] = [at(x, y), at(x + 1, y), at(x + 1, y + 1), at(x, y + 1)];
      const walk = WALK[(a > 0 ? 8 : 0) + (b > 0 ? 4 : 0) + (c > 0 ? 2 : 0) + (d > 0 ? 1 : 0)]!;
      const side = (s: number) => {
        const [sx, sy, up, p, q] = ([[x, y, 0, a, b], [x + 1, y, 1, b, c], [x, y + 1, 0, d, c], [x, y, 1, a, d]] as const)[s]!;
        const key = ((sy * (m + 2) + sx) << 1) | up;
        const t = p / (p - q);
        const put = (v: number) => ((v * step + 0.5) / n) * 1000 - 500;
        where.set(key, [put(sx + (up ? 0 : t)), put(sy + (up ? t : 0))]);
        return key;
      };
      for (let i = 0; i < walk.length; i += 2) next.set(side(walk[i]!), side(walk[i + 1]!));
    }
  }
  const path = new Path2D();
  for (const [first] of next) {
    let k: number | undefined = first;
    if (!next.has(first)) continue;
    path.moveTo(...where.get(first)!);
    while ((k = take(next, k!)) !== undefined && k !== first) path.lineTo(...where.get(k)!);
    path.closePath();
  }
  return path;
}

function take(next: Map<number, number>, k: number): number | undefined {
  const to = next.get(k);
  next.delete(k);
  return to;
}

// Somebody, cut out of card. Their picture is kept as two halves of one image, because the plainest kind of picture (which
// every browser can make) knows nothing of see-through: above how much of it is them, in grey, and below what they look like.
// Black is nothing, half way is the card they are cut out of, which shows as a rim all round, and white is themselves.

/** How much of them is in it, in heads: across, down, and how much of that is over the top of the head. */
export const CUT = { wide: 4.6, tall: 3.9, above: 0.55 };
/** The sheet with the moving pictures. */
export const SHEET = { across: 5, down: 4, fps: 10 };
/** How wide a head is in each, in dots. */
export const DOTS = { still: 250, stir: 86 };
/** The card: how far it goes past them, in heads, and what colour it is. */
const RIM = 0.034;
const CARD = "#ece0c6";

export const cellOf = (head: number) => ({ w: Math.round(CUT.wide * head), h: Math.round(CUT.tall * head) });

const sheet = (w: number, h: number) => Object.assign(document.createElement("canvas"), { width: w, height: h });

/** Blur what is on or off, so that its edge can be taken a little further out, and round: as a knife would follow it. */
function soft(a: Float32Array, w: number, h: number, r: number): Float32Array {
  let from: Float32Array = a;
  let to: Float32Array = new Float32Array(a.length);
  const pass = (lines: number, long: number, line: number, step: number) => {
    const n = 2 * r + 1;
    for (let l = 0; l < lines; l++) {
      const s = l * line;
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += from[s + Math.min(long - 1, Math.max(0, i)) * step]!;
      for (let i = 0; i < long; i++) {
        to[s + i * step] = sum / n;
        sum += from[s + Math.min(long - 1, i + r + 1) * step]! - from[s + Math.max(0, i - r) * step]!;
      }
    }
    [from, to] = [to, from === a ? new Float32Array(a.length) : from];
  };
  for (let i = 0; i < 2; i++) {
    pass(h, w, w, 1);
    pass(w, h, 1, w);
  }
  return from;
}

/**
 * Lay somebody who was cut out (`from`, see-through round them) into a cell of a sheet. `at`: the part of `from` that is
 * wanted. The outline goes to (x, y), and what they look like to (x, y + under).
 */
export function lay(to: CanvasRenderingContext2D, from: CanvasImageSource, at: { x: number; y: number; w: number; h: number }, cell: { x: number; y: number; w: number; h: number; under: number; head: number }) {
  const { w, h } = cell;
  const c = sheet(w, h);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  const k = w / at.w;
  g.setTransform(k, 0, 0, h / at.h, -at.x * k, (-at.y * h) / at.h);
  g.drawImage(from, 0, 0);
  g.resetTransform();
  const pic = g.getImageData(0, 0, w, h);
  const a = new Float32Array(w * h);
  for (let i = 0; i < a.length; i++) a[i] = pic.data[i * 4 + 3]! / 255;
  const r = Math.max(1, Math.round(cell.head * RIM));
  const near = soft(a.map((v) => (v > 0.4 ? 1 : 0)), w, h, r);
  const mask = g.createImageData(w, h);
  for (let i = 0; i < a.length; i++) {
    const card = Math.min(1, Math.max(0, (near[i]! - 0.05) / 0.09));
    const v = Math.round(255 * Math.max(card * 0.5, card * 0.5 + a[i]! * 0.5));
    mask.data[i * 4] = mask.data[i * 4 + 1] = mask.data[i * 4 + 2] = v;
    mask.data[i * 4 + 3] = 255;
  }
  // what is under them is card, so that no dark line is left along their edge
  g.globalCompositeOperation = "destination-over";
  g.fillStyle = CARD;
  g.fillRect(0, 0, w, h);
  to.drawImage(c, cell.x, cell.y + cell.under);
  to.putImageData(mask, cell.x, cell.y);
  c.width = 0;
}

/** Something partly see-through as two halves, for a picture that cannot be. */
export function halves(c: HTMLCanvasElement): HTMLCanvasElement {
  const { width: w, height: h } = c;
  const out = sheet(w, h * 2);
  const g = out.getContext("2d")!;
  g.fillRect(0, 0, w, h);
  // (what shines through as white, and nothing as black)
  const mask = sheet(w, h);
  const m = mask.getContext("2d")!;
  m.drawImage(c, 0, 0);
  m.globalCompositeOperation = "source-in";
  m.fillStyle = "#fff";
  m.fillRect(0, 0, w, h);
  g.drawImage(mask, 0, 0);
  // (its colours go on a little past its edge: a picture made small this way smears one into the next)
  g.save();
  g.beginPath();
  g.rect(0, h, w, h);
  g.clip();
  for (let i = 6; i > 0; i--) for (const [dx, dy] of [[-i, 0], [i, 0], [0, -i], [0, i]] as const) g.drawImage(c, dx, h + dy);
  g.drawImage(c, 0, h);
  g.restore();
  mask.width = 0;
  return out;
}

/** And the other way round. */
export function whole(pic: CanvasImageSource & { width: number; height: number }): HTMLCanvasElement {
  const { width: w } = pic;
  const h = pic.height >> 1;
  const c = sheet(w, h);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.drawImage(pic, 0, 0, w, h, 0, 0, w, h);
  const mask = g.getImageData(0, 0, w, h).data;
  g.drawImage(pic, 0, h, w, h, 0, 0, w, h);
  const out = g.getImageData(0, 0, w, h);
  for (let i = 0; i < mask.length; i += 4) out.data[i + 3] = Math.max(0, Math.min(255, (mask[i]! - 8) * 1.06));
  g.putImageData(out, 0, 0);
  return c;
}

/**
 * Their portrait, as the painter does it for their door. Paint first: strokes that keep the edges (each spot takes the most
 * even of the eight fans round it), mixed in a few steps of light, and in stronger colours. Then the line, with a fine brush:
 * where something is darker than what is just beside it (lashes, brows, lips, the fall of the hair), and round all of it.
 */
export function painted(still: CanvasImageSource & { width: number; height: number }): HTMLCanvasElement {
  const [w, h] = [720, Math.round((720 * CUT.tall) / CUT.wide)];
  const c = sheet(w, h);
  const g = c.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  const half = still.height / 2;
  g.drawImage(still, 0, 0, still.width, half, 0, 0, w, h);
  const mask = g.getImageData(0, 0, w, h).data.slice();
  g.drawImage(still, 0, half, still.width, half, 0, 0, w, h);
  const pic = g.getImageData(0, 0, w, h);
  const all = w * h;
  const rgb = [0, 1, 2].map((n) => Float32Array.from({ length: all }, (_, i) => pic.data[i * 4 + n]!)) as [Float32Array, Float32Array, Float32Array];
  const grey = Float32Array.from({ length: all }, (_, i) => 0.3 * rgb[0][i]! + 0.59 * rgb[1][i]! + 0.11 * rgb[2][i]!);

  // the line: what is darker here than all round it
  const [thin, wide] = [soft(grey, w, h, 1), soft(grey, w, h, 4)];
  const ink = new Float32Array(all);
  for (let i = 0; i < all; i++) ink[i] = Math.min(1, Math.max(0, (wide[i]! - thin[i]! - 5) / 15));

  // the paint
  const R = 4;
  const FANS = Array.from({ length: 8 }, (_, k) => {
    const to: number[] = [];
    const [ax, ay] = [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)];
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) if (x * x + y * y <= R * R + 1 && (x || y ? (x * ax + y * ay) / Math.hypot(x, y) > 0.7 : true)) to.push(x, y);
    return to;
  });
  const out = g.createImageData(w, h);
  const best = [0, 0, 0];
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      const m = mask[i * 4]! / 255;
      const card = Math.min(1, Math.max(0, (m - 0.2) / 0.2));
      if (!card) continue;
      const on = Math.min(1, Math.max(0, (m - 0.6) / 0.25));
      if (on) {
        let least = Infinity;
        for (const fan of FANS) {
          let [r, gr, b, l, sq, n] = [0, 0, 0, 0, 0, 0];
          for (let k = 0; k < fan.length; k += 2) {
            const [px, py] = [x + fan[k]!, y + fan[k + 1]!];
            if (px < 0 || py < 0 || px >= w || py >= h) continue;
            const j = py * w + px;
            r += rgb[0][j]!;
            gr += rgb[1][j]!;
            b += rgb[2][j]!;
            l += grey[j]!;
            sq += grey[j]! * grey[j]!;
            n++;
          }
          const spread = sq / n - (l / n) ** 2;
          if (spread < least) {
            least = spread;
            best[0] = r / n;
            best[1] = gr / n;
            best[2] = b / n;
          }
        }
      }
      const light = 0.3 * best[0]! + 0.59 * best[1]! + 0.11 * best[2]!;
      const step = (Math.round(light / 20) * 20 - light) * 0.6;
      const line = on * (1 - 0.82 * ink[i]!);
      for (let n = 0; n < 3; n++) {
        const v = 128 + (light + (best[n]! - light) * 1.4 + step - 128) * 1.1 + 12;
        out.data[i * 4 + n] = v * line + [34, 18, 14][n]! * (1 - line);
      }
      out.data[i * 4 + 3] = 255 * card;
    }
  g.putImageData(out, 0, 0);
  return c;
}

export const toJpeg = (c: HTMLCanvasElement, quality: number) => new Promise<Blob>((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error("no picture came of it"))), "image/jpeg", quality));

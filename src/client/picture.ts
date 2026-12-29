// Plain arithmetic about the picture in a shared window: its shape on the wall, and the light it gives off.

/** The strip along the top of the window, in room units (styles.css draws the same). */
export const STRIP = 38;

/** The size of the thing on the wall for a picture of this shape, taking up about as much room as before. */
export function shapeFor(ar: number, area: number): { w: number; h: number } {
  const w = Math.max(260, Math.min(860, Math.sqrt(area * ar), 600 * ar));
  return { w: Math.round(w), h: Math.round(Math.max(182, Math.min(600, w / ar))) + STRIP };
}

const linear = Array.from({ length: 256 }, (_, i) => (i / 255) ** 2.2);

/** The light a picture gives off: its average colour, in linear light. Films are mostly dark, and eyes make up for that. */
export function lightOf(px: Uint8ClampedArray): [number, number, number] {
  let [r, g, b] = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) {
    r += linear[px[i]!]!;
    g += linear[px[i + 1]!]!;
    b += linear[px[i + 2]!]!;
  }
  const n = px.length / 4 || 1;
  const grey = (0.2126 * r + 0.7152 * g + 0.0722 * b) / n;
  const k = grey > 0 ? (1.3 * Math.sqrt(grey)) / grey / n : 0;
  return [r * k, g * k, b * k].map((v) => Math.min(1.6, v)) as [number, number, number];
}

/** Is there nothing but black in it? */
export function isBlack(px: Uint8ClampedArray): boolean {
  for (let i = 0; i < px.length; i += 4) if (px[i]! > 6 || px[i + 1]! > 6 || px[i + 2]! > 6) return false;
  return true;
}

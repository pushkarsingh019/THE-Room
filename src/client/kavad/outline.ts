// The outline of the shut box as it hangs on the wall, for the room's light on it (wall/silhouette.ts).
import { crestPoints, SIZES } from "./art/panels";

/** What of the world its picture shows (play.ts, box): this wide and high, and where its top is, in metres. */
const SEEN = { w: 1.5, h: 2.04, top: 1.96 };
const shapes = new Map<string, Path2D>();

export function boxShape(w: number, h: number): Path2D {
  const key = `${w} ${h}`;
  let p = shapes.get(key);
  if (p) return p;
  p = new Path2D();
  const k = w / SEEN.w;
  const at = (x: number, y: number) => [x * k, (SEEN.top - y) * (h / SEEN.h) - h / 2] as const;
  const crest = 1.345 + SIZES.crest.h / 1000;
  crestPoints(SIZES.crest.w, SIZES.crest.h, 48).forEach(([x, y], i) => p![i ? "lineTo" : "moveTo"](...at((x - SIZES.crest.w / 2) / 1000, crest - y / 1000)));
  for (const [x, y] of [[0.67, 1.35], [0.67, 1.26], [0.66, 1.26], [0.66, 0], [0.71, 0], [0.71, -0.04], [-0.71, -0.04], [-0.71, 0], [-0.66, 0], [-0.66, 1.26], [-0.67, 1.26], [-0.67, 1.35]] as const) p.lineTo(...at(x, y));
  p.closePath();
  if (shapes.size > 50) shapes.clear();
  shapes.set(key, p);
  return p;
}

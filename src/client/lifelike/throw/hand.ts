// Where a hand holds the marigold blanket, and whether it can still be seen where it came to lie. Pure numbers.
import { EYE_D, EYE_Y, EYE_Z, UNITS } from "../../../shared/camera";
import { LEAST, MOST, NX, NY, TASSEL } from "../../../shared/throw";
import type { V3 } from "../pieces/place";
import { CHIN, found, TABLE, type World } from "./world";

/** How far above the table a hand carries it, in metres. */
const UP = 0.26;
/** and no nearer to the eye than this */
const NEAR = -1.28;

/**
 * Where a hand holds it when it is seen at this point of the room: over the table, a good way above it; and past the
 * table's far edge, right over the crest of the sofa, so that it goes down on both sides of it and stays there, or over
 * the shoulders of whoever sits there. `far` is how far the hand has come, 0 to 1: at first it only plucks at it, to lay
 * a fold another way.
 */
export function reach(world: World, x: number, y: number, eye: V3, far = 1, from: V3 | null = null): V3 {
  const way: V3 = [(x - 800) / UNITS - eye[0], -eye[1], EYE_Z - (y - EYE_Y) / UNITS - eye[2]];
  const on = (t: number): V3 => [eye[0] + way[0] * t, eye[1] + way[1] * t, eye[2] + way[2] * t];
  const less = (a: number, b: number) => a + (b - a) * far;
  let p: V3;
  const down = way[2] < 0 ? (TABLE.top - eye[2]) / way[2] : Infinity;
  if (down < 1 && -on(down)[1] >= TABLE.far) {
    const up = less(Math.max(0.03, Math.min(UP, (from?.[2] ?? 0) - TABLE.top + 0.02)), UP);
    p = on((TABLE.top + up - eye[2]) / way[2]);
    // (close to whoever looks, the hand comes down to the table rather than out of the room)
    if (p[1] < NEAR) p = on((NEAR - eye[1]) / way[1]);
    p[2] = Math.max(p[2], TABLE.top + 0.03);
  } else {
    const [at] = on((-0.24 - eye[1]) / way[1]);
    const { out, up } = world.over(at);
    p = on((-less(from ? Math.min(0.6, -from[1] + 0.03) : out, out) - eye[1]) / way[1]);
    p[2] = Math.max(p[2], less(p[2], up));
  }
  // (over somebody it is held under their chin, wherever the hand is)
  for (const b of world.bodies) if (-p[1] < 0.75 && Math.abs(p[0] - b.x) < 0.24) p[2] = Math.min(p[2], b.top - CHIN - 0.03);
  // and not through anything that stands there
  world.noTable = true;
  for (let i = 0; i < 30 && world.at(p[0], p[1], p[2], 0.05); i++) p[2] += found.y === 0 && found.z < 0 ? 0 : 0.02;
  world.noTable = false;
  return p.map((v, c) => Math.min(MOST[c]! - 0.02, Math.max(LEAST[c]! + 0.03, v))) as V3;
}

/** How much of it can be seen over the table and past its edges, 0 to 1. (Down on the seat it would be lost to them.) */
export function inSight(at: Float32Array): number {
  let n = 0;
  let all = 0;
  for (let j = TASSEL; j < NY - TASSEL; j += 2)
    for (let i = 0; i < NX; i += 2) {
      const k = (j * NX + i) * 3;
      const [x, y, z] = [at[k]!, at[k + 1]!, at[k + 2]!];
      all++;
      if (-y >= TABLE.far) {
        if (z > TABLE.top - 0.01) n++;
        continue;
      }
      // (where the look at it goes over the table's far edge)
      const t = (EYE_D - TABLE.far) / (EYE_D + y);
      if (EYE_Z + (z - EYE_Z) * t > TABLE.top || Math.abs(x * t) > TABLE.x) n++;
    }
  return n / all;
}

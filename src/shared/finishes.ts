// The room's three finishes: the wall's paint, the sofa's cloth and the table's wood. Each can be another colour, and
// keeps its grain, its weave and its shading. Pure, so the browser and the decorating helper agree on them.
import type { FINISHES } from "./doc";

export type Finish = (typeof FINISHES)[number];

/** The colour each is on the average as it was made, in linear light (art/craft.py says the same). */
export const AS_MADE: Record<Finish, [number, number, number]> = { paint: [0.7, 0.655, 0.585], cloth: [0.36, 0.385, 0.345], wood: [0.36, 0.222, 0.122] };

/** What to multiply a finish by to make it this colour ("" is as it was made). */
export function repaint(finish: Finish, hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return [1, 1, 1];
  const n = parseInt(hex.slice(1), 16);
  const made = AS_MADE[finish];
  // (nothing in a room is blacker or whiter than paint can be)
  return [16, 8, 0].map((s, i) => Math.min(0.88, Math.max(0.012, (((n >> s) & 255) / 255) ** 2.2)) / made[i]!) as [number, number, number];
}

// Where a new kavad is hung, and how large it is there.
import type { Obj } from "../../shared/doc";

/** How large the shut box is on the wall, in room units. */
export const BOX = { w: 168, h: 168 * (2.04 / 1.5) };

/** Where on the wall it covers the least, and rather near the middle. */
export function freeSpot(objects: Obj[], w: number, h: number): { x: number; y: number } {
  const there = objects.filter((o) => !o.boxed && o.type !== "piece").map((o) => ({ x: o.x - 14, y: o.y - 14, w: o.w + 28, h: o.h + 28 + (o.type === "tile" ? 26 : 0), k: o.type === "tile" ? 4 : 1 }));
  let best = { x: 800, y: 250, cost: Infinity };
  for (let y = 90; y <= 560 - h; y += 20)
    for (let x = 130; x <= 1470 - w; x += 20) {
      const covers = there.reduce((sum, o) => sum + o.k * Math.max(0, Math.min(x + w, o.x + o.w) - Math.max(x, o.x)) * Math.max(0, Math.min(y + h, o.y + o.h) - Math.max(y, o.y)), 0);
      const cost = covers / (w * h) + Math.abs(x + w / 2 - 800) / 5000 + Math.abs(y + h / 2 - 250) / 3000;
      if (cost < best.cost) best = { x: x + w / 2, y: y + h / 2, cost };
    }
  return { x: best.x, y: best.y };
}

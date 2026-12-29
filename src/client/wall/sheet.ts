// How a sheet of paper hangs: which corner has come off the wall, whether it was once folded, what holds it, and the
// outline it has when you look straight at it. It is drawn from the thing's id, so that each one is a little different and
// always the same. The shape of the curl is written down twice, here and in art/paper.py: the two must agree.
import type { Obj } from "../../shared/doc";

/** A corner that curls: side 1 is the right one; where the curl begins, how far it turns, which way it points. */
type Curl = [side: 1 | -1, past: number, most: number, way: number];
const SHEETS: Record<string, { foot: number; curls: Curl[] }> = {
  one: { foot: 0.16, curls: [[1, 64, 1.2, 0.95]] },
  both: { foot: 0.14, curls: [[1, 56, 1, 0.9], [-1, 40, 0.8, 0.8]] },
  foot: { foot: 0.62, curls: [[-1, 34, 0.45, 0.8]] },
  print: { foot: 0.2, curls: [[1, 58, 0.5, 0.85], [-1, 50, 0.34, 0.8]] },
};
/** How much of a sheet keeps its size, however large it is: the corners at its foot, and the strip along its head. */
const CORNER = 110;
const TOP = 40;

/** The torn strips of tape, round their middle (printed by art/paper.py), and where they lie on the edge of the print. */
const TAPES = [
  "40.0,-14.5 40.2,-12.4 39.5,-10.3 41.6,-8.3 41.6,-6.3 38.8,-4.0 38.7,-1.9 39.2,0.1 40.4,2.1 39.2,4.3 40.0,6.3 42.7,8.3 42.0,10.4 -41.2,12.8 -39.5,10.6 -40.4,8.5 -39.3,6.4 -40.4,4.4 -40.7,2.3 -41.5,0.2 -41.9,-1.8 -39.6,-4.0 -40.0,-6.1 -38.5,-8.2 -38.1,-10.4",
  "37.9,-10.7 36.8,-8.7 37.8,-6.7 37.2,-4.7 35.1,-2.8 35.6,-0.8 36.2,1.3 37.2,3.3 36.4,5.3 36.8,7.3 38.1,9.3 36.6,11.3 35.6,13.3 -38.6,8.9 -39.1,6.9 -36.3,5.0 -35.5,3.0 -34.7,1.0 -35.4,-1.0 -34.3,-3.0 -33.9,-4.9 -36.1,-7.0 -35.6,-9.0 -35.1,-11.0 -33.2,-12.9",
  "43.5,-8.8 43.0,-6.8 43.1,-4.7 42.3,-2.7 43.6,-0.5 45.0,1.7 44.3,3.8 44.1,5.8 43.5,7.9 43.8,10.0 42.3,12.0 41.2,14.0 42.7,16.2 -43.7,7.0 -46.2,4.7 -44.5,2.7 -43.8,0.7 -43.5,-1.4 -44.1,-3.5 -43.4,-5.5 -41.6,-7.5 -43.9,-9.8 -44.5,-11.9 -44.4,-14.0 -43.7,-16.0",
];

export type Hang = {
  shape: keyof typeof SHEETS;
  /** turned over left to right */
  flip: boolean;
  /** smaller than its corners need: then they are smaller too */
  f: number;
  /** what holds it, how far from the middle that is, and which strip of tape */
  by: "pin" | "tape";
  at: number;
  tape: number;
  crease: "" | "across" | "down";
  /** where along the fold it is worn */
  worn: number;
  /** how far from level the words are, in degrees */
  tilt: number;
};

/** A row of even chances between 0 and 1, always the same for the same id. */
function chances(id: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507);
    h = Math.imul(h ^ (h >>> 13), 3266489909);
    return ((h ^= h >>> 16) >>> 0) / 4294967296;
  };
}

export function hang(o: Pick<Obj, "id" | "type" | "w" | "h">): Hang {
  const next = chances(o.id);
  const [a, b, c, d, e, g] = [next(), next(), next(), next(), next(), next()];
  const photo = o.type === "photo";
  return {
    shape: photo ? "print" : a < 0.45 ? "one" : a < 0.72 ? "both" : "foot",
    flip: b < 0.5,
    f: Math.min(1, o.w / (2 * CORNER), o.h / (TOP + CORNER)),
    by: photo && c > 0.2 ? "tape" : "pin",
    at: Math.round((d - 0.5) * Math.min(photo ? 44 : 34, o.w * 0.16)),
    tape: Math.floor(e * 3) % 3,
    crease: photo || g > 0.3 ? "" : g < 0.18 ? "across" : "down",
    worn: Math.floor(d * 256),
    tilt: (e - 0.5) * 1.5,
  };
}

/** Where a spot on the flat sheet comes to lie, seen from the front. */
function bent(x: number, y: number, w: number, h: number, f: number, shape: string): [number, number] {
  const { foot, curls } = SHEETS[shape]!;
  for (const [side, past, most, way] of curls) {
    const dx = side * Math.cos(way);
    const dy = Math.sin(way);
    const s = Math.max(0, (x - (side > 0 ? w : 0)) * dx + (y - h) * dy + past * f);
    const q = most * (s / (past * f)) ** 2;
    const less = s * (-(q ** 2) / 10 + q ** 4 / 216);
    x += less * dx;
    y += less * dy;
  }
  const s = Math.max(0, y - (h - CORNER * f));
  return [x, y - (s * (foot * (s / (CORNER * f)) ** 2) ** 2) / 10];
}

/** The sheet's outline, clockwise from its top left corner, as an SVG path in room units. */
export function outline(o: Pick<Obj, "id" | "type" | "w" | "h">): string {
  const { shape, flip, f } = hang(o);
  const { w, h } = o;
  // cut by hand: no side is quite straight
  const next = chances(o.id + "cut");
  const wave = () => {
    const [a, b, k] = [next() * 7, next() * 7, 0.3 + next() * 0.3];
    return (t: number) => (o.type === "photo" ? 0 : (0.5 + 0.3 * Math.sin(t * 5 + a) + 0.2 * Math.sin(t * 13 + b)) * k);
  };
  const [top, right, foot, left] = [wave(), wave(), wave(), wave()];
  const p: [number, number][] = [];
  // more spots where it bends
  const c = CORNER * f;
  const bend = Array.from({ length: 14 }, (_, i) => (c * (i + 1)) / 14);
  const down = [0, 0.3, 0.6, 1].map((t) => t * (h - c)).concat(bend.map((d) => h - c + d));
  const along = [0, ...bend, ...[0.25, 0.5, 0.75].map((t) => c + t * (w - 2 * c)), ...bend.map((d) => w - d).reverse(), w];
  for (let i = 0; i <= 8; i++) p.push([(i / 8) * w, top(i / 8)]);
  for (const y of down.slice(1)) p.push([w - right(y / h), y]);
  for (const x of along.slice(0, -1).reverse()) p.push([x, h - foot(x / w)]);
  for (const y of down.slice(1, -1).reverse()) p.push([left(y / h), y]);
  const at = p.map(([x, y]) => {
    const [bx, by] = bent(flip ? w - x : x, y, w, h, f, shape);
    return `${(flip ? w - bx : bx).toFixed(1)} ${by.toFixed(1)}`;
  });
  return `M${at.join("L")}Z`;
}

const known = new WeakMap<object, Path2D>();

/** The same outline round the thing's middle, with the tape that reaches past it, for laying the room's light on it. */
export function paperShape(o: Obj): Path2D {
  let p = known.get(o);
  if (!p) {
    known.set(o, (p = new Path2D()));
    p.addPath(new Path2D(outline(o)), new DOMMatrix().translate(-o.w / 2, -o.h / 2));
    const { by, at, tape } = hang(o);
    if (by === "tape" && TAPES[tape]) p.addPath(new Path2D(`M${TAPES[tape].replaceAll(" ", "L")}Z`), new DOMMatrix().translate(at, -o.h / 2));
  }
  return p;
}

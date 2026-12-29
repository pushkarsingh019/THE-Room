// How a drawing is kept: every shape under a key of its own ("e:" and its id), so two people drawing at the same moment
// are changing different things, and rubbing a shape out takes its key away.

/** A shape as the drawing editor has it. Only what matters here is named. */
export interface Shape {
  id: string;
  type: string;
  version: number;
  versionNonce: number;
  isDeleted: boolean;
  index?: string | null;
  points?: readonly (readonly [number, number])[];
  [more: string]: unknown;
}

/** The board is this big, in its own units, however large it hangs on the wall. */
export const BOARD = { w: 640, h: 420 };

/** What may be on the board. Not pictures (they belong on the wall) and not other sites' pages. */
const KINDS = new Set(["freedraw", "rectangle", "ellipse", "diamond", "line", "arrow", "text"]);
export const belongs = (e: { type?: unknown } | null | undefined): boolean => !!e && KINDS.has(e.type as string);

export const keyOf = (id: string) => `e:${id}`;
export const idOf = (key: string) => key.slice(2);
export const isShapeKey = (key: string) => key.startsWith("e:");

/** Which state of a shape this is. The editor gives it a new one with every change. */
export const mark = (e: Shape) => `${e.version}:${e.versionNonce}`;

const tenth = (n: number) => Math.round(n * 10) / 10;

/** A shape as the room keeps it: points to a tenth of a unit, finer than a hand or a screen, and not when it was drawn. */
export function toKeep(e: Shape): Shape {
  const { updated, ...rest } = e;
  void updated;
  return e.points ? { ...rest, points: e.points.map(([x, y]) => [tenth(x), tenth(y)] as const) } : rest;
}

/** The shapes in the room's state, lowest first. */
export function shapesIn(state: Record<string, unknown>): Shape[] {
  const out: Shape[] = [];
  for (const [k, v] of Object.entries(state)) {
    const e = v as Shape;
    if (isShapeKey(k) && belongs(e) && k === keyOf(e.id)) out.push(e);
  }
  return pile(out);
}

/** In the order they lie on each other. The same on both devices, also when two shapes were put in the same place at once. */
export function pile(shapes: Shape[]): Shape[] {
  return shapes.sort((a, b) => {
    const [x, y] = [a.index ?? "", b.index ?? ""];
    return x < y ? -1 : x > y ? 1 : a.id < b.id ? -1 : 1;
  });
}

/** Moving everything at once is more than can be sent in one go: cut it into pieces of about `most` characters. */
export function pieces(patch: Record<string, unknown>, most = 100_000): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  let size = Infinity;
  for (const [k, v] of Object.entries(patch)) {
    const more = JSON.stringify(v).length + k.length;
    if (size + more > most) {
      out.push({});
      size = 0;
    }
    out[out.length - 1]![k] = v;
    size += more;
  }
  return out;
}

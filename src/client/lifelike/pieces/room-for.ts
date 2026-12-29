// Where a piece can go: the place on a surface that a finger points at, keeping things out of each other, and finding a
// free place for something new. Pure: nothing here draws or changes anything.
import { EYE_Z } from "../../../shared/camera";
import { HEIGHT, PIECES, REACH, within, type PieceProps, type Standing, type Surface } from "../../../shared/pieces";
import { behind, inRoom, seenBy, standing, STEP, type V3 } from "./place";

/** The far edge of the table, out from the wall, and how high the sofa's back comes. */
const FAR_EDGE = 0.5;
const SOFA_TOP = 0.872;

/** What a piece takes up of what it stands on, life size, in its own metres: from and to across, from and to away from us. */
export type Foot = readonly [number, number, number, number];

/** Without its shape to go by: most things are narrower at the foot than they are above. */
export function guessFoot(kind: string): Foot {
  const [across, deep] = PIECES[kind]?.size ?? [0.2, 0.2];
  return [-across * 0.4, -deep * 0.4, across * 0.4, deep * 0.4];
}

/**
 * The place on a surface that is seen at this point of the picture, by an eye that may have moved. Kept within what
 * there is of the surface; at its edge a piece still follows the finger along it.
 */
export function pointedAt(eye: V3, on: Surface, x: number, y: number): Standing {
  const w = behind(x, y);
  if (on === "wall") return within({ on, u: w[0], v: w[2] });
  const drop = eye[2] - HEIGHT[on];
  const t = eye[2] > w[2] ? drop / (eye[2] - w[2]) : Infinity;
  // (at the height of the eye, or above it, the surface is never met: that is as far back as it goes)
  const v = t < 1 ? -eye[1] * (1 - t) : 0;
  const { v: out } = within({ on, u: 0, v });
  return within({ on, u: eye[0] + (w[0] - eye[0]) * ((-out - eye[1]) / -eye[1]), v: out });
}

/** Where the point it stands on is seen (on the wall, its middle), in room units. */
export const footSeen = (eye: V3, s: Standing) => seenBy(eye, s.on === "wall" ? [s.u, 0, s.v] : [s.u, -s.v, HEIGHT[s.on]]);

/** The surface a piece of this kind would go on at this point: the one that is seen there, if it can stand on that. */
export function surfaceAt(eye: V3, kind: string, y: number, now?: Surface): Surface {
  const can = PIECES[kind]?.on ?? ["table"];
  if (can.length === 1) return can[0]!;
  const edge = seenBy(eye, [0, -FAR_EDGE, HEIGHT.table]).y;
  const back = seenBy(eye, [0, 0, SOFA_TOP]).y;
  // (what stands on the table reaches up over its far edge, so a finger a little above it still means the table)
  const there: Surface = y > edge - (now === "table" ? 60 : 10) ? "table" : y > back ? "sofa" : "wall";
  return can.includes(there) ? there : now && can.includes(now) ? now : can[0]!;
}

/** A box on the table as seen from above, or on the wall as seen from the front. */
interface Plan {
  x: number;
  y: number;
  /** half its size each way, and which way its own "across" points */
  half: [number, number];
  way: [number, number];
}

export function planOf(p: Pick<PieceProps, "on" | "u" | "v" | "size" | "turn" | "kind">, foot: Foot): Plan {
  if (p.on === "wall") {
    const [across, , high] = PIECES[p.kind]?.size ?? [0.3, 0, 0.3];
    return { x: p.u, y: p.v, half: [(across * p.size) / 2, (high * p.size) / 2], way: [1, 0] };
  }
  const a = p.turn * STEP;
  const way: [number, number] = [Math.cos(a), Math.sin(a)];
  const [mx, my] = [((foot[0] + foot[2]) / 2) * p.size, ((foot[1] + foot[3]) / 2) * p.size];
  return {
    x: p.u + mx * way[0] - my * way[1],
    y: -p.v + mx * way[1] + my * way[0],
    half: [((foot[2] - foot[0]) / 2) * p.size, ((foot[3] - foot[1]) / 2) * p.size],
    way,
  };
}

/** The shortest way to move `a` so that it no longer touches `b`, or null when it does not. */
export function apart(a: Plan, b: Plan, gap = 0.004): [number, number] | null {
  let best: [number, number] | null = null;
  let least = Infinity;
  const [dx, dy] = [a.x - b.x, a.y - b.y];
  for (const [x, y] of [a.way, [-a.way[1], a.way[0]], b.way, [-b.way[1], b.way[0]]] as [number, number][]) {
    const along = (p: Plan) => p.half[0] * Math.abs(p.way[0] * x + p.way[1] * y) + p.half[1] * Math.abs(-p.way[1] * x + p.way[0] * y);
    const between = dx * x + dy * y;
    const over = along(a) + along(b) + gap - Math.abs(between);
    if (over <= 0) return null;
    if (over < least) {
      least = over;
      const s = between < 0 ? -over : over;
      best = [x * s, y * s];
    }
  }
  return best;
}

export type Taking = Pick<PieceProps, "on" | "u" | "v" | "size" | "turn" | "kind">;
const footOf = (foot: (kind: string) => Foot | null, kind: string) => foot(kind) ?? guessFoot(kind);

const touches = (p: Taking, others: Taking[], foot: (kind: string) => Foot | null) => {
  const mine = planOf(p, footOf(foot, p.kind));
  return others.some((o) => o.on === p.on && apart(mine, planOf(o, footOf(foot, o.kind)), 0));
};

/**
 * Where a piece ends up that is pushed to a place where something stands already: beside it. Null when there is no room
 * for it there at all. On the sofa things may lie over each other: cushions do.
 */
export function beside(p: Taking, others: Taking[], foot: (kind: string) => Foot | null): Standing | null {
  let at: Standing = within(p, p);
  if (p.on === "sofa") return at;
  const near = others.filter((o) => o.on === p.on).map((o) => planOf(o, footOf(foot, o.kind)));
  const f = footOf(foot, p.kind);
  for (let tries = 0; tries < 8; tries++) {
    const mine = planOf({ ...p, ...at }, f);
    const push = near.map((o) => apart(mine, o)).find((v) => v);
    if (!push) return at;
    at = within({ on: p.on, u: at.u + push[0], v: at.v + (p.on === "wall" ? push[1] : -push[1]) }, p);
  }
  if (!touches({ ...p, ...at }, others, foot)) return at;
  // Between two things it is pushed from one to the other. Then it goes to the nearest place that is free, if one is near.
  for (let far = 0.02; far <= 0.6; far += 0.02)
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * 2 * Math.PI;
      at = within({ on: p.on, u: p.u + Math.cos(a) * far, v: p.v + Math.sin(a) * far }, p);
      if (!touches({ ...p, ...at }, others, foot)) return at;
    }
  return null;
}

/**
 * A free place for something new, as near as can be to the middle of what is being looked at (`x`, in metres). `taken`
 * says what else is in the way there (a window or a note on the wall). Where everything is full, the place with the most
 * room round it.
 */
export function freePlace(p: Omit<Taking, "u" | "v">, others: Taking[], foot: (kind: string) => Foot | null, x: number, taken: (s: Standing) => boolean = () => false): Standing {
  const r = REACH[p.on];
  // things look best a little back from the edge, and not right in front of a face
  const good = p.on === "table" ? 0.86 : p.on === "sofa" ? 0.2 : EYE_Z + 0.35;
  let best: { s: Standing; far: number } | null = null;
  let roomy: { s: Standing; room: number } | null = null;
  const near = others.filter((o) => o.on === p.on);
  for (let u = r.u[0]; u <= r.u[1] + 1e-6; u += 0.06)
    for (let v = r.v[0]; v <= r.v[1] + 1e-6; v += 0.06) {
      const s = within({ on: p.on, u, v }, p);
      if (taken(s)) continue;
      const room = Math.min(...near.map((o) => (p.on === "sofa" ? Math.abs(o.u - s.u) : Math.hypot(o.u - s.u, o.v - s.v)))) - Math.abs(s.v - good) * 0.01;
      if (!roomy || room > roomy.room + 1e-6) roomy = { s, room };
      if (p.on === "sofa" ? room < 0.35 : touches({ ...p, ...s }, others, foot)) continue;
      const far = Math.abs(s.u - x) + Math.abs(s.v - good) * 1.4;
      if (!best || far < best.far) best = { s, far };
    }
  return (best ?? roomy)?.s ?? within({ on: p.on, u: x, v: good }, p);
}

/** Whether all of a piece is seen on the wall clear of these boxes (room units). */
export function hides(p: Taking, boxes: { x: number; y: number; w: number; h: number }[]): boolean {
  const s = standing({ ...p, turn: 0 } as PieceProps);
  const [across, , high] = PIECES[p.kind]?.size ?? [0.3, 0, 0.3];
  const eye: V3 = [0, -2.6, EYE_Z];
  const a = seenBy(eye, inRoom(s, [-across / 2, 0, high / 2]));
  const b = seenBy(eye, inRoom(s, [across / 2, 0, -high / 2]));
  return boxes.some((o) => a.x < o.x + o.w && b.x > o.x && a.y < o.y + o.h && b.y > o.y);
}

// The furniture: things that stand in the room rather than hang on the wall. A plant, a cup, a lamp, the record player.
// Everything here is pure, so the browser, the server and the decorating helper agree on where a thing can stand.
//
// A piece stands ON something, and its place is kept in metres there. Its box in room units (x, y, w, h) is only ever
// worked out from that, so that it always looks as big as it would from where we sit.
import { cleanHold, isShape, readShape, seenIn, type Hold } from "./throw";
import { EYE_D, EYE_Y, EYE_Z, HALF_W, TABLE_Z, UNITS } from "./camera";
import type { Doc, Obj, UserId } from "./doc";

/** What a piece can stand on. */
export type Surface = "table" | "sofa" | "wall";

/**
 * Where a piece is: `u` metres to the right of the middle of the room, and `v`
 *   on the table and the sofa: metres out from the wall, toward us
 *   on the wall: metres up from the floor
 * always of the point it stands on (the middle of its foot; on the wall, its middle).
 */
export interface Standing {
  on: Surface;
  u: number;
  v: number;
}

export interface PieceProps extends Standing {
  kind: string;
  /** how big it is, against life size */
  size: number;
  /** which way it is turned, in steps of 15 degrees: round to the left as seen from above; on the sofa and the wall, like a picture. 0 is as it was made */
  turn: number;
  /** the person whose colour it wears, for a kind that wears one */
  who?: UserId;
  /** a colour of its own (#rrggbb), for a kind that takes one; without it, it is as it was made */
  colour?: string;
  /** a light that is on, for a kind that gives light */
  lit?: boolean;
  /** a cloth: where every point of it lies (throw.ts). Without it, it is only now being dropped where it stands */
  shape?: string;
  /** a cloth that somebody has hold of right now */
  hold?: Hold;
}

export interface PieceKind {
  id: string;
  /** what the two of them would call it, in the drawer and to the decorating helper */
  name: string;
  /** more words it might be asked for by */
  also: string[];
  on: Surface[];
  /** life size in metres: across, deep, high */
  size: readonly [number, number, number];
  /** how many ways round it can be: 24 is all the way round, 1 for what has to stay straight */
  turns: number;
  /** it wears a person's colour */
  who?: boolean;
  /** each of the two has one of their own making, and not only of their own colour (see modelOf) */
  pair?: boolean;
  /** its colour can be chosen */
  colour?: boolean;
  /** it gives light, which can be on or off */
  light?: boolean;
  /** only one of these can be out at a time */
  single?: boolean;
  /** it stands on all of its width, and not on a foot in the middle of it */
  broad?: boolean;
  /** how big it is when it first comes into a room, where life size would be too much of it */
  first?: number;
  /** how small it can be, where that is less than SIZES says */
  least?: number;
  /** and how big, where that is less */
  most?: number;
  /** how far out from the wall it always is: a blanket hangs over the back of the sofa, and only moves along it */
  stays?: number;
  /** it is cloth: it lies however it fell, over anything, and is held by any point of it */
  falls?: boolean;
}

const kind = (k: Omit<PieceKind, "turns" | "also"> & Partial<Pick<PieceKind, "turns" | "also">>): PieceKind => ({ turns: 24, also: [], ...k });

/** Every kind of furniture there is. A kind the browser has no pictures of yet is simply not offered. */
export const PIECES: Record<string, PieceKind> = Object.fromEntries(
  [
    // what every room begins with
    kind({ id: "plant", name: "a leafy plant", also: ["pot plant", "calathea", "greenery"], on: ["table"], size: [0.354, 0.308, 0.421] }),
    kind({ id: "lamp", name: "a table lamp", also: ["light"], on: ["table"], size: [0.253, 0.251, 0.375], light: true }),
    // (two cups of chai from Rajasthan; "mug" is what they were when the first rooms were saved)
    kind({ id: "mug", name: "a cup of chai", also: ["cup", "mug", "chai", "tea", "coffee", "teacup"], on: ["table"], size: [0.11, 0.084, 0.091], who: true, pair: true }),
    kind({ id: "cushion", name: "a cushion", also: ["pillow"], on: ["sofa"], size: [0.42, 0.232, 0.346], who: true, pair: true, colour: true }),
    kind({ id: "record-player", name: "the record player", also: ["turntable", "vinyl", "music"], on: ["table"], size: [0.42, 0.35, 0.14], single: true, broad: true, first: 0.55, least: 0.4 }),
    kind({ id: "record-sleeve", name: "the record sleeve", also: ["album cover", "record cover", "sleeve stand"], on: ["table"], size: [0.315, 0.165, 0.289], single: true, first: 0.55, least: 0.4 }),
    // and what there is to decorate with
    kind({ id: "globe-lamp", name: "a globe lamp", also: ["night light", "round lamp"], on: ["table"], size: [0.163, 0.195, 0.255], light: true }),
    kind({ id: "candles", name: "candles", also: ["candlelight", "candlestick"], on: ["table"], size: [0.206, 0.172, 0.291], light: true }),
    kind({ id: "flowers", name: "a vase of tulips", also: ["flowers", "bouquet", "vase"], on: ["table"], size: [0.295, 0.232, 0.437] }),
    kind({ id: "snake-plant", name: "a snake plant", also: ["tall plant", "sansevieria"], on: ["table"], size: [0.212, 0.179, 0.52] }),
    kind({ id: "trailing-plant", name: "a trailing plant", also: ["pothos", "ivy", "hanging plant"], on: ["table"], size: [0.476, 0.325, 0.209] }),
    kind({ id: "succulent", name: "a little succulent", also: ["small plant", "haworthia", "cactus"], on: ["table"], size: [0.115, 0.112, 0.134] }),
    kind({ id: "books", name: "a stack of books", also: ["reading", "novels", "glasses"], on: ["table"], size: [0.263, 0.18, 0.162], broad: true }),
    kind({ id: "teapot", name: "a teapot", also: ["tea"], on: ["table"], size: [0.192, 0.155, 0.178] }),
    kind({ id: "fruit-bowl", name: "a bowl of fruit", also: ["fruit", "oranges", "pears"], on: ["table"], size: [0.279, 0.281, 0.162] }),
    kind({ id: "blanket", name: "a blanket", also: ["throw", "plaid"], on: ["sofa"], size: [0.457, 0.284, 0.365], turns: 1, colour: true, stays: 0.2 }),
    kind({ id: "throw", name: "the marigold blanket", also: ["our blanket", "the yellow blanket", "throw", "cotton throw", "cover"], on: ["sofa", "table"], size: [0.7, 0.4, 0.4], turns: 1, single: true, falls: true, least: 0.7, most: 1.2 }),
    kind({ id: "picture", name: "a framed print", also: ["picture", "painting", "art", "poster"], on: ["wall"], size: [0.344, 0.029, 0.443], turns: 1 }),
    kind({ id: "shelf", name: "a small shelf", also: ["wall shelf"], on: ["wall"], size: [0.56, 0.15, 0.352], turns: 1 }),
    kind({ id: "sconce", name: "a wall lamp", also: ["sconce", "wall light"], on: ["wall"], size: [0.167, 0.193, 0.285], turns: 1, light: true }),
  ].map((k) => [k.id, k]),
);

/** Which model a piece is seen as, by the name of its files: the kind itself, or for b's of a pair the other one of it. */
export const modelOf = (p: Pick<PieceProps, "kind" | "who">): string => (p.who === "b" && PIECES[p.kind]?.pair ? `${p.kind}-b` : p.kind);
/** The models there are of a kind. */
export const modelsOf = (kind: string): string[] => (PIECES[kind]?.pair ? [kind, `${kind}-b`] : [kind]);

// ---------------------------------------------------------------- where things can stand

/** What there is of each surface to stand on, in metres: from and to across, from and to in `v`. */
export const REACH: Record<Surface, { u: readonly [number, number]; v: readonly [number, number] }> = {
  // (nearer than this it is under the bar along the bottom of the screen)
  table: { u: [-1.06, 1.06], v: [0.54, 1.2] },
  sofa: { u: [-1.2, 1.2], v: [0.1, 0.4] },
  wall: { u: [-HALF_W + 0.05, HALF_W - 0.05], v: [0.95, 2.2] },
};
/** Where the table begins, out from the wall, and half of its length (art/table.py); and how much of the room to each side of its middle everybody can bring into view, in room units. */
const TABLE_FAR = 0.5;
const TABLE_HALF = 1.1;
const IN_VIEW = 760;
/** How high each surface is (art/things.py says the same). The sofa's seat is out of sight behind the table; this is where a cushion on it shows. */
export const HEIGHT: Record<"table" | "sofa", number> = { table: TABLE_Z, sofa: 0.6 };

export const SIZES = [0.5, 1.8] as const;
/** From how small to how big a kind can be. */
export const sizesOf = (kind: string) => [PIECES[kind]?.least ?? SIZES[0], PIECES[kind]?.most ?? SIZES[1]] as const;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const mm = (v: number) => Math.round(v * 1000) / 1000;

/** How much bigger something looks this far out from the wall than it would on it. */
export const nearness = (out: number) => EYE_D / (EYE_D - out);

/** Where a point in the room is seen, in room units: `u` across, `out` from the wall, `up` from the floor, in metres. */
export function seenAt(u: number, out: number, up: number): { x: number; y: number } {
  const k = nearness(out) * UNITS;
  return { x: 800 + u * k, y: EYE_Y + (EYE_Z - up) * k };
}

/** The other way round: the place on a surface that is seen at this point. Kept within what there is of the surface. */
export function standAt(on: Surface, x: number, y: number): Standing {
  let out = 0;
  let v = EYE_Z - (y - EYE_Y) / UNITS;
  if (on !== "wall") {
    // (at the height of the eye, or above it, the surface is never met: that is as far back as it goes)
    const drop = (EYE_Z - HEIGHT[on]) * UNITS;
    out = v = y - EYE_Y > drop ? EYE_D * (1 - drop / (y - EYE_Y)) : 0;
  }
  const at = within({ on, u: 0, v });
  out = on === "wall" ? 0 : at.v;
  return within({ on, u: (x - 800) / (nearness(out) * UNITS), v });
}

/**
 * Kept within what there is of a surface. On the table that is less the nearer to us it is: what is near is seen further
 * to the side, and past the edge of the room nobody could reach it. And what stands there (`it`) does not hang over the
 * end of the table, nor over its far side, where it would stand in the air.
 */
export function within(s: Standing, it?: { kind: string; size: number; turn?: number }): Standing {
  const r = REACH[s.on];
  let near = r.v[0];
  let far = r.u[1];
  let foot = 0;
  const is = it && s.on === "table" ? PIECES[it.kind] : undefined;
  if (it && is) {
    // (most things are narrower at the foot than they are above)
    const half = (it.size * (is.broad ? 1 : 0.6)) / 2;
    const [c, n] = [Math.abs(Math.cos(((it.turn ?? 0) * Math.PI) / 12)), Math.abs(Math.sin(((it.turn ?? 0) * Math.PI) / 12))];
    foot = (is.size[0] * c + is.size[1] * n) * half;
    near = Math.max(near, TABLE_FAR + (is.size[0] * n + is.size[1] * c) * half);
  }
  const v = clamp(s.v, near, r.v[1]);
  if (s.on === "table") {
    const seen = IN_VIEW / (UNITS * nearness(v));
    far = Math.min(far, seen, TABLE_HALF - foot);
  }
  return { on: s.on, u: mm(clamp(s.u, s.on === "table" ? -far : r.u[0], far)), v: mm(v) };
}

/** The same for a cloth, which has no other shape than the one it fell into. The last few are remembered: it is long to read. */
const boxes = new Map<string, { x: number; y: number; w: number; h: number }>();
function shapeBox(shape: string) {
  let b = boxes.get(shape);
  if (!b) {
    const s = seenIn(readShape(shape));
    const r2 = (v: number) => Math.round(v * 100) / 100;
    if (boxes.size > 7) boxes.delete(boxes.keys().next().value!);
    boxes.set(shape, (b = { x: r2(s.x), y: r2(s.y), w: r2(s.w), h: r2(s.h) }));
  }
  return { ...b };
}

/** The box a piece is seen in, in room units. */
export function pieceBox(p: PieceProps): { x: number; y: number; w: number; h: number } {
  if (p.shape) return shapeBox(p.shape);
  const [across, , high] = PIECES[p.kind]?.size ?? [0.3, 0.3, 0.3];
  const out = p.on === "wall" ? 0 : p.v;
  const k = nearness(out) * UNITS * p.size;
  const w = across * k;
  const h = high * k;
  const foot = seenAt(p.u, out, p.on === "wall" ? p.v - (high * p.size) / 2 : HEIGHT[p.on]);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  return { x: r2(foot.x - w / 2), y: r2(foot.y - h), w: r2(w), h: r2(h) };
}

const COLOUR = /^#[0-9a-fA-F]{6}$/;
const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

/** Only what a piece understands, made sane; null when it is not a piece at all. */
export function cleanPiece(incoming: Record<string, any>, existing: Record<string, any> = {}): PieceProps | null {
  const p: Record<string, any> = { ...existing };
  for (const k of ["kind", "on", "u", "v", "size", "turn", "who", "colour", "lit"]) if (Object.hasOwn(incoming, k)) p[k] = incoming[k];
  // what kind of thing it is never changes
  if (existing.kind && p.kind !== existing.kind) return null;
  if (typeof p.kind !== "string" || !Object.hasOwn(PIECES, p.kind)) return null;
  const is = PIECES[p.kind]!;
  p.on ??= is.on[0];
  if (!is.on.includes(p.on)) return null;
  if (!num(p.u) || !num(p.v)) return null;
  p.size ??= is.first ?? 1;
  p.turn ??= 0;
  if (!num(p.size) || !num(p.turn)) return null;
  const size = Math.round(clamp(p.size, ...sizesOf(p.kind)) * 100) / 100;
  const turn = ((Math.round(p.turn) % is.turns) + is.turns) % is.turns;
  const out: PieceProps = { kind: p.kind, ...within({ on: p.on, u: p.u, v: is.stays ?? p.v }, { kind: p.kind, size, turn }), size, turn };
  if (is.who && p.who != null) {
    if (p.who !== "a" && p.who !== "b") return null;
    out.who = p.who;
  }
  if (is.colour && p.colour != null) {
    if (typeof p.colour !== "string" || !COLOUR.test(p.colour)) return null;
    out.colour = p.colour.toLowerCase();
  }
  if (is.light) out.lit = p.lit === undefined ? true : !!p.lit;
  if (is.falls) {
    const has = (k: string) => Object.hasOwn(incoming, k);
    if (has("shape") && incoming.shape !== null && !isShape(incoming.shape)) return null;
    // (told only where it should be, it is dropped there, and lies as it falls)
    const shape = has("shape") ? incoming.shape : has("u") || has("v") || has("on") ? null : existing.shape;
    if (shape) out.shape = shape;
    const hold = has("hold") ? cleanHold(incoming.hold) : has("shape") ? null : existing.hold;
    if (hold) out.hold = hold;
  }
  return out;
}

export const isPiece = (o: Obj | undefined | null): o is Obj & { props: PieceProps } => o?.type === "piece";

/**
 * Whoever puts the record player in the box puts the sleeve in with it, and both come out again together. Not when the two
 * were parted before: a sleeve that was put away by itself, or taken out by itself, stays as it is. That can be told from
 * when each was put away. Given what the player was and what it is now, this is the sleeve as it should be, or null.
 */
export function goesAlong(doc: Doc, was: Obj, is: Obj): Obj | null {
  if (!isPiece(was) || was.props.kind !== "record-player" || was.boxed === is.boxed) return null;
  const sleeve = Object.values(doc.objects).find((o) => isPiece(o) && o.props.kind === "record-sleeve");
  return sleeve && sleeve.boxed === was.boxed ? { ...sleeve, boxed: is.boxed } : null;
}

/** A sleeve that is put away while the player is in the box already belongs to it again: put away when that was. */
export function putAwayAt(doc: Doc, o: Obj, now: number): number {
  if (o.boxed || !isPiece(o) || o.props.kind !== "record-sleeve") return now;
  return Object.values(doc.objects).find((p) => isPiece(p) && p.props.kind === "record-player")?.boxed ?? now;
}

// ---------------------------------------------------------------- what every room begins with

/** The furniture the room has had from the beginning. Each piece can be moved, put in the box and taken out again. */
const OWN: (Partial<PieceProps> & Standing & { id: string; kind: string; by: UserId })[] = [
  { id: "own-cushion-a", kind: "cushion", on: "sofa", u: -0.98, v: 0.2, who: "a", by: "a" },
  { id: "own-cushion-b", kind: "cushion", on: "sofa", u: 0.95, v: 0.2, turn: 1, who: "b", by: "b" },
  { id: "own-plant", kind: "plant", on: "table", u: -0.97, v: 0.7, by: "a" },
  { id: "own-lamp", kind: "lamp", on: "table", u: 0.97, v: 0.72, by: "b" },
  { id: "own-mug-a", kind: "mug", on: "table", u: -0.53, v: 0.99, turn: 2, who: "a", by: "a" },
  { id: "own-mug-b", kind: "mug", on: "table", u: 0.8, v: 0.99, turn: 11, who: "b", by: "b" },
  // (small, and at the side toward the back: the middle of the table is for the two of them)
  { id: "own-record-player", kind: "record-player", on: "table", u: 0.65, v: 0.63, turn: 23, by: "a" },
  { id: "own-record-sleeve", kind: "record-sleeve", on: "table", u: 0.45, v: 0.55, turn: 23, by: "a" },
];
/** Where the record player stood in every room at first, life size: that took too much of the table. */
const STOOD = { u: 0.5, v: 0.76, size: 1, turn: 0 };

/** Where the sleeve of its record stood while it was still a part of the player, from the middle of that, life size: to the right and toward the wall. */
const SLEEVE_STOOD = [-0.4, 0.09] as const;

/**
 * How often a room has been furnished: 1 put the furniture in, 2 made the record player smaller where nobody had touched
 * it, 3 made the sleeve a piece of its own, beside whichever player there was.
 */
const FURNISHED = 3;

/** How much of a thing on the wall furniture may stand in front of when it comes in: of a board, the edge does not matter. */
const mayHide = (o: Obj) => (o.type === "activity" ? 0.1 : 0.02);

/**
 * What somebody put on the wall hung in front of the painted furniture; the furniture that can be moved stands in front of
 * the wall. So that nothing they hung is suddenly behind a plant, a piece that would hide some of it comes in smaller, as
 * small as it can be. If that is not enough there is no place for it here, and it begins in the box (null).
 */
function besideWhatHangs(p: PieceProps, hung: Obj[]): PieceProps | null {
  if (p.on !== "table") return p;
  const [least] = sizesOf(p.kind);
  for (let size = p.size; size >= least - 1e-6; size -= 0.05) {
    const it = cleanPiece({ ...p, size })!;
    const b = pieceBox(it);
    const hides = hung.some((o) => {
      const [w, h] = [Math.min(b.x + b.w, o.x + o.w) - Math.max(b.x, o.x), Math.min(b.y + b.h, o.y + o.h) - Math.max(b.y, o.y)];
      return w > 0 && h > 0 && w * h > o.w * o.h * mayHide(o);
    });
    if (!hides) return it;
  }
  return null;
}

/**
 * Furnish a room that has not been furnished yet, once. A room from before there was furniture gets it too: until then
 * these things were part of the picture, and nobody should come in and find them gone. What changed about the furniture
 * since is made good once as well, but only for what is still as it was put there. `free` finds a free place beside others.
 */
export function furnish(doc: Doc, now: number, free: (p: PieceProps, others: PieceProps[]) => PieceProps = (p) => p, without: string[] = []): Doc {
  const done = doc.furnished ?? 0;
  if (done >= FURNISHED) return doc;
  const objects = { ...doc.objects };
  let z = 0;
  for (const o of Object.values(objects)) z = Math.max(z, o.z);
  if (done === 1) {
    const id = "own-record-player";
    const o = objects[id];
    if (isPiece(o) && Object.entries(STOOD).every(([k, v]) => o.props[k as keyof typeof STOOD] === v)) {
      const { id: _, by: __, ...first } = OWN.find((p) => p.id === id)!;
      const others = Object.values(objects).flatMap((x) => (isPiece(x) && !x.boxed && x.id !== id ? [x.props] : []));
      const props = free(cleanPiece(first)!, others);
      objects[id] = { ...o, ...pieceBox(props), props };
    }
  }
  if (done) {
    const all = Object.values(objects).filter(isPiece);
    const o = all.find((x) => x.props.kind === "record-player");
    if (o && !all.some((x) => x.props.kind === "record-sleeve")) {
      const { u, v, size, turn } = o.props;
      const [c, s] = [Math.cos((turn * Math.PI) / 12) * size, Math.sin((turn * Math.PI) / 12) * size];
      const [x, y] = SLEEVE_STOOD;
      const props = cleanPiece({ kind: "record-sleeve", on: "table", u: u + x * c - y * s, v: v - (x * s + y * c), size, turn })!;
      const id = "own-record-sleeve";
      objects[id] = { id, type: "piece", v: 1, ...pieceBox(props), rot: 0, z: ++z, by: o.by, at: now, boxed: o.boxed, props };
    }
    return { ...doc, objects, furnished: FURNISHED };
  }
  const hung = Object.values(objects).filter((o) => !o.boxed && !isPiece(o));
  for (const { id, by, ...p } of OWN) {
    if (Object.hasOwn(objects, id) || without.includes(p.kind)) continue;
    const first = cleanPiece(p)!;
    // (the sleeve stays with the player)
    const beside = p.kind === "record-sleeve" && objects["own-record-player"]?.boxed ? null : besideWhatHangs(first, hung);
    const props = beside ?? first;
    objects[id] = { id, type: "piece", v: 1, ...pieceBox(props), rot: 0, z: ++z, by, at: now, boxed: beside ? null : now, props };
  }
  return { ...doc, objects, furnished: FURNISHED };
}

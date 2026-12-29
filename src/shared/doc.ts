// The room document: the one thing both people share and the server keeps.
// Everything here is pure, so the browser and the server apply changes the same way.
import { cleanPiece, goesAlong, isPiece, pieceBox, putAwayAt, type PieceProps } from "./pieces";
import { bothWrote } from "./words";

export const ROOM_W = 1600;
export const ROOM_H = 1000;
/** Where the wall meets the floor, in room units from the top. */
export const FLOOR_Y = 800;

export const SCHEMA = 3;

export type UserId = "a" | "b";
export const USER_IDS: UserId[] = ["a", "b"];

export type ObjType = "tile" | "note" | "photo" | "sticker" | "activity" | "piece";
export const OBJ_TYPES: ObjType[] = ["tile", "note", "photo", "sticker", "activity", "piece"];

/** Current version of each shape. Bump one and add a migration below when its props change. */
export const TYPE_V: Record<ObjType, number> = { tile: 1, note: 1, photo: 1, sticker: 1, activity: 1, piece: 1 };

export interface Obj {
  id: string;
  type: ObjType | string; // unknown types are kept, never dropped
  v: number;
  x: number; // top-left, room units
  y: number;
  w: number;
  h: number;
  rot: number; // degrees
  z: number;
  by: UserId; // who added it — only they may erase it
  at: number; // when it was added
  boxed: number | null; // when it was put away, or null if it is out in the room
  props: Record<string, any>;
}

export interface Look {
  outside: string;
  ink: string;
  inkSoft: string;
  accent: string;
  surface: string;
  paper1: string;
  paper2: string;
  paper3: string;
  paper4: string;
  radius: number;
  body: string;
  hand: string;
  /** the wall's paint, the sofa's cloth and the table's wood (#rrggbb), or "" for as they were made */
  paint: string;
  cloth: string;
  wood: string;
}

/** The parts of the look that belong to the room itself. */
export const FINISHES = ["paint", "cloth", "wood"] as const;

// The wall and the floor are not here: their colour is the hour of day (see client/sky.ts).
export const DEFAULT_LOOK: Look = {
  outside: "#14121c",
  ink: "#14121c",
  inkSoft: "#55516a",
  accent: "#ff4a1c",
  surface: "#ffffff",
  paper1: "#ffe500",
  paper2: "#ff8fc7",
  paper3: "#3ddc84",
  paper4: "#5cc8ff",
  radius: 0,
  body: "Bricolage",
  hand: "Caveat",
  paint: "",
  cloth: "",
  wood: "",
};

/** The look every room had before the poster redesign (schema 2). A room still wearing it is given the new one. */
const SOFT_LOOK: Record<string, string | number> = {
  wall: "#f6ebdd",
  wallDeep: "#eedcc8",
  floor: "#d2a377",
  floorDeep: "#c08f62",
  trim: "#fdf7ee",
  outside: "#33282d",
  ink: "#4b3a34",
  inkSoft: "#93796c",
  accent: "#e0795c",
  surface: "#fffaf2",
  paper1: "#fff1b0",
  paper2: "#ffd9d2",
  paper3: "#d9edd3",
  paper4: "#d8e7f8",
  radius: 18,
  body: "Nunito",
  hand: "Caveat",
};

function posterLook(old: Record<string, any> | undefined): Look {
  const look: Record<string, any> = { ...DEFAULT_LOOK };
  // anything that had been changed from the old defaults is kept
  for (const [k, v] of Object.entries(old ?? {})) if (k in DEFAULT_LOOK && v !== SOFT_LOOK[k]) look[k] = v;
  if (look.body === "Nunito") look.body = "Bricolage";
  return look as Look;
}

const LOOK_FONTS = ["Bricolage", "Caveat", "system"];

export interface Doc {
  schema: number;
  name: string;
  look: Look;
  objects: Record<string, Obj>;
  /** The days (YYYY-MM-DD) on which both people were in the room at the same time. Only the room itself adds to it. */
  together: string[];
  /** the furniture has been put in (see pieces.ts). Added without a new schema: an older release keeps what it does not know. */
  furnished?: number;
}

/** Who is making a change: one of the two people, or the room itself. */
export type Who = UserId | "room";

export type Geo = Partial<Pick<Obj, "x" | "y" | "w" | "h" | "rot" | "z" | "boxed">>;

export type Op =
  | { op: "put"; obj: Obj }
  /** `baseText`: when a note's words are changed, the words the writer started from (see words.ts) */
  | { op: "patch"; id: string; set?: Geo; props?: Record<string, any>; baseText?: string; state?: Record<string, any>; expected?: Record<string, any> }
  | { op: "erase"; id: string }
  | { op: "look"; set: Partial<Look> }
  | { op: "name"; name: string }
  | { op: "together"; day: string };

export const LIMITS = {
  objects: 600,
  /** as much as anyone can write in one note */
  noteText: 4000,
  /** two people filling one note at the same moment may go past the end together: nobody's words are cut for it */
  noteTextMost: 8000,
  /** and on one slip of paper in the drawer of a kavad */
  slipText: 280,
  /** one picture, as it is sent */
  pictureBytes: 25 * 1024 * 1024,
  /** what one activity may keep: enough for a well-filled drawing board */
  stateBytes: 1024 * 1024,
  maxDocBytes: 4 * 1024 * 1024,
  minSize: 24,
  maxW: ROOM_W,
  maxH: ROOM_H,
};

// ---------------------------------------------------------------- helpers

export function newId(prefix = "o"): string {
  const bytes = new Uint8Array(9);
  crypto.getRandomValues(bytes);
  let s = "";
  for (const b of bytes) s += b.toString(36).padStart(2, "0");
  return `${prefix}_${s}`;
}

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Keep a shape's size sane and its centre inside the room, so nothing can be lost off the edge. */
export function fitInRoom<T extends { x: number; y: number; w: number; h: number; rot: number }>(g: T): T {
  const w = clamp(g.w, LIMITS.minSize, LIMITS.maxW);
  const h = clamp(g.h, LIMITS.minSize, LIMITS.maxH);
  const cx = clamp(g.x + w / 2, 0, ROOM_W);
  const cy = clamp(g.y + h / 2, 0, ROOM_H);
  let rot = g.rot % 360;
  if (rot > 180) rot -= 360;
  if (rot < -180) rot += 360;
  return { ...g, w: round2(w), h: round2(h), x: round2(cx - w / 2), y: round2(cy - h / 2), rot: round2(rot) };
}

export function topZ(doc: Doc): number {
  let z = 0;
  for (const o of Object.values(doc.objects)) if (!o.boxed && o.z > z) z = o.z;
  return z;
}

const COLOR = /^#[0-9a-fA-F]{6}$/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const utf8 = new TextEncoder();

function isPlainObject(v: unknown): v is Record<string, any> {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function hasUnsafeKey(v: unknown, depth = 0): boolean {
  if (depth > 12) return true; // Reject excessively deep nested payloads instead of silently accepting them
  if (!v || typeof v !== "object") return false;
  if (Array.isArray(v)) {
    for (let i = 0; i < v.length; i++) if (hasUnsafeKey(v[i], depth + 1)) return true;
    return false;
  }
  for (const k of Object.keys(v)) {
    if (UNSAFE_KEYS.has(k)) return true;
    if (hasUnsafeKey((v as Record<string, unknown>)[k], depth + 1)) return true;
  }
  return false;
}

/**
 * An activity's keys that start like this stand for things that come and go, such as one stroke on the drawing board.
 * Setting one to null takes it away altogether; any other key set to null stays, as null.
 */
export const COMES_AND_GOES = /^[eu]:/;

interface Written {
  text: string;
  bytes: number;
}
/** What has been written out already. Nothing in the room is ever changed in place, so this cannot go out of date. */
const written = new WeakMap<object, Written>();

/**
 * A value as it is saved: the same text JSON.stringify gives, and its size in UTF-8. It looks `deep` levels in and
 * remembers each part, so one new stroke on a full drawing board does not mean writing out every other stroke again.
 */
function write(v: unknown, deep: number): Written | null {
  const isObject = !!v && typeof v === "object";
  const before = isObject ? written.get(v) : undefined;
  if (before) return before;
  let out: Written;
  if (deep > 0 && isPlainObject(v)) {
    const parts: string[] = [];
    let bytes = 2;
    for (const k of Object.keys(v)) {
      const part = write(v[k], deep - 1);
      if (!part) continue; // JSON leaves out what is undefined
      const key = JSON.stringify(k);
      bytes += (/^[\x20-\x7e]*$/.test(key) ? key.length : utf8.encode(key).byteLength) + 1 + part.bytes + (parts.length ? 1 : 0);
      parts.push(`${key}:${part.text}`);
    }
    out = { text: `{${parts.join(",")}}`, bytes };
  } else {
    const text = JSON.stringify(v);
    if (text === undefined) return null;
    out = { text, bytes: utf8.encode(text).byteLength };
  }
  if (isObject) written.set(v, out);
  return out;
}

/** Whether two values would be saved as the same thing. Parts that were not replaced are not looked at. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!isPlainObject(a) || !isPlainObject(b)) return JSON.stringify(a) === JSON.stringify(b);
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]));
}

/** Only the props each shape understands, cleaned. Unknown shapes keep whatever they had. */
function cleanProps(type: string, incoming: Record<string, any>, existing: Record<string, any> = {}): Record<string, any> | null {
  if (!isPlainObject(incoming) || hasUnsafeKey(incoming)) return null;
  const p = { ...existing };
  const has = (k: string) => Object.prototype.hasOwnProperty.call(incoming, k);
  switch (type) {
    case "note": {
      if (has("text")) {
        if (typeof incoming.text !== "string") return null;
        p.text = incoming.text.slice(0, LIMITS.noteTextMost);
      }
      if (has("paper")) {
        if (![1, 2, 3, 4].includes(incoming.paper)) return null;
        p.paper = incoming.paper;
      }
      p.text ??= "";
      p.paper ??= 1;
      return p;
    }
    case "photo": {
      if (has("asset")) {
        // Photo asset is immutable once created so existing references cannot be swapped silently.
        if (existing.asset && incoming.asset !== existing.asset) return null;
        if (typeof incoming.asset !== "string" || !/^[a-z0-9]{8,40}\.[a-z0-9]{2,5}$/.test(incoming.asset)) return null;
        p.asset = incoming.asset;
      }
      if (has("ar")) {
        if (!num(incoming.ar) || incoming.ar <= 0) return null;
        p.ar = clamp(incoming.ar, 0.1, 10);
      }
      // A kavad (client/kavad/) is a photo as well, for whoever knows no more of it than that. This is when it was made.
      if (has("kavad")) {
        if (!num(incoming.kavad) || incoming.kavad <= 0) return null;
        p.kavad = incoming.kavad;
      }
      // what each of the two has put in its drawer
      if (has("slips")) {
        if (!isPlainObject(incoming.slips)) return null;
        const slips: Record<string, string> = { ...p.slips };
        for (const u of ["a", "b"]) {
          const words = incoming.slips[u];
          if (words === undefined) continue;
          if (typeof words !== "string") return null;
          if (words.trim()) slips[u] = words.slice(0, LIMITS.slipText);
          else delete slips[u];
        }
        if (Object.keys(slips).length) p.slips = slips;
        else delete p.slips;
      }
      if (!p.asset) return null;
      p.ar ??= 1;
      return p;
    }
    case "sticker": {
      if (has("kind")) {
        if (typeof incoming.kind !== "string" || incoming.kind.length > 40) return null;
        p.kind = incoming.kind;
      }
      if (!p.kind) return null;
      return p;
    }
    case "activity": {
      if (has("activity")) {
        if (typeof incoming.activity !== "string" || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(incoming.activity)) return null;
        p.activity = incoming.activity;
      }
      if (has("state")) {
        if (!isPlainObject(incoming.state) || hasUnsafeKey(incoming.state)) return null;
        p.state = incoming.state;
      }
      if (!p.activity) return null;
      p.state ??= {};
      if (write(p.state, 1)!.bytes > LIMITS.stateBytes) return null;
      return p;
    }
    case "piece":
      return cleanPiece(incoming, existing);
    case "tile":
      return existing; // a tile's props never change
    default:
      return existing;
  }
}

// ---------------------------------------------------------------- applying changes

export interface Applied {
  doc: Doc;
  ok: boolean;
  reason?: string;
  /** ids whose stored form differs from what the sender asked for (the sender should be corrected). */
  touched: string[];
}

const no = (doc: Doc, reason: string, id?: string): Applied => ({ doc, ok: false, reason, touched: id ? [id] : [] });

/**
 * Apply one change. Never mutates `doc`; returns a new one.
 * `who` is the person making the change and `now` the server's time.
 */
export function applyOp(doc: Doc, op: Op, who: Who, now: number): Applied {
  if (!isPlainObject(op)) return no(doc, "unknown change");
  if (who === "room") {
    // the room notices one thing by itself: a day the two of them were here together
    if (op.op !== "together" || typeof op.day !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(op.day)) return no(doc, "unknown change");
    if (doc.together.includes(op.day)) return { doc, ok: true, touched: [] };
    return { doc: { ...doc, together: [...doc.together, op.day].sort() }, ok: true, touched: [] };
  }
  switch (op.op) {
    case "put": {
      const o = op.obj;
      if (!isPlainObject(o) || typeof o.id !== "string" || !/^[a-zA-Z0-9_-]{2,48}$/.test(o.id)) return no(doc, "bad id");
      if (Object.hasOwn(doc.objects, o.id)) return no(doc, "exists", o.id);
      if (o.type === "tile" || !OBJ_TYPES.includes(o.type as ObjType)) return no(doc, "bad type");
      if (![o.x, o.y, o.w, o.h].every(num)) return no(doc, "bad geometry");
      if (Object.keys(doc.objects).length >= LIMITS.objects) return no(doc, "room is full");
      const props = cleanProps(o.type, o.props ?? {});
      if (!props) return no(doc, "bad props");
      const geo = o.type === "piece" ? { ...pieceBox(props as PieceProps), rot: 0 } : fitInRoom({ x: o.x, y: o.y, w: o.w, h: o.h, rot: num(o.rot) ? o.rot : 0 });
      const obj: Obj = {
        id: o.id,
        type: o.type,
        v: TYPE_V[o.type as ObjType],
        ...geo,
        z: topZ(doc) + 1, // a new thing always lands on top
        by: who,
        at: now,
        boxed: null,
        props,
      };
      return { doc: { ...doc, objects: { ...doc.objects, [obj.id]: obj } }, ok: true, touched: [obj.id] };
    }

    case "patch": {
      if (typeof op.id !== "string" || !/^[a-zA-Z0-9_-]{2,48}$/.test(op.id)) return no(doc, "bad id");
      const cur = Object.hasOwn(doc.objects, op.id) ? doc.objects[op.id] : undefined;
      if (!cur) return no(doc, "gone", op.id);
      let next: Obj = cur;
      if (op.set !== undefined) {
        if (!isPlainObject(op.set) || hasUnsafeKey(op.set)) return no(doc, "bad geometry", op.id);
        const s = op.set;
        for (const k of ["x", "y", "w", "h", "rot", "z"] as const) {
          if (Object.hasOwn(s, k) && !num(s[k])) return no(doc, "bad geometry", op.id);
        }
        const merged = { ...cur, ...pick(s, ["x", "y", "w", "h", "rot", "z"]) };
        next = { ...merged, ...fitInRoom(merged) };
        if (Object.hasOwn(s, "boxed")) {
          if (cur.type === "tile") return no(doc, "tiles stay in the room", op.id);
          next.boxed = s.boxed ? putAwayAt(doc, cur, now) : null;
        }
      }
      if (op.props !== undefined) {
        if (!isPlainObject(op.props) || Object.hasOwn(op.props, "state") || Object.hasOwn(op.props, "activity")) return no(doc, "bad props", op.id);
        if (op.baseText !== undefined && typeof op.baseText !== "string") return no(doc, "bad props", op.id);
        // the other person may have written in this note since the writer last saw it: put the change in, not over it
        const both = cur.type === "note" && op.baseText !== undefined && typeof op.props.text === "string";
        const wanted = both ? { ...op.props, text: bothWrote(op.baseText!, op.props.text, cur.props.text ?? "", who === "a").text } : op.props;
        const props = cleanProps(cur.type, wanted, next.props);
        if (!props) return no(doc, "bad props", op.id);
        next = { ...next, props };
      }
      if (op.state !== undefined) {
        if (cur.type !== "activity" || !isPlainObject(op.state) || hasUnsafeKey(op.state, 1)) return no(doc, "bad state", op.id);
        if (op.expected !== undefined) {
          if (!isPlainObject(op.expected) || hasUnsafeKey(op.expected)) return no(doc, "bad expected", op.id);
          const curState = next.props.state ?? {};
          for (const [k, want] of Object.entries(op.expected)) {
            const actual = Object.hasOwn(curState, k) ? curState[k] : undefined;
            if (want === null) {
              if (actual !== undefined && actual !== null) return no(doc, "stale state", op.id);
            } else if (JSON.stringify(actual) !== JSON.stringify(want)) {
              return no(doc, "stale state", op.id);
            }
          }
        }
        // what was there was checked when it was put there, so only what is new needs looking at
        const state: Record<string, any> = { ...(next.props.state ?? {}), ...op.state };
        for (const k of Object.keys(op.state)) if (op.state[k] === null && COMES_AND_GOES.test(k)) delete state[k];
        if (write(state, 1)!.bytes > LIMITS.stateBytes) return no(doc, "state too large", op.id);
        next = { ...next, props: { ...next.props, state } };
      }
      // where a piece is seen follows from where it stands, and from nothing else
      if (isPiece(next)) next = { ...next, ...pieceBox(next.props), rot: 0 };
      if (next === cur) return { doc, ok: true, touched: [] };
      const exact = !op.set || sameGeo(op.set, next);
      if (
        next.x === cur.x &&
        next.y === cur.y &&
        next.w === cur.w &&
        next.h === cur.h &&
        next.rot === cur.rot &&
        next.z === cur.z &&
        next.boxed === cur.boxed &&
        same(next.props, cur.props)
      ) {
        return { doc, ok: true, touched: exact ? [] : [cur.id] };
      }
      const along = goesAlong(doc, cur, next);
      return { doc: { ...doc, objects: { ...doc.objects, [cur.id]: next, ...(along ? { [along.id]: along } : {}) } }, ok: true, touched: exact ? [] : [cur.id] };
    }

    case "erase": {
      if (typeof op.id !== "string" || !/^[a-zA-Z0-9_-]{2,48}$/.test(op.id)) return no(doc, "bad id");
      const cur = Object.hasOwn(doc.objects, op.id) ? doc.objects[op.id] : undefined;
      if (!cur) return { doc, ok: true, touched: [] };
      if (cur.type === "tile") return no(doc, "tiles stay in the room", op.id);
      if (cur.by !== who) return no(doc, "only the person who added this can erase it", op.id);
      const objects = { ...doc.objects };
      delete objects[op.id];
      return { doc: { ...doc, objects }, ok: true, touched: [] };
    }

    case "look": {
      if (!isPlainObject(op.set) || hasUnsafeKey(op.set)) return no(doc, "bad look");
      const look = { ...doc.look } as any;
      for (const [k, v] of Object.entries(op.set)) {
        if (!Object.hasOwn(DEFAULT_LOOK, k)) return no(doc, "bad look");
        if (k === "radius") {
          if (!num(v)) return no(doc, "bad look");
          look.radius = clamp(v, 0, 40);
        } else if (k === "body" || k === "hand") {
          if (!LOOK_FONTS.includes(v as string)) return no(doc, "bad look");
          look[k] = v;
        } else {
          const bare = v === "" && (FINISHES as readonly string[]).includes(k);
          if (typeof v !== "string" || !(bare || COLOR.test(v))) return no(doc, "bad look");
          look[k] = v.toLowerCase();
        }
      }
      return { doc: { ...doc, look }, ok: true, touched: [] };
    }

    case "name": {
      if (typeof op.name !== "string" || !op.name.trim()) return no(doc, "bad name");
      return { doc: { ...doc, name: op.name.trim().slice(0, 60) }, ok: true, touched: [] };
    }

    default:
      return no(doc, "unknown change");
  }
}

/** The room, its things, one thing, its props, an activity's state. */
const LEVELS = 5;

/** The whole room as it is saved (exactly what JSON.stringify would give). */
export function docText(doc: Doc): string {
  return write(doc, LEVELS)!.text;
}

export function docBytes(doc: Doc): number {
  return write(doc, LEVELS)!.bytes;
}

/**
 * Apply an ordered batch of ops in a single pass, cloning `doc.objects` at most once across consecutive `patch` ops
 * (puts/erases delegate to `applyOp` for full validation and z-order invariants).
 */
export function projectOps(doc: Doc, ops: Iterable<Op>, who: Who, now: number): Doc {
  let objects: Record<string, Obj> | null = null;
  let curDoc: Doc = doc;
  const ensureOwnedObjects = (): Record<string, Obj> => {
    if (!objects) objects = { ...curDoc.objects };
    return objects;
  };
  for (const op of ops) {
    // Fast path for ordinary patches: mutate our single owned shallow clone of `objects` in place
    // (what is put away or taken out may take something else along)
    if (op.op === "patch" && op.set?.boxed === undefined) {
      const src = objects ?? curDoc.objects;
      const curObj = Object.hasOwn(src, op.id) ? src[op.id] : undefined;
      if (curObj) {
        const res = applyOp({ ...curDoc, objects: { [op.id]: curObj } }, op, who, now);
        if (res.ok && res.doc.objects[op.id] && res.doc.objects[op.id] !== curObj) {
          ensureOwnedObjects()[op.id] = res.doc.objects[op.id]!;
        }
        continue;
      }
    }
    const base: Doc = objects ? { ...curDoc, objects } : curDoc;
    const res = applyOp(base, op, who, now);
    if (res.ok && res.doc !== base) {
      // Only treat res.doc.objects as owned if it is distinct from the caller's original doc.objects
      const owned: Record<string, Obj> | null = res.doc.objects !== doc.objects ? res.doc.objects : objects;
      curDoc = res.doc;
      objects = owned;
    }
  }
  return objects && objects !== curDoc.objects ? { ...curDoc, objects } : curDoc;
}
function pick<T extends object>(o: T, keys: (keyof T)[]): Partial<T> {
  const out: Partial<T> = {};
  for (const k of keys) if (Object.hasOwn(o, k)) out[k] = o[k];
  return out;
}

function sameGeo(asked: Geo, got: Obj): boolean {
  for (const k of ["x", "y", "w", "h", "rot", "z"] as const) {
    if (Object.hasOwn(asked, k) && Math.abs((asked[k] as number) - got[k]) > 0.011) return false;
  }
  return true;
}

// ---------------------------------------------------------------- a fresh room

/** A film is on: one that plays, or a window that whoever shows it has called a film. */
export function isFilm(o: Obj): boolean {
  if (o.type !== "activity" || o.boxed) return false;
  return (o.props.activity === "video" && !!o.props.state?.playing) || (o.props.activity === "window" && !!o.props.state?.film);
}
export const filmIsOn = (doc: Doc) => Object.values(doc.objects).some(isFilm);

export function tileId(user: UserId) {
  return `tile-${user}`;
}

export function createRoom(name: string, names: Record<UserId, string>, now: number): Doc {
  const tile = (user: UserId, x: number, z: number): Obj => ({
    id: tileId(user),
    type: "tile",
    v: TYPE_V.tile,
    x,
    y: 230,
    w: 340,
    h: 255,
    rot: 0,
    z,
    by: user,
    at: now,
    boxed: null,
    props: { user },
  });
  const welcome: Obj = {
    id: "welcome",
    type: "note",
    v: TYPE_V.note,
    x: 690,
    y: 270,
    w: 220,
    h: 190,
    rot: -3,
    z: 3,
    by: "a",
    at: now,
    boxed: null,
    props: { text: `welcome home,\n${names.a} & ${names.b}`, paper: 1 },
  };
  // the faces hang to either side, leaving the middle of the wall free for whatever you watch or play
  return {
    schema: SCHEMA,
    name,
    look: { ...DEFAULT_LOOK },
    objects: { [tileId("a")]: tile("a", 100, 1), [tileId("b")]: tile("b", 1160, 2), welcome },
    together: [],
  };
}

// ---------------------------------------------------------------- migrations

export interface Migrations {
  /** doc[n] upgrades a whole room from schema n to n + 1. */
  doc: Record<number, (d: any) => any>;
  /** obj[type][n] upgrades one shape from version n to n + 1. */
  obj: Record<string, Record<number, (o: any) => any>>;
  schema: number;
  typeV: Record<string, number>;
}

/** Add an entry here whenever SCHEMA or a TYPE_V number goes up. Never edit or remove old entries. */
export const MIGRATIONS: Migrations = {
  doc: {
    // 2: the room remembers the days the two were here together
    1: (d) => ({ ...d, together: [] }),
    // 3: the poster redesign: flat colours, square corners, and the hour of day decides the wall and floor
    2: (d) => ({ ...d, look: posterLook(d.look) }),
  },
  obj: {},
  schema: SCHEMA,
  typeV: TYPE_V,
};

/**
 * Bring a stored room (or an old snapshot of it) up to the current shape.
 * Shapes of a kind this version does not know are kept exactly as they were.
 */
export function migrate(raw: any, m: Migrations = MIGRATIONS): Doc {
  if (!raw || typeof raw !== "object") throw new Error("not a room");
  let d = structuredClone(raw);
  let schema = num(d.schema) ? d.schema : 0;
  if (schema > m.schema) throw new Error(`this room was saved by a newer version (schema ${schema})`);
  while (schema < m.schema) {
    const step = m.doc[schema];
    if (!step) throw new Error(`no migration from schema ${schema}`);
    d = step(d);
    schema += 1;
    d.schema = schema;
  }
  d.objects ??= {};
  for (const [id, o] of Object.entries<any>(d.objects)) {
    const target = m.typeV[o.type];
    if (target === undefined) continue; // unknown kind: keep it untouched
    let v = num(o.v) ? o.v : 0;
    let cur = o;
    while (v < target) {
      const step = m.obj[o.type]?.[v];
      if (!step) throw new Error(`no migration for ${o.type} from version ${v}`);
      cur = step(cur);
      v += 1;
      cur.v = v;
    }
    d.objects[id] = cur;
  }
  d.look = { ...DEFAULT_LOOK, ...(d.look ?? {}) };
  d.name ??= "Our room";
  d.together = Array.isArray(d.together) ? d.together.filter((x: unknown) => typeof x === "string") : [];
  return d as Doc;
}

/** Remove one object from a stored room (used so that erasing also reaches old snapshots). */
export function scrub(raw: any, id: string): { doc: any; changed: boolean } {
  if (!raw?.objects || !(id in raw.objects)) return { doc: raw, changed: false };
  const objects = { ...raw.objects };
  delete objects[id];
  return { doc: { ...raw, objects }, changed: true };
}

/** Every stored picture a room refers to. */
export function assetsIn(raw: any): Set<string> {
  const out = new Set<string>();
  for (const o of Object.values<any>(raw?.objects ?? {})) {
    if (o?.type === "photo" && typeof o.props?.asset === "string") out.add(o.props.asset);
  }
  return out;
}

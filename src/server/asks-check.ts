// What the helper may change, and how. The helper only ever says what it would like, in the few words below; here that
// is turned into ordinary changes to the room, and whatever is not allowed falls away: it cannot erase, it cannot touch
// what is on a board or in a film or in somebody's window, and it can write only in the note it was asked about.
import { applyOp, DEFAULT_LOOK, FINISHES, newId, topZ, type Doc, type Look, type Obj, type Op, type UserId } from "../shared/doc";
import { cleanPiece, isPiece, PIECES, REACH, within, type PieceProps, type Surface } from "../shared/pieces";
import type { ActivityInfo } from "../shared/protocol";

export type Change =
  | { do: "add"; kind: string; on: Surface; u: number; v: number; size: number; turn?: number; who?: UserId; colour?: string; lit?: boolean }
  | { do: "piece"; id: string; on?: Surface; u?: number; v?: number; size?: number; turn?: number; who?: UserId; colour?: string; lit?: boolean }
  | { do: "thing"; id: string; x?: number; y?: number; w?: number; h?: number; turn?: number; front?: boolean }
  | { do: "sticker"; kind: string; x: number; y: number; w: number }
  | { do: "note"; text: string; paper: number; x: number; y: number }
  | { do: "write"; id: string; text: string }
  | { do: "paper"; id: string; paper: number }
  | { do: "away"; id: string }
  | { do: "out"; id: string }
  | { do: "look"; part: string; to: string }
  | { do: "open"; activity: string; x: number; y: number }
  | { do: "name"; name: string };

/** What the helper gives back, and all it gives back. */
export interface Answer {
  changes: Change[];
  /** what would have to be built for (the rest of) it, in a few words; "" if nothing */
  later: string;
  /** one plain sentence for the two of them, or "" */
  say: string;
  /** it cannot do this without seeing the picture it was asked about */
  look: boolean;
}

/** The parts of the look it may change: the room's own finishes, the papers, and the colours of the controls. */
export const LOOKS = [...FINISHES, "accent", "surface", "ink", "paper1", "paper2", "paper3", "paper4", "radius"] as const;

/** More than this is not "a short list of changes": something has gone wrong, and none of it is done. */
export const MOST_CHANGES = 40;
/** How many new things one ask can bring in, and how much furniture there can be out in the room in the end. */
const MOST_NEW = 12;
const MOST_PIECES = 40;
const MOST_NOTE = 600;

const num = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, v));
const isObject = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);

/** One sentence, as it goes on a tag: no line breaks or other things that are not letters, not long. */
export const sentence = (v: unknown, most = 220): string => {
  const s = typeof v === "string" ? v.replace(/[\s\p{Cc}]+/gu, " ").trim() : "";
  if (/^(none|nothing|n\/a|-|""|'')\.?$/i.test(s)) return ""; // a small model says "nothing" in so many words
  return s.length > most ? `${s.slice(0, most - 1).trimEnd()}…` : s;
};

/** The e-mail addresses in a text, as they are usually written. (Looked for around each @: a long word without one takes no time.) */
const addresses = (s: string) =>
  [...s.matchAll(/@/g)].flatMap(({ index }) => {
    const who = /[\p{L}\p{N}._%+-]+$/u.exec(s.slice(Math.max(0, index - 64), index));
    const where = /^[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/u.exec(s.slice(index + 1, index + 256));
    return who && where ? [`${who[0]}@${where[0]}`] : [];
  });

/**
 * Is this an answer at all? Null when it is not. (What it asks for is looked at one by one, in `turnInto`.) `told` is
 * everything the room told it: an e-mail address that is not in there is made up, or somebody else's, and no answer with
 * one is taken.
 */
export function readAnswer(v: unknown, told: string): Answer | null {
  if (!isObject(v) || !Array.isArray(v.changes)) return null;
  if (!v.changes.every((c) => isObject(c) && typeof c.do === "string")) return null;
  // (letters that only look like others, and those that cannot be seen, do not make it another address)
  const plain = (s: string) => s.normalize("NFKC").replace(/\p{Cf}/gu, "");
  const known = plain(told).toLowerCase();
  const said = plain(JSON.stringify(v).replace(/\\(?:u....|.)/g, " ")); // (a line break is written as \n there, and that n is no part of an address)
  if (addresses(said).some((a) => !known.includes(a.toLowerCase()))) return null;
  return { changes: v.changes as Change[], later: sentence(v.later, 300), say: sentence(v.say), look: v.look === true };
}

export interface Asked {
  by: UserId;
  /** the thing it is about, if it was pinned to one */
  about: string | null;
}

export interface Turned {
  ops: Op[];
  /** how many of the changes were not allowed, made no sense, or came too late */
  refused: number;
  /** some of what it wanted to change was changed by one of the two in the meantime, and was left as they put it */
  late: boolean;
}

// Things keep these sizes in hand too (App.tsx); nothing is made smaller than can still be taken hold of.
const LEAST: Record<string, readonly [number, number]> = { tile: [180, 135], note: [130, 110], photo: [90, 60], sticker: [44, 44], activity: [260, 220] };
const MOST = [1100, 700] as const;
/** What hangs on the wall ends above the table, and does not go up through the ceiling. */
const WALL = { left: 0, right: 1600, top: 8, bottom: 800 } as const;

/** Keep it on the wall: `x` and `y` are where its middle should be; what comes back is its top left corner. */
function hang(x: number, y: number, w: number, h: number) {
  return { x: clamp(x, WALL.left + w / 2, WALL.right - w / 2) - w / 2, y: clamp(y, WALL.top + h / 2, WALL.bottom - h / 2) - h / 2 };
}

// ---------------------------------------------------------------- room to stand

/** The ground a piece takes up, in metres: half across, half deep. (Cushions lean on each other: they need less.) */
const foot = (p: PieceProps): [number, number] => {
  const [w, d] = PIECES[p.kind]!.size;
  const k = p.on === "sofa" ? 0.3 : 0.5;
  return [w * p.size * k, d * p.size * k];
};
const crowds = (a: PieceProps, b: PieceProps) => {
  if (a.on !== b.on || a.on === "wall") return false;
  // (a cloth lies over whatever is there, and things can be put down on it)
  if (PIECES[a.kind]!.falls || PIECES[b.kind]!.falls) return false;
  const [aw, ad] = foot(a);
  const [bw, bd] = foot(b);
  return Math.abs(a.u - b.u) < aw + bw && Math.abs(a.v - b.v) < ad + bd;
};

/** Two things cannot stand in the same place: the nearest spot beside what is there already, or the same one if there is none. */
export function standFree(p: PieceProps, others: PieceProps[]): PieceProps {
  const clear = (q: PieceProps) => !others.some((o) => crowds(q, o));
  if (p.on === "wall" || clear(p)) return p;
  const r = REACH[p.on];
  let best = p;
  let bestFar = Infinity;
  for (let u = r.u[0]; u <= r.u[1] + 1e-9; u += 0.02) {
    for (let v = r.v[0]; v <= r.v[1] + 1e-9; v += 0.03) {
      const far = Math.hypot(u - p.u, (v - p.v) * 1.3);
      if (far >= bestFar || far > 0.7) continue;
      const q = { ...p, ...within({ on: p.on, u, v }, p) };
      if (!clear(q)) continue;
      best = q;
      bestFar = far;
    }
  }
  return best;
}

const piecesOut = (doc: Doc, but?: string) => Object.values(doc.objects).filter((o): o is Obj & { props: PieceProps } => isPiece(o) && !o.boxed && o.id !== but);

// ---------------------------------------------------------------- colours

const COLOUR = /^#[0-9a-fA-F]{6}$/;
const bright = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4)) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: string, b: string) => {
  const [p, q] = [bright(a), bright(b)];
  return (Math.max(p, q) + 0.05) / (Math.min(p, q) + 0.05);
};

/** The letters on every note, on whatever paper (styles.css). */
const LETTERS = "#2b2432";

/** A colour or a corner the room can wear, or null. "" is how it was made. */
function lookOf(part: string, to: unknown): string | number | null {
  if (!(LOOKS as readonly string[]).includes(part) || (typeof to !== "string" && !num(to))) return null;
  if (part === "radius") {
    const r = to === "" ? DEFAULT_LOOK.radius : Number(to);
    return Number.isFinite(r) ? clamp(Math.round(r), 0, 40) : null;
  }
  if (to === "") return DEFAULT_LOOK[part as keyof Look];
  return typeof to === "string" && COLOUR.test(to) ? to.toLowerCase() : null;
}

// ---------------------------------------------------------------- turning it into changes

const SINCE = ["x", "y", "w", "h"] as const;

/**
 * The ordinary changes that this answer comes down to, in the room as it is `now`. `seen` is the room as the helper was
 * shown it: whatever one of the two has changed since then stays as they put it.
 */
export function turnInto(now: Doc, seen: Doc, answer: Answer, asked: Asked, activities: ActivityInfo[], at: number): Turned {
  let doc = now;
  const ops: Op[] = [];
  let refused = 0;
  let late = false;
  let made = 0;

  const apply = (op: Op): boolean => {
    const res = applyOp(doc, op, asked.by, at);
    if (!res.ok) return false;
    if (res.doc !== doc) ops.push(op);
    doc = res.doc;
    return true;
  };
  const get = (id: unknown): Obj | null => (typeof id === "string" && Object.hasOwn(doc.objects, id) ? doc.objects[id]! : null);
  /** The same thing as it was when the helper looked. */
  const then = (id: string): Obj | null => (Object.hasOwn(seen.objects, id) ? seen.objects[id]! : null);
  const current = (id: string): Obj | null => (Object.hasOwn(now.objects, id) ? now.objects[id]! : null);
  /** Has one of the two changed this since? */
  const moved = (id: string) => {
    const [a, b] = [then(id), current(id)];
    return !!a && !!b && SINCE.some((k) => a[k] !== b[k]);
  };
  const boxMoved = (id: string) => !!then(id)?.boxed !== !!current(id)?.boxed;
  const restood = (id: string) => {
    const [a, b] = [then(id), current(id)];
    return !!a && !!b && [...STANDS].some((k) => a.props[k] !== b.props[k]);
  };
  const room = () => made < MOST_NEW;
  const paperOf = (n: unknown) => (num(n) && [1, 2, 3, 4].includes(n) ? n : null);

  const one = (c: Change): boolean => {
    switch (c.do) {
      case "add": {
        if (typeof c.kind !== "string" || !Object.hasOwn(PIECES, c.kind) || !room()) return false;
        const is = PIECES[c.kind]!;
        const props = cleanPiece({ kind: c.kind, on: is.on.includes(c.on) ? c.on : is.on[0], u: c.u, v: c.v, size: c.size ?? is.first ?? 1, turn: c.turn ?? 0, ...(is.who ? { who: c.who ?? asked.by } : {}), ...(c.colour ? { colour: c.colour } : {}), ...(c.lit === undefined ? {} : { lit: c.lit }) });
        if (!props) return false;
        // there is only one of some things: that one is brought out, or moved
        const mine = is.single ? Object.values(doc.objects).find((o) => isPiece(o) && o.props.kind === c.kind) : undefined;
        if (mine && (boxMoved(mine.id) || restood(mine.id))) return (late = true);
        if (piecesOut(doc, mine?.id).length >= MOST_PIECES) return false;
        const { kind: _, ...stands } = standFree(props, piecesOut(doc, mine?.id).map((o) => o.props));
        if (mine) return apply({ op: "patch", id: mine.id, ...(mine.boxed ? { set: { boxed: null, z: topZ(doc) + 1 } } : {}), props: stands });
        made += 1;
        return apply({ op: "put", obj: { ...blank(), type: "piece", w: 100, h: 100, props: { kind: c.kind, ...stands } } });
      }
      case "piece": {
        const o = get(c.id);
        if (!isPiece(o)) return false;
        const is = PIECES[o.props.kind];
        if (!is) return false;
        if (o.boxed && boxMoved(o.id)) return (late = true);
        const [was, cur] = [then(o.id)?.props ?? {}, current(o.id)?.props ?? {}];
        const want: Record<string, any> = {};
        const placed = restood(o.id);
        for (const k of ["on", "u", "v", "size", "turn", "who", "colour", "lit"] as const) {
          if (c[k] === undefined || c[k] === null) continue;
          if (k === "on" || k === "u" || k === "v" ? placed : was[k] !== cur[k]) late = true;
          else want[k] = k === "colour" && (c[k] as string) === "" ? null : c[k];
        }
        if (!Object.keys(want).length) return true;
        const props = cleanPiece(want, o.props);
        if (!props) return false;
        const moves = "u" in want || "v" in want || "on" in want;
        const { kind: _, ...stands } = moves ? standFree(props, piecesOut(doc, o.id).map((x) => x.props)) : props;
        // only what is to change, so that it can be taken back piece by piece
        const patch: Record<string, any> = Object.fromEntries(Object.entries(stands).filter(([k, v]) => v !== (o.props as any)[k]));
        if ("colour" in want && want.colour === null && o.props.colour) patch.colour = null;
        return apply({ op: "patch", id: o.id, props: patch });
      }
      case "thing": {
        const o = get(c.id);
        if (!o || isPiece(o) || !LEAST[o.type]) return false;
        if (o.boxed) return boxMoved(o.id) && (late = true);
        const set: Record<string, number> = {};
        const places = num(c.x) || num(c.y) || num(c.w) || num(c.h);
        if (places && moved(o.id)) late = true;
        else if (places) {
          const [minW, minH] = LEAST[o.type]!;
          let [w, h] = [o.w, o.h];
          if (num(c.w) || num(c.h)) {
            if (o.type === "note" && num(c.w) && num(c.h)) [w, h] = [clamp(c.w, minW, MOST[0]), clamp(c.h, minH, MOST[1])];
            else {
              // everything else keeps its proportions
              let k = num(c.w) ? c.w / o.w : c.h! / o.h;
              k = Math.min(Math.max(k, minW / o.w, minH / o.h), Math.max(1, Math.min(MOST[0] / o.w, MOST[1] / o.h)));
              [w, h] = [o.w * k, o.h * k];
            }
          }
          Object.assign(set, { w, h }, hang(num(c.x) ? c.x : o.x + o.w / 2, num(c.y) ? c.y : o.y + o.h / 2, w, h));
        }
        if (num(c.turn) && ["note", "photo", "sticker"].includes(o.type)) {
          if (then(o.id)?.rot !== current(o.id)?.rot) late = true;
          else set.rot = c.turn;
        }
        if (c.front === true) set.z = topZ(doc) + 1;
        return !Object.keys(set).length || apply({ op: "patch", id: o.id, set });
      }
      case "sticker": {
        // the drawings the room has are known by name; anything else has to be one small emoji
        if (typeof c.kind !== "string" || !STICKER.test(c.kind) || !num(c.x) || !num(c.y) || !room()) return false;
        const w = clamp(num(c.w) ? c.w : 120, 44, 400);
        made += 1;
        return apply({ op: "put", obj: { ...blank(), type: "sticker", w, h: w, ...hang(c.x, c.y, w, w), rot: lean(made), props: { kind: c.kind } } });
      }
      case "note": {
        if (typeof c.text !== "string" || !c.text.trim() || c.text.length > MOST_NOTE || !num(c.x) || !num(c.y) || !room()) return false;
        const [w, h] = c.text.length > 120 ? [280, 260] : [220, 190];
        made += 1;
        return apply({ op: "put", obj: { ...blank(), type: "note", w, h, ...hang(c.x, c.y, w, h), rot: lean(made), props: { text: c.text.trim(), paper: paperOf(c.paper) ?? 1 } } });
      }
      case "write": {
        const o = get(c.id);
        // what a note says is theirs, unless the ask is about that very note
        if (!o || o.type !== "note" || o.id !== asked.about || typeof c.text !== "string" || !c.text.trim() || c.text.length > 4000) return false;
        if (then(o.id)?.props.text !== current(o.id)?.props.text) return (late = true);
        return apply({ op: "patch", id: o.id, props: { text: c.text } });
      }
      case "paper": {
        const o = get(c.id);
        const paper = paperOf(c.paper);
        if (!o || o.type !== "note" || !paper) return false;
        if (then(o.id)?.props.paper !== current(o.id)?.props.paper) return (late = true);
        return apply({ op: "patch", id: o.id, props: { paper } });
      }
      case "away": {
        const o = get(c.id);
        if (!o || o.type === "tile" || (o.type === "activity" && o.props.activity === "window")) return false;
        if (boxMoved(o.id)) return (late = true);
        return !!o.boxed || apply({ op: "patch", id: o.id, set: { boxed: 1 } });
      }
      case "out": {
        const o = get(c.id);
        if (!o || !room()) return false;
        if (boxMoved(o.id)) return (late = true);
        if (!o.boxed) return true;
        made += 1;
        const back = isPiece(o) ? standFree(o.props, piecesOut(doc, o.id).map((x) => x.props)) : null;
        return apply({ op: "patch", id: o.id, set: { boxed: null, z: topZ(doc) + 1 }, ...(back && back !== o.props ? { props: { u: back.u, v: back.v } } : {}) });
      }
      case "look": {
        const to = lookOf(c.part, c.to);
        if (to === null) return false;
        const key = c.part as keyof Look;
        if (now.look[key] !== seen.look[key]) return (late = true);
        // what is written has to stay readable (also in the ink this room wears while nobody has chosen one, which is a little lighter)
        const next = { ...doc.look, [key]: to } as Look;
        const inks = next.ink === DEFAULT_LOOK.ink ? [next.ink, "#2a2320"] : [next.ink];
        if ((key === "ink" || key === "surface") && inks.some((ink) => contrast(ink, next.surface) < 4.5)) return false;
        if (c.to !== "" && /^paper/.test(key) && contrast(String(to), LETTERS) < 4.5) return false;
        // (the arrow that sends an ask stands on white, whatever the panels are)
        if (c.to !== "" && key === "accent" && contrast(String(to), "#ffffff") < 3) return false;
        return doc.look[key] === to || apply({ op: "look", set: { [key]: to } });
      }
      case "open": {
        const is = activities.find((a) => a.id === c.activity);
        // (a film needs its link and a shared window needs its owner: those two are opened by hand)
        if (!is || is.id === "window" || is.id === "video" || !num(c.x) || !num(c.y)) return false;
        const there = is.single ? Object.values(doc.objects).find((o) => o.type === "activity" && o.props.activity === is.id) : undefined;
        if (there && boxMoved(there.id)) return (late = true);
        if (there) return apply({ op: "patch", id: there.id, set: { boxed: null, z: topZ(doc) + 1 } });
        if (!room()) return false;
        made += 1;
        return apply({ op: "put", obj: { ...blank(), type: "activity", w: is.w, h: is.h, ...hang(c.x, c.y, is.w, is.h), props: { activity: is.id, state: {} } } });
      }
      case "name":
        if (typeof c.name !== "string" || !c.name.trim()) return false;
        if (now.name !== seen.name) return (late = true);
        return apply({ op: "name", name: c.name.replace(/\s+/g, " ") });
      default:
        return false;
    }
  };

  const blank = () => ({ id: newId(), v: 1, x: 0, y: 0, rot: 0, z: 0, by: asked.by, at, boxed: null });
  for (const c of answer.changes.slice(0, MOST_CHANGES)) if (!one(c)) refused += 1;
  return { ops, refused, late };
}

const STICKER = /^(art:[a-z]{2,20}|emoji:(?=\S*[\p{Extended_Pictographic}\p{Regional_Indicator}])[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u{e0020}-\u{e007f}]{1,16})$/u;

/** Paper put up by hand never hangs quite straight. */
const lean = (n: number) => [-3, 2, -2, 4, 1, -4][n % 6]!;

// ---------------------------------------------------------------- taking it back

type Pair<T = any> = [before: T, after: T];

/** What an ask changed, kept beside it: for each thing, how it was and how the helper left it. */
export interface Changed {
  things: Record<
    string,
    {
      /** the helper brought it in; this is how it left it */
      made?: true;
      /** where it is and how big: x, y, w, h */
      place?: Pair<number[]>;
      rot?: Pair<number>;
      boxed?: Pair<boolean>;
      /** how far to the front, when it was already out */
      z?: Pair<number>;
      /** a mark of all that was in it when the helper brought it in or out: written in or played on since, it is not put away again */
      left?: string;
      /** where a piece of furniture stands: on, u, v */
      stands?: Pair<[Surface, number, number]>;
      /** and how it lay there before, when it is a cloth */
      lay?: string;
      props?: Record<string, Pair>;
    }
  >;
  look?: Record<string, Pair>;
  name?: Pair<string>;
  /** it was taken back already, and cannot be once more */
  spent?: true;
}

const placeOf = (o: Obj) => [o.x, o.y, o.w, o.h];
const standsOf = (o: Obj): [Surface, number, number] => [o.props.on, o.props.u, o.props.v];
const eq = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const STANDS = new Set(["on", "u", "v"]);
/** The same for the same contents, and says nothing of them. */
const mark = (o: Obj) => Bun.hash(JSON.stringify(isPiece(o) ? { ...o.props, ...AS_IT_FELL } : o.props)).toString(36);
/** (How a cloth came to lie after the helper let go of it is nobody's doing.) */
const AS_IT_FELL = { shape: undefined, hold: undefined };

export function whatChanged(before: Doc, after: Doc): Changed {
  const out: Changed = { things: {} };
  for (const [id, b] of Object.entries(after.objects)) {
    const a = before.objects[id];
    if (a === b) continue;
    const t: Changed["things"][string] = {};
    const piece = isPiece(b);
    if (!a) t.made = true;
    if (!piece && (!a || !eq(placeOf(a), placeOf(b)))) t.place = [a ? placeOf(a) : [], placeOf(b)];
    if (!piece && (!a || a.rot !== b.rot)) t.rot = [a?.rot ?? 0, b.rot];
    if (piece && (!a || !eq(standsOf(a), standsOf(b)))) t.stands = [a ? standsOf(a) : (null as any), standsOf(b)];
    if (piece && a && typeof a.props.shape === "string" && !eq(a.props.shape, b.props.shape)) t.lay = a.props.shape;
    if (a && !!a.boxed !== !!b.boxed) {
      t.boxed = [!!a.boxed, !!b.boxed];
      // once it is out and they have found a place for it, it is not to go back in the box
      if (!b.boxed) piece ? (t.stands ??= [standsOf(b), standsOf(b)]) : (t.place ??= [placeOf(b), placeOf(b)]);
    } else if (a && !b.boxed && a.z !== b.z) t.z = [a.z, b.z];
    if (!b.boxed && (!a || a.boxed)) t.left = mark(b);
    if (a && (b.type === "note" || piece)) {
      for (const k of new Set([...Object.keys(a.props), ...Object.keys(b.props)])) {
        if ((piece && (STANDS.has(k) || k in AS_IT_FELL)) || eq(a.props[k], b.props[k])) continue;
        (t.props ??= {})[k] = [a.props[k] ?? null, b.props[k] ?? null];
      }
    }
    if (Object.keys(t).length) out.things[id] = t;
  }
  for (const k of Object.keys(after.look) as (keyof Look)[]) if (before.look[k] !== after.look[k]) (out.look ??= {})[k] = [before.look[k], after.look[k]];
  if (before.name !== after.name) out.name = [before.name, after.name];
  return out;
}

/**
 * How to take it back in the room as it is now. Only what is still as the helper left it: anything one of the two has
 * moved, turned, written in or played on since is theirs, and stays. `kept` counts what stays. What the helper brought
 * in goes to the box, as it does when you undo by hand.
 */
export function takeBack(doc: Doc, c: Changed): { ops: Op[]; kept: number } {
  const ops: Op[] = [];
  let kept = 0;
  for (const [id, t] of Object.entries(c.things)) {
    const o = doc.objects[id];
    if (!o) {
      kept += 1;
      continue;
    }
    const still = {
      place: !t.place || eq(placeOf(o), t.place[1]),
      rot: !t.rot || o.rot === t.rot[1],
      stands: !t.stands || eq(standsOf(o), t.stands[1]),
      left: !t.left || mark(o) === t.left,
      boxed: !t.boxed || !!o.boxed === t.boxed[1],
    };
    if (t.made) {
      if (o.boxed) continue; // it is away already
      if (Object.values(still).every(Boolean)) ops.push({ op: "patch", id, set: { boxed: 1 } });
      else kept += 1;
      continue;
    }
    const set: Record<string, any> = {};
    const props: Record<string, any> = {};
    // (when it was only brought out, `place` and `stands` are the same before and after: there to be compared, not to be put back)
    if (t.place && !eq(...t.place)) still.place ? ([set.x, set.y, set.w, set.h] = t.place[0]) : (kept += 1);
    if (t.rot) still.rot ? (set.rot = t.rot[0]) : (kept += 1);
    // (picking something up brings it to the front as well: that alone is not worth a word when there was more to it)
    if (t.z) o.z === t.z[1] ? (set.z = t.z[0]) : Object.keys(t).length === 1 && (kept += 1);
    if (t.boxed) still.boxed && still.place && still.stands && still.left ? (set.boxed = t.boxed[0] ? 1 : null) : (kept += 1);
    if (t.stands && !eq(...t.stands)) still.stands ? ([props.on, props.u, props.v] = t.stands[0]) : (kept += 1);
    for (const [k, [a, b]] of Object.entries(t.props ?? {})) eq(o.props[k], b) ? (props[k] = a) : (kept += 1);
    if (t.lay && still.stands && Object.keys(props).length) props.shape = t.lay;
    if (!Object.keys(set).length && !Object.keys(props).length) continue;
    ops.push({ op: "patch", id, ...(Object.keys(set).length ? { set } : {}), ...(Object.keys(props).length ? { props } : {}) });
  }
  const look: Record<string, any> = {};
  for (const [k, [a, b]] of Object.entries(c.look ?? {})) doc.look[k as keyof Look] === b ? (look[k] = a) : (kept += 1);
  if (Object.keys(look).length) ops.push({ op: "look", set: look });
  if (c.name) doc.name === c.name[1] ? ops.push({ op: "name", name: c.name[0] }) : (kept += 1);
  return { ops, kept };
}

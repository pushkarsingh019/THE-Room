// Taking hold of furniture while decorating: carrying it along the table, the sofa or the wall, making it bigger or
// smaller, turning it, bringing something out of the tray and putting it away. Both see all of it as it happens, and each
// thing done is one step to undo.
import { UNITS } from "../../shared/camera";
import { LIMITS, newId, topZ, type Obj, type Op } from "../../shared/doc";
import { isPiece, PIECES, sizesOf, within, type PieceProps, type Standing, type Surface } from "../../shared/pieces";
import { furniture } from "../lifelike/Backdrop";
import { hold } from "../lifelike/pieces/hold";
import { eyeAt, type V3 } from "../lifelike/pieces/place";
import { inSight } from "../lifelike/pieces/in-sight";
import { TABLE_EDGE } from "../lifelike/seat-place";
import { eye } from "../lifelike/run";
import { beside, footSeen, freePlace, hides, pointedAt, surfaceAt, type Foot } from "../lifelike/pieces/room-for";
import { blanket, isThrow } from "../lifelike/throw/keep";
import { change, erase, get, now, pieces, putAway, select, set, setView, takenAway, toast, toRoom } from "../store";
import { pressedAt } from "./asking";

type Piece = Obj & { props: PieceProps };
const pieceOf = (id: string | null): Piece | null => {
  const o = id ? get().doc?.objects[id] : null;
  return isPiece(o) && !o.boxed ? o : null;
};
const eyeNow = (): V3 => eyeAt(eye);
export const footOf = (kind: string): Foot | null => furniture()?.footOf(kind) ?? null;
const others = (but?: string) =>
  pieces(get().doc)
    // (a cloth is in nobody's way: whatever stands there, it lies over it)
    .filter((o) => o.id !== but && !isThrow(o.props))
    .map((o) => o.props as PieceProps);
const placeOf = (p: PieceProps): Standing => ({ on: p.on, u: p.u, v: p.v });

/**
 * The piece under a point of the screen. It need not be hit exactly (a stem is thin), and a finger may be a little beside
 * it: failing that, all of the box round a piece counts. Not where something of theirs is under the point (`exactly`): a
 * note that can be seen between the leaves of a plant is what is meant there.
 */
export function pieceUnder(x: number, y: number, finger: boolean, exactly = false): Piece | null {
  const p = toRoom(x, y);
  const slack = (finger ? 14 : 3) / get().view.zoom;
  const room = furniture();
  if (room && exactly) {
    const near = 3 / get().view.zoom;
    for (const [dx, dy] of [[0, 0], [near, 0], [-near, 0], [0, near], [0, -near]] as const) {
      const id = room.pieceAt(p.x + dx, p.y + dy);
      if (id) return pieceOf(id);
    }
    return null;
  }
  if (room) return pieceOf(room.pieceAt(p.x, p.y, slack));
  // (where the room cannot be painted there are only pictures: the nearest to us that is there)
  const there = pieces(get().doc).filter((o) => inSight(o.props as PieceProps) && p.x > o.x - slack && p.x < o.x + o.w + slack && p.y > o.y - slack && p.y < o.y + o.h + slack) as Piece[];
  return there.sort((a, b) => b.props.v - a.props.v)[0] ?? null;
}

/** The piece in hand, when this point is on it: that is the one that is meant, also where something else is in front. */
function inHandAt(x: number, y: number): Piece | null {
  const o = pieceOf(get().selected);
  const b = o && (furniture()?.boxOf(o.id) ?? o);
  const p = toRoom(x, y);
  return b && p.x > b.x && p.x < b.x + b.w && p.y > b.y && p.y < b.y + b.h ? o : null;
}

/** Take a piece in hand, so that its handles show. */
export function pick(id: string | null) {
  if (id === null) select(null);
  else if (get().selected !== id) set({ selected: id, editing: null });
}

// ---------------------------------------------------------------- small steps, from the buttons and the keyboard

let last: { id: string; what: string; at: number; set: Record<string, unknown> } | null = null;
const some = (p: PieceProps, keys: string[]) => Object.fromEntries(keys.map((k) => [k, (p as any)[k] ?? null]));

/** Change something about a piece. Several of the same after each other (four times "bigger") are one step to undo. */
export function step(id: string, what: string, props: Partial<Record<keyof PieceProps, unknown>>) {
  const o = pieceOf(id);
  if (!o) return;
  const keys = Object.keys(props);
  const goesOn = last && last.id === id && last.what === what && performance.now() - last.at < 1400 && keys.every((k) => ((o.props as any)[k] ?? null) === last!.set[k]);
  change([{ op: "patch", id, props }], goesOn ? {} : { undo: [{ op: "patch", id, props: some(o.props, keys) }] });
  const then = pieceOf(id);
  if (then) last = { id, what, at: performance.now(), set: some(then.props, keys) };
}

/** Bigger or smaller, or turned: and then beside whatever it would run into. */
function reshape(o: Piece, to: { size?: number; turn?: number }) {
  const [least, most] = sizesOf(o.props.kind);
  const size = Math.min(most, Math.max(least, to.size ?? o.props.size));
  if (isThrow(o.props)) {
    blanket.resized([{ op: "patch", id: o.id, props: some(o.props, ["on", "u", "v", "size", "shape"]) }]);
    return { size: Math.round(size * 100) / 100 };
  }
  const props = { ...o.props, size: Math.round(size * 100) / 100, turn: to.turn ?? o.props.turn };
  const at = beside(props, others(o.id), footOf);
  return { size: props.size, turn: props.turn, ...(at ? { u: at.u, v: at.v } : {}) };
}
export const resize = (id: string, by: number) => {
  const o = pieceOf(id);
  if (o) step(id, "size", reshape(o, { size: o.props.size * 1.1 ** by }));
};
export const turn = (id: string, by: number) => {
  const o = pieceOf(id);
  if (o && PIECES[o.props.kind]!.turns > 1) step(id, "turn", reshape(o, { turn: o.props.turn + by }));
};
/** `dx` to the right and `dy` away from us (or up the wall), in metres. */
export function nudge(id: string, dx: number, dy: number) {
  const o = pieceOf(id);
  if (!o) return;
  const p = o.props;
  if (isThrow(p)) return blanket.shove(p.on === "table" ? [dx, dy, 0.012] : [dx, 0, Math.max(0, dy) + 0.012]);
  const want = within({ on: p.on, u: p.u + dx, v: p.on === "wall" ? p.v + dy : p.v - dy });
  // (up against something, a key goes past it, rather than nowhere)
  for (let far = 0; far < 12; far++) {
    const at = beside({ ...p, ...within({ on: p.on, u: want.u + Math.sign(dx) * far * 0.05, v: want.v }) }, others(id), footOf);
    if (at && (at.u - p.u) * dx + (p.on === "wall" ? at.v - p.v : p.v - at.v) * dy > 0) return step(id, "move", { u: at.u, v: at.v });
  }
}
export const recolour = (id: string, to: { who: "a" | "b" } | { colour: string | null }) => step(id, "colour", "who" in to ? { who: to.who, ...(PIECES[pieceOf(id)?.props.kind ?? ""]?.colour ? { colour: null } : {}) } : to);

export function putInBox(id: string) {
  const o = pieceOf(id);
  if (!o) return;
  change([{ op: "patch", id, set: { boxed: 1 } }], { undo: [{ op: "patch", id, set: { boxed: null } }] });
  pick(null);
  toast(takenAway());
}

// ---------------------------------------------------------------- what a piece does when it is pressed, at any time

const music = (p: PieceProps) => p.kind === "record-player" || p.kind === "record-sleeve";
/** A lamp goes on or off, and the record player and the sleeve beside it show the records. Everything else just stands there. */
export const does = (p: PieceProps) => !!PIECES[p.kind]?.light || music(p);
/** False when there was nothing for it to do. */
export function press(id: string): boolean {
  const o = pieceOf(id);
  if (!o || !does(o.props)) return false;
  if (music(o.props)) set({ panel: get().panel === "records" ? null : "records" });
  else step(id, "lit", { lit: !o.props.lit });
  return true;
}

/**
 * What can be pulled along without decorating first. With a mouse that is every piece, as it is with a note or a photo. A
 * finger that goes over the table is nearly always looking round the room, and would take a mug or the plant with it:
 * only the record player and its sleeve come along with a finger, being what one has in hand all the time.
 */
const pulls = (p: PieceProps, finger: boolean) => !finger || music(p);
/** The piece that a press here is meant for, or a pull that begins here, while nobody is decorating. Or null. */
export function toPress(e: PointerEvent): string | null {
  if (get().decorating) return null;
  const finger = e.pointerType === "touch";
  const o = pieceUnder(e.clientX, e.clientY, finger, onThing(e.target));
  return o && (does(o.props) || pulls(o.props, finger)) && inFront(o.props, e) ? o.id : null;
}
const onThing = (over: EventTarget | null) => !!(over as HTMLElement | null)?.closest?.("[data-thing]");
/** Does somebody sit at this point of the screen? About a head and shoulders, from the top of their head down. */
const somebodyAt = (x: number, y: number) =>
  [...document.querySelectorAll<HTMLElement>(".seat.there")].some((el) => {
    const r = el.getBoundingClientRect();
    const [k, crown] = [r.height / 800, Number(el.dataset.crown ?? 800)];
    const [aside, down] = [Math.abs(x - r.left - r.width / 2) / k, (y - r.top) / k - crown];
    return down > 0 && aside < (down < (800 - crown) * 0.58 ? 80 : 165);
  });
/**
 * What lies on the sofa or hangs on the wall is behind the things that hang there, and a cushion is behind whoever sits, and
 * below the far edge of the table behind that; but a blanket may well lie over the table. (Not while decorating: then it can be taken from behind somebody's back.)
 */
const inFront = (p: PieceProps, e: { target: EventTarget | null; clientX: number; clientY: number }) => {
  if (p.on === "table") return true;
  if ((e.target as HTMLElement | null)?.closest?.("[data-thing], .seat-grip")) return false;
  return p.on !== "sofa" || get().decorating || !((!isThrow(p) && toRoom(e.clientX, e.clientY).y > TABLE_EDGE) || somebodyAt(e.clientX, e.clientY));
};
/** A press at `x`, `y` has become a pull: from now on the piece goes along. False when it is not to be moved like this. */
export function pull(id: string, x: number, y: number, finger: boolean): boolean {
  const o = pieceOf(id);
  if (!o || !pulls(o.props, finger)) return false;
  pick(null);
  carry(o, x, y, null);
  return true;
}
export function pullTo(x: number, y: number) {
  fingers.set(0, { x, y });
  carryTo(x, y);
}
/** It is let go: there it stays, and that was one thing to undo. */
export const letGo = () => finish(null);

// ---------------------------------------------------------------- bringing something out

/** One of this kind that was put away before, if there is one. */
const inTheBox = (kind: string) =>
  Object.values(get().doc?.objects ?? {})
    .filter((o): o is Piece => isPiece(o) && !!o.boxed && o.props.kind === kind)
    // (their mug is theirs: mine comes out first)
    .sort((a, b) => Number(b.props.who === get().me) - Number(a.props.who === get().me) || b.boxed! - a.boxed!)[0];

/** Put a kind of furniture somewhere: one that was put away before, if there is one, and otherwise a new one. */
function bringOut(kind: string, at: Partial<PieceProps> & Standing): { id: string; undo: Op[]; made: boolean } | null {
  const s = get();
  const is = PIECES[kind];
  if (!s.doc || !s.me || !is) return null;
  const z = topZ(s.doc) + 1;
  const away = inTheBox(kind);
  if (away) {
    const was = some(away.props, ["on", "u", "v"]);
    if (!change([{ op: "patch", id: away.id, set: { boxed: null, z }, props: { ...at } }])) return null;
    return { id: away.id, undo: [{ op: "patch", id: away.id, set: { boxed: 1 }, props: was }], made: false };
  }
  if (Object.keys(s.doc.objects).length >= LIMITS.objects) {
    toast("The room is full.");
    return null;
  }
  const id = newId();
  const props = { kind, ...at, size: is.first ?? 1, turn: 0, ...(is.who ? { who: s.me } : {}) };
  if (!change([{ op: "put", obj: { id, type: "piece", v: 1, x: 0, y: 0, w: 10, h: 10, rot: 0, z, by: s.me, at: now(), boxed: null, props } }])) return null;
  return { id, undo: [{ op: "patch", id, set: { boxed: 1 } }], made: true };
}

const standsOut = (kind: string) => (PIECES[kind]?.single ? (pieces(get().doc).find((o) => o.props.kind === kind) as Piece | undefined) : undefined);

/** What hangs on the wall already, with a little room round it. */
function onTheWall() {
  return Object.values(get().doc?.objects ?? {})
    .filter((o) => !o.boxed && !isPiece(o))
    .map((o) => {
      const [side, top, foot] = o.type === "tile" ? [36, 80, 48] : [14, 14, 14];
      return { x: o.x - side, y: o.y - top, w: o.w + side * 2, h: o.h + top + foot };
    });
}

/** Pressed in the tray, it finds itself a free place that can be seen from here. */
export function takeOne(kind: string): string | null {
  const there = standsOut(kind);
  if (there) return pick(there.id), there.id;
  const s = get();
  const on = PIECES[kind]?.on[0];
  if (!on) return null;
  // (what comes out of the box is as big as it was, and turned the same way)
  const was = inTheBox(kind)?.props;
  const { size, turn } = was ?? { size: PIECES[kind]!.first ?? 1, turn: 0 };
  const p = { kind, on, size, turn };
  const boxes = on === "wall" ? onTheWall() : [];
  // (with all of the room in view, not in the very middle of the table, where the two of you look at each other)
  const middle = Math.max(-1, Math.min(1, (s.view.cx - 800) / UNITS));
  if (PIECES[kind]!.falls) {
    // it is thrown over the back of the sofa, where one can see it from here
    const out = bringOut(kind, within({ on: "sofa", u: middle, v: 0.2 }));
    if (!out) return null;
    change([{ op: "patch", id: out.id, set: {} }], { undo: out.undo, ...(out.made ? { createdId: out.id } : {}) });
    pick(out.id);
    return out.id;
  }
  // (it goes back to where it stood, when that can be seen from here: the record player to its sleeve)
  const back = was && Math.abs(footSeen(eyeNow(), was).x - s.view.cx) * s.view.zoom < s.vw / 2 - 40 ? beside(was, others(), footOf) : null;
  const at = back ?? freePlace(p, others(), footOf, on === "table" && Math.abs(middle) < 0.3 ? middle - 0.3 : middle, (q) => on === "wall" && hides({ ...p, ...q }, boxes));
  const out = bringOut(kind, at);
  if (!out) return null;
  change([{ op: "patch", id: out.id, props: { ...at } }], { undo: out.undo, ...(out.made ? { createdId: out.id } : {}) });
  pick(out.id);
  return out.id;
}

// ---------------------------------------------------------------- with a mouse or a finger

type Way =
  | { kind: "carry"; id: string; other: string | null; dx: number; dy: number; at: Standing; was: PieceProps; undo: Op[] | null; made: boolean; moved: boolean; sx: number; sy: number }
  | { kind: "size" | "turn"; id: string; was: PieceProps; x: number; y: number; from: number; angle: number }
  | { kind: "both"; id: string; was: PieceProps; from: number; angle: number }
  | { kind: "tray"; piece: string; sx: number; sy: number; finger: boolean };

let way: Way | null = null;
const fingers = new Map<number, { x: number; y: number }>();
let edge = 0;

/** Is this point over the tray? What is let go there is put away. */
const overTray = (y: number) => {
  const t = document.querySelector(".tray")?.getBoundingClientRect();
  return !!t && y > t.top;
};
const showOver = (on: boolean) => document.querySelector(".tray")?.toggleAttribute("data-over", on);

function grab(o: Piece, x: number, y: number, more: { undo: Op[]; made: boolean } | null, other: string | null = null) {
  carry(o, x, y, more, other);
  pick(o.id);
  if (more) lift();
}
function carry(o: Piece, x: number, y: number, more: { undo: Op[]; made: boolean } | null, other: string | null = null) {
  const p = toRoom(x, y);
  const f = footSeen(eyeNow(), o.props);
  way = { kind: "carry", id: o.id, other, dx: f.x - p.x, dy: f.y - p.y, at: placeOf(o.props), was: o.props, undo: more?.undo ?? null, made: !!more?.made, moved: !!more, sx: x, sy: y };
}
function lift() {
  if (way?.kind !== "carry" && way?.kind !== "both") return;
  hold(way.id);
  set({ dragging: true });
  const o = pieceOf(way.id);
  // a cloth is held by the very point one took hold of, and the rest of it hangs from there
  if (way.kind === "carry" && o && isThrow(o.props) && !blanket.held) {
    const p = toRoom(way.sx, way.sy);
    blanket.take(o.id, p.x, p.y, eyeNow(), way.undo ? { undo: way.undo, made: way.made } : null);
  }
}

function carryTo(x: number, y: number) {
  if (way?.kind !== "carry") return;
  if (!way.moved && Math.hypot(x - way.sx, y - way.sy) < 4) return;
  if (!way.moved) {
    way.moved = true;
    lift();
    edge ||= requestAnimationFrame(alongTheEdge);
  }
  const o = pieceOf(way.id);
  if (!o) return stop(); // (somebody put it away while it was in this hand)
  showOver(overTray(y));
  const p = toRoom(x, y);
  if (isThrow(o.props)) return blanket.carry(p.x, p.y, eyeNow());
  const [px, py] = [p.x + way.dx, p.y + way.dy];
  const on: Surface = surfaceAt(eyeNow(), o.props.kind, py, way.at.on);
  const at = beside({ ...o.props, ...pointedAt(eyeNow(), on, px, py) }, others(o.id), footOf);
  if (!at || (at.on === way.at.on && at.u === way.at.u && at.v === way.at.v)) return;
  way.at = at;
  change([{ op: "patch", id: o.id, props: { ...at } }], { live: true });
}

/** With the room larger than the screen, it goes along when something is carried to the side of it. */
function alongTheEdge() {
  edge = 0;
  const f = [...fingers.values()][0];
  if (way?.kind !== "carry" || !way.moved || !f) return;
  const s = get();
  const far = f.x < 44 ? f.x - 44 : f.x > s.vw - 44 ? f.x - s.vw + 44 : 0;
  if (far && s.view.zoom > s.fit * 1.02) {
    setView({ ...s.view, cx: s.view.cx + (far * 0.22) / s.view.zoom });
    carryTo(f.x, f.y);
  }
  edge = requestAnimationFrame(alongTheEdge);
}

const twist = (from: number, to: number) => {
  const d = to - from;
  return Math.round((Math.atan2(Math.sin(d), Math.cos(d)) * 12) / Math.PI);
};
function live(o: Piece, was: PieceProps, k: number, turned: number) {
  const turns = PIECES[o.props.kind]!.turns;
  // (a hand going round clockwise turns it the way a clock goes)
  const to = reshape({ ...o, props: { ...was, ...placeOf(o.props) } }, { size: was.size * k, turn: turns > 1 ? was.turn - turned : was.turn });
  if (Object.entries(to).some(([key, v]) => (o.props as any)[key] !== v)) change([{ op: "patch", id: o.id, props: to }], { live: true });
}

function moveTo(id: number, x: number, y: number) {
  if (fingers.has(id)) fingers.set(id, { x, y });
  if (!way) return;
  if (way.kind === "carry") return carryTo(x, y);
  if (way.kind === "tray") {
    const [dx, dy] = [x - way.sx, y - way.sy];
    // a finger going sideways is looking through the tray
    if (way.finger ? dy > -12 || Math.abs(dy) < Math.abs(dx) : Math.hypot(dx, dy) < 6) return;
    const there = standsOut(way.piece);
    const on = surfaceAt(eyeNow(), way.piece, toRoom(x, y).y);
    const p = toRoom(x, y);
    // it is held by its middle, as in its picture
    const high = ((PIECES[way.piece]?.size[2] ?? 0.2) / 2) * (on === "wall" ? 0 : 1) * UNITS * 1.4;
    const at = pointedAt(eyeNow(), on, p.x, p.y + high);
    const falls = PIECES[way.piece]?.falls ? { ...within({ on: "sofa", u: (p.x - 800) / UNITS, v: 0.2 }), hold: blanket.holdAt(p.x, p.y, eyeNow()) } : null;
    const out = there ? null : bringOut(way.piece, falls ?? at);
    const o = pieceOf(there?.id ?? out?.id ?? null);
    if (!o) return void (way = null);
    grab(o, x, y, out ? { undo: out.undo, made: out.made } : null);
    Object.assign(way, { dx: 0, dy: high, moved: true });
    lift();
    carryTo(x, y);
    edge ||= requestAnimationFrame(alongTheEdge);
    return;
  }
  const o = pieceOf(way.id);
  if (!o) return stop();
  if (way.kind === "both") {
    const [a, b] = [...fingers.values()];
    if (a && b) live(o, way.was, Math.hypot(a.x - b.x, a.y - b.y) / way.from, twist(way.angle, Math.atan2(b.y - a.y, b.x - a.x)));
    return;
  }
  const [dx, dy] = [x - way.x, y - way.y];
  if (way.kind === "size") live(o, way.was, Math.hypot(dx, dy) / way.from, 0);
  else live(o, way.was, 1, twist(way.angle, Math.atan2(dy, dx)));
}

/** Whatever was being done is done. */
function finish(y: number | null) {
  const w = way;
  way = null;
  fingers.clear();
  showOver(false);
  if (!w || w.kind === "tray") return stop();
  const o = pieceOf(w.id);
  // (only pressed, and not moved: what is in front was meant after all)
  if (w.kind === "carry" && !w.moved && w.other) pick(w.other);
  if (o && isThrow(o.props) && blanket.held) {
    const box = y !== null && overTray(y);
    blanket.drop(box);
    if (box) {
      if (w.kind === "carry" && w.made) erase(o.id);
      else if (w.kind === "carry" && w.undo) change(w.undo);
      else change([{ op: "patch", id: o.id, set: { boxed: 1 } }], { undo: [{ op: "patch", id: o.id, set: { boxed: null } }] });
      pick(null);
    }
  } else if (o && w.kind === "carry" && w.moved) {
    if (y !== null && overTray(y)) {
      // let go over the tray: it goes in the box (and what had only just come out of the tray was never here)
      if (w.made) erase(o.id);
      else if (w.undo) change(w.undo); // (it came out of the box: back it goes, with the place it had)
      else change([{ op: "patch", id: o.id, set: { boxed: 1 }, props: { ...placeOf(w.was) } }], { undo: [{ op: "patch", id: o.id, set: { boxed: null } }] });
      pick(null);
    } else change([{ op: "patch", id: o.id, props: { ...placeOf(o.props) } }], { undo: w.undo ?? [{ op: "patch", id: o.id, props: { ...placeOf(w.was) } }], ...(w.made ? { createdId: o.id } : {}) });
  } else if (o && w.kind !== "carry") {
    const keys = isThrow(o.props) ? ["size"] : ["size", "turn", "u", "v"];
    change([{ op: "patch", id: o.id, props: some(o.props, keys) }], { undo: [{ op: "patch", id: o.id, props: some(w.was, keys) }] });
  }
  stop();
}
function stop() {
  way = null;
  fingers.clear();
  hold(null);
  showOver(false);
  if (get().dragging) set({ dragging: false });
}

/** From the tray: pressed, or perhaps about to be pulled out of it. */
export function fromTray(kind: string, e: React.PointerEvent) {
  if (e.button !== 0 || way) return;
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  way = { kind: "tray", piece: kind, sx: e.clientX, sy: e.clientY, finger: e.pointerType === "touch" };
}
/** Whether the press that just ended pulled something out, so that it is not also a press. */
let pulled = false;
export const wasPulled = () => pulled;

/** A handle of the piece in hand was taken. */
export function byHandle(kind: "size" | "turn", id: string, e: React.PointerEvent) {
  const o = pieceOf(id);
  const b = furniture()?.boxOf(id) ?? o;
  if (!o || !b || e.button !== 0) return;
  e.preventDefault();
  e.stopPropagation();
  const s = get();
  const zero = toRoom(0, 0, s);
  const [x, y] = [(b.x + b.w / 2 - zero.x) * s.view.zoom, (b.y + b.h / 2 - zero.y) * s.view.zoom];
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  way = { kind, id, was: o.props, x, y, from: Math.max(12, Math.hypot(e.clientX - x, e.clientY - y)), angle: Math.atan2(e.clientY - y, e.clientX - x) };
  set({ dragging: true });
}

// Delete takes away what the mouse points at, at any time: nothing has to be pressed first, and it is no matter if it was.
type Point = { x: number; y: number; target: EventTarget | null; pressed?: boolean; spent?: boolean };
let aim: Point | null = null;

/** What is there to be taken away: a piece, or something on the wall. Your two windows stay. */
function under({ x, y, target, pressed }: Point): string | null {
  const t = target as HTMLElement | null;
  if (!t?.closest || t.closest("[data-ui]:not(.seat-grip)")) return null;
  const { decorating, doc } = get();
  const piece = pieceUnder(x, y, false, !decorating && onThing(t));
  if (piece && inFront(piece.props, { target, clientX: x, clientY: y })) return piece.id;
  const o = doc?.objects[t.closest<HTMLElement>("[data-thing]")?.dataset.thing ?? ""];
  if (!o || o.boxed || o.type === "tile") return null;
  // (the mouse often just lies on a film or a board the two of you are busy with: that has to be meant)
  return o.type === "activity" && !decorating && !pressed ? null : o.id;
}

/** Listen for it, on all of the page. Gives back how to stop. */
export function deletes(): () => void {
  const press = (e: PointerEvent) => void (aim = e.pointerType === "mouse" ? { x: e.clientX, y: e.clientY, target: e.type === "pointerup" ? (document.elementFromPoint(e.clientX, e.clientY) ?? e.target) : e.target, pressed: true } : null);
  const move = (e: PointerEvent) => {
    if (e.pointerType !== "mouse" || e.buttons) return;
    // just after a press the mouse means what was pressed, until it has really moved on
    if (aim?.pressed && Math.hypot(e.clientX - aim.x, e.clientY - aim.y) < 6) return;
    aim = { x: e.clientX, y: e.clientY, target: e.target };
  };
  // (over a board or a film the mouse is not heard moving, only that it came there)
  const over = (e: PointerEvent) => (e.target as HTMLElement).tagName === "IFRAME" && move(e);
  const gone = () => void (aim = null);
  const key = (e: KeyboardEvent) => {
    // (something was taken from here: what was behind it is not next, unless the first came back)
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && aim) aim = { ...aim, spent: false };
    if (e.metaKey || e.ctrlKey || e.altKey || e.key === "Shift") return;
    const field = document.activeElement?.closest<HTMLInputElement>("input, textarea, [contenteditable]");
    // (with nothing to take away some browsers would go back a page, and out of the room)
    if (e.key === "Backspace" && !field && !get().asking) e.preventDefault();
    const at = aim;
    // (whatever is done with the keyboard is about what is in hand, until the mouse moves again)
    aim = null;
    if (at?.spent && (e.key === "Delete" || e.key === "Backspace")) return void (aim = at);
    if (!at || way || (e.key !== "Delete" && e.key !== "Backspace") || e.repeat) return;
    const s = get();
    // (in words that were begun it takes back a letter, and nothing else)
    if (s.phase === "locked" || s.asking || s.editing || s.focus || s.pose || (field && !(field.matches(".ask-bar input, .speak input") && !field.value))) return;
    // what was pressed is in hand, if it is something that can be
    const id = at.pressed && s.selected ? s.selected : under(at);
    if (!id) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    aim = { ...at, spent: true };
    if (pieceOf(id)) putInBox(id);
    else putAway(id);
  };
  addEventListener("pointerdown", press, true);
  addEventListener("pointerup", press, true);
  addEventListener("pointermove", move, true);
  addEventListener("pointerover", over, true);
  addEventListener("keydown", key, true);
  document.documentElement.addEventListener("pointerleave", gone);
  return () => {
    removeEventListener("pointerdown", press, true);
    removeEventListener("pointerup", press, true);
    removeEventListener("pointermove", move, true);
    removeEventListener("pointerover", over, true);
    removeEventListener("keydown", key, true);
    document.documentElement.removeEventListener("pointerleave", gone);
    gone();
  };
}

/** Listen to everything that happens on the stage, before the things on the wall do. Gives back how to stop. */
export function handsOn(stage: HTMLElement): () => void {
  const mine = (e: Event) => {
    e.stopImmediatePropagation();
    e.preventDefault();
  };
  /** fingers that are on the room and not on a piece: they push it about, or bring it closer (App.tsx) */
  const elsewhere = new Set<number>();
  const down = (e: PointerEvent) => {
    if (way && way.kind !== "tray") {
      // a second finger: now both turn it and make it bigger or smaller
      const o = way.kind === "carry" && !way.undo ? pieceOf(way.id) : null;
      if (e.pointerType === "touch" && fingers.size === 1 && o) {
        const was = way.kind === "carry" ? way : null;
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const [a, b] = [...fingers.values()] as [{ x: number; y: number }, { x: number; y: number }];
        way = { kind: "both", id: o.id, was: { ...o.props, ...(was ? placeOf(was.was) : {}) }, from: Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), angle: Math.atan2(b.y - a.y, b.x - a.x) };
        lift();
      }
      return mine(e);
    }
    const t = e.target as HTMLElement;
    // (you sit behind the table: what stands on it is in front of your own grip)
    if (!stage.contains(t) || t.closest("[data-ui]:not(.seat-grip), [data-handle]") || (e.pointerType === "mouse" && e.button !== 0) || !get().doc) return;
    const second = elsewhere.size > 0;
    if (e.pointerType === "touch") elsewhere.add(e.pointerId);
    if (second) return;
    const top = pieceUnder(e.clientX, e.clientY, e.pointerType === "touch");
    const o = inHandAt(e.clientX, e.clientY) ?? top;
    if (!o || !inFront(o.props, e)) return;
    elsewhere.delete(e.pointerId);
    mine(e);
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest("input, textarea")) document.activeElement.blur();
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    grab(o, e.clientX, e.clientY, null, top && top.id !== o.id ? top.id : null);
    try {
      stage.setPointerCapture(e.pointerId);
    } catch {}
  };
  const move = (e: PointerEvent) => {
    if (way && fingers.has(e.pointerId)) {
      // (let go where nobody told us, under a menu for example)
      if (e.pointerType === "mouse" && !e.buttons) return finish(null);
      moveTo(e.pointerId, e.clientX, e.clientY);
      if (way) e.preventDefault();
      return;
    }
    if (!way && e.pointerType === "mouse" && !e.buttons) hover(stage, e);
  };
  const up = (e: PointerEvent) => {
    elsewhere.delete(e.pointerId);
    if (!way || !fingers.has(e.pointerId)) return;
    const w = way;
    pulled = w.kind === "carry" && w.moved;
    setTimeout(() => (pulled = false), 0);
    finish(e.type === "pointercancel" ? null : e.clientY);
    // what was pressed, or just put down, is what you type about next
    if (w.kind === "carry" && e.type === "pointerup" && pieceOf(w.id)) pressedAt(toRoom(e.clientX, e.clientY), get().selected ?? w.id);
  };
  const away = () => {
    elsewhere.clear();
    if (way) finish(null);
  };
  // (on all of the page: a second finger may well land on the buttons over the piece)
  addEventListener("pointerdown", down, true);
  addEventListener("pointermove", move, true);
  addEventListener("pointerup", up, true);
  addEventListener("pointercancel", up, true);
  addEventListener("blur", away);
  return () => {
    away();
    removeEventListener("pointerdown", down, true);
    removeEventListener("pointermove", move, true);
    removeEventListener("pointerup", up, true);
    removeEventListener("pointercancel", up, true);
    removeEventListener("blur", away);
    delete stage.dataset.over;
  };
}

// ---------------------------------------------------------------- what is under the mouse

let looking = 0;
/** The pointer says what it could press, or take hold of. Looked up once a frame at most. */
export function hover(stage: HTMLElement, e: PointerEvent) {
  if (looking) return;
  const { clientX, clientY, target } = e;
  looking = requestAnimationFrame(() => {
    looking = 0;
    const t = target as HTMLElement;
    const o = t.closest?.("[data-ui]:not(.seat-grip)") ? null : pieceUnder(clientX, clientY, false, !get().decorating && onThing(t));
    const on = !o || !inFront(o.props, { target, clientX, clientY }) ? "" : !get().decorating && does(o.props) ? "press" : "grab";
    if ((stage.dataset.over ?? "") !== on) stage.dataset.over = on;
  });
}

// Where each person sits on the sofa. Everything here follows from what both devices already know, so that the two
// screens always show the same thing: where each of them chose to sit, and what hangs in the middle of the wall.
import type { UserId } from "../../shared/doc";
import { cameLater } from "../came-on";
import type { State } from "../store";

/** The far edge of the table, in room units: whoever sits there is hidden below it. */
export const TABLE_EDGE = 800;
/** How far along the sofa anyone can sit. */
export const SOFA = [230, 1370] as const;
/** The middles of two people who sit shoulder to shoulder are this far apart. No nearer: they would sit on each other. */
export const TOUCH = 296;
const keep = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
/** Up to here they are sitting together, and would rather watch a film side by side than from the two ends of the sofa. */
export const CLOSE = 400;

const USUAL = { a: 530, b: 1070 };
/** where they go when something hangs in the middle that their heads would be in front of */
const APART = { a: 318, b: 1282 };
/** and when it hangs so low that nobody can sit under it: then one of you comes over to the other's side */
const ENDS = { a: SOFA[0], b: SOFA[1] };
/** As low as anyone sinks into the sofa, in room units for the top of their head: you still see them speak over the table. */
const LOWEST = 610;

export type Seen = Pick<State, "me" | "place" | "way" | "peers" | "cam" | "camHeld" | "rear" | "seat" | "doc"> & Partial<Pick<State, "seated">>;
export interface Middle {
  x: number;
  w: number;
  /** how far down the wall it reaches */
  foot: number;
}

/** What hangs in the middle of the wall, low enough that heads would be in front of it. Of several, the lowest. */
export function middleOf(doc: State["doc"]): Middle | null {
  let low: Middle | null = null;
  for (const o of Object.values(doc?.objects ?? {})) {
    if (o.boxed || o.type !== "activity" || o.x >= 1000 || o.x + o.w <= 600 || o.y + o.h <= 400) continue;
    if (!low || o.y + o.h > low.foot) low = { x: o.x, w: o.w, foot: o.y + o.h };
  }
  return low;
}

/** Whether there is room for two on its left, and on its right. */
const beside = (on: Middle) => ({ left: SOFA[0] + TOUCH + 44 <= on.x, right: on.x + on.w <= SOFA[1] - TOUCH - 44 });
/** Whether it reaches down to where even heads as low as they go would cover it, and there is room for two beside it. */
const isLow = (on: Middle) => on.foot > LOWEST + 30 && (beside(on).left || beside(on).right);
const homes = (on: Middle | null) => (!on ? USUAL : isLow(on) ? ENDS : APART);

/** Where the middle of the two of them is when they watch it together, coming from `from`: under it, or beside it. */
function togetherAt(on: Middle, from: number): number {
  if (!isLow(on)) return keep(on.x + on.w / 2, 600, 1000);
  const room = beside(on);
  return room.left && (from <= 800 || !room.right) ? SOFA[0] + TOUCH / 2 : SOFA[1] - TOUCH / 2;
}

interface Choice {
  /** whether they are at the table, or about to be: their camera is on and they like to sit there */
  at: boolean;
  /** where they chose to sit, or null for their usual place */
  place: number | null;
  /** whether that is only to make way for what hangs in the middle */
  way: boolean;
}
export function choiceOf(s: Seen, user: UserId): Choice {
  if (s.me === user) return { at: s.cam && !s.camHeld && s.seat && !s.rear, place: s.place, way: s.way };
  // (of somebody's devices, the one that shows their face: see faceOf in call.ts)
  let face: Seen["peers"][string] | null = null;
  for (const k in s.peers) {
    const p = s.peers[k]!;
    if (p.user === user && p.cam && !(face && cameLater(face.session, p.session))) face = p;
  }
  return face?.seat ? { at: true, place: face.place ?? null, way: !!face.way } : { at: false, place: null, way: false };
}
const other = (s: Seen) => choiceOf(s, s.me === "b" ? "a" : "b");

/** Where both of them sit, in room units along the wall. Ana's side is always the left. */
export function places(s: Seen): Record<UserId, number> {
  const [A, B] = [choiceOf(s, "a"), choiceOf(s, "b")];
  const on = middleOf(s.doc);
  const home = homes(on);
  let a = keep(A.place ?? home.a, SOFA[0], SOFA[1] - TOUCH);
  let b = keep(B.place ?? home.b, SOFA[0] + TOUCH, SOFA[1]);
  if (A.at && B.at && b - a < TOUCH) {
    // Whoever chose a place keeps it, and the one without a wish sits down beside them; so does the one who had only made
    // way for what is gone by now, and is about to go back. If both chose the same spot at the same moment, each gives half.
    const [hers, his] = [A, B].map((c) => c.place !== null && (on || !c.way));
    const mid = on && isLow(on) ? togetherAt(on, (a + b) / 2) : (a + b) / 2;
    if (hers && !his) b = a + TOUCH;
    else if (his && !hers) a = b - TOUCH;
    else [a, b] = [mid - TOUCH / 2, mid + TOUCH / 2];
  }
  return { a, b };
}

export const seatOf = (s: Seen, user: UserId): number => places(s)[user];

/** Where the other person sits, by their own wish or because I am already there; null when they are not at the table. */
function theirs(s: Seen): number | null {
  const them = s.me === "b" ? "a" : "b";
  const c = choiceOf(s, them);
  if (!c.at) return null;
  return places(c.place === null && s.me && s.seated?.[s.me] ? s : { ...s, place: null })[them];
}

/** The nearest I can get to where I want to go: on the sofa, and beside the other person, never on them or past them. */
export function mayGo(s: Seen, x: number): number {
  const beside = theirs(s);
  const to = s.me === "b" ? keep(x, (beside ?? SOFA[0]) + TOUCH, SOFA[1]) : keep(x, SOFA[0], (beside ?? SOFA[1]) - TOUCH);
  return Math.round(to);
}

/** Whether going to x would put me right beside them. */
export const besideThem = (s: Seen, x: number) => {
  const p = theirs(s);
  return p !== null && Math.abs(p - x) <= CLOSE;
};

/**
 * The place beside somebody who has only gone where they are to watch something together with me: I was away for a moment,
 * and sit down there again. Null when there is no such place.
 */
export function keptForMe(s: Seen): number | null {
  const them = other(s);
  return them.at && them.way && them.place !== null ? mayGo(s, them.place + (s.me === "b" ? TOUCH : -TOUCH)) : null;
}

/**
 * Two who move towards each other at the same moment can end up wanting places that overlap, because neither has heard
 * of the other's yet; and whoever finds somebody in their usual place sits down beside them. Then this is where I am
 * shown, to be made my own wish, so that from there on each can move without the other moving too. Null when there is
 * nothing to settle.
 */
export function settled(s: Seen): number | null {
  const [A, B] = [choiceOf(s, "a"), choiceOf(s, "b")];
  const on = middleOf(s.doc);
  const home = homes(on);
  if (!on && (A.way || B.way)) return null; // (somebody is about to go back to where they were)
  if (!s.me || !A.at || !B.at || (B.place ?? home.b) - (A.place ?? home.a) >= TOUCH) return null;
  const p = places(s);
  const to = s.me === "a" ? Math.floor(p.a) : Math.ceil(p.b);
  return to === s.place ? null : to;
}

/**
 * My half of the way: if the other person does the same, we sit shoulder to shoulder in the middle. When something hangs
 * there that nobody can sit under, all the way over to them, if there is room for two at their end.
 */
export function halfWay(s: Seen): number {
  const on = middleOf(s.doc);
  if (on && isLow(on)) {
    if (s.me === "b") return beside(on).left ? mayGo(s, SOFA[0] + TOUCH) : seatOf(s, "b");
    return beside(on).right ? mayGo(s, SOFA[1] - TOUCH) : seatOf(s, "a");
  }
  return mayGo(s, 800 + ((s.me === "b" ? 1 : -1) * TOUCH) / 2);
}

/** Where I would sit if I had not chosen anything. */
export const usual = (s: Seen) => homes(middleOf(s.doc))[s.me ?? "a"];

/** Whether there is any nearer to go for me. */
export const canCloser = (s: Seen) => !!s.me && Math.abs(halfWay(s) - seatOf(s, s.me)) >= 14 && Math.abs(halfWay(s) - usual(s)) >= 14;

/** Whether I am nearer to them than I usually sit. */
export function movedCloser(s: Seen): boolean {
  if (!s.me || s.place === null) return false;
  return s.me === "a" ? seatOf(s, "a") > usual(s) + 12 : seatOf(s, "b") < usual(s) - 12;
}

/** The middle between two who sit close together; null when they do not. */
export function closeAt(s: Seen): number | null {
  if (!choiceOf(s, "a").at || !choiceOf(s, "b").at) return null;
  const p = places(s);
  return p.b - p.a <= CLOSE ? (p.a + p.b) / 2 : null;
}

/**
 * The same, unless one of them is on their way: when both make way, each hears of the other's new place a moment later, and
 * for that moment the two places do not go together.
 */
export function settledAt(s: Seen): number | null {
  const home = homes(middleOf(s.doc));
  const apart = (choiceOf(s, "b").place ?? home.b) - (choiceOf(s, "a").place ?? home.a);
  return apart > TOUCH - 2 ? closeAt(s) : null;
}

/** How far from the place to watch it together they may sit and still be taken along when it is hung elsewhere. */
const THERE = 130;

/**
 * Something has just been hung in the middle of the wall, or moved there, or taken down. Two who sit close stay together
 * and go where they can both see it; everyone else sits to the side, and comes back afterwards. Each device decides this
 * for its own person only, and both decide alike.
 * `before`: where I sat before I made way (null: my usual place; undefined: I did not). `lately`: the middle between the
 * two of them when they last sat close or were about to, if that was a moment ago (what the other person does can be heard
 * of before what they did it for, or after it has been moved on). Returns my new place, or undefined to leave it as it is.
 */
export function makeWay(was: Seen, is: Seen, before: number | null | undefined, lately: number | null = null): number | null | undefined {
  const [had, has] = [middleOf(was.doc), middleOf(is.doc)];
  if (!is.me || !was.doc || (!had && !has)) return undefined;
  // (it hangs as it did, and something else in the room has changed: a film was paused, a lamp was lit)
  if (had && has && had.x === has.x && had.w === has.w && had.foot === has.foot) return undefined;
  // (if the other person has made way too, they are about to go back as well: where they still sit is not in my way)
  if (!has) return before && !other(is).way ? mayGo(is, before) : before;
  const from = settledAt(was) ?? (was.way || other(was).way ? lately : null) ?? closeAt(was);
  if (from === null) return had || is.place === null ? undefined : null;
  const to = togetherAt(has, from);
  // (it was there already and has only been moved: that matters to two who watch it together, if it is by much)
  if (had && (Math.abs(togetherAt(had, from) - from) > THERE || Math.abs(to - from) < 90)) return undefined;
  return Math.round(to + (is.me === "a" ? -TOUCH : TOUCH) / 2);
}

/**
 * How much lower somebody at x sits so that their head is not in front of what the two of them are watching. `crown` is
 * where the top of their head is otherwise. It comes on little by little as they move in front of it.
 */
export function wayDown(on: Middle | null, x: number, crown: number): number {
  if (!on) return 0;
  const inFront = Math.min(x + 80 - on.x, on.x + on.w - (x - 80));
  return Math.max(0, Math.min(on.foot + 8, LOWEST) - crown) * keep(inFront / 90, 0, 1);
}

/**
 * The words somebody types lie on the table in front of them. When they sit close, each one's words keep to their own
 * side, so that they never lie on each other.
 */
export function wordsAt(s: Seen, user: UserId): { left: number; width: number } {
  const p = places(s);
  const [A, B] = [choiceOf(s, "a"), choiceOf(s, "b")];
  let [left, right] = [p[user] - 220, p[user] + 220];
  if (A.at && B.at) {
    const between = (p.a + p.b) / 2;
    if (user === "a") right = Math.min(right, between - 8);
    else left = Math.max(left, between + 8);
  }
  return { left, width: right - left };
}

// ---------------------------------------------------------------- remembered for the evening

const KEY = "room-place";
/** An evening that runs past midnight still counts as that evening (the room's lamps go by the same rule). */
const evening = (t: number) => {
  const d = new Date(t - 4 * 3600 * 1000);
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export function rememberPlace(place: number | null, now = Date.now()) {
  try {
    if (place === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ place, evening: evening(now) }));
  } catch {}
}

/** Where I sat earlier this evening; null tomorrow, when everyone starts from their usual place again. */
export function rememberedPlace(now = Date.now()): number | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return v && v.evening === evening(now) && Number.isFinite(v.place) ? keep(v.place, SOFA[0], SOFA[1]) : null;
  } catch {
    return null;
  }
}

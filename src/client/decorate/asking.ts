// Asking for something in words while decorating: the spot that was pressed, sending it off, and not losing it when the
// line drops. What comes back (the tags of both, and what became of each) is in the store, as `asks`.
import { ASK_WORDS, partAt, thingAt, type Ask } from "../../shared/asks";
import { newId, ROOM_H, ROOM_W, type Obj } from "../../shared/doc";
import { isPiece, PIECES } from "../../shared/pieces";
import { decorate, get, isReached, noLine, now, placeInOrder, sendNow, set, subscribe, type State } from "../store";

export interface Spot {
  x: number;
  y: number;
  /** the thing or the piece of furniture there, or null for a bare spot */
  about: string | null;
  /** something has been asked for here already. What is typed next is still about it ("a bit more") */
  asked?: boolean;
}

/** Where the tag of something hangs that was asked for without pressing anywhere: high up on the part of the wall that is on this screen. */
const nowhere = (s: State) => ({
  x: Math.round(Math.min(ROOM_W - 200, Math.max(200, s.view.cx))),
  y: Math.round(Math.min(560, Math.max(140, s.view.cy - (0.3 * s.vh) / s.view.zoom))),
});

const middle = (o: Obj) => ({ x: Math.round(o.x + o.w / 2), y: Math.round(o.y + o.h / 2) });

/** Pressed while decorating: what is typed next is about this. `id` is the thing under the finger, when that is known. */
export function pressedAt(p: { x: number; y: number }, id?: string | null) {
  const s = get();
  if (!s.decorating || !s.doc || p.x < 0 || p.y < 0 || p.x > ROOM_W || p.y > ROOM_H) return;
  set({ spot: { x: Math.round(p.x), y: Math.round(p.y), about: id ?? thingAt(s.doc, p.x, p.y)?.id ?? null } });
}

/** What the next ask is about: the thing in hand, if it is another one than was pressed; else the spot that was pressed. */
export function spotNow(s: State = get()): Spot | null {
  const held = s.selected && s.spot?.about !== s.selected ? s.doc?.objects[s.selected] : null;
  if (held && !held.boxed) return { ...middle(held), about: held.id };
  if (!s.spot) return null;
  const o = s.spot.about ? s.doc?.objects[s.spot.about] : null;
  return s.spot.about && (!o || o.boxed) ? { ...s.spot, about: null } : s.spot;
}

/** Move the spot from the keyboard, starting from the middle of what is on the screen. */
export function nudge(dx: number, dy: number) {
  const s = get();
  const from = spotNow(s) ?? { x: s.view.cx, y: s.view.cy };
  const keep = (v: number, most: number) => Math.min(most, Math.max(0, v));
  set({ selected: null });
  pressedAt({ x: keep(from.x + dx, ROOM_W), y: keep(from.y + dy, ROOM_H) });
}

/** What to call the thing that was pressed, and whether something of what is in it goes along. */
export function named(s: State, spot: Spot | null): string {
  const o = spot?.about ? s.doc?.objects[spot.about] : null;
  if (!o) return "";
  if (isPiece(o)) return `this ${(PIECES[o.props.kind]?.name ?? "").replace(/^(an?|the) /, "") || "piece"}`;
  if (o.type === "tile") return "this window";
  if (o.type !== "activity") return `this ${o.type}`;
  const what = String(o.props.activity);
  return what === "video" ? "this film" : what === "window" ? "this" : `this ${s.activities.find((a) => a.id === what)?.name.toLowerCase() ?? "game"}`;
}

/** Where a bare spot is, for whoever cannot see it. */
export const placeOf = (spot: Spot) => ({ wall: "on the wall", sofa: "on the sofa", table: "on the table", outside: "by the big window" })[partAt(spot.x, spot.y)];

// ---------------------------------------------------------------- sending it

// What was asked and has not come back from the room yet. It is kept with this tab, so a page that loads itself again
// (a new release, a tired phone) does not lose it; and it is only ever sent on in the name of whoever wrote it.
const KEY = "room-asks";
interface Sending {
  room: string;
  me: string;
  ask: Ask;
  /** its place among all that was done here: what was moved or hung before it goes first, so that the helper sees it */
  ord: number;
  /** the line (its session) it was last sent over */
  over?: string | null;
  /** they thought better of it: it is only kept to tell the room so, in case it did arrive */
  down?: boolean;
}
let sending: Sending[] = [];
try {
  const kept = JSON.parse(sessionStorage.getItem(KEY) ?? "[]");
  if (Array.isArray(kept)) sending = kept.filter((k) => typeof k?.ask?.id === "string" && typeof k.ask.text === "string" && typeof k.ord === "number");
} catch {}

function keep() {
  try {
    if (sending.length) sessionStorage.setItem(KEY, JSON.stringify(sending));
    else sessionStorage.removeItem(KEY);
  } catch {}
}

/** It is on this device only, until the line is back. */
export const isUnsent = (id: string) => sending.some((k) => k.ask.id === id);

/** Send on what has not gone over this line yet, each once everything done before it has arrived. */
let again: ReturnType<typeof setTimeout> | undefined;
function post() {
  clearTimeout(again);
  const s = get();
  if (s.phase !== "in" || !s.session) return; // (every new line starts with this)
  let waits = false;
  for (const { ask: a, ...k } of sending) {
    if (k.over === s.session || k.down) continue;
    if (isReached(k.ord) && sendNow({ t: "ask", id: a.id, text: a.text, x: a.x, y: a.y, about: a.about, ...(a.free ? { free: true } : {}) })) sending = sending.map((x) => (x.ask === a ? { ...x, over: s.session } : x));
    else waits = true;
  }
  keep();
  if (waits) again = setTimeout(post, 100);
}

/** Ask for what has been typed. True if there was anything to ask for. */
export function ask(): boolean {
  const s = get();
  const text = s.asking.trim().slice(0, ASK_WORDS);
  if (!text || !s.me || !s.roomId) return false;
  const spot = spotNow(s);
  const a: Ask = { id: newId("k"), by: s.me, at: now(), text, ...(spot ? { x: spot.x, y: spot.y, about: spot.about } : { ...nowhere(s), about: null, free: true }), state: "waiting", say: "", then: null };
  sending.push({ room: s.roomId, me: s.me, ask: a, ord: placeInOrder() });
  keep();
  set({ asks: [...s.asks, a], asking: "", selected: null, spot: spot && { ...spot, asked: true } });
  post();
  asked();
  return true;
}

// Every new line starts with all the asks the room knows of. What it does not know is sent (again): the room tells by its
// id that it is the same one.
let session: string | null = null;
subscribe(() => {
  const s = get();
  if (s.phase !== "in" || !sending.length) return;
  const fresh = session !== s.session;
  session = s.session;
  const there = (k: Sending) => s.asks.find((a) => a.id === k.ask.id);
  const left = sending.filter((k) => {
    if (k.room !== s.roomId || k.me !== s.me) return false;
    if (k.down) return !fresh || !!there(k); // (a room that does not know of it by now never will)
    return !there(k) || there(k) === k.ask;
  });
  const settled = left.length !== sending.length;
  sending = left;
  if (settled) keep();
  if (fresh) for (const k of left) if (k.down) sendNow({ t: "ask-down", id: k.ask.id });
  const down = left.filter((k) => k.down && there(k)).map((k) => k.ask.id);
  const lost = fresh ? left.filter((k) => !k.down && !there(k)).map((k) => k.ask) : [];
  if (lost.length || down.length) set({ asks: [...s.asks.filter((a) => !down.includes(a.id)), ...lost].sort((p, q) => p.at - q.at) });
  if (fresh) again = setTimeout(post, 0); // (after what else a new line starts with)
});

// Whoever begins to decorate has the room look whether anybody is there to help. It does not look at any other time.
let began: string | null = null;
subscribe(() => {
  const s = get();
  const line = s.decorating && s.phase === "in" ? s.session : null;
  if (line === began) return;
  began = line;
  if (line) sendNow({ t: "ask-who" });
});

/** How near its pin somebody's pointer has to be to count as still resting there, in screen pixels. */
const ON_IT = 16;
/** Somebody has just asked, and their pointer still rests where they pressed: on the pin of their own slip. */
export const atOwnSlip = (s: State, p: { user: string; cursor: { x: number; y: number } | null }) =>
  s.decorating && s.asks.some((a) => a.by === p.user && !!p.cursor && Math.hypot(a.x - p.cursor.x, a.y - p.cursor.y) * s.view.zoom < ON_IT);

export function takeDown(id: string) {
  const mine = sending.find((k) => k.ask.id === id);
  if (!mine) {
    if (get().phase !== "in" || !sendNow({ t: "ask-down", id })) noLine();
    return;
  }
  // The room has not said that it knows of this one. If it was never sent, that is all; if it was, the room is told, now
  // and again on the next line, since this one may be dead already.
  sending = mine.over ? sending.map((k) => (k === mine ? { ...k, down: true } : k)) : sending.filter((k) => k !== mine);
  keep();
  set({ asks: get().asks.filter((a) => a.id !== id) });
  if (mine.over && get().phase === "in") sendNow({ t: "ask-down", id });
}

// ---------------------------------------------------------------- a page that loads itself again

// A new release, or a phone that ran out of memory: whoever was decorating goes on where they were, with the words they
// had typed so far. (Only in this tab, only the same person in the same room, and not a day later.)
const HERE = "room-decorating";
window.addEventListener("pagehide", () => {
  const { decorating, roomId, me, asking, spot } = get();
  try {
    if (decorating && me) sessionStorage.setItem(HERE, JSON.stringify({ room: roomId, me, asking, spot, at: Date.now() }));
    else sessionStorage.removeItem(HERE);
  } catch {}
});
const stop = subscribe(() => {
  const s = get();
  if (s.phase !== "in") return;
  stop();
  try {
    const was = JSON.parse(sessionStorage.getItem(HERE) ?? "null");
    sessionStorage.removeItem(HERE);
    if (!was || was.room !== s.roomId || was.me !== s.me || Date.now() - was.at > 5 * 60_000 || s.asking) return;
    if (!s.decorating) decorate(true);
    const spot = [was.spot?.x, was.spot?.y].every(Number.isFinite) ? { x: was.spot.x, y: was.spot.y, about: typeof was.spot.about === "string" ? was.spot.about : null, asked: !!was.spot.asked } : null;
    set({ asking: String(was.asking ?? "").slice(0, ASK_WORDS), spot });
  } catch {}
});

// ---------------------------------------------------------------- said once

const TOLD = "room-asked";
let told = (() => {
  try {
    return localStorage.getItem(TOLD) === "yes";
  } catch {
    return false;
  }
})();
/** Whether something has been asked from this device before: what goes where need not be said each time. */
export const hasAsked = () => told;
function asked() {
  told = true;
  try {
    localStorage.setItem(TOLD, "yes");
  } catch {}
}

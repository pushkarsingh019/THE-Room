// Moving yourself along the sofa: by the hand, with the arrow keys, or with the button on the bar. Only ever yourself.
// The other person sees it as it happens, because it goes to them the way a pointer does.
import { get, set, setView, sitAt, subscribe, type State } from "../store";
import { besideThem, choiceOf, closeAt, halfWay, keptForMe, makeWay, mayGo, middleOf, movedCloser, places, rememberedPlace, rememberPlace, seatOf, settled, settledAt, TOUCH, usual } from "./seat-place";

/** how far one press of an arrow key goes, in room units */
const STEP = 24;

const seatedNow = (s: State) => !!s.me && choiceOf(s, s.me).at;

/** Go there, or as near as there is room, and remember it for the evening. Close to the usual place is the usual place. */
export function moveTo(x: number, done = true) {
  held = !done;
  const s = get();
  if (!seatedNow(s)) return;
  let place: number | null = mayGo(s, x);
  if (done && Math.abs(place - usual(s)) < 14) place = null;
  beforeTheFilm = undefined;
  sitAt(place);
  if (done) rememberPlace(place);
}
/** I am being pulled along by the hand at this moment. */
let held = false;

/** The button: over to the middle, or back to where I usually sit. */
export function closerOrBack() {
  const s = get();
  if (movedCloser(s)) {
    beforeTheFilm = undefined;
    sitAt(null);
    rememberPlace(null);
  } else {
    moveTo(halfWay(s));
    bothInSight();
  }
}

/** Whether all of the wall between these two shows on this screen. */
const shows = (s: State, left: number, right: number) => Math.abs((left + right) / 2 - s.view.cx) + (right - left) / 2 <= s.vw / s.view.zoom / 2 + 1;

/** the look round that is under way: a new one takes its place, or the two would pull the wall about between them */
let looking = 0;
/** An upright phone shows only part of the wall. When you sit down beside somebody, look at the two of you, and at what you watch. */
function bothInSight() {
  cancelAnimationFrame(looking);
  looking = 0;
  const s = get();
  if (s.vh <= s.vw * 1.15 || s.focus || !choiceOf(s, s.me === "a" ? "b" : "a").at) return;
  const p = places(s);
  const on = middleOf(s.doc);
  const [left, right] = [Math.min(p.a - 190, on?.x ?? 9999), Math.max(p.b + 190, on ? on.x + on.w : 0)];
  if (shows(s, left, right)) return;
  const from = s.view;
  const to = { cx: (left + right) / 2, cy: from.cy, zoom: Math.max(s.fit, Math.min(from.zoom, s.vw / (right - left))) };
  const ms = matchMedia("(prefers-reduced-motion: reduce)").matches ? 1 : 900;
  const t0 = performance.now();
  let mine = from;
  const go = (t: number) => {
    looking = 0;
    if (get().view !== mine) return; // (a finger has taken hold of the wall meanwhile: it knows better)
    const k = Math.min(1, Math.max(0, (t - t0) / ms));
    const e = k * k * (3 - 2 * k);
    setView({ cx: from.cx + (to.cx - from.cx) * e, cy: from.cy, zoom: from.zoom + (to.zoom - from.zoom) * e });
    mine = get().view;
    if (k < 1) looking = requestAnimationFrame(go);
  };
  looking = requestAnimationFrame(go);
}

/**
 * The place I left when something was hung in the middle and I made way for it, to go back to when it is taken down:
 * null for my usual one, undefined when I did not make way.
 */
let beforeTheFilm: number | null | undefined;

/**
 * Where I sit when I sit down. Yesterday's place is not today's; what hangs in the middle is not to be sat in front of,
 * unless that is where the other person is; and if they have sat down in my place meanwhile, it is theirs. What I do only
 * because of what hangs there is no wish of mine: when it is taken down I go back to where I was today.
 */
function sittingDown(s: State, chosenHere: boolean): number | null {
  const today = rememberedPlace();
  const hung = !!middleOf(s.doc);
  if (chosenHere && hung) return s.place === null ? null : mayGo(s, s.place);
  if (!hung) return today === null ? null : mayGo(s, today);
  const kept = keptForMe(s);
  if (today === null && kept === null) return null;
  beforeTheFilm = today;
  if (kept !== null) return kept;
  const to = mayGo(s, today!);
  return besideThem(s, to) ? to : null;
}

/** For so long (in milliseconds) two who sat close count as sitting close: see `lately` in makeWay. */
const LATELY = 1500;

/** what decides who sits where */
const ON_WHAT = ["peers", "place", "way", "cam", "camHeld", "seat", "rear", "doc"] as const;

/** Keeps my own place in step with the evening, the wall and the arrow keys. */
export function lookAfterMyPlace(): () => void {
  if (get().place === null) {
    const place = rememberedPlace();
    if (place !== null) set({ place });
  }
  /** whether my place comes from this page, and not from what the device remembered before it was opened */
  let chosenHere = false;
  let was = get();
  let settling: ReturnType<typeof setTimeout> | undefined;
  let soon: ReturnType<typeof setTimeout> | undefined;
  let close: { at: number; t: number } | null = null;
  const settle = () => {
    settling = undefined;
    const to = held ? null : settled(get());
    if (to === null) return;
    sitAt(to, beforeTheFilm !== undefined);
    if (beforeTheFilm === undefined) rememberPlace(to);
  };
  const off = subscribe(() => {
    const is = get();
    const before = was;
    was = is;
    if (!is.me) return;
    const at = settledAt(before);
    if (at !== null) close = { at, t: performance.now() };
    if (seatedNow(is) && !seatedNow(before)) {
      const to = sittingDown(is, chosenHere);
      const way = beforeTheFilm !== undefined;
      if (to !== is.place || way !== is.way) sitAt(to, way);
    } else if (is.doc !== before.doc) {
      const to = makeWay(before, is, beforeTheFilm, close && performance.now() - close.t < LATELY ? close.at : null);
      if (!middleOf(is.doc)) beforeTheFilm = undefined;
      else if (to !== undefined && beforeTheFilm === undefined) beforeTheFilm = before.place;
      if (to !== undefined) {
        const p = places(before);
        // (or this screen is just about to look at the two of them, or doing so)
        const together = !!soon || !!looking || (closeAt(before) !== null && shows(before, p.a - 60, p.b + 60));
        sitAt(to, beforeTheFilm !== undefined);
        // (it may be moved on before I have heard that the other person has come along too)
        if (to !== null && middleOf(is.doc)) close = { at: to + (is.me === "a" ? TOUCH : -TOUCH) / 2, t: performance.now() };
        // (when both have gone there)
        clearTimeout(soon);
        if (together) soon = setTimeout(() => ((soon = undefined), closeAt(get()) !== null && bothInSight()), 500);
      }
    }
    if (is.place !== before.place) chosenHere = true;
    // (in a moment, when both devices have heard of both wishes)
    if (!settling && ON_WHAT.some((k) => is[k] !== before[k]) && settled(is) !== null) settling = setTimeout(settle, 600);
  });
  const key = (e: KeyboardEvent) => {
    if ((e.key !== "ArrowLeft" && e.key !== "ArrowRight") || e.metaKey || e.ctrlKey || e.altKey || e.defaultPrevented) return;
    const s = get();
    if (!s.me || !s.seated[s.me] || s.selected || s.editing || s.focus || s.panel || s.decorating) return;
    const on = document.activeElement as HTMLElement | null;
    if (on && (/^(INPUT|TEXTAREA|SELECT|IFRAME)$/.test(on.tagName) || on.isContentEditable)) return;
    e.preventDefault();
    moveTo(seatOf(s, s.me) + (e.key === "ArrowLeft" ? -STEP : STEP));
  };
  addEventListener("keydown", key);
  return () => {
    off();
    clearTimeout(settling);
    clearTimeout(soon);
    cancelAnimationFrame(looking);
    removeEventListener("keydown", key);
  };
}

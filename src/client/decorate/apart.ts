// Slips do not cover each other, nor what was asked for on them, nor the buttons of what is in hand: a later one hangs on
// a longer thread, or on the other side of its pin. And no slip ever lies over the switches of your own camera and
// microphone: somebody would press the paper, and the other one would see or hear them without their knowing.
import { ROOM_H, ROOM_W, type Obj } from "../../shared/doc";
import { get, stageCentre, subscribe, type State } from "../store";
import { GAP, hangClear, threadTo, type Box, type Edge } from "./hanging";

const SWITCHES = ".tile.mine .tile-controls";
/** The buttons of a thing on the wall, and those of a piece of furniture. They lie in front of the slips. */
const BUTTONS = ".selection :is(.toolbar, .handle), .in-hand-bar, .in-hand .handle";
/** What the field for asking stands in, along the bottom of the room. */
const theTray = () => document.querySelector(".ask-bar, .ask-key")?.closest(".tray, .panel");
/** Where that begins. On a phone the camera and the microphone lie just over the tray, where a slip would have its undo. */
function under(tall: number) {
  const tray = theTray()?.getBoundingClientRect().top ?? tall;
  const call = innerWidth < 760 ? document.querySelector(".decorating .bar-call")?.getBoundingClientRect() : null;
  return call?.height ? Math.min(tray, call.top - GAP) : tray;
}

/** Paper does not hang quite straight, and swings a little further than it measures. */
const SWAY = 4;
/** So far the thread goes in behind the paper. */
const INTO = 7;
/** What somebody is moving about is waited for until it has been still for so long, in milliseconds. */
const STILL = 160;

/** The box a thing is seen in, in room units, also when it is turned. */
function boxOf(o: Obj): Box {
  const turn = (o.rot * Math.PI) / 180;
  const [c, s] = [Math.abs(Math.cos(turn)), Math.abs(Math.sin(turn))];
  const [w, h] = [(o.w * c + o.h * s) / 2, (o.w * s + o.h * c) / 2];
  const [x, y] = [o.x + o.w / 2, o.y + o.h / 2];
  return { l: x - w, r: x + w, t: y - h, b: y + h };
}

/**
 * How far a slip can hang and still be seen: up and down to the edges of the screen, when the room is moved as far as it
 * goes, and not under the tray; and to both sides as far as the screen goes now.
 */
function reach(s: State): Edge {
  const tall = stageCentre(s).y * 2; // (as much of the screen as the room has to itself)
  const room = ROOM_H * s.view.zoom;
  const free = Math.max(12, (tall - room) / 2);
  const middle = s.view.cx * s.view.zoom;
  return { l: middle - s.vw / 2 + GAP, r: middle + s.vw / 2 - GAP, t: -free, b: room + free - Math.max(0, tall - under(tall)) };
}

/** Keep the slips in `all` apart. `place` puts them where they belong; it is done again by itself when something else moves. */
export function keepApart(all: HTMLElement) {
  /** where the things that were asked for are, since nobody last had anything in hand */
  const things = new Map<string, Box | null>();
  const thing = (s: State, id: string): Box | null => {
    if (!s.dragging || !things.has(id)) {
      const o = s.doc?.objects[id];
      things.set(id, o && !o.boxed ? boxOf(o) : null);
    }
    return things.get(id)!;
  };

  function place() {
    const s = get();
    const zoom = s.view.zoom;
    const zero = all.getBoundingClientRect();
    // (where less motion is wanted, a room that has just come nearer is still measured as large as it was)
    const k = (zoom * ROOM_W) / zero.width;
    const seen = (selector: string, more = 0): Box[] =>
      [...document.querySelectorAll(selector)].map((e) => {
        const r = e.getBoundingClientRect();
        return { l: (r.left - zero.left) * k - more, r: (r.right - zero.left) * k + more, t: (r.top - zero.top) * k - more, b: (r.bottom - zero.top) * k + more };
      });
    const never = seen(SWITCHES, SWAY);
    const taken = s.asking ? [] : seen(BUTTONS); // (they are gone while words are being written)
    const edge = reach(s);
    // (the one that is being written comes last, and hangs over the others)
    for (const el of all.querySelectorAll<HTMLElement>(".ask")) {
      const draft = !el.dataset.ask;
      const paper = el.querySelector<HTMLElement>(".ask-paper")!;
      const [w, h] = [paper.offsetWidth, paper.offsetHeight + 4];
      const y = Number(el.dataset.y);
      const x = Number(el.dataset.x) * zoom;
      const from = y * zoom;
      const own = (s.asks.find((a) => a.id === el.dataset.ask)?.on ?? []).flatMap((id) => thing(s, id) ?? []).map((b) => ({ l: b.l * zoom, r: b.r * zoom, t: b.t * zoom, b: b.b * zoom }));
      const slip = { l: x - (w * Number(el.dataset.over)) / 10, w, h, x, from, low: y > ROOM_H * 0.62 };
      const hung = hangClear(slip, edge, { never, others: draft ? [] : taken, own });
      const { up, step } = hung;
      const l = slip.l + hung.aside;
      if (!draft) taken.push(up ? { l, r: l + w, t: from - step - h, b: from - step } : { l, r: l + w, t: from + step, b: from + step + h });
      el.toggleAttribute("data-up", up);
      el.style.setProperty("--step", `${Math.round(step)}px`);
      el.style.setProperty("--aside", `${Math.round(hung.aside)}px`);
      const { long, turn } = threadTo(slip, hung);
      el.style.setProperty("--thread", long ? `${Math.round(long) + INTO}px` : "0px");
      el.style.setProperty("--turn", `${turn.toFixed(3)}rad`);
      // (one on a thread hangs behind the rest, so that the thread is not drawn across them)
      if (!draft) el.style.zIndex = String((long ? 1 : 500) + taken.length);
    }
    watch();
  }

  // A slip that is opened, or gets its answer, is another size: the others make room. So is the tray, now and then, and
  // your switches are one more when the camera is on.
  const sizes = new ResizeObserver(() => place());
  const watched = new Set<Element>();
  function watch() {
    const now = new Set<Element>([...all.querySelectorAll(".ask-paper"), ...document.querySelectorAll(`${SWITCHES}, ${BUTTONS}`)]);
    const tray = theTray();
    if (tray) now.add(tray);
    for (const e of watched) if (!now.has(e)) (sizes.unobserve(e), watched.delete(e));
    for (const e of now) if (!watched.has(e)) (sizes.observe(e), watched.add(e));
  }

  // What they were asked for on is moved, your window is, or something is taken in hand: once that is done, they make room.
  let was = "";
  let later: ReturnType<typeof setTimeout> | undefined;
  const look = () => {
    const s = get();
    if (s.dragging) return;
    const at = (id: string) => {
      const o = s.doc?.objects[id];
      return o && !o.boxed ? `${o.x} ${o.y} ${o.w} ${o.h} ${o.rot}` : "";
    };
    const is = [s.selected, !!s.editing, s.selected && at(s.selected), s.me && at(`tile-${s.me}`), s.me && s.seated[s.me], s.cam, ...s.asks.flatMap((a) => a.on ?? []).map(at)].join();
    if (is === was) return;
    was = is;
    clearTimeout(later);
    later = setTimeout(place, STILL);
  };
  const off = subscribe(look);
  // (and while the room is only just there, things are still landing in it: they are measured again where they stay)
  const landed = (e: AnimationEvent) => e.animationName === "land" && place();
  document.addEventListener("animationend", landed);
  return {
    place,
    stop() {
      off();
      document.removeEventListener("animationend", landed);
      clearTimeout(later);
      sizes.disconnect();
    },
  };
}

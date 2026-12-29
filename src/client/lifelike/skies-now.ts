// The two people's skies as pictures, painted once and shared by everything that looks out on them: the big window on
// each side of the room, and the window each face hangs in.
import type { Sky } from "../sky";
import { get, now } from "../store";
import { airAt } from "./scene";
import { Outside, plainSky } from "./sky-picture";

type Side = "a" | "b";
const pictures: Partial<Record<Side, HTMLCanvasElement>> = {};
const watchers = new Set<(side: Side) => void>();
const skies: Partial<Record<Side, { hour: number; at: number }>> = {};

const coarse = matchMedia("(pointer: coarse)");
const still = matchMedia("(prefers-reduced-motion: reduce)");
/** How big they are: what the big windows need on the sharpest screens, and no more than a phone can carry. */
const WIDTH = coarse.matches ? 1024 : (globalThis.devicePixelRatio || 1) > 1.2 ? 2048 : 1536;
/** How often they are painted again. In between, a cloud goes less than a pixel; without the clouds only the light changes. */
const every = () => (still.matches ? 60_000 : coarse.matches ? 5000 : 2000);

export function skyPicture(side: Side): HTMLCanvasElement {
  let c = pictures[side];
  if (!c) {
    c = document.createElement("canvas");
    c.width = WIDTH;
    c.height = WIDTH * 0.75;
    pictures[side] = c;
  }
  return c;
}

let outside: Outside | null | undefined;
let refused = 0;
function view(): Outside | null {
  if (outside === undefined || outside?.lost) {
    try {
      outside = new Outside((name) => `/outside/${name}.webp?v=${get().build ?? ""}`, WIDTH, WIDTH * 0.75, !coarse.matches);
    } catch (e) {
      // (a graphics chip that has just been taken away is not given back at once)
      if (outside && ++refused < 6) return null;
      console.warn("this browser cannot paint what is outside", e);
      outside = null;
    }
  }
  return outside;
}

/** The room can be painted here: then so can what is outside, also when that did not work a moment ago. */
export function tryOutside() {
  if (outside !== null) return;
  outside = undefined;
  void paint("a");
  void paint("b");
  goOn();
}

const busy: Partial<Record<Side, boolean>> = {};
/** which sides show their view already, and not just a plain sky */
const there: Partial<Record<Side, boolean>> = {};

async function paint(side: Side) {
  const sky = skies[side];
  if (!sky || busy[side]) return;
  busy[side] = true;
  const t = now();
  // the clock is only read twice a minute, and the sky goes on in between (unless an hour was picked to look at)
  const { me, them } = get().hours;
  const picked = me !== null || them !== null;
  const at = sky.hour + (!picked ? Math.min(0.05, Math.max(0, (Date.now() - sky.at) / 3_600_000)) : 0);
  let ok = false;
  try {
    ok = (await view()?.paint(skyPicture(side), side, at, t)) ?? false;
  } finally {
    busy[side] = false;
  }
  if (ok) there[side] = true;
  else if (!there[side] || outside === null) plainSky(skyPicture(side).getContext("2d")!, at);
  for (const w of watchers) w(side);
}

let timer: ReturnType<typeof setTimeout> | undefined;
let seen: unknown;
/** Painting them keeps the graphics chip for a moment. So while somebody moves the room, or a thing in it, they wait for up to six seconds. */
function goOn(late = 0) {
  clearTimeout(timer);
  if (document.hidden || !watchers.size || outside === null) return; // (a plain sky only changes with the clock)
  timer = setTimeout(
    () => {
      const { view: at, dragging } = get();
      const moving = dragging || at !== seen;
      seen = at;
      if (moving && late < 6000) return goOn(late + 500);
      void paint("a");
      void paint("b");
      goOn();
    },
    late ? 500 : every(),
  );
}
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  void paint("a");
  void paint("b");
  goOn();
});

/** This side's hour is now this: paint its sky if that is new. */
export function keepSky(side: Side, sky: Sky) {
  const had = skies[side];
  if (had?.hour === sky.hour) return;
  skies[side] = { hour: sky.hour, at: Date.now() };
  // something to see until the pictures have come
  if (!had) plainSky(skyPicture(side).getContext("2d")!, sky.hour);
  void paint(side);
  goOn();
}

export function onSky(cb: (side: Side) => void) {
  watchers.add(cb);
  goOn();
  return () => void watchers.delete(cb);
}

/** How dark it is in the room, 0 by day … 1 at night: when the lamps count for more than the windows (as in scene.ts). */
export function darkness(a: Sky, b: Sky): number {
  const day = (airAt(a.hour).power + airAt(b.hour).power) / 2;
  const t = Math.min(1, Math.max(0, (day - 0.2) / 0.6));
  return 1 - t * t * (3 - 2 * t);
}

// The painted room behind everything, and the light it throws on the things in front of it.
import { memo, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { set, useStore } from "../store";
import type { Skies } from "../Shell";
import { NotFetched } from "./gl/file";
import { Backdrop as Runner } from "./run";
import { keepSky, tryOutside } from "./skies-now";

let runner: Runner | null = null;
const told = new Set<() => void>();
function now(r: Runner | null) {
  runner = r;
  for (const f of told) f();
}
/** Whoever paints the room right now: null where it cannot be painted, and another one after the picture was lost. */
export const useRunner = () =>
  useSyncExternalStore(
    (f) => (told.add(f), () => told.delete(f)),
    () => runner,
  );

/** How long to wait before trying again when the graphics chip has let go of the room, in seconds. After that it stays plain;
 * only when it was the line that failed is it tried once a minute for as long as it takes. */
const AGAIN = [3, 12, 60];

export const RoomPicture = memo(function RoomPicture({ skies, lampsAt }: { skies: Skies | null; lampsAt: (days: string[]) => number[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const build = useStore((s) => s.build);
  // (a canvas that has lost its picture is of no more use: each try gets a new one)
  const [tries, setTries] = useState(0);
  const failed = useRef(0); // (in a row)
  const mine = useRef<Runner | null>(null);
  useEffect(() => {
    const c = canvas.current;
    if (!c || !build) return;
    let gone = false;
    let r: Runner | null = null;
    let later: ReturnType<typeof setTimeout> | undefined;
    let well: ReturnType<typeof setTimeout> | undefined;
    const ready = () => !gone && set({ lit: true });
    const stop = () => {
      r?.destroy();
      if (r && runner === r) now(null);
      r = mine.current = null;
    };
    // The chip is shared with everything else on the computer, and can be taken away: after sleep, by a driver, by too much
    // going on at once. The room is plain until it is back; a call, and whatever you were doing, goes on.
    const lost = (e?: Event, line = false) => {
      if (gone) return;
      if (e) console.warn("the graphics chip has let go of the room", (e as WebGLContextEvent).statusMessage);
      clearTimeout(well);
      c.hidden = true;
      stop();
      ready();
      const s = AGAIN[failed.current] ?? (line ? AGAIN.at(-1) : undefined);
      if (!s || later) return;
      failed.current++;
      later = setTimeout(() => setTries((n) => n + 1), s * 1000);
    };
    const letGo = (e: Event) => lost(e);
    c.addEventListener("webglcontextlost", letGo);
    // (while it is tried again the still picture stays, until there is a better one to show)
    c.hidden = tries > 0;
    try {
      const trying = (mine.current = r = new Runner(c, lampsAt));
      if (!tries) now(r);
      tryOutside();
      r.load("/room", build).then(
        () => {
          if (gone || r !== trying) return;
          c.hidden = false;
          if (runner !== r) now(r);
          ready();
          well = setTimeout(() => (failed.current = 0), 60_000);
        },
        (e) => {
          console.warn("the room's picture could not be loaded", e);
          if (r === trying) lost(undefined, e instanceof NotFetched);
        },
      );
    } catch (e) {
      // No WebGL here: the room is a still picture, and everything in it works all the same. But the chip may only be busy,
      // or starting again, and then a browser says the same.
      console.warn("this browser cannot paint the room", e);
      lost();
    }
    return () => {
      gone = true;
      clearTimeout(later);
      clearTimeout(well);
      c.removeEventListener("webglcontextlost", letGo);
      stop();
    };
  }, [build, lampsAt, tries]);
  useEffect(() => {
    if (!skies) return;
    keepSky("a", skies.a);
    keepSky("b", skies.b);
    mine.current?.setSkies(skies.a, skies.b);
  }, [skies, build, tries]);
  return <canvas key={tries} ref={canvas} className="room-picture" aria-hidden />;
});

/** Lies over the things on the wall and darkens or warms them the way the wall behind them is. */
export const ThingsLight = memo(function ThingsLight() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const by = useRunner();
  useEffect(() => {
    by?.setThings(canvas.current);
    return () => by?.setThings(null);
  }, [by]);
  return <canvas ref={canvas} className="things-light" hidden={!by} aria-hidden />;
});

/** The canvas in front of whoever sits at the table: what stands there is painted on it. */
export function useFront(canvas: React.RefObject<HTMLCanvasElement | null>) {
  const by = useRunner();
  useEffect(() => {
    const c = canvas.current;
    by?.setFront(c);
    return () => {
      by?.setFront(null);
      // (what was painted last would stay there, over the pictures that take its place)
      if (c) c.width = c.height = 0;
      if (c) c.hidden = true;
    };
  }, [by, canvas]);
}

/** What is under a point of the room, and where a piece is seen. Null without a painted room. */
export const furniture = () => runner;

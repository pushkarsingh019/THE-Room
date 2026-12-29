// The room itself, before anything is put in it: whose hour it is on each side, and the string of lamps.
//
// The light is the one idea everything else hangs on. Each side of the room has a window onto that person's own
// sky, at their own hour, and it is their sun (or their moon) that comes in through it and falls across the wall
// and the table. The picture itself is painted by lifelike/. Every day the two of them are here together, one more
// lamp is hung on the string along the top of the wall, for good.
import { memo, useMemo, useSyncExternalStore } from "react";
import { skyFor, type Sky } from "./sky";
import { now, other, useStore } from "./store";
import { Garland } from "./wall/Garland";

export { lampsAt } from "./wall/Garland";

/** The two skies, looked at again every half minute. */
export interface Skies {
  mine: Sky;
  theirs: Sky;
  a: Sky;
  b: Sky;
  apart: boolean;
}

// One shared 30-second heartbeat for every component that reads the sky, instead of a timer per hook caller.
let skyTick = 0;
const skyListeners = new Set<() => void>();
let skyTimer: ReturnType<typeof setInterval> | null = null;
function subscribeSkyTick(cb: () => void) {
  skyListeners.add(cb);
  if (!skyTimer) {
    skyTimer = setInterval(() => {
      skyTick += 1;
      for (const l of skyListeners) l();
    }, 30000);
  }
  return () => {
    skyListeners.delete(cb);
    if (!skyListeners.size && skyTimer) {
      clearInterval(skyTimer);
      skyTimer = null;
    }
  };
}
const getSkyTick = () => skyTick;

export function useSkies(): Skies | null {
  const me = useStore((s) => s.me);
  const myTz = useStore((s) => (s.me ? s.people?.[s.me]?.tz : undefined));
  const theirTz = useStore((s) => (s.me ? s.people?.[other(s.me)]?.tz : undefined));
  const hasPeople = useStore((s) => !!s.people);
  const hourMe = useStore((s) => s.hours.me);
  const hourThem = useStore((s) => s.hours.them);
  const tick = useSyncExternalStore(subscribeSkyTick, getSkyTick);

  return useMemo(() => {
    if (!me || !hasPeople) return null;
    void tick;
    const t = now();
    const mine = skyFor(t, myTz, hourMe);
    // until the other person has been here, nobody knows their hour: the room shows yours on both sides
    const theirs = skyFor(t, theirTz ?? myTz, hourThem ?? (theirTz ? null : hourMe));
    const apart = Math.abs(mine.hour - theirs.hour) > 0.2;
    return { mine, theirs, a: me === "a" ? mine : theirs, b: me === "b" ? mine : theirs, apart };
  }, [me, hasPeople, myTz, theirTz, hourMe, hourThem, tick]);
}

// ---------------------------------------------------------------- the whole shell

export const Shell = memo(function Shell() {
  const days = useStore((s) => s.doc?.together) ?? NONE;
  return (
    <div className="shell">
      <Garland days={days} />
    </div>
  );
});

const NONE: string[] = [];

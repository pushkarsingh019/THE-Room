// What is true about the minute a kavad was made in. It is painted from this and from nothing else, so no two are alike,
// and one can be painted again years later just as it was. It says nothing that the two of them could not see themselves.
import type { Obj, UserId } from "../../shared/doc";
import { isPiece } from "../../shared/pieces";
import type { Person } from "../../shared/protocol";
import { moonAge, moonLit, type Sky } from "../sky";

export interface Hour {
  /** the hour of day there, 0 to 24, and as a clock says it */
  hour: number;
  clock: string;
  part: string;
  /** the day there, said out: "Wednesday 23 December 2026" in pieces */
  weekday: string;
  day: string;
  year: string;
  moon: boolean;
}

export interface Side extends Hour {
  name: string;
  colour: string;
  /** whether they are in the picture; if not, a lamp stands in their place */
  here: boolean;
}

export interface Facts {
  v: 1;
  /** when it was made, by the room's clock */
  at: number;
  /** whose idea it was */
  by: UserId;
  a: Side;
  b: Side;
  /** the moon that night, wherever it is seen from */
  moon: { lit: number; waxing: boolean };
  /** how many lamps are on the string: the days they were both here */
  days: number;
  /** the record that was on: the song, and whose it is */
  song: { name: string; by: string } | null;
  /** what stood on the table and the sofa: kinds of furniture, the commonest once */
  things: string[];
  /** what hung on the wall */
  wall: { notes: number; photos: number; stickers: number; boards: string[] };
}

/** "12th" */
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : (["th", "st", "nd", "rd"][n % 10] ?? "th")}`;
export const seedOf = (f: Facts) => (f.at % 2147483647) | 0;

/** The day there, as somebody there would say it. */
function hourOf(t: number, sky: Sky, tz?: string): Hour {
  const say = (opts: Intl.DateTimeFormatOptions) => {
    try {
      return new Intl.DateTimeFormat("en-GB", { ...opts, timeZone: tz }).format(t);
    } catch {
      return new Intl.DateTimeFormat("en-GB", opts).format(t);
    }
  };
  return { hour: sky.hour, clock: sky.clock, part: sky.part, weekday: say({ weekday: "long" }), day: say({ day: "numeric", month: "long" }), year: say({ year: "numeric" }), moon: sky.orb.moon };
}

export interface Told {
  at: number;
  by: UserId;
  people: Record<UserId, Person>;
  skies: Record<UserId, Sky>;
  here: Record<UserId, boolean>;
  objects: Obj[];
  days: number;
  song: { name: string; by?: string } | null;
}

/** All of it, from what the room knows at that moment. */
export function factsOf({ at, by, people, skies, here, objects, days, song }: Told): Facts {
  const out = objects.filter((o) => !o.boxed);
  const count = (type: string) => out.filter((o) => o.type === type).length;
  const side = (u: UserId): Side => ({ name: people[u].name, colour: people[u].color, here: here[u], ...hourOf(at, skies[u], people[u].tz) });
  return {
    v: 1,
    at,
    by,
    a: side("a"),
    b: side("b"),
    moon: { lit: moonLit(at), waxing: moonAge(at) < 0.5 },
    days,
    song: song?.name.trim() ? { name: song.name.trim().slice(0, 80), by: (song.by ?? "").trim().slice(0, 80) } : null,
    // (from the left to the right, as they stand)
    things: [...new Set(out.filter(isPiece).sort((p, q) => p.props.u - q.props.u).map((o) => o.props.kind))].slice(0, 12),
    wall: { notes: count("note"), photos: count("photo"), stickers: count("sticker"), boards: [...new Set(out.filter((o) => o.type === "activity").map((o) => String(o.props.activity)))].slice(0, 6) },
  };
}

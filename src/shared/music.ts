// The record player: what a browser and the room say to each other about it, and how its sound is packed on the way.
// Everything here is pure, so both ends (and the tests) agree.
//
// Times are the room's own clock: milliseconds since 1970 that never jump, because they are counted and not looked up.
import type { Doc, UserId } from "./doc";

/**
 * How long after Music has played something it is heard in the room. Everybody hears it that much later, so everybody
 * hears it at the same moment, and a line that stops for a second is not noticed. It takes the arm as long to come down.
 */
export const BEHIND = 2000;

/** The sound goes out as Opus: packets of 20 ms, in stereo. */
export const RATE = 48_000;
export const FRAMES = 960;
export const PACKET_MS = 20;

export interface Song {
  name: string;
  by: string;
  /** how long it is, in seconds */
  secs: number;
}

/** A record as it stands in the crate. */
export interface Sleeve {
  id: string;
  title: string;
  by: string;
  songs: number;
  /** it is not in the library: Apple Music has it */
  far?: true;
}

/** Which records to look through. */
export const SHELVES = ["lately", "albums", "playlists"] as const;
export type Shelf = (typeof SHELVES)[number];

/** Why there is no music, as far as it can be told. */
export type Trouble =
  /** this room does not run on a Mac, or has not been told of its Music app: there is none, and nobody can do anything about it from here */
  | "nowhere"
  /** this room has not been connected to a Music app */
  | "none"
  /** the Mac has not been given leave to ask Music for anything */
  | "ask"
  /** it has been refused */
  | "refused"
  /** Music plays, but its sound does not come through: also a matter of leave */
  | "silent"
  /** Music is not there, or does not answer */
  | "away"
  /** Music is playing something for whoever sits at the Mac, and that is theirs */
  | "busy"
  /** that song would not play (it may not be available any more) */
  | "wont"
  /** one from Apple Music could not be put on, or none of them can just now */
  | "far"
  /** what its owner was going to let the room hear is not what Music is playing any more */
  | "past"
  /** a film is on */
  | "film";

export interface Crate {
  /** "looking" while the records are being fetched for the first time */
  state: "ready" | "looking" | Trouble;
  sleeves: Sleeve[];
  /** how many there are altogether, of which `sleeves` are some */
  of: number;
  /** Music is still being asked: in a moment there may be something new */
  more?: true;
}

/** A record that has been taken out of the crate, with what is on it. */
export interface PulledOut {
  sleeve: Sleeve;
  songs: Song[];
  /** where Apple shows it, for one that is not in the library */
  page?: string;
}

/** The record that is on the player. */
export interface OnPlayer {
  sleeve: Sleeve;
  song: Song;
  /** which song of the record this is, counted from 0 */
  n: number;
  /** who put it on */
  by: UserId;
  /** nobody has chosen this song: it came by itself, when what they had put on was over */
  came?: true;
  /**
   * The needle. "coming": it has been put on and Music has not begun yet. "down": it plays. "up": somebody lifted it, or
   * a film came on. "over": the record has played to its end.
   */
  needle: "coming" | "down" | "up" | "over";
  /** sound that Music played before this moment is not to be heard any more (null: none of it, until told otherwise) */
  from: number | null;
  /**
   * A stretch that is not to be heard: from the end of one song to the beginning of the next (null: which has not begun
   * yet). Music may go on to something of its own choosing in between, and that is not what was put on.
   */
  gap: [number, number | null] | null;
  /** when this song began, as if it had played through from its beginning; and where it stood when the needle was lifted */
  began: number;
  at: number;
  /** for the arm: how much of the record comes before this song, and how long it all is, in seconds */
  before: number;
  whole: number;
  /** what can be done with it now: put the needle down (again), and go on to another song, or back */
  again: boolean;
  next: boolean;
  back: boolean;
}

/** What the room says about the record player: to everybody, whenever it changes, and to whoever comes in. */
export interface MusicNow {
  /** what is said later has a higher number */
  v: number;
  on: OnPlayer | null;
  /** why it is quiet, when that is worth saying */
  trouble: Trouble | null;
  /** why what somebody has just asked for is not done: only they are told */
  no?: Trouble;
  /** whose Mac and whose library it is */
  of: UserId;
  /** a song of this record was cut short, because Music itself went on before it was over */
  blends?: true;
  /** a record that is over is to be over, and nothing follows by itself */
  ends?: true;
  /** the room's clock (the one in these messages) minus the time of day on the Mac it runs on */
  ahead: number;
}

/** What somebody can do to it. */
export type MusicAsk =
  | { do: "put"; sleeve: string; song?: number }
  | { do: "lift" }
  | { do: "lower" }
  /** the next song, after this one: whoever presses it may hear a song that is already over in Music */
  | { do: "skip"; sleeve?: string; n?: number }
  /** to the beginning of this song; and when it has only just begun, to the one before it */
  | { do: "back"; sleeve?: string; n?: number }
  /** is the music to go on by itself when a record is over? For both of them, until they have both left */
  | { do: "endless"; on: boolean };

/**
 * The sleeve that is not from the library: what Music is playing already. Only its owner is shown it. By itself this is
 * whatever that may be; with more after it, it is one certain song, and no other can be meant by it.
 */
export const PLAYING_NOW = "n";
/**
 * Once its owner has let the room hear it, it is a record like any other, with a sleeve of its own for every song: what
 * they play later, for themselves, has nothing to do with it.
 */
export const SHARED = "x";

export function cleanAsk(v: any): MusicAsk | null {
  switch (v?.do) {
    case "put": {
      if (typeof v.sleeve !== "string" || !v.sleeve || v.sleeve.length > 80) return null;
      const song = Number.isSafeInteger(v.song) && v.song > 0 ? { song: v.song as number } : {};
      return { do: "put", sleeve: v.sleeve, ...song };
    }
    case "lift":
    case "lower":
      return { do: v.do };
    case "endless":
      return { do: "endless", on: v.on === true };
    case "skip":
    case "back": {
      const from = typeof v.sleeve === "string" && Number.isSafeInteger(v.n) ? { sleeve: v.sleeve.slice(0, 80) as string, n: v.n as number } : {};
      return { do: v.do, ...from };
    }
  }
  return null;
}

/** The piece of furniture that it is. */
export const PLAYER = "record-player";
/** Does it stand in the room? A record plays all the same when it does not; then the drawer's button shows what is on. */
export const playerIsOut = (doc: Doc) => Object.values(doc.objects).some((o) => o.type === "piece" && o.props.kind === PLAYER && !o.boxed);

// ---------------------------------------------------------------- the sound on its way to a browser

/**
 * A few packets that follow one another. `run` changes whenever Music is listened to anew, and `seq` counts packets from
 * there; `at` is when the first of them was played in Music.
 */
export interface Parcel {
  run: number;
  seq: number;
  at: number;
  packets: Uint8Array[];
}

const HEAD = 18;
/** No packet of Opus is longer than this. */
const LONGEST = 1275;

export function pack(p: Parcel): Uint8Array {
  let size = HEAD;
  for (const x of p.packets) size += 2 + x.length;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint8(0, 1); // (so that this can change one day)
  v.setUint8(1, p.packets.length);
  v.setUint32(2, p.run >>> 0, true);
  v.setUint32(6, p.seq >>> 0, true);
  v.setFloat64(10, p.at, true);
  let o = HEAD;
  for (const x of p.packets) {
    v.setUint16(o, x.length, true);
    out.set(x, o + 2);
    o += 2 + x.length;
  }
  return out;
}

export function unpack(data: ArrayBuffer | Uint8Array): Parcel | null {
  const b = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (b.length < HEAD || b[0] !== 1) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const packets: Uint8Array[] = [];
  let o = HEAD;
  for (let i = 0; i < b[1]!; i++) {
    if (o + 2 > b.length) return null;
    const n = v.getUint16(o, true);
    if (!n || n > LONGEST || o + 2 + n > b.length) return null;
    packets.push(b.subarray(o + 2, o + 2 + n));
    o += 2 + n;
  }
  const at = v.getFloat64(10, true);
  if (o !== b.length || !Number.isFinite(at)) return null;
  return { run: v.getUint32(2, true), seq: v.getUint32(6, true), at, packets };
}

/** On the same line, in words: what time is it with you? The answer carries the question back. */
export interface ClockAsk {
  c: number;
}
export interface ClockSays extends ClockAsk {
  s: number;
}
/**
 * And this, first of all and whenever it changes: what is to be heard of the sound that comes over it (see OnPlayer). The
 * page is told that too, but the page may be busy, and a needle that is lifted is lifted at once.
 */
export type Hear = Pick<MusicNow, "v"> & Pick<OnPlayer, "from" | "gap">;
export const toHear = ({ v, on }: MusicNow): Hear => (on?.needle === "down" ? { v, from: on.from, gap: on.gap } : { v, from: null, gap: null });

// ---------------------------------------------------------------- what can be told from it

/** Is sound that Music played at this moment to be heard in the room? */
export const isForUs = (on: Pick<OnPlayer, "from" | "gap">, at: number) =>
  on.from !== null && at >= on.from && !(on.gap && at >= on.gap[0] && (on.gap[1] === null || at < on.gap[1]));

/** Where the song is at a moment of the room's clock, in seconds from its beginning, as it is heard in the room. */
export function heardAt(on: Pick<OnPlayer, "needle" | "began" | "at"> & { song: Song }, now: number): number {
  const at = on.needle === "down" ? (now - BEHIND - on.began) / 1000 : on.needle === "over" ? on.song.secs : on.at;
  return Math.min(on.song.secs || Infinity, Math.max(0, at));
}

/** How far across the record the needle stands then: 0 at its edge, 1 at its label. */
export const across = (on: OnPlayer, now: number) => (on.whole > 0 ? Math.min(1, Math.max(0, (on.before + heardAt(on, now)) / on.whole)) : 0);

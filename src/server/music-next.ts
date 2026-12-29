// What to put on when a record is over and Music has picked nothing: a song from the library that goes with the last one.
// Everything here is pure.
import type { Song } from "../shared/music";
import { plain, type CrateSong, type Library } from "./music-crate";

const WEEK = 7 * 86_400;

/** Everybody who plays on it: "Ana, Ben & Cem feat. Dee" are four. */
export const makers = (by: string) =>
  by
    .split(/\s*(?:[,;&/]|\b(?:feat|ft|featuring|with|and|x)\b\.?)\s*/i)
    .map(plain)
    .filter(Boolean);
/** One song in two places (on its album, and by itself) is one song: "Copper", "Copper (Live)", "Copper - Remastered". */
export const oneSong = (s: Pick<Song, "name" | "by">) => `${plain(s.name.replace(/\s*[([].*$|\s+-\s.*$/, "")) || plain(s.name) || s.name}\n${makers(s.by)[0] ?? ""}`;

/**
 * The next song after `after`. `lately` is what has been on, the last one last: none of it comes again soon, and nobody is
 * on all the time. `not` are the ones that would not play, and what is shorter than `short`, in seconds, is not a song: a
 * library has ringtones and noises in it, too. With nothing else left, what was on longest ago comes again.
 */
export function nextSong(lib: Library, after: Pick<CrateSong, "id" | "name" | "by">, lately: Pick<Song, "name" | "by">[], not: ReadonlySet<string> = new Set(), short = 60, chance: () => number = Math.random): CrateSong | null {
  const at = lib.id.indexOf(after.id);
  const them = makers(after.by);
  const often = lately.slice(-5).flatMap((s) => makers(s.by).slice(0, 1));
  const score = (i: number) => {
    const by = makers(lib.artist[i]!);
    let n = by[0] && by[0] === them[0] ? 6 : by.some((m) => them.includes(m)) ? 4 : 0;
    if (at >= 0) {
      const album = !!lib.album[i] && lib.album[i] === lib.album[at] && (lib.albumArtist[i] === lib.albumArtist[at] || lib.many[i]);
      if (album) n += 3 + (lib.disc[i] === lib.disc[at] && lib.no[i] === lib.no[at]! + 1 ? 2 : 0);
      // (what came into the library together was often liked together)
      n += 3 / (1 + Math.abs(lib.added[i]! - lib.added[at]!) / WEEK);
    }
    return n - 1.5 * Math.max(0, often.filter((m) => m === by[0]).length - 1) + 2 * chance();
  };
  const songs = lib.id.map((_, i) => i).filter((i) => !not.has(lib.id[i]!) && (!lib.secs[i] || lib.secs[i]! >= short));
  for (let gone = [...lately, after]; ; gone = gone.slice(Math.ceil(gone.length / 2))) {
    const past = new Set(gone.map(oneSong));
    let [best, most] = [-1, -Infinity];
    for (const i of songs) {
      if (past.has(oneSong({ name: lib.name[i]!, by: lib.artist[i]! }))) continue;
      const n = score(i);
      if (n > most) [best, most] = [i, n];
    }
    if (best >= 0) return { id: lib.id[best]!, name: lib.name[best]!, by: lib.artist[best]!, secs: lib.secs[best]! };
    if (!gone.length) return null;
  }
}

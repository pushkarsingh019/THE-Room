// The records that are not in the library: found in Apple's list (music-search.ts), and put on by the helper in a way that
// Apple has not written down anywhere (music/Far.swift). So all of it may stop working one day. Then this says so, and
// offers nothing that cannot be played; the library goes on as before.
import type { Crate, Sleeve } from "../shared/music";
import { plain, type CrateSong, type Shelves } from "./music-crate";
import { Refusal } from "./music-helper";
import { Catalogue, isFar, NotNow, type CatalogueOptions } from "./music-search";

export interface FarOptions extends Omit<CatalogueOptions, "country"> {
  /** the two letters of the country, when somebody has written them down in the settings */
  country?: string;
  /** ask the helper, which is started if it is not there */
  ask: <T>(what: { do: string } & Record<string, any>) => Promise<T>;
}

/** So many records one after the other would not play: it is not them. Nothing is offered then for this long, in milliseconds. */
const ENOUGH = 2;
const REST = 10 * 60_000;

/** Apple's shops: the numbers that Music knows them by, from 143441 on, and the countries they are in. */
const SHOPS = "us fr de gb at be fi gr ie it lu nl pt es ca se no dk ch au nz jp hk sg cn kr in mx ru tw vn za my ph th id pk pl sa tr ae hu cl np pa lk ro . cz . il ua kw hr cr sk lb qa si . co ve br gt ar sv pe do ec hn jm ni py uy . eg kz ee lv lt mt".split(" ");
export const shopIn = (n: number) => SHOPS[n - 143_441]?.replace(".", "") ?? "";

export function farShelf(o: FarOptions) {
  const catalogue = new Catalogue({ ...o, country });
  let shop = o.country?.trim().toLowerCase() ?? "";
  let failed = new Set<number>();
  let restsUntil = -Infinity;

  /** What cannot be told from the shop of the account is not offered: it might not be possible to play it. */
  async function country() {
    if (!shop) shop = shopIn((await o.ask<{ store: number }>({ do: "store" })).store);
    if (!/^[a-z]{2}$/.test(shop)) throw new Refusal("far");
    return shop;
  }

  /** What stands in the library already is not shown a second time; but an album of which it has only a few songs is. */
  let known: { of: Shelves; have: (s: Sleeve) => boolean } | null = null;
  function have(s: Sleeve, shelves: Shelves) {
    if (known?.of !== shelves) {
      const { name, artist, album, albumArtist } = shelves.lib;
      const key = (title: string, by: string) => `${plain(title) || title}\n${plain(by) || by}`;
      const songs = new Set(name.map((n, i) => key(n, artist[i]!)));
      const albums = new Map<string, number>();
      for (const [i, title] of album.entries()) {
        const k = key(title, albumArtist[i] || artist[i]!);
        albums.set(k, (albums.get(k) ?? 0) + 1);
      }
      known = { of: shelves, have: (s) => (s.id[0] === "t" ? songs.has(key(s.title, s.by)) : (albums.get(key(s.title, s.by)) ?? 0) >= s.songs) };
    }
    return known.have(s);
  }

  return {
    pull: (id: string) =>
      catalogue.pull(id).catch((e) => {
        throw e instanceof NotNow ? new Refusal("far") : e;
      }),
    cover: (id: string, size: number) => catalogue.cover(id, size),

    /** What Apple Music has under these words, and the crate has not. */
    async look(q: string, who: string, shelves: Shelves): Promise<Crate> {
      const say = (state: Crate["state"], sleeves: Sleeve[] = []): Crate => ({ state, sleeves, of: sleeves.length });
      if (o.now() < restsUntil) return say("far");
      try {
        const found = await catalogue.find(q, who);
        return found ? say("ready", found.filter((s) => !have(s, shelves))) : say("looking");
      } catch (e) {
        return say(e instanceof Refusal ? e.why : "away");
      }
    },

    /** Music is told to play it. When `still` says that nobody wants it any more, it lets go of it at once. */
    async play(song: CrateSong, at: number, mark: number, still: () => boolean) {
      const { album, on, no } = song.far!;
      const watch = setInterval(() => {
        if (still()) return;
        clearInterval(watch);
        o.ask({ do: "drop", mark }).catch(() => {});
      }, 50);
      try {
        const is = await o.ask<{ name: string; by: string; secs: number }>({ do: "far", album, no, at, mark, names: on.map((s) => s.name), secs: on.map((s) => s.secs) });
        song.as = { id: "", name: is.name, by: is.by };
        if (is.secs > 0) song.secs = is.secs;
        failed = new Set();
      } catch (e) {
        if (!(e instanceof Refusal) || e.why !== "wont" || !still()) throw e;
        failed.add(album);
        if (failed.size >= ENOUGH) {
          [failed, restsUntil] = [new Set(), o.now() + REST];
          o.log("music: songs from Apple Music cannot be put on just now; it is tried again in ten minutes");
        }
        throw new Refusal("far");
      } finally {
        clearInterval(watch);
      }
    },
  };
}
export { isFar };

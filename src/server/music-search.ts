// What is not in the library: Apple's own list of songs and albums, looked through by the words that somebody typed. It is
// Apple's public search (itunes.apple.com), which needs no key and no account. The room asks for both of them, so Apple
// is told the words, the country, and the internet address of this Mac; never who is asking, and never what is in the crate.
import type { Sleeve } from "../shared/music";
import { plain, type CrateSong } from "./music-crate";

export interface FarRecord {
  sleeve: Sleeve;
  /** (what is `far` about them is all that Music needs to put them on) */
  songs: CrateSong[];
  /** its page at Apple: whoever shows a cover of theirs is to say where it can be had */
  page: string;
}

/** Their sleeves: "c" and the number of an album, "t" and the number of a song. */
export const isFar = (id: string) => /^[ct]\d{1,15}$/.test(id);

export interface CatalogueOptions {
  /** the two letters of the country whose shop is looked through: not every song is to be had everywhere */
  country: () => string | Promise<string>;
  now: () => number;
  log: (...a: any[]) => void;
  /** tests have an Apple of their own, here or at another address */
  fetch?: (url: string, init: RequestInit) => Promise<Response>;
  at?: string;
  times?: Partial<typeof TIMES>;
}

const TIMES = {
  /** somebody who is typing has stopped for as long as this before Apple is asked */
  pause: 350,
  /** it answers within this, or not at all */
  answer: 6000,
  /** Apple allows about twenty questions a minute, for everybody at one address: no more than this in so long */
  most: 15,
  minute: 60_000,
  /** when it says that this was too much, or cannot be reached, it is left alone for this long */
  rest: 60_000,
  away: 5000,
  /** its answers may be kept for a day, and it says so itself */
  day: 24 * 60 * 60_000,
};
const WHERE = "https://itunes.apple.com/";
const ANSWERS = 200;
const COVERS_BYTES = 16 * 1024 * 1024;
const COVER_BYTES = 2 * 1024 * 1024;
/** An album of more songs than this is a box of records. */
const SONGS = 200;

/** Nothing was found because nobody could be asked: another time it may be found. */
export class NotNow extends Error {}

const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 300) : "");
const number = (v: unknown) => (Number.isSafeInteger(v) && (v as number) > 0 ? (v as number) : 0);
const page = (v: unknown) => {
  const url = URL.parse(text(v));
  return url?.protocol === "https:" && url.hostname === "music.apple.com" ? url.origin + url.pathname + (url.searchParams.has("i") ? `?i=${encodeURIComponent(url.searchParams.get("i")!)}` : "") : "";
};

export class Catalogue {
  private times: typeof TIMES;
  private asked: number[] = [];
  private restsUntil = -Infinity;
  private answers = new Map<string, { at: number; got: Promise<any[]> }>();
  private pictures = new Map<string, string>();
  private covers = new Map<string, Uint8Array>();
  private bytes = 0;
  /** what each of them has typed last: only that is still wanted */
  private typed = new Map<string, number>();
  private n = 0;

  constructor(private o: CatalogueOptions) {
    this.times = { ...TIMES, ...o.times };
  }

  /** Ask Apple, unless it has said the same within the day, or has been asked too much. */
  private ask(path: string): Promise<any[]> {
    const kept = this.answers.get(path);
    const now = this.o.now();
    if (kept && now - kept.at < this.times.day) {
      this.answers.delete(path);
      this.answers.set(path, kept);
      return kept.got;
    }
    this.asked = this.asked.filter((t) => now - t < this.times.minute);
    if (now < this.restsUntil || this.asked.length >= this.times.most) return Promise.reject(new NotNow());
    this.asked.push(now);
    const got = this.fetch(path);
    this.answers.set(path, { at: now, got });
    got.catch(() => this.answers.delete(path));
    for (const k of this.answers.keys()) if (this.answers.size > ANSWERS) this.answers.delete(k);
    return got;
  }
  /** Only a picture of Apple's, and only over a line that nobody else reads. */
  private picture(v: unknown): string {
    const url = URL.parse(text(v));
    return (url?.protocol === "https:" && url.hostname.endsWith(".mzstatic.com")) || (this.o.at && url?.href.startsWith(this.o.at)) ? url!.href : "";
  }
  private get(url: string) {
    return (this.o.fetch ?? fetch)(url, { signal: AbortSignal.timeout(this.times.answer), redirect: "error", headers: { "user-agent": "room" } });
  }
  private async fetch(path: string): Promise<any[]> {
    let status = 0;
    try {
      const r = await this.get((this.o.at ?? WHERE) + path);
      status = r.status;
      const all = r.ok ? ((await r.json()) as any)?.results : null;
      if (Array.isArray(all)) return all.filter((x) => x && typeof x === "object");
    } catch {}
    // (403 and 429 are how it says that it has been asked too often. What was looked for is not written down.)
    const enough = status === 403 || status === 429;
    this.restsUntil = this.o.now() + (enough ? this.times.rest : this.times.away);
    this.o.log(`music: Apple's search ${status ? `says ${status}` : "cannot be reached"}; it is left alone for ${Math.round((this.restsUntil - this.o.now()) / 1000)} s`);
    throw new NotNow();
  }

  private sleeve(id: string, title: string, by: string, songs: number, art: unknown): Sleeve {
    const url = this.picture(art);
    if (url) {
      this.pictures.delete(id);
      this.pictures.set(id, url);
      for (const k of this.pictures.keys()) if (this.pictures.size > 5000) this.pictures.delete(k);
    }
    return { id, title, by, songs, far: true };
  }
  private album(x: any): Sleeve | null {
    const id = number(x.collectionId);
    if (x.wrapperType !== "collection" || !id || !text(x.collectionName)) return null;
    return this.sleeve(`c${id}`, text(x.collectionName).replace(/ - Single$/, ""), text(x.artistName), number(x.trackCount), x.artworkUrl100);
  }
  /** (what the subscription cannot play is only for sale, and is left out) */
  private isSong = (x: any) => x.wrapperType === "track" && x.kind === "song" && x.isStreamable === true && !!number(x.trackId) && !!number(x.collectionId) && !!text(x.trackName);
  private single = (x: any) => this.sleeve(`t${x.trackId}`, text(x.trackName), text(x.artistName), 1, x.artworkUrl100);

  /**
   * Albums and songs with these words in them, or by somebody who is called that; null when `who` has typed something else
   * in the meantime, and nobody waits for this any more.
   */
  async find(q: string, who: string): Promise<Sleeve[] | null> {
    const words = q.normalize("NFC").replace(/\s+/g, " ").trim().toLowerCase();
    const mine = ++this.n;
    this.typed.set(who, mine);
    if (words.length < 2) return [];
    const path = `search?${new URLSearchParams({ term: words, media: "music", entity: "album,song", limit: "50", country: await this.o.country() })}`;
    if (!this.answers.has(path)) await Bun.sleep(this.times.pause);
    if (this.typed.get(who) !== mine) return null;
    const all = await this.ask(path);
    const albums = all.map((x) => this.album(x)).filter((s) => !!s);
    // (an album of one song is that song; and many a song is there once for each record that it is on)
    const singles = all.filter(this.isSong).map(this.single);
    const seen = new Set<string>();
    const once = (s: Sleeve) => !seen.has(alike(s)) && !!seen.add(alike(s));
    return [...albums.filter((s) => s.songs > 1).filter(once), ...singles.filter(once)];
  }

  /** What is on it, song by song. Null when Apple has no such record, or none of its songs can be played. */
  async pull(id: string): Promise<FarRecord | null> {
    if (!isFar(id)) return null;
    const lookup = async (n: number) => this.ask(`lookup?${new URLSearchParams({ id: String(n), entity: "song", limit: String(SONGS), country: await this.o.country() })}`);
    const wanted = Number(id.slice(1));
    let album = wanted;
    if (id[0] === "t") {
      const song = (await lookup(wanted)).find((x) => this.isSong(x) && x.trackId === wanted);
      if (!song) return null;
      album = song.collectionId;
    }
    const all = await lookup(album);
    const found = all
      .filter((x) => this.isSong(x) && x.collectionId === album)
      .sort((a, b) => number(a.discNumber) - number(b.discNumber) || number(a.trackNumber) - number(b.trackNumber));
    const on = found.map((x) => ({ name: text(x.trackName), secs: number(x.trackTimeMillis) / 1000 }));
    const song = (i: number): CrateSong => ({ id: "", ...on[i]!, by: text(found[i].artistName), far: { album, on, no: i + 1 } });
    if (id[0] === "t") {
      const i = found.findIndex((x) => x.trackId === wanted);
      return i < 0 ? null : { sleeve: this.single(found[i]), songs: [song(i)], page: page(found[i].trackViewUrl) };
    }
    const about = all.find((x) => x.wrapperType === "collection" && x.collectionId === album);
    const sleeve = about && this.album(about);
    return sleeve && found.length ? { sleeve: { ...sleeve, songs: found.length }, songs: found.map((_, i) => song(i)), page: page(about.collectionViewUrl) } : null;
  }

  /** Its cover. The room fetches it, and not their browsers: so Apple is not told where the two of them are. */
  async cover(id: string, size: number): Promise<Uint8Array | null> {
    const key = `${id}/${size}`;
    const kept = this.covers.get(key);
    if (kept) return kept;
    if (!this.pictures.has(id)) await this.pull(id);
    const url = this.pictures.get(id);
    if (!url) return null;
    const r = await this.get(url.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/, `/${size}x${size}bb.jpg`));
    if (!r.ok || !/^image\/jpeg\b/.test(r.headers.get("content-type") ?? "")) return null;
    const b = new Uint8Array(await r.arrayBuffer());
    if (!b.length || b.length > COVER_BYTES) return null;
    this.covers.set(key, b);
    this.bytes += b.length;
    for (const [k, old] of this.covers) {
      if (this.bytes <= COVERS_BYTES) break;
      this.covers.delete(k);
      this.bytes -= old.length;
    }
    return b;
  }
}

/** The same record under another number, or one that stands in the crate already. */
export const alike = (s: Sleeve) => `${s.songs === 1 ? "song" : "album"}\n${plain(s.title) || s.title}\n${plain(s.by) || s.by}`;

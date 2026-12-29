// The crate of records: what is in the library of the Music app, sorted into sleeves the way they would stand in a crate.
// It is kept in memory only, for as long as the room runs. Everything here is pure.
import { createHash } from "node:crypto";
import type { Shelf, Sleeve, Song } from "../shared/music";

/** The library as the helper reads it out: one long column for each thing it knows about a song. */
export interface Library {
  id: string[];
  name: string[];
  artist: string[];
  albumArtist: string[];
  album: string[];
  /** seconds */
  secs: number[];
  disc: number[];
  no: number[];
  /** when it was added, in seconds since 1970 */
  added: number[];
  /** the album is by many people */
  many: boolean[];
  lists: { id: string; name: string; songs: number }[];
}

export interface CrateSong extends Song {
  id: string;
  /** it is not in the library: the number of its album in Apple Music, what is on that, and which of them it is, counted from 1 */
  far?: { album: number; on: Pick<Song, "name" | "secs">[]; no: number };
  /** what Music itself calls it, if that is not quite the same */
  as?: { id: string; name: string; by: string };
}

interface Album {
  sleeve: Sleeve;
  songs: number[];
  added: number;
  sort: string;
}

/** Accents, capitals and punctuation do not stand in the way of finding something. */
export const plain = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/\p{M}+/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
/** Two spellings of one name are one name; but "+" and "=" are two albums, and so are two words that differ in an accent. */
const tidy = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
/** The Beatles stand under B, as in any shop. */
const shelved = (s: string) => plain(s).replace(/^(the|a|an) (?=.)/, "");

const MANY = "various artists";
/** How many are handed over at a time. */
export const HANDFUL = 60;

export class Shelves {
  private albums: Album[] = [];
  private byId = new Map<string, Album>();
  private songAt = new Map<string, number>();
  private lists: Sleeve[] = [];
  private words: string[] = [];

  constructor(readonly lib: Library) {
    const groups = new Map<string, Album>();
    for (let i = 0; i < lib.id.length; i++) {
      this.songAt.set(lib.id[i]!, i);
      this.words.push(plain(`${lib.name[i]} ${lib.artist[i]}`));
      const title = lib.album[i]!.trim();
      if (!title) continue; // a song that came by itself can still be found by its name
      const by = lib.many[i] ? MANY : (lib.albumArtist[i] || lib.artist[i] || "").trim();
      const key = `${tidy(title)}\n${tidy(by)}`;
      let a = groups.get(key);
      if (!a) {
        const id = "a" + createHash("sha256").update(key).digest("hex").slice(0, 16);
        a = { sleeve: { id, title, by, songs: 0 }, songs: [], added: 0, sort: `${shelved(by)}\n${shelved(title)}` };
        groups.set(key, a);
        this.byId.set(id, a);
      }
      a.songs.push(i);
      a.sleeve.songs += 1;
      a.added = Math.max(a.added, lib.added[i] ?? 0);
    }
    this.albums = [...groups.values()];
    for (const a of this.albums) a.songs.sort((x, y) => lib.disc[x]! - lib.disc[y]! || lib.no[x]! - lib.no[y]! || x - y);
    this.relist(lib.lists);
  }
  /** The playlists by themselves: they change more often than the rest. */
  relist(lists: Library["lists"]) {
    this.lists = lists.filter((l) => l.songs > 0).map((l) => ({ id: "p" + l.id, title: l.name, by: "", songs: l.songs }));
  }

  private single(i: number): Sleeve {
    return { id: "s" + this.lib.id[i], title: this.lib.name[i]!, by: this.lib.artist[i]!, songs: 1 };
  }

  look(shelf: Shelf, from = 0): { sleeves: Sleeve[]; of: number } {
    let all: Sleeve[];
    if (shelf === "playlists") all = this.lists;
    else if (shelf === "albums") all = (this.sorted ??= [...this.albums].sort((a, b) => (a.sort < b.sort ? -1 : a.sort > b.sort ? 1 : 0)).map((a) => a.sleeve));
    else all = this.lately ??= this.recent();
    return { sleeves: all.slice(from, from + HANDFUL), of: all.length };
  }
  private sorted: Sleeve[] | null = null;
  private lately: Sleeve[] | null = null;

  /** What came in last, with songs that belong to no album among them. */
  private recent(): Sleeve[] {
    const all = this.albums.map((a) => ({ sleeve: a.sleeve, added: a.added }));
    for (let i = 0; i < this.lib.id.length; i++) if (!this.lib.album[i]!.trim()) all.push({ sleeve: this.single(i), added: this.lib.added[i] ?? 0 });
    return all.sort((a, b) => b.added - a.added).slice(0, 300).map((x) => x.sleeve);
  }

  /** Everything whose name or maker has all these words in it: playlists and albums first, and then single songs. */
  find(q: string, from = 0): { sleeves: Sleeve[]; of: number } {
    // (some records are called "÷", or "+": then the signs themselves are looked for)
    const signs = !plain(q);
    const as = signs ? tidy : plain;
    const want = as(q).split(" ").filter(Boolean);
    if (!want.length) return { sleeves: [], of: 0 };
    const has = (text: string) => want.every((w) => text.includes(w));
    /** a name that begins with what was typed comes before one that only has it somewhere */
    const first = (s: Sleeve) => (as(s.title).startsWith(want.join(" ")) ? 0 : 1);
    const whole = [...this.lists, ...this.albums.map((a) => a.sleeve)].filter((s) => has(as(`${s.title} ${s.by}`)));
    const songs: Sleeve[] = [];
    for (let i = 0; i < this.words.length; i++) if (has(signs ? tidy(`${this.lib.name[i]} ${this.lib.artist[i]}`) : this.words[i]!)) songs.push(this.single(i));
    const all = [...whole.sort((a, b) => first(a) - first(b)), ...songs.sort((a, b) => first(a) - first(b))];
    return { sleeves: all.slice(from, from + HANDFUL), of: all.length };
  }

  private song = (i: number): CrateSong => ({ id: this.lib.id[i]!, name: this.lib.name[i]!, by: this.lib.artist[i]!, secs: this.lib.secs[i]! });

  sleeve(id: string): Sleeve | null {
    if (id[0] === "a") return this.byId.get(id)?.sleeve ?? null;
    if (id[0] === "p") return this.lists.find((l) => l.id === id) ?? null;
    const i = this.songAt.get(id.slice(1));
    return id[0] === "s" && i !== undefined ? this.single(i) : null;
  }

  /** What is on an album or a single. (For a playlist the helper is asked, and `named` says which songs those are.) */
  songs(id: string): CrateSong[] {
    if (id[0] === "a") return this.byId.get(id)?.songs.map(this.song) ?? [];
    const i = this.songAt.get(id.slice(1));
    return id[0] === "s" && i !== undefined ? [this.song(i)] : [];
  }
  /** Is this song in the library, so that it can be put on again? */
  has = (id: string) => this.songAt.has(id);
  named(ids: string[]): CrateSong[] {
    return ids.map((id) => this.songAt.get(id)).filter((i) => i !== undefined).map(this.song);
  }
}

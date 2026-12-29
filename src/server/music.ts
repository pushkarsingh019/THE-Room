// The record player. Either of the two puts a record on, and Music on this Mac plays it into the room for both.
// What there is to know about it lives here: which record is on, which song, and whether the needle is down. Music is told
// to play one song at a time. When the record is over the music goes on: with what Music's own Autoplay has picked, and
// when it picks nothing, with something from the library (see music-next.ts).
import type { ServerWebSocket } from "bun";
import { createHash, randomBytes } from "node:crypto";
import type { Doc, UserId } from "../shared/doc";
import { filmIsOn } from "../shared/doc";
import { BEHIND, cleanAsk, heardAt, PACKET_MS, PLAYING_NOW, SHARED, SHELVES, toHear, type Crate, type MusicAsk, type MusicNow, type OnPlayer, type PulledOut, type Shelf, type Sleeve, type Trouble } from "../shared/music";
import { Shelves, type CrateSong, type Library } from "./music-crate";
import { farShelf, isFar, type FarOptions } from "./music-far";
import { Helper, Refusal, type Heard, type Seen } from "./music-helper";
import { nextSong } from "./music-next";
import { Listeners, newEar, type Ear } from "./music-line";

export interface PlayerOptions {
  /** the helper that talks to Music, if this room has one */
  app?: string | string[];
  /** whose Mac this is: what Music plays for them by itself is theirs, and nobody else is told of it */
  of?: UserId;
  data: string;
  doc: () => Doc | null;
  /** how many devices are in the room */
  here: () => number;
  /** the two of them are in the room, and in a call: then nobody has to touch anything for the music to go on */
  talking?: () => boolean;
  tell: (m: MusicNow) => void;
  log: (...a: any[]) => void;
  /** where songs are looked for that are not in the library */
  apple?: Pick<FarOptions, "country" | "at" | "times">;
  /** tests are in more of a hurry */
  times?: Partial<typeof TIMES>;
}

const TIMES = {
  /** the helper may take this long to answer, and longer over a library it has never read */
  answer: 20_000,
  library: 120_000,
  /** a song that has not begun after this will not (one that is streamed can take a few seconds) */
  begin: 15_000,
  /** with nobody in the room the record stops after this: loading the page again is quicker */
  empty: 8_000,
  /** a helper nobody needs is sent away */
  idle: 10 * 60_000,
  /** when nobody has touched anything in the room for this long, and they are not in a call, it ends with the song that is on */
  alone: 2 * 60 * 60_000,
  /** a library this old is looked through again when somebody opens the crate, and this old, it is read from the start */
  stale: 10 * 60_000,
  whole: 12 * 60 * 60_000,
  /** whoever opens the crate waits no longer than this to be shown what Music is playing for them */
  glance: 1500,
  /** when Music could not be told to stop, it is tried again after this, and then less and less often */
  again: 2000,
  /** as long as this after a press for Music's next song, that is why something else is on: it may have to come over the internet */
  brings: 15_000,
  /** what the room picks from the library itself is at least this long, in seconds */
  short: 60,
};

/** A song this near its end, in seconds, has ended when it stops; anywhere else somebody has stopped it. */
const NEARLY = 3;
/**
 * Music can go on by itself long before a song is over: Autoplay picks what is to follow, and AutoMix begins it when it
 * sees fit (23 s before the end has been seen). No further from the end than this, in seconds, and never before its middle.
 */
const MIXES = 40;
/**
 * What AutoMix begins is some way into it already when it is first seen (5 to 12 s; here, in seconds, less than any of them),
 * and what somebody chooses is at its beginning. Only a plain crossfade begins a song at its beginning, up to 12 s before
 * the end of the last: nearer to it than this, in seconds, the two cannot be told apart.
 */
const INTO = 3;
const CROSSFADE = 13;
/** A song that stops by itself sooner than this after it has begun, in milliseconds, has not been played. */
const HARDLY = 10_000;
/** After somebody has pressed for Music's next song, another press counts again after this, in milliseconds. */
const SKIPS = 4000;
/**
 * What Autoplay has picked begins while the song before it still fades (1 to 12 s of it have been seen), or just when that
 * is over. Nothing that somebody chooses does the first; and this near to it, in milliseconds, is the second.
 */
const OVERLAPS = 400;
const AT_ONCE = 1500;
/** So many songs from the library are tried when one after the other will not play; one that does not come at all counts more. */
const PICKS = 12;
/** What has been on is remembered this far back, so that it does not come again soon. */
const LATELY = 120;
/** Further into a song than this, in seconds, "back" is to its beginning, and not to the song before it. */
const JUST = 3;
/** What Music was seen doing this long ago, in milliseconds, is what it is still doing. */
const SOON = 700;
/** What Music is seen doing may be this much ahead of what is heard of it, in milliseconds. */
const SURE = 300;
/** No more of the sound than this is kept waiting: it would come too late in any case. */
const WAITS = 3000 / (5 * PACKET_MS);
/** When Music could not be told to stop, it is tried again as often as this. */
const TRIES = 6;
const COVERS_BYTES = 48 * 1024 * 1024;
const SIZES = { small: 240, big: 600 };

type Which = Pick<Seen, "id" | "name" | "by"> & Pick<CrateSong, "as">;
/** What Music is to stop playing: the song, the record it was on, and that whatever began before `until` is there because of the room. */
type ToStop = { was: Which; from: Record_ | null; until: number };
type Record_ = Omit<OnPlayer, "song" | "again" | "next" | "back" | "came"> & {
  song: CrateSong;
  songs: CrateSong[];
  /** it follows what Music was playing already, as long as that is the same album or playlist */
  along?: Pick<Seen, "album" | "albumBy" | "list">;
  /** and Music does not stand at it any more, so that it could go on from there */
  lost?: true;
  /** nobody has put it on: it came when the last one was over, and Music has picked it, or the room */
  came?: "music" | "room";
  /** what was on before it, for whoever goes back */
  was?: Record_;
};
/** Is it Music that says what is on, so that the room only follows? */
const led = (on: Record_) => !!on.along || on.came === "music";
const plays = (on: Record_ | null) => !!on && (on.needle === "down" || on.needle === "coming");
const begun = (s: Seen) => s.at - s.pos * 1000;
/** (A song that is not in the library has no id of its own, and one that Music says nothing about is like no other.) */
const same = ({ as: a1, ...a0 }: Which, { as: b1, ...b0 }: Which) => {
  const [a, b] = [a1 ?? a0, b1 ?? b0];
  return a.id && b.id ? a.id === b.id : !!a.name && a.name === b.name && a.by === b.by;
};

export function recordPlayer(o: PlayerOptions) {
  const times = { ...TIMES, ...o.times };
  const now = () => performance.timeOrigin + performance.now();
  const mac = o.of ?? "a";

  let on: Record_ | null = null;
  let trouble: Trouble | null = null;
  /** Music has gone on by itself before a song of this record was over, and none has lasted to its end since */
  let blends = false;
  /** goes up with everything that is done, so that what comes of an earlier thing cannot undo a later one */
  let turn = 0;
  /** the turn for which Music has done what it was told to: only then does what it is seen doing say anything about it */
  let told = -1;
  /** when that was */
  let doneAt = 0;
  /** what is to follow the song that is on, while it is on its way */
  let waitingFor: Record_ | null = null;
  /** is the music to go on by itself when a record is over? */
  let endless = true;
  /** the songs that were on, the last one last, and those from the library that would not play */
  let lately: CrateSong[] = [];
  const wont = new Set<string>();
  /** when Music was last seen to be on the song that is on */
  let stoodAt = -Infinity;
  let seen: Seen | null = null;
  /** Music is being listened to (and is silent on the Mac itself) */
  let listening = false;
  /** the song that Music plays because the room told it to, or was let have it: so it is the room that has to stop it */
  let ours: Which | null = null;
  /** what could not be stopped yet */
  let undone: ToStop | null = null;
  /** something else that was on when a song of ours was to begin */
  let stranger: Seen | null = null;
  /** the record from which the room itself has gone on to Music's next song; when that was asked for, and when it was done */
  const NOT = { sleeve: "", asked: -Infinity, at: -Infinity };
  let skipped = NOT;
  /** Music was not playing when it was looked at, in the middle of a song: seen once, that may be nothing */
  let halted: Seen | null = null;
  /** nothing but silence comes from it */
  let silent = false;
  let touchedAt = now();
  let usedAt = now();
  let diedAt = -Infinity;
  let stopped = false;
  let emptyTimer: ReturnType<typeof setTimeout> | undefined;
  let beginTimer: ReturnType<typeof setTimeout> | undefined;
  let overTimer: ReturnType<typeof setTimeout> | undefined;
  let stopTimer: ReturnType<typeof setTimeout> | undefined;

  const listeners = new Listeners<{ ear?: Ear; user?: UserId }>(now, () => toHear(view()));
  const helper = o.app
    ? new Helper({
        app: o.app,
        data: o.data,
        now,
        log: o.log,
        patience: times.answer,
        onSeen,
        onHeard: (h) => {
          if (!listening) return;
          held.push(h);
          passOn();
        },
        onSilence: (is) => {
          silent = is;
          if (is && listening) say("silent");
          else if (!is && trouble === "silent") say(null);
        },
        onGone: () => void died(),
      })
    : null;

  // ------------------------------------------------------------ the sound

  /**
   * It is passed on only as far as Music has been seen to be still on the song that is for the room. The rest waits until
   * that is known. So what its owner chooses for themselves does not leave this Mac, not even when Music is too busy to
   * say that they have.
   */
  let held: Heard[] = [];
  let known = -Infinity;
  function passOn(until = known, from = -Infinity) {
    known = until;
    const some = held.filter((h) => h.at < known && h.at + h.good.length * PACKET_MS > from);
    held = held.filter((h) => h.at >= known).slice(-WAITS);
    if (some.length) listeners.heard(some);
  }
  /** What has been played until now is not for anybody any more. */
  function forget() {
    halted = null;
    held = [];
    known = -Infinity;
    listeners.forget();
  }
  /** when the song that is on will be over, if Music knows how long it is */
  const ends = (on: Record_) => (on.song.secs ? on.began + on.song.secs * 1000 : Infinity);
  /** how far it is certain to be the room's, now that Music has been seen to be on it */
  const sure = (s: Seen, on: Record_) => Math.min(ends(on), s.at - SURE);

  // ------------------------------------------------------------ telling the room

  function view(): MusicNow {
    const rest = { v, trouble: helper ? trouble : ("nowhere" as const), of: mac, ...(blends ? { blends } : {}), ...(endless ? {} : { ends: true as const }), ahead: now() - Date.now() };
    if (!on) return { on: null, ...rest };
    const { songs, along, song, lost, came, was, ...shown } = on;
    const again = !plays(on) && (!along || inLibrary(song) || (on.needle === "up" && !lost));
    const next = along ? on.needle === "down" : on.needle !== "over" && (!!songs[on.n + 1] || endless);
    const back = !along || (on.needle === "down" && song.secs > 0);
    return { on: { ...shown, ...(came ? { came: true as const } : {}), song: { name: song.name, by: song.by, secs: song.secs }, again, next, back }, ...rest };
  }
  /** (counted from the time of day, so that it goes on from there when the room has been started again) */
  let v = Date.now();
  const tell = () => {
    v += 1;
    listeners.tell();
    o.tell(view());
  };
  function say(t: Trouble | null) {
    if (trouble === t) return;
    trouble = t;
    tell();
  }
  const why = (e: unknown): Trouble => (e instanceof Refusal ? e.why : "away");

  // ------------------------------------------------------------ the crate

  let shelves: Shelves | null = null;
  /** when they were last looked through, and when they were last read from the start */
  let lookedAt = -Infinity;
  let readAt = -Infinity;
  /** a number that is another one as soon as a song has been added or taken out */
  let sum = "";
  let reading: Promise<Shelves> | null = null;

  async function read(): Promise<Shelves> {
    usedAt = now();
    await helper!.ready();
    const glance = await helper!.ask<{ sum: string; lists: Library["lists"] }>({ do: "count" }, times.library);
    lists.clear();
    // (going through a large library takes Music a moment, so it is only done again when the songs are others than before)
    if (shelves && sum === glance.sum && now() - readAt < times.whole) shelves.relist(glance.lists);
    else {
      const lib = await helper!.ask<Library & { sum: string }>({ do: "library" }, times.library);
      shelves = new Shelves(lib);
      sum = lib.sum;
      readAt = now();
    }
    lookedAt = now();
    return shelves;
  }
  /** The records as they are known now, or once they have been read. */
  function crate(): Promise<Shelves> {
    if (!helper) return Promise.reject(new Refusal("nowhere"));
    if (shelves && now() - lookedAt < times.stale) return Promise.resolve(shelves);
    reading ??= read().finally(() => (reading = null));
    if (!shelves) return reading;
    reading.catch(() => {}); // it is read again behind their back
    return Promise.resolve(shelves);
  }
  /** Can the room put it on by itself? It is in the library, or it was found in Apple Music. */
  const inLibrary = (s: Pick<CrateSong, "id" | "far">) => !!s.far || (!!s.id && !!shelves?.has(s.id));
  const far = farShelf({ ...o.apple, now, log: o.log, ask: async (what) => (await helper!.ready(), helper!.ask(what)) });

  const lists = new Map<string, CrateSong[]>();
  async function songsOf(id: string): Promise<CrateSong[]> {
    const all = await crate();
    if (id[0] !== "p") return all.songs(id);
    let songs = lists.get(id);
    if (!songs) {
      await helper!.ready();
      usedAt = now();
      const { ids } = await helper!.ask<{ ids: string[] }>({ do: "list", id: id.slice(1) }, times.library);
      lists.set(id, (songs = all.named(ids)));
    }
    return songs;
  }

  /** What Music is playing of its own accord, for the person whose Mac it is. */
  async function playingNow(user: UserId): Promise<Seen | null> {
    if (user !== mac || !helper || listening) return null;
    await helper.ready();
    const s = await lookNow();
    return s.state === "playing" && s.name && !listening ? s : null;
  }
  const lookNow = async () => helper!.seen(await helper!.ask({ do: "seen" }));
  const nowId = (s: Which) => PLAYING_NOW + createHash("sha256").update(`${s.id}\n${s.name}\n${s.by}`).digest("hex").slice(0, 16);
  const theSong = (s: Seen): CrateSong => ({ id: s.id, name: s.name, by: s.by, secs: s.secs });
  const itsSleeve = (id: string, s: Seen): Sleeve => ({ id, title: s.name, by: s.by, songs: 1 });

  async function pulledOut(id: string, user: UserId): Promise<{ sleeve: Sleeve; songs: CrateSong[]; along?: Seen; page?: string } | null> {
    if (id[0] === PLAYING_NOW) {
      const s = await playingNow(user);
      return s && { sleeve: itsSleeve(nowId(s), s), songs: [theSong(s)], along: s };
    }
    if (id[0] === SHARED) return shared.get(id) ?? null;
    if (isFar(id)) return helper ? far.pull(id) : null;
    const sleeve = (await crate()).sleeve(id);
    if (!sleeve) return null;
    const songs = await songsOf(id);
    return { sleeve: { ...sleeve, songs: songs.length }, songs };
  }

  // ------------------------------------------------------------ what its owner has let the room hear

  /**
   * It gets a sleeve of its own, with the picture as it was then. Nobody but the owner is ever answered by looking at
   * what Music is playing: a moment later that may be something they have chosen for themselves.
   */
  const shared = new Map<string, { sleeve: Sleeve; songs: CrateSong[]; small: Promise<Uint8Array | null>; big: Promise<Uint8Array | null> }>();
  function share(s: Seen): Sleeve {
    const id = SHARED + randomBytes(8).toString("hex");
    const face = (size: number) => sharedFace(s, size).catch(() => null);
    const it = { sleeve: itsSleeve(id, s), songs: [theSong(s)], small: face(SIZES.small), big: face(SIZES.big) };
    shared.set(id, it);
    // (the last one is still to be heard for two seconds when the next has begun)
    for (const old of shared.keys()) if (shared.size > 2) shared.delete(old);
    return it.sleeve;
  }
  async function sharedFace(s: Seen, size: number): Promise<Uint8Array | null> {
    const b = await helper!.ask<Uint8Array>({ do: "cover", size, now: "1" });
    if (b.length && same(await lookNow(), s)) return b;
    const kept = inLibrary(s) ? await helper!.ask<Uint8Array>({ do: "cover", size, song: s.id }) : null;
    return kept?.length ? kept : null;
  }

  // ------------------------------------------------------------ covers

  /** The pictures on the sleeves, as many as fit; null for one that has none. */
  const covers = new Map<string, Uint8Array | null>();
  let coversBytes = 0;
  const fetching = new Map<string, Promise<Uint8Array | null>>();

  async function cover(id: string, user: UserId, big: boolean): Promise<Uint8Array | null> {
    const size = big ? SIZES.big : SIZES.small;
    if (!helper) return null;
    if (id[0] === SHARED) return shared.get(id)?.[big ? "big" : "small"] ?? null;
    if (id[0] === PLAYING_NOW) {
      const s = await playingNow(user);
      if (!s || nowId(s) !== id) return null;
      const b = await helper.ask<Uint8Array>({ do: "cover", size, now: "1" });
      return b.length ? b : null;
    }
    if (isFar(id)) return far.cover(id, size);
    const key = `${id}/${size}`;
    const kept = covers.get(key);
    if (kept !== undefined) {
      covers.delete(key);
      covers.set(key, kept); // the ones looked at last stay longest
      return kept;
    }
    let going = fetching.get(key);
    if (!going) fetching.set(key, (going = fetchCover(id, size).then((b) => keepCover(key, b)).finally(() => fetching.delete(key))));
    return going;
  }
  async function fetchCover(id: string, size: number): Promise<Uint8Array | null> {
    const first = id[0] === "p" ? undefined : (await crate()).songs(id)[0]?.id;
    if (id[0] !== "p" && !first) return null;
    await helper!.ready();
    usedAt = now();
    const ask = (of: Record<string, string>) => helper!.ask<Uint8Array>({ do: "cover", size, ...of });
    let b = await ask(first ? { song: first } : { list: id.slice(1) });
    if (!b.length && id[0] === "p") {
      const song = (await songsOf(id))[0]?.id; // a playlist without a picture of its own wears that of its first song
      if (song) b = await ask({ song });
    }
    return b.length ? b : null;
  }
  function keepCover(key: string, b: Uint8Array | null) {
    covers.set(key, b);
    coversBytes += b?.length ?? 0;
    for (const [k, old] of covers) {
      if (coversBytes <= COVERS_BYTES) break;
      covers.delete(k);
      coversBytes -= old?.length ?? 0;
    }
    return b;
  }

  // ------------------------------------------------------------ what Music is told

  /**
   * One whole thing after another. To put a song on is to listen and then to play, and to let go of it is to pause and
   * then to stop listening: if one of them came in the middle of the other, the song would play out of the speakers of
   * that Mac, or its owner would press play there and hear nothing.
   */
  let hands: Promise<unknown> = Promise.resolve();
  let busyHands = 0;
  function alone(what: () => Promise<void>): Promise<void> {
    busyHands += 1;
    const p = hands.then(what).finally(() => (busyHands -= 1));
    hands = p.catch(() => {});
    return p;
  }

  /** (in `alone`) Listen to Music, or let it be heard on the Mac again. */
  async function hear(yes: boolean) {
    if (listening === yes || !helper?.up) return void (listening &&= yes);
    if (!yes) listening = false;
    else silent = false;
    try {
      await helper.ask({ do: "listen", on: yes });
      listening = yes;
    } catch (e) {
      // (no answer: it may have begun all the same, and Music would stay silent on that Mac)
      if (why(e) === "away") helper.kill();
      throw e;
    }
  }
  /** (in `alone`) Play this one song, if that is still what is wanted. */
  async function play(mine: number, song: CrateSong, at: number) {
    ours = song;
    stranger = null;
    if (song.far) await far.play(song, at, mine, () => mine === turn);
    else await helper!.ask({ do: "play", id: song.id, at });
    doneAt = now();
    told = mine;
  }

  /**
   * Pause Music, and only then let it be heard on the Mac again: nobody wants it to burst out of the speakers there.
   * `pause` is false when somebody at the Mac has already done something else with it. With the record that was on, that is
   * found out first: they may have done so a moment ago.
   */
  function letGo(pause = true, from: Record_ | null = null): Promise<void> {
    // (settled now, and not when Music answers: that may be a good while later)
    const until = from && wentOn(from) ? now() + times.brings : 0;
    return alone(async () => {
      if (!helper) return;
      const was = pause ? ours : null;
      const what = was && (!from && undone?.was === was ? undone : { was, from, until });
      ours = null;
      const quiet = async () => {
        await helper.ready();
        const s = what!.from && (await lookNow().catch(() => null));
        if (!s || !chosen(s, what!.from!, begun(s) < what!.until)) await helper.ask({ do: "pause" });
      };
      try {
        if (what) await quiet();
        await hear(false);
      } catch (e) {
        o.log("music: could not be stopped", why(e));
        helper.kill(); // that lets go of it in any case, and then it would be heard on the Mac
        listening = false;
        if (what && !stopped) await quiet().catch(() => stopLater(what));
      }
    });
  }
  /**
   * The helper is gone and will not start, and what the room put on plays out of the speakers of that Mac: it is tried
   * again for a minute or two. By then its owner may have chosen something themselves, and that is left alone.
   */
  function stopLater(what: ToStop, tries = 0) {
    undone = what;
    ours = what.was;
    const mine = turn;
    clearTimeout(stopTimer);
    stopTimer = setTimeout(() => {
      void alone(async () => {
        if (stopped || mine !== turn || ours !== what.was) return;
        try {
          await helper!.ready();
          const s = await lookNow();
          const still = same(s, what.was) || (what.from && (goesWith(s, what.from) || byItself(s, what.from))) || begun(s) < what.until;
          if (s.state === "playing" && still) await helper!.ask({ do: "pause" });
          ours = null;
        } catch {
          if (tries < TRIES) stopLater(what, tries + 1);
          else ours = null;
        }
      });
    }, times.again * 2 ** tries);
  }

  // ------------------------------------------------------------ the needle

  const film = () => {
    const doc = o.doc();
    return !!doc && filmIsOn(doc);
  };

  async function put(user: UserId, id: string, n: number, wanted: () => boolean) {
    const pulled = await pulledOut(id, user);
    // (its owner lets the room hear the song they were asked about, and not another one that has begun since)
    if (id[0] === PLAYING_NOW && user === mac && pulled?.sleeve.id !== id) throw new Refusal("past");
    if (!pulled?.songs[n]) throw new Refusal("wont");
    const { songs, along } = pulled;
    if (!along && !inLibrary(songs[n]!)) throw new Refusal("wont");
    if (!along && (await busy(user))) throw new Refusal("busy");
    if (!wanted()) return;
    if (film()) throw new Refusal("film");
    const mine = ++turn;
    const secs = (list: CrateSong[]) => list.reduce((sum, s) => sum + s.secs, 0);
    if (!along && id[0] !== SHARED) shared.clear();
    on = { sleeve: along ? share(along) : pulled.sleeve, songs, along, song: songs[n]!, n, by: user, needle: "coming", from: null, gap: null, began: 0, at: 0, before: secs(songs.slice(0, n)), whole: secs(songs) };
    trouble = null;
    blends = false;
    count(); // (everybody may have left while it was being looked for)
    await begin(mine);
  }

  /**
   * The arm is on its way down: Music is listened to, and told to play the song that is on. (One that Music was playing for
   * its owner plays already; or, if that was stopped by the room, it is to go on: `goOn`.)
   */
  async function begin(mine: number, at = 0, goOn = false) {
    waitingFor = null;
    clearTimeout(beginTimer);
    clearTimeout(overTimer);
    if (!on) return;
    on = { ...on, needle: "coming", from: null, gap: null, at };
    forget();
    tell();
    try {
      await alone(async () => {
        if (mine !== turn) return;
        await helper!.ready();
        if (mine !== turn) return;
        await hear(true);
        if (mine !== turn) return; // (whoever has changed their mind lets go of it, next)
        if (!led(on!)) return play(mine, on!.song, at);
        ours = on!.song;
        if (goOn) await helper!.ask({ do: "resume", id: ours.id, name: ours.name, at });
        told = mine;
      });
      if (mine !== turn) return;
      beginTimer = setTimeout(() => mine === turn && on?.needle === "coming" && fail("wont"), times.begin);
      await lookNow().then(onSeen, () => {}); // (it may be too busy with the song to say anything; it is looked at again)
    } catch (e) {
      if (mine !== turn) return;
      if (!goOn || why(e) !== "wont" || !on) return fail(why(e));
      on = { ...on, lost: true };
      ours = null; // (Music stands at something else by now, and that is not the room's to stop)
      fail("past");
    }
  }
  /**
   * From when on Music is to be heard, if a song says that it began at this moment. It is not exact about that, and the
   * first note must not be missed; but what comes before may still be the end of whatever Music had on until then.
   */
  const heardFrom = (began: number) => Math.max(began - 200, Math.min(doneAt, began - 40));
  /** It did not work: the needle goes back up, and the room is told why. */
  function fail(t: Trouble) {
    if (t === "wont" && on?.came === "room") wont.add(on.song.id);
    trouble = t;
    void lift(`it did not work (${t})`);
  }

  /** The record that Music is in the middle of. */
  const midway = () => (on?.needle === "down" && waitingFor === null ? on : null);
  /** The room's log says why it is quiet all of a sudden, and nothing of what was on. */
  function because(why: string) {
    if (on && plays(on)) o.log(`music: the needle is up, ${(on.needle === "down" ? heardAt(on, now()) : on.at).toFixed(1)} s into a song of ${on.song.secs.toFixed(1)} s: ${why}`);
  }
  /** Lift the needle: at once, whatever Music is still busy with. */
  function lift(why: string, pause = true): Promise<void> {
    const from = midway();
    because(why);
    if (on && plays(on)) {
      turn += 1;
      waitingFor = null;
      clearTimeout(beginTimer);
      clearTimeout(overTimer);
      on = { ...on, needle: "up", from: null, at: on.needle === "down" ? heardAt(on, now()) : on.at };
      forget();
      tell();
    }
    return letGo(pause, from);
  }
  /** There is nothing on the player any more. */
  function takeOff(why: string, pause = true) {
    if (!on) return;
    const from = midway();
    because(why);
    turn += 1;
    waitingFor = null;
    clearTimeout(beginTimer);
    clearTimeout(overTimer);
    on = trouble = null;
    shared.clear();
    forget();
    tell();
    void letGo(pause, from);
  }

  /**
   * The song that was on has ended. Its last note is still on its way to the room, and what Music may have gone on to by
   * itself is not to follow it.
   */
  function end(s: Seen, before: Seen | null) {
    const lastSeen = before && same(before, on!.song) ? before.at : 0;
    const gap = Math.min(ends(on!), s.state === "playing" ? Math.max(lastSeen, s.at - s.pos * 1000) : s.at);
    on = { ...on!, gap: [gap, null] };
    passOn(gap);
    tell();
  }
  /** Nobody has touched anything for hours, and nobody is talking. */
  const tired = () => now() - touchedAt > times.alone && !o.talking?.();
  function next() {
    if (!on) return;
    const n = on.n + 1;
    if (tired()) return over(++turn);
    if (on.songs[n]) return void bring({ ...on, n, song: on.songs[n]!, before: on.before + on.song.secs });
    return endless ? void goOn() : over(++turn);
  }
  /** Music is told to play this now. `other`: when it will not, something else is tried. */
  async function bring(it: Record_, other?: (slow: boolean) => void) {
    const mine = ++turn;
    waitingFor = it;
    clearTimeout(beginTimer);
    try {
      await alone(async () => (mine === turn ? play(mine, it.song, 0) : undefined));
      if (mine === turn) beginTimer = setTimeout(() => mine === turn && waitingFor === it && (other ? other(true) : fail("wont")), times.begin);
    } catch (e) {
      if (mine !== turn) return;
      if (other && why(e) === "wont") return other(false);
      // (the last bar of the song before is still on its way to the room)
      void letGo();
      overTimer = setTimeout(() => mine === turn && fail(why(e)), BEHIND);
    }
  }

  // ------------------------------------------------------------ and the music goes on

  /** The same song by itself, as a record of its own that came after the one that is on. */
  const after = (came: "music" | "room", song: CrateSong, sleeve: Sleeve): Record_ => ({
    sleeve, songs: [song], song, n: 0, by: on!.by, needle: on!.needle, from: on!.from, gap: on!.gap, began: 0, at: 0, before: 0, whole: song.secs, came, was: on!,
  });
  /** A song from the library that goes with the one that is on. */
  function picked(known = shelves): Record_ | null {
    const song = known && nextSong(known.lib, on!.song, lately, wont, times.short);
    return song && after("room", song, known!.sleeve("s" + song.id)!);
  }
  /** The song is over, and nothing is to follow it on this record: something from the library does. */
  async function goOn(tries = 0) {
    const mine = ++turn;
    const known = tries < PICKS ? await crate().catch(() => null) : null;
    if (mine !== turn || !on) return;
    const it = known && picked(known);
    if (!it) return over(mine);
    await bring(it, (slow) => (wont.add(it.song.id), void goOn(tries + (slow ? PICKS / 2 : 1))));
  }
  /** Music has gone on to a song that it has picked itself, and the room goes along. */
  function goAlong(s: Seen) {
    const song = theSong(s);
    const began = begun(s);
    const gap = on!.gap && ([on!.gap[0], on!.gap[1] ?? Math.max(stoodAt, began - 200)] as [number, number]);
    on = { ...after("music", song, share(s)), gap, began };
    ours = song;
    skipped = NOT;
    blends = false; // (one passes into the other, and nothing of either is missing)
    remember(song, s);
    tell();
    passOn(sure(s, on));
  }
  /** This song is on now. */
  function remember(song: CrateSong, s: Seen) {
    stoodAt = s.at;
    lately = [...lately.filter((x) => !same(x, song)), song].slice(-LATELY);
  }
  /**
   * Has Music picked this itself, beyond any doubt? Only then is it let into the room. It is on no playlist; and it was
   * under way already when the song before was still seen to be on, or it began just as that was over. When there is a
   * doubt it is not heard, and the room goes on with something else.
   */
  function itsOwn(s: Seen, from: Record_) {
    if (s.list || !s.name || same(s, from.song)) return false;
    // (now and then Music says that a song stands where the last one did: that one has only just begun)
    const began = Math.abs(begun(s) - from.began) > 250 ? begun(s) : s.at;
    return stoodAt - began > OVERLAPS || Math.abs(began - ends(from)) < AT_ONCE;
  }
  /** Until something else has begun nothing more is heard, and at once: not only two seconds after the press. */
  function hush() {
    on = { ...on!, gap: [now() - BEHIND, null] };
    tell();
  }
  /** Back to what was on before this, which may be something that only Music can go back to. */
  async function backTo(was: Record_): Promise<boolean> {
    if (inLibrary(was.song)) {
      const own = led(was) ? { along: undefined, lost: undefined, came: was.came && ("room" as const), sleeve: shelves!.sleeve("s" + was.song.id)! } : {};
      on = { ...was, ...own, needle: on!.needle, from: null, gap: null, at: 0 };
      if (on.needle === "up") tell();
      else await begin(++turn);
      return true;
    }
    if (on!.came !== "music" || on!.needle !== "down") return false;
    const mine = ++turn;
    waitingFor = was;
    hush();
    try {
      await alone(async () => {
        if (mine !== turn) return;
        await helper!.ask({ do: "previous" });
        [ours, doneAt, told] = [was.song, now(), mine];
      });
      if (mine === turn) beginTimer = setTimeout(() => mine === turn && waitingFor === was && void goOn(), times.begin);
      return true;
    } catch {
      if (mine === turn) stay();
      return mine !== turn;
    }
  }
  /** What was to come does not: it stays with the song that is on. */
  function stay() {
    waitingFor = null;
    told = turn;
    ours = on!.song;
    clearTimeout(beginTimer);
    on = { ...on!, gap: null };
    tell();
  }

  /** The record is over once its last bar has been heard in the room as well. */
  function over(mine: number, pause = true) {
    clearTimeout(beginTimer);
    void letGo(pause);
    overTimer = setTimeout(() => {
      if (mine !== turn || !on) return;
      on = { ...on, needle: "over", from: null, at: 0 };
      tell();
    }, BEHIND);
  }

  function onSeen(s: Seen) {
    const before = seen;
    seen = s;
    if (!on || !listening || told !== turn || !plays(on)) return;
    const playing = s.state === "playing";
    const began = begun(s);
    if (playing && s.name) halted = null;

    if (on.needle === "coming") {
      if (!playing || s.pos <= 0) return;
      if (on.along ? !goesWith(s, on) : !same(s, on.song)) return anotherOne(s);
      clearTimeout(beginTimer);
      if (on.along) follow(s);
      // (it may not stand where it was to begin: then it is heard from wherever it is)
      const from = led(on) ? s.at : heardFrom(Math.min(s.at, s.at - (s.pos - on.at) * 1000));
      on = { ...on, needle: "down", from, began, at: 0 };
      trouble = silent ? "silent" : null;
      remember(on.song, s);
      tell();
      return passOn(sure(s, on), from - 200);
    }

    // the song that was to follow has begun
    if (waitingFor !== null) {
      const { song, came } = waitingFor;
      if (!playing || s.pos <= 0) return;
      if (waitingFor === on.was && same(s, on.song)) return void (s.at - doneAt > SKIPS && stay()); // (Music is on its way back)
      if (!same(s, song)) return anotherOne(s);
      clearTimeout(beginTimer);
      on = { ...waitingFor, needle: "down", from: on.from, began, at: 0, gap: on.gap && [on.gap[0], heardFrom(began)], ...(came === "music" ? { sleeve: share(s) } : {}) };
      waitingFor = null;
      remember(song, s);
      tell();
      return passOn(sure(s, on));
    }

    // (the first word about a song may have the id of the last one with it: then the next word counts)
    if (mixedUp(s, on) && !(before && mixedUp(before, on))) return;
    if (!on.along && wentOn(on)) {
      // somebody in the room has gone on past the last song of this record
      if (s.state === "stopped" && !s.shut) return before?.state === "stopped" ? void goOn() : undefined; // (seen once it may be nothing)
      if (playing && s.name && !s.list && !same(s, on.song)) return begun(s) > skipped.asked - 100 && wentOn(on, SKIPS) ? goAlong(s) : void goOn();
      if (playing && same(s, on.song) && s.at - skipped.at > SKIPS) return (skipped = NOT), void goOn(); // (Music has nothing more)
    }
    if (unasked(s, on)) {
      if (!on.along && endless && !on.songs[on.n + 1] && !tired() && itsOwn(s, on)) return goAlong(s);
      const still = before && same(before, on.song) ? before.at : s.at;
      // (what Autoplay has picked follows on a song that has lasted to its end, too: then nothing is missing)
      blends = ends(on) - still > 1000;
      if (blends) o.log(`music: Music went on by itself, ${((ends(on) - still) / 1000).toFixed(1)} s before the end of a song of ${on.song.secs.toFixed(1)} s`);
      end(s, before);
      return next();
    }
    if (playing && same(s, on.song)) {
      stoodAt = s.at;
      // (Music has not gone on, although it was asked to a while ago: what comes after this has nothing to do with that)
      if (s.at - skipped.at > SKIPS && Math.abs(began - on.began) <= 250) skipped = NOT;
      if (Math.abs(began - on.began) > 250) {
        on = { ...on, began }; // somebody at the Mac has moved it along, or it had to wait for the internet
        tell();
      }
      return passOn(sure(s, on));
    }
    // (Music is too busy to say what it is playing: as long as that has not begun anew, it is what it was)
    if (playing && !s.name && Math.abs(began - on.began) <= 250) return passOn(sure(s, on));
    if (on.along && playing && goesWith(s, on)) {
      follow(s);
      on = { ...on, began };
      tell();
      return passOn(s.at - SURE);
    }
    const ended = on.song.secs ? ends(on) - s.at < NEARLY * 1000 : s.state === "stopped"; // (radio has no end)
    // (seen once it may be nothing: Music says such things in passing, too; and what it has on may have no name at all)
    if (playing ? !s.name : !ended) {
      if (!halted) return void (halted = s);
      if (s.at - halted.at < (playing ? 2000 : 200)) return;
    }
    const why = playing ? "something else is playing in Music" : s.shut ? "Music was shut" : `Music was ${s.state}, and not by the room`;
    if (!on.along) {
      // (just before its end too: it has not ended when it stands still in the middle, or when something else began before that)
      const theirs = playing ? !!s.name && began < ends(on) - 500 : s.state === "paused" && same(s, on.song) && s.pos > 1 && s.pos < on.song.secs - 0.5;
      if (ended && !theirs) return (blends = false), end(s, before), void next();
      // It has come to its end sooner than it was said to (or could not be fetched any further): on to the next one.
      if (s.state === "stopped" && !s.shut && halted) {
        if (s.at - on.began < HARDLY && on.came !== "room") return fail("wont");
        if (s.at - on.began < HARDLY) wont.add(on.song.id);
        o.log(`music: a song of ${on.song.secs.toFixed(1)} s was over after ${((halted.at - on.began) / 1000).toFixed(1)} s`);
        return end(halted, before), void next();
      }
      // Somebody at the Mac has paused Music, chosen something else there, or shut it. It is their Mac: the room lets go.
      return void lift(why, false);
    }
    // Its owner has chosen something else, and that is theirs again. (Unless it was the room that went on to the next song,
    // and that has nothing to do with this record: nobody at the Mac has asked for it, so it is not left playing there.)
    // (or they have paused it just before its end)
    if (ended) {
      const theirs = chosen(s, on) || (s.state === "paused" && same(s, on.song) && s.pos < on.song.secs - 0.5);
      end(s, before);
      return theirs ? over(++turn, !playing) : next();
    }
    takeOff(why, wentOn(on));
  }
  /**
   * Something else is on where a song of ours was to begin. Seen once it may be what was on before; seen twice, somebody at
   * the Mac has chosen it, and it is theirs.
   */
  function anotherOne(s: Seen) {
    if (!s.name) return;
    const why = "something else was playing where it was to begin";
    if (on!.along) return takeOff(why, false);
    if (stranger && same(s, stranger) && s.at - stranger.at > 300) return void lift(why, false);
    if (!stranger || !same(s, stranger)) stranger = s;
  }
  /**
   * Does this still belong to what the owner has let the room hear: the same song, album, or playlist? (One that somebody
   * has made: Music calls the whole library a playlist too, and everything is on that one.)
   */
  function goesWith(s: Seen, { song, along }: Record_) {
    if (same(s, song)) return true;
    if (!along || !s.name) return false;
    return (!!s.album && s.album === along.album && s.albumBy === along.albumBy) || (!!s.list && s.list === along.list && !!shelves?.sleeve("p" + s.list));
  }
  /** Has the room itself just gone on from this record to Music's next song? */
  const wentOn = ({ sleeve }: Record_, within = times.brings) => skipped.sleeve === sleeve.id && now() - skipped.at < within;
  /**
   * Has somebody at the Mac chosen what is playing there now? Not if it belongs to this record, if the room has gone on to
   * it, or if it has only followed by itself when the song was over.
   */
  function chosen(s: Seen, from: Record_, went = wentOn(from)) {
    if (unasked(s, from)) return false;
    const it = begun(s);
    // (now and then Music says that a song stands where the last one did: that one has only just begun)
    const began = Math.abs(it - from.began) > 250 ? it : s.at;
    return s.state === "playing" && !!s.name && !goesWith(s, from) && !went && began < ends(from) - 500;
  }
  /** Has Music gone on by itself, before this song was over? (What somebody chooses there is on a playlist, or in the library, which counts as one.) */
  const byItself = (s: Seen, from: Record_) =>
    s.state === "playing" && !!s.name && !s.list && !goesWith(s, from) && nearly(s, from) && begun(s) < ends(from) + 2000; // (later than that, somebody has chosen it)
  const nearly = (s: Seen, from: Record_) => s.at > ends(from) - Math.min(MIXES, from.song.secs / 2) * 1000;
  /** It has the id of the song that is on, and another name. */
  const mixedUp = (s: Seen, { song }: Record_) => s.state === "playing" && !!s.id && s.id === song.id && !!s.name && s.name !== song.name;
  /** The same, when its owner has set Music to repeat one song: then it goes on to this very song, from about its beginning. */
  const anew = (s: Seen, from: Record_) => s.state === "playing" && !from.along && same(s, from.song) && nearly(s, from) && s.pos < Math.min(15, from.song.secs / 4);
  /** Either of the two, when it is seen for the first time: a song that somebody has chosen just now is at its beginning. */
  const unasked = (s: Seen, from: Record_) => (s.pos >= INTO || ends(from) - s.at < CROSSFADE * 1000) && (byItself(s, from) || anew(s, from));
  /** Take over what Music says about the song that is on. */
  function follow(s: Seen) {
    const song = theSong(s);
    ours = song;
    on = { ...on!, sleeve: same(s, on!.song) ? on!.sleeve : share(s), song, songs: [song], whole: s.secs };
  }

  /**
   * The helper is gone, and Music, which it kept silent on the Mac, is not silent any more. While a record is on it is not
   * to be heard there: so it is stopped at once, whoever put it on, and then the record goes on where it was.
   */
  async function died() {
    listening = false;
    if (stopped || !on || !plays(on)) return; // (if it was just being let go of, that goes on by itself)
    if (on.along && wentOn(on)) return takeOff("the helper is gone"); // (what plays now is there because of the room, and nobody has heard it yet)
    const from = on;
    const again = now() - diedAt > 60_000;
    diedAt = now();
    o.log("music: the helper is gone; starting it again");
    const mine = ++turn;
    const at = on.needle === "down" ? heardAt(on, now()) : on.at;
    on = { ...on, needle: "up", from: null, at };
    waitingFor = null;
    clearTimeout(beginTimer);
    clearTimeout(overTimer);
    forget();
    tell();
    const was = ours;
    ours = null;
    try {
      await alone(async () => {
        await helper!.ready();
        if (!was) return;
        // (if that took a while, its owner may have done something about it themselves)
        const s = now() - diedAt > SOON ? await lookNow() : null;
        if (!s || same(s, was) || goesWith(s, from) || byItself(s, from)) await helper!.ask({ do: "pause" });
      });
      if (mine !== turn) return;
      if (again && !film()) return void (await begin(++turn, at, led(from)));
    } catch (e) {
      o.log("music: it could not be started again", why(e));
      if (was && mine === turn) stopLater({ was, from, until: 0 });
    }
    if (mine === turn) say("away");
  }

  // ------------------------------------------------------------ what people do

  /** One thing after another, in the order it was asked for. */
  let line = Promise.resolve();
  let lifts = 0;
  function ask(user: UserId, raw: unknown, reply: (m: MusicNow) => void) {
    const what = cleanAsk(raw);
    if (!what || stopped) return;
    touched();
    usedAt = now();
    if (what.do === "lift") {
      lifts += 1;
      return void lift("somebody in the room lifted it");
    }
    // (whatever was asked for before somebody lifted the needle, and has not begun, is not wanted any more)
    const before = lifts;
    const wanted = () => !stopped && before === lifts;
    line = line.then(() => (wanted() ? doIt(user, what, wanted) : undefined)).catch((e) => reply({ ...view(), no: why(e) }));
  }
  async function doIt(user: UserId, what: Exclude<MusicAsk, { do: "lift" }>, wanted: () => boolean) {
    if (what.do === "endless") {
      if (endless !== what.on) (endless = what.on), tell();
      return;
    }
    if (!helper) throw new Refusal("nowhere");
    if (what.do === "put") return put(user, what.sleeve, what.song ?? 0, wanted);
    if (!on) return;
    if (film()) throw new Refusal("film");
    if (what.do === "lower") return lower(user, wanted);
    if (what.do === "back") return back(user, what, wanted);
    // Skip. What they hear is two seconds behind: if that song is over by now, the next one is already on its way to them.
    if (what.sleeve && (what.sleeve !== on.sleeve.id || what.n !== on.n || waitingFor !== null)) return;
    const n = on.n + 1;
    const past = !on.songs[n] && endless && !on.along;
    if (on.along || (past && on.needle === "down")) {
      const [mine, sleeve] = [turn, on.sleeve.id];
      if (on.needle !== "down" || wentOn(on, SKIPS) || waitingFor) return; // (one press is enough)
      // (Music may take a while to bring it: the time is counted from when it has answered)
      const mark = (skipped = { sleeve, asked: now(), at: Infinity });
      if (past) hush();
      return alone(async () => (mine === turn && listening ? void (await helper.ask({ do: "next" })) : undefined))
        .catch((e) => {
          if (!past) throw e;
          if (mine === turn) void goOn();
        })
        .finally(() => (mark.at = now()));
    }
    if (past && on.needle !== "over") {
      // (nothing plays, so there is nothing for Music to go on from)
      const it = picked(await crate());
      if (!it || !on || on.needle === "down") return;
      on = { ...it, from: null, gap: null };
      return on.needle === "up" ? tell() : begin(++turn);
    }
    if (!on.songs[n]) {
      if (on.needle === "over") return;
      void lift("somebody in the room went on past its last song");
      on = { ...on, needle: "over", at: 0 };
      return tell();
    }
    waitingFor = null;
    on = { ...on, n, song: on.songs[n]!, before: on.before + on.song.secs, at: 0 };
    return on.needle === "up" ? tell() : begin(++turn);
  }
  /** To the beginning of the song that they hear; when that has only just begun, to the one before it. */
  async function back(user: UserId, { sleeve, n }: { sleeve?: string; n?: number }, wanted: () => boolean) {
    // (Music has gone on, and they still hear the end of the song before: that is the one they mean)
    const late = on?.needle === "down" && now() - BEHIND < on.began;
    const before = !!on && late && !on.n && !!on.was && sleeve === on.was.sleeve.id && n === on.was.n;
    if (!on || (sleeve && sleeve !== on.sleeve.id && !before)) return;
    if (on.along) {
      // (what its owner was playing before this song, the room has nothing to do with)
      const mine = turn;
      if (view().on!.back) await alone(async () => (mine === turn && listening ? void (await helper!.ask({ do: "rewind" })) : undefined));
      return;
    }
    const early = before || (late && n === on.n - 1);
    if (n !== undefined && n !== on.n && !early) return;
    const over = on.needle === "over";
    if (on.was && !on.n && (early || (!over && heardAt(on, now()) <= JUST)) && (await backTo(on.was))) return;
    if (on.came === "music" && on.needle === "down") {
      const mine = turn;
      return alone(async () => (mine === turn && listening ? void (await helper!.ask({ do: "rewind" })) : undefined));
    }
    const to = early || (!over && heardAt(on, now()) <= JUST) ? Math.max(0, on.n - 1) : on.n;
    on = { ...on, n: to, song: on.songs[to]!, before: on.songs.slice(0, to).reduce((sum, s) => sum + s.secs, 0), at: 0 };
    if (over) on = { ...on, needle: "up" };
    if (over) return lower(user, wanted);
    return on.needle === "up" ? tell() : begin(++turn);
  }
  /** The needle goes down where it was lifted, or the record is played once more from its beginning. */
  async function lower(user: UserId, wanted: () => boolean) {
    if (!on || plays(on)) return;
    if (!view().on!.again) throw new Refusal("wont");
    if (await busy(user)) throw new Refusal("busy");
    if (!wanted() || !on || plays(on)) return;
    if (film()) throw new Refusal("film");
    if (led(on)) {
      // (it goes on where Music stands, if it still stands there; or else it is a song from the library like any other)
      const s = on.needle === "up" && !on.lost ? await lookNow() : null;
      if (!wanted() || !on || plays(on)) return;
      if (s && s.state !== "stopped" && same(s, on.song)) return (trouble = null), begin(++turn, on.at, true);
      if (!inLibrary(on.song) && on.along) {
        on = { ...on, lost: true };
        tell();
        throw new Refusal("past");
      }
      // (what Music had picked is gone: something else goes on in its place, or it begins with what they had put on)
      if (!inLibrary(on.song)) on = (on.needle === "up" && endless && picked()) || { ...on, needle: "over" };
      else on = { ...on, along: undefined, lost: undefined, came: on.came && "room" };
    }
    if (on.came === "room" && on.needle === "up" && wont.has(on.song.id)) on = picked() ?? on;
    // ("play it again" is what somebody has put on, and not only the last song that came after it)
    if (on.needle === "over" && on.was) {
      let first = on;
      while (first.was) first = first.was;
      if (!inLibrary(first.songs[0]!)) throw new Refusal("past");
      on = { ...first, along: undefined, lost: undefined, needle: "over" };
    }
    trouble = null;
    if (on.needle === "over") on = { ...on, n: 0, song: on.songs[0]!, before: 0, at: 0 };
    // (it was lifted at the very end of a song, while the next one was on its way: that is the one to begin with)
    else if (on.song.secs && on.at > on.song.secs - 0.5) {
      const more = !on.songs[on.n + 1] && endless && picked();
      if (more) return (on = more), begin(++turn);
      const n = on.songs[on.n + 1] ? on.n + 1 : 0;
      on = { ...on, n, song: on.songs[n]!, before: n ? on.before + on.song.secs : 0, at: 0 };
    }
    return begin(++turn, on.at);
  }
  /**
   * Is Music playing something for whoever sits at that Mac? Then nobody else takes it from them. (When the room lets go
   * of it, it has stopped what it put on: whatever plays after that is not the room's.)
   */
  async function busy(user: UserId) {
    if (user === mac) return false;
    await hands;
    if (listening) return false;
    await helper!.ready();
    const s = await lookNow();
    return s.state === "playing" && !(ours && same(s, ours)); // (it may not have been possible to stop it)
  }

  /** Somebody is at one of the devices. */
  function touched() {
    touchedAt = now();
  }

  /** Something in the room has changed: a film stops the record. (Putting the player away does not: it plays on, in the drawer.) */
  function look() {
    if (on && plays(on) && film()) void lift("a film is on");
  }

  /** Somebody came or went. With nobody in the room the record stops, and is taken off. (And the next evening the music goes on by itself again.) */
  function count() {
    clearTimeout(emptyTimer);
    if (o.here() || (!on && endless)) return;
    emptyTimer = setTimeout(() => {
      if (o.here()) return;
      endless = true;
      takeOff("nobody is in the room");
    }, times.empty);
  }

  const idleTimer = setInterval(() => {
    if (!helper?.up || plays(on) || listening || busyHands || reading || now() - usedAt <= times.idle) return;
    helper.bye();
  }, Math.min(30_000, times.idle));

  // ------------------------------------------------------------ over the web

  const json = (body: any, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

  async function http(url: URL, user: UserId): Promise<Response> {
    const [what, id = ""] = url.pathname.slice("/api/music/".length).split("/");
    usedAt = now();
    if (what === "crate") {
      const shelf = SHELVES.includes(url.searchParams.get("shelf") as Shelf) ? (url.searchParams.get("shelf") as Shelf) : "lately";
      const from = Math.max(0, Number(url.searchParams.get("from")) || 0);
      const q = (url.searchParams.get("q") ?? "").slice(0, 100);
      const empty = (state: Crate["state"]): Crate => ({ state, sleeves: [], of: 0 });
      try {
        // the first time it takes a while: the panel asks again
        const known = await Promise.race([crate(), Bun.sleep(400).then(() => null)]);
        if (!known) return json(empty("looking"));
        const some = q.trim() ? known.find(q, from) : known.look(shelf, from);
        // (the helper may have gone home, or be in the middle of something: then the panel asks once more)
        const front = user === mac && !q.trim() && shelf === "lately" && !from;
        const theirs = front ? await Promise.race([playingNow(user).catch(() => null), Bun.sleep(times.glance).then(() => undefined)]) : null;
        const more = theirs === undefined || reading ? { more: true as const } : {};
        return json({ state: "ready", sleeves: [...(theirs ? [itsSleeve(nowId(theirs), theirs)] : []), ...some.sleeves], of: some.of, ...more } satisfies Crate);
      } catch (e) {
        return json(empty(why(e)));
      }
    }
    // (what is not in the library: by itself, because it takes longer, and the crate does not wait for it)
    if (what === "far") {
      const q = (url.searchParams.get("q") ?? "").slice(0, 100);
      return json(await crate().then((known) => far.look(q, user, known)).catch((e): Crate => ({ state: why(e), sleeves: [], of: 0 })));
    }
    if (what === "sleeve") {
      let pulled: Awaited<ReturnType<typeof pulledOut>>;
      try {
        pulled = await pulledOut(id, user);
      } catch (e) {
        return json({ error: "Music does not say what is on it.", why: why(e) }, 503);
      }
      if (!pulled && id === PLAYING_NOW) return new Response(null, { status: 204 }); // (it is playing nothing)
      if (!pulled) return json({ error: "That record is not there any more." }, 404);
      const { sleeve, songs, page } = pulled;
      return json({ sleeve, songs: songs.map(({ name, by, secs }) => ({ name, by, secs })), ...(page ? { page } : {}) } satisfies PulledOut);
    }
    if (what === "cover") {
      const b = await cover(id, user, url.searchParams.has("big")).catch(() => null);
      // (there is none, or not just now: that is nothing to complain about in a browser's console)
      if (!b) return new Response(null, { status: 204, headers: { "cache-control": "no-store" } });
      return new Response(b as any, { headers: { "content-type": "image/jpeg", "cache-control": id[0] === PLAYING_NOW || id[0] === SHARED ? "no-store" : "private, max-age=86400", "x-content-type-options": "nosniff" } });
    }
    return new Response("", { status: 404 });
  }

  return {
    now: view,
    ask,
    touched,
    look,
    count,
    http,
    newEar,
    ears: {
      open: (ws: ServerWebSocket<any>) => listeners.open(ws),
      message: (ws: ServerWebSocket<any>, text: string) => listeners.message(ws, text),
      close: (ws: ServerWebSocket<any>) => listeners.close(ws),
      /** one of the two has a new private link: whoever listens by the old one hears no more */
      putOut: (user: UserId) => listeners.hangUp((who) => who.user === user),
    },
    /** what Music was last seen doing, for tests */
    get seen() {
      return seen;
    },
    async stop() {
      stopped = true;
      for (const t of [emptyTimer, beginTimer, overTimer, stopTimer]) clearTimeout(t);
      clearInterval(idleTimer);
      listeners.hangUp();
      turn += 1;
      if (helper?.up && (ours || busyHands)) await Promise.race([letGo(), Bun.sleep(1500)]);
      helper?.bye(); // (what is still playing then, it stops by itself)
    },
  };
}

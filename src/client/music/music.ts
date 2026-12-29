// What this device knows of the record player: what is on, as it is heard here, and what somebody can do about it.
import { useSyncExternalStore } from "react";
import { across, BEHIND, heardAt, type MusicAsk, type MusicNow, type OnPlayer, type Trouble } from "../../shared/music";
import type { UserId } from "../../shared/doc";
import { voices } from "../call";
import { askMusic, get, onMusic } from "../store";
import { deckChanged, playDeck, type Deck } from "./deck";
import { play, playerReport, roomNow, setAside, setLoud, whenBlocked } from "./player";

export interface Music {
  /** what is on, two seconds behind what the room says: that is when it is heard */
  on: OnPlayer | null;
  trouble: Trouble | null;
  /** why what was asked for here a moment ago is not done */
  no: Trouble | null;
  /** the record that was asked for last from here */
  about: string;
  /** whose Mac and whose library it is */
  of: UserId;
  /** Music itself goes on before a song is over, so the songs of this record are cut short */
  blends: boolean;
  /** a record that is over is over: nothing is to follow it by itself */
  ends: boolean;
  /** how loud on this device, from 0 to 1 */
  loud: number;
  /** the browser wants to be touched before it makes a sound */
  blocked: boolean;
}

const LOUD_KEY = "room-record-loud";
const kept = () => {
  try {
    const v = Number(localStorage.getItem(LOUD_KEY) ?? "0.8");
    return v >= 0 && v <= 1 ? v : 0.8;
  } catch {
    return 0.8;
  }
};

let state: Music = { on: null, trouble: null, no: null, about: "", of: "a", blends: false, ends: false, loud: kept(), blocked: false };
const listeners = new Set<() => void>();
function change(p: Partial<Music>) {
  state = { ...state, ...p };
  for (const l of listeners) l();
}
const listen = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));
export const useMusic = <T>(pick: (m: Music) => T): T => useSyncExternalStore(listen, () => pick(state));
/** The song that is being heard just now, for a picture of this minute (kavad/). */
export const songNow = () => (state.on?.needle === "down" ? { name: state.on.song.name, by: state.on.song.by } : null);

export function howLoud(v: number) {
  const loud = Math.min(1, Math.max(0, v));
  setLoud(loud);
  try {
    localStorage.setItem(LOUD_KEY, loud.toFixed(2));
  } catch {}
  change({ loud });
}

// ---------------------------------------------------------------- what is on

let late: ReturnType<typeof setTimeout> | undefined;

/** Somebody here wants something of it. */
export function ask(what: MusicAsk) {
  refuse(null);
  if (what.do === "put") change({ about: what.sleeve });
  // (what is heard here is two seconds old: the room is told which song it is that is not wanted)
  askMusic((what.do === "skip" || what.do === "back") && state.on ? { do: what.do, sleeve: state.on.sleeve.id, n: state.on.n } : what);
}
let soon: ReturnType<typeof setTimeout> | undefined;
/** A refusal is about what somebody has just done. After a while it only stands in the way. */
function refuse(no: Trouble | null) {
  clearTimeout(soon);
  if (no) soon = setTimeout(() => refuse(null), 10_000);
  if (no !== state.no) change({ no });
}

function said(m: MusicNow) {
  play(m);
  if (m.no) refuse(m.no);
  if (m.of !== state.of || !!m.blends !== state.blends || !!m.ends !== state.ends) change({ of: m.of, blends: !!m.blends, ends: !!m.ends });
  clearTimeout(late);
  const was = state.on;
  // The next song has begun in Music. In the room the last one is still to be heard for two seconds, and so it is still on.
  const wait = m.on && was && m.on.needle === "down" && was.needle === "down" && (m.on.n !== was.n || m.on.sleeve.id !== was.sleeve.id) ? m.on.began + BEHIND - roomNow() : 0;
  if (wait > 0 && wait < BEHIND * 1.5) {
    late = setTimeout(() => shown(m), wait);
    if (m.trouble !== state.trouble) change({ trouble: m.trouble });
  } else shown(m);
}
function shown(m: MusicNow) {
  const was = state.on;
  change({ on: m.on, trouble: m.trouble });
  spin(!!m.on && (m.on.needle === "down" || m.on.needle === "coming"));
  if (coverOf(was) !== coverOf(m.on)) void fetchCover(m.on);
  deckChanged();
}

// ---------------------------------------------------------------- for whoever draws the record player

const still = matchMedia("(prefers-reduced-motion: reduce)");
/** 33⅓ times a minute, in radians a millisecond, and about how long it takes to get there and to come to rest */
const FULL = ((100 / 3) * 2 * Math.PI) / 60_000;
const HEAVY = 450;

let turn = { angle: 0, speed: 0, to: 0, at: 0 };
function platter(t: number) {
  const dt = Math.max(0, t - turn.at);
  const k = Math.exp(-dt / HEAVY);
  return { angle: turn.angle + turn.to * dt + (turn.speed - turn.to) * HEAVY * (1 - k), speed: turn.to + (turn.speed - turn.to) * k };
}
function spin(on: boolean) {
  const to = on ? FULL : 0;
  if (to === turn.to) return;
  const t = performance.now();
  const p = platter(t);
  turn = { angle: p.angle % (2 * Math.PI), speed: p.speed, to, at: t };
}

let cover: HTMLImageElement | null = null;
let coverId = "";
const coverOf = (on: OnPlayer | null) => (on ? coverUrl(on.sleeve.id, true) : "");
export const coverUrl = (id: string, big = false) => `/api/music/cover/${encodeURIComponent(id)}${big ? "?big" : ""}`;

async function fetchCover(on: OnPlayer | null, tries = 0) {
  cover = null;
  coverId = "";
  const url = coverOf(on);
  if (!url) return;
  const img = new Image();
  img.src = url;
  try {
    await img.decode();
  } catch {
    // it has none, or it could not be had just then: that is tried a few times more, as the crate does
    if (tries < 4) setTimeout(() => !cover && coverOf(state.on) === url && void fetchCover(state.on, tries + 1), 3000 * 2 ** tries);
    return;
  }
  if (coverOf(state.on) !== url) return;
  cover = img;
  coverId = url;
  deckChanged();
}

function deck(t: number): Deck {
  const { on } = state;
  const p = still.matches ? { angle: 0, speed: 0 } : platter(t);
  const down = on && (on.needle === "down" || on.needle === "coming");
  return {
    turning: p.speed > FULL * 0.01,
    angle: p.angle,
    arm: down ? across(on, roomNow(t)) : null,
    cover,
    coverId,
    says: on ? [on.song.name, on.song.by].filter(Boolean).join(", ") : "",
  };
}

// ---------------------------------------------------------------- lower while somebody talks

const SPEAKING = 0.02;
const LISTEN_EVERY = 160;
/** a breath between two sentences is not the end of the talking */
const HOLD = 1400;
/** by about ten decibels: it is still there, and nobody has to raise their voice */
const LOW = 0.32;
let spokeAt = -Infinity;

async function mindTheTalk() {
  const s = get();
  const talking = state.on?.needle === "down" && (s.mic || Object.values(s.peers).some((p) => p.mic));
  if (!talking) return setAside(1);
  const v = await voices();
  const now = performance.now();
  if (Math.max(s.mic ? v.mine : 0, v.theirs) > SPEAKING) spokeAt = now;
  setAside(now - spokeAt < HOLD ? LOW : 1);
}

/** How far into the song it is, in seconds, as it is heard here. */
export const into = (on: OnPlayer) => heardAt(on, roomNow());

let begun = false;
export function startMusic() {
  if (begun) return;
  begun = true;
  setLoud(state.loud);
  whenBlocked((blocked) => change({ blocked }));
  onMusic(said);
  playDeck(deck);
  setInterval(() => void mindTheTalk(), LISTEN_EVERY);
  (window as any).__music = () => ({ ...state, at: state.on && into(state.on), player: playerReport(), deck: { ...deck(performance.now()), cover: !!cover } });
  (window as any).__askMusic = askMusic;
}

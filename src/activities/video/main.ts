// Watching a YouTube video together: one shared position, and either person can play, pause or skip.
//
// The rule that keeps two players from fighting: a player only announces what a *person* did
// (pressed play or pause, or jumped to another moment). Anything it does to catch up is silent.
import { expectedPos, parseYouTube, type Playback } from "../../shared/youtube";
import { joinRoom } from "../kit";

type Shared = Playback & { by?: string; v?: number; mid?: string };
declare const YT: any;

const PLAYING = 1;
const PAUSED = 2;
const BUFFERING = 3;
const ENDED = 0;
const CUED = 5;
const UNSTARTED = -1;

const room = await joinRoom<Shared>();
const $ = (id: string) => document.getElementById(id)!;

let player: any = null;
let ready = false;
let creating = false;
let creatingId: string | null = null;
let loaded: string | null = null;
let autoMuted = false; // muted-autoplay fallback was initiated for the current playback
let reached = false; // this player has really played since it was last told what to do
let settleUntil = 0; // until then, the player is still catching up with something it was asked to do
let pendingCmd: null | "play" | "pause" = null; // programmatic command awaiting player state confirmation
let suppressPlayUntil = 0; // brief window after programmatic pauseVideo() to ignore stale PLAYING callbacks
let last = { pos: 0, t: 0 };
let lastCatchUp = 0;
let stallAt: number | null = null; // when this player started waiting for the network
let lastStall = { ms: 0, at: 0 };
let lastWait = 0;
let inStep = false; // this player has been playing along with the other since the video was loaded
let pauseTimer: ReturnType<typeof setTimeout> | undefined;
let autoplayTimer: ReturnType<typeof setTimeout> | undefined;
let tickTimer: ReturnType<typeof setInterval> | undefined;
let appliedKey = "";
let playbackGen = 0;

const shared = (): Shared => {
  const s = room.state;
  return { videoId: s.videoId ?? null, playing: !!s.playing, pos: Number(s.pos) || 0, at: Number(s.at) || room.now() };
};
const target = () => expectedPos(shared(), room.now());
const rebase = () => (last = { pos: player?.getCurrentTime?.() ?? 0, t: performance.now() });
const settle = (ms = 1800) => (settleUntil = performance.now() + ms);
const going = () => {
  const ps = player?.getPlayerState?.();
  return ps === PLAYING || ps === BUFFERING;
};
const matchesSharedVideo = (s: Shared) => {
  if (!s.videoId || loaded !== s.videoId) return false;
  const actualId = player?.getVideoData?.()?.video_id;
  return !actualId || actualId === s.videoId;
};

function newMid(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return "v" + Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function announce(playing: boolean, pos = player.getCurrentTime()) {
  const s = shared();
  if (!matchesSharedVideo(s)) return;
  const curV = typeof room.state.v === "number" ? room.state.v : null;
  const curMid = typeof room.state.mid === "string" && room.state.mid.length > 0 ? room.state.mid : null;
  room.set(
    { playing, pos: Math.max(0, pos), at: room.now(), by: room.me, mid: newMid(), v: (curV ?? 0) + 1 },
    { expected: { videoId: s.videoId, mid: curMid as any, v: curV as any } },
  );
}

const api = new Promise<void>((done) => {
  if ((window as any).YT?.Player) return done();
  (window as any).onYouTubeIframeAPIReady = () => done();
  const load = (tries: number) => {
    const s = document.createElement("script");
    s.src = "https://www.youtube.com/iframe_api";
    s.onerror = () => {
      s.remove();
      if (tries > 0) setTimeout(() => load(tries - 1), 1500);
      else message("YouTube can't be reached right now.");
    };
    document.head.append(s);
  };
  load(1);
});

function message(text: string | null, link?: string) {
  const el = $("message");
  el.hidden = !text;
  $("message-text").textContent = text ?? "";
  const a = $("message-link") as HTMLAnchorElement;
  a.hidden = !link;
  if (link) a.href = link;
}

function prompt(kind: "sound" | "join" | null) {
  $("sound").hidden = kind !== "sound";
  $("join").hidden = kind !== "join";
}

/** If the browser refuses to start sound without a touch on this device, start silently and offer the sound. */
function watchAutoplay() {
  const gen = playbackGen;
  clearTimeout(autoplayTimer);
  autoplayTimer = setTimeout(() => {
    if (gen !== playbackGen || !shared().playing || going()) return;
    autoMuted = true;
    player.mute();
    player.playVideo();
    settle(3000);
    autoplayTimer = setTimeout(() => {
      if (gen !== playbackGen || !shared().playing) return;
      if (going()) {
        player.seekTo(target(), true);
        prompt("sound");
      } else {
        autoMuted = false;
        player.unMute();
        prompt("join");
      }
    }, 1800);
  }, 2200);
}

function apply() {
  const s = shared();
  $("empty").hidden = !!s.videoId;
  if (!s.videoId) return;
  if (!player) {
    if (!creating) {
      creating = true;
      creatingId = s.videoId;
      void api.then(() => {
        const initId = shared().videoId ?? creatingId;
        creatingId = initId;
        player = new YT.Player("player", {
          host: "https://www.youtube-nocookie.com",
          width: "100%",
          height: "100%",
          videoId: initId,
          playerVars: { playsinline: 1, rel: 0, enablejsapi: 1, origin: location.origin, start: Math.floor(target()) },
          events: { onReady, onStateChange, onError },
        });
      });
    }
    return;
  }
  if (!ready) return;
  const key = `${s.videoId}|${room.state.mid ?? ""}|${s.playing ? 1 : 0}|${s.pos}|${s.at}|${room.state.v ?? 0}`;
  if (key === appliedKey) return;
  appliedKey = key;
  // Every authoritative transition increments playbackGen and cancels stale transition timers
  playbackGen += 1;
  clearTimeout(pauseTimer);
  clearTimeout(autoplayTimer);
  const t = target();
  if (loaded !== s.videoId) {
    settle();
    loaded = s.videoId;
    autoMuted = false;
    reached = false;
    inStep = false;
    message(null);
    prompt(null);
    room.title(null);
    if (s.playing) {
      pendingCmd = "play";
      suppressPlayUntil = 0;
      player.loadVideoById({ videoId: s.videoId, startSeconds: t });
      watchAutoplay();
    } else {
      pendingCmd = null;
      suppressPlayUntil = 0;
      player.cueVideoById({ videoId: s.videoId, startSeconds: t });
    }
    rebase();
    return;
  }
  const ps = player.getPlayerState();
  const cur = player.getCurrentTime?.() ?? 0;
  const off = Math.abs(cur - t) > 1.2;
  // Only a player that has been told to do something needs time to settle. When this is our own play, pause or skip
  // coming back, there is nothing to wait for, and the next thing the person does must count at once.
  let told = false;
  const tell = (what: () => void) => {
    told = true;
    settle();
    what();
  };
  if (s.playing) {
    suppressPlayUntil = 0;
    if (off) tell(() => player.seekTo(t, true));
    if (ps !== PLAYING && ps !== BUFFERING) {
      pendingCmd = "play";
      tell(() => player.playVideo());
      watchAutoplay();
    } else {
      pendingCmd = null;
    }
  } else {
    prompt(null);
    clearTimeout(autoplayTimer);
    if (ps === PLAYING || ps === BUFFERING || pendingCmd === "play") {
      pendingCmd = "pause";
      suppressPlayUntil = performance.now() + 1000;
      tell(() => player.pauseVideo());
    } else {
      pendingCmd = null;
    }
    if (off) {
      // seeking a video that has not started would start it, so set it up again at the right moment instead
      if (ps === CUED || ps === UNSTARTED) tell(() => player.cueVideoById({ videoId: s.videoId, startSeconds: t }));
      else tell(() => player.seekTo(t, true));
    }
  }
  if (told) rebase();
}

function onReady() {
  ready = true;
  (window as any).__player = player; // for looking at from the console, and for tests
  loaded = creatingId;
  appliedKey = "";
  rebase();
  apply();
  if (!tickTimer) tickTimer = setInterval(tick, 500);
}

function onStateChange(e: { data: number }) {
  const s = shared();
  if (!matchesSharedVideo(s)) return;
  const gen = playbackGen;
  if (e.data === PLAYING) {
    const firstPlay = !reached;
    reached = true;
    clearTimeout(pauseTimer);
    clearTimeout(autoplayTimer);
    if (autoMuted && player.isMuted?.()) prompt("sound");
    else if ($("join").hidden === false) prompt(null);
    const title = player.getVideoData?.()?.title;
    if (title) room.title(title);
    if (s.playing) {
      if (pendingCmd === "play") pendingCmd = null;
      // If initial buffering delayed our first PLAYING frame, snap straight to the live shared position.
      if (firstPlay && Math.abs(target() - (player.getCurrentTime?.() ?? 0)) > 1.2) {
        settle();
        player.seekTo(target(), true);
        rebase();
      }
    } else if (pendingCmd === "pause" || performance.now() < suppressPlayUntil) {
      // Reconcile a delayed PLAYING event that raced an authoritative pause: keep it paused without announcing.
      player.pauseVideo();
    } else if (player.getPlayerState?.() === PLAYING) {
      announce(true);
    }
  } else if (e.data === PAUSED) {
    if (!s.playing) {
      // Programmatic pause settled; immediately allow subsequent user-initiated play without delay.
      if (pendingCmd === "pause") pendingCmd = null;
      suppressPlayUntil = 0;
      return;
    }
    if (pendingCmd === "play") pendingCmd = null;
    if (!reached) return;
    // a pause that lasts is a person pausing; a blink while skipping is not
    clearTimeout(pauseTimer);
    pauseTimer = setTimeout(() => {
      if (gen === playbackGen && shared().playing && matchesSharedVideo(shared()) && player.getPlayerState() === PAUSED) announce(false);
    }, 350);
  } else if (e.data === ENDED) {
    pendingCmd = null;
    suppressPlayUntil = 0;
    if (s.playing) announce(false, player.getDuration?.() ?? player.getCurrentTime());
  }
}

function onError(e: { data: number }) {
  const id = shared().videoId;
  const link = `https://www.youtube.com/watch?v=${id}`;
  if (e.data === 101 || e.data === 150) message("This video doesn't allow being played outside YouTube.", link);
  else if (e.data === 100) message("This video is private or has been removed.");
  else message("This video couldn't be played here.", link);
}

/**
 * Twice a second: notice a skip made by hand, and keep this player with the other one.
 * If this player falls behind because its connection stalled, it asks the other to come back to it
 * ("wait for me") rather than racing ahead through video it has not loaded.
 */
function tick() {
  const s = shared();
  if (!ready || !s.videoId || loaded !== s.videoId || !player.getCurrentTime) return;
  const now = performance.now();
  const cur = player.getCurrentTime();
  const ps = player.getPlayerState();

  if (ps === BUFFERING) stallAt ??= now;
  else if (stallAt !== null) {
    lastStall = { ms: now - stallAt, at: now };
    stallAt = null;
  }

  if (now < settleUntil) {
    last = { pos: cur, t: now }; // we moved it ourselves: start measuring afresh
    // it has arrived where it was sent, so whatever moves it next is a person
    if (Math.abs(cur - target()) < 1.2 && (s.playing ? ps === PLAYING : ps === PAUSED || ps === CUED)) settleUntil = 0;
    return;
  }
  if (ps === BUFFERING) {
    if (Math.abs(cur - last.pos) > 1.5) {
      announce(s.playing, cur); // someone skipped here, and it is still loading
      last = { pos: cur, t: now };
    } else last.t = now; // waiting for the network is not progress
    return;
  }
  const moved = cur - last.pos;
  const should = ps === PLAYING ? ((now - last.t) / 1000) * (player.getPlaybackRate?.() ?? 1) : 0;
  if (Math.abs(moved - should) > 1.5) {
    announce(ps === PLAYING ? true : ps === PAUSED ? false : s.playing, cur); // someone skipped here
  } else if (s.playing && ps === PLAYING) {
    const behind = target() - cur;
    if (Math.abs(behind) <= 2) inStep = true;
    else {
      const stalled = behind > 0 && inStep && lastStall.ms > 2500 && now - lastStall.at < 3000;
      if (stalled && now - lastWait > 10000) {
        lastWait = now;
        announce(true, cur); // wait for me
      } else if (now - lastCatchUp > 4000) {
        lastCatchUp = now;
        settle();
        player.seekTo(target(), true);
      }
    }
  }
  last = { pos: cur, t: now };
}

$("sound").addEventListener("click", () => {
  autoMuted = false;
  player.unMute();
  player.setVolume(100);
  prompt(null);
});
$("join").addEventListener("click", () => {
  settle();
  player.seekTo(target(), true);
  player.playVideo();
  prompt(null);
});
$("link-form").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("link") as HTMLInputElement;
  const link = parseYouTube(input.value);
  $("bad").hidden = !!link;
  if (link) {
    const curV = typeof room.state.v === "number" ? room.state.v : null;
    const curMid = typeof room.state.mid === "string" && room.state.mid.length > 0 ? room.state.mid : null;
    const curVideoId = typeof room.state.videoId === "string" ? room.state.videoId : null;
    room.set(
      { videoId: link.id, mid: newMid(), v: 1, playing: false, pos: link.start, at: room.now(), by: room.me },
      { expected: { videoId: curVideoId as any, mid: curMid as any, v: curV as any } },
    );
  }
});

room.onChange(apply);

// The call: camera, microphone and a shared window, sent straight between the two people's devices.
// A connection is made quietly when the two of them meet in the room, so that a camera comes on at once. Nothing is
// sent until someone turns something on, and a connection nobody uses is let go after a few minutes, because a laptop
// that is left open in the room would never go to sleep while one is held.
import { cameLater, cameraOn, deviceGone } from "./came-on";
import { get, onAir, onPeers, onQuarantine, onRtc, presence, sendRtc, set, subscribe, toast, type Picks, type State } from "./store";

interface SessionToken {
  alive: boolean;
  highestOfferNeg: number;
}

/**
 * Every connection is made with these four lines, always in this order, and that is how they are told apart. They are
 * there from the start, so turning a camera on or showing a window only puts something on a line that is already open.
 */
const VOICE = 0;
const FACE = 1;
const WINDOW = 2;
const SOUND = 3; // what can be heard in the window
const LINES = ["audio", "video", "video", "audio"] as const;

interface Link {
  pc: RTCPeerConnection;
  /** what comes from them: their face and voice, and their window with its sound (kept in step by being one stream) */
  face: MediaStream;
  window: MediaStream;
  senders: RTCRtpSender[]; // one for each line
  carried: (MediaStreamTrack | null)[]; // what was last put on each line
  pending: RTCIceCandidateInit[];
  ready: boolean; // remote description is in place for the current negotiation
  negDone: boolean; // current negotiation generation completed offer/answer exchange
  restarted: boolean; // already attempted an in-place ICE restart for the current drop
  negId: number; // negotiation generation tag to discard stale SDP/ICE
  disconnectTimer?: ReturnType<typeof setTimeout>; // grace timer for transient disconnected/failed states
  recoveryDeadline?: ReturnType<typeof setTimeout>; // independent deadline for negotiation or transport recovery
}

const links = new Map<string, Link>();
const queues = new Map<string, Promise<void>>();
// Disposable per-session tokens: deleted cleanly on teardown so departed sessions never accumulate in memory.
const sessions = new Map<string, SessionToken>();
const nudgeTimers = new Map<string, ReturnType<typeof setTimeout>>();
// Bounded early/future ICE candidates keyed by session (cleaned up on teardown and bounded per generation)
const earlyCandidates = new Map<string, { negId: number; list: RTCIceCandidateInit[]; at: number }>();

let negSeq = 0;
let camTrack: MediaStreamTrack | null = null;
let micTrack: MediaStreamTrack | null = null;
let hush: { track: MediaStreamTrack | null; over: () => void } | null = null;
let camWant = false;
let micWant = false;
let camGen = 0;
let micGen = 0;
let camPending = false;
let micPending = false;
let windowPicture: MediaStreamTrack | null = null;
let windowSound: MediaStreamTrack | null = null;
let windowIsFilm = false;

/** How long a connection is kept with nothing on it. (`?keep=5` in the address makes it five seconds, for checking.) */
const KEEP = (Number(new URLSearchParams(location.search).get("keep")) || 240) * 1000;
/** When each connection last had something to carry, or its other end walked in. */
const usedAt = new Map<string, number>();
const inUse = new Set<string>();
let idleTimer: ReturnType<typeof setTimeout> | undefined;

/** Somebody has a camera, a microphone or a window on, here or on that device. */
function busy(session: string): boolean {
  const s = get();
  const p = s.peers[session];
  return !!p && (s.cam || s.mic || s.camPending || s.micPending || !!s.showId || p.cam || p.mic || !!p.show);
}

/** Is a connection to that device worth having right now? */
function wanted(session: string): boolean {
  if (!get().peers[session]) return false;
  const now = busy(session);
  // (when the last thing on it has just gone off, the few minutes begin then, however long it had been on)
  if (now || inUse.has(session)) usedAt.set(session, Date.now());
  if (now) inUse.add(session);
  else inUse.delete(session);
  return Date.now() - (usedAt.get(session) ?? 0) < KEEP;
}

/** For checking the relay: `?relay` in the address forces every call through it, as does server `relayOnly`. */
const urlRelayOnly = new URLSearchParams(location.search).has("relay");
const isRelayOnly = () => urlRelayOnly || !!get().relayOnly;
const icePolicy = (): RTCIceTransportPolicy => (isRelayOnly() ? "relay" : "all");

/** The device with the larger session id starts; the other answers. No collisions to untangle. */
const iStart = (session: string) => (get().session ?? "") > session;

function getToken(session: string): SessionToken {
  let tok = sessions.get(session);
  if (!tok || !tok.alive) {
    tok = { alive: true, highestOfferNeg: 0 };
    sessions.set(session, tok);
  }
  return tok;
}

function enqueue(session: string, fn: (tok: SessionToken) => Promise<void>, tok = getToken(session)) {
  const prev = queues.get(session) ?? Promise.resolve();
  const next = prev
    .then(() => {
      if (!tok.alive || sessions.get(session) !== tok) return;
      return fn(tok);
    })
    .catch(() => {})
    .finally(() => {
      if (queues.get(session) === next) queues.delete(session);
    });
  queues.set(session, next);
}

function clearNudge(session: string) {
  const t = nudgeTimers.get(session);
  if (t) {
    clearTimeout(t);
    nudgeTimers.delete(session);
  }
}

function publish(session: string, link: Link | null) {
  const remote = { ...get().remote };
  const shows = { ...get().shows };
  if (link) {
    remote[session] = link.face;
    shows[session] = link.window;
  } else {
    delete remote[session];
    delete shows[session];
  }
  set({ remote, shows });
}

/** Drop a peer connection inside an active session without invalidating the session's token. */
function drop(session: string) {
  clearNudge(session);
  const link = links.get(session);
  if (!link) return;
  clearTimeout(link.disconnectTimer);
  clearTimeout(link.recoveryDeadline);
  link.pc.onconnectionstatechange = null;
  link.pc.onicecandidate = null;
  link.pc.ontrack = null;
  try {
    link.pc.close();
  } catch {}
  links.delete(session);
  publish(session, null);
}

/** Terminal teardown for a peer (socket drop, peer left, pagehide): invalidates token and removes all map entries. */
function teardownSession(session: string) {
  const tok = sessions.get(session);
  if (tok) tok.alive = false;
  sessions.delete(session);
  queues.delete(session);
  earlyCandidates.delete(session);
  drop(session);
}

/** Let go of a connection nobody is using, and say so, or the other end would take it for a broken line and rebuild it. */
function rest(session: string) {
  sendRtc(session, { bye: true });
  usedAt.set(session, 0);
  teardownSession(session);
}

/** Bounded retry loop when the answerer requests a rebuild so a lost signal never strands it without a link or timer. */
function requestRebuildWithRetry(session: string, tok: SessionToken, attempt = 0) {
  clearNudge(session);
  if (!tok.alive || sessions.get(session) !== tok || links.has(session) || !wanted(session)) return;
  sendRtc(session, { restart: true, rebuild: true });
  if (attempt >= 3) return;
  nudgeTimers.set(
    session,
    setTimeout(() => {
      nudgeTimers.delete(session);
      requestRebuildWithRetry(session, tok, attempt + 1);
    }, 3000),
  );
}

/** Detach immediately from any stalled negotiation promise chain and rebuild a fresh connection. */
function forceReset(session: string) {
  const old = sessions.get(session);
  const prevHighest = old?.highestOfferNeg ?? 0;
  if (old) old.alive = false;
  const fresh: SessionToken = { alive: true, highestOfferNeg: prevHighest };
  sessions.set(session, fresh);
  queues.delete(session);
  earlyCandidates.delete(session);
  drop(session);
  if (!wanted(session)) {
    fresh.alive = false;
    sessions.delete(session);
    return;
  }
  if (iStart(session)) enqueue(session, (t) => start(session, t), fresh);
  else requestRebuildWithRetry(session, fresh, 0);
}

function armRecoveryDeadline(session: string, link: Link, ms: number, requireNegDone = false) {
  clearTimeout(link.recoveryDeadline);
  const expectNeg = link.negId;
  link.recoveryDeadline = setTimeout(() => {
    if (links.get(session) !== link || !get().peers[session]) return;
    if (!requireNegDone && link.pc.connectionState === "connected" && link.negDone) return;
    if (requireNegDone && link.negId === expectNeg && link.negDone && link.pc.connectionState === "connected") return;
    forceReset(session);
  }, ms);
}

/** How much each line may use, and what to give up first when the line is narrow. */
function tune(sender: RTCRtpSender, line: number) {
  if (!sender.track) return;
  // a face must keep moving; a page of text must stay sharp; a film gets room for both
  const [most, keep] =
    line === FACE
      ? [1_800_000, "maintain-framerate"]
      : line === SOUND
        ? [128_000, null]
        : windowIsFilm
          ? [6_000_000, "maintain-framerate"]
          : [2_500_000, "maintain-resolution"];
  try {
    const params = sender.getParameters();
    if (!params.encodings?.length) params.encodings = [{}];
    params.encodings[0]!.maxBitrate = most as number;
    if (keep) (params as any).degradationPreference = keep;
    void sender.setParameters(params).catch(() => {});
  } catch {}
}

function carry(session: string, link: Link, tok = sessions.get(session)) {
  const current = () => tok?.alive && sessions.get(session) === tok && links.get(session) === link;
  const onReplaceError = () => {
    if (!current() || !get().peers[session]) return;
    // Sender failure requires a detached full peer-connection rebuild.
    forceReset(session);
  };
  [micTrack ?? hush?.track ?? null, camTrack, windowPicture, windowSound].forEach((track, line) => {
    const sender = link.senders[line];
    if (!sender || link.carried[line] === track) return;
    link.carried[line] = track;
    void sender
      .replaceTrack(track)
      .then(() => {
        if (track && line !== VOICE && current()) tune(sender, line);
      })
      .catch(onReplaceError);
  });
}

const carryAll = () => {
  for (const [session, link] of links) carry(session, link);
};

/** Put a window on every connection, or take it off. */
export function carryWindow(picture: MediaStreamTrack | null, sound: MediaStreamTrack | null) {
  windowPicture = picture;
  windowSound = sound;
  carryAll();
}

/** Text or film: the same window, sent differently. */
export function carryAsFilm(film: boolean) {
  windowIsFilm = film;
  if (windowPicture) {
    try {
      windowPicture.contentHint = film ? "motion" : "text";
    } catch {}
  }
  for (const link of links.values()) if (link.senders[WINDOW]) tune(link.senders[WINDOW], WINDOW);
}

/**
 * What to try first on each line. Sent twice over (red), a voice survives a bad line far better, for 30 kbit/s more.
 * For a window, the newer ways of packing pictures keep text sharp for a fraction of the size. Whatever a browser
 * does not know is passed over, and everything else stays available behind these.
 */
const FIRST: Record<number, string[]> = {
  [VOICE]: ["audio/red", "audio/opus"],
  [WINDOW]: ["video/av1", "video/vp9", "video/h264", "video/vp8"],
};
function prefer(t: RTCRtpTransceiver, line: number) {
  const first = FIRST[line];
  if (!first) return;
  try {
    const all = RTCRtpReceiver.getCapabilities(LINES[line]!)?.codecs ?? [];
    const rank = (c: { mimeType: string }) => {
      const i = first.indexOf(c.mimeType.toLowerCase());
      return i < 0 ? first.length : i;
    };
    if (all.length) t.setCodecPreferences([...all].sort((a, b) => rank(a) - rank(b)));
  } catch {}
}

/** The window's sound is music and film, so it is asked for in stereo. Browsers have no other way to ask than this. */
function stereo(sdp = ""): string {
  const parts = sdp.split(/(?=^m=)/m); // the first part is about the whole connection
  const part = parts[SOUND + 1];
  const opus = part?.match(/^a=rtpmap:(\d+) opus\//im)?.[1];
  if (part && opus && !/stereo=1/.test(part)) parts[SOUND + 1] = part.replace(new RegExp(`^(a=fmtp:${opus} [^\\r\\n]*)`, "m"), "$1;stereo=1;sprop-stereo=1");
  return parts.join("");
}
async function settle(pc: RTCPeerConnection, d: RTCSessionDescriptionInit) {
  try {
    await pc.setLocalDescription({ type: d.type, sdp: stereo(d.sdp) });
  } catch {
    await pc.setLocalDescription(d);
  }
}

/** How long the two devices may look for a way to each other before it is said that there is none yet. */
const LOOKING = 15_000;
/** One that there was a way to has most likely been shut, and it takes the room up to 45 seconds to know that it is gone. */
const SHUT = 50_000;
const reached = new Set<string>();
let looking: ReturnType<typeof setTimeout> | undefined;
/**
 * A camera or a microphone is on, and there is no line to any of their devices. The rest of the room goes through the
 * server and works, so without a word each of them would think that the other's camera is off.
 */
function wayThrough() {
  const s = get();
  const theirs = Object.values(s.peers).filter((p) => p.user !== s.me && busy(p.session));
  if (theirs.length && !theirs.some((p) => links.get(p.session)?.pc.connectionState === "connected")) {
    looking ??= setTimeout(() => set({ noWay: true }), theirs.some((p) => reached.has(p.session)) ? SHUT : LOOKING);
    return;
  }
  clearTimeout(looking);
  looking = undefined;
  if (s.noWay) set({ noWay: false });
}

function make(session: string, negId: number): Link {
  drop(session);
  // (one way for all four lines from the beginning: looking for one each takes the relay four times the room, for nothing)
  const pc = new RTCPeerConnection({ iceServers: get().ice, iceTransportPolicy: icePolicy(), bundlePolicy: "max-bundle" });
  const link: Link = { pc, face: new MediaStream(), window: new MediaStream(), senders: [], carried: [null, null, null, null], pending: [], ready: false, negDone: false, restarted: false, negId };
  links.set(session, link);
  armRecoveryDeadline(session, link, 10000, true);

  pc.onicecandidate = (e) => {
    if (links.get(session) !== link) return;
    if (e.candidate) sendRtc(session, { candidate: e.candidate.toJSON(), negId: link.negId });
  };
  pc.ontrack = (e) => {
    if (links.get(session) !== link) return;
    const into = pc.getTransceivers().indexOf(e.transceiver) < WINDOW ? link.face : link.window;
    if (!into.getTracks().includes(e.track)) into.addTrack(e.track);
    publish(session, link);
  };
  pc.onconnectionstatechange = () => {
    if (links.get(session) !== link) return;
    clearTimeout(link.disconnectTimer);
    wayThrough();
    const s = pc.connectionState;
    if (s === "connected") {
      reached.add(session);
      if (link.negDone) {
        clearTimeout(link.recoveryDeadline);
        link.recoveryDeadline = undefined;
      }
      link.restarted = false;
      return;
    }
    if (s === "connecting" && !link.recoveryDeadline) {
      armRecoveryDeadline(session, link, 8000);
      return;
    }
    if (s === "failed" || s === "disconnected") {
      // nobody was using it: there is nothing to mend, and the next camera makes a new one
      if (!busy(session)) return rest(session);
      if (!link.recoveryDeadline) armRecoveryDeadline(session, link, s === "failed" ? 6000 : 10000);
      link.disconnectTimer = setTimeout(
        () => {
          if (links.get(session) !== link || !get().peers[session]) return;
          if (pc.connectionState === "connected" && link.negDone) return;
          if (iStart(session)) enqueue(session, (t) => recover(session, t));
          else {
            armRecoveryDeadline(session, link, 6000);
            sendRtc(session, { restart: true });
          }
        },
        s === "failed" ? 500 : 4500,
      );
    }
  };
  return link;
}

const stillCurrent = (session: string, tok: SessionToken, link: Link) => tok.alive && sessions.get(session) === tok && links.get(session) === link;

async function recover(session: string, tok: SessionToken) {
  if (!tok.alive || sessions.get(session) !== tok || !get().peers[session] || !iStart(session)) return;
  const link = links.get(session);
  if (link && !link.restarted && link.pc.signalingState === "stable") {
    link.restarted = true;
    const nextNeg = ++negSeq;
    link.negId = nextNeg;
    link.ready = false;
    link.negDone = false;
    link.pending.length = 0;
    // Arm negotiation deadline BEFORE the first await so a hung createOffer() is always recovered.
    armRecoveryDeadline(session, link, 5000, true);
    try {
      try {
        link.pc.setConfiguration({ iceServers: get().ice, iceTransportPolicy: icePolicy() });
      } catch {}
      const offer = await link.pc.createOffer({ iceRestart: true });
      if (!stillCurrent(session, tok, link)) return;
      await settle(link.pc, offer);
      if (!stillCurrent(session, tok, link)) return;
      sendRtc(session, { sdp: link.pc.localDescription, iceRestart: true, negId: nextNeg });
      return;
    } catch {
      if (!stillCurrent(session, tok, link)) return;
    }
  }
  if (!tok.alive || sessions.get(session) !== tok) return;
  await start(session, tok);
}

async function start(session: string, tok: SessionToken) {
  if (!tok.alive || sessions.get(session) !== tok || !get().peers[session] || !iStart(session)) return;
  const negId = ++negSeq;
  const link = make(session, negId);
  const together = new MediaStream();
  LINES.forEach((kind, line) => {
    const t = link.pc.addTransceiver(kind, { direction: "sendrecv", ...(line >= WINDOW ? { streams: [together] } : {}) });
    prefer(t, line);
    link.senders[line] = t.sender;
  });
  carry(session, link, tok);
  try {
    const offer = await link.pc.createOffer();
    if (!stillCurrent(session, tok, link)) return;
    await settle(link.pc, offer);
    if (!stillCurrent(session, tok, link)) return;
    sendRtc(session, { sdp: link.pc.localDescription, negId });
  } catch (e) {
    if (!stillCurrent(session, tok, link)) return;
    console.warn("call offer hiccup", e);
    armRecoveryDeadline(session, link, 2000, true);
  }
}

async function handleSignal(from: string, data: any, tok: SessionToken) {
  if (!tok.alive || sessions.get(from) !== tok) return;
  let activeLink: Link | null = null;
  try {
    if (data?.restart) {
      usedAt.set(from, Date.now()); // they want the line, so it is not idle
      if (iStart(from) && get().peers[from]) await recover(from, tok);
      return;
    }
    if (data?.sdp?.type === "offer") {
      if (iStart(from)) return;
      const negId = typeof data.negId === "number" && Number.isSafeInteger(data.negId) && data.negId > 0 ? data.negId : 0;
      // Enforce strictly monotonic positive offer generations (offerer increments module-level negSeq across rebuilds).
      if (negId <= 0 || negId <= tok.highestOfferNeg) return;
      tok.highestOfferNeg = negId;
      usedAt.set(from, Date.now());
      clearNudge(from);
      const existing = links.get(from);
      const canRestartInPlace = !!(data.iceRestart && existing && existing.pc.signalingState === "stable");
      const link = canRestartInPlace ? existing! : make(from, negId);
      activeLink = link;
      if (canRestartInPlace) {
        link.negId = negId;
        link.ready = false;
        link.negDone = false;
        link.pending.length = 0;
        armRecoveryDeadline(from, link, 6000, true);
        try {
          link.pc.setConfiguration({ iceServers: get().ice, iceTransportPolicy: icePolicy() });
        } catch {}
      }
      await link.pc.setRemoteDescription(data.sdp);
      if (!stillCurrent(from, tok, link)) return;
      if (!canRestartInPlace) {
        const together = new MediaStream();
        // (a page from before windows could be shown offers only the first two lines)
        link.pc.getTransceivers().forEach((t, line) => {
          t.direction = "sendrecv";
          prefer(t, line);
          if (line >= WINDOW) t.sender.setStreams?.(together);
          link.senders[line] = t.sender;
        });
      }
      carry(from, link, tok);
      link.ready = true;
      const answer = await link.pc.createAnswer();
      if (!stillCurrent(from, tok, link)) return;
      await settle(link.pc, answer);
      if (!stillCurrent(from, tok, link)) return;
      link.negDone = true;
      if (link.pc.connectionState === "connected") {
        clearTimeout(link.recoveryDeadline);
        link.recoveryDeadline = undefined;
      }
      sendRtc(from, { sdp: link.pc.localDescription, negId });

      const early = earlyCandidates.get(from);
      if (early && early.negId === negId) {
        earlyCandidates.delete(from);
        for (const c of early.list) {
          if (!stillCurrent(from, tok, link)) return;
          await link.pc.addIceCandidate(c).catch(() => {});
        }
      }
      for (const c of link.pending.splice(0)) {
        if (!stillCurrent(from, tok, link)) return;
        await link.pc.addIceCandidate(c).catch(() => {});
      }
      return;
    }

    const negId = typeof data?.negId === "number" && Number.isSafeInteger(data.negId) ? data.negId : null;
    const link = links.get(from);
    if (!link) {
      if (data?.candidate && negId !== null) {
        const cur = earlyCandidates.get(from);
        if (!cur || negId > cur.negId) earlyCandidates.set(from, { negId, list: [data.candidate], at: Date.now() });
        else if (cur.negId === negId && cur.list.length < 64) cur.list.push(data.candidate);
      }
      return;
    }
    activeLink = link;
    // Buffer candidates belonging to a newer generation while an older link is still present; discard older ones.
    if (negId !== null && negId !== link.negId) {
      if (data?.candidate && negId > link.negId) {
        const cur = earlyCandidates.get(from);
        if (!cur || negId > cur.negId) earlyCandidates.set(from, { negId, list: [data.candidate], at: Date.now() });
        else if (cur.negId === negId && cur.list.length < 64) cur.list.push(data.candidate);
      }
      return;
    }

    if (data?.sdp?.type === "answer") {
      if (link.pc.signalingState !== "have-local-offer") return;
      await link.pc.setRemoteDescription(data.sdp);
      if (!stillCurrent(from, tok, link)) return;
      link.ready = true;
      link.negDone = true;
      if (link.pc.connectionState === "connected") {
        clearTimeout(link.recoveryDeadline);
        link.recoveryDeadline = undefined;
      }
      for (const c of link.pending.splice(0)) {
        if (!stillCurrent(from, tok, link)) return;
        await link.pc.addIceCandidate(c).catch(() => {});
      }
    } else if (data?.candidate) {
      if (link.ready) await link.pc.addIceCandidate(data.candidate).catch(() => {});
      else if (link.pending.length < 64) link.pending.push(data.candidate);
    }
  } catch (e) {
    if (activeLink && !stillCurrent(from, tok, activeLink)) return;
    if (!tok.alive || sessions.get(from) !== tok) return;
    console.warn("call set-up hiccup", e);
    if (data?.sdp?.type === "offer" && get().peers[from]) {
      drop(from);
      if (!iStart(from)) {
        clearNudge(from);
        nudgeTimers.set(
          from,
          setTimeout(() => {
            nudgeTimers.delete(from);
            requestRebuildWithRetry(from, tok, 0);
          }, 1500),
        );
      }
    }
  }
}

function allTrackedSessions(): Set<string> {
  return new Set([...links.keys(), ...queues.keys(), ...nudgeTimers.keys(), ...sessions.keys(), ...earlyCandidates.keys()]);
}

/** Keep one connection to each of the other person's devices while it is of use, and none to anyone who has left. */
function reconcile() {
  const s = get();
  clearTimeout(idleTimer);
  wayThrough();
  if (s.phase !== "in" || !s.me) {
    for (const session of allTrackedSessions()) teardownSession(session);
    return;
  }
  const theirs = Object.values(s.peers).filter((p) => p.user !== s.me);
  const there = new Set(theirs.map((p) => p.session));
  for (const session of allTrackedSessions()) if (!there.has(session)) teardownSession(session);
  for (const session of usedAt.keys()) if (!there.has(session)) (usedAt.delete(session), inUse.delete(session));
  let next = Infinity;
  for (const session of there) {
    // walking in counts as use: a camera often follows, and then it is there at once
    if (!usedAt.has(session)) usedAt.set(session, Date.now());
    if (!wanted(session)) {
      if (links.has(session)) rest(session);
      continue;
    }
    if (!busy(session)) next = Math.min(next, usedAt.get(session)! + KEEP - Date.now());
    if (links.has(session)) continue;
    if (iStart(session)) {
      enqueue(session, async (t) => {
        if (!links.has(session)) await start(session, t);
      });
    } else if (!nudgeTimers.has(session)) {
      nudgeTimers.set(
        session,
        setTimeout(() => {
          nudgeTimers.delete(session);
          if (!links.has(session) && wanted(session)) sendRtc(session, { restart: true });
        }, 4000),
      );
    }
  }
  if (next < Infinity) idleTimer = setTimeout(reconcile, next + 100);
}

/** Something is about to be sent: have the connections up by the time the camera has opened. */
export function wake() {
  reconcile();
  for (const p of Object.values(get().peers)) {
    if (p.user !== get().me && !links.has(p.session) && !iStart(p.session)) requestRebuildWithRetry(p.session, getToken(p.session));
  }
}

let heard = "";
/** What each device in the room said before. */
const before = new Map<string, { cam: boolean; mic: boolean; hand: boolean }>();
/** A camera, a microphone or a window went on or off, on any device in the room. (Pointers move all the time: those are passed over.) */
function heed() {
  const s = get();
  if (s.phase !== "in") return;
  let sum = `${busyHere(s)}`;
  for (const k in s.peers) {
    const p = s.peers[k]!;
    sum += `|${p.session}${+p.cam}${+p.mic}${+p.hand}${p.show ?? ""}`;
  }
  if (sum === heard) return;
  heard = sum;
  passItOn(s);
  reconcile();
}
const busyHere = (s: State) => s.cam || s.mic || s.camPending || s.micPending || !!s.showId;

/** One person, two devices: the one taken up last has the camera, the microphone and the sound, and the other lets go. */
function passItOn(s: State) {
  for (const session of before.keys()) if (!s.peers[session]) (before.delete(session), deviceGone(session));
  for (const p of Object.values(s.peers)) {
    const was = before.get(p.session);
    before.set(p.session, { cam: p.cam, mic: p.mic, hand: p.hand });
    if (p.cam && !was?.cam) cameraOn(p.session);
    if (p.user !== s.me) continue;
    if (p.cam && !was?.cam) void setCam(false);
    if (p.mic && !was?.mic) void setMic(false);
    if (p.hand && !was?.hand && get().hand) {
      set({ hand: false, shut: [] }); // (it speaks, so it is not shut)
      presence(onAir());
    }
  }
}

/** This device is being used: the sound comes here. */
function takenUp() {
  if (get().hand) return;
  set({ hand: true });
  presence(onAir());
  // My other device answers this by letting go. One that has not after a moment is a laptop that was shut: the room
  // may go on counting it in for a while, but nobody is hearing anything there.
  setTimeout(() => {
    const s = get();
    if (s.hand) set({ shut: Object.values(s.peers).filter((p) => p.user === s.me && p.hand).map((p) => p.session) });
  }, 3000);
}

/**
 * Which of a person's devices shows their face: the one whose camera came on last. A device lets go of its camera
 * when another takes over, but one that was shut in the middle cannot, and must not stand in the way.
 */
export function faceOf(s: State, user: string): string | null {
  let best: string | null = null;
  for (const k in s.peers) {
    const p = s.peers[k]!;
    if (p.user === user && p.cam && s.remote[p.session] && (!best || cameLater(p.session, best))) best = p.session;
  }
  return best;
}

/** Of one person's devices only one plays the sound, or they would hear everything twice: the one with the microphone on, or else the one taken up last. */
export function soundHere(s: State): boolean {
  let first = true;
  for (const k in s.peers) {
    const p = s.peers[k]!;
    if (p.user !== s.me || (p.hand && s.shut.includes(p.session))) continue;
    if (!s.mic && (p.mic || (p.hand && !s.hand))) return false;
    if (p.session > (s.session ?? "")) first = false;
  }
  return s.mic || s.hand || first;
}

/** Called synchronously inside a user tap/click so iOS/Safari unlocks remote audio playback, settling prompt state asynchronously. */
export function unlockAudio() {
  const attempts: Promise<boolean>[] = [];
  document.querySelectorAll<HTMLMediaElement>("audio[data-remote-audio], video[data-user], video[data-window]").forEach((el) => {
    // a window that was only allowed to play in silence
    const silent = el.dataset.silent === "yes";
    if (silent) {
      delete el.dataset.silent;
      el.muted = !soundHere(get());
    }
    if (el.srcObject && (el.paused || silent)) {
      attempts.push(
        el.play().then(
          () => true,
          (e) => e?.name !== "NotAllowedError",
        ),
      );
    }
  });
  if (!attempts.length) {
    if (get().needTap) set({ needTap: false });
    return;
  }
  void Promise.all(attempts).then((results) => {
    const anyBlocked = results.some((ok) => !ok);
    if (get().needTap !== anyBlocked) set({ needTap: anyBlocked });
  });
}

function teardownAll() {
  camGen += 1;
  micGen += 1;
  camWant = false;
  micWant = false;
  camPending = false;
  micPending = false;
  camTrack?.stop();
  micTrack?.stop();
  hush?.over();
  camTrack = null;
  micTrack = null;
  set({ cam: false, mic: false, camPending: false, micPending: false, camHeld: false, micHeld: false, rear: false, local: null, voice: null });
  presence(onAir());
  for (const session of allTrackedSessions()) teardownSession(session);
}

export function startCall() {
  onPeers(reconcile);
  subscribe(heed);
  onQuarantine(teardownAll);
  onRtc((from, _user, data) => {
    if (data?.bye) {
      // they have let go of a line nobody was using; if something has just been turned on here, it is wanted after all
      if (busy(from)) return forceReset(from);
      usedAt.set(from, 0);
      return teardownSession(from);
    }
    // Explicit rebuild bypasses any stalled peer queue immediately.
    if (data?.restart && data?.rebuild && iStart(from) && get().peers[from]) {
      usedAt.set(from, Date.now()); // their camera is opening: it is not on yet, but the line is wanted now
      forceReset(from);
      return;
    }
    enqueue(from, (t) => handleSignal(from, data, t));
  });
  window.addEventListener("pagehide", teardownAll);
  window.addEventListener("pageshow", (e) => {
    if (e.persisted) reconcile();
  });
  for (const touch of ["pointerdown", "keydown", "wheel"]) window.addEventListener(touch, takenUp, { capture: true, passive: true });
  navigator.mediaDevices?.addEventListener?.("devicechange", () => void devicesChanged());
  void findSpeaker();
}

function explain(e: any, what: string) {
  const name = e?.name ?? "";
  if (!isSecureContext) toast(`A browser only gives a page the ${what} when its address begins with https, and this one's does not.`);
  else if (name === "NotAllowedError" || name === "SecurityError") toast(`This browser is blocking the ${what}. Allow it for this page, then try again.`);
  else if (name === "NotFoundError" || name === "OverconstrainedError") toast(`No ${what} was found on this device.`);
  else if (name === "NotReadableError") toast(`The ${what} is being used by something else.`);
  else toast(`The ${what} couldn't be turned on.`);
}

// ---------------------------------------------------------------- the camera

/** Which way a phone's camera has been turned by its button. Until then, and after the camera goes off, it is the chosen camera or the one that sees your face. */
let facing: "user" | "environment" | null = null;

function cameraWish(): MediaTrackConstraints {
  const id = get().picks.cam;
  // a wish and not a demand: if the chosen camera is not plugged in, another one will do
  const which = id && !facing ? { deviceId: { ideal: id } } : { facingMode: facing ?? "user" };
  return { width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...which };
}

function takeCam(track: MediaStreamTrack) {
  camTrack = track;
  try {
    track.contentHint = "motion";
  } catch {}
  track.onended = () => {
    if (camTrack !== track) return;
    void setCam(false);
    // another camera is not opened unasked: it could be looking at anything
    toast("The camera was unplugged or switched off.");
  };
  const hold = (camHeld: boolean) => {
    if (camTrack !== track) return;
    set({ camHeld });
    presence(onAir());
  };
  track.onmute = () => hold(true);
  track.onunmute = () => hold(false);
  set({ cam: true, camPending: false, camHeld: false, rear: track.getSettings?.().facingMode === "environment", local: new MediaStream([track]) });
}

/** A track that is being put down has nothing more to say. */
function putDown(track: MediaStreamTrack | null) {
  if (!track) return;
  track.onended = track.onmute = track.onunmute = null;
  track.stop();
}

export async function setCam(on: boolean) {
  if (on && (camTrack || camPending)) return;
  if (!on && !camTrack && !camPending) return;
  camWant = on;
  const gen = ++camGen;
  if (on) {
    camPending = true;
    set({ camPending: true });
    wake();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: cameraWish() });
      if (gen !== camGen || !camWant) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      const track = stream.getVideoTracks()[0];
      if (!track) throw new Error("no camera");
      takeCam(track);
    } catch (e) {
      if (gen === camGen) {
        camWant = false;
        set({ camPending: false });
        explain(e, "camera");
      }
      return;
    } finally {
      if (gen === camGen) {
        camPending = false;
        set({ camPending: false });
      }
    }
  } else {
    camPending = false;
    facing = null;
    putDown(camTrack);
    camTrack = null;
    set({ cam: false, camPending: false, camHeld: false, rear: false, local: null });
  }
  carryAll();
  presence(onAir());
}

/** Change to another camera while this one is on. The connection stays as it is. */
async function changeCam(): Promise<void> {
  if (!camTrack) return;
  const gen = ++camGen;
  const before = camTrack.getSettings?.().deviceId;
  // most phones can only have one camera open at a time, so the first is closed before the next is opened
  putDown(camTrack);
  const open = async (video: MediaTrackConstraints) => (await navigator.mediaDevices.getUserMedia({ video })).getVideoTracks()[0]!;
  let track: MediaStreamTrack;
  try {
    track = await open(cameraWish()).catch((e) => (before ? open({ ...cameraWish(), facingMode: undefined, deviceId: { ideal: before } }) : Promise.reject(e)));
  } catch (e) {
    if (gen !== camGen) return;
    void setCam(false);
    return explain(e, "camera");
  }
  if (gen !== camGen || !camWant) return track.stop();
  takeCam(track);
  carryAll();
  presence(onAir());
  if (facing === "environment" && !get().rear && track.getSettings?.().deviceId === before) {
    facing = null;
    toast("No other camera was found on this device.");
  }
}

/** On a phone: show what is in front of you instead of yourself, and back again. */
export function turnCameraRound() {
  facing = (facing ?? (get().rear ? "environment" : "user")) === "environment" ? "user" : "environment";
  void changeCam();
}

// ---------------------------------------------------------------- the microphone

function microphoneWish(): MediaTrackConstraints {
  const id = get().picks.mic;
  return { echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(id ? { deviceId: { ideal: id } } : {}) };
}

/** How long silence is sent after the microphone goes off (few people take it up again just after that), and how long the microphone itself may take to be let go. */
const HUSH = 30_000;
const LET_GO = 400;

/**
 * The microphone goes off, but its line does not go dead at once. A voice that stops in the middle of a word leaves the
 * other's browser holding its last hundredth of a second like a note, which is heard as a short buzz. And a line that is
 * taken up again within a second or two brings the voice late for a good while. So silence goes out first: from the
 * microphone, which hears nothing from this moment on, until there is a silence made here, and it can be let go.
 */
function hushMic(mic: MediaStreamTrack) {
  hush?.over();
  mic.enabled = false;
  mic.onended = mic.onmute = mic.onunmute = null;
  if (!links.size) return mic.stop();
  let ac: AudioContext | null = null;
  const over = () => {
    clearTimeout(slow);
    clearTimeout(end);
    mic.stop();
    void ac?.close().catch(() => {});
    if (hush === mine) hush = null;
  };
  const mine = (hush = { track: mic as MediaStreamTrack | null, over });
  const enough = () => (over(), carryAll());
  const end = setTimeout(enough, HUSH);
  const slow = setTimeout(enough, LET_GO); // (no silence could be made here: then the microphone's own has to do)
  try {
    ac = new AudioContext();
    const nothing = ac.createConstantSource();
    nothing.offset.value = 0;
    const out = ac.createMediaStreamDestination();
    nothing.connect(out);
    nothing.start();
    const started = () => {
      if (hush !== mine) return;
      clearTimeout(slow);
      mine.track = out.stream.getAudioTracks()[0] ?? null;
      carryAll();
      setTimeout(() => mic.stop(), 60);
    };
    void ac.resume().then(started, () => {});
  } catch {}
}

let lostAt = -Infinity;
function takeMic(track: MediaStreamTrack) {
  hush?.over();
  micTrack = track;
  track.onended = async () => {
    if (micTrack !== track) return;
    await setMic(false);
    // Somebody may be in the middle of a sentence: whatever microphone there is now takes over, once.
    if (performance.now() - lostAt < 5000) return toast("The microphone was unplugged or switched off.");
    lostAt = performance.now();
    await setMic(true);
    if (micTrack) toast("Your microphone was unplugged. The room is using another one.");
  };
  const hold = (micHeld: boolean) => {
    if (micTrack !== track) return;
    set({ micHeld });
    presence(onAir());
  };
  track.onmute = () => hold(true);
  track.onunmute = () => hold(false);
  set({ mic: true, micPending: false, micHeld: false, voice: new MediaStream([track]) });
  if (get().picks.out && !get().sink) void findSpeaker(); // (a browser names the speakers only once a microphone has been allowed)
}

export async function setMic(on: boolean) {
  if (on && (micTrack || micPending)) return;
  if (!on && !micTrack && !micPending) return;
  micWant = on;
  const gen = ++micGen;
  if (on) {
    micPending = true;
    set({ micPending: true });
    wake();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: microphoneWish() });
      if (gen !== micGen || !micWant) {
        for (const t of stream.getTracks()) t.stop();
        return;
      }
      const track = stream.getAudioTracks()[0];
      if (!track) throw new Error("no microphone");
      takeMic(track);
    } catch (e) {
      if (gen === micGen) {
        micWant = false;
        set({ micPending: false });
        explain(e, "microphone");
      }
      return;
    } finally {
      if (gen === micGen) {
        micPending = false;
        set({ micPending: false });
      }
    }
  } else {
    micPending = false;
    if (micTrack) hushMic(micTrack);
    micTrack = null;
    set({ mic: false, micPending: false, micHeld: false, voice: null });
  }
  carryAll();
  presence(onAir());
}

/** Change to another microphone in mid-sentence: the new one is open before the old one is put down. */
async function changeMic() {
  if (!micTrack) return;
  const gen = ++micGen;
  try {
    const track = (await navigator.mediaDevices.getUserMedia({ audio: microphoneWish() })).getAudioTracks()[0]!;
    if (gen !== micGen || !micWant) return track.stop();
    putDown(micTrack);
    takeMic(track);
    carryAll();
    presence(onAir());
  } catch (e) {
    if (gen === micGen) explain(e, "microphone");
  }
}

/** Only for trying a microphone out: what it hears stays on this device. */
export async function tryMic(): Promise<MediaStream | null> {
  try {
    return await navigator.mediaDevices.getUserMedia({ audio: microphoneWish() });
  } catch (e) {
    explain(e, "microphone");
    return null;
  }
}

// ---------------------------------------------------------------- which camera, microphone and speaker

/** Choose a camera, a microphone or a speaker, by its id ("" for whatever the device itself would use). This device remembers it. */
export function choose(what: keyof Picks, id: string) {
  const picks = { ...get().picks, [what]: id };
  set({ picks });
  try {
    localStorage.setItem("room-devices", JSON.stringify(picks));
  } catch {}
  if (what === "cam") {
    facing = null;
    void changeCam();
  } else if (what === "mic") void changeMic();
  else void findSpeaker();
}

const listed = async () => (await navigator.mediaDevices?.enumerateDevices?.().catch(() => null)) ?? [];

/** The sound goes to the chosen speaker while it is there, and never into one that has been pulled out. */
async function findSpeaker() {
  const out = get().picks.out;
  set({ sink: out && (await listed()).some((d) => d.kind === "audiooutput" && d.deviceId === out) ? out : "" });
}

/** Something was plugged in or pulled out. A chosen microphone that is back is used again. */
async function devicesChanged() {
  void findSpeaker();
  const mic = get().picks.mic;
  if (!mic || !micTrack || micTrack.getSettings?.().deviceId === mic) return;
  if ((await listed()).some((d) => d.kind === "audioinput" && d.deviceId === mic)) void changeMic();
}

/** How loud each of you is right now, 0 to 1, going by what is really being sent and heard. */
export async function voices(): Promise<{ mine: number; theirs: number }> {
  const out = { mine: 0, theirs: 0 };
  for (const link of links.values()) {
    const stats = await link.pc.getStats().catch(() => null);
    const line = link.pc.getTransceivers()[VOICE]?.mid; // (the sound of a window that is being shown is not a voice)
    stats?.forEach((r: any) => {
      if (r.kind !== "audio" || typeof r.audioLevel !== "number") return;
      if (r.type === "media-source" && r.trackIdentifier === micTrack?.id) out.mine = Math.max(out.mine, r.audioLevel);
      else if (r.type === "inbound-rtp" && r.mid === line) out.theirs = Math.max(out.theirs, r.audioLevel);
    });
  }
  return out;
}

/** For tests and for the curious: how each connection is actually travelling. */
export async function callReport() {
  const out: any[] = [];
  for (const [session, link] of links) {
    const stats = await link.pc.getStats();
    let pair: any = null;
    const byId = new Map<string, any>();
    stats.forEach((r) => byId.set(r.id, r));
    stats.forEach((r) => {
      if (r.type === "candidate-pair" && r.state === "succeeded" && (r.nominated || r.selected)) pair = r;
    });
    // each number belongs to one of the four lines
    const mids = link.pc.getTransceivers().map((t) => t.mid);
    const got = (line: number) => {
      let sum: any = {};
      stats.forEach((r) => {
        if (r.type === "inbound-rtp" && r.mid === mids[line]) sum = r;
      });
      return sum;
    };
    out.push({
      session,
      state: link.pc.connectionState,
      local: pair ? byId.get(pair.localCandidateId)?.candidateType : null,
      remote: pair ? byId.get(pair.remoteCandidateId)?.candidateType : null,
      framesDecoded: got(FACE).framesDecoded ?? 0,
      audioPackets: got(VOICE).packetsReceived ?? 0,
      audioBytes: got(VOICE).bytesReceived ?? 0,
      loudness: got(VOICE).totalAudioEnergy ?? 0,
      window: {
        framesDecoded: got(WINDOW).framesDecoded ?? 0,
        w: got(WINDOW).frameWidth ?? 0,
        h: got(WINDOW).frameHeight ?? 0,
        codec: byId.get(got(WINDOW).codecId)?.mimeType ?? null,
        audioPackets: got(SOUND).packetsReceived ?? 0,
        loudness: got(SOUND).totalAudioEnergy ?? 0,
      },
    });
  }
  return out;
}
(window as any).__callReport = callReport;

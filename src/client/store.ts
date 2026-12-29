// Everything this device knows about the room, and every way it can change it.
import { useSyncExternalStore } from "react";
import { applyOp, FLOOR_Y, isFilm, LIMITS, newId, projectOps, ROOM_H, ROOM_W, tileId, topZ, type Doc, type Look, type Obj, type Op, type UserId } from "../shared/doc";
import type { Ask } from "../shared/asks";
import { VIEW } from "../shared/camera";
import { MAX_OPS_BATCH_BYTES, MAX_OPS_BATCH_COUNT, type ActivityInfo, type Bubble, type FixItem, type IceServer, type Person, type Presence, type ToClient, type ToServer } from "../shared/protocol";
import { isPiece, PIECES, type PieceProps } from "../shared/pieces";
import { beside, type Foot } from "./lifelike/pieces/room-for";
import type { MusicAsk, MusicNow } from "../shared/music";
import { canJoin } from "../shared/words";
import { classifyPaste, type YouTubeLink } from "../shared/youtube";
import { mergePatch, normalizeOpForWire, refusedState, splitOpsForWire, tooBig } from "./outbox";
import { deviceZone } from "./sky";

export interface View {
  cx: number;
  cy: number;
  zoom: number; // screen pixels per room unit
}

export type Panel = null | "drawer" | "stickers" | "box" | "device" | "handy" | "video" | "sound" | "decorate" | "records";

export interface Picks {
  cam: string;
  mic: string;
  out: string;
}

export interface State {
  phase: "connecting" | "in" | "away" | "locked";
  roomId: string | null;
  me: UserId | null;
  session: string | null;
  people: Record<UserId, Person> | null;
  doc: Doc | null;
  peers: Record<string, Presence>;
  bubbles: Bubble[];
  /** typed words that did not get through: the typing bar takes them back */
  unsaid: string;
  selected: string | null;
  editing: string | null;
  focus: string | null;
  /** a picture of the two of you is being made (kavad/): when the flash goes, by the room's clock, and whether on this device */
  pose: { by: UserId; at: number; mine: boolean } | null;
  following: string | null;
  view: View;
  fit: number;
  vw: number;
  vh: number;
  activities: ActivityInfo[];
  actOrigin: string;
  ice: IceServer[];
  relayOnly: boolean;
  clock: number; // server time minus this device's time
  cam: boolean;
  mic: boolean;
  camPending: boolean;
  micPending: boolean;
  /** on, but the system is holding it back for now (a phone does this when it rings, or the page is left) */
  camHeld: boolean;
  micHeld: boolean;
  /** the camera looks away from the person, at what they want to show */
  rear: boolean;
  /** this device's own camera, and its own microphone */
  local: MediaStream | null;
  voice: MediaStream | null;
  /** the other person's face and voice, for each device of theirs */
  remote: Record<string, MediaStream>;
  /** the window this device is showing on the wall, and the ones their devices are showing */
  show: MediaStream | null;
  showId: string | null;
  shows: Record<string, MediaStream>;
  /** this is the device of mine that I took up last */
  hand: boolean;
  /** devices of mine that are still counted in but no longer answer */
  shut: string[];
  /** the camera, microphone and speaker chosen on this device ("" for whatever the device itself would use) */
  picks: Picks;
  /** where the sound goes right now: the chosen speaker, as long as it is there */
  sink: string;
  panel: Panel;
  toast: { id: number; text: string } | null;
  dragging: boolean;
  needTap: boolean; // the browser is holding back sound until this device is touched
  noWay: boolean; // something is on, and for a while now no line to any of the other person's devices has come about
  cantSave: boolean; // the room itself has no space left to save in: changes wait here
  storageWarning: boolean; // true when offline durability storage failed and edits live only in memory
  identityFrozen: boolean; // true when sign-in/room changed while storage was full (socket quarantined)
  build: string | null;
  /** things the other person left since this device last looked in, not yet noticed */
  fresh: string[];
  /** when this device came into the room (its own clock), for the moment of arriving */
  arrived: number | null;
  /** come in and sit at the table when the camera is on, rather than stay in the window */
  seat: boolean;
  /** the two of you are changing the room itself: its furniture and colours can be taken hold of, and what was asked for shows */
  decorating: boolean;
  /** what the two of you asked for in words (decorate/asking.ts), whether there is a helper to ask, the spot pressed for the next one, and its words so far */
  asks: Ask[];
  /** (null: nobody has looked yet) */
  helper: boolean | null;
  /** whose key the helper goes by, or null while nobody has put one in and everything is done by hand */
  helperOf: UserId | null;
  spot: { x: number; y: number; about: string | null; asked?: boolean } | null;
  asking: string;
  /** where along the sofa I sit, in room units, or null for my usual place */
  place: number | null;
  /** I sit there only because of what hangs in the middle */
  way: boolean;
  /** this device cannot show the sofa, or is too slow to: until the button is pressed it shows both of you in your windows */
  unable: "slow" | "cannot" | null;
  /** who can be seen sitting at the table on this screen right now (who is on the sofa, seen or not: lifelike/whereis.ts) */
  seated: Record<UserId, boolean>;
  /** the picture of the room has come, and the lights can go up */
  lit: boolean;
  /** for looking at the room at another hour: ?hour=19.5 (mine) and ?hour2=7 (theirs) */
  hours: { me: number | null; them: number | null };
}

const BAR = 76; // space kept for the bottom bar
const BAR_GAP = 16; // how far the bar stands off the bottom of the screen (styles.css)
export { BAR, ROOM_H, ROOM_W };

const PAD = 14;
/** How wide the painted room is before it goes dark at its ends. */
const PAINTED = VIEW[1] - VIEW[0] - 160;

/** What is taken up at the bottom of the screen right now: the bar, or while decorating the tray. The room keeps clear of it. */
let foot = BAR;
export function keepClear(px: number) {
  if (Math.abs(px - foot) < 0.5) return;
  foot = px;
  fitAgain(true);
}

function measure(): Pick<State, "fit" | "vw" | "vh"> {
  const vw = window.innerWidth;
  // on an iPhone the bar stands above the strip the phone keeps for itself, so the room ends that much higher too
  const strip = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--safe-bottom")) || 0;
  const vh = window.innerHeight - Math.max(0, strip - BAR_GAP);
  // (on a wide and very low screen all of the wall would show what is past the ends of the painted room, which is nothing)
  return { vw, vh, fit: Math.max(0.05, vw / PAINTED, Math.min((vw - PAD * 2) / ROOM_W, (vh - foot - PAD * 2) / ROOM_H)) };
}

/** The room's centre on screen. */
export function stageCentre(s: Pick<State, "vw" | "vh">) {
  return { x: s.vw / 2, y: (s.vh - foot) / 2 };
}

function firstView(m: Pick<State, "fit" | "vw" | "vh">): View {
  // on a tall phone the whole room would be tiny, so start closer and let the person pan
  const portrait = m.vh > m.vw * 1.15;
  const zoom = portrait ? Math.max(m.fit, Math.min(((m.vh - BAR) * 0.62) / ROOM_H, m.fit * 2.6)) : m.fit;
  return { cx: ROOM_W / 2, cy: portrait ? 400 : ROOM_H / 2, zoom };
}

const VIEW_KEY = "room-view";
function rememberedView(m: Pick<State, "fit" | "vw" | "vh">): View | null {
  try {
    const v = JSON.parse(localStorage.getItem(VIEW_KEY) ?? "null");
    // only if this is the same sort of screen as last time (a turned phone starts afresh)
    if (v && v.vw === m.vw && v.vh === m.vh && [v.cx, v.cy, v.zoom].every(Number.isFinite)) return { cx: v.cx, cy: v.cy, zoom: v.zoom };
  } catch {}
  return null;
}
let viewTimer: ReturnType<typeof setTimeout> | null = null;
function rememberView() {
  viewTimer ??= setTimeout(() => {
    viewTimer = null;
    try {
      localStorage.setItem(VIEW_KEY, JSON.stringify({ ...state.view, vw: state.vw, vh: state.vh }));
    } catch {}
  }, 500);
}

const upright = () => state.vh > state.vw * 1.15;

/** Move the view so that everything between these two edges can be seen, no closer than it is now. */
function fitAcross(left: number, right: number) {
  const zoom = Math.max(state.fit, Math.min(state.view.zoom, state.vw / (right - left)));
  set({ view: clampView({ cx: (left + right) / 2, cy: state.view.cy, zoom }) });
}

/**
 * On an upright phone the whole wall would be tiny, so the first thing you see is the other person's window, together
 * with whatever the two of you have out in the middle of the wall.
 */
function lookAtThem(doc: Doc, me: UserId) {
  const o = doc.objects[tileId(other(me))];
  if (!upright() || !o) return;
  let [left, right] = [o.x - 40, o.x + o.w + 40];
  for (const x of Object.values(doc.objects)) {
    if (x.boxed || x.type !== "activity" || x.x + x.w / 2 < 500 || x.x + x.w / 2 > 1100) continue;
    left = Math.min(left, x.x - 10);
    right = Math.max(right, x.x + x.w + 10);
  }
  fitAcross(left, right);
}

/** Something you have just taken out on a phone may land off the side of the screen: go and look at it. */
function goTo(id: string | null) {
  const o = id ? state.doc?.objects[id] : null;
  if (!o || !upright()) return;
  const half = state.vw / state.view.zoom / 2;
  if (o.x < state.view.cx - half || o.x + o.w > state.view.cx + half) fitAcross(o.x - 10, o.x + o.w + 10);
}

const m0 = measure();
const remembered = !!rememberedView(m0);
let state: State = {
  phase: "connecting",
  roomId: null,
  me: null,
  session: null,
  people: null,
  doc: null,
  peers: {},
  bubbles: [],
  unsaid: "",
  selected: null,
  editing: null,
  focus: null,
  pose: null,
  following: null,
  view: clampView(rememberedView(m0) ?? firstView(m0), m0),
  ...m0,
  activities: [],
  actOrigin: "",
  ice: [],
  relayOnly: false,
  clock: 0,
  cam: false,
  mic: false,
  camPending: false,
  micPending: false,
  camHeld: false,
  micHeld: false,
  rear: false,
  local: null,
  voice: null,
  remote: {},
  show: null,
  showId: null,
  shows: {},
  hand: true,
  shut: [],
  picks: (() => {
    const none: Picks = { cam: "", mic: "", out: "" };
    try {
      return { ...none, ...JSON.parse(localStorage.getItem("room-devices") ?? "{}") };
    } catch {
      return none;
    }
  })(),
  sink: "",
  panel: null,
  toast: null,
  dragging: false,
  needTap: false,
  noWay: false,
  cantSave: false,
  storageWarning: false,
  identityFrozen: false,
  build: null,
  fresh: [],
  arrived: null,
  lit: false,
  seat: (() => {
    try {
      return localStorage.getItem("room-seat") !== "no";
    } catch {
      return true;
    }
  })(),
  decorating: new URLSearchParams(location.search).has("decorate"),
  asks: [],
  helper: null,
  helperOf: null,
  spot: null,
  asking: "",
  place: null,
  way: false,
  unable: null,
  seated: { a: false, b: false },
  hours: (() => {
    const q = new URLSearchParams(location.search);
    const n = (k: string) => (q.has(k) && Number.isFinite(Number(q.get(k))) ? Number(q.get(k)) : null);
    return { me: n("hour"), them: n("hour2") };
  })(),
};

const listeners = new Set<() => void>();
export const get = () => state;
export function set(patch: Partial<State> | ((s: State) => Partial<State>)) {
  const p = typeof patch === "function" ? patch(state) : patch;
  let changed = false;
  for (const k in p) {
    if (!Object.is((state as any)[k], (p as any)[k])) {
      changed = true;
      break;
    }
  }
  if (!changed) return;
  state = { ...state, ...p };
  for (const l of listeners) l();
}
export function subscribe(l: () => void) {
  listeners.add(l);
  return () => void listeners.delete(l);
}
export function useStore<T>(pick: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => pick(state));
}

export const now = () => Date.now() + state.clock;
export const other = (me: UserId): UserId => (me === "a" ? "b" : "a");
export function isHere(user: UserId, s: State = state): boolean {
  if (s.me === user && s.phase === "in") return true;
  for (const k in s.peers) if (s.peers[k]!.user === user) return true;
  return false;
}

// ---------------------------------------------------------------- view

export function clampView(v: View, s: Pick<State, "fit" | "vw" | "vh"> = state): View {
  const zoom = Math.min(Math.max(v.zoom, s.fit), Math.max(s.fit * 5, 2));
  const halfW = s.vw / zoom / 2;
  const halfH = (s.vh - foot) / zoom / 2;
  const margin = PAD / zoom;
  const axis = (c: number, half: number, size: number) =>
    half * 2 >= size + margin * 2 ? size / 2 : Math.min(Math.max(c, half - margin), size - half + margin);
  return { zoom, cx: axis(v.cx, halfW, ROOM_W), cy: axis(v.cy, halfH, ROOM_H) };
}

export function setView(v: View, opts: { keepFollowing?: boolean } = {}) {
  set({ view: clampView(v), ...(opts.keepFollowing ? {} : { following: null }) });
  announceView();
  rememberView();
}

/** Screen point → room units. */
export function toRoom(clientX: number, clientY: number, s: State = state) {
  const c = stageCentre(s);
  return { x: (clientX - c.x) / s.view.zoom + s.view.cx, y: (clientY - c.y) / s.view.zoom + s.view.cy };
}

export function zoomAt(clientX: number, clientY: number, factor: number) {
  const before = toRoom(clientX, clientY);
  const v = clampView({ ...state.view, zoom: state.view.zoom * factor });
  const c = stageCentre(state);
  setView({ zoom: v.zoom, cx: before.x - (clientX - c.x) / v.zoom, cy: before.y - (clientY - c.y) / v.zoom });
}

export function seeWholeRoom() {
  setView({ cx: ROOM_W / 2, cy: ROOM_H / 2, zoom: state.fit });
}

function announceView() {
  const { view, vw, vh } = state;
  presence({ view: { cx: view.cx, cy: view.cy, w: vw / view.zoom, h: (vh - foot) / view.zoom } });
}

function followView(p: Presence) {
  if (!p.view) return;
  const zoom = Math.min(state.vw / p.view.w, (state.vh - foot) / p.view.h);
  set({ view: clampView({ cx: p.view.cx, cy: p.view.cy, zoom }), focus: p.focus && state.doc?.objects[p.focus] ? p.focus : null });
}

export function follow(session: string | null) {
  set({ following: session });
  if (session && state.peers[session]) followView(state.peers[session]!);
}

window.addEventListener("resize", () => fitAgain());
function fitAgain(moved = false) {
  const m = measure();
  if (!moved && m.vw === state.vw && m.vh === state.vh && m.fit === state.fit) return;
  const wasWhole = state.view.zoom <= state.fit * 1.02;
  set({ ...m, view: clampView(wasWhole ? { cx: ROOM_W / 2, cy: foot > BAR ? ROOM_H : ROOM_H / 2, zoom: m.fit } : state.view, m) });
  announceView();
}

// ---------------------------------------------------------------- authoritative sync & durable outbox

interface PendingBatch {
  cid: string;
  writer: string;
  seq: number;
  /** Monotonic causal creation order preserved across cross-writer recovery. */
  ord: number;
  ops: Op[];
  /** Once transmitted even once, a batch is permanently sealed and may NEVER have new ops merged into it. */
  sealed: boolean;
  /** Whether this batch has been transmitted on the currently open WebSocket. */
  sent: boolean;
  /** Sent just before the line dropped, and it did arrive, though the room never got to say so (see `have` in protocol.ts). */
  landed?: boolean;
  /** Whether this batch was durably stored in localStorage. */
  persisted: boolean;
  /** If this batch reverses an earlier local object creation via Undo, record that created ID so a lost singleton merge discards it. */
  reversesCreateId?: string;
}

const encoder = new TextEncoder();
const WRITER_RE = /^[a-zA-Z0-9_-]{6,48}$/;
const CID_RE = /^[a-zA-Z0-9_:-]{4,96}$/;
const VALID_OP_KINDS = new Set(["put", "patch", "erase", "look", "name"]);

// Every live page gets its own fresh random writer ID (never inherited via copied sessionStorage from window.open).
// Abandoned writers from closed or reloaded tabs are discovered and claimed via Web Locks / owner-tagged leases.
let writerId = newId("w").slice(0, 18);
let writerSeq = 0;
let lastOrd = Date.now();
const tabOwnerToken = newId("t").slice(0, 14);
const ownedWriters = new Set<string>();
const heldLockReleases: (() => void)[] = [];
let suspended = false; // true after pagehide until persisted pageshow reacquires ownership
let identityFrozen = false; // true if an identity/build mismatch occurred while storage was full (socket quarantined)
const leaseKey = (w: string) => `room-lease:${w}`;

function nextOrd(): number {
  lastOrd = Math.max(Date.now(), lastOrd + 1);
  return lastOrd;
}

function claimWriterLock(w: string): Promise<boolean> {
  if (suspended) return Promise.resolve(false);
  const locks = (navigator as any).locks;
  if (locks?.request) {
    return new Promise((resolve) => {
      void locks
        .request(`room-writer:${w}`, { ifAvailable: true }, (lock: any) => {
          if (!lock || suspended) {
            resolve(false);
            return;
          }
          ownedWriters.add(w);
          resolve(true);
          return new Promise<void>((release) => {
            heldLockReleases.push(release);
          });
        })
        .catch(() => resolve(false));
    });
  }
  // Fallback where Web Locks API is unavailable: owner-tagged lease with fencing verification
  try {
    const raw = localStorage.getItem(leaseKey(w));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.owner !== tabOwnerToken && Date.now() - Number(parsed.at ?? 0) < 12000) return Promise.resolve(false);
    }
    const mine = JSON.stringify({ owner: tabOwnerToken, at: Date.now() });
    localStorage.setItem(leaseKey(w), mine);
    // Re-read to verify fencing ownership
    const check = JSON.parse(localStorage.getItem(leaseKey(w)) ?? "null");
    if (check?.owner !== tabOwnerToken) return Promise.resolve(false);
    ownedWriters.add(w);
    return Promise.resolve(true);
  } catch {
    return Promise.resolve(false);
  }
}

void claimWriterLock(writerId);
function renewLeases() {
  if (suspended) return;
  try {
    const nowMs = Date.now();
    const mine = JSON.stringify({ owner: tabOwnerToken, at: nowMs });
    for (const w of [...ownedWriters]) {
      // Fence renewal: never overwrite a live lease owned by another tab
      const raw = localStorage.getItem(leaseKey(w));
      if (raw) {
        try {
          const parsed = JSON.parse(raw);
          if (parsed && parsed.owner && parsed.owner !== tabOwnerToken && nowMs - Number(parsed.at ?? 0) < 12000) {
            ownedWriters.delete(w);
            continue;
          }
        } catch {}
      }
      localStorage.setItem(leaseKey(w), mine);
    }
  } catch {}
}
renewLeases();
setInterval(renewLeases, 5000);
function releaseLeases() {
  suspended = true;
  clearAckGuard();
  try {
    for (const w of ownedWriters) {
      const raw = localStorage.getItem(leaseKey(w));
      if (!raw || raw.includes(tabOwnerToken)) localStorage.removeItem(leaseKey(w));
    }
  } catch {}
  ownedWriters.clear();
  for (const r of heldLockReleases.splice(0)) r();
  // Drop persisted batches from memory so a restored BFCache tab never transmits writers another tab may have adopted.
  // Any unpersisted memory-only batches stay queued and will be re-stamped under a fresh writer on pageshow.
  pendingBatches = pendingBatches.filter((b) => !b.persisted);
  for (const b of pendingBatches) b.sent = false;
}

window.addEventListener("pageshow", (e) => {
  if (!e.persisted || identityFrozen) return;
  suspended = false;
  // Allocate a fresh writer, re-stamp any unpersisted memory-only work, and reconcile disk writers under lock BEFORE pumping.
  writerId = newId("w").slice(0, 18);
  writerSeq = 0;
  void claimWriterLock(writerId).then(async () => {
    if (suspended || identityFrozen) return;
    for (const b of pendingBatches) {
      if (!ownedWriters.has(b.writer)) {
        const meta = nextBatchMeta();
        b.cid = meta.cid;
        b.writer = meta.writer;
        b.seq = meta.seq;
        b.sent = false;
        b.sealed = false;
        saveBatchToDisk(b);
      }
    }
    if (currentRoomId && state.me) await recoverAbandonedWriters(currentRoomId, state.me);
    syncProjectedState();
    pumpBatches();
  });
});

function nextBatchMeta(): { cid: string; writer: string; seq: number; ord: number } {
  writerSeq += 1;
  return { cid: `${writerId}:${writerSeq}`, writer: writerId, seq: writerSeq, ord: nextOrd() };
}

let currentRoomId: string | null = null;
let serverRev = 0;
let baseDoc: Doc | null = null;
let pendingBatches: PendingBatch[] = [];
let recoveringAbandoned = false;
let recoveryRetryTimer: ReturnType<typeof setTimeout> | null = null;

const opStorageScope = (roomId: string, me: UserId) => `room-op:${roomId}:${me}:`;
const opStorageKey = (roomId: string, me: UserId, writer: string, seq: number) => `${opStorageScope(roomId, me)}${writer}:${seq}`;

function saveBatchToDisk(b: PendingBatch, roomId = currentRoomId, me = state.me): boolean {
  if (!roomId || !me || !ownedWriters.has(b.writer)) return false;
  try {
    localStorage.setItem(
      opStorageKey(roomId, me, b.writer, b.seq),
      JSON.stringify({
        cid: b.cid,
        writer: b.writer,
        seq: b.seq,
        ord: b.ord,
        ops: b.ops,
        sealed: b.sealed,
        ...(b.reversesCreateId ? { reversesCreateId: b.reversesCreateId } : {}),
      }),
    );
    b.persisted = true;
    return true;
  } catch {
    b.persisted = false;
    set({ storageWarning: true });
    return false;
  }
}

function removeBatchFromDisk(b: Pick<PendingBatch, "writer" | "seq">, roomId = currentRoomId, me = state.me) {
  if (!roomId || !me || !ownedWriters.has(b.writer)) return;
  try {
    localStorage.removeItem(opStorageKey(roomId, me, b.writer, b.seq));
  } catch {}
}

function persistAllPending(roomId = currentRoomId, me = state.me): boolean {
  if (!roomId || !me) return true;
  let allOk = true;
  for (const b of pendingBatches) {
    if (!ownedWriters.has(b.writer)) {
      allOk = false;
      continue;
    }
    if (!saveBatchToDisk(b, roomId, me)) allOk = false;
  }
  if (allOk && state.storageWarning) set({ storageWarning: false });
  return allOk;
}

function hasUnpersistedWork(): boolean {
  return coalesce.size > 0 || pendingBatches.some((b) => !b.persisted);
}

const quarantineHandlers = new Set<() => void>();
export const onQuarantine = (h: () => void) => (quarantineHandlers.add(h), () => void quarantineHandlers.delete(h));

function quarantineIdentity(warningMessage: string) {
  identityFrozen = true;
  clearAckGuard();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  const old = ws;
  ws = null;
  welcomed = false;
  activeCheck = null;
  activeLost = null;
  if (old) {
    old.onopen = null;
    old.onmessage = null;
    old.onclose = null;
    try {
      old.close(4001, "identity-mismatch");
    } catch {}
  }
  set({
    identityFrozen: true,
    storageWarning: true,
    peers: {},
    remote: {},
    following: null,
    cam: false,
    mic: false,
    camPending: false,
    micPending: false,
    local: null,
  });
  for (const h of quarantineHandlers) {
    try {
      h();
    } catch {}
  }
  toast(warningMessage);
}

/**
 * Guarded reload used by ALL identity, build, upload-409, and device-link mismatch paths.
 * Persists pending work under the current identity first; if storage fails with memory-only work, quarantines
 * the socket and media instead of silently discarding edits or leaking signals under the wrong identity.
 */
export function safeReload(warningMessage: string, freezeOnFail = false): boolean {
  const live = drainCoalesce();
  if (live.length) {
    for (const chunk of splitOpsForWire(live)) {
      pendingBatches.push({ ...nextBatchMeta(), ops: chunk, sealed: false, sent: false, persisted: false });
    }
  }
  const saved = persistAllPending(currentRoomId, state.me);
  if (saved && !hasUnpersistedWork()) {
    pendingBatches = [];
    undoStack.length = 0;
    drafts.clear();
    location.reload();
    return true;
  }
  if (freezeOnFail) {
    quarantineIdentity(warningMessage);
  } else {
    set({ storageWarning: true });
    toast(warningMessage);
  }
  return false;
}

// The page belongs to an older release than the room. It loads itself afresh, but not before the pictures that wait in it
// are up: they would be gone.
let outdated = false;
const reloadForUpdate = () => safeReload("The room was updated. Finish syncing before reloading.", false);

export function retryIdentityReload(): boolean {
  return safeReload("Still unable to save to storage — free space and try again.", true);
}

function isValidPersistedOp(op: any): op is Op {
  if (!op || typeof op !== "object" || Array.isArray(op) || !VALID_OP_KINDS.has(op.op)) return false;
  if (op.op === "put") return !!op.obj && typeof op.obj === "object" && typeof op.obj.id === "string";
  if (op.op === "patch" || op.op === "erase") return typeof op.id === "string";
  if (op.op === "look") return !!op.set && typeof op.set === "object";
  if (op.op === "name") return typeof op.name === "string";
  return false;
}

/**
 * Two-phase lock-first abandoned-writer recovery:
 * 1. Discover candidate writer names ONLY (no reads or deletes before holding the lock).
 * 2. Acquire each writer's exclusive lock FIRST, then enumerate, validate, and read its CURRENT disk records.
 */
async function recoverAbandonedWriters(roomId: string, me: UserId) {
  if (recoveringAbandoned || suspended || identityFrozen) return;
  recoveringAbandoned = true;
  let skippedActive = false;
  try {
    const scope = opStorageScope(roomId, me);
    const candidateWriters = new Set<string>();
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (!k || !k.startsWith(scope)) continue;
      const tail = k.slice(scope.length);
      const colon = tail.indexOf(":");
      const keyWriter = colon > 0 ? tail.slice(0, colon) : "";
      if (WRITER_RE.test(keyWriter) && !ownedWriters.has(keyWriter)) candidateWriters.add(keyWriter);
    }

    const allRecovered: PendingBatch[] = [];
    const haveCids = new Set(pendingBatches.map((b) => b.cid));
    for (const abandonedWriter of candidateWriters) {
      const claimed = await claimWriterLock(abandonedWriter);
      if (!claimed) {
        skippedActive = true;
        continue;
      }
      if (suspended || identityFrozen || currentRoomId !== roomId || state.me !== me) return;

      // NOW that we hold exclusive ownership, read and validate this writer's latest disk records
      const writerPrefix = `${scope}${abandonedWriter}:`;
      const badKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith(writerPrefix)) continue;
        const keySeq = Number(k.slice(writerPrefix.length));
        if (!Number.isSafeInteger(keySeq) || keySeq <= 0) {
          badKeys.push(k);
          continue;
        }
        try {
          const raw = JSON.parse(localStorage.getItem(k) ?? "null");
          if (
            raw &&
            typeof raw.cid === "string" &&
            CID_RE.test(raw.cid) &&
            raw.writer === abandonedWriter &&
            raw.seq === keySeq &&
            Array.isArray(raw.ops) &&
            raw.ops.length > 0 &&
            raw.ops.length <= MAX_OPS_BATCH_COUNT &&
            raw.ops.every(isValidPersistedOp) &&
            encoder.encode(JSON.stringify(raw.ops)).byteLength <= MAX_OPS_BATCH_BYTES
          ) {
            if (!haveCids.has(raw.cid)) {
              const ord = typeof raw.ord === "number" && Number.isFinite(raw.ord) ? raw.ord : 0;
              if (ord > lastOrd) lastOrd = ord;
              allRecovered.push({
                cid: raw.cid,
                writer: raw.writer,
                seq: raw.seq,
                ord,
                ops: raw.ops,
                sealed: true,
                sent: false,
                persisted: true,
                ...(typeof raw.reversesCreateId === "string" ? { reversesCreateId: raw.reversesCreateId } : {}),
              });
              haveCids.add(raw.cid);
            }
          } else {
            badKeys.push(k);
          }
        } catch {
          badKeys.push(k);
        }
      }
      for (const k of badKeys) {
        try {
          localStorage.removeItem(k);
        } catch {}
      }
    }
    if (allRecovered.length) {
      const inFlight = pendingBatches[0]?.sent ? 1 : 0;
      const tail = [...allRecovered, ...pendingBatches.slice(inFlight)];
      // Preserve global causal order across adopted writers while keeping per-writer sequence order intact
      tail.sort((a, b) => {
        if (a.writer === b.writer) return a.seq - b.seq;
        if (a.ord !== b.ord) return a.ord - b.ord;
        return a.writer < b.writer ? -1 : 1;
      });
      pendingBatches.splice(inFlight, pendingBatches.length - inFlight, ...tail);
      syncProjectedState();
      pumpBatches();
    }
  } catch {
  } finally {
    recoveringAbandoned = false;
  }
  // If another writer appeared live (e.g. recently crashed tab with warm fallback lease), retry once after lease window
  if (skippedActive && !recoveryRetryTimer && currentRoomId === roomId && state.me === me) {
    recoveryRetryTimer = setTimeout(() => {
      recoveryRetryTimer = null;
      if (currentRoomId === roomId && state.me === me) void recoverAbandonedWriters(roomId, me);
    }, 14000);
  }
}

function remapOpList(ops: Op[], remaps: Record<string, string>): Op[] {
  let changed = false;
  const out = ops.map((op) => {
    if ((op.op === "patch" || op.op === "erase") && remaps[op.id]) {
      changed = true;
      return { ...op, id: remaps[op.id]! };
    }
    return op;
  });
  return changed ? out : ops;
}

/**
 * Apply singleton ID remaps to successor batches (NEVER mutating the acknowledged head at index 0),
 * discard queued creation-reversal batches for losing singletons, and return whether all disk saves succeeded.
 */
function applyRemapsLocally(remaps: Record<string, string>, skipHead = true): boolean {
  let allSaved = true;
  const start = skipHead ? 1 : 0;
  for (let i = pendingBatches.length - 1; i >= start; i--) {
    const b = pendingBatches[i]!;
    // If this queued batch was an Undo reversing a losing singleton creation, drop it so it never boxes the winner's board!
    if (b.reversesCreateId && remaps[b.reversesCreateId]) {
      pendingBatches.splice(i, 1);
      removeBatchFromDisk(b);
      continue;
    }
    const next = remapOpList(b.ops, remaps);
    if (next !== b.ops) {
      b.ops = next;
      if (!saveBatchToDisk(b)) allSaved = false;
    }
  }
  if (coalesce.size) {
    const entries = [...coalesce.entries()];
    coalesce.clear();
    for (const [k, op] of entries) {
      const next = remapOpList([op], remaps)[0]!;
      const nextKey = next.op === "patch" && !next.expected ? `${next.id}:${next.set ? "g" : ""}${next.props ? "p" : ""}${next.state ? "s" : ""}` : k;
      coalesce.set(nextKey, next);
    }
  }
  for (let i = undoStack.length - 1; i >= 0; i--) {
    const u = undoStack[i]!;
    if (u.createdId && remaps[u.createdId]) {
      undoStack.splice(i, 1);
      continue;
    }
    u.ops = remapOpList(u.ops, remaps);
  }
  return allSaved;
}

function projectDoc(me: UserId | null = state.me): Doc | null {
  if (!baseDoc || !me) return baseDoc;
  if (!pendingBatches.length && !coalesce.size) return baseDoc;
  const allOps: Op[] = [];
  for (const b of pendingBatches) {
    if (b.landed) continue; // in the room already
    for (const op of b.ops) allOps.push(op);
  }
  for (const op of coalesce.values()) allOps.push(op);
  return projectOps(baseDoc, allOps, me, now());
}

/** A note's words as the server has them, before what this device has yet to tell it. */
export const keptWords = (id: string): string | undefined => baseDoc?.objects[id]?.props.text;

function applyFixesTo(doc: Doc, fixes: FixItem[]): Doc {
  let objects: Record<string, Obj> | null = null;
  for (const f of fixes) {
    const cur = (objects ?? doc.objects)[f.id];
    if (f.obj && f.soft) {
      if (cur && (cur.at !== f.obj.at || cur.z !== f.obj.z)) {
        objects ??= { ...doc.objects };
        objects[f.id] = { ...cur, at: f.obj.at, z: f.obj.z };
      }
    } else if (f.obj) {
      objects ??= { ...doc.objects };
      objects[f.id] = f.obj;
    } else if (cur) {
      objects ??= { ...doc.objects };
      delete objects[f.id];
    }
  }
  return objects ? { ...doc, objects } : doc;
}

function syncProjectedState(extra: Partial<State> = {}) {
  const doc = projectDoc();
  if (!doc) return;
  const wantSel = "selected" in extra ? extra.selected : state.selected;
  const wantEdit = "editing" in extra ? extra.editing : state.editing;
  const wantFocus = "focus" in extra ? extra.focus : state.focus;
  const sel = wantSel && doc.objects[wantSel] && !doc.objects[wantSel]!.boxed ? wantSel : null;
  const focus = wantFocus && doc.objects[wantFocus] ? wantFocus : null;
  set({
    ...extra,
    doc,
    selected: sel,
    editing: sel ? wantEdit : null,
    focus,
  });
  if (doc.name !== document.title) document.title = doc.name;
}

// ---------------------------------------------------------------- the connection

let ws: WebSocket | null = null;
let welcomed = false;
let retry = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let bestRtt = Infinity;
let lastPingC = 0;
let ackGuard: ReturnType<typeof setTimeout> | null = null;
let activeCheck: ((patience: number) => void) | null = null;
let activeLost: (() => void) | null = null;
const pingMarks = new Map<number, number>(); // which pings are out, and when each was sent (on a clock nobody can put right)
const rtcHandlers = new Set<(from: string, user: UserId, data: any) => void>();
export const onRtc = (h: (from: string, user: UserId, data: any) => void) => (rtcHandlers.add(h), () => void rtcHandlers.delete(h));
const musicHandlers = new Set<(m: MusicNow) => void>();
export const onMusic = (h: (m: MusicNow) => void) => (musicHandlers.add(h), () => void musicHandlers.delete(h));
/** Do something to the record player. */
export const askMusic = (ask: MusicAsk) => sendNow({ t: "music", ask });
const peerHandlers = new Set<() => void>();
export const onPeers = (h: () => void) => (peerHandlers.add(h), () => void peerHandlers.delete(h));
const refusedHandlers = new Set<(id: string) => void>();
/** Told when something an activity had set was kept on this device but not by the room, once that has been put right here. */
export const onRefused = (h: (id: string) => void) => (refusedHandlers.add(h), () => void refusedHandlers.delete(h));

export function sendNow(msg: ToServer): boolean {
  if (identityFrozen) return false;
  if (ws?.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

function clearAckGuard() {
  if (ackGuard) {
    clearTimeout(ackGuard);
    ackGuard = null;
  }
}

/** Strict FIFO transmission: at most one unacknowledged batch in flight per tab, requiring verified writer ownership. */
function pumpBatches() {
  if (suspended || identityFrozen || !welcomed || ws?.readyState !== WebSocket.OPEN) return;
  const head = pendingBatches[0];
  if (!head || head.sent) return;
  if (!ownedWriters.has(head.writer)) return;
  head.sealed = true;
  if (!head.persisted) saveBatchToDisk(head);
  if (sendNow({ t: "ops", ops: head.ops, cid: head.cid, writer: head.writer, seq: head.seq })) {
    head.sent = true;
    clearAckGuard();
    // Independent acknowledgement deadline: catches both dead uplinks and silent server failures even if pongs succeed.
    ackGuard = setTimeout(() => {
      ackGuard = null;
      if (pendingBatches[0] === head && head.sent) activeLost?.();
    }, 6000);
  }
}

function enqueueOps(ops: Op[], reversesCreateId?: string) {
  if (!ops.length) return;
  const last = pendingBatches[pendingBatches.length - 1];
  // Never merge creation-reversals into another batch so provenance stays exact; never merge into sealed batches.
  // Preserve immutable persisted payloads: if rewriting an already-persisted batch fails, keep the disk payload intact
  // under its original CID and allocate a fresh CID for the new edits so a lost ack can never cause a CID conflict.
  if (!reversesCreateId && last && !last.sealed && !last.reversesCreateId && last.writer === writerId && ownedWriters.has(last.writer)) {
    const prevOps = last.ops;
    const wasPersisted = last.persisted;
    // (every change to a note carries its words: with whole batches of them waiting, this device would run out of space)
    const merged = splitOpsForWire([...last.ops, ...ops], MAX_OPS_BATCH_COUNT, MAX_OPS_BATCH_BYTES, pendingBatches.length > 2);
    if (!merged.length) return;
    last.ops = merged[0]!;
    const saved = saveBatchToDisk(last);
    if (!saved && wasPersisted) {
      last.ops = prevOps;
      last.persisted = true;
      last.sealed = true;
      for (const chunk of splitOpsForWire(ops)) {
        const b: PendingBatch = { ...nextBatchMeta(), ops: chunk, sealed: false, sent: false, persisted: false };
        pendingBatches.push(b);
        saveBatchToDisk(b);
      }
    } else {
      for (let i = 1; i < merged.length; i++) {
        const b: PendingBatch = { ...nextBatchMeta(), ops: merged[i]!, sealed: false, sent: false, persisted: false };
        pendingBatches.push(b);
        saveBatchToDisk(b);
      }
    }
  } else {
    for (const chunk of splitOpsForWire(ops)) {
      const b: PendingBatch = {
        ...nextBatchMeta(),
        ops: chunk,
        sealed: false,
        sent: false,
        persisted: false,
        ...(reversesCreateId ? { reversesCreateId } : {}),
      };
      pendingBatches.push(b);
      saveBatchToDisk(b);
    }
  }
  pumpBatches();
}

function ping() {
  const c = Math.max(Date.now(), lastPingC + 1);
  lastPingC = c;
  if (sendNow({ t: "ping", c })) pingMarks.set(c, performance.now());
}

export function sendRtc(to: string, data: any) {
  sendNow({ t: "rtc", to, data });
}

function wakeConnection(force = false) {
  if (identityFrozen) return;
  if (!force && document.visibilityState !== "visible") return;
  if (state.phase === "locked") return;
  if (ws?.readyState === WebSocket.OPEN) {
    activeCheck?.(Infinity);
    setTimeout(() => activeCheck?.(3000), 3200);
  } else if (!ws) {
    // Reconnect immediately instead of waiting out the exponential backoff timer
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    retry = 0;
    connect();
  }
}

window.addEventListener("online", () => wakeConnection(true));
document.addEventListener("visibilitychange", () => wakeConnection(false));

/**
 * The names this page went by before its line last dropped. The room may go on counting those in for a while, and
 * they are not another device of mine: nobody has taken up a phone and turned its camera on.
 */
const myOld = new Set<string>();

export function connect() {
  if (identityFrozen) return;
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;

  // did the last thing sent over the old line arrive? Counting it twice would double whatever was being written
  const asking = pendingBatches[0]?.sealed ? pendingBatches[0] : null;
  const url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws?page=${tabOwnerToken}${asking ? `&sent=${asking.writer}:${asking.seq}` : ""}`;
  const sock = new WebSocket(url);
  ws = sock;
  welcomed = false;
  let pinger: ReturnType<typeof setInterval> | undefined;
  let welcomeGuard: ReturnType<typeof setTimeout> | undefined;
  let pongGuard: ReturnType<typeof setTimeout> | undefined;
  let opened = false;
  let asked = 0; // when we last pinged and have heard no matching pong since (0: not waiting)

  // A line can die without closing (the laptop slept, the phone changed networks, or uplink died while downlink still works).
  // Only a matching pong clears `asked`, so incoming presence traffic can never mask a dead uplink.
  const check = (patience: number) => {
    if (ws !== sock || sock.readyState !== WebSocket.OPEN) return;
    if (asked && Date.now() - asked >= patience) return lost();
    if (!asked) {
      asked = Date.now();
      clearTimeout(pongGuard);
      if (Number.isFinite(patience)) {
        pongGuard = setTimeout(() => {
          if (asked) check(patience);
        }, patience + 200);
      }
    }
    ping();
  };
  const lost = () => {
    if (ws !== sock) return;
    sock.onclose = null;
    try {
      sock.close();
    } catch {}
    closed();
  };

  // Guard both the TCP/WS handshake AND receipt of `welcome`
  welcomeGuard = setTimeout(() => {
    if (ws === sock && !welcomed) lost();
  }, 8000);

  sock.onopen = () => {
    if (ws !== sock) return;
    opened = true;
    bestRtt = Infinity;
    activeCheck = check;
    activeLost = lost;
    ping();
    setTimeout(ping, 500);
    setTimeout(ping, 1400);
    pinger = setInterval(() => check(7000), 8000);
  };

  sock.onmessage = (e) => {
    if (ws !== sock || identityFrozen) return;
    let msg: ToClient;
    try {
      msg = JSON.parse(e.data) as ToClient;
    } catch {
      return;
    }
    switch (msg.t) {
      case "welcome": {
        clearTimeout(welcomeGuard);
        // Identity or room changed: use guarded reload (freeze transmissions if storage is full so prior edits never leak under new identity).
        if (state.me && (state.me !== msg.me || (currentRoomId && currentRoomId !== msg.roomId))) {
          safeReload("Your sign-in changed, and storage is full — save your unsynced edits before reloading.", true);
          return;
        }
        if (state.build && state.build !== msg.build) outdated = true;
        if (outdated && !activePhotoJobs && !picturesWaiting.length && reloadForUpdate()) return;
        welcomed = true;
        retry = 0; // (not any sooner: a room that opens the door only to shut it again is not to be knocked on without end)
        currentRoomId = msg.roomId;
        serverRev = msg.rev;
        const first = !state.arrived;
        const peers: Record<string, Presence> = {};
        if (state.session) myOld.add(state.session);
        for (const p of msg.peers) if (!myOld.has(p.session)) peers[p.session] = p;

        for (const b of pendingBatches) {
          b.sent = false;
          b.landed = !!msg.have && b === asking;
        }
        const live = drainCoalesce();
        if (live.length) {
          for (const chunk of splitOpsForWire(live)) {
            const b: PendingBatch = { ...nextBatchMeta(), ops: chunk, sealed: false, sent: false, persisted: false };
            pendingBatches.push(b);
            saveBatchToDisk(b, msg.roomId, msg.me);
          }
        }

        const before = baseDoc;
        baseDoc = msg.doc;
        const projected = projectDoc(msg.me) ?? msg.doc;
        if (state.doc) forgetSpoiltUndo(state.doc, projected);
        set({
          phase: "in",
          roomId: msg.roomId,
          me: msg.me,
          session: msg.session,
          people: msg.people,
          doc: projected,
          peers,
          ice: msg.ice,
          relayOnly: !!msg.relayOnly,
          activities: msg.activities,
          asks: msg.asks ?? [],
          helper: msg.helper ?? state.helper, // (just started, the room may not have looked yet)
          helperOf: msg.helperOf ?? null,
          actOrigin: msg.actOrigin,
          clock: state.clock || msg.now - Date.now(),
          build: msg.build,
          ...(first ? { arrived: Date.now(), fresh: leftForMe(msg.doc, msg.me, msg.roomId) } : { fresh: [...state.fresh, ...newSince(before, msg.doc, msg.me)] }),
        });
        document.title = projected.name;
        if (first && !remembered) lookAtThem(projected, msg.me);
        if (!msg.people[msg.me].tz) sayZone();
        if (document.visibilityState === "visible") rememberSeen();
        persistAllPending(msg.roomId, msg.me);
        pumpBatches();
        void recoverAbandonedWriters(msg.roomId, msg.me);
        hangWaiting();
        lastPresence = {};
        presence({ ...onAir(), touch: matchMedia("(pointer: coarse)").matches, ...(state.focus ? { focus: state.focus } : {}) });
        announceView();
        for (const h of peerHandlers) h();
        break;
      }
      case "ice": {
        set({ ice: msg.ice });
        break;
      }
      case "ops": {
        if (!baseDoc) break;
        // Detect dropped broadcasts via server revision gaps and force an authoritative resync
        if (typeof msg.rev === "number") {
          if (msg.rev > serverRev + 1) return lost();
          if (msg.rev <= serverRev) break;
          serverRev = msg.rev;
        }
        let nextBase = baseDoc;
        for (const op of msg.ops) nextBase = applyOp(nextBase, op, msg.by, msg.now).doc;
        if (nextBase === baseDoc) break;
        baseDoc = nextBase;
        const before = state.doc;
        syncProjectedState();
        // (what was asked for in your name is your own doing: what you did before it can still be taken back after it)
        if (before && state.doc && !(msg.by === state.me && !msg.session)) forgetSpoiltUndo(before, state.doc);
        break;
      }
      case "ack": {
        const head = pendingBatches[0];
        if (!head || head.cid !== msg.cid || !head.sent) break;
        // Require a valid safe integer revision matching the exact expected value before retiring the batch.
        const mutated = msg.changed !== undefined ? !!msg.changed : !msg.duplicate && msg.ops.length > 0;
        const expectedRev = mutated ? serverRev + 1 : serverRev;
        if (typeof msg.rev !== "number" || !Number.isSafeInteger(msg.rev) || msg.rev !== expectedRev) {
          return lost();
        }
        clearAckGuard();
        serverRev = msg.rev;
        if (state.cantSave) set({ cantSave: false });

        // Apply singleton remaps ONLY to successor batches (never mutating head on disk!).
        // Retain head on disk if any dependent remap save fails so the remap source is never lost.
        let nextSel = state.selected;
        let nextEdit = state.editing;
        let nextFocus = state.focus;
        const focusChanged = !!(msg.remaps && nextFocus && msg.remaps[nextFocus]);
        let remapsSaved = true;
        if (msg.remaps) {
          remapsSaved = applyRemapsLocally(msg.remaps, true);
          if (nextSel && msg.remaps[nextSel]) nextSel = msg.remaps[nextSel]!;
          if (nextEdit && msg.remaps[nextEdit]) nextEdit = msg.remaps[nextEdit]!;
          if (nextFocus && msg.remaps[nextFocus]) nextFocus = msg.remaps[nextFocus]!;
        }
        pendingBatches.shift();
        if (remapsSaved) removeBatchFromDisk(head);
        if (!pendingBatches.length && remapsSaved && state.storageWarning) set({ storageWarning: false });

        if (!baseDoc || !state.me) {
          pumpBatches();
          break;
        }
        if (!msg.duplicate) {
          let nextBase = baseDoc;
          for (const op of msg.ops) nextBase = applyOp(nextBase, op, state.me, msg.now).doc;
          if (msg.fixes?.length) nextBase = applyFixesTo(nextBase, msg.fixes);
          baseDoc = nextBase;
        }
        syncProjectedState({ selected: nextSel, editing: nextEdit, focus: nextFocus });
        for (const id of refusedState(head.ops, msg.fixes ?? [])) for (const h of refusedHandlers) h(id);
        if (focusChanged) presence({ focus: nextFocus });
        pumpBatches();
        break;
      }
      case "unsaved": {
        const head = pendingBatches[0];
        if (!head || head.cid !== msg.cid || !head.sent) break;
        clearAckGuard();
        set({ cantSave: true });
        setTimeout(() => {
          if (ws !== sock) return; // (a new line starts by sending what waits)
          head.sent = false;
          pumpBatches();
        }, 10_000);
        break;
      }
      case "fix": {
        if (!baseDoc) break;
        baseDoc = applyFixesTo(baseDoc, [{ id: msg.id, obj: msg.obj, soft: msg.soft }]);
        syncProjectedState();
        break;
      }
      case "peer": {
        if (myOld.has(msg.p.session)) break;
        const fresh = !state.peers[msg.p.session];
        set({ peers: { ...state.peers, [msg.p.session]: msg.p } });
        if (state.following === msg.p.session) followView(msg.p);
        if (fresh) for (const h of peerHandlers) h();
        break;
      }
      case "gone": {
        const peers = { ...state.peers };
        delete peers[msg.session];
        const remote = { ...state.remote };
        delete remote[msg.session];
        set({ peers, remote, following: state.following === msg.session ? null : state.following });
        for (const h of peerHandlers) h();
        break;
      }
      case "bubble":
        if (msg.b.user === state.me) heardMyself(msg.b.text);
        addBubble(msg.b);
        break;
      case "rtc":
        for (const h of rtcHandlers) h(msg.from, msg.user, msg.data);
        break;
      case "pong": {
        const sentAt = pingMarks.get(msg.c);
        if (sentAt === undefined) break;
        asked = 0;
        clearTimeout(pongGuard);
        for (const k of pingMarks.keys()) if (k <= msg.c) pingMarks.delete(k);
        const rtt = performance.now() - sentAt;
        const clock = msg.now + rtt / 2 - Date.now();
        // The quickest answer says it best. But two answers can only differ by more than the time they took if one of
        // the clocks was put right in between, and then the old one is worth nothing.
        if (rtt <= bestRtt || Math.abs(clock - state.clock) > rtt + 2) {
          bestRtt = rtt;
          set({ clock });
        }
        break;
      }
      case "activities":
        set({ activities: msg.activities });
        break;
      case "pose":
        if (state.focus) lookCloser(null);
        set({ pose: { by: msg.by, at: msg.at, mine: msg.session === state.session }, panel: null, selected: null });
        break;
      case "music":
        for (const h of musicHandlers) h(msg.m);
        break;
      case "people":
        set({ people: msg.people });
        break;
      case "ask":
        // what you asked for in words is a step of yours like any other, from when it is done
        if (msg.ask.by === state.me && msg.ask.back && !msg.down && state.asks.some((a) => a.id === msg.ask.id && a.state === "waiting")) undoStack.push({ ops: [], ask: msg.ask.id });
        set({ asks: [...state.asks.filter((a) => a.id !== msg.ask.id), ...(msg.down ? [] : [msg.ask])].sort((p, q) => p.at - q.at) });
        break;
      case "helper":
        set({ helper: msg.ready, helperOf: msg.of });
        break;
    }
  };

  const closed = () => {
    clearInterval(pinger);
    clearTimeout(welcomeGuard);
    clearTimeout(pongGuard);
    clearAckGuard();
    if (activeCheck === check) activeCheck = null;
    if (activeLost === lost) activeLost = null;
    if (ws !== sock) return;
    ws = null;
    welcomed = false;
    pingMarks.clear();
    // Mark in-flight batches unsent on this socket, while keeping `sealed = true` immutable so new offline edits never mutate them.
    for (const b of pendingBatches) b.sent = false;
    const liveOps = drainCoalesce();
    if (liveOps.length) enqueueOps(liveOps);
    else persistAllPending();

    if (!opened && (state.phase === "away" || (state.phase === "connecting" && retry === 0))) {
      // could be a closed door rather than a dropped line: ask plainly
      fetch("/api/link")
        .then((r) => {
          if (r.status !== 401) return;
          // (Somebody whose link was replaced while they were in the room comes to the closed door by starting the page again:
          // that lets go of the camera, and what was not sent yet waits on this device.)
          if (state.phase === "away") safeReload("Your sign-in changed, and storage is full — save unsynced edits before reloading.", true);
          else set({ phase: "locked" });
        })
        .catch(() => {});
    }
    if (state.phase === "in") set({ phase: "away", peers: {}, remote: {} });
    takeBack();
    for (const h of peerHandlers) h();
    if (state.phase === "locked") return;
    retry += 1;
    const delay = Math.min(4000, 250 * 2 ** Math.min(retry - 1, 4));
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      connect();
    }, delay);
  };
  sock.onclose = closed;
}

// ---------------------------------------------------------------- your hour

// Your side of the wall is at the hour of the device you are using. A computer left on at home has nothing to say about
// it, even if it was the last to find the room again: a device speaks up when it is touched.
function sayZone() {
  const tz = deviceZone();
  if (tz && state.me && state.phase === "in" && state.people?.[state.me].tz !== tz) sendNow({ t: "zone", tz });
}
window.addEventListener("pointerdown", sayZone);
window.addEventListener("keydown", sayZone);

// ---------------------------------------------------------------- what was left for you

// Each device remembers when it last looked in, and only on the device itself: the room is never told,
// so nobody can see when the other was here.
const seenKey = (roomId: string | null = currentRoomId, me: UserId | null = state.me) => (roomId && me ? `room-seen:${roomId}:${me}` : "room-seen");

function leftForMe(doc: Doc, me: UserId, roomId: string | null = currentRoomId): string[] {
  let since = NaN;
  try {
    since = Number(localStorage.getItem(seenKey(roomId, me)) ?? localStorage.getItem("room-seen") ?? NaN);
  } catch {}
  if (!Number.isFinite(since)) return [];
  return Object.values(doc.objects)
    .filter((o) => o.by !== me && !o.boxed && o.type !== "tile" && o.type !== "piece" && o.at > since)
    .map((o) => o.id);
}

/** The same for a page that was open all along, but asleep or out of reach. */
function newSince(before: Doc | null, doc: Doc, me: UserId): string[] {
  return Object.values(doc.objects)
    .filter((o) => o.by !== me && !o.boxed && o.type !== "tile" && o.type !== "piece" && before && !Object.hasOwn(before.objects, o.id))
    .map((o) => o.id);
}

function rememberSeen() {
  if (state.phase !== "in" || !currentRoomId || !state.me) return;
  try {
    localStorage.setItem(seenKey(currentRoomId, state.me), String(now()));
  } catch {}
}
setInterval(() => document.visibilityState === "visible" && rememberSeen(), 20000);
window.addEventListener("pagehide", rememberSeen);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") rememberSeen();
});

/** You have seen it now. */
export function noticed(id: string) {
  if (state.fresh.includes(id)) set({ fresh: state.fresh.filter((x) => x !== id) });
}

/** Start or stop decorating, on this device. */
export function decorate(on: boolean) {
  // (words that were begun stay, and with them the spot they are about)
  set({ decorating: on, panel: null, editing: null, selected: null, spot: state.asking ? state.spot : null });
}

/** Move along the sofa: `place` in room units, or null for your usual place. `way`: only to make way for what hangs there. */
export function sitAt(place: number | null, way = false) {
  set({ place, way });
  presence(onAir());
}

/** Sit down at the table, or go back to the window. The device remembers which you like. */
export function sit(seat: boolean) {
  set({ seat, unable: null });
  presence(onAir());
  try {
    localStorage.setItem("room-seat", seat ? "yes" : "no");
  } catch {}
}

// ---------------------------------------------------------------- presence

/** What the room is told about this device's camera, microphone and window. Nobody sits at the table with the camera turned away from them. */
export function onAir(s: State = state) {
  return { cam: s.cam && !s.camHeld, mic: s.mic && !s.micHeld, seat: s.seat && !s.rear, place: s.place, way: s.way, plain: !!s.unable, show: s.showId, hand: s.hand };
}

let lastPresence: Record<string, any> = {};
let presenceQueue: Record<string, any> = {};
let presenceTimer: ReturnType<typeof setTimeout> | null = null;
const URGENT_PRESENCE = new Set(["cam", "mic", "seat", "plain", "show", "hand", "focus", "typing", "touch"]);

function samePresenceVal(a: any, b: any): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== "object" || typeof b !== "object") return false;
  if ("x" in a && "x" in b) return a.x === b.x && a.y === b.y;
  if ("cx" in a && "cx" in b) return a.cx === b.cx && a.cy === b.cy && a.w === b.w && a.h === b.h;
  return false;
}

function flushPresence() {
  if (presenceTimer) {
    clearTimeout(presenceTimer);
    presenceTimer = null;
  }
  const q = presenceQueue;
  if (!Object.keys(q).length) return;
  presenceQueue = {};
  if (sendNow({ t: "presence", p: q })) Object.assign(lastPresence, q);
}

let pointer: Presence["cursor"] = null;
/** Where this device's own pointer is in the room. */
export const myPointer = () => pointer;

export function presence(p: Partial<Omit<Presence, "session" | "user">>) {
  if ("cursor" in p) pointer = p.cursor ?? null;
  let urgent = false;
  let alone = true;
  for (const _ in state.peers) {
    alone = false;
    break;
  }
  for (const [k, v] of Object.entries(p)) {
    if (k === "cursor" && alone && !lastPresence.cursor && !Object.hasOwn(presenceQueue, "cursor")) continue;
    const current = Object.hasOwn(presenceQueue, k) ? presenceQueue[k] : lastPresence[k];
    if (samePresenceVal(current, v)) continue;
    if (samePresenceVal(lastPresence[k], v)) {
      delete presenceQueue[k];
      continue;
    }
    presenceQueue[k] = v;
    if (URGENT_PRESENCE.has(k)) urgent = true;
  }
  if (!Object.keys(presenceQueue).length) {
    if (presenceTimer) {
      clearTimeout(presenceTimer);
      presenceTimer = null;
    }
    return;
  }
  if (urgent) return flushPresence();
  if (presenceTimer) return;
  presenceTimer = setTimeout(flushPresence, 33);
}

// ---------------------------------------------------------------- changing the room

interface Undo {
  ops: Op[];
  createdId?: string;
  /** it was asked for in words (decorate/asking.ts): the room itself knows how to take that back */
  ask?: string;
}
const undoStack: Undo[] = [];
const coalesce = new Map<string, Op>();
let coalesceTimer: ReturnType<typeof setTimeout> | null = null;

// Newly created blank notes that have never held text; only these auto-discard if left blank on blur.
const drafts = new Set<string>();
export const isDraft = (id: string) => drafts.has(id);
export const clearDraft = (id: string) => void drafts.delete(id);

function drainCoalesce(): Op[] {
  if (coalesceTimer) clearTimeout(coalesceTimer);
  coalesceTimer = null;
  if (!coalesce.size) return [];
  const ops = [...coalesce.values()];
  coalesce.clear();
  return ops;
}

export function flush() {
  const ops = drainCoalesce();
  if (ops.length) enqueueOps(ops);
}

/**
 * A place in the order of all that is done on this device, and whether everything before it has reached the room. (When
 * the room has no space to save in, nothing gets there, and there is no use in waiting for it.)
 */
export const placeInOrder = (): number => (flush(), nextOrd());
export const isReached = (ord: number): boolean => state.cantSave || !(recoveringAbandoned || pendingBatches.some((b) => b.ord < ord));

window.addEventListener("pagehide", () => {
  flush();
  persistAllPending();
  releaseLeases();
});
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") {
    flush();
    persistAllPending();
  }
});

/**
 * Change the room: at once on this screen, then on the server and the other screen.
 * `live` marks in-between changes (mid-drag, mid-typing) that only the latest of matters.
 */
export function change(ops: Op[], opts: { live?: boolean; undo?: Op[]; createdId?: string; reversesCreateId?: string } = {}): boolean {
  if (!state.doc || !state.me || identityFrozen) return false;
  const normalized = ops.map(normalizeOpForWire);
  let doc = state.doc;
  const t = now();
  let anyOk = false;
  let failReason: string | undefined;
  const validOps: Op[] = [];
  for (const op of normalized) {
    if (tooBig(op)) {
      failReason = "too large";
      continue;
    }
    const res = applyOp(doc, op, state.me, t);
    if (res.ok) {
      doc = res.doc;
      anyOk = true;
      validOps.push(op);
    } else if (!failReason) {
      failReason = res.reason;
    }
  }
  if (!anyOk) {
    if (failReason === "room is full") toast("The room is full.");
    else if (failReason === "too large") toast("That change is too large to send.");
    return false;
  }
  set({ doc });
  if (opts.undo) {
    undoStack.push({ ops: opts.undo, ...(opts.createdId ? { createdId: opts.createdId } : {}) });
    if (undoStack.length > 60) undoStack.shift();
  }
  if (opts.live) {
    for (const op of validOps) {
      const key = op.op === "patch" && !op.expected ? `${op.id}:${op.set ? "g" : ""}${op.props ? "p" : ""}${op.state ? "s" : ""}` : newId("k");
      const prev = coalesce.get(key);
      if (prev && prev.op === "patch" && op.op === "patch" && !canJoin(prev, op)) flush(); // what was waiting goes first, on its own
      const waiting = coalesce.get(key);
      const both = waiting && waiting.op === "patch" && op.op === "patch" ? mergePatch(waiting, op) : op;
      if (both !== op && tooBig(both)) {
        flush(); // too much to send as one: what was waiting goes first
        coalesce.set(key, op);
      } else coalesce.set(key, both);
    }
    coalesceTimer ??= setTimeout(flush, 40);
  } else {
    flush();
    enqueueOps(validOps, opts.reversesCreateId);
  }
  return true;
}

export const noLine = () => toast("no line to the room just now. it is on its way back");

/** Take back what was asked for in words. False if there is no line to the room. */
export function undoAsk(id: string): boolean {
  const sent = state.phase === "in" && sendNow({ t: "ask-undo", id });
  if (!sent) noLine();
  return sent;
}

export function undo() {
  // (a step that can no longer be taken back, because the thing is gone, is passed over)
  // (and so is one that would change nothing: a press of undo always does something one can see)
  for (let u = undoStack.pop(); u; u = undoStack.pop()) {
    const { ask, ops, createdId } = u;
    if (!ask) {
      const was = state.doc;
      if (change(ops, createdId ? { reversesCreateId: createdId } : undefined) && state.doc !== was) return;
    } else if (state.asks.some((a) => a.id === ask && a.back)) {
      // (nor is one that was taken back or taken down on its slip. With no line it stays the next one)
      if (!undoAsk(ask)) undoStack.push(u);
      return;
    }
  }
}

/**
 * Undo takes back what I did, not what the other person did since. If they moved a thing after me, or put it away or
 * took it out, my step no longer counts for that thing; and a note I made stays once they have written in it.
 */
function forgetSpoiltUndo(before: Doc, after: Doc) {
  for (let i = undoStack.length - 1; i >= 0; i--) {
    const u = undoStack[i]!;
    u.ops = u.ops.filter((op) => {
      if (op.op === "look") return !Object.keys(op.set).some((k) => before.look[k as keyof Look] !== after.look[k as keyof Look]);
      if (op.op !== "patch") return true;
      const [p, q] = [before.objects[op.id], after.objects[op.id]];
      if (!p || !q || p === q) return true;
      // (where furniture stands and how it looks is in its props)
      if (p.type === "piece" && (!p.boxed !== !q.boxed || Object.keys(op.props ?? {}).some((k) => p.props[k] !== q.props[k]))) return false;
      if (!op.set) return true;
      const moved = (["x", "y", "w", "h", "rot"] as const).some((k) => p[k] !== q[k]);
      const boxed = !p.boxed !== !q.boxed;
      const written = p.type === "note" && p.props.text !== q.props.text;
      return !("boxed" in op.set ? boxed || (u.createdId && (moved || written)) : boxed || moved);
    });
    if (!u.ops.length && !u.ask) undoStack.splice(i, 1);
  }
}

/** A good place to put something new: near the middle of what this device is looking at. */
function lookedAt() {
  const jitter = () => (Math.random() - 0.5) * 60;
  return { x: state.view.cx + jitter(), y: Math.min(state.view.cy, 560) + jitter() };
}
function landing(w: number, h: number, at?: { x: number; y: number }) {
  const c = at ?? lookedAt();
  return { x: c.x - w / 2, y: c.y - h / 2 };
}

type Rect = { x: number; y: number; w: number; h: number; tile?: boolean };
const overlap = (a: Rect, b: Rect) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

function takenRects(ignore: string[], also: Rect[]): Rect[] {
  const out: Rect[] = [];
  for (const o of Object.values(state.doc?.objects ?? {})) {
    if (!o.boxed && !ignore.includes(o.id) && (o.type === "tile" || o.type === "activity")) {
      // a face hangs in a window: its frame, and the name and hour written above it, count as part of it
      if (o.type === "tile") out.push({ x: o.x - 28, y: o.y - 74, w: o.w + 56, h: o.h + 74 + 40, tile: true });
      else out.push({ x: o.x, y: o.y, w: o.w, h: o.h });
    }
  }
  for (const r of also) out.push(r);
  return out;
}

/**
 * Where a big thing (a board, a film) can go without sitting on a face or on another big thing.
 * It stays as close to `want` (its centre) as it can; if the wall is full it takes the least crowded spot,
 * and `clash` says how much of it still lies over something (0 when it is in the clear).
 */
function spotFor(w: number, h: number, want: { x: number; y: number }, taken: Rect[], lowest = ROOM_H - 12) {
  let best = want;
  let bestCost = Infinity;
  let clash = Infinity;
  const top = Math.min(104, Math.max(10, FLOOR_Y - h));
  const bottom = Math.max(top, lowest - h);
  const maxX = ROOM_W - w - 20;
  const hw = w / 2;
  const hh = h / 2;
  for (let y = top; y <= bottom; y += 11) {
    const cy = y + hh;
    const dy = (cy - want.y) * 1.4;
    const floorCost = Math.max(0, y + h - (FLOOR_Y - 14)) * 0.8;
    if (floorCost >= bestCost) continue;
    for (let x = 20; x <= maxX; x += 20) {
      const cx = x + hw;
      let cost = Math.hypot(cx - want.x, dy) * 0.6 + floorCost;
      if (cost >= bestCost) continue;
      let over = 0;
      // never over a face if it can be helped
      for (let i = 0; i < taken.length; i++) {
        const t = taken[i]!;
        const ox = Math.min(x + w, t.x + t.w) - Math.max(x, t.x);
        if (ox <= 0) continue;
        const oy = Math.min(y + h, t.y + t.h) - Math.max(y, t.y);
        if (oy <= 0) continue;
        const a = ox * oy;
        over += a;
        cost += a * (t.tile ? 0.4 : 0.05);
        if (cost >= bestCost) break;
      }
      if (cost < bestCost) {
        bestCost = cost;
        clash = over;
        best = { x: cx, y: cy };
      }
    }
  }
  return { ...best, clash };
}

export function freeSpot(w: number, h: number, want: { x: number; y: number }, ignore: string[] = [], also: Rect[] = []): { x: number; y: number } {
  const { x, y } = spotFor(w, h, want, takenRects(ignore, also));
  return { x, y };
}

/**
 * A film is coming to `film`: whatever big thing is in its way steps aside. When the wall has no room for it
 * at its own size (a chess board between two faces and a film has none), it gets smaller until it is in the
 * clear, resting on the floor under a face rather than half hidden. Returns the moves and how to undo them.
 */
function makeRoomFor(film: Rect, filmId?: string): { aside: Op[]; back: Op[] } {
  const aside: Op[] = [];
  const back: Op[] = [];
  const settled: Rect[] = [film];
  for (const o of Object.values(state.doc?.objects ?? {})) {
    if (o.boxed || o.id === filmId || o.type !== "activity" || overlap(o, film) < o.w * o.h * 0.2) continue;
    const want = { x: o.x + o.w / 2, y: o.y + o.h / 2 };
    const taken = takenRects(filmId ? [o.id, filmId] : [o.id], settled);
    let to: Rect | null = null;
    for (let k = 1; k > 0.49; k -= 0.05) {
      const w = Math.round(o.w * k);
      const h = Math.round(o.h * k);
      const c = spotFor(w, h, want, taken, FLOOR_Y + 60);
      to = { x: c.x - w / 2, y: c.y - h / 2, w, h };
      if (c.clash === 0) break;
    }
    if (!to) continue;
    settled.push(to);
    aside.push({ op: "patch", id: o.id, set: to });
    back.push({ op: "patch", id: o.id, set: { x: o.x, y: o.y, w: o.w, h: o.h } });
  }
  return { aside, back };
}

type New = Pick<Obj, "type" | "w" | "h" | "props"> & { rot?: number };

function put(partial: New, at?: { x: number; y: number }, pick = true): string | null {
  return putAll([{ ...partial, ...landing(partial.w, partial.h, at) }], pick);
}

/** Several things that belong together: all of them go up or none, and one undo takes them away again. The last one lies on top. */
function putAll(list: (New & { x: number; y: number })[], pick = true): string | null {
  if (!state.me || !state.doc) return null;
  if (Object.keys(state.doc.objects).length + list.length > LIMITS.objects) {
    toast("The room is full.");
    return null;
  }
  const by = state.me;
  const objs = list.map((o): Obj => ({ id: newId(), v: 1, rot: 0, z: 0, by, at: now(), boxed: null, ...o }));
  const { id } = objs[objs.length - 1]!;
  if (!change(objs.map((obj) => ({ op: "put", obj })), { undo: objs.map((o) => ({ op: "patch", id: o.id, set: { boxed: 1 } })), createdId: id })) return null;
  if (pick) set({ selected: id, panel: null });
  return id;
}

const tilt = () => Math.round((Math.random() - 0.5) * 8);

/** A long letter, in as many pieces as it takes, each ending where a paragraph, a line or at least a word does. */
export function inPieces(text: string, most = LIMITS.noteText): string[] {
  const out: string[] = [];
  let rest = text;
  while (rest.length > most) {
    const from = most / 2; // (rather a shorter end than a page of three words)
    const cuts = ["\n\n", "\n", " "].map((s) => rest.lastIndexOf(s, most)).filter((i) => i > from);
    const cut = cuts[0] ?? (/[\ud800-\udbff]/.test(rest[most - 1]!) ? most - 1 : most);
    out.push(rest.slice(0, cut).trimEnd());
    rest = rest.slice(cut).trimStart();
  }
  return [...out, rest];
}

/** A letter of more pages than this is something else, pasted by accident, and would cover the wall. */
const MOST_PAGES = 10;

export function addNote(text = "", at: { x: number; y: number } = lookedAt()): string | null {
  const pieces = inPieces(text.replace(/\r\n?/g, "\n"));
  if (pieces.length > MOST_PAGES) {
    toast("That is too long for the wall.");
    return null;
  }
  const pages = pieces.map((text, i) => {
    const big = text.length > 120;
    const letter = text.length > 450;
    const [w, h] = letter ? [340, 440] : big ? [280, 260] : [220, 190];
    return { type: "note" as const, w, h, ...landing(w, h, { x: at.x + i * 44, y: at.y + i * 34 }), rot: tilt(), props: { text, paper: 1 + Math.floor(Math.random() * 4) } };
  });
  const id = putAll(pages.reverse()); // the first page lies on top
  if (id && !text) {
    drafts.add(id);
    set({ editing: id });
  }
  return id;
}

export function addSticker(kind: string) {
  // One that was taken away is not in the box (Chrome.tsx), so it is used again: they would only pile up unseen.
  const old = things(state.doc, true).find((o) => o.type === "sticker" && o.by === state.me && o.props.kind === kind);
  if (old && state.doc) {
    const { id, x, y, w, h, rot } = old;
    const fresh = { w: 120, h: 120, rot: tilt(), ...landing(120, 120), z: topZ(state.doc) + 1, boxed: null };
    if (!change([{ op: "patch", id, set: fresh }], { undo: [{ op: "patch", id, set: { x, y, w, h, rot, boxed: 1 } }] })) return null;
    set({ selected: id, panel: null });
    return id;
  }
  return put({ type: "sticker", w: 120, h: 120, rot: tilt(), props: { kind } });
}

/** A film, or a window somebody is showing, is what the two of you came to look at: anything big in its way steps aside. */
const TAKES_THE_MIDDLE = new Set(["video", "window"]);

export function addActivity(info: ActivityInfo, firstState: Record<string, any> = {}, expectedState?: Record<string, any>): string | null {
  const existing = info.single ? Object.values(state.doc?.objects ?? {}).find((o) => o.type === "activity" && o.props.activity === info.id) : null;
  if (existing) {
    // there is only one of these: bring it back out, on top, where it was
    const room = TAKES_THE_MIDDLE.has(info.id) && existing.boxed ? makeRoomFor(existing, existing.id) : null;
    const hasState = Object.keys(firstState).length > 0;
    change([
      {
        op: "patch",
        id: existing.id,
        set: { boxed: null, z: topZ(state.doc!) + 1 },
        ...(hasState ? { state: firstState, ...(expectedState ? { expected: expectedState } : {}) } : {}),
      },
    ]);
    if (room?.aside.length) change(room.aside, { undo: room.back });
    set({ selected: existing.id, panel: null });
    goTo(existing.id);
    return existing.id;
  }
  const middle = { x: ROOM_W / 2, y: 112 + info.h / 2 }; // under the string of lamps
  if (!TAKES_THE_MIDDLE.has(info.id)) {
    const made = put({ type: "activity", w: info.w, h: info.h, props: { activity: info.id, state: firstState } }, freeSpot(info.w, info.h, middle));
    goTo(made);
    return made;
  }
  // a film takes the middle of the wall, and anything big that was there steps aside for it
  const film = { x: middle.x - info.w / 2, y: middle.y - info.h / 2, w: info.w, h: info.h };
  const { aside, back } = makeRoomFor(film);
  const id = put({ type: "activity", w: info.w, h: info.h, props: { activity: info.id, state: firstState } }, middle);
  if (id && aside.length) change(aside, { undo: back });
  goTo(id);
  return id;
}

/** Paste a YouTube link: the video appears in the middle for both, ready to play. */
export function watch(link: YouTubeLink): boolean {
  const info = state.activities.find((a) => a.id === "video");
  if (!info) return false;
  const existing = Object.values(state.doc?.objects ?? {}).find((o) => o.type === "activity" && o.props.activity === "video");
  const cur = existing?.props?.state;
  const expected =
    existing && cur && typeof cur === "object"
      ? {
          videoId: typeof cur.videoId === "string" ? cur.videoId : null,
          mid: typeof cur.mid === "string" && cur.mid.length > 0 ? cur.mid : null,
          v: typeof cur.v === "number" ? cur.v : null,
        }
      : undefined;
  return !!addActivity(info, { videoId: link.id, mid: newId("v").slice(0, 12), v: 1, playing: false, pos: link.start, at: now(), by: state.me }, expected);
}

// Bound concurrent photo decodes/uploads so multi-selecting phone photos never spikes mobile memory.
let activePhotoJobs = 0;
const photoWaiters: (() => void)[] = [];
async function withPhotoSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (activePhotoJobs >= 2) await new Promise<void>((r) => photoWaiters.push(r));
  activePhotoJobs += 1;
  try {
    return await fn();
  } finally {
    activePhotoJobs -= 1;
    const next = photoWaiters.shift();
    if (next) next();
    else if (outdated && !activePhotoJobs && !picturesWaiting.length) reloadForUpdate();
  }
}

/**
 * Can this file go up just as it is? A GIF, because it may move; and a small PNG or WebP with nothing in it but the
 * picture. A photo is always drawn afresh: the file also says when and exactly where it was taken, and the drawing does
 * not. (It goes by what is in the file: a photo that is called something.png is still a photo.)
 */
async function fineAsItIs(file: Blob, longest: number): Promise<boolean> {
  const read = async (part: Blob) => new TextDecoder("latin1").decode(await part.arrayBuffer());
  const start = await read(file.slice(0, 12));
  if (start.startsWith("GIF8")) return true;
  if (file.size > 3_000_000 || longest > 3000 || !/^.PNG|^RIFF[^]{4}WEBP/.test(start)) return false;
  return !/exif|XMP |adobe\.xmp/i.test(await read(file));
}

function seeThrough(g: CanvasRenderingContext2D): boolean {
  const { width, height } = g.canvas;
  for (let y = 0; y < height; y += 256) {
    const { data } = g.getImageData(0, y, width, Math.min(256, height - y));
    for (let i = 3; i < data.length; i += 4) if (data[i]! < 250) return true;
  }
  return false;
}

async function shrink(file: Blob): Promise<{ blob: Blob; ar: number }> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" } as any);
  } catch {
    bitmap = await createImageBitmap(file);
  }
  try {
    const ar = bitmap.width / bitmap.height;
    const longest = Math.max(bitmap.width, bitmap.height);
    if (await fineAsItIs(file, longest)) return { blob: file, ar };
    const k = Math.min(1, 2600 / longest);
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * k);
    canvas.height = Math.round(bitmap.height * k);
    const g = canvas.getContext("2d")!;
    g.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    try {
      // a JPEG would turn the see-through parts of a cut-out black (a browser that cannot make a WebP makes a PNG, which will do)
      const kind = file.type !== "image/jpeg" && seeThrough(g) ? "image/webp" : "image/jpeg";
      const blob = await new Promise<Blob>((ok, fail) => canvas.toBlob((b) => (b ? ok(b) : fail(new Error("could not read picture"))), kind, 0.9));
      return { blob, ar };
    } finally {
      // Release the canvas backing store immediately (important on iOS Safari)
      canvas.width = 0;
      canvas.height = 0;
    }
  } finally {
    bitmap.close();
  }
}

/** The room cannot be reached: not the picture's fault. */
class Away extends Error {}

async function sendPicture(path: string, body: Blob): Promise<Response> {
  if (body.size > LIMITS.pictureBytes) throw new Error("That picture is too large.");
  const res = await fetch(path, { method: "POST", headers: state.me ? { "x-room-member": state.me } : undefined, body }).catch(() => null);
  // (while the room's server restarts, whatever stands in front of it answers instead)
  if (!res || (res.status >= 502 && res.status <= 504)) throw new Away();
  if (!res.ok && res.status !== 409) throw new Error((await res.json().catch(() => null))?.error ?? "That picture couldn't be added.");
  return res;
}

/** Pictures added while the room was out of reach, and where they belong. Only this page knows of them. */
let picturesWaiting: { file: Blob; at: { x: number; y: number }; tries: number }[] = [];

function hangWaiting() {
  for (const { file, at, tries } of picturesWaiting.splice(0)) void addPhoto(file, at, tries);
}

/** `tries`: how often this one has been tried already */
export async function addPhoto(file: Blob, at: { x: number; y: number } = lookedAt(), tries = 0) {
  return withPhotoSlot(async () => {
    try {
      if (state.doc && Object.keys(state.doc.objects).length >= LIMITS.objects) {
        toast("The room is full.");
        return;
      }
      // what this browser cannot open, the computer the room lives on perhaps can
      const { blob, ar } = await shrink(file).catch(async () => shrink(await (await sendPicture("/api/readable", file)).blob()));
      const res = await sendPicture("/api/assets", blob);
      if (res.status === 409) {
        safeReload("Your sign-in changed, and storage is full — save unsynced edits before reloading.", true);
        return;
      }
      const { asset } = await res.json();
      const w = ar >= 1 ? 300 : 300 * ar;
      put({ type: "photo", w, h: w / ar, rot: tilt(), props: { asset, ar } }, at, !tries); // (one that comes up late does not take you away from what you are doing)
    } catch (e: any) {
      const here = state.phase === "in"; // the rest of the room is there, so it may only have been a moment
      if (!(e instanceof Away) || (here && tries >= 5)) return toast(e?.message || "That picture couldn't be added.");
      picturesWaiting.push({ file, at, tries: here ? tries + 1 : Math.max(tries, 1) });
      if (!tries) toast("The room can't be reached. The picture goes up when it is back, if you leave this page open.");
      if (here) setTimeout(hangWaiting, 5000);
    }
  });
}

/** A kavad is hung up as the photo it also is. `keep` is given the file, so that it need not be fetched again. */
export async function hangKavad(file: Blob, where: { w: number; h: number; x: number; y: number; at: number }, keep: (asset: string, file: Blob) => void): Promise<string | null> {
  const res = await sendPicture("/api/assets", file);
  if (!res.ok) return null;
  const { asset } = await res.json();
  keep(asset, file);
  return put({ type: "photo", w: where.w, h: where.h, rot: 0, props: { asset, ar: where.w / where.h, kavad: where.at } }, { x: where.x, y: where.y }, false);
}

const isPicture = (f: File) => f.type.startsWith("image/") || (!f.type && /\.(jpe?g|png|gif|webp|avif|heic|heif|tiff?|bmp)$/i.test(f.name));

/** A picture and nothing else. (Copied out of a document, words come with a picture of themselves.) */
export const onlyPicture = (data: DataTransfer | null) => !!data && [...data.files].some(isPicture) && !data.getData("text/plain");

/** What pasting does: a link becomes a video, a picture a photo, words a note. */
export function pasted(data: DataTransfer | null, at?: { x: number; y: number }): boolean {
  if (!data) return false;
  const files = [...data.files];
  if (files.length) {
    const pictures = files.filter(isPicture);
    // several at once do not land exactly on top of each other
    pictures.forEach((f, i) => void addPhoto(f, at && { x: at.x + i * 40, y: at.y + i * 30 }));
    if (pictures.length < files.length) toast("Only pictures can go on the wall.");
    return true;
  }
  const text = data.getData("text/plain");
  // (a key for the helper, meant for its field: on the wall it would be seen, kept, and copied every day)
  if (/^\s*sk-ant-\S+\s*$/.test(text)) {
    toast("That is a key, so it does not go on the wall. Its place is in the tray, while decorating.");
    return true;
  }
  const what = classifyPaste(text);
  if (what.kind === "video") return watch(what.link);
  if (what.kind === "note") {
    addNote(what.text, at);
    return true;
  }
  return false;
}

/** (the button for it is only there while decorating) */
export const takenAway = () => `taken away. ${state.decorating || matchMedia("(pointer: coarse)").matches ? "undo" : /Mac/.test(navigator.platform) ? "⌘Z" : "Ctrl+Z"} brings it back.`;

export function putAway(id: string) {
  const o = state.doc?.objects[id];
  if (!o || o.type === "tile") return;
  drafts.delete(id);
  change([{ op: "patch", id, set: { boxed: 1 } }], { undo: [{ op: "patch", id, set: { boxed: null } }] });
  set({ selected: null, editing: null, focus: state.focus === id ? null : state.focus });
  if (o.type === "sticker") toast(takenAway());
  else if (o.props.activity !== "window") toast("put in the drawer, in the box.");
}

/** `foot`: what each kind takes up of the table, for who knows it better than by its size (decorate/hands.ts). */
export function takeOut(id: string, foot: (kind: string) => Foot | null = () => null) {
  const o = state.doc?.objects[id];
  if (!state.doc || !o) return;
  // (furniture comes out where it stood, or beside what stands there by now)
  // (a cloth lies as it lay, over whatever stands there by now)
  const falls = (p: { kind?: unknown }) => !!PIECES[p.kind as string]?.falls;
  const at = isPiece(o) && !falls(o.props) ? beside(o.props, pieces(state.doc).map((q) => q.props as PieceProps).filter((p) => !falls(p)), foot) : null;
  const { u, v } = o.props;
  change([{ op: "patch", id, set: { boxed: null, z: topZ(state.doc) + 1 }, ...(at ? { props: { u: at.u, v: at.v } } : {}) }], { undo: [{ op: "patch", id, set: { boxed: 1 }, ...(at ? { props: { u, v } } : {}) }] });
  // (furniture is only ever in hand while decorating)
  set({ selected: state.doc.objects[id]!.type !== "piece" || state.decorating ? id : null, panel: null });
}

export function erase(id: string) {
  drafts.delete(id);
  change([{ op: "erase", id }]);
}

export function select(id: string | null) {
  if (id) noticed(id);
  if (state.selected === id) return;
  set({ selected: id, editing: null });
  const o = id ? state.doc?.objects[id] : null;
  if (o && state.doc) {
    const top = topZ(state.doc);
    if (o.z < top) change([{ op: "patch", id: o.id, set: { z: top + 1 } }]);
  }
}

export function lookCloser(id: string | null) {
  set({ focus: id });
  presence({ focus: id });
}

// ---------------------------------------------------------------- talking by typing

const timers = new Map<string, ReturnType<typeof setTimeout>>();

function addBubble(b: Bubble) {
  const kept = [...state.bubbles.filter((x) => x.user !== b.user).slice(-4), ...state.bubbles.filter((x) => x.user === b.user).slice(-2), b];
  const keptIds = new Set(kept.map((x) => x.id));
  for (const [id, t] of timers) {
    if (!keptIds.has(id)) {
      clearTimeout(t);
      timers.delete(id);
    }
  }
  set({ bubbles: kept });
  const life = Math.min(22000, 7000 + b.text.length * 90);
  timers.set(
    b.id,
    setTimeout(() => {
      timers.delete(b.id);
      set({ bubbles: state.bubbles.filter((x) => x.id !== b.id) });
    }, life),
  );
}

// What was typed counts as said once it has come back from the room. A line can be dead for a while before anyone
// notices, and words sent into it are gone: those go back into the typing bar, to be sent again or not.
const LONGEST_BUBBLE = 500; // the same as the server's
let unheard: { text: string; timer: ReturnType<typeof setTimeout> }[] = [];

export function say(text: string) {
  const t = text.trim();
  // (words taken back can be more than fits in one)
  for (const part of t.match(new RegExp(`\\S[^]{0,${LONGEST_BUBBLE - 1}}(?=\\s|$)|\\S{${LONGEST_BUBBLE}}`, "g")) ?? []) {
    unheard.push({ text: part.trim(), timer: setTimeout(takeBack, 16_000) }); // (a dead line is noticed within 15)
    if (!sendNow({ t: "bubble", text: part })) return takeBack();
  }
}

function heardMyself(text: string) {
  const i = unheard.findIndex((u) => u.text === text);
  if (i >= 0) clearTimeout(unheard.splice(i, 1)[0]!.timer);
}

function takeBack() {
  if (!unheard.length) return;
  for (const u of unheard) clearTimeout(u.timer);
  const words = unheard.map((u) => u.text).join(" ");
  unheard = [];
  set({ unsaid: [state.unsaid, words].filter(Boolean).join(" ") });
}

/** Keep something that was typed: it becomes a note on the wall. */
export function pinBubble(b: Bubble, at: { x: number; y: number }) {
  const t = timers.get(b.id);
  if (t) {
    clearTimeout(t);
    timers.delete(b.id);
  }
  addNote(b.text, at);
  set({ bubbles: state.bubbles.filter((x) => x.id !== b.id), editing: null });
}

// ---------------------------------------------------------------- small things

let toastId = 0;
export function toast(text: string) {
  const id = ++toastId;
  set({ toast: { id, text } });
  setTimeout(() => {
    if (state.toast?.id === id) set({ toast: null });
  }, 4200);
}

const roomThingsCache = new WeakMap<Doc, Obj[]>();
const boxedThingsCache = new WeakMap<Doc, Obj[]>();
const EMPTY_THINGS: Obj[] = [];
const EMPTY_IDS: string[] = [];

export function things(doc: Doc | null, boxed = false): Obj[] {
  if (!doc) return EMPTY_THINGS;
  const cache = boxed ? boxedThingsCache : roomThingsCache;
  let list = cache.get(doc);
  if (!list) {
    list = Object.values(doc.objects)
      .filter((o) => !!o.boxed === boxed)
      // Things in the room keep a fixed order on the page (stacking is done with z-index), because
      // moving an element mid-click loses the click, and moving a frame reloads whatever is playing in it.
      .sort((a, b) => (boxed ? (b.boxed ?? 0) - (a.boxed ?? 0) : a.at - b.at || (a.id < b.id ? -1 : 1)));
    cache.set(doc, list);
  }
  return list;
}

// O(1) freshness lookup cached per `fresh` array reference (eliminates O(N^2) selector fan-out).
const freshSetCache = new WeakMap<string[], Set<string>>();
export function isFresh(fresh: string[], id: string): boolean {
  if (!fresh.length) return false;
  let s = freshSetCache.get(fresh);
  if (!s) {
    s = new Set(fresh);
    freshSetCache.set(fresh, s);
  }
  return s.has(id);
}

// What hangs on the wall. (Furniture is painted with the room: see `pieces`.)
// Stable ordered ID list for active room objects: zero string allocations, zero sorting on drag frames.
let lastRoomIdsDoc: Doc | null = null;
let lastRoomIds: string[] = EMPTY_IDS;
let lastRoomAts: number[] = [];
export function roomIds(doc: Doc | null): string[] {
  if (!doc) return EMPTY_IDS;
  if (doc === lastRoomIdsDoc) return lastRoomIds;
  let unboxedCount = 0;
  for (const k in doc.objects) {
    if (!doc.objects[k]!.boxed && doc.objects[k]!.type !== "piece") unboxedCount += 1;
  }
  let same = unboxedCount === lastRoomIds.length;
  if (same) {
    for (let i = 0; i < lastRoomIds.length; i++) {
      const o = doc.objects[lastRoomIds[i]!];
      if (!o || o.boxed || o.at !== lastRoomAts[i]) {
        same = false;
        break;
      }
    }
  }
  lastRoomIdsDoc = doc;
  if (same) return lastRoomIds;

  const list = things(doc, false).filter((o) => o.type !== "piece");
  const ids = new Array<string>(list.length);
  const ats = new Array<number>(list.length);
  for (let i = 0; i < list.length; i++) {
    ids[i] = list[i]!.id;
    ats[i] = list[i]!.at;
  }
  lastRoomIds = ids;
  lastRoomAts = ats;
  return ids;
}

/** The furniture that is out in the room, from the back to the front. */
const piecesCache = new WeakMap<Doc, Obj[]>();
export function pieces(doc: Doc | null): Obj[] {
  if (!doc) return EMPTY_THINGS;
  let list = piecesCache.get(doc);
  if (!list) {
    list = things(doc, false)
      .filter((o) => o.type === "piece" && !!PIECES[o.props.kind]) // (a kind from a newer release is left alone)
      .sort((a, b) => (a.props.on === "wall" ? 0 : a.props.v) - (b.props.on === "wall" ? 0 : b.props.v) || a.z - b.z);
    piecesCache.set(doc, list);
  }
  return list;
}

const boxedCountCache = new WeakMap<Doc, number>();
export function countBoxed(doc: Doc | null): number {
  if (!doc) return 0;
  let n = boxedCountCache.get(doc);
  if (n === undefined) {
    n = 0;
    for (const k in doc.objects) if (doc.objects[k]!.boxed) n += 1;
    boxedCountCache.set(doc, n);
  }
  return n;
}

export { isFilm };

const cinemaCache = new WeakMap<Doc, boolean>();
export function isCinema(doc: Doc | null): boolean {
  if (!doc) return false;
  let on = cinemaCache.get(doc);
  if (on === undefined) {
    on = false;
    for (const k in doc.objects) {
      if (isFilm(doc.objects[k]!)) {
        on = true;
        break;
      }
    }
    cinemaCache.set(doc, on);
  }
  return on;
}

// Showing a window: any tab, window or screen of this computer, live on the wall for both of you, with its sound.
// The picture goes over the call. What hangs on the wall is an ordinary thing in the room, so either of you can move it,
// and it is only out while somebody is showing something. Nothing of it is ever kept.
import type { Doc, Obj, UserId } from "../shared/doc";
import { newId, ROOM_W, topZ } from "../shared/doc";
import { carryAsFilm, carryWindow } from "./call";
import { shapeFor, STRIP } from "./picture";
import { addActivity, change, get, onAir, onQuarantine, other, presence, set, subscribe, toast, type State } from "./store";

/** A device that has gone quiet may only be reconnecting, so its window is put away after a moment, not at once. */
const PATIENCE = 4000;

/** Some browsers (all the ones on Android) cannot show a window. They can still see one. */
export const canShow = () => typeof navigator.mediaDevices?.getDisplayMedia === "function";

const found = new WeakMap<Doc, Obj | null>();
/** The one window in the room, out or put away. */
export function windowIn(doc: Doc | null): Obj | null {
  if (!doc) return null;
  let o = found.get(doc);
  if (o === undefined) {
    o = null;
    // (the last: when both of you show the first one ever at the same moment, there are two until the room has settled it)
    for (const x of Object.values(doc.objects)) if (x.type === "activity" && x.props.activity === "window") o = x;
    found.set(doc, o);
  }
  return o;
}

export interface Shower {
  user: UserId;
  /** null when it is this device */
  session: string | null;
}
/**
 * Whose window is on the wall right now. Each showing has an id, said twice: by the device ("I am showing this") and by
 * the thing on the wall ("this is what hangs here"). It is only there when the two agree, and since the wall can only
 * say one, the last to start has it.
 */
export function shownBy(s: State): Shower | null {
  const o = windowIn(s.doc);
  const id = o && !o.boxed ? o.props.state?.id : null;
  if (!id || !s.me) return null;
  if (s.showId === id) return { user: s.me, session: null };
  let by: Shower | null = null;
  // (the last: a device whose line has dropped and come back may still be counted in as it was before, too)
  for (const k in s.peers) if (s.peers[k]!.show === id) by = { user: s.peers[k]!.user, session: s.peers[k]!.session };
  return by;
}

/** What the browser is asked for. A tab is offered first: it shows nothing else by accident, and always has its sound. */
const ASK = {
  video: { displaySurface: "browser", width: { max: 2560 }, height: { max: 1600 }, frameRate: { ideal: 30, max: 30 } },
  // what comes out of a film is not a voice to be cleaned up, and the other person's own voice must not go back to them
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, restrictOwnAudio: true },
  selfBrowserSurface: "exclude",
  surfaceSwitching: "include",
  systemAudio: "include",
  windowAudio: "system",
} as DisplayMediaStreamOptions;

let asking = false;
let starting = false;
/** The connection to the room in which the window was last seen on the wall. */
let hungIn: string | null = null;
let film = false;

/** Only ever from a press of a button: the browser then asks the person what they want to show. */
export async function showWindow() {
  const info = get().activities.find((a) => a.id === "window");
  if (!info || asking) return;
  asking = true;
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(ASK);
  } catch (e: any) {
    // changing your mind is not a mistake, so nothing is said about it
    if (e?.name === "NotAllowedError" && /system/i.test(e?.message ?? "")) toast("This computer does not let the browser show its windows. You can allow it in the computer's privacy settings.");
    else if (e?.name !== "NotAllowedError" && e?.name !== "AbortError") toast("That window couldn't be shown.");
    return;
  } finally {
    asking = false;
  }
  const picture = stream.getVideoTracks()[0];
  const sound = stream.getAudioTracks()[0] ?? null;
  const me = get().me;
  if (!picture || !me) {
    for (const t of stream.getTracks()) t.stop();
    return;
  }
  starting = true;
  letGo(); // (something else this device was showing)
  const id = newId("w").slice(0, 20);
  // the browser has its own button for stopping, and closing the tab or the window stops it too
  picture.onended = () => {
    if (get().showId === id) stopShowing();
  };
  try {
    if (sound) sound.contentHint = "music";
  } catch {}
  film = false;
  set({ show: stream, showId: id });
  carryWindow(picture, sound);
  carryAsFilm(false);
  presence(onAir());
  const { width, height } = picture.getSettings();
  const shape = width && height ? shapeFor(width / height, info.w * (info.h - STRIP)) : { w: info.w, h: info.h };
  const hung = addActivity({ ...info, ...shape }, { id, film: false, by: me });
  starting = false;
  if (!hung) return letGo();
  hungIn = get().session;
  if (width && height) reshape(width / height);
  if (!sound) {
    const could = "suppressLocalAudioPlayback" in navigator.mediaDevices.getSupportedConstraints();
    const them = get().people?.[other(me)].name;
    whenLooking(() => toast(could ? `${them} sees this without its sound. For the sound too, show a tab and leave its sound switched on.` : `${them} sees this without its sound: this browser only sends the picture.`));
  }
}

/** Whoever is showing a window is usually looking at that window. What there is to say waits until they are back. */
function whenLooking(say: () => void) {
  const id = get().showId;
  const now = () => {
    if (document.hidden || !document.hasFocus()) return;
    window.removeEventListener("focus", now);
    document.removeEventListener("visibilitychange", now);
    if (get().showId === id) say();
  };
  window.addEventListener("focus", now);
  document.addEventListener("visibilitychange", now);
  now();
}

/** Stop sending. The thing on the wall is left as it is. */
function letGo() {
  const { show } = get();
  if (!show) return;
  for (const t of show.getTracks()) {
    t.onended = null;
    t.stop();
  }
  carryWindow(null, null);
  set({ show: null, showId: null });
  presence(onAir());
}

/** Put the window back in the box, but only if it is still this one: by now the other person may be showing theirs. */
function putBack(id: string | undefined) {
  const o = windowIn(get().doc);
  if (!o || o.boxed || o.props.state?.id !== id) return;
  change([{ op: "patch", id: o.id, set: { boxed: 1 }, state: { film: false }, ...(id ? { expected: { id } } : {}) }]);
  if (get().selected === o.id) set({ selected: null });
}

export function stopShowing() {
  const id = get().showId;
  if (!id) return;
  letGo();
  putBack(id);
}

/** Either of you can say that this is a film: it is then sent as one, and the lights go down for both. */
export function setFilm(on: boolean) {
  const o = windowIn(get().doc);
  if (o) change([{ op: "patch", id: o.id, state: { film: on } }]);
}

/** The thing on the wall takes the shape of what is shown. Only the device that shows it does this. */
export function reshape(ar: number) {
  const o = windowIn(get().doc);
  if (!o || o.boxed || !Number.isFinite(ar) || ar <= 0) return;
  const ph = o.h - STRIP;
  if (Math.abs(o.w / ph / ar - 1) < 0.02) return;
  const { w, h } = shapeFor(ar, o.w * ph);
  const x = Math.max(20, Math.min(ROOM_W - w - 20, o.x + (o.w - w) / 2));
  change([{ op: "patch", id: o.id, set: { x, y: Math.max(60, o.y + (o.h - h) / 2), w, h } }]);
}

let lonely: ReturnType<typeof setTimeout> | null = null;
/** Keep what is sent and what hangs on the wall in step, whoever changed it and in whatever order the news came. */
function look() {
  const s = get();
  if (s.phase !== "in" || starting) return;
  const o = windowIn(s.doc);
  // nobody is showing it any more: the laptop was shut, or the page closed before it could say so
  if (o && !o.boxed && !shownBy(s)) {
    const id = o.props.state?.id;
    lonely ??= setTimeout(() => {
      lonely = null;
      const now = get();
      if (now.phase === "in" && !shownBy(now)) putBack(id);
    }, PATIENCE);
  } else if (lonely) {
    clearTimeout(lonely);
    lonely = null;
  }
  if (!s.showId) return;
  if (!o || o.props.state?.id !== s.showId) return letGo(); // theirs hangs there now
  if (o.boxed) {
    if (hungIn === s.session) return letGo(); // one of you has put it away
    // this device was cut off for a while, and the window was put away because nobody seemed to be showing it
    change([{ op: "patch", id: o.id, set: { boxed: null, z: topZ(s.doc!) + 1 }, state: { film }, expected: { id: s.showId } }]);
  }
  hungIn = s.session;
  if (!!o.props.state.film !== film && !o.boxed) carryAsFilm((film = !!o.props.state.film));
}

export function startShow() {
  let soon = false;
  subscribe(() => {
    if (soon) return;
    soon = true;
    queueMicrotask(() => {
      soon = false;
      look();
    });
  });
  onQuarantine(letGo);
  // (before the page puts its unsent changes away for next time)
  window.addEventListener("pagehide", stopShowing, { capture: true });
}

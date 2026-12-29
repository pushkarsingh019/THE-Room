// The kit: how an activity (chess, the video player, anything added later) talks to the room.
//
// An activity is a small web page shown inside a frame in the room. It cannot reach the room's
// pictures, notes or call. All it gets is: who the two people are, its own shared state, and the
// room's look. Whatever it puts in its state is saved by the room and shown to both people.
//
//   import { joinRoom } from "/kit/kit.js";
//   const room = await joinRoom();
//   room.onChange((state) => draw(state));
//   button.onclick = () => room.set({ count: (room.state.count ?? 0) + 1 });

import { COMES_AND_GOES } from "../shared/doc";

export type UserId = "a" | "b";

export interface Person {
  id: UserId;
  name: string;
  color: string;
}

export interface RoomLink<S extends Record<string, any>> {
  /** which one of its kind this is: there can be two pages in a room */
  id: string;
  /** which of the two people is using this device */
  me: UserId;
  people: Record<UserId, Person>;
  /** the other person */
  them: Person;
  /** the activity's shared state, as it is right now */
  state: Partial<S>;
  /** the room's colours and fonts, also available as CSS variables (--wall, --ink, --accent, …) */
  look: Record<string, string | number>;
  /** a clock both devices agree on, in milliseconds */
  now(): number;
  /**
   * change some keys of the shared state; the other person sees it at once and the room keeps it.
   * A key that starts with "e:" or "u:" is for something that comes and goes: set it to null and it is gone.
   */
  set(patch: Partial<S>, opts?: { live?: boolean; expected?: Partial<S> }): void;
  /**
   * called now, and again whenever the state changes (by either person). `gone` names the keys the room had and has no
   * more; one that is merely not there yet, because this person has only just set it, is never among them.
   */
  onChange(cb: (state: Partial<S>, gone: string[]) => void): void;
  /** called when a change was not kept, for want of space or because the other person was first; the state is then as the room has it */
  onRefused(cb: () => void): void;
  /** called each time the room has heard of everything that was set here. Until then it is only in this frame, and gone when that is closed. */
  onHeard(cb: () => void): void;
  /** text for the strip above the activity, or null for its usual name */
  title(text: string | null): void;
  /** from now on the other person sees where this one is pointing in here, as they do on the wall. It is not kept. */
  sharePointer(): void;
}

const FONT: Record<string, string> = {
  Bricolage: `"Bricolage Grotesque Variable", "Avenir Next", "Helvetica Neue", Arial, sans-serif`,
  Caveat: `"Caveat Variable", "Bradley Hand", "Segoe Print", cursive`,
  system: `system-ui, sans-serif`,
};

function wear(look: Record<string, any> | undefined) {
  if (!look) return;
  const root = document.documentElement.style;
  for (const [k, v] of Object.entries(look)) {
    if (k === "radius") root.setProperty("--radius", `${v}px`);
    else if (k === "body" || k === "hand") root.setProperty(`--font-${k}`, FONT[v] ?? FONT.system!);
    else root.setProperty(`--${k}`, String(v));
  }
}

/** Whether two states hold the same things. Only what has been replaced is compared. */
function same(a: Record<string, any>, b: Record<string, any>): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => k in b && (a[k] === b[k] || JSON.stringify(a[k]) === JSON.stringify(b[k])));
}

/** A state with some keys changed, as the room itself would change it. */
function onto(state: Record<string, any>, patch: Record<string, any>): Record<string, any> {
  const next = { ...state, ...patch };
  for (const k of Object.keys(patch)) if (next[k] === null && COMES_AND_GOES.test(k)) delete next[k];
  return next;
}

/** How much closer one step of a pinch brings the room: as on the wall itself (App.tsx). */
const PINCH = 0.012;

/** Two fingers on a trackpad, for the room to come closer with. For an activity that keeps the wheel from everything in it. */
export function handUpPinch(e: WheelEvent) {
  window.parent.postMessage({ t: "pinch", dy: e.deltaY, x: e.clientX, y: e.clientY }, "*");
}

export function joinRoom<S extends Record<string, any> = Record<string, any>>(): Promise<RoomLink<S>> {
  return new Promise((resolve) => {
    let link: RoomLink<S> | null = null;
    let clock = 0;
    let said: Record<string, any> = {}; // the state as the room last gave it
    /** What this activity has set and the room had not heard of yet when it last spoke. link.state is `said` with these on top. */
    let unheard: { n: number; patch: Record<string, any> }[] = [];
    let n = 0;
    const listeners: ((state: Partial<S>, gone: string[]) => void)[] = [];
    const refused: (() => void)[] = [];
    const caughtUp: (() => void)[] = [];
    const tell = (gone: string[] = []) => {
      for (const l of listeners) l(link!.state, gone);
    };
    const post = (msg: any) => window.parent.postMessage(msg, "*");
    /**
     * The room has said what the state is, having heard the first `heard` things set here. Its news and what is set here
     * cross on the way: without the ones it has yet to hear, a pin put down as the other moved the map would be gone again.
     */
    const hear = (state: Record<string, any>, heard = Infinity) => {
      const behind = unheard.length > 0;
      unheard = unheard.filter((u) => u.n > heard);
      const next = unheard.reduce((s, u) => onto(s, u.patch), state);
      const gone = Object.keys(said).filter((k) => !(k in state) && !(k in next));
      said = state;
      const news = !same(next, link!.state);
      link!.state = next as Partial<S>;
      if (behind && !unheard.length) for (const cb of caughtUp) cb();
      if (news) tell(gone);
    };
    // Pinching on a trackpad would blow up the whole page. Hand it to the room, which comes closer instead, unless this
    // activity has a use for it itself (a map).
    window.addEventListener(
      "wheel",
      (e) => {
        if (!e.ctrlKey || e.defaultPrevented) return;
        e.preventDefault();
        handUpPinch(e);
      },
      { passive: false },
    );
    // Safari on a Mac tells of a pinch in a way of its own. It is said again here as the other browsers say it, so that
    // everything in this frame hears one and the same thing. (On a phone the fingers themselves are heard.)
    if (!navigator.maxTouchPoints) {
      let was = 1;
      window.addEventListener("gesturestart", (e: any) => {
        e.preventDefault();
        was = e.scale || 1;
      });
      window.addEventListener("gesturechange", (e: any) => {
        e.preventDefault();
        const scale = e.scale || was;
        const deltaY = -Math.log(scale / was) / PINCH;
        was = scale;
        e.target.dispatchEvent(new WheelEvent("wheel", { deltaY, ctrlKey: true, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true }));
      });
    }
    const ready = () => post({ t: "ready" });
    const readyTimer = setInterval(() => {
      if (!link) ready();
    }, 150);

    window.addEventListener("message", (e) => {
      if (e.source !== window.parent) return;
      const m = e.data;
      if (!m || typeof m !== "object") return;
      if (m.t === "init" && !link) {
        clearInterval(readyTimer);
        clock = m.clock ?? 0;
        wear(m.look);
        said = m.state ?? {};
        link = {
          id: String(m.id ?? ""),
          me: m.me,
          people: m.people,
          them: m.people[m.me === "a" ? "b" : "a"],
          state: said as Partial<S>,
          look: m.look ?? {},
          now: () => Date.now() + clock,
          set(patch, opts) {
            link!.state = onto(link!.state, patch) as Partial<S>;
            unheard.push({ n: ++n, patch });
            post({ t: "patch", n, patch, live: !!opts?.live, ...(opts?.expected ? { expected: opts.expected } : {}) });
            tell();
          },
          onChange(cb) {
            listeners.push(cb);
            cb(link!.state, []);
          },
          onRefused(cb) {
            refused.push(cb);
          },
          onHeard(cb) {
            caughtUp.push(cb);
          },
          title(text) {
            post({ t: "title", text });
          },
          sharePointer() {
            const point = (at: { x: number; y: number } | null) => post({ t: "point", at });
            window.addEventListener("pointermove", (e) => point({ x: e.clientX, y: e.clientY }));
            window.addEventListener("pointerup", (e) => e.pointerType !== "mouse" && point(null)); // a finger that is lifted points at nothing
            document.documentElement.addEventListener("pointerleave", () => point(null));
          },
        };
        resolve(link);
      } else if ((m.t === "state" || m.t === "init") && link) {
        if (typeof m.clock === "number") clock = m.clock;
        hear(m.state ?? {}, m.heard);
        if (m.refused) for (const cb of refused) cb();
      } else if (m.t === "change" && link) {
        if (typeof m.clock === "number") clock = m.clock;
        const next = { ...said, ...m.patch };
        for (const k of m.gone ?? []) delete next[k];
        hear(next, m.heard);
      } else if (m.t === "clock" && link) {
        if (typeof m.clock === "number") clock = m.clock;
      } else if (m.t === "look" && link) {
        link.look = m.look ?? {};
        wear(m.look);
      }
    });
    ready();
  });
}

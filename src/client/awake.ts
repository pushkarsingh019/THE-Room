// Keeps this device's screen from going to sleep while the two of you are on a call or watching something.
import { get, isCinema, now, subscribe } from "./store";

let lock: WakeLockSentinel | null = null;
let asking = false;
// The browser said no, or took it back (a low battery, or nobody has touched the page yet). Asking again at once
// would only be refused again, so it waits for a touch or for the page to be looked at again.
let refused = false;
let turn = 0; // goes up with every such touch or look, so an old no does not count against a newer one

/** How long the screen is held when it is not certain there is a call: the line has dropped, or the browser is still asking about the camera. */
const PATIENCE = 60_000;
/** Longer than any film. One that nobody has touched for this long was left running, and does not hold the screen all night. */
const LONG_FILM = 5 * 60 * 60_000;
let unsureSince = 0;

function filmOn(): boolean {
  const { doc } = get();
  if (!doc || !isCinema(doc)) return false;
  return Object.values(doc.objects).some(
    (o) => o.type === "activity" && o.props.activity === "video" && !o.boxed && o.props.state?.playing && now() - (Number(o.props.state.at) || 0) < LONG_FILM,
  );
}

/** Is there a camera or a microphone on, here or at the other person's, or a film playing? */
function wanted(): boolean {
  const s = get();
  const inside = s.phase === "in";
  const mine = s.cam || s.mic || filmOn();
  if (inside && (mine || Object.values(s.peers).some((p) => p.user !== s.me && (p.cam || p.mic)))) {
    unsureSince = 0;
    return true;
  }
  // Pressing the camera button counts from the press itself, because that touch is what Safari wants to see. And a
  // line that drops for a moment lets nothing go; one that stays away does.
  if (inside ? !s.camPending && !s.micPending : !mine) {
    unsureSince = 0;
    return false;
  }
  unsureSince ||= Date.now();
  return Date.now() - unsureSince < PATIENCE;
}

function check() {
  // a page nobody can see may not hold the screen: the browser lets go by itself, and we ask again on coming back
  if (!wanted() || document.visibilityState !== "visible") {
    refused = false;
    const old = lock;
    lock = null;
    void old?.release().catch(() => {});
    return;
  }
  if (lock || asking || refused) return;
  asking = true;
  const mine = turn;
  navigator.wakeLock
    .request("screen")
    .then((got) => {
      lock = got;
      got.addEventListener("release", () => {
        if (lock !== got) return;
        lock = null;
        refused = true;
      });
    })
    .catch(() => {
      refused = turn === mine;
    })
    .finally(() => {
      asking = false;
      check(); // the call may have ended while the browser was thinking about it
    });
}

function tryAgain() {
  turn += 1;
  refused = false;
  check();
}

export function stayAwake() {
  if (!("wakeLock" in navigator)) return;
  subscribe(check);
  setInterval(check, 15_000); // for when time runs out and nothing else happens
  document.addEventListener("visibilitychange", tryAgain);
  // Safari only agrees just after a touch, and it may have been the other person who started the film
  for (const touch of ["pointerup", "keydown"]) window.addEventListener(touch, () => refused && tryAgain(), true);
}

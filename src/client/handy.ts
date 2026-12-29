// Keeping the room handy: as an app of its own, in the Dock or on the home screen. The browser does the installing;
// this knows how it is done in the browser the person is using, and whether this is that app already.
import { useSyncExternalStore } from "react";

/** Chrome and Edge hand the page this when they are ready to install it. No other browser does. */
interface InstallOffer extends Event {
  prompt(): Promise<{ outcome: "accepted" | "dismissed" }>;
}

let offer: InstallOffer | null = null;
const listeners = new Set<() => void>();
function setOffer(o: InstallOffer | null) {
  offer = o;
  for (const l of listeners) l();
}

window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault(); // the browser does not get to put up a banner of its own: the offer waits in the drawer
  setOffer(e as InstallOffer);
});
window.addEventListener("appinstalled", () => setOffer(null));

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => void listeners.delete(l);
};
export const useInstallOffer = () => useSyncExternalStore(subscribe, () => !!offer);

/** Let the browser ask its own question. An offer is good for one go; after a "no" the browser makes a new one in its own time. */
export async function install(): Promise<boolean> {
  const mine = offer;
  if (!mine) return false;
  setOffer(null);
  try {
    return (await mine.prompt()).outcome === "accepted";
  } catch {
    return false;
  }
}

// Asked at the start as well as later: the app's window stops saying what it is while it fills the whole screen, and
// a tab can turn into the app's window without the page being loaded again.
let seenAsApp = false;
export function isApp(): boolean {
  seenAsApp ||=
    (navigator as any).standalone === true || ["standalone", "minimal-ui", "window-controls-overlay"].some((mode) => matchMedia(`(display-mode: ${mode})`).matches);
  return seenAsApp;
}
isApp();

export interface HowTo {
  what: string;
  how: string;
  /** anything the person should know before choosing it */
  know?: string;
  button: string;
}

/** Signed in, these two list your apps on your other computers, and their maker's own servers carry the list. */
const synced = (browser: string, maker: string) => `If you are signed in to ${browser}, this may tell ${maker} the room's address, but not your key.`;

/** What to tell someone who wants the room handy, in the browser they are using now. */
export function howTo(ua = navigator.userAgent, fingers = navigator.maxTouchPoints): HowTo {
  // an iPad says it is a Mac, but no Mac has a touch screen
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && fingers > 1)) {
    return {
      what: "The room can sit on your home screen and open like any other app.",
      how: "Tap the share button (it may be inside the menu beside the address), then choose Add to Home Screen.",
      button: "put it on my home screen",
    };
  }
  if (/Android/.test(ua)) {
    // these two build a real Android app on their own servers; the other browsers only make a shortcut
    const maker = /SamsungBrowser\//.test(ua) ? "Samsung" : /Chrome\//.test(ua) && !/EdgA\/|OPR\//.test(ua) ? "Google" : null;
    return {
      what: "The room can sit on your home screen and open like any other app.",
      how: "Open the browser's menu, then choose Install or Add to Home screen.",
      know: maker ? `On Android the app is put together by ${maker}, so this tells ${maker} the room's address, but not your key.` : undefined,
      button: "put it on my home screen",
    };
  }
  const what = "The room can be an app of its own, with its own icon and its own window.";
  const button = "make it an app";
  // the last step is worded by the browser, and not always the same: "Install Our room" or "Install page as app"
  if (/Edg\//.test(ua)) {
    return { what, how: "Open the menu at the top right (three dots), then More tools, then Apps, and choose the line that starts with Install.", know: synced("Edge", "Microsoft"), button };
  }
  if (/Chrome\//.test(ua)) {
    const know = /OPR\//.test(ua) || "brave" in navigator ? undefined : synced("Chrome", "Google");
    return { what, how: "Open the menu at the top right (three dots), then Cast, save, and share, and choose the line that starts with Install.", know, button };
  }
  if (/Macintosh/.test(ua) && /Safari\//.test(ua)) {
    return { what: "The room can sit in your Dock and open in its own window.", how: "In the menu at the top of the screen, choose File, then Add to Dock.", button };
  }
  return { what, how: "This browser can't do that, but Safari, Chrome and Edge can: open your key in one of them and look here again.", button };
}

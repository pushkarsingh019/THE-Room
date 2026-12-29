// Is a picture really moving? When a line stalls, a video element goes on showing the last picture it had, as if
// somebody were sitting perfectly still. So a face counts as live only while pictures keep arriving.
import { useEffect, useState } from "react";

/** With no new picture for this long (in milliseconds), a face is no longer live. Any shorter, and a small hiccup of the line
 * would make somebody come and go. */
export const STALE = 4500;

/**
 * Watch a video: `tell(true)` with its first picture, `tell(false)` when none has come for a while, and `tell(true)`
 * again with the next one. It begins as "no picture yet". Returns a way to stop watching.
 */
export function watchPictures(el: HTMLVideoElement, tell: (live: boolean) => void): () => void {
  let last = 0;
  let live = false;
  let counted = 0;
  let frame = 0;
  const say = (v: boolean) => {
    if (v !== live) tell((live = v));
  };
  const seen = () => {
    last = performance.now();
    say(true);
  };
  const each = typeof el.requestVideoFrameCallback === "function";
  const next = () => {
    frame = el.requestVideoFrameCallback(next);
    seen();
  };
  if (each) frame = el.requestVideoFrameCallback(next);
  const timer = setInterval(() => {
    // a page out of sight draws nothing, so nothing can be told from it
    if (document.hidden) return;
    if (!each) {
      // an older browser: go by how many pictures it has drawn so far
      const n = el.getVideoPlaybackQuality?.().totalVideoFrames ?? (el.videoWidth ? counted + 1 : 0);
      if (n !== counted) seen();
      counted = n;
    }
    if (live && performance.now() - last > STALE) say(false);
  }, 400);
  const back = () => {
    if (!document.hidden) last = performance.now(); // start counting afresh
  };
  document.addEventListener("visibilitychange", back);
  return () => {
    if (each) el.cancelVideoFrameCallback(frame);
    clearInterval(timer);
    document.removeEventListener("visibilitychange", back);
  };
}

/** The same, for a component. Every new stream, and every time the camera comes on again, begins as "no picture yet". */
export function useLive(video: React.RefObject<HTMLVideoElement | null>, stream: MediaStream | null, on: boolean): boolean {
  const [live, setLive] = useState(false);
  useEffect(() => {
    const el = video.current;
    if (!el || !stream || !on) return;
    const stop = watchPictures(el, setLive);
    return () => {
      stop();
      setLive(false);
    };
  }, [stream, on]);
  return live && on;
}

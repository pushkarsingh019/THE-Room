// The candle in your window moves with your voice. When someone speaks with their camera off, their flame stands a
// little taller, for both of you: you can see that you are heard, and who is speaking. In a quiet room it only burns.
import { voices } from "./call";
import { get, subscribe } from "./store";

/** How often it listens, and how fast the flame rises and settles, in milliseconds. Slow enough never to flicker. */
const EVERY = 120;
const RISE = 140;
const FALL = 620;
/** Softer than this is the noise of a room, not somebody speaking. */
const QUIET = 0.012;

let timer: ReturnType<typeof setInterval> | null = null;
let level = { a: 0, b: 0 };

const anyMic = () => {
  const s = get();
  return s.phase === "in" && !!s.me && (s.mic || Object.values(s.peers).some((p) => p.mic));
};

function show() {
  for (const who of ["a", "b"] as const) document.documentElement.style.setProperty(`--voice-${who}`, level[who].toFixed(2));
}

async function listen() {
  if (document.hidden) return;
  const s = get();
  const heard = await voices();
  for (const who of ["a", "b"] as const) {
    const on = who === s.me ? s.mic : Object.values(s.peers).some((p) => p.user === who && p.mic);
    const loud = on ? (who === s.me ? heard.mine : heard.theirs) : 0;
    // how loud speech is spans a great deal; the square root keeps a soft voice visible and a laugh in the frame
    const to = loud > QUIET ? Math.min(1, Math.sqrt(loud) * 1.5) : 0;
    level[who] += (to - level[who]) * (1 - Math.exp(-EVERY / (to > level[who] ? RISE : FALL)));
  }
  show();
}

export function startVoice() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  subscribe(() => {
    const on = anyMic();
    if (on && !timer) timer = setInterval(() => void listen(), EVERY);
    else if (!on && timer) {
      clearInterval(timer);
      timer = null;
      level = { a: 0, b: 0 };
      show();
    }
  });
}

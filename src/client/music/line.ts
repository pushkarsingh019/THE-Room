// The line that the music comes over, and its unpacking. It runs in a thread of its own (line-worker.ts): a page that is
// busy with a picture then keeps neither the sound waiting, nor the word that the needle has been lifted. Both go from here
// straight to the needle (worklet.ts). Where a browser cannot do it that way, the page runs this itself (see player.ts).
import { PACKET_MS, unpack, type ClockSays, type Hear, type Parcel } from "../../shared/music";
import { RoomClock } from "./clock";
import { SHUT } from "./ring";
import type { ToNeedle } from "./worklet";

export const PER_MS = 48;
/** How often the room is asked what time it is. */
const ASK_EVERY = 4000;
/** The first packets after a break are unpacked, but not heard: the unpacker needs a moment to find its feet. */
const COLD = 4;
/** With the needle down something comes ten times a second. After this long without, the line is dead, whatever it says. */
const DEAD = 5000;
/** A line that is not there after this will not be; and one that says nothing for this long when it is asked is gone. */
const CONNECTS = 8000;
const ANSWERS = 3000;

/** What the page says to it. */
export type ToLine =
  /** when the page's own clock began: every moment in here is told by that one */
  | { origin: number }
  /** is there anything to hear on this device now, or in a moment? */
  | { want: boolean }
  /** is this the device that plays? */
  | { here: boolean }
  /** what the room has said about it, as the page was told */
  | { hear: Hear }
  /** a way to the needle; null when there is none any more */
  | { needle: MessagePort | null }
  /** this device was asleep, or is on another network */
  | { back: true };
/** And what it says to the page. */
export type FromLine =
  | { ready: boolean }
  /** how far the room's clock is ahead of the page's (null: not known), and how wrong that can be */
  | { ahead: number | null; within: number }
  /** nothing is known any more about where the needle stands */
  | { place: true }
  | { open: boolean };

/** Without this a browser cannot unpack the sound (Safari has had it since version 26). */
export const canUnpack = () => typeof AudioDecoder !== "undefined";

export function startLine(say: (m: FromLine) => void): (m: ToLine) => void {
  let shift = 0;
  /** what time it is by the page's clock (each thread counts from its own beginning) */
  const now = () => performance.now() + shift;

  let want = false;
  let here = false;
  let needle: MessagePort | null = null;
  /** sound has come that there was no needle for: the room has to say it once more */
  let missed = false;
  const tell = (m: ToNeedle, move: Transferable[] = []) => {
    if (needle) needle.postMessage(m, move);
    else if ("sound" in m) missed = true;
  };

  // ---------------------------------------------------------------- what is to be heard

  const slot = (at: number) => Math.round(at * PER_MS);
  let hear: Hear = { v: -1, from: null, gap: null };
  /** The room says it here as well as to the page, which may be slower to pass it on: so the later of the two counts. */
  function heard(h: Hear, first = false) {
    if (!first && h.v < hear.v) return;
    hear = h;
    gate();
  }
  function gate() {
    const { from, gap } = hear;
    tell({ gate: !here || from === null ? SHUT : { from: slot(from), gap: gap && [slot(gap[0]), gap[1] === null ? Infinity : slot(gap[1])] } });
  }

  // ---------------------------------------------------------------- the line

  const clock = new RoomClock();
  const time = () => say({ ahead: clock.ahead, within: clock.within });

  let line: WebSocket | null = null;
  let tries = 0;
  let again: ReturnType<typeof setTimeout> | undefined;
  let slow: ReturnType<typeof setTimeout> | undefined;
  let asking: ReturnType<typeof setInterval> | undefined;
  let heardLast = 0;

  const askTime = (ws: WebSocket) => ws.readyState === WebSocket.OPEN && ws.send(JSON.stringify({ c: now() }));
  function open() {
    if (line || again !== undefined || !want) return;
    const ws = (line = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/music`));
    ws.binaryType = "arraybuffer";
    heardLast = now();
    missed = false; // (whoever comes in is told everything that is still to be heard)
    let first = true;
    slow = setTimeout(() => drop(ws), CONNECTS);
    ws.onopen = () => {
      clearTimeout(slow);
      say({ open: true });
      // a handful of questions at once, to know the time before the first note
      for (let i = 0; i < 8; i++) setTimeout(askTime, i * 70, ws);
      clearInterval(asking);
      asking = setInterval(() => {
        askTime(ws);
        if (now() - heardLast > DEAD + ASK_EVERY) drop(ws);
      }, ASK_EVERY);
    };
    ws.onmessage = ({ data }) => {
      if (line !== ws) return;
      heardLast = now();
      if (typeof data === "string") {
        const m = JSON.parse(data) as ClockSays | Hear;
        if ("c" in m) return told(m);
        // (what it says first is what counts now, also when it has been started again and numbers from anew)
        heard(m, first);
        first = false;
        return;
      }
      const p = unpack(data);
      if (!p) return;
      tries = 0;
      ws.send(JSON.stringify({ run: p.run, got: p.seq + p.packets.length - 1 }));
      take(p);
    };
    ws.onclose = ws.onerror = () => drop(ws);
  }
  /** An answer to what time it is. */
  function told(m: ClockSays) {
    const was = clock.ahead;
    clock.heard(m.c, m.s, heardLast);
    // (the room has been started again, and counts from another moment)
    const anew = was !== null && Math.abs(m.s - (m.c + heardLast) / 2 - was) > 500 + (heardLast - m.c);
    if (anew) {
      clock.forget();
      clock.heard(m.c, m.s, heardLast);
    }
    time();
    if (anew) onceMore();
    else if (was === null) say({ place: true });
  }
  /** What it had to wait for before is not waited for any longer. */
  function back() {
    tries = 0;
    if (line?.readyState === WebSocket.OPEN) {
      const [ws, at] = [line, now()];
      askTime(ws);
      setTimeout(() => line === ws && heardLast < at && drop(ws), ANSWERS);
    } else close();
    open();
  }
  /** What the room has sent was thrown away, or put in the wrong place: it says it again, to a needle that holds nothing. */
  function onceMore() {
    if (!line) return;
    close();
    places.clear(); // (some of it may still be on its way through the unpacker)
    tell({ clear: true });
    open();
    say({ place: true });
  }
  /** This line is gone. If there is still something to hear, another one, sooner at first and then less often. */
  function drop(ws: WebSocket) {
    if (line !== ws) return;
    close();
    if (!want) return;
    again = setTimeout(() => {
      again = undefined;
      open();
    }, Math.min(8000, 300 * 2 ** tries++));
  }
  function close() {
    const ws = line;
    line = null;
    clearInterval(asking);
    clearTimeout(slow);
    clearTimeout(again);
    again = undefined;
    if (!ws) return;
    ws.onclose = ws.onerror = ws.onmessage = null;
    ws.close();
    say({ open: false });
  }
  function rest() {
    close();
    clock.forget(); // (nobody goes on asking, and this device may sleep for a day)
    time();
    tell({ clear: true });
  }

  // ---------------------------------------------------------------- unpacking

  /** where the packets of this run belong: the number of one, and the room's number of its first sample */
  let run = -1;
  let seq0 = 0;
  let slot0 = 0;
  let next = -1;
  let cold = 0;

  let opener: AudioDecoder | null = null;
  /** what goes in is numbered, by way of the time that is written on it, and comes out with the same number */
  const STEP = PACKET_MS * 1000;
  let count = 0;
  const places = new Map<number, number>();

  function take(p: Parcel) {
    const at = slot(p.at);
    if (p.run !== run || p.seq < seq0 || Math.abs(slot0 + (p.seq - seq0) * 960 - at) > PER_MS) {
      if (p.run !== run) next = -1;
      [run, seq0, slot0] = [p.run, p.seq, at];
    }
    if (p.seq !== next) cold = COLD;
    next = p.seq + p.packets.length;
    p.packets.forEach((data, i) => {
      const o = (opener = opener?.state === "configured" ? opener : unpacker());
      if (!o) return;
      const n = count++;
      if (cold > 0) cold -= 1;
      else places.set(n, slot0 + (p.seq + i - seq0) * 960);
      // (every packet of Opus can be opened by itself, more or less)
      o.decode(new EncodedAudioChunk({ type: "key", timestamp: n * STEP, data }));
    });
    if (places.size > 500) places.clear();
  }
  function unpacker(): AudioDecoder | null {
    try {
      const d: AudioDecoder = new AudioDecoder({
        output: (a) => {
          const n = Math.round(a.timestamp / STEP); // (Chrome gives some of them back a millionth of a second early)
          const at = places.get(n);
          places.delete(n);
          if (at !== undefined) {
            const l = new Float32Array(a.numberOfFrames);
            const r = new Float32Array(a.numberOfFrames);
            a.copyTo(l, { planeIndex: 0, format: "f32-planar" });
            a.copyTo(r, { planeIndex: Math.min(1, a.numberOfChannels - 1), format: "f32-planar" });
            tell({ sound: { at, l, r } }, [l.buffer, r.buffer]);
          }
          a.close();
        },
        // (it closes itself then; the next packet gets a new one)
        error: () => {
          if (opener === d) opener = null;
          cold = COLD;
        },
      });
      d.configure({ codec: "opus", sampleRate: 48_000, numberOfChannels: 2 });
      cold = COLD;
      return d;
    } catch {
      return null;
    }
  }

  return (m) => {
    if ("origin" in m) shift = performance.timeOrigin - m.origin;
    else if ("want" in m) {
      want = m.want;
      if (want) open();
      else rest();
    } else if ("here" in m) {
      here = m.here;
      gate();
    } else if ("hear" in m) heard(m.hear);
    else if ("needle" in m) {
      if (needle) missed = true; // (what that one still had to play is gone with it)
      needle?.close();
      needle = m.needle;
      gate();
      if (needle && missed) onceMore();
    } else back();
  };
}

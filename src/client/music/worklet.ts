// The needle itself: runs where the browser makes its sound, apart from the page, so that nothing the page does can make
// the music stumble. (Built into a file of its own, needle.js: see scripts/build.ts.)
import { Ring, type Gate } from "./ring";

declare const sampleRate: number;
declare const currentFrame: number;
declare function registerProcessor(name: string, p: any): void;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
}

/** What it is told: the sound and what of it is to be heard by the line (line.ts), and where it is by the page. */
export type ToNeedle =
  /** the way by which the line reaches it, past the page */
  | { line: MessagePort }
  | { sound: { at: number; l: Float32Array; r: Float32Array } }
  /** at this frame of the browser's sound, this number of the room's clock is to be heard */
  | { aim: { frame: number; at: number; anew: boolean } }
  | { gate: Gate }
  | { clear: true };
/** And what it says back, a few times a second. */
export type FromNeedle = Ring["heard"];

class Needle extends AudioWorkletProcessor {
  private ring = new Ring(sampleRate);
  private turns = 0;
  private spare = new Float32Array(128);

  private line: MessagePort | null = null;

  constructor() {
    super();
    const told = ({ data }: MessageEvent<ToNeedle>) => {
      if ("line" in data) (this.line = data.line).onmessage = told;
      else if ("sound" in data) this.ring.write(data.sound.at, data.sound.l, data.sound.r);
      else if ("aim" in data) this.ring.aim(data.aim.at + ((currentFrame - data.aim.frame) * 48_000) / sampleRate, data.aim.anew);
      else if ("gate" in data) this.ring.set(data.gate);
      else this.ring.clear();
    };
    this.port.onmessage = told;
  }
  process(_: Float32Array[][], [out]: Float32Array[][]) {
    const left = out?.[0];
    if (!left) return true;
    if (this.spare.length !== left.length) this.spare = new Float32Array(left.length);
    this.ring.render(left, out[1] ?? this.spare);
    if (++this.turns % 40 === 0) this.port.postMessage(this.ring.heard satisfies FromNeedle);
    return true;
  }
}
registerProcessor("needle", Needle);

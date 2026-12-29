// Who is on the sofa and who is in their window, and what may change that. All of it is decided here, and nothing here
// knows of pictures, workers or the page: Seats.tsx and cut/cutter.ts tell it what happens, and do what it says.
//
//   What moves somebody between the sofa and their window (`placeFor`):
//     - they press the button
//     - their camera goes on or off, or a phone is turned round to show something else than its owner
//     - this device turns out not to be able to show the sofa (`Trial`): settled once and said, until the button is pressed
//   What does not: everything else. A late outline, a stalled line, somebody who gets up or leans out of their picture, a
//   phone held the other way, a graphics chip that has to start again, a tab in the background. Then they are still on the
//   sofa, and only `Stay` says whether they can be seen there. Their window stays shut: it would show their whole
//   room, and whoever chose the sofa did not choose that.

export type Place = "sofa" | "window";

/** `chosen`: their camera is on, looks at them, and they like to sit on the sofa. `unable`: this device cannot show that. */
export const placeFor = (chosen: boolean, unable: boolean): Place => (chosen && !unable ? "sofa" : "window");

/**
 * What a picture shows of somebody. whole: them, as one sits on a sofa. partly: the side of their picture cuts through
 * their face, but about half of it is there. nobody: they are not in it, or it cannot be told how they sit.
 */
export type Look = "whole" | "partly" | "nobody";

/**
 * So long (in milliseconds) the last good picture may stand when no other comes. It is as long as a face in a window counts
 * as live without a new picture (see STALE in frames.ts): any shorter, and a hiccup of the line would make somebody come and
 * go; any longer, and they sit there like a statue. After that they fade, and their place on the sofa is empty.
 */
export const HOLD = 4500;
/** And so long when pictures do come, and they are not in them: long enough for a hand before the lens. */
export const GONE = 1200;
/** So many good pictures in a row before somebody appears: by then a chair can be told from them (see cut/stir.ts). */
export const LOOKS = 10;
/** A slow device need not wait for that many: a few, over so long (in milliseconds), will do. */
const A_FEW = 3;
const A_WHILE = 1200;

/** Whether somebody who is on the sofa can be seen there. One for each of them, for as long as their camera is on. */
export class Stay {
  /** they can be seen, in this picture or in the last good one */
  there = false;
  /** the picture has another shape than before: until they have been found in it, the last one of the old shape stands */
  private turned = false;
  private good = 0;
  private from = 0;
  private last = 0;
  private missing: number | null = null;

  /** A picture was looked at. Says whether it is to be painted; if not, what was painted last stands. */
  picture(look: Look, t: number): boolean {
    if (look !== "whole") this.good = 0;
    else if (!this.good++) this.from = t;
    const sure = this.good >= LOOKS || (this.good >= A_FEW && t - this.from >= A_WHILE);
    if (look === "nobody") this.missing ??= t;
    else this.missing = null;
    // (whoever is not there yet is painted all the same, where nobody sees it: what follows them from picture to picture
    // has settled by the time they appear)
    let paint = look === "whole" || (look === "partly" && this.there);
    if (this.turned && this.there) paint = sure;
    if (paint) {
      this.turned = false;
      this.last = t;
      if (sure) this.there = true;
    }
    this.time(t);
    return paint;
  }
  /** Time goes by, with or without pictures. */
  time(t: number) {
    if (this.there && (t - this.last > HOLD || (this.missing !== null && t - this.missing > GONE))) this.empty();
  }
  /** The phone is held the other way, or a while has passed: they are to be found afresh. */
  turn() {
    this.turned = true;
    this.good = 0;
  }
  /** What was painted is gone (the graphics chip has lost it): there is nothing that could stand. */
  empty() {
    this.there = this.turned = false;
    this.good = 0;
    this.missing = null;
  }
  /** The page was out of sight: nothing was painted, and that says nothing about them. */
  back(t: number) {
    this.last = t;
    this.missing = null;
  }
}

/** So long without one single outline, while there are pictures to look at, and this device cannot do it (in milliseconds). */
export const CANNOT = 30_000;

/** Whether this device can cut people out at all. One for the whole device: both are on the sofa here, or both in their windows. */
export class Trial {
  private since = 0;
  private last = -Infinity;
  /** It is trying to, and cannot yet; this is asked again and again meanwhile. Says whether it is to be given up. */
  tries(t: number): boolean {
    if (t - this.last > PAUSE) this.since = t; // (nobody was there to be cut out, or nobody looked)
    this.last = t;
    return t - this.since > CANNOT;
  }
  /** It has just done it. */
  fine() {
    this.last = -Infinity;
  }
}
/** Not tried for so long: then it begins from the beginning. */
const PAUSE = 5000;

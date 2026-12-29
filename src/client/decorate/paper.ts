// The paper of the slips, in the light the room is in: white by day, warmer and dimmer by lamplight, and dimmer still while
// a film is on. What is written on it is worked out against that paper, so that it can always be read.
import { airAt } from "../lifelike/scene";
import { readable } from "../sky";

type RGB = readonly [number, number, number];
const DAY: RGB = [255, 253, 248];
const LAMPLIGHT: RGB = [226, 208, 172];
const FILM: RGB = [172, 156, 130];

/** The ink of all that is not in somebody's colour. */
const INK = "#2a2320";
const SOFT = "#5d534c";

export interface Paper {
  paper: string;
  ink: string;
  soft: string;
}

const hex = (c: RGB) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** `a` and `b` are the hours outside the two big windows. */
export function paperAt(a: number, b: number, film: boolean): Paper {
  // as dark as the wall is (scene.ts): the lamps count for more than the windows once it gets dark outside
  const day = (airAt(a).power + airAt(b).power) / 2;
  const t = Math.min(1, Math.max(0, (day - 0.2) / 0.6));
  const dark = 1 - t * t * (3 - 2 * t);
  const paper = hex(film ? FILM : (DAY.map((v, i) => v + (LAMPLIGHT[i]! - v) * dark) as unknown as RGB));
  return { paper, ink: INK, soft: readable(SOFT, paper, INK, 4.6) };
}

/** Somebody's colour, as dark as it has to be to be read on this paper. */
export const inkOf = (colour: string, paper: string) => readable(colour, paper, INK, 5);

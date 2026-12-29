// How large a picture the outline is found in. The model takes any size whose sides are whole multiples of 64; larger
// sees finer edges and takes longer. (Tried on people at their webcams, next to a model a hundred times as heavy: of the
// person, 0.8 % is lost at the first of these and 1 % at the second; the small model that was here before lost 1 %, but
// took four times as much of the wall along with them. The third is for a device that can do no more.)
const SHORT = [256, 192, 128] as const;
export const LEVELS = SHORT.length;

/** For a picture of w by h; `level` 0 is the finest. */
export function sizeFor(w: number, h: number, level: number): [number, number] {
  const short = SHORT[Math.min(level, LEVELS - 1)]!;
  const long = Math.min(448, Math.max(short, Math.round((short * Math.max(w, h)) / Math.min(w, h) / 64) * 64));
  return w >= h ? [long, short] : [short, long];
}

// Takes out of an outline what is not somebody: a lamp or a corner of wallpaper that was taken for a bit of them, the
// chair beside them, and pinholes in a shirt. A hand in the air, or the gap between an arm and the body, stays.
const CRUMB = 0.004;
/** A hand belongs to an arm, which comes from the body or from outside the picture. What does neither has to be larger. */
const AFLOAT = 0.018;
const PINHOLE = 0.0025;

let seen = new Uint8Array(0);
let queue = new Int32Array(0);

/**
 * Tidies the outline (0 to 255, w by h) in place. `moves` is asked about each piece that is apart from the body, given
 * the places it covers.
 */
export function tidy(mask: Uint8Array, w: number, h: number, moves: (places: Int32Array) => boolean = () => true): void {
  const n = w * h;
  if (seen.length !== n) {
    seen = new Uint8Array(n);
    queue = new Int32Array(n);
  } else seen.fill(0);
  const pieces: Int32Array[] = [];
  let tail = 0;
  for (let i = 0; i < n; i++) {
    if (seen[i]) continue;
    // everything that hangs together with this place, and is like it: person, or not
    const person = mask[i]! > 64;
    const from = tail;
    let head = tail;
    let edge = false;
    const add = (j: number) => {
      if (seen[j] || mask[j]! > 64 !== person) return;
      seen[j] = 1;
      queue[tail++] = j;
    };
    add(i);
    while (head < tail) {
      const j = queue[head++]!;
      const x = j % w;
      if (x > 0) add(j - 1);
      else edge = true;
      if (x < w - 1) add(j + 1);
      else edge = true;
      if (j >= w) add(j - w);
      else edge = true;
      if (j < n - w) add(j + w);
      else edge = true;
    }
    const size = tail - from;
    if (person ? size < (edge ? CRUMB : AFLOAT) * n : !edge && size < PINHOLE * n) for (let k = from; k < tail; k++) mask[queue[k]!] = person ? 0 : 255;
    else if (person) pieces.push(queue.subarray(from, tail));
  }
  // the largest piece is the body
  const body = pieces.reduce((p, q) => (q.length > p.length ? q : p), queue.subarray(0, 0));
  for (const piece of pieces) if (piece !== body && !moves(piece)) for (const j of piece) mask[j] = 0;
}

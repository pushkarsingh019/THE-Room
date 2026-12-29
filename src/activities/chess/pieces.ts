// The pieces as they stand on the board: which picture each of them has, how it was put down, and how far its head reaches.
// The pictures come from art/chess.py, which has the same measures: a square is 49.5 wide and 40.55 high as it is seen.

/** In the order they stand in the picture that has them all. */
const SHEET = ["p1", "p2", "p3", "p4", "r1", "r2", "n1", "n2", "b1", "b2", "q1", "k1"];
export const NAMES: Record<string, string> = { p: "pawn", r: "rook", n: "knight", b: "bishop", q: "queen", k: "king" };

/** The same number between -1 and 1 for the same words, every time. */
function chance(of: string): number {
  let h = 2166136261;
  for (let i = 0; i < of.length; i++) h = Math.imul(h ^ of.charCodeAt(i), 16777619);
  return ((h >>> 8) % 2001) / 1000 - 1;
}

/** No two pawns were turned from the same bit of wood, and a piece keeps its own: `id` is the square it began on. */
function picture(type: string, id: string): number {
  const file = id.charCodeAt(0) - 97;
  const n = type === "p" ? [0, 2, 1, 3, 2, 0, 3, 1][file]! + 1 : type === "q" || type === "k" ? 1 : file < 4 ? 1 : 2;
  return SHEET.indexOf(type + n);
}

/** A piece and its shadow, set down by hand: near the middle of its square, but not to the millimetre. */
export function piece(type: string, color: string, id: string, square: string): string {
  const [x, y] = [chance(id + square) * 1.3, chance(square + id) * 0.8];
  return `<span class="piece ${color}" style="--at:${picture(type, id)};--x:${x.toFixed(2)};--y:${y.toFixed(2)}"><i class="shade"></i><i class="body"></i></span>`;
}

/** How far each head rises above the near edge of the square behind it, as a part of that square, and half how wide it is. */
const HEAD: Record<string, [number, number]> = { r: [0.24, 0.27], n: [0.2, 0.34], b: [0.2, 0.18], q: [0.36, 0.26], k: [0.36, 0.24] };

/** Whether a point in a square is on the head of the piece in front. x is from the middle, y up from the near edge, both in squares. */
export function onHead(type: string | undefined, x: number, y: number): boolean {
  const head = type && HEAD[type];
  return !!head && y < head[0] && Math.abs(x) < head[1];
}

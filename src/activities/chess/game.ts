// The rules of a shared chess game: whose turn, who sits where, and what is remembered.
import { Chess, type Move, type Square } from "chess.js";

export type UserId = "a" | "b";

export interface Finished {
  moves: string[];
  result: string;
  white: UserId | null;
  black: UserId | null;
  at: number;
}

export interface ChessState {
  /** every move of the current game, in order */
  moves: string[];
  white: UserId | null;
  black: UserId | null;
  /** earlier games, oldest first */
  past: Finished[];
  /** monotonic revision incremented on every move, takeback, or new game */
  rev: number;
  /** unique causal mutation id for the current board state */
  mid: string | null;
}

const other = (u: UserId): UserId => (u === "a" ? "b" : "a");
const PAST_MAX_GAMES = 40;
/** Reserve ~18 KiB for the active game + metadata inside the 64 KiB activity state limit. */
const PAST_MAX_BYTES = 46_000;
const encoder = new TextEncoder();

export function nextMid(): string {
  const bytes = new Uint8Array(6);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) crypto.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function trimPast(past: Finished[]): Finished[] {
  const trimmed = past.slice(-PAST_MAX_GAMES);
  while (trimmed.length > 0 && encoder.encode(JSON.stringify(trimmed)).byteLength > PAST_MAX_BYTES) {
    trimmed.shift();
  }
  return trimmed;
}

export function normal(state: Partial<ChessState> | undefined): ChessState {
  return {
    moves: Array.isArray(state?.moves) ? state!.moves.filter((m) => typeof m === "string") : [],
    white: state?.white ?? null,
    black: state?.black ?? null,
    past: Array.isArray(state?.past) ? state!.past : [],
    rev: typeof state?.rev === "number" && Number.isInteger(state.rev) && state.rev >= 0 ? state.rev : 0,
    mid: typeof state?.mid === "string" && state.mid.length > 0 ? state.mid : null,
  };
}

/** Which piece stands on each square, named by the square it began the game on. */
export type Who = Map<string, string>;

interface Played {
  key: string;
  game: Chess;
  last: { from: string; to: string } | null;
  who: Who;
}

/** Keep track of who is where after a move, the rook of a castling king and a pawn taken in passing included. */
function follow(who: Who, m: Move) {
  const id = who.get(m.from) ?? m.from;
  who.delete(m.from);
  if (m.isEnPassant()) who.delete(m.to[0] + m.from[1]!);
  who.set(m.to, id);
  if (!m.isKingsideCastle() && !m.isQueensideCastle()) return;
  const rank = m.to[1]!;
  const [from, to] = m.isKingsideCastle() ? [`h${rank}`, `f${rank}`] : [`a${rank}`, `d${rank}`];
  who.set(to, who.get(from) ?? from);
  who.delete(from);
}

function playThrough(moves: string[]): Played {
  const game = new Chess();
  const who: Who = new Map();
  for (const row of game.board()) for (const p of row) if (p) who.set(p.square, p.square);
  let last: Played["last"] = null;
  for (const m of moves) {
    try {
      const done = game.move(m);
      follow(who, done);
      last = { from: done.from, to: done.to };
    } catch {
      break;
    }
  }
  return { key: moves.join("\t"), game, last, who };
}

let cached: Played | null = null;
function at(moves: string[]): Played {
  if (cached?.key !== moves.join("\t")) cached = playThrough(moves);
  return cached!;
}

/** The board after the given moves (cached for read-only inspection). A move that makes no sense ends the replay there. */
export function replay(moves: string[]): Chess {
  return at(moves).game;
}

/** The last move played (from/to squares), cached alongside replay() so square taps never rebuild verbose history. */
export function lastMoveOf(moves: string[]): { from: string; to: string } | null {
  return at(moves).last;
}

/** Who stands where, so that a piece can be seen to go from one square to another and stay the same piece. */
export function whoIsWhere(moves: string[]): Who {
  return at(moves).who;
}

export function seatOf(state: ChessState, user: UserId): "w" | "b" | null {
  if (state.white === user) return "w";
  if (state.black === user) return "b";
  return null;
}

/** May this person move right now? Until someone has moved, either may start (and so plays white). */
export function mayMove(state: ChessState, user: UserId, game = replay(state.moves)): boolean {
  if (game.isGameOver()) return false;
  if (!state.white && !state.black) return true;
  return seatOf(state, user) === game.turn();
}

export function targets(state: ChessState, from: string, game = replay(state.moves)): { to: string; promotion: boolean }[] {
  const seen = new Map<string, boolean>();
  for (const m of game.moves({ square: from as Square, verbose: true })) seen.set(m.to, !!m.promotion || seen.get(m.to) === true);
  return [...seen].map(([to, promotion]) => ({ to, promotion }));
}

/** Make a move. Returns what to change in the shared state, or null if the move is not allowed. */
export function play(state: ChessState, user: UserId, from: string, to: string, promotion = "q"): Partial<ChessState> | null {
  if (!mayMove(state, user)) return null;
  // Replay fresh so we never mutate the cached read-only game instance
  const { game, who } = playThrough(state.moves);
  let made;
  try {
    made = game.move({ from, to, promotion });
  } catch {
    return null;
  }
  const nextMoves = [...state.moves, made.san];
  follow(who, made);
  cached = { key: nextMoves.join("\t"), game, last: { from: made.from, to: made.to }, who };
  const patch: Partial<ChessState> = { moves: nextMoves, rev: state.rev + 1, mid: nextMid() };
  if (!state.white && !state.black) {
    patch.white = user;
    patch.black = other(user);
  }
  return patch;
}

export function result(moves: string[], game = replay(moves)): string {
  if (game.isCheckmate()) return game.turn() === "w" ? "0-1" : "1-0";
  if (game.isGameOver()) return "½-½";
  return "*";
}

export interface Status {
  over: boolean;
  /** who is to move, if the seats are taken */
  turn: UserId | null;
  winner: UserId | null;
  kind: "fresh" | "playing" | "check" | "checkmate" | "stalemate" | "draw";
}

export function status(state: ChessState, game = replay(state.moves)): Status {
  const seat = (c: "w" | "b") => (c === "w" ? state.white : state.black);
  const turn = seat(game.turn());
  if (game.isCheckmate()) return { over: true, turn: null, winner: seat(game.turn() === "w" ? "b" : "w"), kind: "checkmate" };
  if (game.isStalemate()) return { over: true, turn: null, winner: null, kind: "stalemate" };
  if (game.isGameOver()) return { over: true, turn: null, winner: null, kind: "draw" };
  if (!state.moves.length) return { over: false, turn, winner: null, kind: "fresh" };
  return { over: false, turn, winner: null, kind: game.isCheck() ? "check" : "playing" };
}

/** Put the pieces back. The game that was on the board is kept, and the two swap colours. */
export function newGame(state: ChessState, now: number): Partial<ChessState> {
  const past = state.moves.length
    ? trimPast([...state.past, { moves: state.moves, result: result(state.moves), white: state.white, black: state.black, at: now }])
    : trimPast(state.past);
  return { moves: [], white: state.black, black: state.white, past, rev: state.rev + 1, mid: nextMid() };
}

/** Only the person who made the last move can take it back. */
export function mayTakeBack(state: ChessState, user: UserId): boolean {
  if (!state.moves.length) return false;
  const lastMover = state.moves.length % 2 === 1 ? state.white : state.black;
  return lastMover === user;
}

export function takeBack(state: ChessState, user: UserId): Partial<ChessState> | null {
  if (!mayTakeBack(state, user)) return null;
  const moves = state.moves.slice(0, -1);
  // in the very first game nobody has a colour until someone moves; after that the two take turns at white
  const nobodyYet = !moves.length && !state.past.length;
  return { moves, ...(nobodyYet ? { white: null, black: null } : {}), rev: state.rev + 1, mid: nextMid() };
}

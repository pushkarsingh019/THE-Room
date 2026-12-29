// How a piece gets to where it is: one that somebody has hold of is a little off the table, one that is put down settles,
// and one that was moved from somewhere else glides there. This is only about how it looks on this screen.
import type { PieceProps } from "../../../shared/pieces";

/** How high it is held, in metres. */
const UP = 0.028;
/** How high something new is put down from. */
const DROP = 0.05;
/** A piece that keeps being moved is in somebody's hand, until it has been still for this long, in seconds. */
const LET_GO = 0.32;
/** All the way round, in steps of turning. */
const ROUND = 24;

let held: string | null = null;
let wake: () => void = () => {};

export const onHold = (f: () => void) => void (wake = f);
export function hold(id: string | null) {
  if (id === held) return;
  held = id;
  wake();
}
export const holding = () => held;

interface Seen {
  /** where it was last said to be */
  said: PieceProps;
  /** where it is shown, and how far it is lifted */
  at: PieceProps;
  lift: number;
  /** how many times it was moved without a pause, and how long ago the last time was */
  moves: number;
  still: number;
}

export class Settling {
  private seen = new Map<string, Seen>();
  private first = true;

  /** Move everything on by `dt` seconds. True while something is still on its way. `calm`: nothing moves by itself. */
  on(all: { id: string; props: PieceProps }[], dt: number, calm: boolean, inHand = held): boolean {
    let busy = false;
    for (const { id, props } of all) {
      let s = this.seen.get(id);
      if (!s) this.seen.set(id, (s = { said: props, at: props, lift: !this.first && !calm && id !== inHand ? DROP : 0, moves: 0, still: 1 }));
      s.still += dt;
      if (props !== s.said) {
        if (props.u !== s.said.u || props.v !== s.said.v || props.on !== s.said.on) {
          s.moves = s.still < LET_GO ? s.moves + 1 : 1;
          s.still = 0;
        }
        s.said = props;
      }
      if (s.still > LET_GO) s.moves = 0;
      const mine = id === inHand;
      const carried = mine || s.moves > 2;
      if (s.moves) busy = true;

      // ---- where it stands. In the hand here it is exactly under the finger; anywhere else it glides
      const k = calm ? 1 : 1 - Math.exp(-dt / 0.07);
      const go = (from: number, to: number, near: number) => (Math.abs(to - from) < near ? to : from + (to - from) * k);
      const a = s.at;
      const jump = a.on !== props.on;
      const place = mine || jump ? { u: props.u, v: props.v } : { u: go(a.u, props.u, 0.0005), v: go(a.v, props.v, 0.0005) };
      // (round the short way)
      const turn = props.turn + ROUND * Math.round((a.turn - props.turn) / ROUND);
      const next = { ...props, ...place, size: go(a.size, props.size, 0.002), turn: jump ? props.turn : go(a.turn, turn, 0.01) };
      if (next.u !== props.u || next.v !== props.v || next.size !== props.size || next.turn !== turn) busy = true;
      else next.turn = props.turn;
      s.at = next;

      // ---- how far it is off the table: up quickly, and down as if it had some weight
      const want = carried ? UP : 0;
      let lift = calm ? want : want > s.lift ? s.lift + (want - s.lift) * (1 - Math.exp(-dt / 0.06)) : Math.max(want, s.lift - dt * (0.1 + (DROP - s.lift) * 3.2));
      if (Math.abs(lift - want) < 0.0004) lift = want;
      if (lift !== want || lift !== s.lift) busy = true;
      s.lift = lift;
    }
    if (this.seen.size > all.length) {
      const here = new Set(all.map((o) => o.id));
      for (const id of this.seen.keys()) if (!here.has(id)) this.seen.delete(id);
    }
    this.first = false;
    return busy;
  }

  of(id: string): { props: PieceProps; lift: number } | null {
    const s = this.seen.get(id);
    return s ? { props: s.at, lift: s.lift } : null;
  }
}

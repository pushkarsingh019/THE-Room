// What the record player is doing at this moment, for whoever draws it. The music sets it; the furniture shows it.

export interface Deck {
  /** the platter is turning */
  turning: boolean;
  /** how far round the record is right now, in radians */
  angle: number;
  /** the arm: null at rest, else from 0 (the needle at the edge of the record) to 1 (at its label) */
  arm: number | null;
  /** the cover of the record that is on, square, or null when there is none */
  cover: CanvasImageSource | null;
  /** changes whenever the cover does, so that it is only sent to the graphics chip once */
  coverId: string;
  /** what is on, in a few words: the song and whose it is ("" when there is nothing on) */
  says: string;
}

const REST: Deck = { turning: false, angle: 0, arm: null, cover: null, coverId: "", says: "" };

let source: ((t: number) => Deck) | null = null;
const listeners = new Set<() => void>();

/** The music says how to tell what the record player is doing at a moment (performance.now(), in milliseconds). */
export function playDeck(now: ((t: number) => Deck) | null) {
  source = now;
  deckChanged();
}
/** Something other than the time has changed: another record, or it was stopped. */
export function deckChanged() {
  for (const l of listeners) l();
}
export const deckNow = (t = performance.now()): Deck => source?.(t) ?? REST;
export const onDeck = (l: () => void) => (listeners.add(l), () => void listeners.delete(l));

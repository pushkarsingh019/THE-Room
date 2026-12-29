// When to try again what has just failed. A graphics chip can lose everything it had, when a laptop sleeps for example or
// when something else on it takes it all, and may need a moment before it gives anything again. Asked too often in that
// moment it only says no; asked once and never again, somebody would stay in their window for the rest of the evening.

/** The first time after this long (in milliseconds), and each time in a row after twice as long, up to so much. */
const FIRST = 2000;
const LONGEST = 60_000;
/** It has to go well for this long before the earlier times are forgotten: nobody should keep coming and going. */
const GOOD = 5 * 60_000;

export class Again {
  private times = 0;
  private from = 0;
  /** It failed just now. Says how long to leave it alone. */
  failed(now: number): number {
    const pause = Math.min(LONGEST, FIRST * 2 ** this.times++);
    this.from = now + pause;
    return pause;
  }
  /** How much longer it is to be left alone. */
  rests(now: number): number {
    return Math.max(0, this.from - now);
  }
  /** Somebody wants it now: it may begin at once. */
  forgive() {
    this.times = this.from = 0;
  }
  /** It works at this moment. */
  works(now: number) {
    if (now - this.from > GOOD) this.times = 0;
  }
}

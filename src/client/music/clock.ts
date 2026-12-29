// What time is it in the room? This device's clock and the room's never agree, so it asks, again and again. An answer
// that was quick to come is a good one: it cannot be further off than half the time it took.

interface Mark {
  /** how long the answer took, and how far the room's clock is ahead of this device's, in milliseconds */
  took: number;
  ahead: number;
  at: number;
}

/** Older than this it is not worth much: two clocks drift apart by a few milliseconds in some minutes. */
const FRESH = 90_000;

export class RoomClock {
  private marks: Mark[] = [];

  /** An answer: when it was asked and when it came by this device's clock, and what the room said. */
  heard(asked: number, said: number, came: number) {
    if (!(came >= asked) || !Number.isFinite(said)) return;
    this.marks = this.marks.filter((m) => came - m.at < FRESH);
    this.marks.push({ took: came - asked, ahead: said - (asked + came) / 2, at: came });
  }

  /** How far the room's clock is ahead, going by the best answer lately; null until there is one. */
  get ahead(): number | null {
    let best: Mark | null = null;
    for (const m of this.marks) if (!best || m.took < best.took) best = m;
    return best?.ahead ?? null;
  }
  /** It cannot be further off than this. */
  get within(): number {
    return this.marks.reduce((least, m) => Math.min(least, m.took / 2), Infinity);
  }
  /** Another network, or this device has slept: what was known is not to be trusted. */
  forget() {
    this.marks = [];
  }
}

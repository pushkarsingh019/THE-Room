// Passing the sound on to whoever is listening. It has a line of its own, beside the one the room talks over, so that
// a poor connection never keeps a word or a note waiting behind the music. Nothing is kept but the last two seconds,
// which whoever comes in later needs to hear the same bar as the other.
import type { ServerWebSocket } from "bun";
import { BEHIND, pack, PACKET_MS, type ClockAsk, type Hear } from "../shared/music";
import type { Heard } from "./music-helper";

/** One device that is listening. */
export interface Ear {
  /** the last packet it has said it got, and the last it was sent */
  got: number;
  sent: number;
  run: number;
  /** until when it is given the small version */
  thinUntil: number;
}
export const newEar = (): Ear => ({ got: -1, sent: -1, run: -1, thinUntil: 0 });

/** More than this on its way to somebody means that their line is slow: they get the small version for a while... */
const SLOW = 600 / PACKET_MS;
const SMALL_FOR = 20_000;
/** ...and with this much on its way, more would only arrive too late. */
const FULL = 1500 / PACKET_MS;

export class Listeners<S extends { ear?: Ear }> {
  private ears = new Set<ServerWebSocket<S>>();
  private last: Heard[] = [];

  /** `says`: what is to be heard of it now (see Hear) */
  constructor(
    private now: () => number,
    private says: () => Hear,
  ) {}

  get count() {
    return this.ears.size;
  }

  open(ws: ServerWebSocket<S>) {
    this.ears.add(ws);
    ws.send(JSON.stringify(this.says()));
    // everything that has not been heard yet in the room, so that they are in step from the first moment
    const t = this.now();
    this.give(ws, this.last.filter((h) => h.at + h.good.length * PACKET_MS > t - BEHIND), true);
    // (all of that at once says nothing about how good their line is: it is only counted from here)
    const ear = ws.data.ear!;
    ear.got = ear.sent;
  }
  close(ws: ServerWebSocket<S>) {
    this.ears.delete(ws);
  }
  /** What they say back: what time is it, and how far they have got. */
  message(ws: ServerWebSocket<S>, text: string) {
    let m: (Partial<ClockAsk> & { run?: unknown; got?: unknown }) | null = null;
    try {
      m = JSON.parse(text);
    } catch {}
    const ear = ws.data.ear;
    if (!m || typeof m !== "object" || !ear) return;
    if (typeof m.c === "number" && Number.isFinite(m.c)) ws.send(JSON.stringify({ c: m.c, s: this.now() }));
    if (typeof m.got === "number" && m.run === ear.run && m.got <= ear.sent) ear.got = Math.max(ear.got, m.got);
  }

  /** The next bit, or several that had to wait for one another. */
  heard(some: Heard[]) {
    const t = this.now();
    const { run } = some[some.length - 1]!;
    this.last = [...this.last, ...some].filter((x) => x.run === run && x.at > t - BEHIND - 500);
    for (const ws of this.ears) this.give(ws, some);
  }

  private give(ws: ServerWebSocket<S>, some: Heard[], all = false) {
    const ear = ws.data.ear!;
    const under = ear.run === some[0]?.run ? ear.sent - ear.got : 0; // already on its way, as far as we have been told
    const t = this.now();
    if (!all && under > SLOW) ear.thinUntil = t + SMALL_FOR;
    if (!all && under > FULL) return; // (this bit is lost to them: see `got`)
    for (const h of some) {
      if (ear.run !== h.run) Object.assign(ear, { run: h.run, got: h.seq - 1, sent: h.seq - 1 });
      ear.sent = h.seq + h.good.length - 1;
      ws.send(pack({ run: h.run, seq: h.seq, at: h.at, packets: t < ear.thinUntil ? h.thin : h.good }));
    }
  }

  /** What is to be heard of it has changed. */
  tell() {
    const m = JSON.stringify(this.says());
    for (const ws of this.ears) ws.send(m);
  }

  /** The needle was lifted, or another record put on: what is left of the old one is not for anybody. */
  forget() {
    this.last = [];
  }
  hangUp(on: (who: S) => boolean = () => true) {
    for (const ws of [...this.ears]) if (on(ws.data) && this.ears.delete(ws)) ws.close();
  }
}

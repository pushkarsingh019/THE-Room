// Moving along the sofa. Somebody who scoots over does not slide like a picture on rails: they lift themselves a little,
// go a hand's width, settle, and go again, leaning the way they are going. All of it is small, and it comes from how far
// and how fast they move, so it is the same whether they were dragged, stepped there or crossed the whole sofa.

/** how far one shuffle takes you, in room units, and how much you rise in it */
const HOP = 88;
const RISE = 5.5;
/** the most you lean, in degrees, and the speed (units a second) at which you do */
const LEAN = 1.7;
const BRISK = 520;

export interface Pose {
  /** along the sofa, in room units */
  x: number;
  /** how far off the seat (up is positive), and how far over to the side in degrees */
  up: number;
  lean: number;
}

export class Scoot {
  private x: number;
  private v = 0;
  private gone = 0;
  private lean = 0;

  constructor(at: number) {
    this.x = at;
  }

  /** Be there at once: for the first time you sit down, and for anyone who would rather have less movement. */
  jump(to: number) {
    this.x = to;
    this.v = this.gone = this.lean = 0;
  }

  /** One moment later. `held` is somebody being pulled along by the hand: they follow it closely. */
  step(to: number, dt: number, held = false): Pose {
    // a spring that never swings past where it is going; in small steps, so that a slow moment does not throw anyone about
    const k = held ? 19 : 6.4;
    for (let left = Math.min(dt, 0.25); left > 1e-6; ) {
      const h = Math.min(left, 1 / 120);
      left -= h;
      const pull = k * k * (to - this.x) - 2 * k * this.v;
      this.v += pull * h;
      this.x += this.v * h;
      this.gone += Math.abs(this.v) * h;
      const over = Math.max(-1, Math.min(1, this.v / BRISK)) * LEAN;
      this.lean += (over - this.lean) * (1 - Math.exp(-h / 0.09));
    }
    if (this.still(to)) this.jump(to);
    const quick = Math.min(1, Math.abs(this.v) / (BRISK * 0.45));
    return { x: this.x, up: Math.abs(Math.sin((this.gone / HOP) * Math.PI)) * RISE * quick, lean: this.lean };
  }

  still(to: number): boolean {
    return Math.abs(to - this.x) < 0.15 && Math.abs(this.v) < 0.8 && Math.abs(this.lean) < 0.02;
  }
}

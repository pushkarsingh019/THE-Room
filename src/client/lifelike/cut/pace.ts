// Whether a device can keep up with cutting people out, from how long each picture takes it.

/** Slower than this for one picture (in milliseconds) and moving begins to look rough: then with less detail. */
const LABOURED = 52;
/**
 * With the least detail of all some of the wall is seen round a head. That is only better than stuttering: so the last step
 * is taken when it is slower than this.
 */
const STUTTERS = 150;
/**
 * Slower than this even with the least detail, and it is no more than a row of stills: then this device cannot do it. That
 * is said within the first moments or not at all. A device that has kept up once stays with it, however busy it gets.
 */
const TOO_SLOW = 400;
/** Both of them on average over the last while (in seconds): opening a film may hold everything up for a moment. */
const PATIENCE = 12;
/** And it has been slow for so much of that time: one long moment is not a slow device. */
const FOR_MOST = 0.4;
/** Nothing is decided before it has been watched for this long. To give up is a bigger step than a little less detail. */
const EASIER_AFTER = 4;
const SURE_AFTER = 10;
/** One picture counts for no more than this (in milliseconds). */
const AT_MOST = 800;

export class Pace {
  private sum = 0;
  private weight = 0;
  private slow = 0;
  private watched = 0;
  private last = 0;
  private since = 0;
  private settled = false;

  /** Somebody sits down who was not here before, or it is to be tried once more: it may turn out to be too much after all. */
  anew(now: number) {
    this.settled = false;
    this.over(now);
  }
  private over(now: number) {
    [this.sum, this.weight, this.slow, this.watched, this.last, this.since] = [0, 0, 0, 0, 0, now];
  }

  /**
   * One picture took so long (in milliseconds), from the camera to the table. It was begun at `asked`; `ready` is when the
   * device was last busy getting ready, which does not count; `eases` is how many steps of less detail are
   * left. Says what is to be done about it, if anything.
   */
  took(ms: number, asked: number, now: number, ready: number, eases: number): "easier" | "cannot" | null {
    if (asked < Math.max(ready, this.since)) return null;
    const dt = this.last ? Math.min(0.5, (now - this.last) / 1000) : 0;
    const kept = Math.exp(-dt / PATIENCE);
    this.last = now;
    this.sum = this.sum * kept + Math.min(AT_MOST, ms) * (1 - kept);
    this.slow = this.slow * kept + (ms > LABOURED ? 1 - kept : 0);
    this.weight = this.weight * kept + (1 - kept);
    this.watched += dt;
    const cost = this.sum / this.weight;
    const late = this.watched > SURE_AFTER;
    const what = eases > 0 && this.watched > EASIER_AFTER && cost > (eases > 1 ? LABOURED : STUTTERS) && this.slow > FOR_MOST * this.weight ? "easier" : late && cost > TOO_SLOW && eases <= 0 && !this.settled ? "cannot" : null;
    if (what === "cannot" || (late && cost <= TOO_SLOW)) this.settled = true; // (either way it is settled)
    if (what) this.over(now);
    return what;
  }
}

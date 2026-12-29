// What was written here and the room has not heard of yet, kept on this device until it has.
//
// A letter goes from the page's frame to the room as a message, and is safe once the room has it. When the page is closed
// at that very moment, on a computer with its hands full, the message is never read. So it is written down here first, and
// the next time this page is opened whatever was left is handed over then. A piece that comes twice does no harm.
const DAY = 24 * 60 * 60 * 1000;
/** Left by a page that never came back (somebody erased it): not kept for ever. */
const LONGEST = 60 * DAY;

export class Safe {
  private pieces: string[] = [];
  private readonly mine: string;

  /** `page` is whose writing on which page this is; `tab` tells two windows with the same page apart. */
  constructor(
    private readonly store: Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem"> | null,
    private readonly page: string,
    tab: string,
    private readonly now: () => number = Date.now,
  ) {
    this.mine = `${page}:${tab}`;
  }

  keep(piece: string) {
    this.pieces.push(piece);
    try {
      this.store?.setItem(this.mine, JSON.stringify({ at: this.now(), pieces: this.pieces }));
    } catch {} // (no space, or not allowed to: then it is as it was before there was this)
  }

  /** The room has all of it. */
  heard() {
    if (!this.pieces.length) return;
    this.pieces = [];
    try {
      this.store?.removeItem(this.mine);
    } catch {}
  }

  /**
   * What earlier windows left here for this page. `take` gets all of it, and only then is it let go of. (It may belong to
   * a window that is still open and about to be heard. Then the room gets it twice.)
   */
  left(take: (pieces: string[]) => void) {
    try {
      const all = Array.from({ length: this.store?.length ?? 0 }, (_, i) => this.store!.key(i)!).filter((k) => k.startsWith("page:") && k !== this.mine);
      const here: string[] = [];
      const done: string[] = [];
      for (const key of all) {
        const was = parse(this.store!.getItem(key));
        const ours = key.startsWith(`${this.page}:`);
        if (ours && was) here.push(...was.pieces);
        if (ours || !was || this.now() - was.at > LONGEST) done.push(key);
      }
      if (here.length) take(here);
      for (const key of done) this.store!.removeItem(key);
    } catch {}
  }
}

function parse(text: string | null): { at: number; pieces: string[] } | null {
  try {
    const v = JSON.parse(text ?? "");
    return typeof v.at === "number" && Array.isArray(v.pieces) ? { at: v.at, pieces: v.pieces.filter((p: unknown) => typeof p === "string") } : null;
  } catch {
    return null;
  }
}

// How a page is kept in the room: in pieces, each under a key of its own ("u:", then who, then a name used only once).
//
// Every bit of writing goes in as a new piece. A piece is never changed, and it does not matter in which order pieces are read
// or whether one is read twice. Now and then many are folded into one, and that is where writing could be lost: a letter may
// arrive just as the other person's device is folding. So a fold is a piece like any other, under a new key, and the
// same change that brings it takes away exactly the pieces that are inside it. A piece it did not know about simply stays.
// Both may fold at the same moment, or out of signal and an hour late: at worst something is kept twice until the next fold.
import type { UserId } from "../../shared/doc";
import * as Y from "yjs";

type State = Record<string, unknown>;

/** The most a folded page may be in one piece, in letters: well under what the room lets through in one message. */
export const PIECE = 180_000;
/** When a page is full. The room itself stops at 1 MB, and there must be space left to rub things out. */
export const FULL = 900_000;

const isPiece = (key: string, value: unknown): value is string => key.startsWith("u:") && typeof value === "string";
export const pieceKey = (who: UserId) => `u:${who}${[...crypto.getRandomValues(new Uint8Array(8))].map((b) => b.toString(36).padStart(2, "0")).join("")}`;
const whose = (key: string) => key[2];

export function pack(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
const unpack = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

/** How much of the room's space the writing takes. */
export const sizeOf = (state: State) => Object.entries(state).reduce((n, [k, v]) => (isPiece(k, v) ? n + k.length + v.length : n), 0);

/** Put pieces into a page. Gives back the keys of those that could be read; one that is damaged must not take the rest with it. */
function put(doc: Y.Doc, pieces: [string, string][], by?: unknown): string[] {
  const good: string[] = [];
  const read = () => {
    for (const [key, value] of pieces) {
      try {
        const bytes = unpack(value);
        Y.decodeUpdate(bytes); // (a damaged one is noticed here, before any of it is in)
        Y.applyUpdate(doc, bytes);
        good.push(key);
      } catch {}
    }
  };
  Y.transact(doc, read, by, false); // false: this was not written here
  return good;
}

const piecesIn = (state: State) => Object.entries(state).filter((e): e is [string, string] => isPiece(...e));

/** Many pieces as one, if there is anything to fold: the change to make to the room's state. */
export function fold(state: State, who: UserId): State | null {
  const all = piecesIn(state);
  const whole = new Y.Doc(); // (a fresh one also lets go of what has been rubbed out)
  const good = put(whole, all);
  let one = pack(Y.encodeStateAsUpdate(whole));
  let inside = good;
  if (one.length > PIECE) {
    // a page with years of writing in it: leave the large pieces as they are, and fold only the small ones
    const small = all.filter(([k, v]) => good.includes(k) && v.length < PIECE / 4);
    let size = 0;
    const some = small.filter(([, v]) => (size += v.length) < PIECE);
    if (some.length < 2) return null;
    one = pack(Y.mergeUpdates(some.map(([, v]) => unpack(v))));
    inside = some.map(([k]) => k);
  }
  if (inside.length < 2) return null;
  return { ...Object.fromEntries(inside.map((k) => [k, null])), [pieceKey(who)]: one };
}

/** What this page has and the room has not. There should be nothing, unless the room could not keep something. */
export function missing(doc: Y.Doc, state: State): Uint8Array | null {
  const room = new Y.Doc();
  put(room, piecesIn(state));
  const before = Y.snapshot(room);
  const more = Y.encodeStateAsUpdate(doc, Y.encodeStateVector(room));
  Y.applyUpdate(room, more);
  return Y.equalSnapshots(before, Y.snapshot(room)) ? null : more;
}

/** One device's side of a page: what it has read from the room, and what it has yet to tell it. */
export class Keeper {
  private readonly read = new Set<string>();
  private waiting: Uint8Array[] = [];

  constructor(
    private readonly room: { me: UserId; state: State; set(patch: State, opts?: { live?: boolean }): void },
    readonly doc: Y.Doc,
    /** there is something to send */
    private readonly soon: () => void = () => {},
    /** where it is written down until the room has heard of it (safe.ts) */
    private readonly safe?: { keep(piece: string): void },
  ) {
    doc.on("update", (bytes: Uint8Array, _by: unknown, _doc: Y.Doc, tr: Y.Transaction) => {
      if (!tr.local) return; // (Yjs also clears away marks that no longer mark anything; that counts as written here, and is sent)
      this.waiting.push(bytes);
      this.soon();
    });
  }
  private fresh(state: State) {
    return piecesIn(state).filter(([k]) => !this.read.has(k));
  }

  /** The page as it will be when the pieces that are new have been read. This one stays as it is. Null if nothing is new. */
  ahead(state: State): Y.Doc | null {
    const fresh = this.fresh(state);
    if (!fresh.length) return null;
    const next = new Y.Doc();
    Y.applyUpdate(next, Y.encodeStateAsUpdate(this.doc));
    put(next, fresh);
    return next;
  }

  /** Read the pieces that are new. They come in as written by `them` or by this person on another device. */
  take(state: State) {
    const fresh = this.fresh(state);
    if (!fresh.length) return;
    for (const [k] of fresh) this.read.add(k);
    const theirs = fresh.find(([k]) => whose(k) !== this.room.me);
    put(this.doc, fresh, theirs ? whose(theirs[0]) : this.room.me);
  }

  /** Send what has been written since the last time, if anything. */
  send(): boolean {
    if (!this.waiting.length) return false;
    const one = this.waiting.length === 1 ? this.waiting[0]! : Y.mergeUpdates(this.waiting);
    this.waiting = [];
    this.add(one);
    return true;
  }

  private add(bytes: Uint8Array) {
    const key = pieceKey(this.room.me);
    const piece = pack(bytes);
    this.read.add(key);
    this.safe?.keep(piece);
    this.room.set({ [key]: piece }, { live: true });
  }

  /** Pieces written here before, which the room may never have got: they are on the page again, and it gets what it has not. */
  again(pieces: string[]) {
    put(this.doc, pieces.map((p) => ["", p]), this.room.me);
    this.mend();
  }

  /** How many pieces the page is in. */
  get pieces() {
    return piecesIn(this.room.state).length;
  }

  tidy() {
    const patch = fold(this.room.state, this.room.me);
    if (!patch) return;
    // it need not be read here, unless there is something in it that has yet to come in (main.ts makes news wait now and then)
    const known = Object.entries(patch).every(([k, v]) => v !== null || this.read.has(k));
    if (known) for (const [k, v] of Object.entries(patch)) if (v !== null) this.read.add(k);
    this.room.set(patch, { live: true });
  }

  /** Make sure the room has everything that is on this page. True if something had to be sent again. */
  mend(): boolean {
    this.send();
    const more = missing(this.doc, this.room.state);
    if (more) this.add(more);
    return !!more;
  }
}

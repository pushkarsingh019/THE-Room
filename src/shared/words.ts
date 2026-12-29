// Two people writing in the same note. Whoever writes sends the words they started from along with the new ones, so
// what they changed can be put into the note as it is by now, instead of over it.
//
// The server decides, and tells everybody how the note reads now. But the writer's own screen shows it before the server
// has answered and must get the same words, so nothing here may depend on the time, on chance, or on whose screen it is.

/** One place where a text was changed: what stood from `from` up to `to` became `text`. */
export interface Edit {
  from: number;
  to: number;
  text: string;
}

/** More comparing than this is not worth the wait; the whole stretch then counts as rewritten. */
const MOST_TO_COMPARE = 2_000_000;

/** The second half of a character that takes two places (an emoji): never cut in front of it. */
const halfway = (s: string, i: number) => i > 0 && i < s.length && (s.charCodeAt(i) & 0xfc00) === 0xdc00 && (s.charCodeAt(i - 1) & 0xfc00) === 0xd800;

interface Piece {
  text: string;
  at: number;
}
const pieces = (s: string, what: RegExp): Piece[] => [...s.matchAll(what)].map((m) => ({ text: m[0], at: m.index }));

/** The pieces two texts have in common, in order, and as many of them as possible. Null if it is too much to compare. */
function common(a: Piece[], b: Piece[]): [Piece, Piece][] | null {
  let start = 0;
  while (start < a.length && start < b.length && a[start]!.text === b[start]!.text) start += 1;
  let end = 0;
  while (end < a.length - start && end < b.length - start && a[a.length - 1 - end]!.text === b[b.length - 1 - end]!.text) end += 1;
  const n = a.length - start - end;
  const m = b.length - start - end;
  if (n * m > MOST_TO_COMPARE) return null;
  // most[i][j]: how many can be kept from a[i] and b[j] onwards
  const wide = m + 1;
  const most = new Uint16Array((n + 1) * wide);
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      most[i * wide + j] = a[start + i]!.text === b[start + j]!.text ? most[(i + 1) * wide + j + 1]! + 1 : Math.max(most[(i + 1) * wide + j]!, most[i * wide + j + 1]!);
    }
  }
  const pairs: [Piece, Piece][] = [];
  for (let i = 0; i < start; i++) pairs.push([a[i]!, b[i]!]);
  for (let i = 0, j = 0; i < n && j < m; ) {
    if (a[start + i]!.text === b[start + j]!.text) pairs.push([a[start + i++]!, b[start + j++]!]);
    else if (most[(i + 1) * wide + j]! >= most[i * wide + j + 1]!) i += 1;
    else j += 1;
  }
  for (let i = end; i > 0; i--) pairs.push([a[a.length - i]!, b[b.length - i]!]);
  return pairs;
}

/** If something was only put in, or only taken out, in one place: that one change. */
function oneChange(a: string, b: string): Edit | null {
  const [short, long] = a.length < b.length ? [a, b] : [b, a];
  let start = 0;
  while (start < short.length && a[start] === b[start]) start += 1;
  while (halfway(a, start) || halfway(b, start)) start -= 1;
  let end = 0;
  while (end < short.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  while (halfway(a, a.length - end) || halfway(b, b.length - end)) end -= 1;
  if (start + end < short.length) return null;
  // "one three" to "one two three": it was "two " that was put in, not "wo t"
  const size = long.length - short.length;
  if (/\s/.test(long.slice(start, start + size))) {
    const inWord = (i: number) => !blank(long[i - 1]) && !blank(long[i]);
    let from = start;
    while (from > 0 && inWord(from) && long[from - 1] === long[from + size - 1]) from -= 1;
    if (!inWord(from)) start = from;
  }
  return { from: start, to: start + a.length - short.length, text: b.slice(start, start + b.length - short.length) };
}

/** What happened to one stretch in which no whole word stayed the same. */
function within(a: string, b: string, at: number): Edit[] {
  if (a === b) return [];
  const one = oneChange(a, b);
  if (one) return [{ from: at + one.from, to: at + one.to, text: one.text }];
  // somebody typing in front of a word is up against it until they press space: "applesmilk" is still "milk"
  const split = joinedWord(a, b);
  if (split) return [...within(a.slice(0, split.a), b.slice(0, split.b), at), ...within(a.slice(split.a + split.size), b.slice(split.b + split.size), at + split.a + split.size)];
  // anything else is something new in its place; the blank space on either side has no part in it
  let start = 0;
  while (blank(a[start]) && a[start] === b[start]) start += 1;
  let end = 0;
  while (blank(a[a.length - 1 - end]) && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
  return [{ from: at + start, to: at + a.length - end, text: b.slice(start, b.length - end) }];
}

/** The longest beginning or end that a word of one text shares with a word of the other. */
function joinedWord(a: string, b: string): { a: number; b: number; size: number } | null {
  let best: { a: number; b: number; size: number } | null = null;
  const [x, y] = [pieces(a, /\S+/g), pieces(b, /\S+/g)];
  if (x.length * y.length > MOST_TO_COMPARE / 20) return null;
  for (const p of x) {
    for (const q of y) {
      const most = Math.min(p.text.length, q.text.length);
      let start = 0;
      while (start < most && p.text[start] === q.text[start]) start += 1;
      let end = 0;
      while (end < most && p.text[p.text.length - 1 - end] === q.text[q.text.length - 1 - end]) end += 1;
      const size = Math.max(start, end);
      if ((size < 3 && size < most) || size <= (best?.size ?? 0)) continue; // a letter or two in common means nothing
      best = start >= end ? { a: p.at, b: q.at, size } : { a: p.at + p.text.length - size, b: q.at + q.text.length - size, size };
    }
  }
  return best;
}

/** Everything that was changed between two versions of a text, in order. */
export function editsBetween(a: string, b: string): Edit[] {
  if (a === b) return [];
  const one = oneChange(a, b);
  if (one) return [one];
  const kept = common(pieces(a, /\S+/g), pieces(b, /\S+/g));
  if (!kept) return [{ from: 0, to: a.length, text: b }];
  // the words that stayed, and what became of the stretches in between them
  const out: Edit[] = [];
  let i = 0;
  let j = 0;
  for (const [p, q] of kept) {
    out.push(...within(a.slice(i, p.at), b.slice(j, q.at), i));
    i = p.at + p.text.length;
    j = q.at + q.text.length;
  }
  return [...out, ...within(a.slice(i), b.slice(j), i)];
}

const blank = (c: string | undefined) => c === undefined || /\s/.test(c);

/**
 * The note with both people's changes in it. `mine` was written starting from `base`, and meanwhile the note became
 * `now`. Whatever either put in is there, and whatever either took out is gone. It also says where a cursor at `caret`
 * in `mine` belongs afterwards: by the same words.
 *
 * Where both wrote in the very same place, one person's words come first (`mineFirst`), whoever was quicker: otherwise
 * two people typing at the end of one list would get each other's letters in the middle of their words.
 */
export function bothWrote(base: string, mine: string, now: string, mineFirst: boolean, caret = 0): { text: string; caret: number } {
  if (now === base) return { text: mine, caret };
  const ours = editsBetween(base, mine);
  const all = [...ours.map((e) => ({ e, turn: mineFirst ? 0 : 1 })), ...editsBetween(base, now).map((e) => ({ e, turn: mineFirst ? 1 : 0 }))];
  // somebody halfway through a word finishes it before the other's next word starts
  const finishes = (e: Edit) => e.from > 0 && !blank(base[e.from - 1]) && !!e.text && !blank(e.text[0]);
  all.sort((p, q) => p.e.from - q.e.from || Number(finishes(q.e)) - Number(finishes(p.e)) || p.turn - q.turn);

  // the cursor is either in something I put in, or at a place in the words we both started from
  let inside: Edit | null = null;
  let spot = caret;
  for (const e of ours) {
    if (spot < e.from) break;
    if (e.text && spot <= e.from + e.text.length) {
      inside = e;
      spot -= e.from;
      break;
    }
    spot -= e.text.length - (e.to - e.from);
  }

  let out = "";
  let at = 0;
  let found = -1;
  let last: Edit | null = null;
  let put: Edit | null = null; // the words `out` ends with, if somebody just put them in
  // two words that nobody wrote as one do not become one, because the space between them was taken out or never typed
  const add = (text: string, apart: boolean) => {
    if (apart && text && out && !blank(out[out.length - 1]) && !blank(text[0])) out += " ";
  };
  const keepTo = (to: number) => {
    const next = base.slice(at, Math.max(at, to));
    add(next, !!put && put.to < at && blank(base[at - 1]));
    if (!inside && found < 0 && spot <= at + next.length) found = out.length + Math.max(0, spot - at);
    if (!next) return;
    out += next;
    at = to;
    put = null;
  };
  for (const { e } of all) {
    keepTo(e.from);
    add(e.text, blank(base[e.from - 1]) || (!!last?.text && last.from === e.from && blank(base[e.from])));
    if (inside === e) found = out.length + spot;
    out += e.text;
    if (e.text) put = e;
    at = Math.max(at, e.to);
    last = e;
  }
  keepTo(base.length);
  return { text: out, caret: found < 0 ? out.length : found };
}

/** Where the cursor belongs after the words around it became others: by the same words as before. */
export const caretAfter = (was: string, now: string, caret: number): number => bothWrote(was, was, now, true, caret).caret;

interface Written {
  props?: Record<string, any>;
  baseText?: string;
  expected?: unknown;
}
const wrote = (p: Written) => typeof p.props?.text === "string";

/**
 * Whether two changes to one thing, made one after the other here, can be sent as one. Not when the other person's
 * words came in between: sent as one, those words would look like something this person had written. And not when it
 * was something else in another place (a word taken back, then one put in): as two, nobody has to guess what was done.
 * Only when a great many wait, because the room is out of reach, are they joined all the same (`many`).
 */
export function canJoin(first: Written, then: Written, many = false): boolean {
  if (first.expected || then.expected) return false;
  if (!wrote(first) || then.baseText === undefined) return true;
  return first.props!.text === then.baseText && (many || first.baseText === undefined || !!oneChange(first.baseText, then.props!.text));
}

/** What two changes sent as one were written on top of. */
export function joinedBase(first: Written, then: Written): { baseText?: string } {
  const from = !wrote(then) || (wrote(first) && then.baseText !== undefined) ? first.baseText : then.baseText;
  return from === undefined ? {} : { baseText: from };
}

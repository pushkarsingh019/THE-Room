// Writing in a note. Both people can write in the same one at the same time: what one of them types is sent as a change
// to the words they had in front of them, and the other's words are brought in around the cursor.
import { LIMITS } from "../shared/doc";
import { bothWrote, canJoin, caretAfter, editsBetween } from "../shared/words";
import { change, get, keptWords, subscribe, toast } from "./store";

/** The part of a <textarea> that is needed here. */
export type Box = Pick<HTMLTextAreaElement, "value" | "selectionStart" | "selectionEnd" | "selectionDirection" | "scrollTop" | "setSelectionRange">;

/**
 * Something this person did, so it can be undone without touching what the other wrote: the words before and after it.
 * When the other's words come in they go into every step as well, so the last step always ends at what is in the box.
 */
interface Step {
  before: string;
  after: string;
  at: number;
}

export type Pen = ReturnType<typeof writeIn>;

export function writeIn(id: string, box: Box) {
  const plain = (text: unknown) => (typeof text === "string" ? text.replace(/\r\n?/g, "\n") : null); // (a box holds no other line ends)
  const inRoom = () => plain(get().doc?.objects[id]?.props.text);
  let shown = box.value; // the words in the box: everything typed is a change to these
  let kept = plain(keptWords(id)) ?? shown; // the words as the server has them, without what is still on its way there
  let composing = false; // in the middle of a letter that takes several keys: the box must be left alone
  const done: Step[] = [];
  const undone: Step[] = [];

  function fill(text: string, start: number, end = start) {
    const { selectionDirection, scrollTop } = box;
    box.value = text;
    box.setSelectionRange(start, end, selectionDirection);
    box.scrollTop = scrollTop;
    shown = text;
  }

  /** Bring in whatever changed in the room, keeping the cursor by the same words. */
  function show() {
    const now = inRoom();
    if (composing || now === null) return;
    const before = kept;
    kept = plain(keptWords(id)) ?? now;
    if (now === shown) return;
    const place = (caret: number) => {
      const both = bothWrote(before, shown, kept, get().me === "a", caret);
      return both.text === now ? both.caret : caretAfter(shown, now, caret);
    };
    follow(done, "after", "before", shown, now);
    follow(undone, "before", "after", shown, now);
    fill(now, place(box.selectionStart), place(box.selectionEnd));
  }

  /** The words came to be others than `was`: put that into every step, from the nearest to the furthest. */
  function follow(steps: Step[], near: "before" | "after", far: "before" | "after", was: string, is: string) {
    for (let i = steps.length - 1; i >= 0; i--) {
      const s = steps[i]!;
      const next = bothWrote(was, s[far], is, true).text;
      was = s[far];
      s[near] = is;
      s[far] = is = next;
    }
  }

  const send = (from: string, to: string) => change([{ op: "patch", id, props: { text: to }, baseText: from }], { live: true });

  function remember(before: string, after: string) {
    const last = done[done.length - 1];
    const at = Date.now();
    const grows = after.length > before.length;
    // letters typed in one go, in one place, are undone in one go
    const onePlace = last && canJoin({ props: { text: last.after }, baseText: last.before }, { props: { text: after }, baseText: before });
    if (last && onePlace && at - last.at < 900 && grows === last.after.length > last.before.length && Math.abs(last.after.length - last.before.length) < 40) {
      last.after = after;
      last.at = at;
    } else done.push({ before, after, at });
    if (done.length > 100) done.shift();
    undone.length = 0;
  }

  function typed() {
    const was = shown;
    const fits = composing ? null : whatFits(was, box.value);
    if (fits) fill(fits.text, fits.caret);
    shown = box.value;
    if (shown !== was) {
      remember(was, shown);
      send(was, shown);
      show();
    }
    if (fits) toast("This note is full.");
  }

  /** Take one step back or forward, and put the cursor where that was. */
  function step(to: string) {
    const was = shown;
    const last = editsBetween(was, to).pop();
    shown = to;
    if (!send(was, to)) return void (shown = was);
    fill(to, last ? last.from + last.text.length : box.selectionStart);
    show();
  }

  const stop = subscribe(show);
  return {
    stop,
    typed,
    compose(on: boolean) {
      composing = on;
      if (on) return;
      typed();
      show(); // what came in meanwhile
    },
    undo() {
      const s = composing ? undefined : done.pop();
      if (!s) return;
      undone.push(s);
      step(s.before);
    },
    redo() {
      const s = composing ? undefined : undone.pop();
      if (!s) return;
      done.push({ ...s, at: 0 });
      step(s.after);
    },
  };
}

/** When a note is full: as much of what was just put in as still fits, and where that ends. Null if it all fits. */
export function whatFits(was: string, now: string): { text: string; caret: number } | null {
  const most = Math.max(LIMITS.noteText, was.length);
  const over = now.length - most;
  if (over <= 0) return null;
  let start = 0;
  while (start < was.length && was[start] === now[start]) start += 1;
  let end = 0;
  while (end < was.length - start && was[was.length - 1 - end] === now[now.length - 1 - end]) end += 1;
  let put = now.slice(start, Math.max(start, now.length - end - over));
  if (/[\ud800-\udbff]$/.test(put)) put = put.slice(0, -1); // not half an emoji
  return { text: now.slice(0, start) + put + now.slice(now.length - end), caret: start + put.length };
}

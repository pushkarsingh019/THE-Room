// The writing on a page, and how two people change it at once.
//
// To the room a page is one long run of letters (a Yjs text; yjs.dev, MIT licence). A line begins with a "\n", and what kind
// of line it is (a heading, a point in a list, something to tick off) is a mark on that "\n". The first line is the title;
// it needs no "\n". To the person writing it is a ProseMirror document of lines (prosemirror.net, MIT licence).
//
// Editors usually give every line a box of its own. Then what one person writes in a line is lost when the other, at the same
// moment or out of signal, joins that line to the one above: the box is thrown away with the words in it. Here joining two
// lines takes away one "\n" and nothing else, so there is nothing for anyone's words to be lost with.
import { Schema, Slice, type Mark, type Node } from "prosemirror-model";
import { EditorState, TextSelection, type Plugin, type Transaction } from "prosemirror-state";
import { ReplaceStep } from "prosemirror-transform";
import * as Y from "yjs";

export type Kind = "heading" | "point" | "tick";
const KINDS: unknown[] = ["heading", "point", "tick"] satisfies Kind[];

export const schema = new Schema({
  nodes: {
    doc: { content: "line+" },
    line: {
      content: "text*",
      attrs: { kind: { default: null }, done: { default: null } },
      parseDOM: [
        { tag: "li", attrs: { kind: "point" } },
        ...["h1", "h2", "h3", "h4", "h5", "h6"].map((tag) => ({ tag, attrs: { kind: "heading" } })),
        { tag: "p" },
      ],
      // (for copying; on the page itself lines are drawn by main.ts)
      toDOM: ({ attrs: { kind, done } }) => (kind === "heading" ? ["h2", 0] : kind === "tick" ? ["li", { "data-done": done ? "yes" : "no" }, 0] : [kind ? "li" : "p", 0]),
    },
    text: {},
  },
  marks: {
    bold: { parseDOM: [{ tag: "b" }, { tag: "strong" }], toDOM: () => ["b", 0] },
    italic: { parseDOM: [{ tag: "i" }, { tag: "em" }], toDOM: () => ["i", 0] },
  },
});
const { bold, italic } = schema.marks as { bold: Schema["marks"][string]; italic: Schema["marks"][string] };

// ---------------------------------------------------------------- one letter, and how it looks

/** What is marked on a letter. On a "\n" only the first two count, on any other letter only the last two. */
interface Look {
  kind: Kind | null;
  done: true | null;
  bold: true | null;
  italic: true | null;
}

/** There is only one of each look, so two can be compared with ===. */
const looks = new Map<string, Look>();
function look(letter: string, marked: Record<string, unknown> = {}): Look {
  const line = letter === "\n";
  const it: Look = {
    kind: line && KINDS.includes(marked.kind) ? (marked.kind as Kind) : null,
    done: line && marked.done === true ? true : null,
    bold: !line && marked.bold === true ? true : null,
    italic: !line && marked.italic === true ? true : null,
  };
  const key = `${it.kind}${it.done}${it.bold}${it.italic}`;
  if (!looks.has(key)) looks.set(key, it);
  return looks.get(key)!;
}
const lookOf = (words: Node) => look("", { bold: !!bold.isInSet(words.marks), italic: !!italic.isInSet(words.marks) });
const marksOf = (l: Look): Mark[] => [...(l.bold ? [bold.create()] : []), ...(l.italic ? [italic.create()] : [])];

interface Run {
  text: string;
  looks: Look[];
}

/** Some lines of a document as a run of letters. */
function run(doc: Node, from: number, to: number): Run {
  const out: Run = { text: "", looks: [] };
  const add = (text: string, l: Look) => {
    out.text += text;
    for (let i = 0; i < text.length; i++) out.looks.push(l);
  };
  for (let i = from; i < to; i++) {
    const line = doc.child(i);
    if (i > 0) add("\n", look("\n", line.attrs));
    line.forEach((words) => add(words.text!.replace(/\n/g, " "), lookOf(words)));
  }
  return out;
}

/** The place in the run of letters for a place in the document… */
export const indexOf = (doc: Node, pos: number) => Math.max(0, pos - 1 - doc.resolve(pos).index(0));

/** …and the other way round. */
export function posOf(doc: Node, index: number): number {
  let pos = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const line = doc.child(i);
    if (index <= line.content.size) return pos + 1 + index;
    index -= line.content.size + 1;
    pos += line.nodeSize;
  }
  return doc.content.size - 1;
}

/** The document a run of letters stands for. */
export function read(text: Y.Text): Node {
  const lines: { attrs?: Look; words: Node[] }[] = [{ words: [] }];
  for (const op of text.toDelta()) {
    for (const part of lettersOf(op.insert).split(/(\n)/)) {
      if (part === "\n") lines.push({ attrs: look("\n", op.attributes), words: [] });
      else if (part) lines[lines.length - 1]!.words.push(schema.text(part, marksOf(look(part, op.attributes))));
    }
  }
  return schema.node("doc", null, lines.map(({ attrs, words }) => schema.node("line", attrs ? { kind: attrs.kind, done: attrs.done } : null, words)));
}
/** Anything that is not writing (a later version might put it there) keeps its place, as a sign that something is there. */
const lettersOf = (insert: unknown) => (typeof insert === "string" ? insert : "\ufffc");

/** How many lines at the start and at the end are the same in two documents. */
function sameLines(a: Node, b: Node): { left: number; right: number } {
  const most = Math.min(a.childCount, b.childCount);
  let left = 0;
  while (left < most && a.child(left).eq(b.child(left))) left++;
  let right = 0; // (the first line is never counted here: it has no "\n", so it is not the same line anywhere else)
  while (right < most - Math.max(left, 1) && a.child(a.childCount - 1 - right).eq(b.child(b.childCount - 1 - right))) right++;
  return { left, right };
}

/** Whether one line of a document would be left alone if the document became what these letters say. */
export function leavesAlone(doc: Node, line: number, text: Y.Text): boolean {
  const { left, right } = sameLines(doc, read(text));
  return line < left || line >= doc.childCount - right;
}

// ---------------------------------------------------------------- from the document to the letters

const highHalf = (s: string, i: number) => /[\ud800-\udbff]/.test(s[i] ?? "");

/**
 * Do to the letters what was done to the document, touching nothing that did not change: letters stay the same letters when
 * only their look is different. `near` is where the change ended, so that a second "o" typed in "too" is that one.
 */
export function write(text: Y.Text, before: Node, after: Node, near?: number) {
  const { left, right } = sameLines(before, after);
  let start = 0;
  for (let i = 0; i < left; i++) start += after.child(i).content.size + (i ? 1 : 0);

  const old = run(before, left, before.childCount - right);
  const now = run(after, left, after.childCount - right);
  const shorter = Math.min(old.text.length, now.text.length);
  let tail = 0;
  const sameTail = (upTo: number) => {
    while (tail < upTo && old.text[old.text.length - 1 - tail] === now.text[now.text.length - 1 - tail]) tail++;
  };
  sameTail(Math.min(shorter, near === undefined ? shorter : Math.max(0, now.text.length - Math.max(0, near - start))));
  let head = 0;
  while (head < shorter - tail && old.text[head] === now.text[head]) head++;
  sameTail(shorter - head);
  // one emoji can be two letters long, and half of one is nothing
  if (head && highHalf(now.text, head - 1)) head--;
  if (tail && highHalf(now.text, now.text.length - tail - 1)) tail--;

  const end = now.text.length - tail;
  const each = (from: number, to: number, changed: (i: number) => boolean, then: (i: number, n: number) => void) => {
    for (let i = from; i < to; ) {
      let n = 1;
      const yes = changed(i);
      while (i + n < to && now.looks[i + n] === now.looks[i] && changed(i + n) === yes) n++;
      if (yes) then(i, n);
      i += n;
    }
  };
  each(head, end, () => true, (i, n) => text.insert(start + i, now.text.slice(i, i + n), { ...now.looks[i]! }));
  const cut = old.text.length - tail - head;
  if (cut) text.delete(start + end, cut);
  const shift = old.text.length - now.text.length;
  each(0, now.text.length, (i) => (i < head ? old.looks[i] !== now.looks[i] : i >= end && old.looks[i + shift] !== now.looks[i]), (i, n) => text.format(start + i, n, { ...now.looks[i]! }));
}

// ---------------------------------------------------------------- from the letters to the document

/** Do to the document what was done to the letters. Gives back where in the document the last change ended. */
export function follow(tr: Transaction, delta: Y.YTextEvent["delta"]): number | null {
  let index = 0;
  let last: number | null = null;
  const at = (i: number) => posOf(tr.doc, i);
  for (const op of delta) {
    if (op.delete) {
      // the line it begins in stays the line it was
      tr.step(new ReplaceStep(at(index), at(index + op.delete), Slice.empty));
      last = at(index);
    } else if (op.insert !== undefined) {
      for (const part of lettersOf(op.insert).split(/(\n)/)) {
        if (!part) continue;
        const l = look(part, op.attributes);
        if (part === "\n") tr.split(at(index), 1, [{ type: schema.nodes.line!, attrs: { kind: l.kind, done: l.done } }]);
        else tr.insert(at(index), schema.text(part, marksOf(l)));
        index += part.length;
      }
      last = at(index);
    } else if (op.retain) {
      if (op.attributes) {
        remark(tr, index, index + op.retain, op.attributes);
        last = at(index + op.retain);
      }
      index += op.retain;
    }
  }
  return last;
}

function remark(tr: Transaction, from: number, to: number, marked: Record<string, unknown>) {
  const [a, b] = [posOf(tr.doc, from), posOf(tr.doc, to)];
  for (const mark of [bold, italic]) {
    if (!(mark.name in marked)) continue;
    if (marked[mark.name] === true) tr.addMark(a, b, mark.create());
    else tr.removeMark(a, b, mark);
  }
  if (!("kind" in marked || "done" in marked)) return;
  let index = -1; // of the "\n" each line begins with
  tr.doc.forEach((line, pos, i) => {
    if (i && index >= from && index < to) {
      const l = look("\n", { ...line.attrs, ...marked });
      if (l.kind !== line.attrs.kind) tr.setNodeAttribute(pos, "kind", l.kind);
      if (l.done !== line.attrs.done) tr.setNodeAttribute(pos, "done", l.done);
    }
    index += line.content.size + 1;
  });
}

/** Make the document exactly what the letters say, and leave the caret where it was among them. */
function correct(tr: Transaction, right: Node) {
  const [anchor, head] = [indexOf(tr.doc, tr.selection.anchor), indexOf(tr.doc, tr.selection.head)];
  const same = sameLines(tr.doc, right);
  const place = (doc: Node, line: number) => {
    let pos = 0;
    for (let i = 0; i < line; i++) pos += doc.child(i).nodeSize;
    return pos;
  };
  const lines: Node[] = [];
  for (let i = same.left; i < right.childCount - same.right; i++) lines.push(right.child(i));
  tr.replaceWith(place(tr.doc, same.left), place(tr.doc, tr.doc.childCount - same.right), lines);
  tr.setSelection(TextSelection.between(tr.doc.resolve(posOf(tr.doc, anchor)), tr.doc.resolve(posOf(tr.doc, head))));
}

/**
 * Keep this person's place while the other writes. A caret stays beside the letter on its left: were it pushed along by what
 * the other types at the very same spot, "hello" and "world" would come out as "hweolrllod".
 */
function stay(tr: Transaction, was: EditorState["selection"]) {
  if (!(was instanceof TextSelection)) return;
  const place = (pos: number, side: 1 | -1) => tr.doc.resolve(tr.mapping.map(pos, side));
  const back = was.anchor > was.head;
  tr.setSelection(was.empty ? TextSelection.near(place(was.head, -1), -1) : TextSelection.between(place(was.anchor, back ? -1 : 1), place(was.head, back ? 1 : -1)));
}

// ---------------------------------------------------------------- the two kept together

/** Marks what this person did on this device, as against what came from the room. Only this can be undone here. */
export const HERE = "here";

export interface Shown {
  state: EditorState;
  tr: Transaction;
  /** whose change it was: HERE, or whatever it was brought in as; null when only the caret moved */
  by: unknown;
  /** where that change ended */
  at: number | null;
}

/** The document somebody is writing in, and the shared run of letters under it, each following the other. */
export class Page {
  state: EditorState;
  readonly history: Y.UndoManager;

  constructor(
    readonly text: Y.Text,
    private readonly show: (shown: Shown) => void = () => {},
    plugins: Plugin[] = [],
  ) {
    this.state = EditorState.create({ doc: read(text), plugins });
    this.history = new Y.UndoManager(text, { trackedOrigins: new Set([HERE]), captureTimeout: 600 });
    text.observe((event) => {
      if (event.transaction.origin !== HERE) this.hear(event);
    });
  }

  /** Something this person did. */
  change = (tr: Transaction) => {
    if (tr.docChanged) {
      // the title is always the title
      for (const what of ["kind", "done"]) if (tr.doc.firstChild!.attrs[what]) tr.setNodeAttribute(0, what, null);
      const docs = [...tr.docs, tr.doc];
      this.text.doc!.transact(() => {
        for (const [i, step] of tr.steps.entries()) {
          let end: number | undefined;
          step.getMap().forEach((_from, _to, _start, to) => (end = to));
          write(this.text, docs[i]!, docs[i + 1]!, end === undefined ? undefined : indexOf(docs[i + 1]!, end));
        }
        // When letters go, Yjs clears away marks it takes to be idle, and now and then that makes the letters beside them
        // bold, or no longer so. Nobody asked for that: put it back.
        for (let tries = 0; tries < 3; tries++) {
          const now = read(this.text);
          if (now.eq(tr.doc)) return;
          write(this.text, now, tr.doc);
        }
        correct(tr, read(this.text));
      }, HERE);
    }
    this.state = this.state.apply(tr);
    this.show({ state: this.state, tr, by: tr.docChanged ? HERE : null, at: null });
  };

  /** Something that came from the room, or an undo. */
  private hear(event: Y.YTextEvent) {
    const tr = this.state.tr;
    const at = follow(tr, event.delta);
    if (event.transaction.origin === this.history) {
      if (at !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(at), -1)).scrollIntoView();
    } else stay(tr, this.state.selection);
    const letters = read(this.text);
    if (!letters.eq(tr.doc)) correct(tr, letters); // (they have never differed yet; if they ever do, the letters are right)
    if (!tr.docChanged) return;
    this.state = this.state.apply(tr);
    this.show({ state: this.state, tr, by: event.transaction.origin, at });
  }

  undo = () => !!this.history.undo();
  redo = () => !!this.history.redo();
}

// What the keys and the small row of tools do to the lines of a page.
import { baseKeymap, chainCommands, toggleMark } from "prosemirror-commands";
import type { Node, Slice } from "prosemirror-model";
import { TextSelection, type Command, type EditorState, type Transaction } from "prosemirror-state";
import { schema, type Kind } from "./text";

const PLAIN = { kind: null, done: null };
const line = schema.nodes.line!;

/** The lines that are picked, without the title: it is always the title. */
function picked(state: EditorState): { node: Node; pos: number }[] {
  const out: { node: Node; pos: number }[] = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === line && pos > 0) out.push({ node, pos });
    return false;
  });
  return out;
}

const make = (tr: Transaction, pos: number, attrs: { kind: Kind | null; done: true | null }) => {
  const was = tr.doc.nodeAt(pos)!.attrs;
  if (was.kind !== attrs.kind) tr.setNodeAttribute(pos, "kind", attrs.kind);
  if (was.done !== attrs.done) tr.setNodeAttribute(pos, "done", attrs.done);
};

export const canBe = (state: EditorState) => picked(state).length > 0;
export const isAll = (state: EditorState, kind: Kind) => canBe(state) && picked(state).every(({ node }) => node.attrs.kind === kind);

/** Make the picked lines headings, points or things to tick off; or, if they all are already, plain again. */
export const turnInto =
  (kind: Kind): Command =>
  (state, dispatch) => {
    const lines = picked(state);
    if (!lines.length) return false;
    const to = isAll(state, kind) ? null : kind;
    const tr = state.tr;
    for (const { pos } of lines) make(tr, pos, { kind: to, done: null });
    dispatch?.(tr);
    return true;
  };

export const strong = toggleMark(schema.marks.bold!);
export const slanted = toggleMark(schema.marks.italic!);
/** Whether what is typed or picked now is marked like this. */
export function isMarked(state: EditorState, name: "bold" | "italic"): boolean {
  const mark = schema.marks[name]!;
  const { from, to, empty, $from } = state.selection;
  return empty ? !!mark.isInSet(state.storedMarks ?? $from.marks()) : state.doc.rangeHasMark(from, to, mark);
}

const newLine: Command = (state, dispatch) => {
  if (!(state.selection instanceof TextSelection)) return false;
  const tr = state.tr.deleteSelection();
  const { $from } = tr.selection;
  const { kind } = $from.parent.attrs as { kind: Kind | null };
  const pos = $from.before();
  const empty = !$from.parent.content.size;
  const list = kind === "point" || kind === "tick";
  // Enter on an empty point ends the list
  if (list && empty) make(tr, pos, { kind: null, done: null });
  // at the very start of a line the new one goes above it, and the line itself stays what it is, ticked or not
  else if (!$from.parentOffset && !empty && pos > 0) tr.insert(pos, line.create({ kind: list ? kind : null }));
  else tr.split($from.pos, 1, [{ type: line, attrs: { kind: list || $from.parentOffset < $from.parent.content.size ? kind : null, done: null } }]);
  dispatch?.(tr.scrollIntoView());
  return true;
};

/** Backspace at the start of a point makes it a plain line first. */
const plainFirst: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset || !$from.parent.attrs.kind) return false;
  const tr = state.tr;
  make(tr, $from.before(), PLAIN);
  dispatch?.(tr);
  return true;
};

export const KEYS: Record<string, Command> = {
  ...baseKeymap,
  Enter: newLine,
  "Shift-Enter": newLine,
  "Mod-Enter": newLine,
  Backspace: chainCommands(plainFirst, baseKeymap.Backspace!),
  "Shift-Backspace": chainCommands(plainFirst, baseKeymap.Backspace!),
  "Mod-b": strong,
  "Mod-i": slanted,
};

const SHORT: [RegExp, Kind][] = [
  [/^[-*•]$/, "point"],
  [/^\[ ?\]$/, "tick"],
  [/^#{1,3}$/, "heading"],
];
/** "- " at the start of a line makes it a point, "[] " something to tick off, "# " a heading. */
export function shorthand(state: EditorState, from: number, to: number, typed: string): Transaction | null {
  const $from = state.doc.resolve(from);
  if (typed !== " " || $from.index(0) === 0 || $from.parent.attrs.kind) return null;
  const start = $from.start();
  const kind = SHORT.find(([what]) => what.test($from.parent.textBetween(0, $from.parentOffset)))?.[1];
  if (!kind) return null;
  const tr = state.tr.delete(start, to);
  make(tr, start - 1, { kind, done: null });
  return tr;
}

export function tickOff(state: EditorState, pos: number): Transaction | null {
  const node = state.doc.nodeAt(pos);
  if (node?.attrs.kind !== "tick") return null;
  return state.tr.setNodeAttribute(pos, "done", node.attrs.done ? null : true);
}

/** Put pasted lines where the caret is. Pasted onto an empty line, the first of them stays what it was: a heading, a point. */
export function putIn(state: EditorState, slice: Slice): Transaction {
  const { $from } = state.selection;
  const { kind, done } = slice.content.firstChild!.attrs;
  const tr = state.tr.replaceSelection(slice);
  if (kind && !$from.parent.content.size && $from.index(0) > 0) make(tr, $from.before(), { kind, done });
  return tr.scrollIntoView();
}

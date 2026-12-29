// A page: a sheet of paper both can write on at the same moment.
import { keymap } from "prosemirror-keymap";
import { Fragment, Slice, type Node } from "prosemirror-model";
import type { Command } from "prosemirror-state";
import { EditorView, type NodeView, type ViewMutationRecord } from "prosemirror-view";
import * as Y from "yjs";
import { joinRoom } from "../kit";
import { canBe, isAll, isMarked, KEYS, putIn, shorthand, slanted, strong, tickOff, turnInto } from "./edit";
import { FULL, Keeper, sizeOf } from "./keep";
import { fromPage, fromPlain, toPlain } from "./paste";
import { Safe } from "./safe";
import { HERE, leavesAlone, Page, type Kind, type Shown } from "./text";

const room = await joinRoom();
const $ = (id: string) => document.getElementById(id)!;
const sheet = $("sheet");

/** Folded once it is in this many pieces and nobody here has typed for a moment… */
const MANY = 40;
const QUIET = 2000;
/** …or in this many, in any case. */
const TOO_MANY = 400;
/** The other's caret is shown for this long after they last wrote something. */
const LINGER = 3000;
/** The most writing on one page, in bytes: some 15,000 words. All of it still fits in one message, so all of it can be rubbed out and put back. */
const LONGEST = 100_000;

// ---------------------------------------------------------------- keeping it

const doc = new Y.Doc();
let folding: ReturnType<typeof setTimeout> | undefined;
let mending: ReturnType<typeof setTimeout> | undefined;
let tries = 0;

// Every letter goes to the room as it is typed, which gathers a few before sending them on. Until the room has heard of it, it
// is written down on this device as well: the page may be closed at that very moment.
const safe = new Safe(storage(), `page:${room.me}:${room.id}`, [...crypto.getRandomValues(new Uint8Array(4))].map((n) => n.toString(16).padStart(2, "0")).join(""));
const keeper = new Keeper(room as any, doc, () => queueMicrotask(send), safe);
room.onHeard(() => safe.heard());
function storage(): Storage | null {
  try {
    return localStorage;
  } catch {
    return null; // (a browser that is told to keep nothing)
  }
}

function send() {
  if (!keeper.send()) return;
  clearTimeout(folding);
  folding = undefined;
  if (keeper.pieces >= TOO_MANY) keeper.tidy();
  else if (keeper.pieces >= MANY) folding = setTimeout(() => ((folding = undefined), keeper.tidy()), QUIET);
}
/** Look, in a while, whether the room has everything that is on this page; less and less often while it keeps saying no. */
const mendSoon = () => (mending ??= setTimeout(mend, 500 * 2 ** Math.min(tries, 7)));
function mend() {
  mending = undefined;
  tries = keeper.mend() ? tries + 1 : 0;
  if (tries) mendSoon(); // see whether it was kept this time
}

keeper.take(room.state); // what is there already, before there is a page to show it on
safe.left((pieces) => keeper.again(pieces)); // and what was written here when it was closed
const noSpace = () => say("There is no more space on this page. What you wrote last is only on this screen: copy it to a new page.");
room.onRefused(() => {
  if (!tries) noSpace();
  mendSoon();
});

// ---------------------------------------------------------------- writing on it

const page = new Page(doc.getText("page"), shown, [
  keymap({ "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo, Escape: () => (view.dom.blur(), true) }),
  keymap(KEYS),
]);
function undo() {
  page.undo();
  return true; // even with nothing to undo: the browser's own undo knows nothing of the other person
}
function redo() {
  page.redo();
  return true;
}

/** A line to tick off has a box in front of it, which can be ticked without beginning to write. */
class TickLine implements NodeView {
  dom = document.createElement("div");
  contentDOM = document.createElement("p");
  private box = document.createElement("button");
  constructor(node: Node, view: EditorView, where: () => number | undefined) {
    this.dom.className = "tick";
    this.box.contentEditable = "false";
    this.box.tabIndex = -1;
    this.box.type = "button";
    this.box.setAttribute("role", "checkbox");
    this.box.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13.500l5 5.200L21.500 3"/></svg>`;
    this.box.addEventListener("pointerdown", (e) => e.preventDefault());
    this.box.addEventListener("mousedown", (e) => e.preventDefault()); // the caret stays where it is, and a phone's keyboard stays away
    this.box.addEventListener("click", () => {
      const tr = tickOff(view.state, where() ?? -1);
      if (!tr) return;
      page.history.stopCapturing();
      page.change(tr);
      page.history.stopCapturing();
    });
    this.dom.append(this.box, this.contentDOM);
    this.update(node);
  }
  update(node: Node) {
    if (node.attrs.kind !== "tick") return false;
    this.dom.classList.toggle("done", !!node.attrs.done);
    this.box.setAttribute("aria-checked", String(!!node.attrs.done));
    this.box.setAttribute("aria-label", node.textContent || "tick off");
    return true;
  }
  stopEvent = (e: Event) => this.box.contains(e.target as globalThis.Node);
  ignoreMutation = (m: ViewMutationRecord) => m.type !== "selection" && !this.contentDOM.contains(m.target);
}
class Line implements NodeView {
  dom: HTMLElement;
  contentDOM: HTMLElement;
  constructor(private node: Node) {
    const kind = node.attrs.kind as Kind | null;
    this.dom = this.contentDOM = document.createElement(kind === "heading" ? "h2" : "p");
    if (kind === "point") this.dom.className = "point";
  }
  update(node: Node) {
    if (node.attrs.kind !== this.node.attrs.kind) return false;
    this.node = node;
    return true;
  }
}

const bytes = new TextEncoder();
const isFull = () => sizeOf(room.state) > FULL || (page.text.length * 3 > LONGEST && bytes.encode(page.text.toString()).byteLength > LONGEST);

const view = new EditorView($("paper"), {
  state: page.state,
  attributes: { role: "textbox", "aria-multiline": "true", "aria-label": "the page" },
  nodeViews: { line: (node, view, where) => (node.attrs.kind === "tick" ? new TickLine(node, view, where) : new Line(node)) },
  scrollThreshold: { top: 56, bottom: 24, left: 0, right: 0 },
  scrollMargin: { top: 64, bottom: 40, left: 0, right: 0 },
  dispatchTransaction(tr) {
    if (tr.docChanged && tr.doc.content.size > page.state.doc.content.size && isFull()) {
      say("This page is full. There are more in the drawer.");
      view.updateState(page.state); // take back what the browser may already have put there
      return;
    }
    page.change(tr);
  },
  handleTextInput(view, from, to, typed) {
    const tr = shorthand(view.state, from, to, typed);
    if (!tr) return false;
    page.history.stopCapturing(); // so that undo gives back the "- " itself
    view.dispatch(tr);
    return true;
  },
  handleDOMEvents: {
    // undo and bold from a phone's own menus
    beforeinput(_, e) {
      const does = { historyUndo: undo, historyRedo: redo, formatBold: () => run(strong), formatItalic: () => run(slanted) }[e.inputType];
      if (!does) return false;
      e.preventDefault();
      does();
      return true;
    },
  },
  clipboardParser: { parseSlice: fromPage } as any,
  clipboardTextParser: fromPlain,
  clipboardTextSerializer: toPlain,
  handlePaste(view, _, slice) {
    if (bytes.encode(slice.content.textBetween(0, slice.content.size, "\n")).byteLength + page.text.length > LONGEST) say("That is too much for one page.");
    else if (slice.size) {
      page.history.stopCapturing();
      view.dispatch(putIn(view.state, slice));
    }
    return true; // a picture or a file has nothing for a page in it
  },
});
// a picture or a file let go of over the page is not for the page
for (const type of ["dragover", "drop"] as const) {
  window.addEventListener(type, (e) => e.dataTransfer?.types.includes("Files") && (e.preventDefault(), e.stopImmediatePropagation()), true);
}

// Some letters take several keys (你好, é). The browser puts such a word together in the line itself, and is not to be
// disturbed at it: when the line is written anew, because the other has put a letter in or made it a heading, it lets go of
// the word half made, leaves that where it is, and begins once more beside it: "nni ni hni hao". So news of that very line
// waits until the word is done, with whatever comes after it. The other lines are written on as ever.
let waiting: ReturnType<typeof setTimeout> | undefined;
function hear() {
  clearTimeout(waiting);
  waiting = undefined;
  const next = halfway() ? keeper.ahead(room.state) : null;
  if (!next || leavesAlone(view.state.doc, view.state.selection.$head.index(0), next.getText("page"))) return keeper.take(room.state);
  waiting = setTimeout(hear, 500); // (nobody says so when a word is given up, or when the thumbs on a phone just stop: the editor counts to five)
}
/**
 * Whether the browser is at such a word. It says when one is done, but not that it has dropped one because this person
 * pressed somewhere else, or made the line a heading. Then the words or the caret are not where its last key left them.
 * (A line made a heading is a new one with the old words moved into it.)
 */
const halfway = () => view.composing && (!left || caret().every((v, i) => v === left![i]));
const caret = () => {
  const { focusNode: words, focusOffset: at } = getSelection()!;
  return [words, words?.parentNode, words?.nodeValue, at];
};
let left: ReturnType<typeof caret> | undefined;
view.dom.addEventListener("compositionupdate", () => {
  left = undefined;
  setTimeout(() => (left = caret())); // (the letters come right after this, and the caret after them)
});
view.dom.addEventListener("compositionend", () => setTimeout(hear)); // (once the editor has read the last of it)
room.onChange((_, gone) => {
  hear();
  if (gone.length) mendSoon();
});

const run = (command: Command) => {
  page.history.stopCapturing();
  command(view.state, view.dispatch, view);
};

function shown({ state, tr, by, at }: Shown) {
  if (at !== null && by === room.them.id) theirCaret(at);
  else if (theirs !== null && tr.docChanged) theirs = tr.mapping.map(theirs, -1);
  if (tr.docChanged) {
    entitle(state.doc);
    // what the other's letters do to the length of the page must not move the line this person is looking at
    if (by !== HERE && by !== page.history) return keepStill(() => view.updateState(state));
  }
  view.updateState(state);
  tools();
  placeCaret();
}

/** Change the page and leave what is in view where it was. */
function keepStill(then: () => void) {
  const top = sheet.getBoundingClientRect().top + 56;
  const first = sheet.scrollTop > 0 ? [...view.dom.children].find((l) => l.getBoundingClientRect().bottom > top) : undefined;
  const was = first?.getBoundingClientRect().top;
  then();
  if (first?.isConnected) sheet.scrollTop += first.getBoundingClientRect().top - was!;
  tools();
  placeCaret();
}

// ---------------------------------------------------------------- its name

let name: string | undefined;
function entitle(doc: Node) {
  const first = doc.firstChild!.textContent.trim();
  if (first !== name) room.title((name = first) || null);
  view.dom.classList.toggle("bare", doc.childCount === 1 && !doc.firstChild!.content.size);
}
entitle(page.state.doc);

// ---------------------------------------------------------------- where the other is writing

// Nothing is sent or kept for this. Their caret is where their last letter went, for as long as letters keep coming; so it is
// gone when they stop, and cannot be left behind to say that they were here.
const mark = $("theirs");
let theirs: number | null = null;
let gone: ReturnType<typeof setTimeout> | undefined;
mark.style.setProperty("--who", room.them.color);
mark.querySelector("span")!.textContent = room.them.name;

function theirCaret(at: number) {
  theirs = at;
  clearTimeout(gone);
  gone = setTimeout(() => {
    theirs = null;
    placeCaret();
  }, LINGER);
}
function placeCaret() {
  mark.classList.toggle("here", theirs !== null);
  if (theirs === null) return;
  const at = view.coordsAtPos(Math.min(theirs, view.state.doc.content.size), -1);
  const paper = $("paper").getBoundingClientRect();
  mark.style.transform = `translate(${at.left - paper.left}px, ${at.top - paper.top}px)`;
  mark.style.height = `${at.bottom - at.top}px`;
  mark.classList.toggle("left", at.left - paper.left > paper.width - 110);
}
new ResizeObserver(placeCaret).observe(view.dom);
document.fonts.addEventListener("loadingdone", placeCaret);

// ---------------------------------------------------------------- the small row of tools

const TOOLS: Record<string, { does: () => void; on?: () => boolean; can?: () => boolean }> = {
  heading: { does: () => run(turnInto("heading")), on: () => isAll(view.state, "heading"), can: () => canBe(view.state) },
  point: { does: () => run(turnInto("point")), on: () => isAll(view.state, "point"), can: () => canBe(view.state) },
  tick: { does: () => run(turnInto("tick")), on: () => isAll(view.state, "tick"), can: () => canBe(view.state) },
  bold: { does: () => run(strong), on: () => isMarked(view.state, "bold") },
  italic: { does: () => run(slanted), on: () => isMarked(view.state, "italic") },
  undo: { does: undo, can: () => page.history.canUndo() },
};
const buttons = [...document.querySelectorAll<HTMLButtonElement>("#tools button")];
for (const b of buttons) {
  b.addEventListener("pointerdown", (e) => e.preventDefault());
  b.addEventListener("mousedown", (e) => e.preventDefault()); // the caret stays in the writing
  b.addEventListener("click", () => {
    TOOLS[b.dataset.tool!]!.does();
    view.focus();
    tools();
  });
}
function tools() {
  for (const b of buttons) {
    const tool = TOOLS[b.dataset.tool!]!;
    if (tool.on) b.setAttribute("aria-pressed", String(tool.on()));
    b.disabled = !!tool.can && !tool.can();
  }
}
/** The tools are there only while this person is writing. */
const writing = () => {
  const on = document.hasFocus() && !!document.activeElement?.closest("#sheet") && document.activeElement !== sheet;
  document.body.classList.toggle("writing", on);
  if (on) tools();
};
for (const type of ["focus", "blur"]) window.addEventListener(type, () => setTimeout(writing), true);
sheet.addEventListener("scroll", () => sheet.classList.toggle("scrolled", sheet.scrollTop > 6), { passive: true });

// ---------------------------------------------------------------- a word from the page

let quiet: ReturnType<typeof setTimeout> | undefined;
function say(text: string) {
  $("word").textContent = text;
  $("word").hidden = false;
  clearTimeout(quiet);
  quiet = setTimeout(() => ($("word").hidden = true), 8000);
}

// for the tests: what is on the page, as plain lines; and whether this device is done with it: nothing to fold, to mend or to bring in
(window as any).__page = () => toPlain(new Slice(Fragment.from(view.state.doc.content), 0, 0));
(window as any).__still = () => !(folding || mending || waiting);

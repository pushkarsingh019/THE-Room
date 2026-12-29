// The drawing board: one white board, the same for both, that both can draw on at the same moment.
// The drawing itself is Excalidraw (excalidraw.com, MIT licence) with everything but the drawing hidden.
import { CaptureUpdateAction, Excalidraw, getCommonBounds, isInvisiblySmallElement, newElementWith, reconcileElements, restoreElements } from "@excalidraw/excalidraw";
// @ts-expect-error a stylesheet has no types
import "@excalidraw/excalidraw/index.css";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { handUpPinch, joinRoom } from "../kit";
import { belongs, BOARD, idOf, isShapeKey, keyOf, mark, pieces, shapesIn, toKeep, type Shape } from "./board";

const room = await joinRoom();

/**
 * A line still being drawn is sent this often (ms), so the other sees it grow. It is all of the line each time, so a very
 * long one is sent less often: no more than about 100 KB a second, or it would take the line away from your voices.
 */
const PACE = 80;
const SLOWEST = 600;

const INKS = [
  { name: "black", c: "#2a2320" },
  { name: "red", c: "#c43d2b" },
  { name: "yellow", c: "#e3a21a" },
  { name: "green", c: "#4b7f52" },
  { name: "blue", c: "#2f6796" },
  { name: "pink", c: "#c2577f" },
];

// The room does not carry the editor's Chinese font (it is 12 MB). Were it still named here, asking for it would fail and
// take the rest of the lettering with it; not named, those words are simply written in the device's own font.
const addFont = document.fonts.add.bind(document.fonts);
document.fonts.add = (font) => (font.family === "Xiaolai" ? document.fonts : addFont(font));

// ---------------------------------------------------------------- sharing it

let api: any = null;
let sending = false;
let timer: ReturnType<typeof setTimeout> | undefined;
let pace = PACE;
/** The state of each shape that this board and the room agree on. */
const agreed = new Map<string, string>();
/** The room had no space for the last thing drawn, and this board is about to go back to what the room has. */
let full = false;
/** The shape being made with the hand that is on the board, or was a moment ago. */
let making: string | undefined;
let sayFull: () => void = () => {};

/** What this person has in hand right now. */
const inHand = (app: any): Set<string | undefined> => new Set([app.newElement?.id, app.editingTextElement?.id, app.resizingElement?.id]);

/** Shapes from the room, made ready for the editor, each still at the version it was sent at. */
function restored(shapes: Shape[]): Shape[] {
  const kept = new Map(shapes.map((e) => [e.id, e]));
  const out = (restoreElements(shapes as any, null) as unknown as Shape[]).filter((e) => !e.isDeleted);
  for (const e of out) {
    const { version, versionNonce, lastCommittedPoint } = kept.get(e.id)!;
    // a pen line that has been finished is drawn right up to its end; the editor forgets that it was
    Object.assign(e, { version, versionNonce, ...(e.type === "freedraw" ? { lastCommittedPoint } : {}) });
  }
  return out;
}

/**
 * Fetch the letters these words need, and draw the words again once they are here: until then they stand in some other font.
 * The plain letters are fetched at the start, because a word written before them is measured wrongly and stays cut off.
 */
async function lettering(words: string) {
  if (document.fonts.check("28px Excalifont", words)) return;
  const got = await document.fonts.load("28px Excalifont", words).catch(() => []);
  if (!got.length) return;
  const held = inHand(api.getAppState());
  const all = (api.getSceneElementsIncludingDeleted() as Shape[]).map((e) => (e.type === "text" && !held.has(e.id) ? { ...e } : e));
  api.updateScene({ elements: all, captureUpdate: CaptureUpdateAction.NEVER });
}

/** Put what the room has on this board, without disturbing what this person is in the middle of. */
function take(state: Record<string, unknown>, keysGone: string[]) {
  if (!api || sending) return;
  const changed = shapesIn(state).filter((e) => agreed.get(e.id) !== mark(e));
  const gone = keysGone.filter(isShapeKey).map(idOf);
  const app = api.getAppState();
  const held = inHand(app);
  let mine = api.getSceneElementsIncludingDeleted() as Shape[];
  if (gone.length) {
    const off = new Set<string>();
    for (const e of mine) if (gone.includes(e.id) && !e.isDeleted && !held.has(e.id) && agreed.get(e.id) === mark(e)) off.add(e.id);
    mine = mine.filter((e) => !off.has(e.id));
    for (const id of gone) agreed.delete(id);
  }
  const theirs = restored(changed);
  if (!theirs.length && !gone.length) return;
  // Two shapes made at the same moment can claim the same place in the pile, and the editor renumbers one of them. That
  // is not a change anyone made, so it must not look like one: sent back, it would undo what the other is still drawing.
  const versions = new Map([...mine, ...theirs].map((e) => [e, { version: e.version, versionNonce: e.versionNonce }]));
  const all = reconcileElements(mine as any, theirs as any, app) as unknown as Shape[];
  for (const e of all) Object.assign(e, versions.get(e));
  for (const e of theirs) agreed.set(e.id, mark(e));
  // never undoable: undo is for what this person did
  api.updateScene({ elements: all, captureUpdate: CaptureUpdateAction.NEVER });
  void lettering(theirs.map((e) => (e.type === "text" ? e.text : "")).join(""));
  soon(); // where this board is ahead of the room, say so
}

/** Send what this person has changed. */
function send() {
  clearTimeout(timer);
  timer = undefined;
  if (!api) return;
  const patch: Record<string, unknown> = {};
  const rubbed: string[] = [];
  const there = new Set<string>();
  let ahead = false;
  making = api.getAppState().newElement?.id ?? making;
  for (const e of api.getSceneElementsIncludingDeleted() as Shape[]) {
    if (e.isDeleted || !belongs(e)) continue;
    there.add(e.id);
    if (agreed.get(e.id) === mark(e) || (!agreed.has(e.id) && isInvisiblySmallElement(e as any))) continue;
    ahead = true;
    if (full) continue;
    patch[keyOf(e.id)] = toKeep(e);
    agreed.set(e.id, mark(e));
  }
  for (const id of agreed.keys()) if (!there.has(id)) rubbed.push(id);
  for (const id of rubbed) {
    patch[keyOf(id)] = null;
    agreed.delete(id);
  }
  pace = Math.min(SLOWEST, Math.max(PACE, JSON.stringify(patch).length / 100));
  sending = true;
  for (const piece of pieces(patch)) room.set(piece, { live: true });
  sending = false;
  if (full && ahead) backToRoom();
  else full = false;
}

const soon = () => (timer ??= setTimeout(send, pace));

/** Once the hand is off what did not fit, show the board as the room has it. */
function backToRoom() {
  const app = api.getAppState();
  if (app.cursorButton === "down" || app.editingTextElement) return void soon();
  // the beginning of a line may still have fitted: half a line is not what anyone drew
  if (making && keyOf(making) in room.state) {
    sending = true;
    room.set({ [keyOf(making)]: null }, { live: true });
    sending = false;
  }
  const shapes = restored(shapesIn(room.state));
  agreed.clear();
  for (const e of shapes) agreed.set(e.id, mark(e));
  api.updateScene({ elements: shapes, captureUpdate: CaptureUpdateAction.NEVER });
  full = false;
}

/** The board is up: show the drawing, and keep up with it from here on. */
let listening = false;
function listen() {
  listening = true;
  void lettering("a");
  room.onChange(take);
}

/** A shape let go of outside the board comes back to its edge: neither of them could see it there, or ever pick it up again. */
function keepOnBoard() {
  const app = api?.getAppState();
  if (!app || app.cursorButton === "down") return;
  const all = api.getSceneElementsIncludingDeleted() as Shape[];
  const moved = all.filter((e) => !e.isDeleted && (app.selectedElementIds[e.id] || app.selectedElementIds[e.containerId as string]));
  if (!moved.length) return;
  const [x0, y0, x1, y1] = getCommonBounds(moved as any);
  const by = (from: number, to: number, size: number) => Math.min(Math.max((from + to) / 2, 0), size) - (from + to) / 2;
  const [dx, dy] = [by(x0, x1, BOARD.w), by(y0, y1, BOARD.h)];
  if (!dx && !dy) return;
  api.updateScene({
    elements: all.map((e) => (moved.includes(e) ? newElementWith(e as any, { x: (e.x as number) + dx, y: (e.y as number) + dy }) : e)),
    captureUpdate: CaptureUpdateAction.NEVER,
  });
}
window.addEventListener("pointerup", () => {
  setTimeout(send); // a finished line goes at once: they may be about to leave
  setTimeout(keepOnBoard, 50);
});

room.onRefused(() => {
  full = true;
  sayFull();
  // whatever was thought to be agreed and is not in the room is not agreed after all
  const has = new Map(shapesIn(room.state).map((e) => [e.id, mark(e)]));
  for (const [id, m] of agreed) if (has.get(id) !== m) agreed.set(id, has.get(id) ?? "");
  soon();
});

room.sharePointer();

// ---------------------------------------------------------------- keeping it a board

// Everything the editor can do with a key or a gesture that the room has no use for (its menus, moving the page about,
// web pages and pictures on the board) is stopped before it gets there.
const PLAIN = new Set([..."vp7r2o4l6a5t8e01", "Delete", "Backspace", "Escape", "Enter", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Shift"]);
const WITH_COMMAND = new Set([..."zycxva", "Control", "Meta"]);
const writing = (t: EventTarget | null) => t instanceof HTMLTextAreaElement;
window.addEventListener(
  "keydown",
  (e) => {
    if (writing(e.target)) return;
    const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    const known = e.ctrlKey || e.metaKey ? WITH_COMMAND.has(key) : !e.altKey && PLAIN.has(key) && (e.key.length > 1 || !e.shiftKey);
    // a button in the tray keeps Enter for itself
    if (!known || (key === "Enter" && e.target instanceof HTMLButtonElement)) e.stopImmediatePropagation();
  },
  true,
);
const stop = (e: Event) => {
  e.preventDefault();
  e.stopImmediatePropagation();
};
for (const type of ["contextmenu", "dragover", "drop"]) window.addEventListener(type, stop, true);
window.addEventListener(
  "wheel",
  (e) => {
    if (e.ctrlKey) handUpPinch(e); // the board stays as it is; the room comes closer
    stop(e);
  },
  { capture: true, passive: false },
);
window.addEventListener("pointerdown", (e) => (!e.isPrimary || e.button === 1) && stop(e), true);
// Two fingers put down together were never meant to draw: take away the mark the first one made.
let downAt = 0;
window.addEventListener("pointerdown", () => (downAt = performance.now()), true); // (the second finger was stopped above)
window.addEventListener("touchstart", (e) => {
  const mark = e.touches.length > 1 && performance.now() - downAt < 300 ? api?.getAppState().newElement?.id : undefined;
  if (!mark) return;
  window.addEventListener(
    "pointerup",
    () =>
      setTimeout(() => {
        const all = (api.getSceneElementsIncludingDeleted() as Shape[]).map((x) => (x.id === mark ? newElementWith(x as any, { isDeleted: true }) : x));
        api.updateScene({ elements: all, captureUpdate: CaptureUpdateAction.NEVER });
      }, 50),
    { once: true },
  );
});
// Only a real pen knows how hard it is pressed. A finger is reported as anything from nothing to everything, depending
// on the phone, and would draw a hairline on one and a brush stroke on another.
window.addEventListener("pointerdown", (e) => e.pointerType !== "pen" && Object.defineProperty(e, "pressure", { value: 0.5 }), true);
// The first touch of the board also moves the browser's attention into this frame, and the editor takes that for a sign
// that it missed the end of a line: it would cut the first stroke down to a dot.
let pressed = false;
window.addEventListener("pointerdown", () => ((pressed = true), (making = undefined)), true);
for (const type of ["pointerup", "pointercancel"]) window.addEventListener(type, () => (pressed = false), true);
window.addEventListener("focus", (e) => pressed && e.target === window && e.stopImmediatePropagation(), true);
let pastedWords = "";
window.addEventListener(
  "paste",
  (e) => {
    pastedWords = e.clipboardData?.getData("text/plain") ?? "";
    if (!pastedWords.trim() || /^\s*<svg/.test(pastedWords)) stop(e);
  },
  true,
);
/** Shapes copied from the board are pasted as shapes; anything else is words. */
function pasted(data: any): boolean {
  if (data.spreadsheet) {
    delete data.spreadsheet;
    data.text = pastedWords;
  }
  delete data.files;
  if (data.elements) data.elements = data.elements.filter(belongs).map((e: Shape) => ({ ...e, link: null }));
  return true;
}

// ---------------------------------------------------------------- on screen

const LINES: Record<string, ReactNode> = {
  selection: <path d="M6 4l12 7-5.500 1.500L10 18z" />,
  freedraw: <path d="M4 20l1.200-4.500L16 4.700a1.800 1.800 0 0 1 2.600 0l.700.700a1.800 1.800 0 0 1 0 2.600L8.500 18.800zM14 6.700l3.300 3.300" />,
  shapes: (
    <>
      <rect x="4" y="4" width="10" height="10" rx="1" />
      <circle cx="15.500" cy="15.500" r="4.800" />
    </>
  ),
  rectangle: <rect x="4" y="5.500" width="16" height="13" rx="1.500" />,
  ellipse: <ellipse cx="12" cy="12" rx="8.500" ry="7" />,
  line: <path d="M5 19L19 5" />,
  arrow: <path d="M5 19L19 5M10.500 5H19v8.500" />,
  text: <path d="M5 7V5h14v2M12 5v14M9.500 19h5" />,
  eraser: <path d="M8.500 19.500L4 15a1.600 1.600 0 0 1 0-2.300l8.200-8.200a1.600 1.600 0 0 1 2.300 0L20 10a1.600 1.600 0 0 1 0 2.300l-7.200 7.200zM8.200 8.500l7.500 7.500M8.500 19.500H20" />,
  undo: <path d="M8.500 5L4.500 9l4 4M4.500 9h9.700a5.200 5.200 0 0 1 0 10.400H9" />,
};
const SHAPES = [
  ["rectangle", "box"],
  ["ellipse", "circle"],
  ["line", "line"],
  ["arrow", "arrow"],
] as const;

function Tool({ name, label, on, press }: { name: string; label: string; on?: boolean; press: () => void }) {
  return (
    <button className={on ? "on" : ""} aria-label={label} aria-pressed={on} title={label} onClick={press}>
      <svg viewBox="0 0 24 24" aria-hidden="true">
        {LINES[name]}
      </svg>
    </button>
  );
}

function Draw() {
  const wall = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(0);
  const [tool, setTool] = useState("freedraw");
  const [ink, setInk] = useState(INKS[0]!.c);
  const [picking, setPicking] = useState(false);
  const [noSpace, setNoSpace] = useState(false);
  sayFull = () => setNoSpace(true);
  useEffect(() => {
    if (!noSpace) return;
    const t = setTimeout(() => setNoSpace(false), 8000);
    return () => clearTimeout(t);
  }, [noSpace]);

  // the whole board is always in view, on both screens, however big it hangs: there is no elsewhere to get lost in
  useEffect(() => {
    const fit = () => setZoom(Math.min(wall.current!.clientWidth / BOARD.w, wall.current!.clientHeight / BOARD.h));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(wall.current!);
    return () => watch.disconnect();
  }, []);
  const still = { scrollX: 0, scrollY: 0, zoom: { value: zoom as any } };
  useEffect(() => {
    if (!zoom) return;
    api?.updateScene({ appState: still });
    api?.refresh(); // it may also have moved within its frame
  }, [zoom]);

  const choose = (type: string) => {
    setPicking(false);
    api.updateScene({ appState: { currentItemStrokeWidth: type === "freedraw" ? 1 : 2 } });
    api.setActiveTool({ type });
  };
  const dip = (c: string) => {
    const app = api.getAppState();
    const picked = app.selectedElementIds;
    const all = api.getSceneElementsIncludingDeleted() as Shape[];
    const some = all.some((e) => picked[e.id] && !e.isDeleted);
    api.updateScene({
      appState: { currentItemStrokeColor: c },
      ...(some
        ? { elements: all.map((e) => (picked[e.id] || picked[e.containerId as string] ? newElementWith(e as any, { strokeColor: c }) : e)), captureUpdate: CaptureUpdateAction.IMMEDIATELY }
        : {}),
    });
    // reaching for a colour with nothing picked means wanting to draw with it
    if (!some && (app.activeTool.type === "eraser" || app.activeTool.type === "selection")) choose("freedraw");
  };
  const undo = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "z", code: "KeyZ", ctrlKey: true, metaKey: true, bubbles: true }));

  return (
    <>
      <div id="wall" ref={wall} onPointerDownCapture={() => setPicking(false)}>
        <div id="board" style={{ width: BOARD.w * zoom, height: BOARD.h * zoom }}>
          {zoom > 0 && (
            <Excalidraw
              excalidrawAPI={(a) => (api = a)}
              initialData={{ appState: { ...still, viewBackgroundColor: "#ffffff", activeTool: { type: "freedraw" } as any, currentItemStrokeColor: ink, currentItemStrokeWidth: 1, currentItemFontSize: 28 } }}
              onChange={(_, app) => {
                if (!listening) listen();
                setTool(app.activeTool.type);
                setInk(app.currentItemStrokeColor);
                soon();
              }}
              onScrollChange={(x, y, z) => {
                if (x || y || Math.abs(z.value - zoom) > 0.001) api?.updateScene({ appState: still });
              }}
              onPaste={pasted}
              validateEmbeddable={false}
              handleKeyboardGlobally
              langCode="en"
              UIOptions={{
                tools: { image: false },
                canvasActions: { changeViewBackgroundColor: false, clearCanvas: false, export: false, loadScene: false, saveAsImage: false, saveToActiveFile: false, toggleTheme: false },
              }}
            />
          )}
        </div>
      </div>
      <div id="tray" role="toolbar" aria-label="drawing">
        {noSpace && <div id="full">There is no more space on this board. Rub something out first.</div>}
        <Tool name="selection" label="move things" on={tool === "selection"} press={() => choose("selection")} />
        <Tool name="freedraw" label="pen" on={tool === "freedraw"} press={() => choose("freedraw")} />
        <span className="shapes">
          {picking && (
            <span className="more">
              {SHAPES.map(([type, label]) => (
                <Tool key={type} name={type} label={label} on={tool === type} press={() => choose(type)} />
              ))}
            </span>
          )}
          <Tool name={SHAPES.some(([t]) => t === tool) ? tool : "shapes"} label="shapes" on={SHAPES.some(([t]) => t === tool)} press={() => setPicking(!picking)} />
        </span>
        <Tool name="text" label="words" on={tool === "text"} press={() => choose("text")} />
        <Tool name="eraser" label="eraser" on={tool === "eraser"} press={() => choose("eraser")} />
        <span className="gap" />
        {INKS.map(({ name, c }) => (
          <button key={c} className={`ink ${ink === c ? "on" : ""}`} aria-label={name} aria-pressed={ink === c} title={name} style={{ ["--c" as any]: c }} onClick={() => dip(c)}>
            <i />
          </button>
        ))}
        <span className="gap" />
        <Tool name="undo" label="undo" press={undo} />
      </div>
    </>
  );
}

createRoot(document.getElementById("app")!).render(<Draw />);

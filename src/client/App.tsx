// The room on screen: the wall, the floor, everything in it, and how hands move things around.
import { memo, useEffect, useMemo, useRef, useState } from "react";
import { type Look, type Obj } from "../shared/doc";
import { RoomPicture, ThingsLight } from "./lifelike/Backdrop";
import { worn } from "./lifelike/look";
import { Front } from "./lifelike/pieces/Front";
import { Seats } from "./lifelike/Seats";
import { airAt } from "./lifelike/scene";
import { darkness } from "./lifelike/skies-now";
import { soundHere, unlockAudio } from "./call";
import { KavadStage } from "./kavad/Kavad";
import { BottomBar, Lightbox, Notices, Panels } from "./Chrome";
import { isPiece } from "../shared/pieces";
import { atOwnSlip, pressedAt } from "./decorate/asking";
import { Asks } from "./decorate/Asks";
import { Decorate } from "./decorate/Decorate";
import { deletes, hover, letGo, press, pull, pullTo, toPress } from "./decorate/hands";
import { Icon } from "./icons";
import { lampsAt, Shell, useSkies } from "./Shell";
import { Sound } from "./music/Sound";
import { STRIP } from "./picture";
import { inkOn } from "./sky";
import { Thing, Words } from "./Things";
import {
  BAR,
  change,
  follow,
  get,
  isCinema,
  lookCloser,
  myPointer,
  onlyPicture,
  pasted,
  presence,
  putAway,
  ROOM_H,
  ROOM_W,
  roomIds,
  select,
  set,
  setView,
  stageCentre,
  subscribe,
  toRoom,
  undo,
  useStore,
  type State,
  zoomAt,
} from "./store";

const FONT: Record<string, string> = {
  Bricolage: `"Bricolage Grotesque Variable", "Arial Black", "Helvetica Neue", Arial, sans-serif`,
  Caveat: `"Caveat Variable", "Bradley Hand", "Segoe Print", cursive`,
  system: `system-ui, sans-serif`,
};

export function lookVars(look: Look): Record<string, string> {
  const v: Record<string, string> = {};
  for (const [k, val] of Object.entries(worn(look))) {
    if (k === "radius") v["--radius"] = `${val}px`;
    else if (k === "body" || k === "hand") v[`--font-${k}`] = FONT[val as string] ?? FONT.system!;
    else v[`--${k}`] = String(val);
  }
  return v;
}

const MIN: Record<string, [number, number]> = { tile: [180, 135], note: [130, 110], photo: [90, 60], sticker: [44, 44], activity: [260, 220] };
const FREE = new Set(["tile", "note"]); // these may change shape; the rest keep their proportions
const TURNS = new Set(["note", "photo", "sticker"]);

type Gesture =
  | { kind: "pan"; sx: number; sy: number; cx: number; cy: number; moved: boolean; tap: string | null; piece?: string | null }
  | { kind: "pull" }
  | { kind: "move"; id: string; sx: number; sy: number; ox: number; oy: number; moved: boolean; was: boolean }
  | { kind: "resize"; id: string; start: Obj; sx: number; sy: number }
  | { kind: "rotate"; id: string; start: Obj }
  | { kind: "pinch"; d0: number; zoom0: number; room: { x: number; y: number } };

function resized(start: Obj, dxScreen: number, dyScreen: number, zoom: number) {
  const rad = (start.rot * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  const dx = dxScreen / zoom;
  const dy = dyScreen / zoom;
  // the pull, measured along the thing's own (turned) sides
  const along = dx * cos + dy * sin;
  const down = -dx * sin + dy * cos;
  const [minW, minH] = MIN[start.type] ?? [40, 40];
  let w = start.w + along;
  let h = start.h + down;
  if (FREE.has(start.type)) {
    w = Math.max(minW, w);
    h = Math.max(minH, h);
  } else {
    const k = Math.max(w / start.w, h / start.h, minW / start.w, minH / start.h);
    w = Math.min(ROOM_W, start.w * k);
    // (the strip along the top of a shared window stays as it is: only the picture under it grows)
    const strip = start.props.activity === "window" ? STRIP : 0;
    h = (w / start.w) * (start.h - strip) + strip;
  }
  // keep the opposite corner where it was
  const cx0 = start.x + start.w / 2;
  const cy0 = start.y + start.h / 2;
  const ax = cx0 + (-start.w / 2) * cos - (-start.h / 2) * sin;
  const ay = cy0 + (-start.w / 2) * sin + (-start.h / 2) * cos;
  const cx = ax + (w / 2) * cos - (h / 2) * sin;
  const cy = ay + (w / 2) * sin + (h / 2) * cos;
  return { x: cx - w / 2, y: cy - h / 2, w, h };
}

function useHands(stage: React.RefObject<HTMLDivElement | null>) {
  const g = useRef<Gesture | null>(null);
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const lastTap = useRef<{ id: string | null; t: number }>({ id: null, t: 0 });

  useEffect(() => {
    const el = stage.current;
    if (!el) return;

    // Leading-edge + trailing-edge rAF pacing for high-frequency pointermove and wheel events:
    // the first event in a frame commits immediately (0ms latency), and any extra events before vsync coalesce.
    let pendingMove: { x: number; y: number } | null = null;
    let moveRaf = 0;
    let pendingWheel: { dx: number; dy: number; zoomFactor: number; cx: number; cy: number } | null = null;
    let wheelRaf = 0;

    const applyMove = (clientX: number, clientY: number) => {
      const cur = g.current;
      if (!cur) return;
      const s = get();
      const zoom = s.view.zoom;
      switch (cur.kind) {
        case "pinch": {
          const pts = [...fingers.current.values()];
          if (pts.length < 2) return;
          const [a, b] = pts as [{ x: number; y: number }, { x: number; y: number }];
          const z = cur.zoom0 * (Math.hypot(a.x - b.x, a.y - b.y) / cur.d0);
          const c = stageCentre(s);
          const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
          const zc = Math.min(Math.max(z, s.fit), Math.max(s.fit * 5, 2));
          setView({ zoom: zc, cx: cur.room.x - (mid.x - c.x) / zc, cy: cur.room.y - (mid.y - c.y) / zc });
          return;
        }
        case "pan": {
          const dx = clientX - cur.sx;
          const dy = clientY - cur.sy;
          if (!cur.moved && Math.hypot(dx, dy) < 6) return;
          if (!cur.moved && cur.piece && pull(cur.piece, cur.sx, cur.sy, fingers.current.size > 0)) {
            g.current = { kind: "pull" };
            return pullTo(clientX, clientY);
          }
          cur.moved = true;
          setView({ zoom, cx: cur.cx - dx / zoom, cy: cur.cy - dy / zoom });
          return;
        }
        case "pull":
          return pullTo(clientX, clientY);
        case "move": {
          const dx = clientX - cur.sx;
          const dy = clientY - cur.sy;
          if (!cur.moved && Math.hypot(dx, dy) < 4) return;
          if (!cur.moved) {
            cur.moved = true;
            set({ dragging: true, editing: null });
          }
          change([{ op: "patch", id: cur.id, set: { x: cur.ox + dx / zoom, y: cur.oy + dy / zoom } }], { live: true });
          return;
        }
        case "resize": {
          change([{ op: "patch", id: cur.id, set: resized(cur.start, clientX - cur.sx, clientY - cur.sy, zoom) }], { live: true });
          return;
        }
        case "rotate": {
          const p = toRoom(clientX, clientY, s);
          const cx = cur.start.x + cur.start.w / 2;
          const cy = cur.start.y + cur.start.h / 2;
          let rot = (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI + 90;
          if (rot > 180) rot -= 360;
          if (Math.abs(rot) < 4) rot = 0; // settles level when it is nearly level
          change([{ op: "patch", id: cur.id, set: { rot } }], { live: true });
          return;
        }
      }
    };

    const flushMove = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      if (pendingMove) {
        const pt = pendingMove;
        pendingMove = null;
        applyMove(pt.x, pt.y);
      }
    };

    const applyWheel = (w: { dx: number; dy: number; zoomFactor: number; cx: number; cy: number }) => {
      if (w.zoomFactor !== 1) zoomAt(w.cx, w.cy, w.zoomFactor);
      if (w.dx || w.dy) {
        const s = get();
        setView({ zoom: s.view.zoom, cx: s.view.cx + w.dx / s.view.zoom, cy: s.view.cy + w.dy / s.view.zoom });
      }
    };

    const flushWheel = () => {
      if (wheelRaf) {
        cancelAnimationFrame(wheelRaf);
        wheelRaf = 0;
      }
      if (pendingWheel) {
        const w = pendingWheel;
        pendingWheel = null;
        applyWheel(w);
      }
    };

    const finish = () => {
      flushMove();
      const cur = g.current;
      g.current = null;
      if (!cur) return;
      const doc = get().doc;
      if (cur.kind === "pull") letGo();
      if (cur.kind === "move" && cur.moved) {
        const o = doc?.objects[cur.id];
        if (o) change([{ op: "patch", id: o.id, set: { x: o.x, y: o.y } }], { undo: [{ op: "patch", id: o.id, set: { x: cur.ox, y: cur.oy } }] });
      } else if (cur.kind === "resize" || cur.kind === "rotate") {
        const o = doc?.objects[cur.id];
        const s = cur.start;
        if (o) change([{ op: "patch", id: o.id, set: { x: o.x, y: o.y, w: o.w, h: o.h, rot: o.rot } }], { undo: [{ op: "patch", id: o.id, set: { x: s.x, y: s.y, w: s.w, h: s.h, rot: s.rot } }] });
      }
      if (get().dragging) set({ dragging: false });
    };

    const open = (id: string, twice: boolean) => {
      const o = get().doc?.objects[id];
      if (!o) return;
      if (o.type === "note") set({ editing: id });
      else if (o.type === "photo" && twice) lookCloser(id);
    };
    /** A kavad is there to be opened: one press does it. (A finger finds it picked up afterwards, to be moved or put away.) */
    const opens = (id: string | null, touch: boolean) => {
      if (!id || get().decorating || !get().doc?.objects[id]?.props.kavad) return false;
      select(touch ? id : null);
      lookCloser(id);
      return true;
    };

    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      // (your own grip is behind what stands on the table: a lamp in front of you can be pressed all the same)
      if (target.closest("[data-ui]") && !(target.closest(".seat-grip") && toPress(e))) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      const s = get();
      if (!s.doc) return;
      if (s.needTap) unlockAudio();

      if (e.pointerType === "touch") {
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (fingers.current.size === 2) {
          finish();
          const [a, b] = [...fingers.current.values()] as [{ x: number; y: number }, { x: number; y: number }];
          g.current = { kind: "pinch", d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, zoom0: s.view.zoom, room: toRoom((a.x + b.x) / 2, (a.y + b.y) / 2) };
          el.setPointerCapture(e.pointerId);
          return;
        }
        if (fingers.current.size > 2) return;
      }

      const handle = target.closest<HTMLElement>("[data-handle]")?.dataset.handle;
      // (a lamp or the record player stands in front of what hangs behind it)
      const piece = toPress(e);
      const id = piece ? null : (target.closest<HTMLElement>("[data-thing]")?.dataset.thing ?? null);
      const obj = id ? s.doc.objects[id] : null;
      const inField = !!target.closest("textarea, input");
      if (!inField && document.activeElement instanceof HTMLElement && document.activeElement !== document.body) document.activeElement.blur();

      if (handle && s.selected && s.doc.objects[s.selected]) {
        const start = s.doc.objects[s.selected]!;
        g.current = handle === "rotate" ? { kind: "rotate", id: start.id, start } : { kind: "resize", id: start.id, start, sx: e.clientX, sy: e.clientY };
        set({ dragging: true });
        el.setPointerCapture(e.pointerId);
        e.preventDefault();
        return;
      }

      if (obj) {
        const was = s.selected === obj.id;
        if (target.closest("[data-nodrag]")) {
          if (!was) select(obj.id);
          return;
        }
        if (e.pointerType !== "touch" || was) {
          if (!was) select(obj.id);
          g.current = { kind: "move", id: obj.id, sx: e.clientX, sy: e.clientY, ox: obj.x, oy: obj.y, moved: false, was };
        } else {
          // a finger on something not yet picked: a swipe pans the room, a tap picks the thing
          g.current = { kind: "pan", sx: e.clientX, sy: e.clientY, cx: s.view.cx, cy: s.view.cy, moved: false, tap: obj.id };
        }
      } else {
        g.current = { kind: "pan", sx: e.clientX, sy: e.clientY, cx: s.view.cx, cy: s.view.cy, moved: false, tap: null, piece };
      }
      el.setPointerCapture(e.pointerId);
    };

    const move = (e: PointerEvent) => {
      const s = get();
      if (e.pointerType === "touch") {
        if (!fingers.current.has(e.pointerId)) return; // (it has hold of something else, not of the wall)
        fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      }
      if (e.pointerType !== "touch" || fingers.current.size === 1) {
        const p = toRoom(e.clientX, e.clientY, s);
        const inside = p.x >= 0 && p.x <= ROOM_W && p.y >= 0 && p.y <= ROOM_H;
        presence({ cursor: inside ? { x: Math.round(p.x), y: Math.round(p.y) } : null });
      }
      // a film or a board keeps the keyboard after it has been clicked: coming back to the wall takes it back
      if (e.pointerType === "mouse" && document.activeElement?.tagName === "IFRAME") (document.activeElement as HTMLElement).blur();
      if (!g.current) {
        if (e.pointerType === "mouse" && !s.decorating) hover(el, e);
        return;
      }
      if (!moveRaf) {
        applyMove(e.clientX, e.clientY);
        moveRaf = requestAnimationFrame(() => {
          moveRaf = 0;
          if (!pendingMove) return;
          const pt = pendingMove;
          pendingMove = null;
          applyMove(pt.x, pt.y);
        });
      } else {
        pendingMove = { x: e.clientX, y: e.clientY };
      }
    };

    const up = (e: PointerEvent) => {
      if (e.pointerType === "touch" && !fingers.current.has(e.pointerId)) return;
      flushMove();
      const wasPinch = g.current?.kind === "pinch";
      fingers.current.delete(e.pointerId);
      if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
      const cur = g.current;
      if (!cur) return;
      if (wasPinch) {
        if (fingers.current.size < 2) g.current = null;
        return;
      }
      // while decorating, whatever was pressed (or just put down) is what you type about next
      if (cur.kind === "move" || (cur.kind === "pan" && !cur.moved)) pressedAt(toRoom(e.clientX, e.clientY), cur.kind === "move" ? cur.id : cur.tap);
      const t = performance.now();
      if (cur.kind !== "resize" && cur.kind !== "rotate" && !("moved" in cur && cur.moved) && opens(cur.kind === "move" ? cur.id : cur.kind === "pan" ? cur.tap : null, e.pointerType === "touch")) lastTap.current = { id: null, t };
      else if (cur.kind === "pan" && !cur.moved) {
        if (cur.tap) select(cur.tap);
        else if (!cur.piece || !press(cur.piece)) {
          select(null);
          if (get().panel) set({ panel: null });
        }
        lastTap.current = { id: cur.tap, t };
      } else if (cur.kind === "move" && !cur.moved) {
        const twice = lastTap.current.id === cur.id && t - lastTap.current.t < 420;
        // (while decorating a second press is only another spot on it: what is typed then is an ask, and not for the note)
        if ((cur.was && !get().decorating) || twice) open(cur.id, twice);
        lastTap.current = { id: cur.id, t };
      }
      finish();
    };

    const wheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest("[data-ui]:not(.ask-paper, .seat-grip), textarea")) return;
      // the page itself has been blown up (by pinching over a film, which keeps such things to itself): let it go back
      if (e.ctrlKey && (window.visualViewport?.scale ?? 1) > 1.01) return;
      e.preventDefault();
      const scale = e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 400 : 1;
      const dx = e.deltaX * scale;
      const dy = e.deltaY * scale;
      const isZoom = e.ctrlKey || e.metaKey;
      const zoomFactor = isZoom ? Math.exp(-Math.max(-80, Math.min(80, dy)) * 0.012) : 1;
      const panDx = isZoom ? 0 : dx;
      const panDy = isZoom ? 0 : dy;
      if (!wheelRaf) {
        applyWheel({ dx: panDx, dy: panDy, zoomFactor, cx: e.clientX, cy: e.clientY });
        wheelRaf = requestAnimationFrame(() => {
          wheelRaf = 0;
          if (!pendingWheel) return;
          const w = pendingWheel;
          pendingWheel = null;
          applyWheel(w);
        });
      } else if (pendingWheel) {
        pendingWheel.dx += panDx;
        pendingWheel.dy += panDy;
        pendingWheel.zoomFactor *= zoomFactor;
        pendingWheel.cx = e.clientX;
        pendingWheel.cy = e.clientY;
      } else {
        pendingWheel = { dx: panDx, dy: panDy, zoomFactor, cx: e.clientX, cy: e.clientY };
      }
    };

    // Safari's own pinch events on a trackpad
    let gestureZoom = 1;
    const gestureStart = (e: any) => {
      e.preventDefault();
      flushWheel();
      gestureZoom = get().view.zoom;
    };
    const gestureChange = (e: any) => {
      e.preventDefault();
      const s = get();
      if (s.dragging) return; // (an iPhone sends these too, while two fingers are turning a piece or making it bigger)
      const before = toRoom(e.clientX, e.clientY, s);
      const zoom = Math.min(Math.max(gestureZoom * e.scale, s.fit), Math.max(s.fit * 5, 2));
      const c = stageCentre(s);
      setView({ zoom, cx: before.x - (e.clientX - c.x) / zoom, cy: before.y - (e.clientY - c.y) / zoom });
    };
    const leave = () => presence({ cursor: null });
    const onBlur = () => {
      fingers.current.clear();
      flushWheel();
      finish();
    };

    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", leave);
    el.addEventListener("wheel", wheel, { passive: false });
    el.addEventListener("gesturestart", gestureStart as any);
    el.addEventListener("gesturechange", gestureChange as any);
    window.addEventListener("blur", onBlur);
    return () => {
      if (moveRaf) cancelAnimationFrame(moveRaf);
      if (wheelRaf) cancelAnimationFrame(wheelRaf);
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      el.removeEventListener("pointerleave", leave);
      el.removeEventListener("wheel", wheel);
      el.removeEventListener("gesturestart", gestureStart as any);
      el.removeEventListener("gesturechange", gestureChange as any);
      window.removeEventListener("blur", onBlur);
    };
  }, []);
}

function useKeysAndPaste() {
  useEffect(deletes, []);
  useEffect(() => {
    const typing = () => {
      const a = document.activeElement as HTMLElement | null;
      return !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.isContentEditable);
    };
    // what has the keyboard was pressed with the mouse or a finger, and not gone to with the keyboard
    let pointed = false;
    let clicked = false;
    const point = () => void (pointed = clicked = true);
    const noPoint = () => void (pointed = false);
    const focused = () => void (clicked = pointed);
    const reached = () => !clicked && !!document.activeElement?.closest("button, a");
    const key = (e: KeyboardEvent) => {
      const s = get();
      if (e.key === "Escape") {
        if (s.focus) lookCloser(null);
        else if (s.panel) set({ panel: null });
        else if (s.following) follow(null);
        else if (s.decorating && s.asking && !typing()) set({ asking: "" }); // (first the words go, then the spot, as in the field)
        else if (!typing()) {
          select(null);
          set({ spot: null });
        }
        return;
      }
      if (typing()) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z" && !e.shiftKey) {
        e.preventDefault();
        return undo();
      }
      // With words for the helper begun these belong to them, not to whatever was pressed since. (A button is still pressed
      // by whoever went to it with the keyboard. One that was only clicked is not: that may have been the microphone,
      // which would be on again without anybody meaning it.)
      if (s.decorating && s.asking && !e.metaKey && !e.ctrlKey && !e.altKey && (e.key === "Backspace" || e.key === "Delete" || ((e.key === "Enter" || e.key === " ") && !reached()))) {
        const field = document.querySelector<HTMLInputElement>(".ask-bar input");
        field?.focus();
        if (e.key === "Enter") (e.preventDefault(), field?.form?.requestSubmit());
        return;
      }
      if ((e.key === "Backspace" || e.key === "Delete") && s.selected) {
        e.preventDefault();
        return putAway(s.selected);
      }
      // a slip's own buttons, and those beside the field, are pressed with it
      if (e.key === "Enter" && document.activeElement?.closest(".asks, .ask-bar, .ask-key")) return;
      if (e.key === "Enter" && s.selected && s.doc?.objects[s.selected]?.type === "note") {
        e.preventDefault();
        return set({ editing: s.selected });
      }
      // space still presses the button it is on
      if (e.key === " " && document.activeElement?.closest("button, a")) return;
      // just start typing to talk, or while decorating to ask for something
      if (e.key.length === 1 && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // (never the one for the other: what was meant for the helper is not to be said to somebody)
        document.querySelector<HTMLInputElement>(s.decorating ? ".ask-bar input" : ".speak input")?.focus();
      }
    };
    const paste = (e: ClipboardEvent) => {
      if (typing() && !onlyPicture(e.clipboardData)) return; // (a picture cannot go among the words: it goes on the wall)
      if (pasted(e.clipboardData)) e.preventDefault();
    };
    const over = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer) return;
      e.preventDefault();
      const p = toRoom(e.clientX, e.clientY);
      const inside = p.x >= 0 && p.x <= ROOM_W && p.y >= 0 && p.y <= ROOM_H;
      pasted(e.dataTransfer, inside ? p : undefined);
    };
    window.addEventListener("pointerdown", point, true);
    window.addEventListener("keydown", noPoint, true);
    window.addEventListener("focusin", focused);
    window.addEventListener("keydown", key);
    window.addEventListener("paste", paste);
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("pointerdown", point, true);
      window.removeEventListener("keydown", noPoint, true);
      window.removeEventListener("focusin", focused);
      window.removeEventListener("keydown", key);
      window.removeEventListener("paste", paste);
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
    };
  }, []);
}

// ---------------------------------------------------------------- the picked thing's handles

const Selection = memo(function Selection() {
  const obj = useStore((s) => (s.selected ? (s.doc?.objects[s.selected] ?? null) : null));
  const view = useStore((s) => s.view);
  const editing = useStore((s) => !!s.editing);
  const vh = useStore((s) => s.vh);
  const vw = useStore((s) => s.vw);
  if (!obj || obj.boxed || isPiece(obj)) return null; // (furniture has handles of its own: decorate/Decorate.tsx)
  const zoom = view.zoom;
  const c = stageCentre({ vw, vh });
  // the buttons sit under the thing, unless that would push them off the bottom of the screen
  const screenBottom = (obj.y + obj.h - view.cy) * zoom + c.y;
  const above = screenBottom > vh - BAR - 70;
  const k = 1 / zoom;
  const gone = obj.type === "sticker" ? "take it away" : "put away in the box";
  const paper = (n: number) => change([{ op: "patch", id: obj.id, props: { paper: n } }]);
  return (
    <div className="selection" style={{ width: obj.w, height: obj.h, transform: `translate3d(${obj.x}px, ${obj.y}px, 0) rotate(${obj.rot}deg)`, ["--k" as any]: k }}>
      <div className="selection-edge" />
      {!editing && (
        <>
          {TURNS.has(obj.type) && (
            <div className="handle rotate" data-handle="rotate" title="turn">
              <Icon name="turn" size={15} />
            </div>
          )}
          <div className="handle resize" data-handle="resize" title="resize">
            <Icon name="grip" size={15} />
          </div>
        </>
      )}
      {obj.type !== "tile" && (
        <div className={`toolbar ${above ? "above" : ""}`} data-ui>
          {obj.type === "note" &&
            [1, 2, 3, 4].map((n) => (
              <button key={n} className={`swatch paper${n} ${obj.props.paper === n ? "on" : ""}`} aria-label={`paper ${n}`} onClick={() => paper(n)} />
            ))}
          {(obj.type === "photo" || (obj.type === "note" && obj.props.text.length > 160)) && (
            <button onClick={() => lookCloser(obj.id)} title="look closer" aria-label="look closer">
              <Icon name="eye" />
            </button>
          )}
          <button onClick={() => putAway(obj.id)} title={`${gone} (Delete)`} aria-label={gone}>
            <Icon name={obj.type === "sticker" ? "trash" : "box"} />
          </button>
        </div>
      )}
    </div>
  );
});

/** Whether a place in the room is on a board, a map or anything else that hands are busy with. */
const onActivity = (s: State, at: { x: number; y: number }) =>
  Object.values(s.doc?.objects ?? {}).some((o) => o.type === "activity" && !o.boxed && at.x >= o.x && at.x <= o.x + o.w && at.y >= o.y && at.y <= o.y + o.h);

const Cursors = memo(function Cursors() {
  const me = useStore((s) => s.me);
  const peers = useStore((s) => s.peers);
  const people = useStore((s) => s.people);
  const zoom = useStore((s) => s.view.zoom);
  const following = useStore((s) => s.following);
  // pressing a name follows that person around; but on a board you both draw on, it must not get in the way of your pen
  const busy = useStore((s) => Object.values(s.peers).filter((p) => p.cursor && onActivity(s, p.cursor)).map((p) => p.session).join());
  // and it does not lie over the words of what they have just asked for, which are in their colour anyway
  const asking = useStore((s) => Object.values(s.peers).filter((p) => atOwnSlip(s, p)).map((p) => p.session).join());
  return (
    <>
      {Object.values(peers)
        .filter((p) => p.user !== me && p.cursor)
        .map((p) => (
          <div
            key={p.session}
            className={`cursor ${p.touch ? "touch" : ""}`}
            style={{
              transform: `translate3d(${p.cursor!.x}px, ${p.cursor!.y}px, 0)`,
              ["--k" as any]: 1 / zoom,
              ["--who" as any]: people?.[p.user].color,
              ["--on-who" as any]: inkOn(people?.[p.user].color ?? ""),
            }}
          >
            <div className="cursor-dot" />
            {!asking.includes(p.session) && (
              <button className={`cursor-name ${following === p.session ? "on" : ""}`} style={busy.includes(p.session) ? { pointerEvents: "none" } : undefined} data-ui onClick={() => follow(following === p.session ? null : p.session)}>
                {people?.[p.user].name}
              </button>
            )}
          </div>
        ))}
    </>
  );
});

/** How near two pointers have to rest, in room units, and for how long, before they count as together. */
const NEAR = 44;
const REST = 450;

/**
 * When the two of you rest your pointers in the same place, the wall glows there. Nothing is sent and nothing is kept:
 * each screen sees both pointers and works it out alone. Not while something is being carried.
 */
const Meeting = memo(function Meeting() {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => {
    let since = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const look = () => {
      clearTimeout(timer);
      const s = get();
      const mine = myPointer();
      const them = Object.values(s.peers).find((p) => p.user !== s.me && p.cursor)?.cursor;
      const near = !!mine && !!them && !s.dragging && Math.hypot(mine.x - them.x, mine.y - them.y) < NEAR;
      if (!near) {
        since = 0;
        setAt((was) => (was ? null : was));
        return;
      }
      const t = performance.now();
      since ||= t;
      if (t - since < REST) timer = setTimeout(look, REST - (t - since) + 10);
      else setAt((was) => was ?? { x: (mine.x + them.x) / 2, y: (mine.y + them.y) / 2 });
    };
    const off = subscribe(look);
    window.addEventListener("pointermove", look, { passive: true });
    return () => {
      off();
      clearTimeout(timer);
      window.removeEventListener("pointermove", look);
    };
  }, []);
  return at ? <div className="meeting" style={{ left: at.x, top: at.y }} /> : null;
});

const RemoteAudio = memo(function RemoteAudio() {
  const remote = useStore((s) => s.remote);
  return (
    <>
      {Object.entries(remote).map(([session, stream]) => (
        <AudioOut key={session} stream={stream} />
      ))}
    </>
  );
});

const AudioOut = memo(function AudioOut({ stream }: { stream: MediaStream }) {
  const ref = useRef<HTMLAudioElement>(null);
  const needTap = useStore((s) => s.needTap);
  const muted = useStore((s) => !soundHere(s));
  const sink = useStore((s) => s.sink);
  useEffect(() => {
    void (ref.current as any)?.setSinkId?.(sink).catch(() => {});
  }, [sink]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const play = () => {
      if (el.srcObject !== stream) el.srcObject = stream;
      el.play().catch((e) => {
        if (e?.name === "NotAllowedError") set({ needTap: true });
      });
    };
    play();
    stream.addEventListener("addtrack", play);
    return () => stream.removeEventListener("addtrack", play);
    // (also when the sound comes to this device: a browser may stop it there until it is touched)
  }, [stream, needTap, muted]);
  return <audio ref={ref} autoPlay playsInline muted={muted} data-remote-audio />;
});

const ThingsLayer = memo(function ThingsLayer() {
  const ids = useStore((s) => roomIds(s.doc));
  return (
    <div className="things">
      {ids.map((id, i) => (
        <Thing key={id} id={id} index={i} />
      ))}
    </div>
  );
});

// ---------------------------------------------------------------- the room

/** How far, and which way, shadows lean on the wall: away from the brighter of the two windows. */
function shadowLean(a: number, b: number): number {
  const [pa, pb] = [airAt(a), airAt(b)];
  const [la, lb] = [pa.power + pa.sunPower, pb.power + pb.sunPower];
  return ((la - lb) / Math.max(0.2, la + lb)) * 9;
}

/** The closed door: what anyone without a key sees. */
function Door() {
  return (
    <div className="door">
      <svg viewBox="0 0 240 330" width="240" height="330" aria-hidden>
        <defs>
        <linearGradient id="w" x1="0" x2="1">
        <stop offset="0" stopColor="#33261d"/>
        <stop offset=".5" stopColor="#3d2e23"/>
        <stop offset="1" stopColor="#2d2119"/>
        </linearGradient>
        <radialGradient id="g" cx=".5" cy="0" r=".75" fy="0">
        <stop offset="0" stopColor="#ffc56b" stopOpacity=".75"/>
        <stop offset="1" stopColor="#ffb04a" stopOpacity="0"/>
        </radialGradient>
        </defs>
        <rect x="34" y="8" width="172" height="292" fill="#120e0b"/>
        <rect x="42" y="16" width="156" height="280" fill="url(#w)"/>
        <g fill="none" stroke="#1c140e" strokeWidth="3">
        <rect x="62" y="38" width="116" height="98" rx="2"/>
        <rect x="62" y="160" width="116" height="110" rx="2"/>
        </g>
        <circle cx="182" cy="152" r="6" fill="#c08f45"/>
        <rect x="42" y="296" width="156" height="3.5" fill="#ffd892"/>
        <ellipse cx="120" cy="300" rx="118" ry="28" fill="url(#g)"/>
        </svg>
      <p>This is a private place.</p>
    </div>
  );
}

export function App() {
  const phase = useStore((s) => s.phase);
  const hasDoc = useStore((s) => !!s.doc);
  const look = useStore((s) => s.doc?.look ?? null);
  const view = useStore((s) => s.view);
  const vw = useStore((s) => s.vw);
  const vh = useStore((s) => s.vh);
  const dragging = useStore((s) => s.dragging);
  const decorating = useStore((s) => s.decorating);
  const lit = useStore((s) => s.lit);
  // the lights go down for both when a film is playing
  const cinema = useStore((s) => isCinema(s.doc));
  const skies = useSkies();
  const stage = useRef<HTMLDivElement>(null);
  const [arriving, setArriving] = useState(true);
  useEffect(() => {
    if (!lit) return;
    const t = setTimeout(() => setArriving(false), 2600);
    return () => clearTimeout(t);
  }, [lit]);
  useHands(stage);
  useKeysAndPaste();

  const stageStyle = useMemo(() => (look ? (lookVars(look) as any) : undefined), [look]);
  const c = stageCentre({ vw, vh });
  const tx = c.x - view.cx * view.zoom;
  const ty = c.y - view.cy * view.zoom;
  // things throw their shadow away from whichever side is brighter
  const lean = skies ? shadowLean(skies.a.hour, skies.b.hour) : 0;
  const vars = { ["--k"]: 1 / view.zoom, ["--sx"]: `${lean.toFixed(1)}px`, ["--dark"]: skies ? darkness(skies.a, skies.b).toFixed(3) : 0 } as any;
  return (
    <div className={`stage ${dragging ? "dragging" : ""} ${decorating ? "decorating" : ""} ${cinema ? "film-on" : ""}`} ref={stage} style={stageStyle}>
      {phase === "locked" && <Door />}
      {hasDoc && phase !== "locked" && <RoomPicture skies={skies} lampsAt={lampsAt} />}
      {hasDoc && phase !== "locked" && (
        <div className={`room ${cinema ? "cinema" : ""} ${arriving ? "arriving" : ""} ${lit ? "lit" : ""}`} style={{ transform: `translate3d(${tx}px, ${ty}px, 0) scale(${view.zoom})`, ...vars }}>
          <Shell />
          <ThingsLayer />
          <ThingsLight />
          <Seats />
          <Front />
          <Words />
          <Selection />
          <Meeting />
          <Asks />
          <Cursors />
        </div>
      )}
      <div className={`coming-in ${lit ? "gone" : ""}`} />
      <RemoteAudio />
      <Sound />
      <Panels />
      <Decorate />
      <BottomBar />
      <Lightbox />
      <KavadStage />
      <Notices />
    </div>
  );
}

export { BAR };

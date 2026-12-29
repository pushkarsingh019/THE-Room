// The furniture that stands in front of whoever sits at the table: a canvas of its own, over them.
// (What stands behind them, on the sofa and the wall, is painted with the room itself.)
import { memo, useRef, useSyncExternalStore } from "react";
import { HEIGHT, isPiece, modelOf, nearness, PIECES, seenAt, type PieceProps } from "../../../shared/pieces";
import { UNITS } from "../../../shared/camera";
import type { Obj } from "../../../shared/doc";
import { does, nudge, pick, press, putInBox, resize, turn } from "../../decorate/hands";
import { deckNow, onDeck } from "../../music/deck";
import { pieces, useStore } from "../../store";
import { useFront, useRunner } from "../Backdrop";
import { TABLE_EDGE } from "../seat-place";
import { colourOf, PiecePic, useKinds } from "./Pic";
import { inSight } from "./in-sight";

export const Front = memo(function Front() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const lit = useStore((s) => s.lit);
  const painted = useRunner();
  useFront(canvas);
  return (
    <>
      {lit && !painted && <Flat />}
      <canvas ref={canvas} className="front" aria-hidden />
      <Keys />
    </>
  );
});

/** The furniture that is to be seen, and again when a record is put on or taken off. */
function useInSight(): Obj[] {
  const all = useStore((s) => pieces(s.doc));
  useStore((s) => s.decorating);
  useSyncExternalStore(onDeck, () => !!deckNow().cover);
  return all.filter((o) => inSight(o.props as PieceProps));
}

/** Where a piece is, in so many words. */
function whereIs(p: PieceProps): string {
  const side = p.u < -0.45 ? "on the left of" : p.u > 0.45 ? "on the right of" : "in the middle of";
  return `${side} the ${p.on}`;
}

/**
 * Every piece can be reached without a mouse: a button with nothing on it, where the piece is painted. A lamp and the
 * record player can always be pressed, and moved with the arrows; while decorating, that and more goes for any piece.
 */
const Keys = memo(function Keys() {
  const all = useInSight();
  const decorating = useStore((s) => s.decorating);
  return (
    <div className="piece-keys">
      {all
        .filter((o) => decorating || does(o.props as PieceProps))
        .map((o) => (
          <Key key={o.id} o={o as Obj & { props: PieceProps }} decorating={decorating} />
        ))}
    </div>
  );
});

const Key = memo(function Key({ o, decorating }: { o: Obj & { props: PieceProps }; decorating: boolean }) {
  const p = o.props;
  const is = PIECES[p.kind]!;
  const key = (e: React.KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey || e.altKey || (!decorating && !e.key.startsWith("Arrow"))) return;
    const far = e.shiftKey ? 0.05 : 0.01;
    const act: Record<string, () => void> = {
      ArrowLeft: () => nudge(o.id, -far, 0),
      ArrowRight: () => nudge(o.id, far, 0),
      ArrowUp: () => nudge(o.id, 0, far),
      ArrowDown: () => nudge(o.id, 0, -far),
      "+": () => resize(o.id, 1),
      "=": () => resize(o.id, 1),
      "-": () => resize(o.id, -1),
      "[": () => turn(o.id, -1),
      "]": () => turn(o.id, 1),
      Delete: () => putInBox(o.id),
      Backspace: () => putInBox(o.id),
    };
    const does = act[e.key];
    if (!does) return;
    e.preventDefault();
    e.stopPropagation(); // (typing anywhere else in the room begins a sentence)
    does();
  };
  return (
    <button
      className="piece-key"
      data-piece={o.id}
      style={{ left: o.x, top: o.y, width: o.w, height: o.h }}
      aria-label={`${is.name}, ${whereIs(p)}${is.light ? (p.lit ? ", on" : ", off") : ""}`}
      aria-keyshortcuts={`ArrowLeft ArrowRight ArrowUp ArrowDown${decorating ? " + - [ ] Delete" : ""}`}
      onFocus={() => decorating && pick(o.id)}
      onKeyDown={key}
      // (a mouse goes by the shape, so this is Enter or Space: what does nothing by itself leads on to its own buttons, which
      // may have been put away with Escape and have to come back first)
      onClick={() => {
        if (does(p)) return press(o.id);
        if (!decorating) return;
        pick(o.id);
        requestAnimationFrame(() => document.querySelector<HTMLElement>(".in-hand-bar button")?.focus({ preventScroll: true }));
      }}
    />
  );
});

/** Where the room cannot be painted, furniture is the picture of it from the tray. */
const Flat = memo(function Flat() {
  const all = useInSight();
  const kinds = useKinds();
  useStore((s) => s.people);
  return all.map((o) => {
    const p = o.props as PieceProps;
    const pic = kinds?.[modelOf(p)];
    if (!pic) return null;
    const out = p.on === "wall" ? 0 : p.v;
    const k = nearness(out) * UNITS * p.size;
    const at = seenAt(p.u, out, p.on === "wall" ? p.v : HEIGHT[p.on]);
    const w = pic[2] * 2 * k;
    const top = at.y - pic[1] * k - w / 2;
    // (the table hides the foot of what lies on the sofa)
    const clipPath = p.on === "sofa" ? `inset(0 0 ${Math.max(0, top + w - TABLE_EDGE)}px 0)` : undefined;
    return (
      <div key={o.id} className={`flat-piece on-${p.on}`} style={{ left: at.x + pic[0] * k - w / 2, top, width: w, height: w, clipPath }}>
        <PiecePic kind={p.kind} who={p.who} colour={colourOf(p)} />
      </div>
    );
  });
});

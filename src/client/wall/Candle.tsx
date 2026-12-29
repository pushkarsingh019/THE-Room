// The light somebody leaves in their window while they are in with the camera off: a wax candle in a brass holder, on the
// sill in front of the glass. Its pictures were taken in art/window.py; how it moves and lights things is in window.css.
import { useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import type { Obj } from "../../shared/doc";
import { EYE_D, UNITS } from "../../shared/camera";

/** In the corner of the sill away from the buttons: on the left in your own window, on the right in the other one. */
export function Candle({ obj, mine }: { obj: Obj; mine: boolean }) {
  const pane = useRef<HTMLDivElement>(null);
  const [room, setRoom] = useState<Element | null>(null);
  useLayoutEffect(() => setRoom(pane.current!.closest(".room")), []);
  // about a third of a window's height, but a candle is a candle: in a very large window it stays one you could carry
  const size = Math.min(1.25, Math.max(0.68, Math.min(obj.h / 255, obj.w / 300)));
  // It stands a hand's breadth before the glass, so its reflection is as far behind it, and from the middle of the room
  // that is seen a little to the side.
  const aside = ((800 - (obj.x + obj.w / 2)) / (EYE_D * UNITS)) * 58;
  const vars = { "--size": size, "--aside": `${aside.toFixed(1)}px` } as CSSProperties;
  const side = mine ? "" : "right";
  return (
    <>
      <div className="candle-pane" ref={pane}>
        <div className={`candle ghost ${side}`} style={vars} aria-hidden>
          <i className="candle-body by-night" />
          <Flame />
        </div>
      </div>
      <div className={`candle ${side}`} style={vars} aria-hidden>
        <i className="candle-body" />
        <i className="candle-body by-night" />
        <Flame />
      </div>
      {/* Its light falls on the sill, the frame and the wall. The frame is laid into the window like a picture, and what is
          inside a thing cannot reach the wall behind it: so this lies over the window, as high as that hangs, and under
          whatever hangs in front of it (see Thing in Things.tsx). */}
      {room &&
        createPortal(
          <div className="candle-light" style={{ width: obj.w, height: obj.h, transform: `translate3d(${obj.x}px, ${obj.y}px, 0) rotate(${obj.rot}deg)`, zIndex: obj.z, ["--voice" as any]: `var(--voice-${obj.props.user}, 0)` }} aria-hidden>
            <span style={vars}>
              <i className={`candle-on-wood ${side}`} />
              <i className={`candle-halo ${side}`} />
            </span>
          </div>,
          room,
        )}
    </>
  );
}

/** Three slow movements of different lengths, one inside the other: they never fall together the same way twice. */
function Flame() {
  return (
    <span className="flame">
      <span className="flame-sway">
        <span className="flame-reach">
          <i />
          <i />
        </span>
      </span>
    </span>
  );
}

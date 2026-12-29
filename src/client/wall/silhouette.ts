// The shape a thing on the wall really has, for laying the room's light on it (lifelike/run.ts). The light is painted over
// the things, so it must not reach past their edges: there it would lie on the bare wall like a pale veil.
import type { Obj } from "../../shared/doc";
import { stickerShape } from "../stickers";
import { boxShape } from "../kavad/outline";
import { paperShape } from "./sheet";

/**
 * The outline of a thing in room units, round its middle (0, 0), before it is turned; or null when it simply fills its box.
 * Go round it clockwise: where two shapes that overlap run opposite ways, neither would be lit.
 */
export function silhouette(o: Obj): Path2D | null {
  if (o.type === "sticker") return stickerShape(String(o.props.kind), o.w, o.h);
  if (o.props.kavad) return boxShape(o.w, o.h);
  if (o.type === "note" || o.type === "photo") return paperShape(o);
  if (o.type === "activity") return board(String(o.props.activity), o.w, o.h);
  return null;
}

/** What a map, the drawing board, a page or a board that came later hangs in (wall/boards.css). */
function board(what: string, w: number, h: number): Path2D {
  const p = new Path2D();
  const [x, y] = [-w / 2, -h / 2];
  if (what === "map") {
    // two battens, and between them a sheet that is a little narrower
    p.rect(x, y, w, 31);
    p.rect(x + 5, y + 31, w - 10, h - 44);
    p.rect(x, y + h - 13, w, 13);
  } else p.roundRect(x, y, w, h, what === "page" ? 9 : what === "draw" ? 1 : what === "chess" ? 5 : 3);
  return p;
}

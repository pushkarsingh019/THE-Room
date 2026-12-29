// Putting the record player away, and getting it out again: the same change that decorating makes, for both of you, and one
// step to undo. What plays goes on playing; the drawer's own button shows it meanwhile (see Records.tsx).
import type { Doc, Obj, Op } from "../../shared/doc";
import { topZ } from "../../shared/doc";
import { PLAYER } from "../../shared/music";
import { change, get } from "../store";

/** The one that is out, or the one that was put away last. (Whoever brought it may have thrown it away for good.) */
const one = (doc: Doc | null, kind: string): Obj | undefined =>
  Object.values(doc?.objects ?? {})
    .filter((o) => o.type === "piece" && o.props.kind === kind)
    .sort((a, b) => (b.boxed ?? Infinity) - (a.boxed ?? Infinity) || (a.id < b.id ? -1 : 1))[0];

/** Where the player is, or null if this room has none. */
export const whereIsIt = (doc: Doc | null): "out" | "away" | null => {
  const it = one(doc, PLAYER);
  return it ? (it.boxed ? "away" : "out") : null;
};

/** Away with it, or out again to where it stood. (Its sleeve goes along by itself: see `applyOp`.) */
export function putPlayer(where: "out" | "away") {
  const { doc } = get();
  const player = one(doc, PLAYER);
  if (!doc || !player || !!player.boxed === (where === "away")) return;
  const set = (away: boolean): Op[] => [{ op: "patch", id: player.id, set: away ? { boxed: 1 } : { boxed: null, z: topZ(doc) + 1 } }];
  change(set(where === "away"), { undo: set(where !== "away") });
}

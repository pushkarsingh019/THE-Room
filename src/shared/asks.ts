// Asking for something in words while decorating: "a lamp here", "make this smaller". What an ask is, for the browser
// and the server alike. Who carries it out is the server's business (see src/server/asks.ts).
import { EYE_Y, EYE_Z, HALF_W, UNITS } from "./camera";
import type { Doc, Obj, UserId } from "./doc";
import { isPiece, standAt, type Standing } from "./pieces";

/**
 * waiting: the helper has it, or will as soon as it is free
 * done:    the room changed
 * undone:  it did, and somebody took that back
 * coming:  it needs something new to be built, and is on the list for that
 * cannot:  nothing changed, and `say` says why and what could be done instead
 */
export type AskState = "waiting" | "done" | "undone" | "coming" | "cannot";

export interface Ask {
  id: string;
  by: UserId;
  /** when it was asked */
  at: number;
  /** what they wrote */
  text: string;
  /** the spot it was pinned to, in room units */
  x: number;
  y: number;
  /** the thing or the piece of furniture it was pinned to, or null for a bare spot */
  about: string | null;
  /** nobody pressed anywhere: it is about the room as a whole, and the tag only hangs there because it has to hang somewhere */
  free?: boolean;
  state: AskState;
  /** one plain sentence for the two of them, or "" when there is nothing to add */
  say: string;
  /** a part of it needs something new, and is on the list */
  later?: boolean;
  /** it changed the room, and can be taken back */
  back?: boolean;
  /** the things it changed or brought in: its tag keeps clear of them */
  on?: string[];
  /** when it was finished, or null while it is not */
  then: number | null;
}

/** As much as anyone can ask for at once. */
export const ASK_WORDS = 400;

export type AskToServer =
  /** the id is made by the browser, so that an ask sent again after a dropped line is still one ask */
  | { t: "ask"; id: string; text: string; x: number; y: number; about?: string | null; free?: boolean }
  | { t: "ask-undo"; id: string }
  /** take the tag down. If the helper had not finished, it stops */
  | { t: "ask-down"; id: string }
  /** somebody begins to decorate: is anybody there to ask? */
  | { t: "ask-who" };

export type AskToClient =
  /** an ask is new, or something about it is. `down`: its tag has been taken down */
  | { t: "ask"; ask: Ask; down?: boolean }
  /** whether anybody is there to help, and whose key that goes by: nobody's when there is none, and then it is all done by hand */
  | { t: "helper"; ready: boolean; of: UserId | null };

export const ASK_ID = /^k_[a-z0-9]{6,40}$/;

const DAY = 24 * 60 * 60 * 1000;

/** Whether its tag still hangs in the room: a finished one is gone after a day. (All of them stay in the room's history.) */
export function hangs(a: Ask, now: number): boolean {
  return a.state === "waiting" || a.state === "coming" || a.then === null || now - a.then < DAY;
}

// ---------------------------------------------------------------- where that is

/** Where the sofa's back begins and the table's far edge is, in room units from the top. */
export const SOFA_TOP = 655;
export const TABLE_TOP = 800;

export type Part = "wall" | "sofa" | "table" | "outside";

/** The part of the room that is seen at this point, when nothing stands or hangs there. */
export function partAt(x: number, y: number): Part {
  if (y >= TABLE_TOP) return "table";
  if (Math.abs(x - 800) > HALF_W * UNITS) return "outside"; // one of the two big windows, or the floor under it
  return y >= SOFA_TOP ? "sofa" : "wall";
}

/** How high up the wall that is, in metres from the floor. */
export const wallHeight = (y: number) => Math.round((EYE_Z - (y - EYE_Y) / UNITS) * 100) / 100;

/** Where something would stand if it were put at this point. */
export const standsAt = (x: number, y: number): { table: Standing; sofa: Standing } => ({ table: standAt("table", x, y), sofa: standAt("sofa", x, y) });

const inside = (o: Obj, x: number, y: number) => {
  // (turned things: turn the point back instead)
  const [cx, cy, t] = [o.x + o.w / 2, o.y + o.h / 2, (-o.rot * Math.PI) / 180];
  const dx = (x - cx) * Math.cos(t) - (y - cy) * Math.sin(t);
  const dy = (x - cx) * Math.sin(t) + (y - cy) * Math.cos(t);
  return Math.abs(dx) <= o.w / 2 && Math.abs(dy) <= o.h / 2;
};

/** What is seen at this point, from the front to the back: what stands on the table, what hangs on the wall, what lies on the sofa. */
export function thingAt(doc: Doc, x: number, y: number): Obj | null {
  const layer = (o: Obj) => (!isPiece(o) ? 1 : o.props.on === "table" ? 2 : 0);
  let best: Obj | null = null;
  for (const o of Object.values(doc.objects)) {
    if (o.boxed || !inside(o, x, y)) continue;
    if (!best) {
      best = o;
      continue;
    }
    const [a, b] = [layer(o), layer(best)];
    if (a !== b ? a > b : a === 1 ? o.z > best.z : o.props.v > best.props.v || (o.props.v === best.props.v && o.z > best.z)) best = o;
  }
  return best;
}

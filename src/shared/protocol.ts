// Messages between a browser and the room server.
import type { Ask, AskToClient, AskToServer } from "./asks";
import type { Doc, Obj, Op, UserId, Who } from "./doc";
import type { MusicAsk, MusicNow } from "./music";

export interface Person {
  id: UserId;
  name: string;
  color: string;
  /** the time zone this person was last in (as their device names it), so the room can show their hour of day */
  tz?: string;
}

export interface Presence {
  session: string;
  user: UserId;
  /** pointer position in room units, or null when it has left the room */
  cursor: { x: number; y: number } | null;
  /** what part of the room this device is showing */
  view: { cx: number; cy: number; w: number; h: number } | null;
  /** the thing this person is looking closely at, if any */
  focus: string | null;
  cam: boolean;
  mic: boolean;
  /** with the camera on: sitting at the table (true) or staying in their window */
  seat: boolean;
  /** where along the sofa they sit, in room units, or null for their usual place */
  place: number | null;
  /** they did not choose it, but have made way there for what hangs in the middle, and go back when that is gone */
  way?: boolean;
  /** this device cannot show the sofa: whoever sits there is seen in their window on it */
  plain?: boolean;
  /** the window this device is showing on the wall (the same id is in that thing's state), or null */
  show: string | null;
  /** of one person's own devices, the one they took up last: it plays the sound. Yes or no, never when. */
  hand: boolean;
  typing: boolean;
  touch: boolean;
}

export interface ActivityInfo {
  id: string;
  name: string;
  icon: string;
  /** default size in room units */
  w: number;
  h: number;
  /** only one of these lives in the room at a time (pulling it out again brings it back) */
  single: boolean;
  /** what its frame may do beyond the ordinary (see FRAME_MAY) */
  allow: string[];
}

/** All that an activity's manifest can ask for in "allow". Never the camera, the microphone, the screen or a location. */
export const FRAME_MAY = ["autoplay", "fullscreen", "encrypted-media", "picture-in-picture"];

export interface Bubble {
  id: string;
  user: UserId;
  text: string;
  at: number;
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export const MAX_WS_PAYLOAD_BYTES = 512 * 1024;
export const MAX_OPS_BATCH_BYTES = 256 * 1024;
export const MAX_OPS_BATCH_COUNT = 150;

export type ToServer =
  | { t: "ops"; ops: Op[]; cid?: string; writer?: string; seq?: number }
  | { t: "presence"; p: Partial<Omit<Presence, "session" | "user">> }
  | { t: "bubble"; text: string }
  | { t: "rtc"; to: string; data: any }
  | { t: "ping"; c: number }
  /** which time zone this device is in */
  | { t: "zone"; tz: string }
  /** the record player (its sound has a line of its own: see music.ts) */
  | { t: "music"; ask: MusicAsk }
  /** make a picture of the two of them (client/kavad/) */
  | { t: "pose" }
  | AskToServer;

export interface FixItem {
  id: string;
  obj: Obj | null;
  soft?: boolean;
}

export type ToClient =
  | {
      t: "welcome";
      roomId: string;
      me: UserId;
      session: string;
      people: Record<UserId, Person>;
      doc: Doc;
      rev: number;
      peers: Presence[];
      ice: IceServer[];
      relayOnly?: boolean;
      activities: ActivityInfo[];
      actOrigin: string;
      now: number;
      build: string;
      /** what this device asked about when it came back (`?sent=` in the address) is already part of `doc` */
      have?: boolean;
      /** what was asked for while decorating and still hangs in the room, whether there is a helper to ask, and whose key it goes by */
      asks?: Ask[];
      helper?: boolean;
      helperOf?: UserId | null;
    }
  | { t: "ops"; ops: Op[]; by: Who; session: string; now: number; rev?: number }
  /** Durable confirmation that a client batch was committed (or already committed earlier). */
  | {
      t: "ack";
      cid: string;
      rev: number;
      ops: Op[];
      now: number;
      changed?: boolean;
      fixes?: FixItem[];
      remaps?: Record<string, string>;
      duplicate?: boolean;
    }
  /** That batch could not be saved (the disk is full, most likely). Nothing is lost: send it again in a while. */
  | { t: "unsaved"; cid: string }
  | { t: "people"; people: Record<UserId, Person> }
  /** Fresh passes for the call relay: the ones in `welcome` run out after a day, and a room can stay open for longer. */
  | { t: "ice"; ice: IceServer[] }
  /** The server's word on one thing. `soft` only settles when it was added and how it stacks, leaving newer local edits alone. */
  | { t: "fix"; id: string; obj: Obj | null; soft?: boolean }
  | { t: "peer"; p: Presence }
  | { t: "gone"; session: string }
  | { t: "bubble"; b: Bubble }
  | { t: "rtc"; from: string; user: UserId; data: any }
  | { t: "pong"; c: number; now: number }
  | { t: "activities"; activities: ActivityInfo[] }
  /** Somebody wants a picture made. `at`: when the flash goes, by the room's clock; `session`: the device that makes it. */
  | { t: "pose"; by: UserId; session: string; at: number }
  | { t: "music"; m: MusicNow }
  | AskToClient;

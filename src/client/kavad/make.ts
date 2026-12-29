// From the press of the button to the box on the wall. Both devices count down to the same moment; the one it was pressed
// on films the two of them, cuts them out, has the room painted small, and puts it all in one file. The other waits for that.
import type { UserId } from "../../shared/doc";
import { faceOf } from "../call";
import type { Light } from "../lifelike/cut/paint";
import { glowOn } from "../lifelike/run";
import { songNow } from "../music/music";
import type { Skies } from "../Shell";
import { get, hangKavad, isHere } from "../store";
import { factsOf, type Facts } from "./facts";
import { halves, toJpeg } from "./figure";
import { pack, type Head, type Part } from "./file";
import { keep } from "./kept";
import type { Show } from "./play";
import { film, kept, sitter } from "./pose";
import { EDGE, readyRoom, shootRoom } from "./shoot";
import { BOX, freeSpot } from "./spot";

/** Whose camera can be seen here. */
export function streamsNow(): Record<UserId, MediaStream | null> {
  const s = get();
  const of = (u: UserId) => {
    if (s.me === u) return s.cam && !s.camHeld ? s.local : null;
    const from = faceOf(s, u);
    return from ? (s.remote[from] ?? null) : null;
  };
  return { a: of("a"), b: of("b") };
}

/** The same on both devices, so that both paint the same box: `at` is the moment of the flash by the room's clock. */
export function factsNow(at: number, by: UserId, skies: Skies): Facts | null {
  const s = get();
  if (!s.doc || !s.people) return null;
  const cam = streamsNow();
  return factsOf({ at, by, people: s.people, skies, here: { a: !!cam.a && isHere("a", s), b: !!cam.b && isHere("b", s) }, objects: Object.values(s.doc.objects), days: s.doc.together.length, song: songNow() });
}

/** Even light on both of them, with a little of each window on their edges. */
function lightNow(): Light {
  const [a, b] = [glowOn.a, glowOn.b];
  return {
    tint: a.tint.map((v, i) => 0.5 + (v + b.tint[i]!) / 4) as Light["tint"],
    bright: Math.max(0.94, (a.bright + b.bright) / 2),
    left: a.rim.map((v) => v * 0.38) as Light["left"],
    right: b.rim.map((v) => v * 0.38) as Light["right"],
    shade: 0.5,
    dark: [0, 0],
  };
}

export interface Made {
  head: Head;
  parts: Partial<Record<Part, Blob>>;
}

/** Begin as soon as the countdown does: what is needed is fetched meanwhile. `flash` is by performance.now(). */
export async function make(flash: number, facts: () => Facts): Promise<Made | null> {
  const pics = readyRoom();
  const cam = streamsNow();
  const films = await film([cam.a, cam.b], flash);
  const light = lightNow();
  const room = shootRoom(await pics);
  if (!room) return null;
  const a = await sitter(films[0]!, "a", light).catch(() => null);
  const b = await sitter(films[1]!, "b", light).catch(() => null);
  if (!a && !b) return null;
  const f = facts();
  const of = (s: typeof a) => s && { aspect: s.aspect, head: s.head, stir: s.stir };
  const head: Head = { facts: { ...f, a: { ...f.a, here: !!a }, b: { ...f.b, here: !!b } }, edge: EDGE, a: of(a), b: of(b) };
  const parts: Made["parts"] = { wall: await toJpeg(room.wall, 0.88), front: await toJpeg(halves(room.front), 0.86) };
  for (const [who, s] of [["a", a], ["b", b]] as const) {
    if (!s) continue;
    const { still, stir } = await kept(s);
    parts[`still-${who}`] = still;
    if (stir) parts[`stir-${who}`] = stir;
  }
  room.wall.width = room.front.width = 0;
  return { head, parts };
}

/** Put it on the wall, once it can be seen what it looks like (by the show that has it on stage). */
export async function hangUp(m: Made, show: Show): Promise<string | null> {
  const shut = await toJpeg(halves(show.box(560)), 0.9);
  const front = await toJpeg(await show.portrait(900, Math.round((900 * BOX.h) / BOX.w), "near", "#4a2f20"), 0.86);
  const file = pack(front, m.head, { ...m.parts, shut });
  return hangKavad(file, { ...BOX, at: m.head.facts.at, ...freeSpot(Object.values(get().doc?.objects ?? {}), BOX.w, BOX.h) }, keep);
}

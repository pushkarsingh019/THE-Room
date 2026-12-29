// What can be stuck on the wall. A sticker's kind is "art:<name>" for one of the enamel pins (wall/pictures/stickers/,
// made by art/stickers.py), or "emoji:<character>" for one cut out of vinyl from this device's own emoji (wall/cut-out.ts).
import { cutAlready } from "./wall/cut-out";
import { PINS, type Pin } from "./wall/pins";

export const PIN_NAMES = Object.keys(PINS) as Pin[];

export const EMOJI_SUGGESTIONS = ["🫶", "🌙", "✨", "🍵", "🐾", "🌧️", "🎧", "🍜", "🧸", "🌻", "🎬", "♟️"];

/** Which pin a kind means, or which character. One this version does not know is a little star. */
export function stickerArt(kind: string): { pin: Pin } | { emoji: string } {
  const [, sort, what] = /^(art|emoji):(.+)$/s.exec(kind) ?? [];
  if (sort === "art" && Object.hasOwn(PINS, what!)) return { pin: what as Pin };
  return { emoji: sort === "emoji" ? what! : "✦" };
}

/** How many dots across the vinyl ones are drawn: sharp when one looks closely, and small for the drawer and the box. */
export const DOTS = { wall: 384, small: 128 };

const shapes = new Map<string, Path2D>();

/** The outline of a sticker of this size, round its middle, for the light of the room (wall/silhouette.ts). One that has
    not been cut out yet has none. */
export function stickerShape(kind: string, w: number, h: number): Path2D {
  const key = `${w} ${h} ${kind}`;
  let shape = shapes.get(key);
  if (!shape) {
    const art = stickerArt(kind);
    const line = "pin" in art ? new Path2D(PINS[art.pin]) : cutAlready(art.emoji, DOTS.wall)?.path;
    shape = new Path2D();
    if (!line) return shape;
    // (both are drawn a thousand across)
    shape.addPath(line, new DOMMatrix().scale(Math.min(w, h) / 1000));
    if (shapes.size > 200) shapes.clear();
    shapes.set(key, shape);
  }
  return shape;
}

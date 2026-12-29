// Every sticker that was ever put on a wall goes on being one.
import { describe, expect, test } from "bun:test";
import { statSync } from "node:fs";
import { join } from "node:path";
import { PIN_NAMES, stickerArt } from "../../src/client/stickers";
import { PINS } from "../../src/client/wall/pins";

const pictures = join(import.meta.dir, "../../src/client/wall/pictures/stickers");
const FIRST = "heart star moon sun cloud plant mug cat flower lamp book note candle rainbow plane popcorn".split(" ");

describe("stickers", () => {
  test("the sixteen that rooms were saved with are all there, with their pictures and outlines", () => {
    expect([...PIN_NAMES].sort()).toEqual([...FIRST].sort() as typeof PIN_NAMES);
    for (const name of FIRST) {
      expect(stickerArt(`art:${name}`)).toEqual({ pin: name as (typeof PIN_NAMES)[number] });
      expect(statSync(join(pictures, `${name}.webp`)).size).toBeLessThan(31 * 1024);
      expect(statSync(join(pictures, `${name}-small.webp`)).size).toBeLessThan(6.2 * 1024);
      expect(PINS[name as keyof typeof PINS]).toMatch(/^(M-?\d+[ -]\d+l[\d -]+z)+$/);
    }
  });

  test("any emoji is one, and what this version does not know is a little star", () => {
    expect(stickerArt("emoji:🍵")).toEqual({ emoji: "🍵" });
    expect(stickerArt("emoji:👨‍👩‍👧")).toEqual({ emoji: "👨‍👩‍👧" });
    for (const kind of ["art:kite", "art:constructor", "art:", "emoji:", "hologram:3", ""]) expect(stickerArt(kind)).toEqual({ emoji: "✦" });
  });
});

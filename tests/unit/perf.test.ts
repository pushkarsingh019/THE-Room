import { describe, expect, test } from "bun:test";
import { lastMoveOf, mayMove, newGame, normal, play, replay, status, takeBack, targets } from "../../src/activities/chess/game";
import { hourIn, inkOn } from "../../src/client/sky";

describe("chess rules and memoized replay", () => {
  test("cached replay stays consistent across legal moves, illegal moves, takebacks, and new games", () => {
    let s = normal(undefined);
    expect(mayMove(s, "a")).toBe(true);
    expect(mayMove(s, "b")).toBe(true);
    expect(status(s).kind).toBe("fresh");
    expect(lastMoveOf(s.moves)).toBeNull();

    // Repeated calls reuse the cached game safely
    const g1 = replay(s.moves);
    const g2 = replay(s.moves);
    expect(g1).toBe(g2);

    // Legal move advances game, updates lastMoveOf, increments rev, stamps unique mid, and sets seats
    const p1 = play(s, "a", "e2", "e4");
    expect(p1).toMatchObject({ moves: ["e4"], white: "a", black: "b", rev: 1 });
    expect(typeof p1?.mid).toBe("string");
    expect(p1!.mid!.length).toBeGreaterThanOrEqual(8);
    s = normal({ ...s, ...p1 });
    expect(lastMoveOf(s.moves)).toEqual({ from: "e2", to: "e4" });
    expect(mayMove(s, "a")).toBe(false);
    expect(mayMove(s, "b")).toBe(true);
    expect(targets(s, "e7").map((t) => t.to).sort()).toEqual(["e5", "e6"]);

    // Illegal move does not corrupt cached board or lastMoveOf
    expect(play(s, "b", "e7", "e1")).toBeNull();
    expect(lastMoveOf(s.moves)).toEqual({ from: "e2", to: "e4" });
    expect(replay(s.moves).get("e7")?.type).toBe("p");
    expect(replay(s.moves).get("e4")?.type).toBe("p");

    // Take back restores initial state, increments rev, and produces a fresh mid
    const tb = takeBack(s, "a");
    expect(tb).toMatchObject({ moves: [], white: null, black: null, rev: 2 });
    expect(tb?.mid).not.toBe(p1?.mid);
    s = normal({ ...s, ...tb });
    expect(lastMoveOf(s.moves)).toBeNull();
    expect(replay(s.moves).get("e2")?.type).toBe("p");
    expect(replay(s.moves).get("e4")).toBeUndefined();

    // New game records history, swaps colours, increments rev, and trims past by UTF-8 byte budget
    const m1 = play(s, "a", "d2", "d4")!;
    s = normal({ ...s, ...m1 });
    expect(lastMoveOf(s.moves)).toEqual({ from: "d2", to: "d4" });
    const ng = newGame(s, 12345);
    expect(ng.moves).toEqual([]);
    expect(ng.white).toBe("b");
    expect(ng.black).toBe("a");
    expect(ng.rev).toBe(4);
    expect(typeof ng.mid).toBe("string");
    expect(ng.past?.length).toBe(1);

    // Byte-bounded past trimming keeps state well under 64 KiB even after many long games
    const bigPast = Array.from({ length: 35 }, (_, i) => ({
      moves: Array.from({ length: 260 }, () => "Nf3"),
      result: "½-½",
      white: "a" as const,
      black: "b" as const,
      at: 1000 + i,
    }));
    const trimmed = newGame(normal({ moves: ["e4"], white: "a", black: "b", past: bigPast, rev: 50, mid: "prev" }), 99999);
    expect(new TextEncoder().encode(JSON.stringify(trimmed.past)).byteLength).toBeLessThanOrEqual(46_000);
    expect(trimmed.past!.length).toBeLessThan(bigPast.length + 1);
  });
});

describe("sky formatter and contrast caches", () => {
  test("hourIn caches formatters per zone and falls back gracefully on invalid zones", () => {
    const t = Date.UTC(2026, 5, 1, 12, 0, 0);
    const utc = hourIn(t, "UTC");
    const utc2 = hourIn(t, "UTC");
    expect(utc).toEqual({ hour: 12, clock: "12:00 pm" });
    expect(utc2).toEqual(utc);

    const perth = hourIn(t, "Australia/Perth");
    expect(perth).toEqual({ hour: 20, clock: "8:00 pm" });

    // Invalid time zone falls back to local system zone without throwing
    const fallback = hourIn(t, "Not/A_Real_Zone");
    expect(Number.isFinite(fallback.hour)).toBe(true);
    expect(fallback.clock).toMatch(/^\d{1,2}:\d{2} (am|pm)$/);
  });

  test("inkOn returns consistent cached contrast choice", () => {
    expect(inkOn("#ffe500")).toBe("#14121c");
    expect(inkOn("#ffe500")).toBe("#14121c");
    expect(inkOn("#1b1a6b")).toBe("#ffffff");
    expect(inkOn("invalid")).toBe("#14121c");
  });
});

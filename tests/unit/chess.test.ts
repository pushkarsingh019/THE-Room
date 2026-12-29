import { describe, expect, test } from "bun:test";
import { normal, play, whoIsWhere } from "../../src/activities/chess/game";
import { onHead, piece } from "../../src/activities/chess/pieces";

describe("which piece is which", () => {
  test("a piece stays itself wherever it goes, and one that is taken is gone", () => {
    const who = whoIsWhere(["e4", "d5", "exd5", "Qxd5"]);
    expect(who.get("d5")).toBe("d8");
    expect(who.has("e4")).toBe(false);
    expect(who.has("d8")).toBe(false);
    expect([...who.values()].includes("e2")).toBe(false);
    expect(who.size).toBe(30);
  });

  test("castling moves the rook too, on either side", () => {
    const short = whoIsWhere(["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5", "O-O"]);
    expect([short.get("g1"), short.get("f1"), short.has("h1"), short.has("e1")]).toEqual(["e1", "h1", false, false]);
    const long = whoIsWhere(["d4", "d5", "Nc3", "Nc6", "Bf4", "Bf5", "Qd2", "Qd7", "O-O-O", "O-O-O"]);
    expect([long.get("c1"), long.get("d1"), long.get("c8"), long.get("d8")]).toEqual(["e1", "a1", "e8", "a8"]);
    expect(long.size).toBe(32);
  });

  test("a pawn taken in passing leaves the square beside", () => {
    const who = whoIsWhere(["e4", "a6", "e5", "d5", "exd6"]);
    expect(who.get("d6")).toBe("e2");
    expect(who.has("d5")).toBe(false);
    expect(who.size).toBe(31);
  });

  test("a move made here is followed without playing the game again, and the same way", () => {
    const s = normal({ moves: ["e4"], white: "a", black: "b" });
    const made = play(s, "b", "g8", "f6")!;
    const quick = [...whoIsWhere(made.moves!)].sort();
    whoIsWhere([]); // forget it
    expect([...whoIsWhere(made.moves!)].sort()).toEqual(quick);
    expect(whoIsWhere(made.moves!).get("f6")).toBe("g8");
    // and a move that is not allowed changes nothing
    expect(play(normal({ ...s, ...made }), "a", "e4", "e6")).toBeNull();
    expect(whoIsWhere(made.moves!).get("e4")).toBe("e2");
  });
});

describe("the pieces on the board", () => {
  test("a finger on a head means that piece, and never in the middle of the square behind it", () => {
    for (const type of ["p", "r", "n", "b", "q", "k", undefined]) expect(onHead(type, 0, 0.42)).toBe(false);
    for (const type of ["r", "n", "b", "q", "k"]) {
      expect(onHead(type, 0, 0.1)).toBe(true);
      expect(onHead(type, 0.45, 0.1)).toBe(false);
    }
    expect(onHead("p", 0, 0.02)).toBe(false); // a pawn keeps to its own square
  });

  test("a piece looks the same every time it is drawn on the same square", () => {
    expect(piece("p", "w", "e2", "e4")).toBe(piece("p", "w", "e2", "e4"));
    expect(piece("p", "w", "e2", "e4")).not.toBe(piece("p", "w", "e2", "e5"));
    // one that a pawn has become is a picture that exists
    for (const t of ["q", "r", "b", "n"]) expect(piece(t, "b", "h7", "h1")).toMatch(/--at:\d+;/);
  });
});

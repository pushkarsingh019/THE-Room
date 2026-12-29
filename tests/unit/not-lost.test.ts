// What somebody did while the line was bad is still there when it is good again, and nothing is said that is not so.
import { afterEach, describe, expect, test } from "bun:test";
import { LIMITS } from "../../src/shared/doc";
import { twoPeople, until, type Two } from "./two-people";

let two: Two;
afterEach(() => two?.stop());

describe("a long letter", () => {
  test("goes up whole, in as many notes as it takes, each ending where a paragraph does", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const paragraph = (i: number) => `${i}. ${"we walked along the river and talked. ".repeat(24)}`.trim();
    const letter = Array.from({ length: 11 }, (_, i) => paragraph(i + 1)).join("\r\n\r\n") + "\r\n\r\nTHE END, love";
    const first = a.addNote(letter)!;
    const pages = await until(() => {
      const all = Object.values(b.get().doc!.objects).filter((o) => o.type === "note" && o.id !== "welcome");
      return all.length === 3 && all.sort((p, q) => q.z - p.z);
    }, "three notes");
    expect(pages[0]!.id).toBe(first); // the first page lies on top
    expect(a.get().selected).toBe(first);
    expect(pages.map((o) => o.props.text).join("\n\n")).toBe(letter.replaceAll("\r\n", "\n"));
    for (const o of pages) expect(o.props.text.length).toBeLessThanOrEqual(4000);
    expect(pages[1]!.props.text).toStartWith("5. ");
  });

  test("comes down again in one step, and never goes up in part", async () => {
    two = await twoPeople();
    const { a, b, room } = two;
    const up = (p = a) => Object.values(p.get().doc!.objects).filter((o) => o.type === "note" && o.id !== "welcome" && !o.boxed).length;
    const letter = "we walked along the river. ".repeat(400);
    a.addNote(letter);
    await until(() => up(b) === 3, "three notes");
    a.undo();
    expect(up()).toBe(0);
    // there is room for two more things, and the letter needs three
    const o = room.doc!.objects.welcome!;
    a.change(Array.from({ length: LIMITS.objects - 2 - Object.keys(a.get().doc!.objects).length }, (_, i) => ({ op: "put", obj: { ...o, id: `filler${i}` } })));
    const was = up();
    expect(a.addNote(letter)).toBeNull();
    expect(up()).toBe(was);
    expect(a.get().toast!.text).toBe("The room is full.");
  });

  test("but a whole file pasted by accident does not cover the wall", async () => {
    two = await twoPeople();
    const { a } = two;
    const before = a.get().doc;
    expect(a.addNote("2026-12-21 03:14:15 all is well\n".repeat(20000))).toBeNull();
    expect(a.get().doc).toBe(before);
    expect(a.get().toast!.text).toBe("That is too long for the wall.");
  });

  test("is cut between words if it has no lines, and never in the middle of an emoji", async () => {
    two = await twoPeople();
    const { inPieces } = two.a;
    const words = Array.from({ length: 900 }, (_, i) => `word${i + 1}`).join(" ");
    expect(inPieces(words).join(" ")).toBe(words);
    expect(inPieces("😀".repeat(3000)).join("")).toBe("😀".repeat(3000));
    expect(inPieces("a" + "😀".repeat(3000)).every((p) => !/[\ud800-\udbff]$/.test(p))).toBe(true);
    expect(inPieces("short")).toEqual(["short"]);
  });
});

describe("typed words", () => {
  test("sent into a line that was already dead go back into the typing bar", async () => {
    two = await twoPeople({}, { fast: 10 });
    const { a, b } = two;
    a.line.goDead(); // nobody has noticed yet
    a.say("i love you, talk tomorrow");
    a.say("sleep well");
    expect(a.get().unsaid).toBe("");
    await Bun.sleep(1000); // it has asked whether anyone is there,
    a.clockOff.ms = 8000; // and heard nothing for eight seconds
    await until(() => a.get().phase === "away", "the line is noticed to be dead");
    expect(a.get().unsaid).toBe("i love you, talk tomorrow sleep well");
    expect(b.get().bubbles).toEqual([]);
  });

  test("that did get through are not given back when the line drops later", async () => {
    two = await twoPeople();
    const { a, b } = two;
    a.say("goodnight");
    await until(() => a.get().bubbles.length && b.get().bubbles.length, "both see it");
    a.line.cut();
    await until(() => a.get().phase === "away", "away");
    expect(a.get().unsaid).toBe("");
  });

  test("are not thrown away among the pointer moves that a stalled line lets go all at once", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const sock = a.line.anyOpen()!;
    for (let i = 0; i < 400; i++) sock.send(JSON.stringify({ t: "presence", p: { cursor: { x: i, y: 1 } } }));
    a.say("are you there");
    a.addNote("from the stall");
    await until(() => b.get().bubbles.some((x) => x.text === "are you there"), "the words");
    await until(() => Object.values(b.get().doc!.objects).some((o) => o.props.text === "from the stall"), "the note");
  });

  test("still there after a minute without an answer come back as well, though the line seems fine", async () => {
    two = await twoPeople({}, { fast: 200 });
    const { a, b } = two;
    for (let i = 0; i < 300; i++) a.line.anyOpen()!.send("{}"); // more than the room listens to in one second
    a.say("lost in the crowd");
    await until(() => a.get().unsaid === "lost in the crowd", "back in the typing bar");
    expect(b.get().bubbles).toEqual([]);
  });

  test("more of them than fit in one are said one after the other", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const long = Array.from({ length: 160 }, (_, i) => `word${i}`).join(" ");
    a.say(long);
    await until(() => b.get().bubbles.length === 3, "all of it");
    expect(b.get().bubbles.map((x) => x.text).join(" ")).toBe(long);
    expect(b.get().bubbles.every((x) => x.text.length <= 500)).toBe(true);
  });
});

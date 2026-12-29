// Two people writing in the same note, at the same time or while one of them is out of reach.
import { describe, expect, test } from "bun:test";
import { applyOp, createRoom, LIMITS, projectOps, type Op } from "../../src/shared/doc";
import { bothWrote, canJoin, caretAfter, editsBetween, joinedBase } from "../../src/shared/words";
import { Hands, luck, twoPeople, until, type Page, type Two } from "./two-people";

const both = (base: string, a: string, b: string) => bothWrote(base, a, b, true).text;
const pick = <T>(rnd: () => number, list: T[]): T => list[Math.floor(rnd() * list.length)]!;

describe("putting two people's words together", () => {
  test("both wrote at the end of a list", () => {
    expect(both("shopping:", "shopping: apples", "shopping: MILK")).toBe("shopping: apples MILK");
  });

  test("it makes no difference who got there first", () => {
    for (const [base, a, b] of [
      ["shopping:", "shopping: apples", "shopping: MILK"],
      ["one two three", "one three", "one two THREE"],
      ["a b c", "x b c", "a b y"],
    ] as const) {
      expect(bothWrote(base, a, b, true).text).toBe(bothWrote(base, b, a, false).text);
    }
  });

  test("one wrote at the top while the other changed two things further down", () => {
    expect(both("milk\neggs\nbread\ntea", "oat milk\neggs\nbread\ntea", "milk\nsix eggs\nbread\ngreen tea")).toBe("oat milk\nsix eggs\nbread\ngreen tea");
  });

  test("one took words out while the other added some next to them", () => {
    expect(both("eggs milk bread", "eggs bread", "eggs milk bread jam")).toBe("eggs bread jam");
    expect(both("eggs milk bread", "", "eggs milk bread jam")).toBe(" jam");
  });

  test("one put another word in its place while the other took it out: the new word stays whole", () => {
    expect(both("we need bananas today", "we need today", "we need cherries today")).toBe("we need cherries today");
    expect(both("we need bananas", "we need", "we need cherries")).toBe("we need cherries");
  });

  test("words put in at the same place stay two words", () => {
    expect(both("list:\n", "list:\napples", "list:\nMILK")).toBe("list:\napples MILK");
    expect(both("we need bananas today", "we need cherries today", "we need mangos today")).toBe("we need cherries mangos today");
  });

  test("a word put in between two others is that word, not parts of its neighbours", () => {
    expect(editsBetween("one three", "one two three")).toEqual([{ from: 4, to: 4, text: "two " }]);
    expect(both("one three", "one threes", "one two three")).toBe("one two threes");
    expect(bothWrote("one three", "one t!hree", "one two three", false).text).toBe("one two t!hree");
  });

  test("somebody halfway through a word finishes it before the other's next word", () => {
    expect(bothWrote("list: BRE", "list: BRE apples", "list: BREAD", true).text).toBe("list: BREAD apples");
  });

  test("an emoji is never cut in half", () => {
    expect(both("a 😀 b", "a 😀😁 b", "a 😂 b")).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/);
    expect(both("😀", "😀😁", "😀😂")).toBe("😀😁 😂");
  });

  test("whatever the two of them did, nothing either put in is lost", () => {
    const rnd = luck(4);
    for (let round = 0; round < 3000; round++) {
      const base = Array.from({ length: Math.floor(rnd() * 12) }, () => pick(rnd, ["milk", "eggs", "a", "the", "bread", "\n", "é", "we need"])).join(pick(rnd, [" ", "", "\n"]));
      let next = 0x4e00;
      const put: string[][] = [];
      const edit = () => {
        let text = base;
        for (let n = 1 + Math.floor(rnd() * 3); n > 0; n--) {
          const at = Math.floor(rnd() * (text.length + 1));
          const word = Array.from({ length: Math.floor(rnd() * 5) }, () => String.fromCharCode(next++));
          put.push(word);
          text = text.slice(0, at) + word.join("") + text.slice(at + (rnd() < 0.4 ? Math.floor(rnd() * 6) : 0));
        }
        // what they themselves took out again does not count
        for (const w of put) for (const c of w) if (!text.includes(c) && c.charCodeAt(0) >= first) w.splice(w.indexOf(c), 1);
        first = next;
        return text;
      };
      let first = next;
      const a = edit();
      const b = edit();
      const got = both(base, a, b);
      for (const c of put.flat()) if ((a + b).includes(c)) expect(got).toContain(c);
      expect(bothWrote(base, b, a, false).text).toBe(got);
    }
  });

  test("a very long note that both rewrote is still put together quickly", () => {
    const words = (seed: number) => {
      const rnd = luck(seed);
      return Array.from({ length: 2000 }, () => Math.floor(rnd() * 1e6).toString(36)).join(" ").slice(0, LIMITS.noteTextMost);
    };
    const start = performance.now();
    both(words(1), words(2), words(3));
    expect(performance.now() - start).toBeLessThan(400);
  });
});

describe("the cursor", () => {
  test("stays by the same words when something changes before it, and after it", () => {
    expect(caretAfter("one two", "zero one two", 3)).toBe(8);
    expect(caretAfter("one two", "one two three", 3)).toBe(3);
    expect(caretAfter("one two", "one two three", 7)).toBe(7);
    expect(caretAfter("one two three", "one three", 6)).toBe(4);
  });

  test("stays behind what I just typed, even when we both began with the same letter", () => {
    // I am the second of the two: the other's " apples" lands in front of my " "
    expect(bothWrote("list:", "list: ", "list: apples", false, 6)).toEqual({ text: "list: apples ", caret: 13 });
    // and the first: it lands behind
    expect(bothWrote("list:", "list: ", "list: MILK", true, 6)).toEqual({ text: "list:  MILK", caret: 6 });
  });
});

describe("changing the words of a note", () => {
  const room = () => {
    const d = createRoom("Home", { a: "Ana", b: "Ben" }, 1000);
    return applyOp(d, { op: "patch", id: "welcome", props: { text: "plans for june:" } }, "a", 1).doc;
  };
  const says = (text: string, baseText?: string, more: object = {}): Op => ({ op: "patch", id: "welcome", props: { text }, ...(baseText === undefined ? {} : { baseText }), ...more });

  test("a change written on top of older words is put in, not over", () => {
    const now = applyOp(room(), says("plans for june: a cabin by the lake", "plans for june:"), "b", 2).doc;
    const later = applyOp(now, says("plans for june: book the train", "plans for june:"), "a", 3);
    expect(later.ok).toBe(true);
    expect(later.doc.objects.welcome!.props.text).toBe("plans for june: book the train a cabin by the lake");
    expect(later.doc.objects.welcome!.props).not.toHaveProperty("baseText"); // only the words are kept
  });

  test("without saying what it was written on top of, a change replaces the words, as it always has", () => {
    const now = applyOp(room(), says("one"), "b", 2).doc;
    expect(applyOp(now, says("two"), "a", 3).doc.objects.welcome!.props.text).toBe("two");
  });

  test("nonsense is refused", () => {
    expect(applyOp(room(), { ...says("x"), baseText: 5 } as any, "a", 2).ok).toBe(false);
  });

  test("two people filling one note together do not lose the end of it", () => {
    const start = applyOp(room(), says("x".repeat(3990)), "a", 2).doc;
    const base = start.objects.welcome!.props.text;
    const one = applyOp(start, says(base + " apples", base), "a", 3).doc;
    const two = applyOp(one, says(base + " MILK", base), "b", 4).doc;
    expect(two.objects.welcome!.props.text).toBe(base + " apples MILK");
  });

  test("two changes are sent as one only if nothing came in between, and moving the note does not lose what they started from", () => {
    const [one, two] = [says("ab", "a"), says("abc", "ab")] as any[];
    expect(canJoin(one, two)).toBe(true);
    expect(joinedBase(one, two)).toEqual({ baseText: "a" });
    expect(canJoin(one, says("ab MILK c", "ab MILK") as any)).toBe(false);
    const moved = { op: "patch", id: "welcome", set: { x: 1 } } as any;
    // a word taken out and another put in somewhere else are told as two, unless a great many are waiting
    const elsewhere = [says("one three", "one two three"), says("one three four", "one three")] as any[];
    expect(canJoin(elsewhere[0], elsewhere[1])).toBe(false);
    expect(canJoin(elsewhere[0], elsewhere[1], true)).toBe(true);
    expect(joinedBase(one, moved)).toEqual({ baseText: "a" });
    expect(joinedBase(moved, two)).toEqual({ baseText: "ab" });
    expect(joinedBase(one, says("all new") as any)).toEqual({});
  });

  test("many changes at once come to the same as one by one", () => {
    const now = applyOp(room(), says("plans for june: MILK", "plans for june:"), "b", 2).doc;
    const ops = [says("plans for june: a", "plans for june:"), { op: "patch", id: "welcome", set: { x: 9 } } as Op, says("plans for june: ab", "plans for june: a")];
    let one = now;
    for (const op of ops) one = applyOp(one, op, "a", 3).doc;
    expect(projectOps(now, ops, "a", 3)).toEqual(one);
    expect(one.objects.welcome!.props.text).toBe("plans for june: ab MILK");
  });
});

/** Everyone has heard everything, and it is the same everywhere. */
async function settled(two: Two, id: string) {
  const text = () => [two.a.get().doc!, two.b.get().doc!, two.room.doc!].map((d) => d.objects[id]?.props.text);
  const waiting = (p: Page) => [...p.storage.keys()].some((k) => k.startsWith("room-op:"));
  await until(() => two.a.get().phase === "in" && two.b.get().phase === "in" && !waiting(two.a) && !waiting(two.b) && new Set(text()).size === 1, "both screens and the room agree", 9000).catch((e) => {
    throw new Error(`${e.message}: ${JSON.stringify(text())}`);
  });
  await Bun.sleep(20);
  expect(new Set(text()).size).toBe(1);
  return text()[0] as string;
}

describe("two real devices", () => {
  const start = async (text: string, delay = 40) => {
    const two = await twoPeople({}, { fast: 4 });
    two.a.line.delay = two.b.line.delay = delay;
    const id = two.a.addNote(text)!;
    await until(() => two.b.get().doc!.objects[id], "the note is there for both");
    return { two, id, a: new Hands(two.a, id), b: new Hands(two.b, id) };
  };

  test("a shared list, written by both at once: every word is there", async () => {
    const { two, id, a, b } = await start("list:");
    await Promise.all([a.type(" apples bananas cherries dates", () => 11), b.type(" MILK EGGS BREAD BUTTER", () => 14)]);
    const text = await settled(two, id);
    expect(text.split(" ").sort()).toEqual("list: apples bananas cherries dates MILK EGGS BREAD BUTTER".split(" ").sort());
    expect([a.value, b.value]).toEqual([text, text]);
    // each of them is still at the end of their own words
    expect(text.slice(0, a.selectionStart)).toEndWith("dates");
    expect(text.slice(0, b.selectionStart)).toEndWith("BUTTER");
    await two.stop();
  });

  test("words written while out of reach join what the other wrote meanwhile", async () => {
    const { two, id, a, b } = await start("plans for june:", 0);
    two.a.line.cut();
    await until(() => two.a.get().phase === "away", "Ana's line is down");
    await a.type(" book the train", () => 1);
    await b.type(" i found us a cabin by the lake", () => 1);
    two.a.line.mend();
    expect(await settled(two, id)).toBe("plans for june: book the train i found us a cabin by the lake");
    await two.stop();
  });

  test("a long evening of writing here and there with no connection is all kept, and does not fill the device", async () => {
    const { two, id, a, b } = await start("top \n" + "漢字仮名交文 ".repeat(350) + "\nend", 0);
    two.a.line.cut();
    await until(() => two.a.get().phase === "away", "Ana's line is down");
    b.press(" BEN");
    for (let i = 0; i < 160; i++) {
      a.caret(i % 2 ? "top ".length : a.value.lastIndexOf("\nend"));
      a.press(`w${i}. `);
      if (i % 4 === 0) await Bun.sleep(12); // (so that some of it is put away in between)
    }
    await Bun.sleep(30);
    const kept = [...two.a.storage].filter(([k]) => k.startsWith("room-op:")).reduce((n, [, v]) => n + v.length, 0);
    expect(kept).toBeLessThan(500_000);
    two.a.line.mend();
    const text = await settled(two, id);
    for (let i = 0; i < 160; i++) expect(text.split(`w${i}. `).length).toBe(2);
    expect(text).toContain("BEN");
    expect(a.value).toBe(text);
    await two.stop();
  });

  test("two tabs of one browser in the same note, one of them closed in the middle of a word", async () => {
    const { two, id, a, b } = await start("list:", 25);
    const tab = await two.page("a", { storage: two.a.storage });
    tab.line.delay = 25;
    const c = new Hands(tab, id);
    await Promise.all([a.type(" apples pears", () => 7), c.type(" 11111 222", () => 9), b.type(" MILK EGGS", () => 8)]);
    tab.fire("window", "pagehide");
    tab.leave(); // what it had not sent yet is still on this device
    await a.type(" plums", () => 5);
    const again = await two.page("a", { storage: two.a.storage });
    await until(() => ["apples", "pears", "plums", "11111", "222", "MILK", "EGGS"].every((w) => two.room.doc!.objects[id]!.props.text.split(w).length === 2), "every word, once");
    const text = await settled(two, id);
    await until(() => again.get().doc!.objects[id]!.props.text === text, "also in the new tab");
    await two.stop();
  });

  test("the cursor stays put in the middle of the note while the other writes above it", async () => {
    const { two, id, a, b } = await start("first\nsecond\nthird", 0);
    a.caret("first\nsecond".length);
    b.caret(0);
    await b.type("zero\n", () => 1);
    await until(() => a.value.startsWith("zero\n"), "Ben's line on Ana's screen");
    expect(a.value.slice(0, a.selectionStart)).toBe("zero\nfirst\nsecond");
    a.press("!");
    expect(await settled(two, id)).toBe("zero\nfirst\nsecond!\nthird");
    await two.stop();
  });

  test("undo takes back only my own words, wherever they are by now, and redo brings them back", async () => {
    const { two, id, a, b } = await start("list:", 5);
    await a.type(" apples", () => 1);
    await settled(two, id);
    b.caret(0);
    await b.type("our ", () => 1);
    b.caret(b.value.length);
    await b.type(" MILK", () => 1);
    await settled(two, id);
    a.pen.undo();
    expect(await settled(two, id)).toBe("our list: MILK");
    expect(a.value.slice(0, a.selectionStart)).toMatch(/^our list: ?$/);
    a.pen.redo();
    expect(await settled(two, id)).toBe("our list: apples MILK");
    b.pen.undo();
    b.pen.undo();
    expect(await settled(two, id)).toMatch(/^list: apples ?$/);
    await two.stop();
  });

  test("words typed one straight after the other in two places are undone one place at a time", async () => {
    const { two, id, a } = await start("films", 0);
    await a.type(" for sunday", () => 1);
    a.caret(0);
    await a.type("our ", () => 1);
    a.pen.undo();
    expect(a.value).toBe("films for sunday");
    a.pen.undo();
    expect(await settled(two, id)).toBe("films");
    await two.stop();
  });

  // Ben takes his words back while Ana, who has just seen them, writes up against them and takes something back herself.
  // Told as one change, hers read as if she had written his words anew, and they came back.
  test("words that one of them took back do not come back with what the other wrote next to them", async () => {
    const { two, id, a, b } = await start("we like", 0);
    b.caret(3);
    await b.type("OLD", () => 1);
    await settled(two, id);
    a.caret(a.value.indexOf("like"));
    await a.type("mine", () => 1);
    await settled(two, id);
    expect(a.value).toBe("we OLDminelike");
    two.a.line.delay = two.b.line.delay = 60;
    b.pen.undo();
    a.pen.undo();
    a.caret(3);
    a.press("new");
    expect(await settled(two, id)).toBe("we newlike");
    await two.stop();
  });

  test("a letter that takes several keys is not disturbed by what the other writes", async () => {
    const { two, id, a, b } = await start("list:", 0);
    a.pen.compose(true);
    a.press(" ´");
    b.caret(0);
    await b.type("our ", () => 1);
    await until(() => two.a.get().doc!.objects[id]!.props.text.startsWith("our "), "Ben's words have reached Ana");
    expect(a.value).toBe("list: ´"); // the box is left alone
    a.setSelectionRange(a.value.length - 1, a.value.length);
    a.press("é");
    a.pen.compose(false);
    expect(a.value).toBe("our list: é");
    expect(await settled(two, id)).toBe("our list: é");
    await two.stop();
  });

  test("words that arrived just before the line dropped are not shown twice when it is back", async () => {
    const { two, id, a } = await start("list:", 0);
    two.a.line.delay = 30;
    a.press(" apples");
    await until(() => two.room.doc!.objects[id]!.props.text === "list: apples", "it is in the room");
    two.a.line.cut(); // before the room could say so
    const seen = new Set<string>();
    two.a.subscribe(() => seen.add(two.a.get().doc!.objects[id]!.props.text));
    two.a.line.mend();
    expect(await settled(two, id)).toMatch(/^list: apples ?$/);
    expect([...seen]).toEqual(["list: apples"]);
    await two.stop();
  });

  test("one of them on two devices in the same note, and the other person too", async () => {
    const { two, id, a, b } = await start("list:", 25);
    const phone = await two.page("a");
    phone.line.delay = 15;
    const c = new Hands(phone, id);
    await Promise.all([a.type(" apples bananas", () => 13), b.type(" MILK EGGS", () => 17), c.type(" 11111 22222", () => 11)]);
    const text = await settled(two, id);
    await until(() => c.value === text, "the phone has it as well");
    for (const word of ["apples", "bananas", "MILK", "EGGS", "11111", "22222"]) expect(text).toContain(word);
    expect([a.value, b.value]).toEqual([text, text]);
    await two.stop();
  });

  test("everybody is told how the note reads now, so a page from before this could be done gets it right too", async () => {
    const { two, id, a, b } = await start("list:", 0);
    const told: any[] = [];
    const old = new WebSocket(`${two.base.replace("http", "ws")}/ws`, { headers: { cookie: `room=${two.room.members!.b.key}`, origin: two.base } } as any);
    old.onmessage = (e) => told.push(...(JSON.parse(String(e.data)).ops ?? []));
    await until(() => old.readyState === 1 && Object.keys(two.a.get().peers).length === 2, "the old page is in");
    two.a.line.delay = two.b.line.delay = 30; // so that they write without having seen each other's words
    a.press(" apples");
    b.press(" MILK");
    const text = await settled(two, id);
    expect(text).toBe("list: apples MILK");
    expect(told.at(-1).props.text).toBe(text);
    expect(told.some((op) => "baseText" in op)).toBe(false);
    old.close();
    await two.stop();
  });

  test("a full note says so, and keeps its end", async () => {
    const { two, id, a } = await start("start " + "x".repeat(LIMITS.noteText - 11) + " end", 0);
    a.caret(5);
    a.press("abc");
    expect(a.value).toBe("starta " + "x".repeat(LIMITS.noteText - 11) + " end");
    expect(a.selectionStart).toBe(6);
    expect(two.a.get().toast?.text).toBe("This note is full.");
    a.backspace();
    expect(await settled(two, id)).toEndWith(" end");
    await two.stop();
  });

  // Every letter anyone types is one of a kind, so none can go missing, come back or be doubled without being noticed.
  const evening = async (seed: number) => {
    const rnd = luck(seed);
    const { two, id, a, b } = await start("MOVIES we like\nand SONGS too", 0);
    two.a.line.luck = two.b.line.luck = rnd;
    two.a.line.delay = rnd() * 60;
    two.b.line.delay = rnd() * 60;
    const present = new Set<string>();
    const typed: string[][] = [];
    let next = 0x4e00;
    const person = async (h: Hands) => {
      const mine = new Set<string>();
      /** Do something, and note which letters it put in or took out on this person's own screen. */
      const act = (fn: () => void) => {
        const before = new Set(h.value);
        fn();
        const after = new Set(h.value);
        for (const c of after) if (!before.has(c) && mine.has(c)) present.add(c);
        for (const c of before) if (!after.has(c)) present.delete(c);
      };
      for (let n = 0; n < 9; n++) {
        const what = rnd();
        if (what < 0.62) {
          // a new word: at the end, or in front of some other word
          const places = [h.value.length, ...[...h.value.matchAll(/(?<=\s)\S/g)].map((m) => m.index)];
          h.caret(pick(rnd, places));
          const atEnd = h.selectionStart === h.value.length;
          const word = Array.from({ length: 3 + Math.floor(rnd() * 4) }, () => String.fromCharCode(next++));
          word.forEach((c) => mine.add(c));
          typed.push(word);
          for (const c of atEnd ? [" ", ...word] : [...word, " "]) {
            act(() => h.press(c));
            await Bun.sleep(rnd() * 14);
          }
        } else if (what < 0.75) {
          // rub out some letters of my own
          for (let k = Math.floor(rnd() * 3); k >= 0 && mine.has(h.value[h.selectionStart - 1] ?? ""); k--) act(() => h.backspace());
        } else if (what < 0.87) act(() => h.pen.undo());
        else if (what < 0.92) act(() => h.pen.redo());
        else {
          // the line goes for a while, with or without a word
          const line = h.page.line;
          rnd() < 0.5 ? line.cut() : line.goDead();
          setTimeout(() => line.mend(), 30 + rnd() * 200);
        }
        await Bun.sleep(rnd() * 40);
      }
    };
    await Promise.all([person(a), person(b)]);
    two.a.line.mend();
    two.b.line.mend();
    const text = await settled(two, id);
    const letters = [...text].filter((c) => c >= "\u4e00" && c <= "\u9fff");
    const note = `seed ${seed}: ${JSON.stringify(text)}`;
    expect(`${note} ${[...present].filter((c) => !letters.includes(c)).length} lost`).toBe(`${note} 0 lost`);
    expect(`${note} ${letters.filter((c) => !present.has(c)).length} back from the dead`).toBe(`${note} 0 back from the dead`);
    expect(`${note} ${letters.length - new Set(letters).size} doubled`).toBe(`${note} 0 doubled`);
    const inOrder = typed.every((word) => {
      const at = word.filter((c) => present.has(c)).map((c) => text.indexOf(c));
      return at.every((p, i) => !i || p > at[i - 1]!);
    });
    for (const w of ["MOVIES", "we", "like", "and", "SONGS", "too"]) expect(text).toContain(w);
    expect([a.value, b.value]).toEqual([text, text]);
    await two.stop();
    return inOrder;
  };
  const SEEDS = Number(process.env.SEEDS ?? 24);
  test(`${SEEDS} random evenings of writing together, with slow lines, dropped lines and undo`, async () => {
    const from = Number(process.env.SEED ?? 1);
    let split = 0;
    for (let s = from; s < from + SEEDS; s += 8) {
      const inOrder = await Promise.all(Array.from({ length: Math.min(8, from + SEEDS - s) }, (_, i) => evening(s + i)));
      split += inOrder.filter((ok) => !ok).length;
    }
    // Now and then (it takes thousands of evenings) a word that was half typed when the line dropped ends up in two pieces.
    expect(split).toBeLessThanOrEqual(1);
  }, 60000);
});

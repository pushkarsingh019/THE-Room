// A page two people write on: whatever either of them does, and whenever it arrives, nothing written is lost.
import { describe, expect, test } from "bun:test";
import { TextSelection, type Command } from "prosemirror-state";
import * as Y from "yjs";
import { KEYS, shorthand, slanted, strong, tickOff, turnInto } from "../../src/activities/page/edit";
import { fold, FULL, Keeper, missing, pack, PIECE, pieceKey, sizeOf } from "../../src/activities/page/keep";
import { leavesAlone, Page, posOf, read } from "../../src/activities/page/text";
import { Safe } from "../../src/activities/page/safe";
import { splitOpsForWire } from "../../src/client/outbox";
import { applyOp, createRoom, projectOps, type Doc, type Op, type UserId } from "../../src/shared/doc";

type State = Record<string, any>;
const ID = "page1";

/** Numbers that look random and are the same every time. */
function dice(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
}

/** The room's side: it takes one message at a time, as the real one does, and tells everyone. */
class Room {
  doc: Doc = applyOp(
    createRoom("r", { a: "Ana", b: "Ben" }, 1),
    { op: "put", obj: { id: ID, type: "activity", v: 1, x: 0, y: 0, w: 460, h: 620, rot: 0, z: 1, by: "a", at: 1, boxed: null, props: { activity: "page", state: {} } } },
    "a",
    1,
  ).doc;
  devices: Device[] = [];
  /** Yjs settles who comes first by a number it makes up for each device; made up here, a test runs the same way every time. */
  newNumber = dice(7);
  get state(): State {
    return this.doc.objects[ID]!.props.state;
  }
  hear(from: Device, ops: Op[]) {
    const kept: Op[] = [];
    for (const op of ops) {
      const res = applyOp(this.doc, op, from.me, 2);
      if (res.ok) kept.push(op);
      this.doc = res.doc;
    }
    for (const d of this.devices) d.inbox.push({ ops: kept, by: from.me, mine: d === from });
  }
  /** The page as somebody who walks in now would find it. */
  fresh(): Y.Doc {
    const doc = new Y.Doc();
    new Keeper({ me: "a", state: this.state, set() {} }, doc).take(this.state);
    return doc;
  }
}

/** One person's device: the real outbox, the real rules, the real page; only the wire and the screen are made up. */
class Device {
  inbox: { ops: Op[]; by: UserId; mine: boolean }[] = [];
  queue: Op[][] = [];
  sent = false;
  /** a word is being put together, and what is new has to wait */
  busy = false;
  base: Doc;
  page: Page;
  keeper: Keeper;
  link: { me: UserId; state: State; set(patch: State): void };

  constructor(
    readonly room: Room,
    readonly me: UserId,
    queue: Op[][] = [],
    make: typeof Keeper = Keeper,
  ) {
    this.base = room.doc;
    this.queue = queue;
    this.link = {
      me,
      state: this.project(),
      set: (patch) => {
        const last = this.queue.length > (this.sent ? 1 : 0) ? this.queue.pop()! : [];
        this.queue.push(...splitOpsForWire([...last, { op: "patch", id: ID, state: patch }]));
        this.link.state = this.project();
        this.hear();
      },
    };
    const doc = new Y.Doc();
    doc.clientID = Math.floor(room.newNumber() * 2 ** 31);
    this.keeper = new make(this.link, doc);
    this.keeper.take(this.link.state);
    this.page = new Page(doc.getText("page"));
    room.devices.push(this);
  }
  project(): State {
    return projectOps(this.base, this.queue.flat(), this.me, 2).objects[ID]!.props.state;
  }
  /** One message goes out (the next only when this one has been answered). */
  post() {
    if (this.sent || !this.queue.length) return;
    this.sent = true;
    this.room.hear(this, this.queue[0]!);
  }
  /** One message comes in. */
  open() {
    const m = this.inbox.shift();
    if (!m) return;
    if (m.mine) {
      this.queue.shift();
      this.sent = false;
    }
    for (const op of m.ops) this.base = applyOp(this.base, op, m.by, 2).doc;
    this.link.state = this.project();
    this.hear();
  }
  hear() {
    if (!this.busy) this.keeper.take(this.link.state);
  }
  /** The page is closed and opened again: only the room and what was waiting to be sent are left. */
  again(make: typeof Keeper): Device {
    this.keeper.send();
    // (an answer that was still on its way is not needed: the room knows what it has already taken)
    const waiting = this.sent ? this.queue.slice(1) : this.queue;
    this.room.devices.splice(this.room.devices.indexOf(this), 1);
    return new Device(this.room, this.me, waiting, make);
  }
  get words() {
    return this.page.text.toString();
  }
  do(command: Command): boolean {
    return command(this.page.state, this.page.change);
  }
  type(text: string) {
    this.page.change(this.page.state.tr.insertText(text));
  }
  caret(from: number, to = from) {
    const { doc, tr } = this.page.state;
    this.page.change(tr.setSelection(TextSelection.create(doc, posOf(doc, from), posOf(doc, to))));
  }
}

const settle = (...all: Device[]) => {
  do for (const d of all) (d.keeper.send(), d.post(), d.open());
  while (all.some((d) => d.queue.length || d.inbox.length));
};
const two = () => {
  const room = new Room();
  return { room, ana: new Device(room, "a"), ben: new Device(room, "b") };
};
/** What is on a page, a line at a time, with what kind of line it is. */
const lines = (d: Device | Y.Doc) => {
  const doc = d instanceof Device ? d.page.state.doc : read(d.getText("page"));
  return doc.content.content.map((l) => `${{ heading: "# ", point: "- ", tick: l.attrs.done ? "[x] " : "[ ] " }[l.attrs.kind as string] ?? ""}${l.textContent}`);
};
const put = (d: Device, ...text: string[]) => {
  d.caret(d.page.text.length);
  for (const [i, t] of text.entries()) {
    if (i) d.do(KEYS.Enter!);
    d.type(t);
  }
  d.keeper.send();
};

// ---------------------------------------------------------------- the same page in everyone's hands

/**
 * Two people (one of them on two devices) do anything at all to one page, in any order, with messages held up, signal lost,
 * pages closed and opened, and everyone folding whenever they like. Every letter typed is a different one, so each can be
 * followed: one that nobody rubbed out must be there at the end, exactly once, for everyone.
 */
function anEvening(seed: number, steps: number, make: typeof Keeper = Keeper) {
  const roll = dice(seed);
  const upTo = (n: number) => Math.floor(roll() * n);
  const several = dice(seed + 2000); // when a letter takes several keys, and for how long
  const room = new Room();
  room.newNumber = dice(seed + 1000);
  const devices = [new Device(room, "a", [], make), new Device(room, "b", [], make), new Device(room, "b", [], make)];
  const away = [false, false, false];
  const typed = new Set<string>();
  const rubbedOut = new Set<string>();
  let next = 0x4e00;
  let folds = 0;
  const letters = (s: string) => new Set([...s].filter((c) => c >= "\u4e00"));
  const check = (d: Device) => {
    // what is on the screen is what the shared letters say, line by line and mark by mark
    if (!read(d.page.text).eq(d.page.state.doc)) throw new Error(`seed ${seed}: the screen and the letters differ\n${JSON.stringify([read(d.page.text), d.page.state.doc])}`);
  };

  for (let n = 0; n < steps; n++) {
    const which = upTo(devices.length);
    const d = devices[which]!;
    const what = roll();
    const before = letters(d.words);
    const long = d.page.text.length;
    const spot = () => upTo(d.page.text.length + 1);
    if (what < 0.3) {
      const word = String.fromCharCode(...Array.from({ length: 1 + upTo(3) }, () => next++));
      for (const c of word) typed.add(c);
      if (roll() < 0.4) d.caret(spot());
      for (const part of roll() < 0.5 ? [word] : word) d.type(part);
    } else if (what < 0.37) {
      d.caret(spot());
      d.do(KEYS.Enter!);
    } else if (what < 0.43) {
      d.caret(spot());
      if (!d.do(KEYS.Backspace!)) {
        const { tr, selection } = d.page.state; // in the middle of a line the browser does it
        if (selection.head > 1) d.page.change(tr.delete(selection.head - 1, selection.head));
      }
    } else if (what < 0.47) {
      const [x, y] = [spot(), spot()];
      if (Math.abs(x - y) < 12) (d.caret(Math.min(x, y), Math.max(x, y)), d.do(KEYS.Backspace!));
    } else if (what < 0.55) {
      const x = spot();
      d.caret(x, Math.min(long, x + upTo(14)));
      d.do([turnInto("heading"), turnInto("point"), turnInto("tick"), strong, slanted][upTo(5)]!);
    } else if (what < 0.58) {
      d.page.state.doc.forEach((_, pos) => {
        const tr = roll() < 0.3 && tickOff(d.page.state, pos);
        if (tr) d.page.change(tr);
      });
    } else if (what < 0.62) {
      (roll() < 0.7 ? d.page.undo : d.page.redo)();
    } else if (what < 0.7) {
      d.keeper.send();
    } else if (what < 0.73) {
      d.keeper.tidy();
      folds++;
    } else if (what < 0.74) {
      devices[which] = d.again(make);
    } else if (what < 0.75) {
      away[which] = !away[which];
    } else if (!away[which]) {
      if (roll() < 0.5) d.post();
      else d.open();
    }
    const now = devices[which]!;
    if (several() < 0.08) (now.busy = !now.busy), now.hear();
    check(now);
    if (what < 0.62) {
      const after = letters(now.words);
      for (const c of before) if (!after.has(c)) rubbedOut.add(c);
    }
  }

  for (const d of devices) (d.busy = false), d.hear();
  settle(...devices);
  for (const d of devices) check(d);
  const views = [...devices.map((d) => read(d.page.text)), read(room.fresh().getText("page"))];
  return {
    same: views.every((v) => v.eq(views[0]!)),
    lost: [...typed].filter((c) => !rubbedOut.has(c) && views.some((v) => v.textContent.split(c).length !== 2)),
    typed: typed.size,
    kept: letters(devices[0]!.words).size,
    folds,
    pieces: Object.keys(room.state).length,
  };
}

describe("two people on one page", () => {
  test("whatever they do, in whatever order it arrives, no letter is lost and both end up with the same page", () => {
    let [typed, kept, folds] = [0, 0, 0];
    for (let seed = 1; seed <= 150; seed++) {
      const evening = anEvening(seed, 260);
      expect({ seed, same: evening.same, lost: evening.lost }).toEqual({ seed, same: true, lost: [] });
      typed += evening.typed;
      kept += evening.kept;
      folds += evening.folds;
    }
    // it was a real evening: plenty written, plenty left, and folded many times along the way
    expect(typed).toBeGreaterThan(20_000);
    expect(kept).toBeGreaterThan(5_000);
    expect(folds).toBeGreaterThan(500);
  });

  test("the test above can tell: folding into one key that both write over does lose letters", () => {
    class Careless extends Keeper {
      override tidy() {
        const { room } = this as any;
        const patch = fold(room.state, room.me);
        if (!patch) return;
        const [name] = Object.entries(patch).find(([, v]) => v !== null)!;
        room.set({ ...patch, [name]: undefined, "u:snapshot": patch[name] });
      }
    }
    let lost = 0;
    for (let seed = 1; seed <= 20; seed++) lost += anEvening(seed, 260, Careless).lost.length;
    expect(lost).toBeGreaterThan(0);
  });

  test("a letter that arrives while the other's device is folding stays", () => {
    const { room, ana, ben } = two();
    put(ana, "shopping");
    put(ana, " list");
    settle(ana, ben);
    put(ben, " for sunday"); // on its way when…
    ana.keeper.tidy(); // …Ana's device folds what it knows of
    ana.post();
    ben.post();
    settle(ana, ben);
    expect(Object.keys(room.state).length).toBe(2); // the fold, and the piece it did not know about
    for (const d of [ana, ben, room.fresh()]) expect(lines(d)).toEqual(["shopping list for sunday"]);
    ben.keeper.tidy();
    settle(ana, ben);
    expect(Object.keys(room.state).length).toBe(1);
    expect(lines(room.fresh())).toEqual(["shopping list for sunday"]);
  });

  test("what waits for a word to be done is not folded away unread", () => {
    const { room, ana, ben } = two();
    put(ana, "soup");
    settle(ana, ben);
    ana.busy = true;
    put(ben, " for two");
    settle(ana, ben);
    put(ana, "你");
    expect(ana.words).toBe("soup你");
    ana.keeper.tidy(); // she stops to think, and her device folds what is in the room: his words too
    settle(ana, ben);
    expect(Object.keys(room.state).length).toBe(1);
    ana.busy = false;
    ana.hear();
    for (const d of [ana, ben, room.fresh()]) expect(lines(d)[0]).toMatch(/^soup(你 for two| for two你)$/);
    expect(lines(ana)).toEqual(lines(ben));
  });

  test("looking ahead says which lines would be written on, and changes nothing", () => {
    const { ana, ben } = two();
    put(ana, "soup", "cut the leeks", "and stir");
    settle(ana, ben);
    ana.busy = true;
    const touched = () => {
      const next = ana.keeper.ahead(ana.link.state)!.getText("page");
      return [0, 1, 2].filter((i) => !leavesAlone(ana.page.state.doc, i, next));
    };
    expect(ana.keeper.ahead(ana.link.state)).toBeNull();
    ben.caret(ben.page.text.length);
    ben.type(" well");
    settle(ana, ben);
    expect(touched()).toEqual([2]);
    expect(lines(ana)).toEqual(["soup", "cut the leeks", "and stir"]);
    ana.keeper.take(ana.link.state);
    expect(ana.keeper.ahead(ana.link.state)).toBeNull();
    ben.caret(4);
    ben.do(KEYS.Enter!); // a new line above the others moves them down and does nothing to them
    settle(ana, ben);
    expect(touched()).toEqual([]);
    ben.caret(9);
    ben.do(turnInto("heading"));
    settle(ana, ben);
    expect(touched()).toEqual([1]);
    ana.busy = false;
    ana.hear();
    expect(lines(ana)).toEqual(["soup", "", "# cut the leeks", "and stir well"]);
  });

  test("words written in a line, out of signal, survive the other joining that line to the one above", () => {
    const { ana, ben } = two();
    put(ana, "shopping", "milk");
    settle(ana, ben);
    ben.caret(ben.page.text.length);
    ben.type(" and everything I thought of on the train");
    ben.keeper.send();
    ana.caret(9);
    ana.do(KEYS.Backspace!);
    ana.keeper.send();
    settle(ana, ben);
    expect(lines(ana)).toEqual(["shoppingmilk and everything I thought of on the train"]);
    expect(lines(ben)).toEqual(lines(ana));
  });

  test("words written in a line survive the other making it a heading, or something to tick off", () => {
    for (const kind of ["heading", "point", "tick"] as const) {
      const { ana, ben } = two();
      put(ana, "plans", "the sea");
      settle(ana, ben);
      put(ben, " in june");
      ana.do(turnInto(kind));
      ana.keeper.send();
      settle(ana, ben);
      expect(lines(ben)).toEqual(["plans", `${{ heading: "# ", point: "- ", tick: "[ ] " }[kind]}the sea in june`]);
      expect(lines(ana)).toEqual(lines(ben));
    }
  });

  test("both beginning to type at the very same spot get two whole words, not one shuffled one", () => {
    const { ana, ben } = two();
    for (let i = 0; i < 5; i++) {
      ana.type("hello"[i]!);
      ben.type("world"[i]!);
      for (const d of [ana, ben]) d.keeper.send();
      settle(ana, ben);
    }
    expect(["helloworld", "worldhello"]).toContain(ana.words);
    expect(ben.words).toBe(ana.words);
  });

  test("undo takes back what you did, and leaves what the other wrote in the middle of it", () => {
    const { ana, ben } = two();
    put(ana, "dear ben");
    settle(ana, ben);
    ben.caret(4);
    ben.type("est");
    ben.keeper.send();
    settle(ana, ben);
    ana.page.undo();
    ana.keeper.send();
    settle(ana, ben);
    expect(ben.words).toBe("est");
    ana.page.redo();
    ana.keeper.send();
    settle(ana, ben);
    expect(ben.words).toBe("dearest ben");
    expect(ben.page.undo()).toBe(true); // his own
    expect(ben.words).toBe("dear ben");
    expect(ben.page.undo()).toBe(false); // and there is nothing else of his
  });
});

describe("how a page is kept", () => {
  test("typing goes in as small pieces, and a fold leaves one, without what was rubbed out", () => {
    const { room, ana, ben } = two();
    put(ana, "a letter");
    put(ana, " I should not have written this");
    ana.caret(8, ana.page.text.length);
    ana.do(KEYS.Backspace!);
    ana.keeper.send();
    settle(ana, ben);
    const inside = () => Object.values(room.state).map((v) => atob(v)).join("");
    expect(Object.keys(room.state).length).toBe(3);
    expect(inside()).toContain("should not");
    ana.keeper.tidy();
    settle(ana, ben);
    expect(Object.keys(room.state).length).toBe(1);
    expect(inside()).not.toContain("should not");
    expect(lines(room.fresh())).toEqual(["a letter"]);
    expect(fold(room.state, "b")).toBeNull(); // nothing more to do, so nothing is sent
  });

  test("reading a page changes nothing in the room", () => {
    const { room, ana, ben } = two();
    put(ana, "trip", "tickets", "bags");
    ana.do(turnInto("tick"));
    ana.keeper.send();
    settle(ana, ben);
    const before = room.state;
    const late = new Device(room, "b");
    expect(lines(late)).toEqual(lines(ana));
    expect(late.keeper.mend()).toBe(false);
    late.keeper.send();
    expect(late.queue).toEqual([]);
    expect(room.state).toBe(before);
  });

  test("what the room could not keep is sent again when there is space", () => {
    const { room, ana, ben } = two();
    put(ana, "one");
    settle(ana, ben);
    put(ana, " two");
    ana.queue.pop(); // the room had no space for it
    ana.link.state = ana.project();
    put(ana, " three");
    settle(ana, ben);
    expect(ben.words).toBe("one"); // Ben cannot make sense of the third without the second…
    expect(ana.keeper.mend()).toBe(true);
    settle(ana, ben);
    expect(ben.words).toBe("one two three"); // …and here it all is
    expect(ana.keeper.mend()).toBe(false);
    expect(missing(room.fresh(), room.state)).toBeNull();
  });

  test("a damaged piece does not take the rest with it, and is never folded away", () => {
    const { room, ana, ben } = two();
    put(ana, "still");
    put(ana, " here");
    ana.link.set({ "u:bdamaged": "AQIDBAUGBwgJ", "u:bnot": "not ours at all!", other: 7 });
    settle(ana, ben);
    expect(lines(room.fresh())).toEqual(["still here"]);
    ben.keeper.tidy();
    settle(ana, ben);
    expect(lines(room.fresh())).toEqual(["still here"]);
    expect(Object.keys(room.state).sort()).toEqual(expect.arrayContaining(["other", "u:bdamaged", "u:bnot"]));
    expect(Object.keys(room.state).length).toBe(4);
  });

  test("a page too long for one message still folds, and is all there", () => {
    const { room, ana, ben } = two();
    const chapter = (n: number) => `${n} ${"it was a long summer and we wrote all of it down. ".repeat(900)}`;
    for (let n = 0; n < 6; n++) put(ana, chapter(n));
    for (const c of "the end") put(ben, c);
    settle(ana, ben);
    const before = Object.keys(room.state).length;
    ana.keeper.tidy();
    settle(ana, ben);
    expect(Object.keys(room.state).length).toBeLessThan(before);
    for (const v of Object.values(room.state)) expect(v.length).toBeLessThanOrEqual(PIECE);
    expect(room.fresh().getText("page").toString()).toBe(ana.words);
    expect(ana.words.length).toBeGreaterThan(270_000);
    expect(sizeOf(room.state)).toBeLessThan(FULL);
  });

  test("a year of a busy list takes little of the room's space", () => {
    let state: State = {};
    for (let day = 0; day < 365; day++) {
      const room = new Room();
      room.newNumber = dice(day);
      const d = new Device(room, day % 2 ? "a" : "b");
      d.link.set(state);
      put(d, "to buy", "");
      d.do(turnInto("tick"));
      for (let i = 0; i < 5; i++) {
        for (const c of "bread") d.type(c);
        d.page.change(tickOff(d.page.state, d.page.state.selection.$from.before())!);
        d.do(KEYS.Enter!);
      }
      d.caret(0, d.page.text.length);
      d.do(KEYS.Backspace!);
      d.keeper.send();
      d.keeper.tidy();
      state = d.link.state;
    }
    expect(Object.keys(state).length).toBe(1);
    expect(sizeOf(state)).toBeLessThan(FULL / 6);
  }, 90_000);

  test("keys are for things that come and go, and say who", () => {
    expect(pieceKey("a")).toMatch(/^u:a[0-9a-z]{16}$/);
    expect(pack(new Uint8Array(100_000).fill(255)).length).toBe(133_336);
  });
});

describe("writing", () => {
  const alone = () => new Device(new Room(), "a");
  const key = (d: Device, name: string) => d.do(KEYS[name]!);

  test("a list goes on by itself, and ends with an empty line", () => {
    const d = alone();
    put(d, "for the trip", "tickets");
    d.do(turnInto("tick"));
    key(d, "Enter");
    d.type("bags");
    key(d, "Enter");
    expect(lines(d)).toEqual(["for the trip", "[ ] tickets", "[ ] bags", "[ ] "]);
    key(d, "Enter");
    expect(lines(d)).toEqual(["for the trip", "[ ] tickets", "[ ] bags", ""]);
  });

  test("a new line above a ticked one is not ticked, and the ticked one still is", () => {
    const d = alone();
    put(d, "list", "milk");
    d.do(turnInto("tick"));
    d.page.change(tickOff(d.page.state, 6)!);
    d.caret(5);
    key(d, "Enter");
    expect(lines(d)).toEqual(["list", "[ ] ", "[x] milk"]);
    key(d, "Enter"); // and in the middle of it, what is taken to the next line is still to do
    d.caret(d.page.text.length - 2);
    key(d, "Enter");
    expect(lines(d).slice(-2)).toEqual(["[x] mi", "[ ] lk"]);
  });

  test("after a heading comes plain writing, and Backspace makes a point plain before it joins", () => {
    const d = alone();
    put(d, "plans", "june");
    d.do(turnInto("heading"));
    key(d, "Enter");
    d.type("the sea");
    expect(lines(d)).toEqual(["plans", "# june", "the sea"]);
    d.do(turnInto("point"));
    d.caret(d.page.text.length - 7);
    key(d, "Backspace");
    expect(lines(d)).toEqual(["plans", "# june", "the sea"]);
    key(d, "Backspace");
    expect(lines(d)).toEqual(["plans", "# junethe sea"]);
  });

  test("the first line is the title, whatever is done to it", () => {
    const d = alone();
    put(d, "title");
    expect(d.do(turnInto("tick"))).toBe(false);
    d.do(KEYS.Enter!);
    d.type("one");
    d.do(turnInto("tick"));
    d.caret(0, 6);
    key(d, "Backspace");
    expect(lines(d)).toEqual(["one"]);
    expect(d.page.state.doc.eq(read(d.page.text))).toBe(true);
  });

  test("'- ', '[] ' and '# ' at the start of a line do what they look like", () => {
    for (const [typed, line] of [["-", "- "], ["*", "- "], ["[]", "[ ] "], ["[ ]", "[ ] "], ["#", "# "]] as const) {
      const d = alone();
      put(d, "title", typed);
      const at = d.page.state.selection.head;
      d.page.change(shorthand(d.page.state, at, at, " ")!);
      expect(lines(d)).toEqual(["title", line]);
      d.page.history.stopCapturing();
      expect(shorthand(d.page.state, 1, 1, " ")).toBeNull(); // not in the title
    }
  });

  test("making words bold changes how they look and not which letters they are", () => {
    const d = alone();
    put(d, "title", "so very good");
    let letters = 0;
    d.page.text.doc!.on("update", (u: Uint8Array) => (letters += Y.decodeUpdate(u).structs.filter((s: any) => s.content instanceof Y.ContentString).length));
    d.caret(9, 13);
    d.do(strong);
    d.do(slanted);
    d.do(turnInto("tick"));
    expect(letters).toBe(0);
    expect(d.page.text.toDelta().map((op: any) => [op.insert, op.attributes ?? {}])).toEqual([["title", {}], ["\n", { kind: "tick" }], ["so ", {}], ["very", { bold: true, italic: true }], [" good", {}]]);
  });

  test("one emoji in place of another arrives whole", () => {
    const { ana, ben } = two();
    put(ana, "see you 😀 soon");
    settle(ana, ben);
    ana.caret(8, 10);
    ana.type("😁");
    ana.keeper.send();
    settle(ana, ben);
    expect(ben.words).toBe("see you 😁 soon");
    ana.caret(8, 10);
    ana.type("🐀"); // here it is the other half that is the same
    ana.keeper.send();
    settle(ana, ben);
    expect(ben.words).toBe("see you 🐀 soon");
  });

  test("a letter typed beside its double is the one that is new", () => {
    const d = alone();
    put(d, "title", "to go");
    d.caret(8);
    let where = -1;
    d.page.text.observe((e) => (where = e.delta[0]!.retain!));
    d.type("o");
    expect(where).toBe(8);
    expect(d.page.state.doc.content.size - d.page.state.doc.childCount - 1).toBe(d.page.text.length);
  });
});

describe("what the room has not heard of yet", () => {
  /** A device's own storage. */
  const storage = () => {
    const m = new Map<string, string>();
    return { m, get length() { return m.size; }, key: (i: number) => [...m.keys()][i] ?? null, getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k) };
  };
  const words = (doc: Y.Doc) => doc.getText("page").toString();

  test("is there again when the page was closed before the room had read it, once and not twice", () => {
    const disk = storage();
    const state: State = {};
    // a room that hears nothing more from the moment `closing`
    let closing = false;
    const link = { me: "a" as UserId, state, set: (patch: State) => void (closing || Object.assign(state, patch)) };
    const open = (tab: string) => {
      const doc = new Y.Doc();
      const safe = new Safe(disk, "page:a:one", tab);
      const keeper = new Keeper(link, doc, () => {}, safe);
      keeper.take(state);
      safe.left((pieces) => keeper.again(pieces));
      return { doc, safe, keeper, write: (s: string) => (doc.getText("page").insert(doc.getText("page").length, s), keeper.send()) };
    };
    const first = open("t1");
    first.write("milk");
    first.safe.heard();
    expect(disk.m.size).toBe(0);
    closing = true;
    first.write(", br");
    first.write("ead");
    expect(disk.m.size).toBe(1);
    closing = false;
    const second = open("t2");
    expect(words(second.doc)).toBe("milk, bread");
    expect([...disk.m.keys()]).toEqual(["page:a:one:t2"]); // (its own now, until the room has heard it)
    // it was closed again at once, and the room did have it that time
    const third = open("t3");
    expect(words(third.doc)).toBe("milk, bread");
    third.safe.heard();
    expect(disk.m.size).toBe(0);
    const n = Object.keys(state).length;
    open("t4");
    expect(Object.keys(state).length).toBe(n);
  });

  test("stays with its own page and its own person, and does not stay for ever", () => {
    const disk = storage();
    let day = 0;
    const at = () => day * 24 * 60 * 60 * 1000;
    new Safe(disk, "page:a:one", "t1", at).keep("AAAA");
    new Safe(disk, "page:b:one", "t2", at).keep("BBBB");
    const got: string[][] = [];
    new Safe(disk, "page:a:two", "t3", at).left((p) => void got.push(p));
    expect(got).toEqual([]);
    expect(disk.m.size).toBe(2);
    day = 61;
    new Safe(disk, "page:a:two", "t4", at).left((p) => void got.push(p));
    expect([got.length, disk.m.size]).toEqual([0, 0]);
  });

  test("a device that keeps nothing, or something spoiled, is no reason not to write", () => {
    const full = { ...storage(), setItem: () => { throw new Error("full"); } };
    new Safe(full, "page:a:one", "t1").keep("AAAA");
    new Safe(null, "page:a:one", "t1").keep("AAAA");
    const disk = storage();
    disk.m.set("page:a:one:t0", "{not json");
    new Safe(disk, "page:a:one", "t1").left(() => expect.unreachable());
    expect(disk.m.size).toBe(0);
  });
});

// The room keeps its head: a full disk, a clock that jumps, a laptop that slept, undo after somebody else.
import { afterEach, describe, expect, test } from "bun:test";
import { Hands, twoPeople, until, type Page, type Two } from "./two-people";

let two: Two;
afterEach(() => two?.stop());

const has = (p: Page, id: string) => p.get().doc!.objects[id];
const at = (p: Page, id: string) => [has(p, id)!.x, has(p, id)!.y];
const move = (p: Page, id: string, x: number, y: number) => {
  const o = has(p, id)!;
  p.change([{ op: "patch", id, set: { x, y } }], { undo: [{ op: "patch", id, set: { x: o.x, y: o.y } }] });
};
/** A note by one of them, that both can see. */
const note = async (by: Page, text: string) => {
  const id = by.addNote(text, { x: 500, y: 300 })!;
  await until(() => has(two.a, id) && has(two.b, id), "both have the note");
  return id;
};

describe("when the room cannot save", () => {
  test("nobody is hung up on, it says so, and the change goes through once there is space", async () => {
    two = await twoPeople({}, { fast: 20 });
    const { a, b, room } = two;
    const id = await note(a, "x");
    const real = room.store.commitMutation;
    let tries = 0;
    room.store.commitMutation = () => {
      tries += 1;
      throw Object.assign(new Error("database or disk is full"), { code: "SQLITE_FULL" });
    };
    const phases = new Set<string>();
    a.subscribe(() => phases.add(a.get().phase));
    move(a, id, 100, 100);
    await until(() => tries >= 2, "it was tried again");
    expect(a.get().cantSave).toBe(true);
    expect([...phases]).toEqual(["in"]);
    expect(Object.keys(b.get().peers).length).toBe(1);
    expect(at(b, id)).not.toEqual([100, 100]); // the other is not shown what is not kept
    room.store.commitMutation = real;
    await until(() => at(b, id)[0] === 100, "the move goes through", 3000);
    await until(() => !a.get().cantSave, "and the one who made it hears so (a moment after or before the other sees it)");
  });
});

describe("coming back", () => {
  test("something left while this device was out of reach is framed in light", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const before = await note(b, "left while she was watching");
    a.line.cut();
    await until(() => a.get().phase === "away", "Ana's laptop sleeps");
    const left = b.addNote("for when you wake up")!;
    const mine = a.addNote("my own, meanwhile")!;
    a.line.mend();
    await until(() => has(a, left) && has(b, mine), "she is back");
    expect(a.get().fresh).toEqual([left]);
    expect(b.get().fresh).toEqual([]);
    expect(a.get().fresh).not.toContain(before);
    a.noticed(left);
    expect(a.get().fresh).toEqual([]);
  });

  test("a computer left on at home does not take over the hour of the one in her hand", async () => {
    two = await twoPeople();
    const { b } = two;
    const home = await two.page("a", { zone: "Europe/London" });
    home.fire("window", "pointerdown");
    const zone = () => b.get().people!.a.tz;
    await until(() => zone() === "Europe/London", "she is at home");
    const phone = await two.page("a", { zone: "Asia/Tokyo" });
    phone.fire("window", "keydown");
    await until(() => zone() === "Asia/Tokyo", "she is in Tokyo");
    home.line.cut();
    await until(() => home.get().phase === "away", "the line at home blinks");
    home.line.mend();
    await until(() => home.get().phase === "in", "and is back");
    await Bun.sleep(50);
    expect(zone()).toBe("Asia/Tokyo");
    home.fire("window", "pointerdown"); // until she is home again, and touches it
    await until(() => zone() === "Europe/London", "home");
  });
});

describe("undo", () => {
  test("does not take back what the other person did since, and goes on to the step before", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const [one, other] = [await note(a, "one"), await note(a, "two")];
    const start = at(a, other);
    move(a, other, 50, 60);
    move(a, one, 200, 210);
    await until(() => at(b, one)[0] === 200, "Ben sees where she put it");
    move(b, one, 700, 400);
    await until(() => at(a, one)[0] === 700, "and puts it somewhere else");
    a.undo();
    expect(at(a, one)).toEqual([700, 400]); // his placing stands
    expect(at(a, other)).toEqual(start); // hers from before is taken back
  });

  test("still works after the other has only touched the thing", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const id = await note(a, "one");
    await note(b, "on top of it");
    const start = at(a, id);
    move(a, id, 200, 210);
    await until(() => at(b, id)[0] === 200, "Ben sees it");
    const z = has(a, id)!.z;
    b.select(id); // picking it up brings it to the front, and that is all he does
    await until(() => has(a, id)!.z !== z, "it is in front");
    a.undo();
    expect(at(a, id)).toEqual(start);
  });

  test("does not put a note away that the other is writing in", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const id = await note(a, "two");
    const hands = new Hands(b, id);
    await hands.type(" and three");
    await until(() => has(a, id)!.props.text === "two and three", "Ana sees his words");
    a.undo();
    expect(has(a, id)!.boxed).toBeNull();
    // a note nobody else has touched is put away as before
    const mine = await note(a, "mine");
    a.undo();
    expect(has(a, mine)!.boxed).toBeTruthy();
  });

  test("always does something one can see, and leaves alone what the other has put in the box", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const lamp = () => has(a, "own-lamp")!;
    const set = (props: Record<string, any>) => a.change([{ op: "patch", id: "own-lamp", props }], { undo: [{ op: "patch", id: "own-lamp", props: Object.fromEntries(Object.keys(props).map((k) => [k, lamp().props[k]])) }] });
    await until(() => lamp() && has(b, "own-lamp"), "the lamp is there");
    set({ size: 1.8 });
    set({ size: 1.8 }); // as big as it goes already
    a.undo();
    expect(lamp().props.size).toBe(1);
    set({ u: 0.3 });
    await until(() => has(b, "own-lamp")!.props.u === 0.3, "Ben sees it moved");
    b.putAway("own-lamp");
    await until(() => lamp().boxed, "and puts it in the box");
    a.undo();
    expect(lamp().props.u).toBe(0.3);
    expect(lamp().boxed).toBeTruthy();
  });

  test("a lamp taken out of the box does not stand in what has taken its place", async () => {
    two = await twoPeople();
    const { a } = two;
    await until(() => has(a, "own-lamp"), "the lamp is there");
    const was = has(a, "own-lamp")!.props;
    a.putAway("own-lamp");
    a.change([{ op: "patch", id: "own-plant", props: { u: was.u, v: was.v } }]);
    a.takeOut("own-lamp");
    const [l, p] = [has(a, "own-lamp")!.props, has(a, "own-plant")!.props];
    expect(Math.hypot(l.u - p.u, l.v - p.v)).toBeGreaterThan(0.12);
    a.undo();
    expect(has(a, "own-lamp")!.props).toMatchObject({ u: was.u, v: was.v });
  });

  test("knows what the other did while this device was out of reach", async () => {
    two = await twoPeople();
    const { a, b } = two;
    const id = await note(a, "one");
    move(a, id, 200, 210);
    await until(() => at(b, id)[0] === 200, "Ben sees it");
    a.line.cut();
    await until(() => a.get().phase === "away", "away");
    move(b, id, 700, 400);
    a.line.mend();
    await until(() => at(a, id)[0] === 700, "back");
    a.undo();
    expect(at(a, id)).toEqual([700, 400]);
    expect(has(a, id)!.boxed).toBeNull();
  });
});

describe("clocks", () => {
  for (const step of [5000, -60_000]) {
    test(`when this laptop's clock is put ${step > 0 ? "forward" : "back"}, the shared one follows with the next answer`, async () => {
      two = await twoPeople({}, { fast: 20 }); // (it asks about twice a second, then)
      const { a } = two;
      a.line.delay = 20;
      const off = () => Math.abs(Date.now() + a.clockOff.ms + a.get().clock - Date.now());
      await until(() => off() < 30, "in step");
      await Bun.sleep(500);
      a.clockOff.ms = step;
      expect(off()).toBeGreaterThan(4000);
      await until(() => off() < 45, "in step again", 1500);
      await Bun.sleep(900);
      expect(off()).toBeLessThan(45); // and it stays that way
    });
  }

  test("when the Mac's own clock is put back, nobody's moves are ignored", async () => {
    let off = 0;
    two = await twoPeople({ now: () => Date.now() + off });
    const { a, b } = two;
    const id = await note(a, "x");
    off = -60_000;
    for (let i = 1; i <= 150; i++) {
      a.change([{ op: "patch", id, set: { x: 100 + i } }]);
      await until(() => at(b, id)[0] === 100 + i, `move ${i}`, 1500);
      if (i % 10 === 0) await Bun.sleep(80); // an ordinary pace: a hundred or so in a second
    }
  }, 15000);
});

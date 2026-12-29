// Making things together: how a drawing is kept, and how a large one is sent.
import { describe, expect, test } from "bun:test";
import { belongs, keyOf, mark, pieces, shapesIn, toKeep, type Shape } from "../../src/activities/draw/board";
import { compactOps, refusedState, splitOpsForWire, tooBig } from "../../src/client/outbox";
import { applyOp, createRoom, projectOps, type Doc, type Op } from "../../src/shared/doc";
import { MAX_OPS_BATCH_BYTES } from "../../src/shared/protocol";

const shape = (id: string, more: Partial<Shape> = {}): Shape => ({ id, type: "freedraw", version: 3, versionNonce: 11, isDeleted: false, index: "a1", ...more });

describe("a drawing in the room's state", () => {
  test("a line is kept to a tenth of a unit, and not when it was drawn", () => {
    const line = shape("one", { updated: 1767000000000, points: [[0, 0], [1.4367816091954069, 0.04], [12.349999, 3.25]] });
    const kept = toKeep(line);
    expect(kept.points).toEqual([[0, 0], [1.4, 0], [12.3, 3.3]]);
    expect("updated" in kept).toBe(false);
    expect(mark(kept)).toBe(mark(line)); // still the same state of the same shape
    expect(line.points![1]![0]).toBe(1.4367816091954069);
  });

  test("shapes come back in the order they lie, the same for both even when two claim one place", () => {
    const [low, mine, yours] = [shape("z", { index: "a0" }), shape("m", { index: "a5" }), shape("b", { index: "a5" })];
    const at = (list: Shape[]) => shapesIn(Object.fromEntries(list.map((e) => [keyOf(e.id), e]))).map((e) => e.id);
    expect(at([mine, yours, low])).toEqual(["z", "b", "m"]);
    expect(at([low, yours, mine])).toEqual(["z", "b", "m"]);
  });

  test("pictures, other sites' pages and anything that is not a shape are left alone", () => {
    expect(["image", "embeddable", "iframe", "frame", "selection", undefined].some((type) => belongs({ type }))).toBe(false);
    const state = { "e:a": shape("a"), "e:b": shape("b", { type: "image" }), "e:c": shape("not-c"), "e:d": null, title: shape("e") };
    expect(shapesIn(state).map((e) => e.id)).toEqual(["a"]);
  });

  test("moving everything at once is cut into pieces, with nothing left out", () => {
    const patch = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`e:${i}`, i % 50 ? shape(String(i), { note: "x".repeat(1500) }) : null]));
    const cut = pieces(patch);
    expect(cut.length).toBeGreaterThan(3);
    for (const p of cut) expect(JSON.stringify(p).length).toBeLessThan(110_000);
    expect(Object.assign({}, ...cut)).toEqual(patch);
    expect(pieces({})).toEqual([]);
  });
});

describe("sending a lot at once", () => {
  const board = (): Doc =>
    applyOp(
      createRoom("r", { a: "Ana", b: "Ben" }, 1),
      { op: "put", obj: { id: "d1", type: "activity", v: 1, x: 0, y: 0, w: 640, h: 518, rot: 0, z: 1, by: "a", at: 1, boxed: null, props: { activity: "draw", state: {} } } },
      "a",
      1,
    ).doc;
  const stroke = (i: number, size = 9000): Op => ({ op: "patch", id: "d1", state: { [`e:${i}`]: { id: i, ink: "x".repeat(size) } } });

  test("a long evening's drawing while the line was down is all sent, in messages the room accepts", () => {
    const ops = Array.from({ length: 80 }, (_, i) => stroke(i)); // about 720 KB, three times what one message may hold
    // each stroke is added to what is already waiting, as it happens in the room
    let waiting: Op[][] = [];
    for (const op of ops) {
      const last = waiting.pop() ?? [];
      waiting.push(...splitOpsForWire([...last, op]));
    }
    expect(waiting.length).toBeGreaterThan(2);
    for (const batch of waiting) expect(new TextEncoder().encode(JSON.stringify(batch)).byteLength).toBeLessThanOrEqual(MAX_OPS_BATCH_BYTES);
    const state = projectOps(board(), waiting.flat(), "a", 2).objects.d1!.props.state;
    expect(Object.keys(state).length).toBe(80);
  });

  test("small changes to the same thing still become one, and the last word on a shape wins", () => {
    const one = compactOps([stroke(1, 10), stroke(2, 10), stroke(1, 20)]);
    expect(one.length).toBe(1);
    expect((one[0] as any).state["e:1"].ink.length).toBe(20);
    // kept apart for their size, they are still in order
    const apart = compactOps([stroke(1, 200_000), stroke(2, 100_000), stroke(1, 5)]);
    expect(apart.length).toBe(2);
    expect(apart.some((op) => tooBig(op))).toBe(false);
    expect(projectOps(board(), apart, "a", 2).objects.d1!.props.state["e:1"].ink.length).toBe(5);
  });

  test("it knows which changes the room did not keep, and does not mistake other corrections for that", () => {
    const sent: Op[] = [stroke(1, 10), { op: "patch", id: "d1", set: { x: 5 } }, { op: "patch", id: "d1", state: { "e:2": null } }];
    const now = (state: Record<string, unknown>) => ({ ...board().objects.d1!, props: { activity: "draw", state } });
    const kept = { "e:1": (sent[0] as any).state["e:1"] };
    expect(refusedState(sent, [{ id: "d1", obj: now(kept) }])).toEqual([]); // only its place on the wall was corrected
    expect(refusedState(sent, [{ id: "d1", obj: now({}) }])).toEqual(["d1"]); // the line did not fit
    expect(refusedState(sent, [{ id: "d1", obj: now({ ...kept, "e:2": { id: 2 } }) }])).toEqual(["d1"]); // nor was the other rubbed out
    expect(refusedState(sent, [{ id: "d1", obj: null }])).toEqual([]); // the whole board is gone
    expect(refusedState(sent, [{ id: "d1", obj: now({}), soft: true }])).toEqual([]);
    expect(refusedState(sent, [{ id: "n1", obj: { ...now({}), id: "n1", type: "note", props: { text: "" } } }])).toEqual([]);
  });
});

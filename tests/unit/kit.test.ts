// The kit: an activity's end of the talk between its frame and the room, with a pretend room on the other side.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import type { RoomLink } from "../../src/activities/kit";

const posted: any[] = [];
let listener: (e: { source: unknown; data: any }) => void = () => {};
const parent = { postMessage: (m: any) => void posted.push(structuredClone(m)) };
/** The room says something to the frame. */
const say = (data: any) => listener({ source: parent, data: structuredClone(data) });

let room: RoomLink<Record<string, any>>;
const heard: { state: any; gone: string[] }[] = [];
let refused = 0;
let caughtUp = 0;

const had = Object.getOwnPropertyDescriptors(globalThis);
beforeAll(async () => {
  Object.assign(globalThis, {
    window: { parent, addEventListener: (_: string, l: typeof listener) => (listener = l) },
    document: { documentElement: { style: { setProperty() {} } } },
  });
  const { joinRoom } = await import("../../src/activities/kit");
  const joining = joinRoom();
  expect(posted[0]).toEqual({ t: "ready" });
  say({ t: "init", id: "page1", me: "a", people: { a: { id: "a", name: "Ana" }, b: { id: "b", name: "Ben" } }, state: { "e:1": { x: 1 }, turn: "a" }, clock: 0 });
  room = await joining;
  room.onChange((state, gone) => heard.push({ state, gone }));
  room.onRefused(() => refused++);
  room.onHeard(() => caughtUp++);
});
afterAll(() => {
  for (const k of ["window", "document"]) {
    if (had[k as keyof typeof had]) Object.defineProperty(globalThis, k, had[k as keyof typeof had]!);
    else delete (globalThis as any)[k];
  }
});

describe("the kit", () => {
  test("what is set here stays set when older news from the room arrives after it", () => {
    room.set({ "e:2": { x: 2 }, turn: "b" });
    room.set({ "e:1": null });
    const [first, second] = posted.slice(-2).map((m) => m.n);
    expect(room.state).toEqual({ "e:2": { x: 2 }, turn: "b" });
    // Ben's change, sent before the room had heard of either
    say({ t: "change", patch: { "e:ben": { x: 9 } }, gone: [], heard: 0 });
    expect(room.state).toEqual({ "e:2": { x: 2 }, turn: "b", "e:ben": { x: 9 } });
    expect(heard.at(-1)!.gone).toEqual([]);
    expect([room.id, caughtUp]).toEqual(["page1", 0]);
    // then it has heard the first
    say({ t: "change", patch: { "e:2": { x: 2 }, turn: "b" }, gone: [], heard: first });
    expect(room.state).toEqual({ "e:2": { x: 2 }, turn: "b", "e:ben": { x: 9 } });
    expect(caughtUp).toBe(0);
    // and then both; and nothing of that was news here
    const n = heard.length;
    say({ t: "change", patch: {}, gone: ["e:1"], heard: second });
    expect(room.state).toEqual({ "e:2": { x: 2 }, turn: "b", "e:ben": { x: 9 } });
    expect(heard.length).toBe(n);
    expect(caughtUp).toBe(1);
    say({ t: "change", patch: {}, gone: [], heard: second });
    expect(caughtUp).toBe(1); // (nothing was waiting)
  });

  test("once the room has heard it, the room has the last word", () => {
    say({ t: "change", patch: { turn: "a" }, gone: ["e:2"], heard: posted.at(-1).n });
    expect(room.state).toEqual({ turn: "a", "e:ben": { x: 9 } });
    expect(heard.at(-1)!.gone).toEqual(["e:2"]);
  });

  test("what the room does not keep is gone again, and is said to be; what was set since then is not", () => {
    room.set({ "e:big": { x: "too much" } });
    const { n } = posted.at(-1);
    room.set({ "e:small": { x: 3 } });
    say({ t: "state", state: { turn: "a", "e:ben": { x: 9 } }, heard: n, refused: true });
    expect(refused).toBe(1);
    expect(room.state).toEqual({ turn: "a", "e:ben": { x: 9 }, "e:small": { x: 3 } });
  });

  test("a room from before this was counted is simply believed", () => {
    room.set({ turn: "b" });
    say({ t: "state", state: { turn: "a" } });
    expect(room.state).toEqual({ turn: "a" });
  });
});

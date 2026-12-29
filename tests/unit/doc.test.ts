import { describe, expect, test } from "bun:test";
import { applyOp, assetsIn, createRoom, docBytes, docText, fitInRoom, LIMITS, migrate, projectOps, ROOM_H, ROOM_W, scrub, SCHEMA, type Doc, type Migrations, type Obj } from "../../src/shared/doc";
import { classifyPaste, drifted, expectedPos, parseYouTube } from "../../src/shared/youtube";

const room = () => createRoom("Home", { a: "Ana", b: "Ben" }, 1000);
const note = (id: string, extra: Partial<Obj> = {}): Obj =>
  ({ id, type: "note", v: 1, x: 100, y: 100, w: 200, h: 180, rot: 0, z: 0, by: "a", at: 0, boxed: null, props: { text: "hi", paper: 2 }, ...extra }) as Obj;

describe("a fresh room", () => {
  test("has two faces and a welcome note, and nothing else", () => {
    const d = room();
    expect(Object.keys(d.objects).sort()).toEqual(["tile-a", "tile-b", "welcome"]);
    expect(d.objects.welcome!.props.text).toContain("Ana & Ben");
    expect(d.schema).toBe(SCHEMA);
    expect(d.look.surface).toMatch(/^#/);
  });
});

describe("adding things", () => {
  test("records who added it and when, whatever the sender claims", () => {
    const r = applyOp(room(), { op: "put", obj: note("n1", { by: "a", at: 5 }) }, "b", 777);
    expect(r.ok).toBe(true);
    expect(r.doc.objects.n1!.by).toBe("b");
    expect(r.doc.objects.n1!.at).toBe(777);
    expect(r.doc.objects.n1!.z).toBeGreaterThan(0);
  });

  test("does not change the room it was given", () => {
    const d = room();
    const before = JSON.stringify(d);
    applyOp(d, { op: "put", obj: note("n1") }, "a", 1);
    expect(JSON.stringify(d)).toBe(before);
  });

  test("refuses a second face, an unknown kind, or a duplicate", () => {
    const d = room();
    expect(applyOp(d, { op: "put", obj: note("t9", { type: "tile" }) }, "a", 1).ok).toBe(false);
    expect(applyOp(d, { op: "put", obj: note("x9", { type: "bomb" }) }, "a", 1).ok).toBe(false);
    const once = applyOp(d, { op: "put", obj: note("n1") }, "a", 1).doc;
    expect(applyOp(once, { op: "put", obj: note("n1") }, "a", 1).ok).toBe(false);
  });

  test("a photo needs a stored picture", () => {
    const d = room();
    expect(applyOp(d, { op: "put", obj: note("p1", { type: "photo", props: {} }) }, "a", 1).ok).toBe(false);
    expect(applyOp(d, { op: "put", obj: note("p1", { type: "photo", props: { asset: "../../etc/passwd" } }) }, "a", 1).ok).toBe(false);
    const ok = applyOp(d, { op: "put", obj: note("p1", { type: "photo", props: { asset: "abcdef0123456789abcdef01.jpg", ar: 1.5 } }) }, "a", 1);
    expect(ok.ok).toBe(true);
  });
});

describe("the room is bounded", () => {
  test("nothing can be dragged out of it", () => {
    const g = fitInRoom({ x: 99999, y: -99999, w: 200, h: 100, rot: 0 });
    expect(g.x + g.w / 2).toBe(ROOM_W);
    expect(g.y + g.h / 2).toBe(0);
  });

  test("the server corrects a move that goes too far and tells the sender", () => {
    const d = applyOp(room(), { op: "put", obj: note("n1") }, "a", 1).doc;
    const r = applyOp(d, { op: "patch", id: "n1", set: { x: 5000, y: 5000 } }, "a", 2);
    expect(r.ok).toBe(true);
    expect(r.touched).toEqual(["n1"]);
    expect(r.doc.objects.n1!.x + 100).toBe(ROOM_W);
    expect(r.doc.objects.n1!.y + 90).toBe(ROOM_H);
  });

  test("an ordinary move is accepted as asked", () => {
    const d = applyOp(room(), { op: "put", obj: note("n1") }, "a", 1).doc;
    const r = applyOp(d, { op: "patch", id: "n1", set: { x: 300, y: 400, rot: 12 } }, "b", 2);
    expect(r.touched).toEqual([]);
    expect(r.doc.objects.n1).toMatchObject({ x: 300, y: 400, rot: 12 });
  });

  test("rejects geometry that is not a number", () => {
    const d = applyOp(room(), { op: "put", obj: note("n1") }, "a", 1).doc;
    expect(applyOp(d, { op: "patch", id: "n1", set: { x: NaN } }, "a", 2).ok).toBe(false);
    expect(applyOp(d, { op: "patch", id: "n1", set: { x: "12" as any } }, "a", 2).ok).toBe(false);
  });
});

describe("nothing is lost", () => {
  const withNote = () => applyOp(room(), { op: "put", obj: note("n1") }, "a", 1).doc;

  test("putting away keeps the thing, and either person can take it back out", () => {
    const boxed = applyOp(withNote(), { op: "patch", id: "n1", set: { boxed: 1 } }, "b", 50);
    expect(boxed.doc.objects.n1!.boxed).toBe(50);
    expect(boxed.doc.objects.n1!.props.text).toBe("hi");
    const out = applyOp(boxed.doc, { op: "patch", id: "n1", set: { boxed: null } }, "a", 60);
    expect(out.doc.objects.n1!.boxed).toBeNull();
  });

  test("only the person who added something can erase it", () => {
    const d = withNote(); // added by a
    const byOther = applyOp(d, { op: "erase", id: "n1" }, "b", 2);
    expect(byOther.ok).toBe(false);
    expect(byOther.doc.objects.n1).toBeDefined();
    const byOwner = applyOp(d, { op: "erase", id: "n1" }, "a", 2);
    expect(byOwner.ok).toBe(true);
    expect(byOwner.doc.objects.n1).toBeUndefined();
  });

  test("faces can be neither put away nor erased", () => {
    const d = room();
    expect(applyOp(d, { op: "patch", id: "tile-a", set: { boxed: 1 } }, "a", 2).ok).toBe(false);
    expect(applyOp(d, { op: "erase", id: "tile-a" }, "a", 2).ok).toBe(false);
  });

  test("erasing reaches into a stored snapshot", () => {
    const d = withNote();
    const res = scrub(JSON.parse(JSON.stringify(d)), "n1");
    expect(res.changed).toBe(true);
    expect(res.doc.objects.n1).toBeUndefined();
    expect(res.doc.objects.welcome).toBeDefined();
  });

  test("finds every picture a room refers to", () => {
    let d = room();
    d = applyOp(d, { op: "put", obj: note("p1", { type: "photo", props: { asset: "aaaaaaaaaaaaaaaa.jpg", ar: 1 } }) }, "a", 1).doc;
    expect([...assetsIn(d)]).toEqual(["aaaaaaaaaaaaaaaa.jpg"]);
  });
});

describe("notes and activities", () => {
  test("editing a note changes only its words or paper", () => {
    const d = applyOp(room(), { op: "put", obj: note("n1") }, "a", 1).doc;
    const r = applyOp(d, { op: "patch", id: "n1", props: { text: "new words" } }, "b", 2);
    expect(r.doc.objects.n1!.props).toEqual({ text: "new words", paper: 2 });
    expect(applyOp(d, { op: "patch", id: "n1", props: { paper: 9 } }, "b", 2).ok).toBe(false);
  });

  test("an activity's state merges key by key, so a chess game survives", () => {
    const chess = note("c1", { type: "activity", props: { activity: "chess", state: { fen: "start", moves: [] } } });
    let d = applyOp(room(), { op: "put", obj: chess }, "a", 1).doc;
    d = applyOp(d, { op: "patch", id: "c1", state: { moves: ["e4"] } }, "b", 2).doc;
    expect(d.objects.c1!.props.state).toEqual({ fen: "start", moves: ["e4"] });
    expect(d.objects.c1!.props.activity).toBe("chess");
  });

  test("state cannot be smuggled in through props, or grow without limit", () => {
    const chess = note("c1", { type: "activity", props: { activity: "chess" } });
    const d = applyOp(room(), { op: "put", obj: chess }, "a", 1).doc;
    expect(applyOp(d, { op: "patch", id: "c1", props: { activity: "other" } }, "a", 2).ok).toBe(false);
    expect(applyOp(d, { op: "patch", id: "c1", state: { blob: "x".repeat(LIMITS.stateBytes) } }, "a", 2).ok).toBe(false);
    expect(applyOp(d, { op: "patch", id: "n-none", state: { a: 1 } }, "a", 2).ok).toBe(false);
  });

  test("conditional activity state patches reject stale concurrent transitions, allow fresh null match, and block unsafe keys/depth/asset swaps", () => {
    const chess = note("c1", { type: "activity", props: { activity: "chess", state: {} } });
    let d = applyOp(room(), { op: "put", obj: chess }, "a", 1).doc;
    // Fresh board has undefined moves, matched by expected: { moves: null }
    const first = applyOp(d, { op: "patch", id: "c1", state: { moves: ["e4"] }, expected: { moves: null } }, "a", 2);
    expect(first.ok).toBe(true);
    d = first.doc;
    // Concurrent stale move expecting null is rejected
    const stale = applyOp(d, { op: "patch", id: "c1", state: { moves: ["d4"] }, expected: { moves: null } }, "b", 3);
    expect(stale.ok).toBe(false);
    expect(stale.touched).toEqual(["c1"]);
    expect(stale.doc.objects.c1!.props.state.moves).toEqual(["e4"]);
    // Prototype-polluting keys and excessive nesting depth (>12) are rejected
    const evil = JSON.parse('{"__proto__":{"polluted":true}}');
    expect(applyOp(d, { op: "patch", id: "c1", state: evil }, "a", 4).ok).toBe(false);
    expect(({} as any).polluted).toBeUndefined();
    let deep: any = { leaf: 1 };
    for (let i = 0; i < 15; i++) deep = { nested: deep };
    expect(applyOp(d, { op: "patch", id: "c1", state: deep }, "a", 5).ok).toBe(false);
    // Multi-byte UTF-8 state exceeding the byte limit is rejected even if its UTF-16 length is under it
    expect(applyOp(d, { op: "patch", id: "c1", state: { text: "😀".repeat(LIMITS.stateBytes / 4) } }, "a", 6).ok).toBe(false);
    // Photo asset cannot be swapped after creation
    const d2 = applyOp(d, { op: "put", obj: note("p1", { type: "photo", props: { asset: "abcdef0123456789abcdef01.jpg", ar: 1 } }) }, "a", 7).doc;
    expect(applyOp(d2, { op: "patch", id: "p1", props: { asset: "111111111111111111111111.jpg" } }, "a", 8).ok).toBe(false);
  });

  test("causal rev + mid guards prevent a losing branch takeback from erasing the winning branch", () => {
    const chess = note("c1", { type: "activity", props: { activity: "chess", state: {} } });
    const base = applyOp(room(), { op: "put", obj: chess }, "a", 1).doc;
    // Both Ana and Ben concurrently play on fresh board (rev=null, mid=null) -> both produce rev=1 with distinct mids
    const anaWin = applyOp(
      base,
      { op: "patch", id: "c1", state: { moves: ["e4"], white: "a", black: "b", rev: 1, mid: "mid-ana" }, expected: { rev: null, mid: null } },
      "a",
      2,
    );
    expect(anaWin.ok).toBe(true);
    const benLose = applyOp(
      anaWin.doc,
      { op: "patch", id: "c1", state: { moves: ["d4"], white: "b", black: "a", rev: 1, mid: "mid-ben" }, expected: { rev: null, mid: null } },
      "b",
      3,
    );
    expect(benLose.ok).toBe(false);
    // Ben optimistically takes back his own rev=1 branch before seeing Ana's win: rev matches 1, but mid does NOT match!
    const benStaleTakeback = applyOp(
      anaWin.doc,
      { op: "patch", id: "c1", state: { moves: [], white: null, black: null, rev: 2, mid: "mid-ben-tb" }, expected: { rev: 1, mid: "mid-ben" } },
      "b",
      4,
    );
    expect(benStaleTakeback.ok).toBe(false);
    expect(benStaleTakeback.doc.objects.c1!.props.state.moves).toEqual(["e4"]);
    expect(benStaleTakeback.doc.objects.c1!.props.state.mid).toBe("mid-ana");

    // Competing video transitions produce distinct mids so losing-branch follow-ups cannot pass winner's guard
    const video = note("v1", { type: "activity", props: { activity: "video", state: { videoId: "dQw4w9WgXcQ", mid: "v0", v: 1, playing: false, pos: 0, at: 100 } } });
    const vBase = applyOp(room(), { op: "put", obj: video }, "a", 1).doc;
    const anaPlay = applyOp(
      vBase,
      { op: "patch", id: "v1", state: { playing: true, pos: 0, at: 200, mid: "v-ana", v: 2 }, expected: { videoId: "dQw4w9WgXcQ", mid: "v0", v: 1 } },
      "a",
      2,
    );
    expect(anaPlay.ok).toBe(true);
    // Ben's competing seek at v=2 lost, and Ben's subsequent pause expecting { mid: "v-ben", v: 2 } is rejected despite v matching 2
    const benFollowUp = applyOp(
      anaPlay.doc,
      { op: "patch", id: "v1", state: { playing: false, pos: 50, at: 300, mid: "v-ben2", v: 3 }, expected: { videoId: "dQw4w9WgXcQ", mid: "v-ben", v: 2 } },
      "b",
      3,
    );
    expect(benFollowUp.ok).toBe(false);
    expect(benFollowUp.doc.objects.v1!.props.state.playing).toBe(true);
    expect(benFollowUp.doc.objects.v1!.props.state.mid).toBe("v-ana");
  });

  test("projectOps matches sequential applyOp without mutating base doc and docBytes measures UTF-8 size", () => {
    const base = room();
    const before = JSON.stringify(base);
    const ops = [
      { op: "put" as const, obj: note("n1") },
      { op: "patch" as const, id: "n1", set: { x: 420, y: 260 }, props: { text: "updated" } },
      { op: "look" as const, set: { surface: "#112233" } },
    ];
    let seq = base;
    for (const op of ops) seq = applyOp(seq, op, "a", 10).doc;
    const proj = projectOps(base, ops, "a", 10);
    expect(proj).toEqual(seq);
    expect(JSON.stringify(base)).toBe(before);
    expect(docBytes(proj)).toBeGreaterThan(0);
    expect(docBytes(proj)).toBeLessThan(LIMITS.maxDocBytes);
  });
});

describe("things that come and go in an activity", () => {
  const board = (state: Record<string, any>) => applyOp(room(), { op: "put", obj: note("d1", { type: "activity", props: { activity: "draw", state } }) }, "a", 1).doc;
  const stateOf = (d: Doc) => d.objects.d1!.props.state;

  test("a shape set to null is gone, and any other key set to null stays null", () => {
    const d = board({ "e:one": { x: 1 }, "e:two": { x: 2 }, "u:a": 1, white: "a" });
    const r = applyOp(d, { op: "patch", id: "d1", state: { "e:one": null, "u:a": null, white: null } }, "b", 2);
    expect(r.ok).toBe(true);
    expect(stateOf(r.doc)).toEqual({ "e:two": { x: 2 }, white: null });
    expect(stateOf(d)["e:one"]).toEqual({ x: 1 }); // the room it was given is untouched
    // taking away what is not there changes nothing at all
    expect(applyOp(r.doc, { op: "patch", id: "d1", state: { "e:one": null } }, "b", 3).doc).toBe(r.doc);
  });

  test("a change that expects something still finds out what is there, and what is not", () => {
    const d = board({ "e:one": { x: 1 } });
    const gone = applyOp(d, { op: "patch", id: "d1", state: { "e:one": null }, expected: { "e:one": { x: 1 } } }, "a", 2);
    expect(gone.ok).toBe(true);
    // it is gone, so expecting nothing is right and expecting the shape is not
    expect(applyOp(gone.doc, { op: "patch", id: "d1", state: { "e:one": { x: 9 } }, expected: { "e:one": { x: 1 } } }, "b", 3).ok).toBe(false);
    expect(applyOp(gone.doc, { op: "patch", id: "d1", state: { "e:one": { x: 9 } }, expected: { "e:one": null } }, "b", 3).ok).toBe(true);
    expect(applyOp(d, { op: "patch", id: "d1", state: { "e:one": null }, expected: { "e:one": null } }, "b", 3).ok).toBe(false);
  });
});

describe("a large drawing", () => {
  const board = () => applyOp(room(), { op: "put", obj: note("d1", { type: "activity", props: { activity: "draw", state: {} } }) }, "a", 1).doc;

  test("what is remembered about its size is always what writing it out afresh would give", () => {
    let d = board();
    // changes of every sort, from a fixed seed: new shapes, longer and shorter ones, awkward letters, shapes rubbed out
    let seed = 7;
    const dice = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const words = ["", "plain", 'a "quote" \\ and\nlines', "naïve café", "你好", "😀😀", "\ud800 half a letter"];
    for (let i = 0; i < 400; i++) {
      const key = `e:${["s", "é", "a b", '"'][dice(4)]}${dice(30)}`;
      const shape = dice(4) === 0 ? null : { t: words[dice(words.length)], points: Array.from({ length: dice(9) }, () => [dice(100) / 10, dice(50)]), none: undefined };
      const op = dice(8) === 0 ? { op: "patch" as const, id: "tile-a", set: { x: dice(400) } } : { op: "patch" as const, id: "d1", state: { [key]: shape } };
      const r = applyOp(d, op, dice(2) ? "a" : "b", i);
      expect(r.ok).toBe(true);
      d = r.doc;
      expect(docText(d)).toBe(JSON.stringify(d));
      expect(docBytes(d)).toBe(new TextEncoder().encode(JSON.stringify(d)).byteLength);
    }
  });

  test("it stops at its limit to the byte, however small the changes that lead there", () => {
    let d = board();
    const line = "é".repeat(9_990); // two bytes each
    let n = 0;
    for (;;) {
      const r = applyOp(d, { op: "patch", id: "d1", state: { [`e:${n}`]: line } }, "a", 2);
      if (!r.ok) break;
      d = r.doc;
      n += 1;
    }
    const size = () => new TextEncoder().encode(JSON.stringify(d.objects.d1!.props.state)).byteLength;
    const left = LIMITS.stateBytes - size();
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left).toBeLessThan(20_000);
    const fill = (bytes: number) => ({ op: "patch" as const, id: "d1", state: { z: "x".repeat(bytes) } });
    const around = ',"z":""'.length;
    expect(applyOp(d, fill(left - around + 1), "a", 3).ok).toBe(false);
    expect(applyOp(d, fill(left - around), "a", 3).ok).toBe(true);
    // a full board can always be made smaller
    expect(applyOp(d, { op: "patch", id: "d1", state: { "e:0": null } }, "b", 4).ok).toBe(true);
  });
});

describe("the look", () => {
  test("either person can change it, within reason", () => {
    const r = applyOp(room(), { op: "look", set: { surface: "#AABBCC", radius: 99 } }, "b", 1);
    expect(r.doc.look.surface).toBe("#aabbcc");
    expect(r.doc.look.radius).toBe(40);
    expect(applyOp(room(), { op: "look", set: { surface: "url(javascript:alert(1))" } }, "b", 1).ok).toBe(false);
    expect(applyOp(room(), { op: "look", set: { nope: "#000000" } as any }, "b", 1).ok).toBe(false);
  });
});

describe("old rooms keep loading", () => {
  // a pretend history: schema 0 called the room's name "title"; notes at version 0 kept words in "body"
  const history: Migrations = {
    schema: 2,
    typeV: { note: 2, tile: 1 },
    doc: {
      0: (d) => ({ ...d, name: d.title, title: undefined }),
      1: (d) => ({ ...d, look: { ...d.look, wall: d.look?.wall ?? "#ffffff" } }),
    },
    obj: {
      note: {
        0: (o) => ({ ...o, props: { text: o.props.body, paper: 1 } }),
        1: (o) => ({ ...o, props: { ...o.props, text: o.props.text.trim() } }),
      },
    },
  };

  test("a room and its shapes climb through every step", () => {
    const old = {
      schema: 0,
      title: "Old place",
      objects: {
        n: { id: "n", type: "note", v: 0, props: { body: "  hello  " } },
        t: { id: "t", type: "tile", v: 1, props: { user: "a" } },
        lava: { id: "lava", type: "lava-lamp", v: 7, props: { glow: true } },
      },
    };
    const d = migrate(old, history) as Doc;
    expect(d.schema).toBe(2);
    expect(d.name).toBe("Old place");
    expect(d.objects.n!.v).toBe(2);
    expect(d.objects.n!.props.text).toBe("hello");
    // a kind this version has never heard of is kept exactly as it was
    expect(d.objects.lava).toEqual({ id: "lava", type: "lava-lamp", v: 7, props: { glow: true } } as any);
    // and the original is untouched
    expect(old.objects.n.props.body).toBe("  hello  ");
  });

  test("today's room passes through unchanged", () => {
    const d = room();
    expect(migrate(JSON.parse(JSON.stringify(d)))).toEqual(d);
  });

  test("a room in the old soft look is given the poster look, and keeps anything that had been changed", () => {
    const soft = { wall: "#f6ebdd", floor: "#d2a377", outside: "#33282d", ink: "#4b3a34", accent: "#e0795c", surface: "#fffaf2", paper1: "#123456", radius: 18, body: "Nunito", hand: "Caveat" };
    const d = migrate({ ...JSON.parse(JSON.stringify(room())), schema: 2, look: soft });
    expect(d.schema).toBe(SCHEMA);
    expect(d.look).toEqual({ ...room().look, paper1: "#123456" });
    expect("wall" in d.look).toBe(false);
  });

  test("refuses a room from the future rather than damaging it", () => {
    expect(() => migrate({ schema: 99, objects: {} })).toThrow();
  });
});

describe("pasting", () => {
  test("recognises the usual YouTube links", () => {
    expect(parseYouTube("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", start: 0 });
    expect(parseYouTube("https://youtu.be/dQw4w9WgXcQ?t=90")).toEqual({ id: "dQw4w9WgXcQ", start: 90 });
    expect(parseYouTube("youtube.com/shorts/dQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", start: 0 });
    expect(parseYouTube("https://m.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s")).toEqual({ id: "dQw4w9WgXcQ", start: 90 });
    expect(parseYouTube("https://music.youtube.com/watch?v=dQw4w9WgXcQ&list=x")).toEqual({ id: "dQw4w9WgXcQ", start: 0 });
    expect(parseYouTube("https://www.youtube.com/live/dQw4w9WgXcQ")).toEqual({ id: "dQw4w9WgXcQ", start: 0 });
  });

  test("anything else is not a video", () => {
    expect(parseYouTube("https://vimeo.com/123")).toBeNull();
    expect(parseYouTube("watch this https://youtu.be/dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTube("https://www.youtube.com/watch?v=short")).toBeNull();
    expect(parseYouTube("")).toBeNull();
  });

  test("a link becomes a video, words become a note", () => {
    expect(classifyPaste(" https://youtu.be/dQw4w9WgXcQ ").kind).toBe("video");
    expect(classifyPaste("buy milk")).toEqual({ kind: "note", text: "buy milk" });
    expect(classifyPaste("   ").kind).toBe("nothing");
  });
});

describe("keeping two players in step", () => {
  test("a playing video moves forward with the clock; a paused one stays put", () => {
    expect(expectedPos({ playing: true, pos: 10, at: 1000 }, 4000)).toBe(13);
    expect(expectedPos({ playing: false, pos: 10, at: 1000 }, 4000)).toBe(10);
  });

  test("small differences are left alone, large ones are corrected", () => {
    const p = { playing: true, pos: 10, at: 1000 };
    expect(drifted(13.4, p, 4000)).toBe(false);
    expect(drifted(16, p, 4000)).toBe(true);
    expect(drifted(9, p, 4000)).toBe(true);
  });
});

describe("days together", () => {
  test("a room saved before the room kept days still loads, with none yet", () => {
    const old: any = { ...createRoom("Ana & Ben", { a: "Ana", b: "Ben" }, 1), schema: 1 };
    delete old.together;
    const d = migrate(old);
    expect(d.schema).toBe(SCHEMA);
    expect(d.together).toEqual([]);
    expect(Object.keys(d.objects).sort()).toEqual(["tile-a", "tile-b", "welcome"]);
  });

  test("only the room adds a day, in order and once", () => {
    let d = createRoom("r", { a: "Ana", b: "Ben" }, 1);
    expect(applyOp(d, { op: "together", day: "2026-02-14" }, "a", 2).ok).toBe(false);
    d = applyOp(d, { op: "together", day: "2026-02-14" }, "room", 2).doc;
    d = applyOp(d, { op: "together", day: "2026-02-10" }, "room", 3).doc;
    d = applyOp(d, { op: "together", day: "2026-02-14" }, "room", 4).doc;
    expect(d.together).toEqual(["2026-02-10", "2026-02-14"]);
    expect(applyOp(d, { op: "together", day: "tomorrow" }, "room", 5).ok).toBe(false);
    // the room itself cannot do anything else
    expect(applyOp(d, { op: "erase", id: "welcome" }, "room", 6).ok).toBe(false);
  });
});

describe("chess: taking the first move back", () => {
  const { newGame, normal, takeBack } = require("../../src/activities/chess/game");
  const one = (over: any) => normal({ moves: ["e4"], white: "a", black: "b", past: [], rev: 1, ...over });
  test("in the very first game, nobody has a colour again", () => {
    expect(takeBack(one({}), "a")).toMatchObject({ moves: [], white: null, black: null });
  });
  test("in a later game, white is still the person whose turn it was to be white", () => {
    const after = { ...normal({ moves: ["e4", "e5"], white: "b", black: "a", past: [], rev: 1 }) };
    const second = normal({ ...after, ...newGame(after, 5) });
    expect(second.white).toBe("a");
    const played = normal({ ...second, moves: ["d4"] });
    const back = normal({ ...played, ...takeBack(played, "a") });
    expect([back.moves.length, back.white, back.black]).toEqual([0, "a", "b"]);
  });
});

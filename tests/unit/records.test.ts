// The parts of the record player that can be tried by themselves: what is said about it, the clock, the needle, the crate.
import { describe, expect, test } from "bun:test";
import { RoomClock } from "../../src/client/music/clock";
import { Ring, SIZE, type Gate } from "../../src/client/music/ring";
import { HANDFUL, plain, Shelves, type Library } from "../../src/server/music-crate";
import { across, BEHIND, cleanAsk, heardAt, isForUs, pack, unpack, type OnPlayer } from "../../src/shared/music";

const on = (o: Partial<OnPlayer> = {}): OnPlayer => ({
  sleeve: { id: "a1", title: "T", by: "B", songs: 3 }, song: { name: "s", by: "B", secs: 200 }, n: 1, by: "a", needle: "down", from: 1000, gap: null, began: 1000, at: 0, before: 100, whole: 400, again: false, next: true, back: true, ...o,
});

describe("what is said", () => {
  test("only what can be done to a record player is let through", () => {
    expect(cleanAsk({ do: "put", sleeve: "a1", song: 2, more: "x" })).toEqual({ do: "put", sleeve: "a1", song: 2 });
    expect(cleanAsk({ do: "put", sleeve: "a1", song: -1 })).toEqual({ do: "put", sleeve: "a1" });
    expect(cleanAsk({ do: "put", sleeve: "a1", song: 1.5 })).toEqual({ do: "put", sleeve: "a1" });
    for (const bad of [null, 7, "lift", {}, { do: "put" }, { do: "put", sleeve: "" }, { do: "put", sleeve: "x".repeat(81) }, { do: "put", sleeve: ["a"] }, { do: "constructor" }]) expect(cleanAsk(bad)).toBeNull();
    for (const d of ["skip", "back"] as const) expect(cleanAsk({ do: d, sleeve: "a1", n: 2, more: 1 })).toEqual({ do: d, sleeve: "a1", n: 2 });
    for (const d of ["lift", "lower", "skip", "back"]) expect(cleanAsk({ do: d, sleeve: 1 })).toEqual({ do: d } as any);
  });

  test("a parcel of sound arrives as it was packed, and a broken one is not opened", () => {
    const p = { run: 4_000_000_000, seq: 123_456, at: 1_797_987_541_717.728, packets: [new Uint8Array([1, 2, 3]), new Uint8Array(1275).fill(9)] };
    const b = pack(p);
    expect(unpack(b)).toEqual(p);
    expect(unpack(b.buffer as ArrayBuffer)).toEqual(p);
    const shifted = new Uint8Array(b.length + 3);
    shifted.set(b, 3);
    expect(unpack(shifted.subarray(3))).toEqual(p);
    for (const cut of [0, 5, 17, 19, 22, b.length - 1]) expect(unpack(b.slice(0, cut))).toBeNull();
    const longer = new Uint8Array(b.length + 1);
    longer.set(b);
    expect(unpack(longer)).toBeNull();
    expect(unpack(b.map((x, i) => (i === 0 ? 2 : x)))).toBeNull();
  });

  test("where the song is, and the arm", () => {
    expect(heardAt(on(), 1000 + BEHIND + 5000)).toBe(5);
    expect(heardAt(on(), 1000)).toBe(0); // not to be heard yet
    expect(heardAt(on(), 1e9)).toBe(200);
    expect(heardAt(on({ needle: "up", at: 42 }), 1e9)).toBe(42);
    expect(heardAt(on({ needle: "coming", at: 42 }), 1e9)).toBe(42);
    expect(across(on(), 1000 + BEHIND + 100_000)).toBe(0.5);
    expect(across(on({ whole: 0 }), 5000)).toBe(0);
    expect(across(on({ needle: "over", before: 200 }), 0)).toBe(1);
  });

  test("what is to be heard, and what is not", () => {
    expect(isForUs(on({ from: null }), 5000)).toBe(false);
    expect([999, 1000].map((t) => isForUs(on(), t))).toEqual([false, true]);
    expect([4999, 5000, 5999, 6000].map((t) => isForUs(on({ gap: [5000, 6000] }), t))).toEqual([true, false, false, true]);
    expect(isForUs(on({ gap: [5000, null] }), 1e12)).toBe(false);
  });
});

describe("the clock", () => {
  test("goes by the quickest answer, however bad the others are", () => {
    const c = new RoomClock();
    expect(c.ahead).toBeNull();
    // the room is 5000 ms ahead; one way takes long and the other does not, and it differs every time
    let t = 0;
    for (const [there, back] of [[300, 20], [4, 5], [90, 800], [20, 250]] as const) {
      c.heard(t, t + there + 5000, t + there + back);
      t += 1000;
    }
    expect(Math.abs(c.ahead! - 5000)).toBeLessThan(1);
    expect(c.within).toBe(4.5);
  });
  test("forgets what is old, and what makes no sense", () => {
    const c = new RoomClock();
    c.heard(0, 5000, 2);
    c.heard(100, NaN, 101);
    c.heard(200, 5000, 100);
    expect(c.within).toBe(1);
    for (let t = 1000; t < 100_000; t += 4000) c.heard(t, t + 7030, t + 60); // the two clocks have drifted apart
    expect(c.ahead).toBe(7000);
    c.forget();
    expect(c.ahead).toBeNull();
  });
});

describe("the needle", () => {
  const OPEN: Gate = { from: 0, gap: null };
  const T0 = 86_303_406_735_744; // (numbers as large as the real ones)
  /** the sound at a number: a slow wave, so that it can be told what is played */
  const wave = (n: number) => 0.5 * Math.sin(((n - T0) * 2 * Math.PI * 440) / 48_000);
  const write = (r: Ring, from: number, n: number) => {
    for (let at = from; at < from + n; at += 960) {
      const b = Float32Array.from({ length: 960 }, (_, i) => wave(at + i));
      r.write(at, b, b.map((x) => -x));
    }
  };
  const play = (r: Ring, blocks: number, each?: (b: number) => void) => {
    const out: number[] = [];
    for (let b = 0; b < blocks; b++) {
      each?.(b);
      const l = new Float32Array(128);
      const right = new Float32Array(128);
      r.render(l, right);
      for (let i = 0; i < 128; i++) if (Math.abs(l[i]! + right[i]!) > 1e-6) throw new Error("left and right are not the same moment");
      out.push(...l);
    }
    return out;
  };
  /** it is told where it is until it believes it */
  const place = (r: Ring, n: number, anew = false) => {
    for (let i = 0; i < 3; i++) r.aim(n, anew && !i);
  };
  /** the largest step from one sample to the next: a click is a large one (the wave itself makes steps of 0.029) */
  const step = (x: number[]) => x.reduce((m, v, i) => (i ? Math.max(m, Math.abs(v - x[i - 1]!)) : 0), 0);

  test("plays exactly what was written, at the moment it belongs to", () => {
    const r = new Ring(48_000);
    r.set(OPEN);
    write(r, T0, 48_000);
    place(r, T0 + 480);
    const out = play(r, 100);
    for (let i = 300; i < out.length; i += 97) expect(out[i]!).toBeCloseTo(wave(T0 + 480 + i), 5);
    expect(step(out)).toBeLessThan(0.04);
  });

  test("on a device that plays at another rate it is the same sound at the same moment", () => {
    for (const rate of [44_100, 96_000]) {
      const r = new Ring(rate);
      r.set(OPEN);
      write(r, T0, 96_000);
      place(r, T0 + 480);
      const out = play(r, 200);
      let worst = 0;
      for (let i = 400; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i]! - wave(T0 + 480 + (i * 48_000) / rate)));
      expect(worst).toBeLessThan(0.002);
    }
  });

  test("nothing before it is let in, nothing in the gap, and it comes and goes without a click", () => {
    const r = new Ring(48_000);
    write(r, T0, 96_000);
    place(r, T0 + 480);
    expect(Math.max(...play(r, 10).map(Math.abs))).toBe(0); // nobody has let it in
    r.set({ from: T0 + 10_000, gap: [T0 + 30_000, T0 + 40_000] });
    const out = play(r, 500);
    const at = (n: number) => n - (T0 + 480 + 1280);
    expect(Math.max(...out.slice(0, at(T0 + 10_000)).map(Math.abs))).toBe(0);
    expect(Math.max(...out.slice(at(T0 + 12_000), at(T0 + 29_000)).map(Math.abs))).toBeGreaterThan(0.49);
    expect(Math.max(...out.slice(at(T0 + 30_000), at(T0 + 40_000)).map(Math.abs))).toBe(0);
    expect(Math.max(...out.slice(at(T0 + 42_000), at(T0 + 50_000)).map(Math.abs))).toBeGreaterThan(0.49);
    expect(step(out)).toBeLessThan(0.05);
    // a needle that is lifted fades within a tenth of a second
    r.set({ from: Infinity, gap: null });
    const lifted = play(r, 60);
    expect(Math.max(...lifted.slice(0, 500).map(Math.abs))).toBeGreaterThan(0.35);
    expect(Math.max(...lifted.slice(4800).map(Math.abs))).toBe(0);
    expect(step(lifted)).toBeLessThan(0.05);
  });

  test("a line that fails is a rest, not a stutter: it waits until there is enough again", () => {
    const r = new Ring(48_000);
    r.set(OPEN);
    write(r, T0, 24_000);
    place(r, T0);
    const out = play(r, 1200, (b) => {
      const heard = T0 + b * 128;
      // a little comes, always just in time and then too late; and after 60 000 there is enough
      if (heard > T0 + 26_000 && heard < T0 + 60_000 && b % 40 === 0) write(r, T0 + 26_000 + Math.floor((heard - T0 - 26_000) / 960 + 2) * 960, 960);
      if (b === 470) write(r, T0 + 60_960, 96_000);
    });
    const quiet = out.slice(24_000, 60_000);
    expect(Math.max(...quiet.map(Math.abs))).toBe(0);
    for (let i = 62_000; i < 100_000; i += 997) expect(out[i]!).toBeCloseTo(wave(T0 + i), 4);
    expect(step(out)).toBeLessThan(0.05);
    expect(r.dry).toBe(1);
  });

  test("a little off is walked, far off is jumped, and one wrong answer changes nothing", () => {
    const steer = (off: number, secs: number, odd = false) => {
      const r = new Ring(48_000);
      r.set(OPEN);
      write(r, T0, SIZE - 4800);
      place(r, T0 + 24_000);
      let true_ = T0 + 24_000;
      play(r, 40);
      true_ += 40 * 128 + off;
      const out = play(r, Math.round((secs * 48_000) / 128), (b) => {
        if (b % 94 === 0) r.aim(true_ + (odd && b === 94 ? 40_000 : 0));
        true_ += 128;
      });
      return { left: (true_ - r.heard.pos) / 48, jumps: r.jumps, step: step(out), out };
    };
    // 3 ms, which nobody hears: walked, in some seconds
    const near = steer(144, 3.2);
    expect(Math.abs(near.left)).toBeLessThan(1.5);
    expect(near.jumps).toBe(0);
    expect(near.step).toBeLessThan(0.031);
    // 200 ms: jumped, in silence
    const far = steer(9600, 1.5);
    expect(Math.abs(far.left)).toBeLessThan(1);
    expect(far.jumps).toBe(1);
    expect(far.step).toBeLessThan(0.05);
    expect(steer(0, 2, true).jumps).toBe(0);
  });

  test("a needle that stood still for a while does not go on with what is long over", () => {
    // (a phone rang, or the sound was on another device: nothing is played meanwhile, and the room goes on)
    for (const secs of [1, 2, 60]) {
      const r = new Ring(48_000);
      r.set(OPEN);
      write(r, T0, 96_000);
      place(r, T0);
      play(r, 40);
      const now = T0 + secs * 48_000;
      write(r, now - 48_000, 144_000);
      r.aim(now, secs === 1);
      play(r, 3);
      for (let i = 0; i < 2; i++) r.aim(now + 384); // (when it was as short as that, the page has to say so)
      const out = play(r, 300);
      for (let i = 1200; i < out.length; i += 97) expect(Math.abs(out[i]! - wave(r.heard.pos - out.length + i))).toBeLessThan(1e-3);
      expect(Math.abs(r.heard.pos - (now + 384 + out.length))).toBeLessThan(2);
    }
  });

  test("what a browser says in the first moment is not believed until it has said it three times", () => {
    const r = new Ring(48_000);
    r.set(OPEN);
    write(r, T0, 96_000);
    let true_ = T0 + 24_000;
    const wrong = [-18_400, -18_410, 300]; // (Chrome was seen to do this, for a twentieth of a second)
    let first = -1;
    play(r, 200, (b) => {
      if (b % 20 === 0) r.aim(true_ + (wrong[b / 20] ?? 0));
      if (first < 0 && r.heard.level > 0) [first] = [b, expect(Math.abs(r.heard.pos - true_)).toBeLessThan(200)];
      true_ += 128;
    });
    expect(first).toBeGreaterThan(60);
    expect(first).toBeLessThan(110);
    // and if they never agree, the middle one is as good as any
    const odd = new Ring(48_000);
    odd.set(OPEN);
    write(odd, T0, 200_000);
    for (let i = 0; i < 13; i++) odd.aim(T0 + 9600 + (i % 2 ? 900 : -900) + i);
    expect(Math.max(...play(odd, 20))).toBeGreaterThan(0.4);
  });

  test("a room that was started again and counts from an earlier moment is heard as well", () => {
    const r = new Ring(48_000);
    r.set(OPEN);
    write(r, T0, 48_000);
    place(r, T0 + 480);
    play(r, 20);
    const earlier = T0 - 60 * 48_000;
    r.clear();
    write(r, earlier, 48_000);
    place(r, earlier + 480);
    const out = play(r, 60);
    for (let i = 300; i < out.length; i += 97) expect(out[i]!).toBeCloseTo(wave(earlier + 480 + i), 4);
  });

  test("it goes round for hours without mixing anything up", () => {
    const r = new Ring(48_000);
    r.set(OPEN);
    write(r, T0, 48_000);
    place(r, T0);
    let wrong = 0;
    let n = 0;
    for (let b = 0; b < 6000; b++) {
      if ((b * 128) % 960 < 128) write(r, T0 + 48_000 + Math.floor((b * 128) / 960) * 960, 960);
      const l = new Float32Array(128);
      r.render(l, new Float32Array(128));
      for (let i = 0; i < 128; i += 31, n++) if (b > 4 && Math.abs(l[i]! - wave(T0 + b * 128 + i)) > 1e-3) wrong++;
    }
    expect(n * 31).toBeGreaterThan(SIZE * 2);
    expect(wrong).toBe(0);
    expect(r.dry).toBe(0);
  });
});

describe("the crate", () => {
  type Row = [id: string, name: string, artist: string, album: string, o?: { by?: string; disc?: number; no?: number; added?: number; many?: boolean }];
  const library = (rows: Row[], lists: Library["lists"] = []): Library => ({
    id: rows.map((r) => r[0]), name: rows.map((r) => r[1]), artist: rows.map((r) => r[2]), album: rows.map((r) => r[3]), albumArtist: rows.map((r) => r[4]?.by ?? ""),
    secs: rows.map(() => 100), disc: rows.map((r) => r[4]?.disc ?? 1), no: rows.map((r) => r[4]?.no ?? 0), added: rows.map((r) => r[4]?.added ?? 0), many: rows.map((r) => r[4]?.many ?? false), lists,
  });

  test("songs stand together in their albums, in the order of the record", () => {
    const s = new Shelves(library([
      ["3", "Last", "The Band", "Late", { disc: 2, no: 1 }], ["2", "Two", "The Band", "Late", { no: 2 }], ["1", "One", "The Band feat. Somebody", "Late", { no: 1, by: "The Band" }], ["9", "Other", "Another", "Late"],
    ]));
    const [other, late] = s.look("albums").sleeves;
    expect(other).toMatchObject({ title: "Late", by: "Another", songs: 1 });
    expect(late).toMatchObject({ title: "Late", by: "The Band", songs: 3 });
    expect(s.songs(late!.id).map((x) => x.name)).toEqual(["One", "Two", "Last"]);
    // the same record keeps its place from one reading to the next
    expect(new Shelves(library([["1", "One", "The Band", "Late"]])).look("albums").sleeves[0]!.id).toBe(late!.id);
  });

  test("an album by many people is one record, and a song by itself is one too", () => {
    const s = new Shelves(library([["1", "A", "Ana", "Mix", { many: true, added: 5 }], ["2", "B", "Ben", "Mix", { many: true, added: 9 }], ["3", "C", "Cy", " ", { added: 7 }]]));
    expect(s.look("lately").sleeves.map((x) => [x.title, x.by, x.songs])).toEqual([["Mix", "various artists", 2], ["C", "Cy", 1]]);
    expect(s.look("albums").of).toBe(1);
    expect(s.songs("s3")).toEqual([{ id: "3", name: "C", by: "Cy", secs: 100 }]);
  });

  test("The Beatles stand under B, and an accent is no obstacle", () => {
    const s = new Shelves(library([["1", "x", "The Beatles", "Help"], ["2", "x", "Aaron", "Z"], ["3", "Café del Mar", "Björk", "Début"], ["4", "x", "Cy", "Mm"]]));
    expect(s.look("albums").sleeves.map((x) => x.by)).toEqual(["Aaron", "The Beatles", "Björk", "Cy"]);
    expect(s.find("bjork").sleeves.map((x) => x.title)).toEqual(["Début", "Café del Mar"]);
    expect(s.find("CAFE mar").sleeves.map((x) => x.id)).toEqual(["s3"]);
    expect(s.find("beatles help").of).toBe(1);
    expect(s.find("  ").of).toBe(0);
    expect(s.find("…").of).toBe(0);
    expect(plain("  AC/DC – Für Élise!  ")).toBe("ac dc fur elise");
  });

  test("two records whose names differ only in a sign, or an accent, are two records", () => {
    const names = ["÷ (Deluxe)", "= (Deluxe)", "+", "×", "दिल", "दाल", "Même", "Meme"];
    const s = new Shelves(library([...names.map((n, i): Row => [`${i}`, "x", "Ed", n]), ["8", "y", "ED ", " +"], ["9", "y", "Ed", "＋"]]));
    expect(s.look("albums").of).toBe(names.length);
    expect(s.look("albums").sleeves.find((x) => x.title === "+")!.songs).toBe(3);
    expect(s.find("÷").sleeves.map((x) => x.title)).toEqual(["÷ (Deluxe)"]);
    expect(s.find("meme").of).toBe(2);
  });

  test("the playlists can change by themselves", () => {
    const s = new Shelves(library([["1", "One", "a", "A"]], [{ id: "L", name: "old", songs: 1 }]));
    s.relist([{ id: "M", name: "new", songs: 2 }]);
    expect(s.look("playlists").sleeves.map((x) => x.id)).toEqual(["pM"]);
    expect(s.sleeve("pL")).toBeNull();
    expect([s.has("1"), s.has("2")]).toEqual([true, false]);
  });

  test("what begins with it comes first, and no more than a handful at a time", () => {
    const s = new Shelves(library([["1", "Not the rain", "a", "One"], ["2", "Rain", "b", "Two"], ...Array.from({ length: 200 }, (_, i): Row => [`r${i}`, `Rainy ${i}`, "c", `Album ${i}`])], [{ id: "L", name: "rain on the window", songs: 3 }, { id: "E", name: "rain, but empty", songs: 0 }]));
    const found = s.find("rain");
    expect(found.of).toBe(203);
    expect(found.sleeves.length).toBe(HANDFUL);
    expect(found.sleeves.slice(0, 2).map((x) => x.id)).toEqual(["pL", "s2"]);
    expect(s.find("rain", 180).sleeves.length).toBe(23);
    expect(s.find("rain", 180).sleeves.at(-1)!.title).toBe("Not the rain");
    expect(s.look("albums", HANDFUL).sleeves.length).toBe(HANDFUL);
    expect(s.look("playlists").sleeves).toEqual([{ id: "pL", title: "rain on the window", by: "", songs: 3 }]);
  });

  test("a hundred thousand songs are looked through in no time", () => {
    const rows = Array.from({ length: 100_000 }, (_, i): Row => [`${i}`, `Song ${i}`, `Artist ${i % 3000}`, `Album ${i % 9000}`]);
    const lib = library(rows);
    const t0 = performance.now();
    const s = new Shelves(lib);
    const t1 = performance.now();
    expect(s.find("song 777").of).toBeGreaterThan(5);
    const t2 = performance.now();
    expect(t1 - t0).toBeLessThan(2500);
    expect(t2 - t1).toBeLessThan(250);
  });

  test("a name that means something to a program means nothing here", () => {
    const s = new Shelves(library([["__proto__", "constructor", "toString", "__proto__"]]));
    expect(s.sleeve("s__proto__")).toMatchObject({ title: "constructor" });
    for (const id of ["", "a", "p", "s", "x1", "sconstructor", "aconstructor", "ptoString"]) expect(s.sleeve(id)).toBeNull();
  });
});
